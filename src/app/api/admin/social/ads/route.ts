import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import {
  getMetaAdsDashboard,
  launchSafeMetaAdPreset,
  toggleMetaCampaignStatus,
} from "@/lib/meta-ads";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const data = await getMetaAdsDashboard();
    return NextResponse.json(data);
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
    const body = (await req.json().catch(() => ({}))) as {
      action?: "toggle" | "launch_preset";
      campaignId?: string;
      status?: "ACTIVE" | "PAUSED";
      preset?: "product_boost" | "b2b_yagadiginexus";
      campaignName?: string;
      dailyBudgetInr?: number;
      pageId?: string;
      primaryText?: string;
      headline?: string;
      imageUrl?: string;
      activateImmediately?: boolean;
    };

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
      const defaultPageId =
        String(process.env.FB_PAGE_ID || "")
          .split(/[\s,]+/)
          .find(Boolean) || "261508700372761";
      const res = await launchSafeMetaAdPreset({
        preset: body.preset === "b2b_yagadiginexus" ? "b2b_yagadiginexus" : "product_boost",
        campaignName: body.campaignName.trim(),
        dailyBudgetInr: Number(body.dailyBudgetInr || 200),
        pageId: body.pageId?.trim() || defaultPageId,
        primaryText: body.primaryText.trim(),
        headline: body.headline?.trim() || "WhatsApp Order / Book Demo",
        imageUrl: body.imageUrl?.trim() || undefined,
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
