import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { safeTokenMatch } from "@/lib/whatsapp-cloud";
import { processVoiceQueue } from "@/lib/voice-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get("authorization") || "";
  if (!cronSecret || !auth.startsWith("Bearer ")) return false;
  return safeTokenMatch(auth.slice("Bearer ".length).trim(), cronSecret);
}

async function handleProcess(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    try {
      await requireWhatsAppAdmin(req);
    } catch {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  const dryRunParam = req.nextUrl.searchParams.get("dryRun");
  const result = await processVoiceQueue({
    dryRunWhatsApp: dryRunParam === "0" ? false : undefined,
  });

  return NextResponse.json(result);
}

export async function GET(req: NextRequest) {
  return handleProcess(req);
}

export async function POST(req: NextRequest) {
  return handleProcess(req);
}
