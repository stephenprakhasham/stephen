import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import {
  run24hAutoReminders,
  run72hCtwaFollowups,
} from "@/lib/whatsapp-followup";
import { runReelsSlotWatchdog } from "@/lib/social-reels";
import { purgeExpiredAiMemory } from "@/server/ai/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get("authorization") || "";
  return Boolean(cronSecret && auth === `Bearer ${cronSecret}`);
}

/**
 * Hourly trigger (Vercel Cron or external cron-job.org / GitHub Action) that sends
 * due 24h free-window reminders (8h / 16h / 22.5h), runs Day 2/3 CTWA 72h FEP template
 * follow-ups (36h / 60h), purges expired 30-day AI memory, and runs the Reels Watchdog.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    try {
      await requireWhatsAppAdmin(req);
    } catch {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const dryRun = req.nextUrl.searchParams.get("dryRun") === "1";
  const [report, ctwa72hReport, reelsWatchdog, aiMemoryPurge] = await Promise.all([
    run24hAutoReminders({
      trigger: "cron",
      dryRun,
    }),
    run72hCtwaFollowups({
      trigger: "cron",
      dryRun,
    }).catch((err) => ({
      ok: false,
      dryRun,
      trigger: "cron" as const,
      timestamp: Date.now(),
      attempted: 0,
      sent: 0,
      skippedMissingTemplate: 0,
      failedCount: 0,
      touchCounts: { 4: 0, 5: 0 },
      results: [],
      error: err instanceof Error ? err.message : "CTWA 72h follow-up error",
    })),
    runReelsSlotWatchdog({ dryRun }).catch((err) => ({
      checked: false,
      action: "dispatch_failed",
      detail: err instanceof Error ? err.message : "Watchdog error",
    })),
    dryRun
      ? Promise.resolve({ checked: 0, purged: 0 })
      : purgeExpiredAiMemory().catch(() => ({ checked: 0, purged: 0 })),
  ]);

  return NextResponse.json({ ...report, ctwa72hReport, reelsWatchdog, aiMemoryPurge });
}
