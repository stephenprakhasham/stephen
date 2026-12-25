import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { uploadImageToCloudinary } from "@/lib/cloudinary";
import {
  getMetaAdsDashboard,
  launchSafeMetaAdPreset,
  listAdsCreativeCatalog,
  runMetaAdsGuardrailCheck,
  toggleMetaCampaignStatus,
} from "@/lib/meta-ads";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const [data, catalog] = await Promise.all([
      getMetaAdsDashboard(),
      listAdsCreativeCatalog(),
    ]);
    return NextResponse.json({ ...data, catalog });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load Meta Ads",
      },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const contentType = (req.headers.get("content-type") || "").toLowerCase();
    const defaultPageId =
      String(process.env.FB_PAGE_ID || "")
        .split(/[\s,]+/)
        .find(Boolean) || "261508700372761";

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const action = String(form.get("action") || "launch_preset");
      if (action !== "launch_preset") {
        return NextResponse.json({ ok: false, error: "Unsupported multipart action" }, { status: 400 });
      }
      const preset =
        String(form.get("preset") || "") === "b2b_yagadiginexus"
          ? "b2b_yagadiginexus"
          : "product_boost";
      const objectiveMode =
        String(form.get("objectiveMode") || "") === "views" ? "views" : "leads";
      const campaignName = String(form.get("campaignName") || "").trim();
      const primaryText = String(form.get("primaryText") || "").trim();
      const headline = String(form.get("headline") || "WhatsApp Order / Book Demo").trim();
      const dailyBudgetInr = Number(form.get("dailyBudgetInr") || 250);
      const activateImmediately = String(form.get("activateImmediately")) === "true";

      if (!campaignName || !primaryText) {
        return NextResponse.json(
          { ok: false, error: "campaignName and primaryText are required" },
          { status: 400 }
        );
      }

      const imageUrls: string[] = [];
      const rawUrls = String(form.get("imageUrls") || "")
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s));
      imageUrls.push(...rawUrls);

      const files = form.getAll("files");
      for (let i = 0; i < files.length && imageUrls.length < 10; i++) {
        const f = files[i];
        if (f && typeof f === "object" && "arrayBuffer" in f && f.size > 0) {
          const buf = Buffer.from(await f.arrayBuffer());
          const mime = f.type || "image/jpeg";
          const dataUri = `data:${mime};base64,${buf.toString("base64")}`;
          const up = await uploadImageToCloudinary(dataUri, `ad_${Date.now()}_${i}`, {
            folder: "yaga-ads-creatives",
          });
          if (!up.ok || !up.secureUrl || up.secureUrl.startsWith("data:")) {
            return NextResponse.json(
              { ok: false, error: up.reason || "Cloudinary image upload failed" },
              { status: 500 }
            );
          }
          imageUrls.push(up.secureUrl);
        }
      }

      const cardHeadlines = String(form.get("cardHeadlines") || "")
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await launchSafeMetaAdPreset({
        preset,
        objectiveMode,
        campaignName,
        dailyBudgetInr,
        pageId: String(form.get("pageId") || "").trim() || defaultPageId,
        primaryText,
        headline,
        imageUrls,
        videoUrl: String(form.get("videoUrl") || "").trim() || undefined,
        cardHeadlines,
        activateImmediately,
      });
      if (!res.ok) {
        return NextResponse.json({ ...res, ok: false, error: res.error }, { status: 502 });
      }
      return NextResponse.json(res);
    }

    const body = (await req.json().catch(() => ({}))) as {
      action?: "toggle" | "launch_preset" | "run_guardrail";
      campaignId?: string;
      status?: "ACTIVE" | "PAUSED";
      autoPause?: boolean;
      preset?: "product_boost" | "b2b_yagadiginexus";
      campaignName?: string;
      dailyBudgetInr?: number;
      pageId?: string;
      primaryText?: string;
      headline?: string;
      imageUrl?: string;
      imageUrls?: string[];
      videoUrl?: string;
      cardHeadlines?: string[];
      activateImmediately?: boolean;
    };

    if (body.action === "run_guardrail") {
      const res = await runMetaAdsGuardrailCheck({
        autoPause: Boolean(body.autoPause),
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
      }
      return NextResponse.json(res);
    }

    if (body.action === "toggle") {
      if (
        !body.campaignId ||
        (body.status !== "ACTIVE" && body.status !== "PAUSED")
      ) {
        return NextResponse.json(
          { ok: false, error: "campaignId and status (ACTIVE|PAUSED) required" },
          { status: 400 }
        );
      }
      const res = await toggleMetaCampaignStatus({
        campaignId: body.campaignId,
        status: body.status,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
      }
      return NextResponse.json({ ok: true });
    }

    if (body.action === "launch_preset") {
      if (!body.campaignName?.trim() || !body.primaryText?.trim()) {
        return NextResponse.json(
          { ok: false, error: "campaignName and primaryText are required" },
          { status: 400 }
        );
      }
      const res = await launchSafeMetaAdPreset({
        preset: body.preset === "b2b_yagadiginexus" ? "b2b_yagadiginexus" : "product_boost",
        campaignName: body.campaignName.trim(),
        dailyBudgetInr: Number(body.dailyBudgetInr || 200),
        pageId: body.pageId?.trim() || defaultPageId,
        primaryText: body.primaryText.trim(),
        headline: body.headline?.trim() || "WhatsApp Order / Book Demo",
        imageUrl: body.imageUrl?.trim() || undefined,
        imageUrls: Array.isArray(body.imageUrls) ? body.imageUrls : undefined,
        cardHeadlines: Array.isArray(body.cardHeadlines) ? body.cardHeadlines : undefined,
        activateImmediately: Boolean(body.activateImmediately),
      });
      if (!res.ok) {
        return NextResponse.json({ ...res, ok: false, error: res.error }, { status: 502 });
      }
      return NextResponse.json(res);
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported action" },
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Meta Ads action failed" },
      { status: 500 }
    );
  }
}
