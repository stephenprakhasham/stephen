import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { run24hAutoReminders } from "@/lib/whatsapp-followup";
import { runReelsSlotWatchdog } from "@/lib/social-reels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get("authorization") || "";
  return Boolean(cronSecret && auth === `Bearer ${cronSecret}`);
}

/**
 * Hourly trigger (Vercel Cron or external cron-job.org / GitHub Action) that sends
 * due 24h free-window reminders spaced at 8h / 16h / 22.5h intervals and runs the
 * Daily Reels Auto-Recovery Watchdog for missed 6 AM / 4 PM slots.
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
  const [report, reelsWatchdog] = await Promise.all([
    run24hAutoReminders({
      trigger: "cron",
      dryRun,
    }),
    runReelsSlotWatchdog({ dryRun }).catch((err) => ({
      checked: false,
      action: "dispatch_failed",
      detail: err instanceof Error ? err.message : "Watchdog error",
    })),
  ]);

  return NextResponse.json({ ...report, reelsWatchdog });
}
