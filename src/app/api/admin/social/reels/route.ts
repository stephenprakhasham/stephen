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
  buildYouTubeAuthUrl,
  disconnectYouTubeChannel,
  getYouTubeStatus,
  toggleYouTubeChannel,
} from "@/lib/youtube-social";
import {
  activateHundredSongRotation,
  addReelSong,
  buildFallbackReelCaption,
  computeTrendingAudioStats,
  deleteReelSong,
  dispatchGitHubRenderWorkflow,
  getCustomReelQueue,
  getLatestGitHubRenderRun,
  getMetaSocialStatus,
  getPendingInstagramReel,
  getPreparedReel,
  getReelEditOverride,
  getReelsSettings,
  getWhatsAppReelDeliveryHealth,
  listReelCandidates,
  listReelHistory,
  listReelSongs,
  pickNextReelCandidate,
  pickNextReelSong,
  resolveReelVoiceForRun,
  retryReelYouTubePublish,
  runDailyReelsPipeline,
  saveCustomReelQueue,
  savePreparedReel,
  saveReelEditOverride,
  saveReelsSettings,
  stitchDailyReel,
  toggleReelSong,
  type CustomReelMediaItem,
  type CustomReelQueue,
  type PreparedReel,
  type ReelsSettings,
} from "@/lib/social-reels";
import {
  generateAiStudioSlides,
  getAiSlideshowDraft,
  saveAiSlideshowDraft,
  type SlideshowScenePreset,
  type SlideshowTransitionStyle,
} from "@/lib/ai-slideshow";
import {
  listVideoEditingSkills,
  selectVideoEditingSkill,
} from "@/lib/video-skills";
import {
  syncTrendingTamilSong,
  syncTrendingTamilSongBatch,
} from "@/lib/trending-audio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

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

  const origin = new URL(req.url).origin;
  const [settings, history, candidates, pendingIg, songs, prepared, customQueue, editOverride, latestWorkerRun, youtubeStatus, waDeliveryHealth, aiSlideshowDraft] = await Promise.all([
    getReelsSettings(),
    listReelHistory(),
    listReelCandidates(),
    getPendingInstagramReel(),
    listReelSongs(),
    getPreparedReel(),
    getCustomReelQueue(),
    getReelEditOverride(),
    getLatestGitHubRenderRun().catch(() => null),
    getYouTubeStatus(origin).catch(() => null),
    getWhatsAppReelDeliveryHealth(),
    getAiSlideshowDraft(),
  ]);
  const nextCandidate = pickNextReelCandidate(
    candidates,
    settings.sourceMode,
    history,
    true,
    settings.categoryFilter
  );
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
        hasCustomVideo: Boolean(customQueue?.media?.some((m) => m.type === "video")),
      })
    : null;
  const nextSong = pickNextReelSong(songs, settings, history);

  return NextResponse.json({
    ok: true,
    status: {
      ...getMetaSocialStatus(),
      youtubeConfigured: Boolean(youtubeStatus?.envConfigured),
      youtubeConnected: Boolean(youtubeStatus?.connected),
      youtubeChannelTitle: youtubeStatus?.channelTitle || "",
      youtubeChannelHandle: youtubeStatus?.channelHandle || "",
      youtubeChannelId: youtubeStatus?.channelId || "",
      youtubeRedirectUri: youtubeStatus?.redirectUri || "",
      youtubeChannels: youtubeStatus?.channels || [],
      youtubeReason: youtubeStatus?.reason || "",
    },
    youtubeStatus,
    settings,
    eligibleCount: candidates.length,
    candidates: candidates.map((c) => ({
      candidateKey: c.candidateKey,
      title: c.title,
      shop: c.shop,
      kind: c.kind,
      category: c.category,
      price: c.price,
      mrp: c.mrp,
      imageUrl: c.imageUrl,
    })),
    aiSlideshowDraft,
    customQueue,
    editOverride,
    nextCandidate,
    nextCaptionPreview: nextCandidate ? buildFallbackReelCaption(nextCandidate) : "",
    predictedSkill,
    skills: listVideoEditingSkills(),
    songs,
    nextSong,
    trendingAudioStats: computeTrendingAudioStats(songs, settings),
    prepared,
    pendingIg,
    history,
    latestWorkerRun,
    waDeliveryHealth,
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
      | "sign_media_upload"
      | "save_custom_queue"
      | "clear_custom_queue"
      | "dispatch_worker"
      | "youtube_auth_url"
      | "disconnect_youtube"
      | "toggle_youtube_channel"
      | "retry_youtube"
      | "quick_edit_rerender"
      | "clear_edit_override"
      | "fetch_trending_song_now"
      | "batch_fetch_trending_songs"
      | "activate_song_rotation"
      | "generate_ai_slides"
      | "render_ai_slideshow";
    count?: number;
    historyId?: string;
    channelId?: string;
    enabled?: boolean;
    returnTo?: string;
    editOverride?: {
      candidateKey?: string;
      title?: string;
      price?: number;
      category?: string;
      customHookLine?: string;
      skillId?: string;
      themeId?: string;
      voiceName?: ReelVoiceName;
      dispatchNow?: boolean;
    };
    settings?: Partial<ReelsSettings>;
    prepared?: PreparedReel;
    voiceName?: ReelVoiceName;
    dryRun?: boolean;
    renderVideo?: boolean;
    audioSource?: string;
    name?: string;
    mediaType?: "video" | "image";
    customQueue?: {
      candidateKey?: string;
      customTitle?: string;
      customPrice?: number;
      customCategory?: string;
      media?: CustomReelMediaItem[];
    };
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
    const [candidates, history, pendingIg, prepared] = await Promise.all([
      listReelCandidates(),
      listReelHistory(),
      getPendingInstagramReel(),
      getPreparedReel(),
    ]);
    const nextCandidate = pickNextReelCandidate(
      candidates,
      saved.sourceMode,
      history,
      true,
      saved.categoryFilter
    );
    return NextResponse.json({
      ok: true,
      settings: saved,
      nextCandidate,
      nextCaptionPreview: nextCandidate ? buildFallbackReelCaption(nextCandidate) : "",
      pendingIg,
      prepared,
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
      body.voiceName === "attractive_mix" ||
      body.voiceName === "Zephyr" ||
      body.voiceName === "Leda" ||
      body.voiceName === "Orus" ||
      body.voiceName === "Sadachbia" ||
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

  if (body.action === "sign_media_upload") {
    const cfg = getCloudinaryConfig();
    if (!cfg) {
      return NextResponse.json(
        { ok: false, error: "Cloudinary credentials are not configured." },
        { status: 500 }
      );
    }
    const resourceType = body.mediaType === "video" ? "video" : "image";
    const timestamp = Math.floor(Date.now() / 1000);
    const cleanName = String(body.name || resourceType)
      .replace(/\.[a-z0-9]+$/i, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 32);
    const publicId = `${cleanName || resourceType}_${Date.now().toString(36)}`;
    const folder = "yaga-reels-custom";
    const signature = signCloudinaryParams(
      { folder, overwrite: true, public_id: publicId, timestamp },
      cfg.apiSecret
    );
    return NextResponse.json({
      ok: true,
      cloudName: cfg.cloudName,
      apiKey: cfg.apiKey,
      resourceType,
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/${resourceType}/upload`,
      folder,
      publicId,
      timestamp,
      signature,
    });
  }

  if (body.action === "save_custom_queue") {
    const rawMedia = Array.isArray(body.customQueue?.media) ? body.customQueue?.media : [];
    const validMedia: CustomReelMediaItem[] = rawMedia
      .filter((m) => m && (m.type === "video" || m.type === "image") && typeof m.url === "string" && m.url.startsWith("https://"))
      .slice(0, 8)
      .map((m, idx) => ({
        id: m.id || `cm_${Date.now().toString(36)}_${idx}`,
        type: m.type,
        url: m.url.trim(),
        publicId: m.publicId ? String(m.publicId).trim() : undefined,
        title: m.title ? String(m.title).trim().slice(0, 80) : undefined,
        durationSec: m.durationSec ? Number(m.durationSec) : undefined,
      }));
    if (validMedia.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Upload at least one valid video (.mp4/.mov) or image (.jpg/.png)." },
        { status: 400 }
      );
    }
    const queue: CustomReelQueue = {
      id: `cq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      candidateKey: body.customQueue?.candidateKey ? String(body.customQueue.candidateKey).trim() : undefined,
      customTitle: body.customQueue?.customTitle ? String(body.customQueue.customTitle).trim().slice(0, 100) : undefined,
      customPrice: body.customQueue?.customPrice ? Number(body.customQueue.customPrice) : undefined,
      customCategory: body.customQueue?.customCategory ? String(body.customQueue.customCategory).trim().slice(0, 50) : undefined,
      media: validMedia,
      createdAt: Date.now(),
    };
    await saveCustomReelQueue(queue);
    return NextResponse.json({ ok: true, customQueue: queue });
  }

  if (body.action === "clear_custom_queue") {
    await saveCustomReelQueue(null);
    return NextResponse.json({ ok: true, customQueue: null });
  }

  if (body.action === "generate_ai_slides") {
    const raw = (body as {
      slideshow?: {
        imageUrl?: string;
        productTitle?: string;
        price?: number;
        mrp?: number;
        showPriceBadge?: boolean;
        transitionStyle?: SlideshowTransitionStyle;
        slideDurationSec?: number;
        onlySceneId?: SlideshowScenePreset["id"];
      };
    }).slideshow;
    if (!raw?.imageUrl || !raw?.productTitle) {
      return NextResponse.json(
        { ok: false, error: "imageUrl and productTitle are required." },
        { status: 400 }
      );
    }
    const res = await generateAiStudioSlides({
      imageUrl: raw.imageUrl,
      productTitle: raw.productTitle,
      price: raw.price ? Number(raw.price) : undefined,
      mrp: raw.mrp ? Number(raw.mrp) : undefined,
      showPriceBadge: Boolean(raw.showPriceBadge),
      transitionStyle: raw.transitionStyle || "mixed",
      slideDurationSec: raw.slideDurationSec ? Number(raw.slideDurationSec) : 4,
      onlySceneId: raw.onlySceneId,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (body.action === "render_ai_slideshow") {
    const raw = (body as {
      slideshow?: {
        transitionStyle?: SlideshowTransitionStyle;
        slideDurationSec?: number;
        showPriceBadge?: boolean;
        candidateKey?: string;
        publishNow?: boolean;
      };
    }).slideshow;
    const draft = await getAiSlideshowDraft();
    if (!draft || !draft.slides?.length) {
      return NextResponse.json(
        { ok: false, error: "Generate the 5 AI Studio Slides first before rendering." },
        { status: 400 }
      );
    }
    const updatedDraft = {
      ...draft,
      transitionStyle: raw?.transitionStyle || draft.transitionStyle || "mixed",
      slideDurationSec: raw?.slideDurationSec ? Number(raw.slideDurationSec) : draft.slideDurationSec || 4,
      showPriceBadge: raw?.showPriceBadge !== undefined ? Boolean(raw.showPriceBadge) : draft.showPriceBadge,
      updatedAt: Date.now(),
    };
    await saveAiSlideshowDraft(updatedDraft);
    const queue: CustomReelQueue = {
      id: `cq_ai_slideshow_${Date.now().toString(36)}`,
      candidateKey: raw?.candidateKey || undefined,
      customTitle: updatedDraft.productTitle,
      customPrice: updatedDraft.price,
      media: updatedDraft.slides.map((s, idx) => ({
        id: `sld_${idx}_${s.sceneId}`,
        type: "image" as const,
        url: s.compositeUrl,
        publicId: s.bgPublicId,
        title: s.label,
        durationSec: updatedDraft.slideDurationSec,
      })),
      createdAt: Date.now(),
    };
    await Promise.all([saveCustomReelQueue(queue), savePreparedReel(null)]);
    const dis = await dispatchGitHubRenderWorkflow({
      mode: raw?.publishNow === false ? "dry_run" : "publish",
    });
    return NextResponse.json(
      {
        ok: dis.ok,
        draft: updatedDraft,
        customQueue: queue,
        dispatched: Boolean(dis.dispatched),
        actionsUrl: "actionsUrl" in dis ? dis.actionsUrl : undefined,
        reason: "reason" in dis ? dis.reason : undefined,
      },
      { status: dis.ok ? 200 : 400 }
    );
  }

  if (body.action === "dispatch_worker") {
    const dis = await dispatchGitHubRenderWorkflow({
      mode: body.workerMode || "prepare",
    });
    return NextResponse.json(dis, { status: dis.ok ? 200 : 400 });
  }

  if (body.action === "youtube_auth_url") {
    const origin = new URL(req.url).origin;
    const res = buildYouTubeAuthUrl({
      origin,
      returnTo: body.returnTo || "/yaga-hot-deals",
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (body.action === "disconnect_youtube") {
    await disconnectYouTubeChannel(body.channelId ? String(body.channelId).trim() : undefined);
    const origin = new URL(req.url).origin;
    const youtubeStatus = await getYouTubeStatus(origin).catch(() => null);
    return NextResponse.json({ ok: true, youtubeStatus });
  }

  if (body.action === "toggle_youtube_channel") {
    const channelId = String(body.channelId || "").trim();
    if (!channelId) {
      return NextResponse.json({ ok: false, error: "channelId is required." }, { status: 400 });
    }
    const ok = await toggleYouTubeChannel(channelId, body.enabled !== false);
    const origin = new URL(req.url).origin;
    const youtubeStatus = await getYouTubeStatus(origin).catch(() => null);
    return NextResponse.json({ ok, youtubeStatus }, { status: ok ? 200 : 404 });
  }

  if (body.action === "retry_youtube") {
    const id = String(body.historyId || "").trim();
    if (!id) {
      return NextResponse.json({ ok: false, error: "historyId is required." }, { status: 400 });
    }
    const res = await retryReelYouTubePublish(id);
    const history = await listReelHistory();
    return NextResponse.json({ ...res, history }, { status: res.ok ? 200 : 400 });
  }

  if (body.action === "quick_edit_rerender") {
    const eo = body.editOverride || {};
    const overrideRecord = {
      id: `eo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      candidateKey: eo.candidateKey ? String(eo.candidateKey).trim() : undefined,
      title: eo.title ? String(eo.title).trim().slice(0, 100) : undefined,
      price: Number(eo.price) > 0 ? Number(eo.price) : undefined,
      category: eo.category ? String(eo.category).trim().slice(0, 50) : undefined,
      customHookLine: eo.customHookLine ? String(eo.customHookLine).trim().slice(0, 80) : undefined,
      skillId: eo.skillId ? (String(eo.skillId).trim() as ReelsSettings["skillPreset"]) : undefined,
      themeId: eo.themeId ? (String(eo.themeId).trim() as ReelsSettings["themePreset"]) : undefined,
      voiceName: eo.voiceName,
      createdAt: Date.now(),
    };
    await Promise.all([saveReelEditOverride(overrideRecord), savePreparedReel(null)]);
    const dis =
      eo.dispatchNow !== false
        ? await dispatchGitHubRenderWorkflow({ mode: "publish" })
        : { ok: true, dispatched: false };
    return NextResponse.json({
      ok: dis.ok,
      editOverride: overrideRecord,
      dispatched: Boolean(dis.dispatched),
      actionsUrl: "actionsUrl" in dis ? dis.actionsUrl : undefined,
      reason: "reason" in dis ? dis.reason : undefined,
    });
  }

  if (body.action === "clear_edit_override") {
    await saveReelEditOverride(null);
    return NextResponse.json({ ok: true, editOverride: null });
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

  if (body.action === "fetch_trending_song_now") {
    const syncRes = await syncTrendingTamilSong({ force: true });
    const [songs, settings] = await Promise.all([listReelSongs(), getReelsSettings()]);
    return NextResponse.json(
      {
        ok: syncRes.ok,
        skipped: syncRes.skipped,
        reason: syncRes.reason,
        addedSong: syncRes.addedSong,
        retiredCount: syncRes.retiredCount,
        milestoneReached: syncRes.milestoneReached,
        songs,
        settings,
        trendingAudioStats: computeTrendingAudioStats(songs, settings),
      },
      { status: syncRes.ok ? 200 : 500 }
    );
  }

  if (body.action === "batch_fetch_trending_songs") {
    const count = Math.min(30, Math.max(1, Number(body.count) || 25));
    const batchRes = await syncTrendingTamilSongBatch({ count });
    const [songs, settings] = await Promise.all([listReelSongs(), getReelsSettings()]);
    return NextResponse.json(
      {
        ok: batchRes.ok,
        addedCount: batchRes.addedCount,
        addedSongs: batchRes.addedSongs,
        milestoneReached: batchRes.milestoneReached,
        reason: batchRes.reason,
        songs,
        settings,
        trendingAudioStats: computeTrendingAudioStats(songs, settings),
      },
      { status: batchRes.ok ? 200 : 500 }
    );
  }

  if (body.action === "activate_song_rotation") {
    const rot = await activateHundredSongRotation();
    const songs = await listReelSongs();
    return NextResponse.json({
      ok: true,
      activatedCount: rot.activatedCount,
      totalSongs: rot.totalSongs,
      songs,
      settings: rot.settings,
      trendingAudioStats: computeTrendingAudioStats(songs, rot.settings),
    });
  }

  return NextResponse.json({ ok: false, error: "Unknown action." }, { status: 400 });
}
