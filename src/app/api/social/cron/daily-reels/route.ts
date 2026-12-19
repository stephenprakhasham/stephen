import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { safeTokenMatch } from "@/lib/whatsapp-cloud";
import { getYouTubeStatus } from "@/lib/youtube-social";
import { synthesizeGoogleChirp3TamilMp3 } from "@/lib/audio-mixer";
import { syncTrendingTamilSong } from "@/lib/trending-audio";
import {
  dispatchGitHubRenderWorkflow,
  getReelsSettings,
  hasReelPostedInCurrentSlot,
  listReelHistory,
  runDailyReelsPipeline,
} from "@/lib/social-reels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorizedCron(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const auth = req.headers.get("authorization") || "";
  if (cronSecret && safeTokenMatch(auth, `Bearer ${cronSecret}`)) return true;
  const dbSecret = process.env.FIREBASE_DB_SECRET?.trim();
  const workerKey = req.headers.get("x-yaga-worker-key") || "";
  if (dbSecret && workerKey) {
    const expected = crypto.createHash("sha256").update(`${dbSecret}:yaga-tts-relay`).digest("hex");
    if (safeTokenMatch(workerKey, expected)) return true;
  }
  return false;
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
  const ifDue = req.nextUrl.searchParams.get("ifDue") === "1";

  if (stageParam === "youtube-status") {
    const youtubeStatus = await getYouTubeStatus(req.nextUrl.origin);
    return NextResponse.json({
      ok: true,
      hasClientId: Boolean(process.env.YOUTUBE_CLIENT_ID?.trim()),
      hasClientSecret: Boolean(process.env.YOUTUBE_CLIENT_SECRET?.trim()),
      youtubeStatus,
    });
  }

  if (stageParam === "trending-audio") {
    const force = req.nextUrl.searchParams.get("force") === "1";
    const res = await syncTrendingTamilSong({ dryRun, force });
    return NextResponse.json(res, { status: res.ok ? 200 : 500 });
  }

  if (stageParam === "synthesize-voice" && req.method === "POST") {
    const body = (await req.json().catch(() => null)) as {
      text?: string;
      voiceName?: string;
      speakingRate?: number;
    } | null;
    const text = String(body?.text || "").trim();
    if (!text) {
      return NextResponse.json({ ok: false, error: "Missing text" }, { status: 400 });
    }
    const mp3 = await synthesizeGoogleChirp3TamilMp3(text, {
      voiceName: body?.voiceName ? String(body.voiceName).trim() : undefined,
      speakingRate: Number(body?.speakingRate) || 1.24,
      timeoutMs: 12000,
    });
    if (!mp3) {
      return NextResponse.json({ ok: false, error: "Chirp3 HD synthesis unavailable" }, { status: 502 });
    }
    return NextResponse.json({
      ok: true,
      engine: "google_chirp3_hd",
      mp3Base64: mp3.toString("base64"),
    });
  }

  if (stageParam === "dispatch-worker") {
    const force = req.nextUrl.searchParams.get("force") === "1";
    const modeParam = req.nextUrl.searchParams.get("mode");
    const mode: "prepare" | "dry_run" | "publish" = dryRun
      ? "dry_run"
      : modeParam === "publish"
        ? "publish"
        : "prepare";
    if (!dryRun && !force) {
      const settings = await getReelsSettings();
      if (!settings.enabled) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: "Daily Reels Auto-Post is paused in admin settings.",
        });
      }
      if (ifDue && mode === "publish") {
        const slotStatus = hasReelPostedInCurrentSlot(await listReelHistory());
        if (slotStatus.posted) {
          return NextResponse.json({
            ok: true,
            skipped: true,
            reason: `Already posted for today's ${slotStatus.slot} reel slot.`,
            slotStatus,
          });
        }
      }
    }
    const dis = await dispatchGitHubRenderWorkflow({ mode });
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
    ifDue,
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
