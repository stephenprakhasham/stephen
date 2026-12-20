import crypto from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { safeTokenMatch } from "@/lib/whatsapp-cloud";
import { getYouTubeStatus } from "@/lib/youtube-social";
import { synthesizeGoogleChirp3TamilMp3 } from "@/lib/audio-mixer";
import { syncTrendingTamilSong } from "@/lib/trending-audio";
import {
  dispatchGitHubRenderWorkflow,
  getLatestGitHubRenderRun,
  getPreparedReel,
  getReelsSettings,
  hasReelPostedInCurrentSlot,
  listReelHistory,
  notifyReelsOwnerAlert,
  runDailyReelsPipeline,
  setPublishWhenReadySlot,
} from "@/lib/social-reels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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
      const [settings, history, prepared] = await Promise.all([
        getReelsSettings(),
        listReelHistory(),
        getPreparedReel(),
      ]);
      if (!settings.enabled) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: "Daily Reels Auto-Post is paused in admin settings.",
        });
      }
      const slotStatus = hasReelPostedInCurrentSlot(history);
      if (slotStatus.posted) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: `Already posted for today's ${slotStatus.slot} reel slot.`,
          slotStatus,
        });
      }
      const freshPrepared =
        mode === "prepare" &&
        prepared &&
        prepared.stitched &&
        prepared.videoUrl &&
        Date.now() - Number(prepared.preparedAt || 0) < 3 * 60 * 60 * 1000;
      if (freshPrepared) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          reason: "Fresh Pro MP4 already in reelsPrepared for upcoming slot.",
        });
      }
    }
    const dis = await dispatchGitHubRenderWorkflow({ mode });
    if (!dis.ok && !dryRun) {
      await notifyReelsOwnerAlert(
        `⚠️ *YAGA Auto-Reels Worker Dispatch Failed* (${mode}): ${dis.reason || "Check GitHub token/workflow"}`,
        false
      );
    }
    return NextResponse.json(dis, { status: dis.ok ? 200 : 500 });
  }

  const stage: "prepare" | "stitch" | "publish" | "ig-finalize" | "all" =
    stageParam === "prepare" ||
    stageParam === "stitch" ||
    stageParam === "publish" ||
    stageParam === "ig-finalize"
      ? stageParam
      : "all";

  const syncMode = req.nextUrl.searchParams.get("sync") === "1";

  // Pre-flight fast path for cron-job.org (never exceed its 30s HTTP read limit)
  if (!dryRun && !syncMode) {
    const settings = await getReelsSettings();
    if (!settings.enabled) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "Daily Reels Auto-Post is paused in admin settings.",
      });
    }

    if (ifDue && (stage === "publish" || stage === "all")) {
      const slotStatus = hasReelPostedInCurrentSlot(await listReelHistory());
      if (slotStatus.posted) {
        return NextResponse.json({
          ok: true,
          skipped: true,
          stage,
          reason: `Already posted for today's ${slotStatus.slot} reel slot.`,
          slotStatus,
        });
      }
    }

    if (stage === "publish") {
      const prepared = await getPreparedReel();
      const readyProMp4 = Boolean(prepared?.stitched && prepared.videoUrl);
      if (!readyProMp4 && settings.useMotionStudioWorker !== false) {
        const latestRun = await getLatestGitHubRenderRun("daily-reels-render.yml").catch(() => null);
        const slot = hasReelPostedInCurrentSlot([], Date.now()).slot;
        const activeWorker =
          latestRun &&
          (latestRun.status === "queued" || latestRun.status === "in_progress") &&
          Date.now() - latestRun.createdAtMs < 20 * 60 * 1000;
        if (activeWorker) {
          await setPublishWhenReadySlot(slot);
          return NextResponse.json({
            ok: true,
            accepted: true,
            stage,
            deferredToActiveWorker: true,
            runId: latestRun.id,
            reason: "5:45/3:45 Pro render still finishing; flagged to auto-publish on completion.",
          });
        }
        const dis = await dispatchGitHubRenderWorkflow({ mode: "publish" });
        if (!dis.ok) {
          await notifyReelsOwnerAlert(
            `⚠️ *YAGA Auto-Reels Publish Recovery Failed*: No prepared MP4 and GitHub publish dispatch failed (${dis.reason || "error"}).`,
            false
          );
          return NextResponse.json(dis, { status: 500 });
        }
        return NextResponse.json({
          ...dis,
          accepted: true,
          stage,
          dispatchedRecoveryWorker: true,
        });
      }
    }

    if (stage === "publish" || stage === "ig-finalize" || stage === "stitch" || stage === "all") {
      after(async () => {
        try {
          const bgRes = await runDailyReelsPipeline({
            stage,
            dryRun: false,
            trigger: "cron",
            ifDue,
          });
          if (bgRes && !bgRes.ok) {
            await notifyReelsOwnerAlert(
              `⚠️ *YAGA Auto-Reels Background ${stage} Error*: ${bgRes.reason || "Unknown error"}`,
              false
            );
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Background cron pipeline exception";
          await notifyReelsOwnerAlert(
            `🚨 *YAGA Auto-Reels ${stage} Exception*: ${msg}`,
            false
          );
        }
      });
      return NextResponse.json({
        ok: true,
        accepted: true,
        asyncAfter: true,
        stage,
      });
    }
  }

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
