import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import {
  buildNativeTamilReelScript,
  generatePromoVoiceScript,
  synthesizeReelVoiceoverAudio,
  type ReelVoiceName,
} from "@/lib/audio-mixer";
import {
  getCloudinaryConfig,
  signCloudinaryParams,
  uploadAudioToCloudinary,
} from "@/lib/cloudinary";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import {
  addReelSong,
  buildFallbackReelCaption,
  deleteReelSong,
  dispatchGitHubRenderWorkflow,
  getMetaSocialStatus,
  getPendingInstagramReel,
  getPreparedReel,
  getReelsSettings,
  listReelCandidates,
  listReelHistory,
  listReelSongs,
  pickNextReelCandidate,
  pickNextReelSong,
  resolveReelVoiceForRun,
  runDailyReelsPipeline,
  saveReelsSettings,
  stitchDailyReel,
  toggleReelSong,
  type PreparedReel,
  type ReelsSettings,
} from "@/lib/social-reels";
import {
  listVideoEditingSkills,
  selectVideoEditingSkill,
} from "@/lib/video-skills";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function unauthorizedOrError(err: unknown) {
  const status = err instanceof AuthError ? err.status : 401;
  const message = err instanceof Error ? err.message : "Authentication required.";
  return NextResponse.json({ ok: false, error: message }, { status });
}

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    return unauthorizedOrError(err);
  }

  const [settings, history, candidates, pendingIg, songs, prepared] = await Promise.all([
    getReelsSettings(),
    listReelHistory(),
    listReelCandidates(),
    getPendingInstagramReel(),
    listReelSongs(),
    getPreparedReel(),
  ]);
  const nextCandidate = pickNextReelCandidate(candidates, settings.sourceMode, history);
  const recentSkillIds = history
    .filter((h) => !h.dryRun && h.skillId)
    .slice(0, 3)
    .map((h) => h.skillId as string);
  const predictedSkill = nextCandidate
    ? selectVideoEditingSkill({
        title: nextCandidate.title,
        category: nextCandidate.category,
        shop: nextCandidate.shop,
        kind: nextCandidate.kind,
        price: nextCandidate.price,
        mrp: nextCandidate.mrp,
        skillOverride: settings.skillPreset || "random",
        logoOverride: settings.logoVariant || "auto",
        recentSkillIds,
      })
    : null;
  const nextSong = pickNextReelSong(songs, settings, history);

  return NextResponse.json({
    ok: true,
    status: getMetaSocialStatus(),
    settings,
    eligibleCount: candidates.length,
    nextCandidate,
    nextCaptionPreview: nextCandidate ? buildFallbackReelCaption(nextCandidate) : "",
    predictedSkill,
    skills: listVideoEditingSkills(),
    songs,
    nextSong,
    prepared,
    pendingIg,
    history,
  });
}

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    return unauthorizedOrError(err);
  }

  const body = (await req.json().catch(() => null)) as {
    action?:
      | "save_settings"
      | "run_now"
      | "prepare_only"
      | "stitch_only"
      | "publish_prepared"
      | "finalize_ig"
      | "preview_voice"
      | "upload_audio"
      | "sign_audio_upload"
      | "register_song"
      | "toggle_song"
      | "delete_song"
      | "dispatch_worker";
    settings?: Partial<ReelsSettings>;
    prepared?: PreparedReel;
    voiceName?: ReelVoiceName;
    dryRun?: boolean;
    renderVideo?: boolean;
    audioSource?: string;
    name?: string;
    song?: {
      id?: string;
      title?: string;
      publicId?: string;
      secureUrl?: string;
      durationSec?: number;
      moodTag?: string;
      active?: boolean;
    };
    workerMode?: "prepare" | "dry_run" | "publish";
  } | null;

  if (!body?.action) {
    return NextResponse.json(
      { ok: false, error: "action is required." },
      { status: 400 }
    );
  }

  if (body.action === "save_settings") {
    const saved = await saveReelsSettings(body.settings || {});
    const [candidates, history, pendingIg] = await Promise.all([
      listReelCandidates(),
      listReelHistory(),
      getPendingInstagramReel(),
    ]);
    const nextCandidate = pickNextReelCandidate(candidates, saved.sourceMode, history);
    return NextResponse.json({
      ok: true,
      settings: saved,
      nextCandidate,
      nextCaptionPreview: nextCandidate ? buildFallbackReelCaption(nextCandidate) : "",
      pendingIg,
    });
  }

  if (body.action === "prepare_only") {
    const result = await runDailyReelsPipeline({
      stage: "prepare",
      dryRun: Boolean(body.dryRun),
      renderVideo: Boolean(body.renderVideo),
      trigger: "manual",
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  }

  if (body.action === "stitch_only") {
    const result = body.prepared
      ? await stitchDailyReel({
          dryRun: Boolean(body.dryRun),
          renderVideo: Boolean(body.renderVideo),
          preparedOverride: body.prepared,
        })
      : await runDailyReelsPipeline({
          stage: "stitch",
          dryRun: Boolean(body.dryRun),
          renderVideo: Boolean(body.renderVideo),
          trigger: "manual",
        });
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  }

  if (body.action === "preview_voice") {
    const [settings, candidates, history] = await Promise.all([
      getReelsSettings(),
      listReelCandidates(),
      listReelHistory(),
    ]);
    const requestedVoice: ReelVoiceName =
      body.voiceName === "auto_alternate" ||
      body.voiceName === "Puck" ||
      body.voiceName === "Aoede" ||
      body.voiceName === "Fenrir" ||
      body.voiceName === "Kore" ||
      body.voiceName === "tamil_female" ||
      body.voiceName === "tamil_male"
        ? body.voiceName
        : settings.voiceName || "auto_alternate";
    const resolvedPreviewVoice = resolveReelVoiceForRun(requestedVoice, history);
    const voiceName = resolvedPreviewVoice.voiceName;
    const next = pickNextReelCandidate(candidates, settings.sourceMode, history);
    const heroSummary = next
      ? {
          title: next.title,
          category: next.category,
          price: next.price,
          mrp: next.mrp,
          shop: next.shop,
        }
      : {
          title: "YAGA Mega Flash Offer",
          category: "Hot Deals",
          shop: "hot_deals" as const,
        };
    const script = next
      ? await generatePromoVoiceScript(heroSummary, [], false)
      : "Vanakkam! YAGA'S MART-il inraiya Mega Flash Offer! Cash on Delivery vasadhiyudan udanadiyaga WhatsApp number 97876 08569-il order pannunga!";
    const tamilScript = buildNativeTamilReelScript(heroSummary, []);
    const voiceRes = await synthesizeReelVoiceoverAudio({
      script,
      tamilScript,
      voiceName,
      dryRun: false,
    });
    if (!voiceRes) {
      return NextResponse.json(
        {
          ok: false,
          error: "AI voice synthesis failed on all providers. Please retry.",
          script,
          voiceName,
        },
        { status: 500 }
      );
    }
    return NextResponse.json({
      ok: true,
      voiceName,
      voiceEngineUsed: voiceRes.engine,
      script: voiceRes.spokenScript,
      audioDataUri: voiceRes.dataUri,
    });
  }

  if (body.action === "publish_prepared" || body.action === "run_now") {
    const result = await runDailyReelsPipeline({
      stage: body.action === "publish_prepared" ? "publish" : "all",
      dryRun: Boolean(body.dryRun),
      renderVideo: Boolean(body.renderVideo),
      trigger: "manual",
    });
    const [history, pendingIg] = await Promise.all([
      listReelHistory(),
      getPendingInstagramReel(),
    ]);
    return NextResponse.json(
      { ...result, history, pendingIg },
      { status: result.ok ? 200 : 400 }
    );
  }

  if (body.action === "finalize_ig") {
    const result = await runDailyReelsPipeline({
      stage: "ig-finalize",
      dryRun: Boolean(body.dryRun),
      trigger: "manual",
    });
    const [history, pendingIg] = await Promise.all([
      listReelHistory(),
      getPendingInstagramReel(),
    ]);
    return NextResponse.json(
      { ...result, history, pendingIg },
      { status: result.ok ? 200 : 400 }
    );
  }

  if (body.action === "sign_audio_upload") {
    const cfg = getCloudinaryConfig();
    if (!cfg) {
      return NextResponse.json(
        { ok: false, error: "Cloudinary credentials are not configured." },
        { status: 500 }
      );
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const cleanName = String(body.name || "song")
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 32);
    const publicId = `${cleanName || "song"}_${Date.now().toString(36)}`;
    const folder = "yaga-audio";
    const signature = signCloudinaryParams(
      { folder, overwrite: true, public_id: publicId, timestamp },
      cfg.apiSecret
    );
    return NextResponse.json({
      ok: true,
      cloudName: cfg.cloudName,
      apiKey: cfg.apiKey,
      folder,
      publicId,
      timestamp,
      signature,
    });
  }

  if (body.action === "register_song") {
    const s = body.song;
    if (!s?.publicId || !s?.secureUrl) {
      return NextResponse.json(
        { ok: false, error: "song.publicId and song.secureUrl are required." },
        { status: 400 }
      );
    }
    const created = await addReelSong({
      title: s.title || "Uploaded Song",
      publicId: s.publicId,
      secureUrl: s.secureUrl,
      durationSec: s.durationSec,
      moodTag: s.moodTag,
    });
    const currentSettings = await getReelsSettings();
    const updatedSettings =
      currentSettings.songMode === "built_in"
        ? await saveReelsSettings({
            audioPreset: "custom",
            customAudioPublicId: created.publicId,
            songMode: "auto_rotate",
          })
        : currentSettings;
    const songs = await listReelSongs();
    return NextResponse.json({ ok: true, song: created, songs, settings: updatedSettings });
  }

  if (body.action === "toggle_song") {
    const id = body.song?.id;
    if (!id) {
      return NextResponse.json({ ok: false, error: "song.id is required." }, { status: 400 });
    }
    const updated = await toggleReelSong(id, body.song?.active !== false);
    const songs = await listReelSongs();
    return NextResponse.json({ ok: Boolean(updated), song: updated, songs });
  }

  if (body.action === "delete_song") {
    const id = body.song?.id;
    if (!id) {
      return NextResponse.json({ ok: false, error: "song.id is required." }, { status: 400 });
    }
    await deleteReelSong(id);
    const songs = await listReelSongs();
    return NextResponse.json({ ok: true, songs });
  }

  if (body.action === "dispatch_worker") {
    const dis = await dispatchGitHubRenderWorkflow({
      mode: body.workerMode || "prepare",
    });
    return NextResponse.json(dis, { status: dis.ok ? 200 : 400 });
  }

  if (body.action === "upload_audio") {
    const source = String(body.audioSource || "").trim();
    if (!source || (!source.startsWith("https://") && !source.startsWith("data:audio/") && !source.startsWith("data:video/"))) {
      return NextResponse.json(
        { ok: false, error: "Provide an MP3/WAV file or valid https:// audio URL." },
        { status: 400 }
      );
    }
    const cleanName = String(body.name || "custom_song")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 32);
    const up = await uploadAudioToCloudinary(source, `${cleanName}_${Date.now()}`, {
      folder: "yaga-audio",
    });
    if (!up.ok || !up.publicId) {
      return NextResponse.json(
        { ok: false, error: up.reason || "Audio upload failed." },
        { status: 500 }
      );
    }
    const songEntry = await addReelSong({
      title: String(body.name || "Custom Song").replace(/\.[a-z0-9]+$/i, ""),
      publicId: up.publicId,
      secureUrl:
        up.secureUrl ||
        `https://res.cloudinary.com/${encodeURIComponent(
          getCloudinaryConfig()?.cloudName || ""
        )}/video/upload/${up.publicId}.mp3`,
    });
    const saved = await saveReelsSettings({
      audioPreset: "custom",
      customAudioPublicId: up.publicId,
      songMode: "auto_rotate",
    });
    const songs = await listReelSongs();
    return NextResponse.json({
      ok: true,
      settings: saved,
      audioPublicId: up.publicId,
      song: songEntry,
      songs,
    });
  }

  return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
}
