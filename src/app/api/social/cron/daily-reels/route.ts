import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import {
  dispatchGitHubRenderWorkflow,
  runDailyReelsPipeline,
} from "@/lib/social-reels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get("authorization") || "";
  return Boolean(cronSecret && auth === `Bearer ${cronSecret}`);
}

async function handleCron(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    try {
      await requireWhatsAppAdmin(req);
    } catch {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  const stageParam = req.nextUrl.searchParams.get("stage");
  const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";

  if (stageParam === "dispatch-worker") {
    const dis = await dispatchGitHubRenderWorkflow({
      mode: dryRun ? "dry_run" : "prepare",
    });
    return NextResponse.json(dis, { status: dis.ok ? 200 : 500 });
  }

  const stage: "prepare" | "stitch" | "publish" | "ig-finalize" | "all" =
    stageParam === "prepare" ||
    stageParam === "stitch" ||
    stageParam === "publish" ||
    stageParam === "ig-finalize"
      ? stageParam
      : "all";

  const result = await runDailyReelsPipeline({
    stage,
    dryRun,
    trigger: "cron",
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

/**
 * Daily 6:00 AM IST Reels Auto-Post endpoint (secured by CRON_SECRET Bearer token).
 * Multi-stage 30s+ cron flow (safe under Vercel 60s timeout):
 *   - 5:50 AM IST (00:20 UTC): GET ?stage=prepare   (voice + 5 cards + 3x10.5s segments)
 *   - 5:52 AM IST (00:22 UTC): GET ?stage=stitch    (stitch static 30s+ master MP4)
 *   - 6:00 AM IST (00:30 UTC): GET ?stage=publish   (publish IG, FB & WhatsApp)
 *   - 6:02 AM IST (00:32 UTC): GET ?stage=ig-finalize (publish any IN_PROGRESS IG container)
 * Single-call mode:
 *   - GET (runs prepare + stitch + publish together)
 */
export async function GET(req: NextRequest) {
  return handleCron(req);
}

export async function POST(req: NextRequest) {
  return handleCron(req);
}
