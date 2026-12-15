import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { run24hAutoReminders } from "@/lib/whatsapp-followup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get("authorization") || "";
  return Boolean(cronSecret && auth === `Bearer ${cronSecret}`);
}

/**
 * Hourly trigger (Vercel Cron or external cron-job.org / GitHub Action) that sends
 * due 24h free-window reminders spaced at 8h / 16h / 22.5h intervals.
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
  const report = await run24hAutoReminders({
    trigger: "cron",
    dryRun,
  });

  return NextResponse.json(report);
}
