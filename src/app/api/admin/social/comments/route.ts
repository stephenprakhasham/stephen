import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import {
  listStoredSocialComments,
  replyToSocialCommentAdmin,
  syncMetaSocialComments,
} from "@/lib/social-comments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const url = new URL(req.url);
    const forceSync = url.searchParams.get("sync") === "1";

    let comments = forceSync ? [] : await listStoredSocialComments();
    let syncErrors: string[] = [];

    if (forceSync || comments.length === 0) {
      const synced = await syncMetaSocialComments({ limitPerAccount: 25 });
      comments = synced.comments;
      syncErrors = synced.errors;
    }

    const stats = {
      total: comments.length,
      instagram: comments.filter((c) => c.platform === "instagram").length,
      facebook: comments.filter((c) => c.platform === "facebook").length,
      unreplied: comments.filter((c) => !c.replied).length,
      leads: comments.filter((c) => c.isLead).length,
    };

    return NextResponse.json({ ok: true, comments, stats, syncErrors });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : "Failed to load social comments";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const body = (await req.json().catch(() => ({}))) as {
      platform?: "instagram" | "facebook";
      commentId?: string;
      accountId?: string;
      message?: string;
    };

    if (
      (body.platform !== "instagram" && body.platform !== "facebook") ||
      !body.commentId ||
      !body.message?.trim()
    ) {
      return NextResponse.json(
        { ok: false, error: "platform, commentId, and message are required" },
        { status: 400 }
      );
    }

    const res = await replyToSocialCommentAdmin({
      platform: body.platform,
      commentId: body.commentId,
      accountId: body.accountId,
      message: body.message,
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
    }

    return NextResponse.json({ ok: true, replyId: res.replyId });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : "Failed to send reply";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
