import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { uploadImageToCloudinary } from "@/lib/cloudinary";
import {
  publishFacebookPhotosOrStory,
  publishInstagramImageOrCarousel,
} from "@/lib/meta-social";
import { rtdbGet, rtdbSet, safeKey } from "@/lib/rtdb";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function parseConfiguredIds(raw?: string): string[] {
  return String(raw || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface QuickPostHistoryItem {
  id: string;
  caption: string;
  imageUrls: string[];
  targets: string[];
  createdAt: string;
  results: Array<{
    target: string;
    accountId: string;
    ok: boolean;
    id?: string;
    permalink?: string;
    reason?: string;
  }>;
}

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const data = await rtdbGet<Record<string, QuickPostHistoryItem>>("social_quick_posts");
    const history = data
      ? Object.values(data)
          .filter((x) => x && x.id)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, 20)
      : [];
    return NextResponse.json({ ok: true, history });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load quick posts" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const token =
      process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
    if (!token) {
      return NextResponse.json(
        { ok: false, error: "META_SOCIAL_TOKEN not configured" },
        { status: 500 }
      );
    }

    const contentType = (req.headers.get("content-type") || "").toLowerCase();
    let caption = "";
    let imageUrls: string[] = [];
    let postToIgFeed = true;
    let postToIgStory = false;
    let postToFbFeed = true;
    let postToFbStory = false;
    let dryRun = false;

    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      caption = String(form.get("caption") || "").trim();
      postToIgFeed = form.get("postToIgFeed") !== "false";
      postToIgStory = form.get("postToIgStory") === "true";
      postToFbFeed = form.get("postToFbFeed") !== "false";
      postToFbStory = form.get("postToFbStory") === "true";
      dryRun = form.get("dryRun") === "true";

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
          const up = await uploadImageToCloudinary(
            dataUri,
            `qp_${Date.now()}_${i}`,
            { folder: "yaga-quick-posts", dryRun }
          );
          if (!up.ok || !up.secureUrl || up.secureUrl.startsWith("data:")) {
            return NextResponse.json(
              { ok: false, error: up.reason || "Cloudinary image upload failed" },
              { status: 500 }
            );
          }
          imageUrls.push(up.secureUrl);
        }
      }
    } else {
      const body = (await req.json().catch(() => ({}))) as {
        caption?: string;
        imageUrls?: string[];
        postToIgFeed?: boolean;
        postToIgStory?: boolean;
        postToFbFeed?: boolean;
        postToFbStory?: boolean;
        dryRun?: boolean;
      };
      caption = String(body.caption || "").trim();
      imageUrls = Array.isArray(body.imageUrls)
        ? body.imageUrls.map((s) => String(s).trim()).filter(Boolean).slice(0, 10)
        : [];
      postToIgFeed = body.postToIgFeed !== false;
      postToIgStory = Boolean(body.postToIgStory);
      postToFbFeed = body.postToFbFeed !== false;
      postToFbStory = Boolean(body.postToFbStory);
      dryRun = Boolean(body.dryRun);
    }

    if (!imageUrls.length) {
      return NextResponse.json(
        { ok: false, error: "Please upload at least 1 image or provide an image URL." },
        { status: 400 }
      );
    }

    const igIds = parseConfiguredIds(process.env.IG_USER_ID);
    const fbIds = parseConfiguredIds(process.env.FB_PAGE_ID || process.env.META_FB_PAGE_ID);
    const results: QuickPostHistoryItem["results"] = [];
    const targets: string[] = [];

    if (postToIgFeed) targets.push(imageUrls.length > 1 ? "IG Carousel" : "IG Feed");
    if (postToIgStory) targets.push("IG Story");
    if (postToFbFeed) targets.push(imageUrls.length > 1 ? "FB Multi-Photo" : "FB Feed");
    if (postToFbStory) targets.push("FB Story");

    for (const igId of igIds) {
      if (postToIgFeed) {
        const r = await publishInstagramImageOrCarousel({
          igUserId: igId,
          accessToken: token,
          imageUrls,
          caption,
          asStory: false,
          dryRun,
        });
        results.push({
          target: imageUrls.length > 1 ? "IG Carousel" : "IG Feed",
          accountId: igId,
          ok: r.ok,
          id: r.id,
          permalink: r.permalink,
          reason: r.reason,
        });
      }
      if (postToIgStory) {
        const r = await publishInstagramImageOrCarousel({
          igUserId: igId,
          accessToken: token,
          imageUrls: [imageUrls[0]],
          caption,
          asStory: true,
          dryRun,
        });
        results.push({
          target: "IG Story",
          accountId: igId,
          ok: r.ok,
          id: r.id,
          permalink: r.permalink,
          reason: r.reason,
        });
      }
    }

    for (const fbId of fbIds) {
      if (postToFbFeed) {
        const r = await publishFacebookPhotosOrStory({
          fbPageId: fbId,
          accessToken: token,
          imageUrls,
          caption,
          asStory: false,
          dryRun,
        });
        results.push({
          target: imageUrls.length > 1 ? "FB Multi-Photo" : "FB Feed",
          accountId: fbId,
          ok: r.ok,
          id: r.id,
          permalink: r.permalink,
          reason: r.reason,
        });
      }
      if (postToFbStory) {
        const r = await publishFacebookPhotosOrStory({
          fbPageId: fbId,
          accessToken: token,
          imageUrls: [imageUrls[0]],
          caption,
          asStory: true,
          dryRun,
        });
        results.push({
          target: "FB Story",
          accountId: fbId,
          ok: r.ok,
          id: r.id,
          permalink: r.permalink,
          reason: r.reason,
        });
      }
    }

    const item: QuickPostHistoryItem = {
      id: `qp_${Date.now()}`,
      caption,
      imageUrls,
      targets,
      createdAt: new Date().toISOString(),
      results,
    };
    await rtdbSet(`social_quick_posts/${safeKey(item.id)}`, item).catch(() => false);

    return NextResponse.json({
      ok: results.some((r) => r.ok),
      item,
      results,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Quick post failed" },
      { status: 500 }
    );
  }
}
