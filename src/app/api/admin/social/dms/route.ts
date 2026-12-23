import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import {
  listStoredSocialDms,
  sendSocialDmReply,
  syncMetaSocialDms,
} from "@/lib/social-dms";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const url = new URL(req.url);
    const forceSync = url.searchParams.get("sync") === "1";

    let threads = forceSync ? [] : await listStoredSocialDms();
    let syncErrors: string[] = [];

    if (forceSync || threads.length === 0) {
      const synced = await syncMetaSocialDms({ limitPerAccount: 10 });
      threads = synced.threads;
      syncErrors = synced.errors;
    }

    const stats = {
      total: threads.length,
      instagram: threads.filter((t) => t.platform === "instagram").length,
      facebook: threads.filter((t) => t.platform === "facebook").length,
      unread: threads.filter((t) => t.unread).length,
    };

    return NextResponse.json({ ok: true, threads, stats, syncErrors });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load DMs" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const body = (await req.json().catch(() => ({}))) as {
      platform?: "instagram" | "facebook";
      accountId?: string;
      recipientId?: string;
      message?: string;
    };

    if (
      (body.platform !== "instagram" && body.platform !== "facebook") ||
      !body.accountId ||
      !body.recipientId ||
      !body.message?.trim()
    ) {
      return NextResponse.json(
        { ok: false, error: "platform, accountId, recipientId, and message are required" },
        { status: 400 }
      );
    }

    const res = await sendSocialDmReply({
      platform: body.platform,
      accountId: body.accountId,
      recipientId: body.recipientId,
      message: body.message,
    });

    if (!res.ok) {
      return NextResponse.json({ ok: false, error: res.error }, { status: 502 });
    }
    return NextResponse.json({ ok: true, messageId: res.messageId });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to send DM" },
      { status: 500 }
    );
  }
}
