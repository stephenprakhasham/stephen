import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import {
  analyzeReelImageWithGeminiVision,
  buildNativeTamilReelScript,
  generatePromoVoiceScript,
  generateRichTamilReelScript,
  isMaleReelVoice,
  mixMasterReelAudioWav,
  synthesizeGeminiVoicePcm,
  synthesizeReelVoiceoverFitted,
  type GeminiVoiceName,
  type ReelVoiceName,
} from "@/lib/audio-mixer";
import {
  buildCleanZoomCardUrl,
  buildSegmentClipUrl,
  buildStitchedMasterVideoUrl,
  buildStudioReelFrameSvg,
  getCloudinaryConfig,
  selectReelThemePalette,
  uploadAudioToCloudinary,
  uploadImageToCloudinary,
  uploadVideoToCloudinary,
  type ReelThemePalette,
  type ReelThemePreset,
} from "@/lib/cloudinary";
import {
  finalizeInstagramReelContainer,
  publishFacebookReel,
  publishInstagramReel,
  type MetaSocialPublishResult,
} from "@/lib/meta-social";
import {
  formatYouTubeShortMetadata,
  listStoredYouTubeAccounts,
  publishYouTubeShortAllChannels,
  sanitizeYouTubePrivacy,
  type YouTubeChannelPublishOutcome,
  type YouTubePrivacyStatus,
  type YouTubePublishResult,
} from "@/lib/youtube-social";
import { rtdbGet, rtdbSet } from "@/lib/whatsapp-bot";
import {
  sendWhatsAppTemplate,
  sendWhatsAppText,
  sendWhatsAppVideo,
  sendWhatsAppVideoById,
  sendWhatsAppVideoTemplate,
  uploadWhatsAppMedia,
  type WhatsAppSendResult,
} from "@/lib/whatsapp-cloud";
import { listLocalChats } from "@/lib/whatsapp-store";
import {
  listVideoEditingSkills,
  selectUniqueReelArchetype,
  selectVideoEditingSkill,
  type BrandLogoVariant,
  type ReelArchetypeId,
  type SelectedVideoSkill,
  type VideoEditingSkillId,
} from "@/lib/video-skills";
import {
  buildCommercialTimeline,
  type EditingTimelineDocument,
} from "@/lib/video-timeline";
import { validateCommercialTimeline } from "@/lib/timeline-validator";

const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app";
const STORE_PHONE = "+91 97876 08569";
const DEFAULT_OWNER_WHATSAPP = "917406624874";
const LOCAL_REELS_FILE = path.join(process.cwd(), ".data", "social-reels.json");
const MAX_HISTORY_ENTRIES = 300;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ReelSourceMode = "all" | "hot_deals" | "banners" | "wholesale";
export type ReelWhatsAppMode = "owner_forward" | "active_24h" | "none";
export type ReelsAudioPreset = "tamil_kuthu" | "flash_sfx" | "pop_groove" | "custom";
export type ReelSongMode = "auto_rotate" | "pin_song" | "built_in";
export type ReelCaptionStyleId =
  | "viral_pop"
  | "glass_karaoke"
  | "neon_impact"
  | "editorial_luxe"
  | "headline_card";
export type ReelLayoutArchitecture =
  | "apple_takeover"
  | "anamorphic_film"
  | "macro_hud_loupe"
  | "split_magazine";

export type ReelProductionMode =
  | "cinematic_standard"
  | "hybrid_cinematic_pro"
  | "generative_film_studio";

export interface TimedCaptionSegment {
  startSec: number;
  endSec: number;
  text: string;
  words: string[];
}

export type { BrandLogoVariant, GeminiVoiceName, ReelThemePreset, ReelVoiceName, VideoEditingSkillId };

export interface ReelSongClip {
  id: string;
  title: string;
  publicId: string;
  secureUrl: string;
  durationSec?: number;
  moodTag?: string;
  source?: "manual" | "auto_trending";
  externalKey?: string;
  artist?: string;
  sourceUrl?: string;
  autoInactivateAt?: number;
  pinnedUntil?: number;
  archivedForRotation?: boolean;
  retiredAt?: number;
  active: boolean;
  createdAt: number;
}

export interface TrendingAudioStats {
  totalSongs: number;
  autoSongs: number;
  activeSongs: number;
  archivedSongs: number;
  targetPool: number;
  intervalDays: number;
  autoTrendingAudio: boolean;
  pinnedSongId?: string;
  pinnedSongTitle?: string;
  pinnedUntil?: number;
  lastTrendingSyncAt?: number;
  masterRotationActivatedAt?: number;
}

export interface ReelsSettings {
  enabled: boolean;
  sourceMode: ReelSourceMode;
  categoryFilter?: string;
  postToInstagram: boolean;
  postToFacebook: boolean;
  postToYouTube: boolean;
  youtubePrivacy?: YouTubePrivacyStatus;
  whatsappMode: ReelWhatsAppMode;
  ownerPhone: string;
  durationSec: number;
  audioPreset?: ReelsAudioPreset;
  customAudioPublicId?: string;
  songMode?: ReelSongMode;
  pinnedSongId?: string;
  autoTrendingAudio?: boolean;
  autoTrendingIntervalDays?: number;
  autoTrendingMaxPool?: number;
  lastTrendingSyncAt?: number;
  masterRotationActivatedAt?: number;
  themePreset?: ReelThemePreset;
  skillPreset?: VideoEditingSkillId;
  logoVariant?: BrandLogoVariant;
  voiceEnabled?: boolean;
  voiceName?: ReelVoiceName;
  useMotionStudioWorker?: boolean;
  productionMode?: ReelProductionMode;
  aiSlideshowMode?: boolean;
  updatedAt: number;
}

export interface ReelCandidate {
  id: string;
  candidateKey: string;
  kind: "product" | "banner";
  shop: "hot_deals" | "wholesale";
  title: string;
  subtitle?: string;
  category: string;
  price?: number;
  mrp?: number;
  imageUrl: string;
  linkUrl: string;
}

export const CURRENT_STUDIO_VERSION = "v9.0";

export interface WhatsAppReelDeliveryHealth {
  status: string;
  errorCode?: number;
  errorMessage?: string;
  wamid?: string;
  recipient?: string;
  updatedAt: number;
}

export async function getWhatsAppReelDeliveryHealth(): Promise<WhatsAppReelDeliveryHealth | null> {
  return rtdbGet<WhatsAppReelDeliveryHealth>("marketing/reelsWaHealth").catch(() => null);
}

export interface PreparedReel {
  candidate: ReelCandidate;
  caption: string;
  videoUrl: string;
  waVideoUrl?: string;
  cloudinaryPublicId?: string;
  segmentPublicIds?: string[];
  audioPublicId?: string;
  backingSongPublicId?: string;
  songPublicId?: string;
  songTitle?: string;
  durationSec?: number;
  themeId?: string;
  archetypeId?: ReelArchetypeId;
  scriptAngleIndex?: number;
  skillId?: Exclude<VideoEditingSkillId, "auto" | "random">;
  skillName?: string;
  layoutArch?: ReelLayoutArchitecture;
  captionStyle?: ReelCaptionStyleId;
  logoVariant?: Exclude<BrandLogoVariant, "auto">;
  renderEngine?: "path_a_worker" | "cloudinary";
  studioVersion?: string;
  settingsUpdatedAt?: number;
  voiceScript?: string;
  voiceEnabled?: boolean;
  voiceName?: string;
  voiceEngineUsed?: string;
  voiceDurationSec?: number;
  voiceGender?: "male" | "female";
  customQueueId?: string;
  keyframeSheetUrl?: string;
  customHookLine?: string;
  editOverrideId?: string;
  stitched?: boolean;
  preparedAt: number;
}

export interface ReelEditOverride {
  id: string;
  candidateKey?: string;
  title?: string;
  price?: number;
  category?: string;
  customHookLine?: string;
  skillId?: VideoEditingSkillId;
  themeId?: ReelThemePreset;
  voiceName?: ReelVoiceName;
  createdAt: number;
}

export interface CustomReelMediaItem {
  id: string;
  type: "video" | "image";
  url: string;
  publicId?: string;
  title?: string;
  durationSec?: number;
}

export interface CustomReelQueue {
  id: string;
  candidateKey?: string;
  customTitle?: string;
  customPrice?: number;
  customCategory?: string;
  media: CustomReelMediaItem[];
  createdAt: number;
}

export interface PendingInstagramReel {
  containerId: string;
  igUserId?: string;
  historyId: string;
  candidateKey: string;
  title: string;
  createdAt: number;
}

export interface ReelHistoryEntry {
  id: string;
  candidateKey: string;
  title: string;
  kind: "product" | "banner";
  shop: "hot_deals" | "wholesale";
  category: string;
  videoUrl: string;
  caption: string;
  durationSec?: number;
  themeId?: string;
  archetypeId?: ReelArchetypeId;
  scriptAngleIndex?: number;
  skillId?: Exclude<VideoEditingSkillId, "auto">;
  layoutArch?: ReelLayoutArchitecture;
  captionStyle?: ReelCaptionStyleId;
  songPublicId?: string;
  songTitle?: string;
  keyframeSheetUrl?: string;
  customHookLine?: string;
  renderEngine?: "path_a_worker" | "cloudinary";
  voiceEnabled?: boolean;
  voiceName?: string;
  voiceGender?: "male" | "female";
  dryRun: boolean;
  createdAt: number;
  instagram: MetaSocialPublishResult;
  facebook: MetaSocialPublishResult;
  youtube?: YouTubePublishResult;
  whatsapp: {
    mode: ReelWhatsAppMode;
    sentCount: number;
    results: WhatsAppSendResult[];
  };
}

interface LocalReelsState {
  settings: ReelsSettings;
  songs?: ReelSongClip[];
  prepared: PreparedReel | null;
  customQueue?: CustomReelQueue | null;
  editOverride?: ReelEditOverride | null;
  pendingIg?: PendingInstagramReel | PendingInstagramReel[] | null;
  history: ReelHistoryEntry[];
}

interface RawFirebaseBanner {
  id?: string;
  title?: string;
  subtitle?: string;
  ctaText?: string;
  category?: string;
  status?: string;
  hasImage?: boolean;
  imageVersion?: string | number;
}

interface RawFirebaseProduct {
  id?: string;
  name?: string;
  description?: string;
  category?: string;
  price?: number | string;
  mrp?: number | string;
  status?: string;
  hasImage?: boolean;
  imageVersion?: string | number;
}

export function defaultReelsSettings(): ReelsSettings {
  return {
    enabled: true,
    sourceMode: "all",
    postToInstagram: true,
    postToFacebook: true,
    postToYouTube: true,
    youtubePrivacy: "public",
    whatsappMode: "owner_forward",
    ownerPhone: process.env.REEL_WHATSAPP_OWNER_PHONE?.trim() || DEFAULT_OWNER_WHATSAPP,
    durationSec: 31,
    audioPreset: "tamil_kuthu",
    songMode: "auto_rotate",
    autoTrendingAudio: true,
    autoTrendingIntervalDays: 3,
    autoTrendingMaxPool: 100,
    themePreset: "auto_rotate",
    skillPreset: "random",
    logoVariant: "auto",
    voiceEnabled: true,
    voiceName: "auto_alternate",
    useMotionStudioWorker: true,
    productionMode: "hybrid_cinematic_pro",
    updatedAt: Date.now(),
  };
}

export function resolveReelAudioId(
  settings: ReelsSettings,
  fallbackId?: string
): string {
  if (settings.audioPreset === "custom" && settings.customAudioPublicId) {
    return settings.customAudioPublicId;
  }
  if (settings.audioPreset === "flash_sfx") return "yaga-audio/sfx-hype-128";
  if (settings.audioPreset === "pop_groove") return "yaga-audio/promo-groove-1";
  if (settings.audioPreset === "tamil_kuthu") return "yaga-audio/tamil-kuthu-sfx";
  return fallbackId || "yaga-audio/tamil-kuthu-sfx";
}

async function readLocalReelsState(): Promise<LocalReelsState> {
  try {
    const raw = await fs.readFile(LOCAL_REELS_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalReelsState>;
    return {
      settings: { ...defaultReelsSettings(), ...(parsed.settings || {}) },
      songs: Array.isArray(parsed.songs) ? parsed.songs : [],
      customQueue: parsed.customQueue || null,
      prepared: parsed.prepared || null,
      pendingIg: parsed.pendingIg || null,
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return { settings: defaultReelsSettings(), songs: [], prepared: null, pendingIg: null, history: [] };
  }
}

async function writeLocalReelsState(state: LocalReelsState): Promise<void> {
  try {
    await fs.mkdir(path.dirname(LOCAL_REELS_FILE), { recursive: true });
    await fs.writeFile(LOCAL_REELS_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Vercel serverless may have a read-only disk; Firebase RTDB handles durable storage.
  }
}

export async function getReelsSettings(): Promise<ReelsSettings> {
  const [local, remote] = await Promise.all([
    readLocalReelsState(),
    rtdbGet<Partial<ReelsSettings>>("marketing/reelsConfig"),
  ]);
  const merged = {
    ...defaultReelsSettings(),
    ...local.settings,
    ...(remote && typeof remote === "object" ? remote : {}),
  };
  return {
    ...merged,
    postToYouTube: merged.postToYouTube !== false,
    youtubePrivacy: sanitizeYouTubePrivacy(merged.youtubePrivacy),
    categoryFilter: typeof merged.categoryFilter === "string" ? merged.categoryFilter.trim() : "",
    durationSec: Math.min(45, Math.max(30, Number(merged.durationSec) || 31)),
    themePreset: merged.themePreset || "auto_rotate",
    skillPreset: merged.skillPreset || "auto",
    logoVariant: merged.logoVariant || "auto",
    songMode: merged.songMode || (merged.audioPreset === "custom" ? "auto_rotate" : "built_in"),
    autoTrendingAudio: merged.autoTrendingAudio !== false,
    autoTrendingIntervalDays: Math.max(1, Math.min(30, Number(merged.autoTrendingIntervalDays) || 3)),
    autoTrendingMaxPool: Math.max(10, Math.min(500, Number(merged.autoTrendingMaxPool) || 100)),
    voiceEnabled: merged.voiceEnabled !== false,
    voiceName: merged.voiceName || "auto_alternate",
    useMotionStudioWorker: merged.useMotionStudioWorker !== false,
    productionMode:
      merged.productionMode === "cinematic_standard" ||
      merged.productionMode === "hybrid_cinematic_pro" ||
      merged.productionMode === "generative_film_studio"
        ? merged.productionMode
        : "hybrid_cinematic_pro",
  };
}

function normalizeWhatsAppPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export async function saveReelsSettings(
  patch: Partial<ReelsSettings>
): Promise<ReelsSettings> {
  const current = await getReelsSettings();
  const normalizedPatchPhone =
    typeof patch.ownerPhone === "string" ? normalizeWhatsAppPhone(patch.ownerPhone) : "";
  const next: ReelsSettings = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
    sourceMode:
      patch.sourceMode === "hot_deals" ||
      patch.sourceMode === "banners" ||
      patch.sourceMode === "wholesale" ||
      patch.sourceMode === "all"
        ? patch.sourceMode
        : current.sourceMode,
    categoryFilter:
      typeof patch.categoryFilter === "string"
        ? patch.categoryFilter.trim().slice(0, 60)
        : current.categoryFilter || "",
    postToInstagram:
      patch.postToInstagram !== undefined
        ? Boolean(patch.postToInstagram)
        : current.postToInstagram,
    postToFacebook:
      patch.postToFacebook !== undefined
        ? Boolean(patch.postToFacebook)
        : current.postToFacebook,
    postToYouTube:
      patch.postToYouTube !== undefined
        ? Boolean(patch.postToYouTube)
        : current.postToYouTube !== false,
    aiSlideshowMode:
      patch.aiSlideshowMode !== undefined
        ? Boolean(patch.aiSlideshowMode)
        : Boolean(current.aiSlideshowMode),
    youtubePrivacy:
      patch.youtubePrivacy !== undefined
        ? sanitizeYouTubePrivacy(patch.youtubePrivacy)
        : sanitizeYouTubePrivacy(current.youtubePrivacy),
    whatsappMode:
      patch.whatsappMode === "owner_forward" ||
      patch.whatsappMode === "active_24h" ||
      patch.whatsappMode === "none"
        ? patch.whatsappMode
        : current.whatsappMode,
    ownerPhone:
      normalizedPatchPhone.length >= 10
        ? normalizedPatchPhone
        : normalizeWhatsAppPhone(current.ownerPhone),
    durationSec:
      patch.durationSec !== undefined
        ? Math.min(45, Math.max(30, Number(patch.durationSec) || 31))
        : Math.max(30, current.durationSec || 31),
    audioPreset:
      patch.audioPreset === "tamil_kuthu" ||
      patch.audioPreset === "flash_sfx" ||
      patch.audioPreset === "pop_groove" ||
      patch.audioPreset === "custom"
        ? patch.audioPreset
        : current.audioPreset || "tamil_kuthu",
    customAudioPublicId:
      typeof patch.customAudioPublicId === "string"
        ? patch.customAudioPublicId.trim() || undefined
        : current.customAudioPublicId,
    themePreset:
      patch.themePreset === "auto_rotate" ||
      patch.themePreset === "royal_gold" ||
      patch.themePreset === "cyber_emerald" ||
      patch.themePreset === "crimson_luxe" ||
      patch.themePreset === "midnight_cyan"
        ? patch.themePreset
        : current.themePreset || "auto_rotate",
    skillPreset:
      patch.skillPreset === "auto" ||
      patch.skillPreset === "random" ||
      listVideoEditingSkills().some((s) => s.id === patch.skillPreset)
        ? patch.skillPreset
        : current.skillPreset || "auto",
    logoVariant:
      patch.logoVariant === "auto" ||
      patch.logoVariant === "royal_crest" ||
      patch.logoVariant === "neon_crest" ||
      patch.logoVariant === "minimal_luxe"
        ? patch.logoVariant
        : current.logoVariant || "auto",
    songMode:
      patch.songMode === "auto_rotate" ||
      patch.songMode === "pin_song" ||
      patch.songMode === "built_in"
        ? patch.songMode
        : current.songMode || "built_in",
    pinnedSongId:
      patch.pinnedSongId === ""
        ? undefined
        : typeof patch.pinnedSongId === "string"
          ? patch.pinnedSongId.trim() || undefined
          : current.pinnedSongId,
    autoTrendingAudio:
      patch.autoTrendingAudio !== undefined
        ? Boolean(patch.autoTrendingAudio)
        : current.autoTrendingAudio !== false,
    autoTrendingIntervalDays:
      patch.autoTrendingIntervalDays !== undefined
        ? Math.max(1, Math.min(30, Number(patch.autoTrendingIntervalDays) || 3))
        : current.autoTrendingIntervalDays || 3,
    autoTrendingMaxPool:
      patch.autoTrendingMaxPool !== undefined
        ? Math.max(10, Math.min(500, Number(patch.autoTrendingMaxPool) || 100))
        : current.autoTrendingMaxPool || 100,
    lastTrendingSyncAt:
      typeof patch.lastTrendingSyncAt === "number"
        ? patch.lastTrendingSyncAt
        : current.lastTrendingSyncAt,
    masterRotationActivatedAt:
      typeof patch.masterRotationActivatedAt === "number"
        ? patch.masterRotationActivatedAt
        : current.masterRotationActivatedAt,
    voiceEnabled:
      patch.voiceEnabled !== undefined
        ? Boolean(patch.voiceEnabled)
        : current.voiceEnabled !== false,
    voiceName:
      patch.voiceName === "auto_alternate" ||
      patch.voiceName === "attractive_mix" ||
      patch.voiceName === "Zephyr" ||
      patch.voiceName === "Leda" ||
      patch.voiceName === "Orus" ||
      patch.voiceName === "Sadachbia" ||
      patch.voiceName === "Kore" ||
      patch.voiceName === "Puck" ||
      patch.voiceName === "Aoede" ||
      patch.voiceName === "Fenrir" ||
      patch.voiceName === "tamil_female" ||
      patch.voiceName === "tamil_male"
        ? patch.voiceName
        : current.voiceName || "auto_alternate",
    useMotionStudioWorker:
      patch.useMotionStudioWorker !== undefined
        ? Boolean(patch.useMotionStudioWorker)
        : current.useMotionStudioWorker !== false,
    productionMode:
      patch.productionMode === "cinematic_standard" ||
      patch.productionMode === "hybrid_cinematic_pro" ||
      patch.productionMode === "generative_film_studio"
        ? patch.productionMode
        : current.productionMode || "hybrid_cinematic_pro",
    updatedAt: Date.now(),
  };

  const creativeChanged =
    next.sourceMode !== current.sourceMode ||
    (next.categoryFilter || "") !== (current.categoryFilter || "") ||
    next.durationSec !== current.durationSec ||
    next.themePreset !== current.themePreset ||
    next.skillPreset !== current.skillPreset ||
    next.logoVariant !== current.logoVariant ||
    next.voiceEnabled !== current.voiceEnabled ||
    next.voiceName !== current.voiceName ||
    next.songMode !== current.songMode ||
    (next.pinnedSongId || "") !== (current.pinnedSongId || "") ||
    next.audioPreset !== current.audioPreset ||
    (next.customAudioPublicId || "") !== (current.customAudioPublicId || "") ||
    next.productionMode !== current.productionMode ||
    next.useMotionStudioWorker !== current.useMotionStudioWorker;

  const state = await readLocalReelsState();
  state.settings = next;
  if (creativeChanged) {
    state.prepared = null;
  }
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet("marketing/reelsConfig", next),
    ...(creativeChanged ? [rtdbSet("marketing/reelsPrepared", null)] : []),
  ]);
  return next;
}

export async function listReelHistory(): Promise<ReelHistoryEntry[]> {
  const [local, remote] = await Promise.all([
    readLocalReelsState(),
    rtdbGet<Record<string, ReelHistoryEntry>>("marketing/reelsHistory"),
  ]);
  const merged = new Map<string, ReelHistoryEntry>();
  for (const item of local.history) {
    if (item?.id) merged.set(item.id, item);
  }
  if (remote && typeof remote === "object") {
    for (const [id, item] of Object.entries(remote)) {
      if (item && (item.id || id)) {
        merged.set(item.id || id, { ...item, id: item.id || id });
      }
    }
  }
  return [...merged.values()]
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, MAX_HISTORY_ENTRIES);
}

async function saveReelHistoryEntry(entry: ReelHistoryEntry): Promise<void> {
  const state = await readLocalReelsState();
  state.history = [entry, ...state.history.filter((x) => x.id !== entry.id)].slice(
    0,
    MAX_HISTORY_ENTRIES
  );
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet(`marketing/reelsHistory/${entry.id}`, entry),
  ]);
}

export async function getPreparedReel(): Promise<PreparedReel | null> {
  const [local, remote] = await Promise.all([
    readLocalReelsState(),
    rtdbGet<PreparedReel>("marketing/reelsPrepared"),
  ]);
  const candidate = remote?.preparedAt && (!local.prepared || remote.preparedAt >= local.prepared.preparedAt)
    ? remote
    : local.prepared;
  if (!candidate) return null;
  if (Date.now() - candidate.preparedAt > 12 * 60 * 60 * 1000) return null;
  if (candidate.renderEngine === "path_a_worker" && candidate.studioVersion !== CURRENT_STUDIO_VERSION) {
    return null;
  }
  return candidate;
}

export async function savePreparedReel(prepared: PreparedReel | null): Promise<void> {
  const state = await readLocalReelsState();
  state.prepared = prepared;
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet("marketing/reelsPrepared", prepared),
  ]);
}

export async function getCustomReelQueue(): Promise<CustomReelQueue | null> {
  const [local, remote] = await Promise.all([
    readLocalReelsState(),
    rtdbGet<CustomReelQueue>("marketing/reelsCustomQueue"),
  ]);
  const candidate =
    remote?.createdAt && (!local.customQueue || remote.createdAt >= local.customQueue.createdAt)
      ? remote
      : local.customQueue || null;
  if (!candidate || !Array.isArray(candidate.media) || candidate.media.length === 0) return null;
  if (Date.now() - candidate.createdAt > 7 * 24 * 60 * 60 * 1000) return null;
  return candidate;
}

export async function saveCustomReelQueue(queue: CustomReelQueue | null): Promise<void> {
  const state = await readLocalReelsState();
  state.customQueue = queue;
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet("marketing/reelsCustomQueue", queue),
  ]);
}

export async function getReelEditOverride(): Promise<ReelEditOverride | null> {
  const [local, remote] = await Promise.all([
    readLocalReelsState(),
    rtdbGet<ReelEditOverride>("marketing/reelsEditOverride"),
  ]);
  const candidate =
    remote?.createdAt && (!local.editOverride || remote.createdAt >= local.editOverride.createdAt)
      ? remote
      : local.editOverride || null;
  if (!candidate?.id) return null;
  if (Date.now() - candidate.createdAt > 24 * 60 * 60 * 1000) return null;
  return candidate;
}

export async function saveReelEditOverride(override: ReelEditOverride | null): Promise<void> {
  const state = await readLocalReelsState();
  state.editOverride = override;
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet("marketing/reelsEditOverride", override),
  ]);
}

export async function listReelSongs(): Promise<ReelSongClip[]> {
  const [local, remote] = await Promise.all([
    readLocalReelsState(),
    rtdbGet<Record<string, ReelSongClip | null>>("marketing/reelsSongs"),
  ]);
  const map = new Map<string, ReelSongClip>();
  for (const s of local.songs || []) {
    if (s && s.id && s.publicId) map.set(s.id, s);
  }
  if (remote && typeof remote === "object") {
    for (const [id, s] of Object.entries(remote)) {
      if (s && s.publicId) map.set(s.id || id, { ...s, id: s.id || id });
      else map.delete(id);
    }
  }
  return [...map.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function addReelSong(input: {
  title: string;
  publicId: string;
  secureUrl: string;
  durationSec?: number;
  moodTag?: string;
  source?: "manual" | "auto_trending";
  externalKey?: string;
  artist?: string;
  sourceUrl?: string;
  autoInactivateAt?: number;
  pinnedUntil?: number;
  archivedForRotation?: boolean;
  active?: boolean;
}): Promise<ReelSongClip> {
  const id = `song_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: ReelSongClip = {
    id,
    title: input.title.trim().slice(0, 64) || "Uploaded Song",
    publicId: input.publicId.trim(),
    secureUrl: input.secureUrl.trim(),
    durationSec: input.durationSec ? Math.round(Number(input.durationSec) * 10) / 10 : undefined,
    moodTag: input.moodTag?.trim() || undefined,
    source: input.source || "manual",
    externalKey: input.externalKey?.trim() || undefined,
    artist: input.artist?.trim().slice(0, 64) || undefined,
    sourceUrl: input.sourceUrl?.trim() || undefined,
    autoInactivateAt: input.autoInactivateAt,
    pinnedUntil: input.pinnedUntil,
    archivedForRotation: Boolean(input.archivedForRotation),
    active: input.active !== false,
    createdAt: Date.now(),
  };
  const state = await readLocalReelsState();
  state.songs = [entry, ...(state.songs || []).filter((x) => x.id !== id)];
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet(`marketing/reelsSongs/${id}`, entry),
  ]);
  return entry;
}

/**
 * Unpins and marks inactive any 3-day spotlight song whose `autoInactivateAt`
 * timestamp has passed, moving it cleanly into the 100-song archive pool.
 */
export async function retireExpiredAutoSongs(
  now = Date.now()
): Promise<{ retiredIds: string[]; retiredCount: number }> {
  const [songs, settings] = await Promise.all([listReelSongs(), getReelsSettings()]);
  const expired = songs.filter(
    (s) =>
      typeof s.autoInactivateAt === "number" &&
      s.autoInactivateAt > 0 &&
      s.autoInactivateAt <= now &&
      (s.active || s.id === settings.pinnedSongId || !s.retiredAt)
  );
  if (expired.length === 0) {
    return { retiredIds: [], retiredCount: 0 };
  }

  const retiredSet = new Set(expired.map((s) => s.id));
  const state = await readLocalReelsState();
  const updatedMap = new Map<string, ReelSongClip>();
  for (const s of expired) {
    updatedMap.set(s.id, {
      ...s,
      active: false,
      archivedForRotation: true,
      retiredAt: s.retiredAt || now,
    });
  }
  state.songs = (state.songs || []).map((s) => updatedMap.get(s.id) || s);

  const ops: Promise<unknown>[] = [writeLocalReelsState(state)];
  for (const u of updatedMap.values()) {
    ops.push(rtdbSet(`marketing/reelsSongs/${u.id}`, u));
  }
  if (
    settings.pinnedSongId &&
    (retiredSet.has(settings.pinnedSongId) ||
      expired.some((e) => e.publicId === settings.pinnedSongId))
  ) {
    ops.push(
      saveReelsSettings({
        pinnedSongId: "",
        songMode: settings.songMode === "pin_song" ? "auto_rotate" : settings.songMode,
      })
    );
  }
  await Promise.all(ops);
  return { retiredIds: [...retiredSet], retiredCount: expired.length };
}

/**
 * Activates all collected/archived tracks in the playlist and switches
 * `songMode` to `auto_rotate` so `pickNextReelSong()` cycles through up to 100
 * unique songs without repeating.
 */
export async function activateHundredSongRotation(): Promise<{
  activatedCount: number;
  totalSongs: number;
  settings: ReelsSettings;
}> {
  const songs = await listReelSongs();
  const now = Date.now();
  const state = await readLocalReelsState();
  const updatedList: ReelSongClip[] = songs.map((s) => ({
    ...s,
    active: true,
    archivedForRotation: false,
    autoInactivateAt: undefined,
    pinnedUntil: undefined,
  }));
  state.songs = updatedList;

  const ops: Promise<unknown>[] = [writeLocalReelsState(state)];
  for (const u of updatedList) {
    ops.push(rtdbSet(`marketing/reelsSongs/${u.id}`, u));
  }
  await Promise.all(ops);

  const settings = await saveReelsSettings({
    songMode: "auto_rotate",
    pinnedSongId: "",
    audioPreset: "custom",
    masterRotationActivatedAt: now,
  });

  return {
    activatedCount: updatedList.length,
    totalSongs: updatedList.length,
    settings,
  };
}

export function computeTrendingAudioStats(
  songs: ReelSongClip[],
  settings: ReelsSettings
): TrendingAudioStats {
  const targetPool = Math.max(10, Number(settings.autoTrendingMaxPool) || 100);
  const intervalDays = Math.max(1, Number(settings.autoTrendingIntervalDays) || 3);
  const pinned = settings.pinnedSongId
    ? songs.find((s) => s.id === settings.pinnedSongId || s.publicId === settings.pinnedSongId)
    : undefined;
  return {
    totalSongs: songs.length,
    autoSongs: songs.filter((s) => s.source === "auto_trending").length,
    activeSongs: songs.filter((s) => s.active).length,
    archivedSongs: songs.filter((s) => !s.active || s.archivedForRotation).length,
    targetPool,
    intervalDays,
    autoTrendingAudio: settings.autoTrendingAudio !== false,
    pinnedSongId: pinned?.id || settings.pinnedSongId,
    pinnedSongTitle: pinned?.title,
    pinnedUntil: pinned?.pinnedUntil || pinned?.autoInactivateAt,
    lastTrendingSyncAt: settings.lastTrendingSyncAt,
    masterRotationActivatedAt: settings.masterRotationActivatedAt,
  };
}

export async function toggleReelSong(id: string, active: boolean): Promise<ReelSongClip | null> {
  const songs = await listReelSongs();
  const target = songs.find((s) => s.id === id);
  if (!target) return null;
  const updated: ReelSongClip = { ...target, active: Boolean(active) };
  const state = await readLocalReelsState();
  state.songs = (state.songs || []).map((s) => (s.id === id ? updated : s));
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet(`marketing/reelsSongs/${id}`, updated),
  ]);
  return updated;
}

export async function deleteReelSong(id: string): Promise<boolean> {
  const state = await readLocalReelsState();
  state.songs = (state.songs || []).filter((s) => s.id !== id);
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet(`marketing/reelsSongs/${id}`, null),
  ]);
  return true;
}

/**
 * Selects the daily background song clip from the multi-song Cloudinary library
 * when songMode is "auto_rotate" or "pin_song" (or returns null for built-in beats).
 */
export function pickNextReelSong(
  songs: ReelSongClip[],
  settings: ReelsSettings,
  history: ReelHistoryEntry[]
): ReelSongClip | null {
  const activeSongs = songs.filter((s) => s.active && s.publicId);
  if (activeSongs.length === 0) return null;
  if (settings.songMode === "built_in" && settings.audioPreset !== "custom") {
    return null;
  }
  if (settings.songMode === "pin_song" && settings.pinnedSongId) {
    const pinned = activeSongs.find((s) => s.id === settings.pinnedSongId || s.publicId === settings.pinnedSongId);
    if (pinned) return pinned;
  }
  const recentSongIds = new Set(
    history
      .filter((h) => !h.dryRun && h.songPublicId)
      .slice(0, Math.max(0, activeSongs.length - 1))
      .map((h) => h.songPublicId as string)
  );
  const fresh = activeSongs.filter((s) => !recentSongIds.has(s.publicId));
  const lastSongId = history.find((h) => !h.dryRun && h.songPublicId)?.songPublicId;
  const fallbackPool = activeSongs.filter((s) => s.publicId !== lastSongId);
  const pool = fresh.length > 0 ? fresh : fallbackPool.length > 0 ? fallbackPool : activeSongs;
  return pool[Math.floor(Math.random() * pool.length)] || activeSongs[0];
}

function normalizePendingInstagramList(
  value: PendingInstagramReel | PendingInstagramReel[] | null | undefined,
  nowMs = Date.now()
): PendingInstagramReel[] {
  const arr = Array.isArray(value) ? value : value ? [value] : [];
  const seen = new Set<string>();
  const out: PendingInstagramReel[] = [];
  for (const item of arr) {
    if (!item || typeof item.containerId !== "string" || !item.containerId.trim()) continue;
    // Instagram containers expire after 24h
    if (item.createdAt && nowMs - Number(item.createdAt) > DAY_MS) continue;
    if (seen.has(item.containerId)) continue;
    seen.add(item.containerId);
    out.push(item);
  }
  return out;
}

export async function getPendingInstagramReels(): Promise<PendingInstagramReel[]> {
  const [local, remote] = await Promise.all([
    readLocalReelsState(),
    rtdbGet<PendingInstagramReel | PendingInstagramReel[]>("marketing/reelsPendingIg"),
  ]);
  const remoteList = normalizePendingInstagramList(remote);
  const localList = normalizePendingInstagramList(local.pendingIg);
  const remoteMax = Math.max(0, ...remoteList.map((i) => Number(i.createdAt || 0)));
  const localMax = Math.max(0, ...localList.map((i) => Number(i.createdAt || 0)));
  if (remoteList.length > 0 && remoteMax >= localMax) return remoteList;
  return localList.length > 0 ? localList : remoteList;
}

export async function getPendingInstagramReel(): Promise<PendingInstagramReel | null> {
  const list = await getPendingInstagramReels();
  return list[0] || null;
}

async function savePendingInstagramReels(pendingList: PendingInstagramReel[]): Promise<void> {
  const clean = normalizePendingInstagramList(pendingList);
  const stored: PendingInstagramReel | PendingInstagramReel[] | null =
    clean.length === 0 ? null : clean.length === 1 ? clean[0] : clean;
  const state = await readLocalReelsState();
  state.pendingIg = stored;
  await Promise.all([
    writeLocalReelsState(state),
    rtdbSet("marketing/reelsPendingIg", stored),
  ]);
}

async function savePendingInstagramReel(pending: PendingInstagramReel | null): Promise<void> {
  await savePendingInstagramReels(pending ? [pending] : []);
}

export interface PublishWhenReadyRequest {
  slot: "morning" | "evening" | "off_slot";
  requestedAt: number;
}

export async function getPublishWhenReadySlot(): Promise<PublishWhenReadyRequest | null> {
  const req = await rtdbGet<PublishWhenReadyRequest>("marketing/reelsPublishWhenReady").catch(() => null);
  if (!req || typeof req !== "object" || !req.requestedAt) return null;
  if (Date.now() - Number(req.requestedAt) > 45 * 60 * 1000) return null;
  return req;
}

export async function setPublishWhenReadySlot(
  slot: "morning" | "evening" | "off_slot" | null
): Promise<void> {
  const payload: PublishWhenReadyRequest | null = slot
    ? { slot, requestedAt: Date.now() }
    : null;
  await rtdbSet("marketing/reelsPublishWhenReady", payload).catch(() => null);
}

export async function notifyReelsOwnerAlert(
  message: string,
  dryRun = false
): Promise<void> {
  try {
    const settings = await getReelsSettings();
    const rawOwner = String(settings.ownerPhone || "917406624874").replace(/\D/g, "");
    const ownerWa = rawOwner.length === 10 ? `91${rawOwner}` : rawOwner;
    if (!dryRun) {
      await rtdbSet("marketing/reelsLastError", {
        at: Date.now(),
        message: message.slice(0, 500),
      }).catch(() => null);
    }
    if (ownerWa) {
      await sendWhatsAppText(ownerWa, message, dryRun).catch(() => null);
    }
  } catch {
    // Non-fatal alert failure
  }
}

interface SlotPublishLock {
  slot: string;
  owner: string;
  expiresAt: number;
}

async function acquireSlotPublishLock(
  slot: string,
  owner: string,
  ttlMs = 4 * 60 * 1000
): Promise<boolean> {
  const existing = await rtdbGet<SlotPublishLock>("marketing/reelsPublishLock").catch(() => null);
  if (
    existing &&
    typeof existing === "object" &&
    existing.slot === slot &&
    typeof existing.expiresAt === "number" &&
    existing.expiresAt > Date.now() &&
    existing.owner !== owner
  ) {
    return false;
  }
  await rtdbSet("marketing/reelsPublishLock", {
    slot,
    owner,
    expiresAt: Date.now() + ttlMs,
  }).catch(() => null);
  return true;
}

async function releaseSlotPublishLock(owner: string): Promise<void> {
  const existing = await rtdbGet<SlotPublishLock>("marketing/reelsPublishLock").catch(() => null);
  if (existing && typeof existing === "object" && existing.owner === owner) {
    await rtdbSet("marketing/reelsPublishLock", null).catch(() => null);
  }
}

function buildMetaPosterImageUrl(opts: {
  id: string;
  kind: "product" | "banner";
  shop: "hot_deals" | "wholesale";
  version?: string | number;
}): string {
  const params = new URLSearchParams();
  if (opts.version) params.set("v", String(opts.version));
  if (opts.shop === "wholesale") params.set("shop", "wholesale");
  if (opts.kind === "banner") params.set("kind", "banner");
  const qs = params.toString();
  return `${SITE_ORIGIN}/api/meta/image/${encodeURIComponent(opts.id)}${qs ? `?${qs}` : ""}`;
}

export async function listReelCandidates(): Promise<ReelCandidate[]> {
  const [hotProducts, hotBanners, wholesaleProducts, wholesaleBanners] = await Promise.all([
    rtdbGet<Record<string, RawFirebaseProduct>>("products"),
    rtdbGet<Record<string, RawFirebaseBanner>>("banners"),
    rtdbGet<Record<string, RawFirebaseProduct>>("wholesale/products"),
    rtdbGet<Record<string, RawFirebaseBanner>>("wholesale/banners"),
  ]);

  const out: ReelCandidate[] = [];

  const pushProducts = (
    raw: Record<string, RawFirebaseProduct> | null,
    shop: "hot_deals" | "wholesale"
  ) => {
    if (!raw || typeof raw !== "object") return;
    const basePage =
      shop === "wholesale" ? `${SITE_ORIGIN}/yagawholesale` : `${SITE_ORIGIN}/yaga-hot-deals`;
    for (const [key, p] of Object.entries(raw)) {
      if (!p || p.status !== "active" || !p.hasImage || !p.name) continue;
      const id = p.id || key;
      const category = String(p.category || (shop === "wholesale" ? "Wholesale" : "Hot Deals")).trim();
      out.push({
        id,
        candidateKey: `${shop}:product:${id}`,
        kind: "product",
        shop,
        title: String(p.name).trim(),
        subtitle: p.description ? String(p.description).trim() : undefined,
        category,
        price: Number(p.price) || undefined,
        mrp: Number(p.mrp) || undefined,
        imageUrl: buildMetaPosterImageUrl({ id, kind: "product", shop, version: p.imageVersion }),
        linkUrl: `${basePage}?category=${encodeURIComponent(category)}`,
      });
    }
  };

  const pushBanners = (
    raw: Record<string, RawFirebaseBanner> | null,
    shop: "hot_deals" | "wholesale"
  ) => {
    if (!raw || typeof raw !== "object") return;
    const basePage =
      shop === "wholesale" ? `${SITE_ORIGIN}/yagawholesale` : `${SITE_ORIGIN}/yaga-hot-deals`;
    for (const [key, b] of Object.entries(raw)) {
      if (!b || b.status !== "active" || !b.hasImage || !b.title) continue;
      const id = b.id || key;
      const category = String(b.category || "Special Offer").trim();
      out.push({
        id,
        candidateKey: `${shop}:banner:${id}`,
        kind: "banner",
        shop,
        title: String(b.title).trim(),
        subtitle: [b.subtitle, b.ctaText].filter(Boolean).join(" · ") || undefined,
        category,
        imageUrl: buildMetaPosterImageUrl({ id, kind: "banner", shop, version: b.imageVersion }),
        linkUrl: b.category
          ? `${basePage}?category=${encodeURIComponent(b.category)}`
          : basePage,
      });
    }
  };

  pushBanners(hotBanners, "hot_deals");
  pushProducts(hotProducts, "hot_deals");
  pushBanners(wholesaleBanners, "wholesale");
  pushProducts(wholesaleProducts, "wholesale");

  return out;
}

/**
 * Normalizes catalog category typos/aliases so closely named categories
 * (e.g. "Chirstmas special" vs "Christmas special") map to the same canonical key.
 */
export function normalizeReelCategory(raw: string): string {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/chirstmas/g, "christmas")
    .replace(/jewel+ery|jewel+ry/g, "jewels")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return "";
  if (/(christmas|xmas)/.test(s)) return "christmas";
  if (/\bbangles?\b/.test(s)) return "bangles";
  if (/\bjewels?\b/.test(s)) return "jewels";
  return s;
}

/**
 * Extracts a strict semantic theme bucket from category/title so cross-category
 * contamination (e.g. bangles in a Christmas video or toys in a bangles video) never happens.
 */
export function detectReelThemeBucket(item: {
  category?: string;
  title?: string;
}): string | null {
  const cat = String(item.category || "").toLowerCase().replace(/chirstmas/g, "christmas");
  const title = String(item.title || "").toLowerCase().replace(/chirstmas/g, "christmas");
  const combined = `${cat} ${title}`;

  if (/\b(christmas|xmas|kudil|santa|christ)\b/.test(combined)) return "christmas";
  if (/\b(bangle|bangles|kangan|valayal)\b/.test(combined)) return "bangles";
  if (/\b(jewel|jewels|jewellery|jewelry|necklace|earring|jhumka|studs?|chain|bridal|haram)\b/.test(combined)) {
    return "jewels";
  }
  if (/\b(earbud|earbuds|tws|airpod|headset|earphone)\b/.test(combined)) return "earbuds";
  if (/\b(neckband)\b/.test(combined)) return "neckband";
  if (/\b(charger|adapter|charging)\b/.test(combined)) return "charger";
  if (/\b(cable|data\s*cable|type-?c|usb)\b/.test(combined)) return "cable";
  if (/\b(speaker|soundbar)\b/.test(combined)) return "speaker";
  if (/\b(power\s*bank|battery|batteries)\b/.test(combined)) return "power_battery";
  if (/\b(helicopter|remote\s*control|\brc\b|toy|toys|car\s*toy|drone)\b/.test(combined)) {
    return "toys";
  }
  if (/\b(keypad\s*phone|smartphone|mobile\s*phone)\b/.test(combined)) return "mobiles";
  if (/\b(clock|watch)\b/.test(combined)) return "clocks";
  if (/\b(photo\s*frame|frame|showpiece|lamp|decor|light)\b/.test(combined)) return "decor";
  if (/\b(kitchen|flask|bottle|kettle|cook)\b/.test(combined)) return "kitchen";
  return null;
}

/**
 * Checks whether a candidate matches the target hero/category cleanly without
 * pulling unrelated product categories into the video.
 */
export function matchesReelCategoryOrTheme(
  target: { category?: string; title?: string },
  candidate: { category?: string; title?: string }
): boolean {
  const targetCat = normalizeReelCategory(target.category || "");
  const candCat = normalizeReelCategory(candidate.category || "");
  const targetTheme = detectReelThemeBucket(target);
  const candTheme = detectReelThemeBucket(candidate);

  // Block any item whose detected semantic theme explicitly conflicts with target theme
  if (targetTheme && candTheme && targetTheme !== candTheme) {
    return false;
  }
  if (targetCat && candCat && targetCat === candCat) {
    return true;
  }
  if (targetTheme && candTheme && targetTheme === candTheme) {
    return true;
  }
  return false;
}

/**
 * Selects a random unposted Reel candidate matching sourceMode (and optional strict
 * categoryFilter), avoiding repeats and avoiding recent category streaks when broad.
 */
export function pickNextReelCandidate(
  candidates: ReelCandidate[],
  sourceMode: ReelSourceMode,
  history: ReelHistoryEntry[],
  random = true,
  categoryFilter?: string
): ReelCandidate | null {
  let filtered = candidates.filter((c) => {
    if (sourceMode === "hot_deals") return c.shop === "hot_deals" && c.kind === "product";
    if (sourceMode === "banners") return c.kind === "banner";
    if (sourceMode === "wholesale") return c.shop === "wholesale";
    return true;
  });

  const cleanFilter = String(categoryFilter || "").trim();
  if (cleanFilter && cleanFilter.toLowerCase() !== "all") {
    const byCategory = filtered.filter((c) =>
      matchesReelCategoryOrTheme({ category: cleanFilter, title: cleanFilter }, c)
    );
    if (byCategory.length > 0) {
      filtered = byCategory;
    }
  }
  if (filtered.length === 0) return null;

  const liveHistory = history.filter((h) => !h.dryRun);
  const recentKeys = new Set(
    liveHistory.slice(0, Math.max(0, filtered.length - 1)).map((h) => h.candidateKey)
  );
  const fresh = filtered.filter((c) => !recentKeys.has(c.candidateKey));
  const pool = fresh.length > 0 ? fresh : filtered;

  const recentCategories = new Set(
    liveHistory
      .slice(0, 3)
      .map((h) => String(h.category || "").trim().toLowerCase())
      .filter(Boolean)
  );
  const diversePool = pool.filter(
    (c) => !recentCategories.has(String(c.category || "").trim().toLowerCase())
  );
  const finalPool = diversePool.length > 0 ? diversePool : pool;

  if (!random || finalPool.length <= 1) {
    return finalPool[0] || null;
  }
  return finalPool[crypto.randomInt(0, finalPool.length)] || finalPool[0] || null;
}

export function buildFallbackReelCaption(candidate: ReelCandidate): string {
  const priceText = candidate.price
    ? candidate.mrp && candidate.mrp > candidate.price
      ? `🔥 Offer Price: ₹${candidate.price} (MRP ₹${candidate.mrp})`
      : `🔥 Special Price: ₹${candidate.price}`
    : "🔥 Today's Featured YAGA Offer!";

  const detailLine = (candidate.subtitle || candidate.title || "").trim().slice(0, 120);
  return [
    `✨ ${candidate.title}`,
    `இன்றைய சிறப்பு சலுகை — YAGA'S MART!`,
    priceText,
    detailLine ? `📦 ${detailLine}` : "",
    `🛒 Order now: ${candidate.linkUrl}`,
    `📲 WhatsApp Order: ${STORE_PHONE}`,
    `#YagasMart #YagaGroup #DindigulShopping #TamilNaduDeals #DailyOffer #${candidate.category.replace(/[^a-zA-Z0-9]/g, "") || "HotDeals"}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function generateReelCaption(
  candidate: ReelCandidate,
  _dryRun = false
): Promise<string> {
  // Always return the exact structured Tamil + English offer card format requested by YAGA'S MART
  return buildFallbackReelCaption(candidate);
}

export function getMetaSocialStatus() {
  const cloudinary = getCloudinaryConfig();
  const fbPageId = process.env.FB_PAGE_ID?.trim() || "";
  const igUserId = process.env.IG_USER_ID?.trim() || "";
  const socialToken = process.env.META_SOCIAL_TOKEN?.trim() || "";
  const githubRepo = process.env.GITHUB_REPO?.trim() || "";
  const githubToken = process.env.GITHUB_ACTIONS_TOKEN?.trim() || "";
  return {
    cloudinaryConfigured: Boolean(cloudinary),
    cloudName: cloudinary?.cloudName || "",
    hasAudioTrack: Boolean(cloudinary?.audioPublicId),
    fbConfigured: Boolean(fbPageId && socialToken),
    igConfigured: Boolean(igUserId && socialToken),
    fbPageId,
    igUserId,
    whatsappConfigured: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    githubWorkerConfigured: Boolean(githubRepo && githubToken),
    githubRepo,
  };
}

/**
 * Picks up to 5 strictly cohesive Reel slides belonging ONLY to the hero's
 * category/theme (never pulling unrelated products such as bangles into a
 * Christmas video or vice versa).
 */
export function pickShowcaseSlides(
  hero: ReelCandidate,
  candidates: ReelCandidate[],
  sourceMode: ReelSourceMode
): ReelCandidate[] {
  const pool = candidates.filter((c) => {
    if (c.candidateKey === hero.candidateKey) return false;
    if (sourceMode === "hot_deals") return c.shop === "hot_deals" && c.kind === "product";
    if (sourceMode === "banners") return c.kind === "banner";
    if (sourceMode === "wholesale") return c.shop === "wholesale";
    return true;
  });

  const heroCat = normalizeReelCategory(hero.category);
  const heroTheme = detectReelThemeBucket(hero);

  const sameCategoryProducts = pool.filter((c) => {
    if (c.kind !== "product") return false;
    const candTheme = detectReelThemeBucket(c);
    if (heroTheme && candTheme && heroTheme !== candTheme) return false;
    return heroCat !== "" && normalizeReelCategory(c.category) === heroCat;
  });
  const sameCategoryAny = pool.filter((c) => {
    if (c.kind === "product") return false;
    const candTheme = detectReelThemeBucket(c);
    if (heroTheme && candTheme && heroTheme !== candTheme) return false;
    return heroCat !== "" && normalizeReelCategory(c.category) === heroCat;
  });
  const sameThemeMatches = heroTheme
    ? pool.filter((c) => detectReelThemeBucket(c) === heroTheme)
    : [];

  const unique: ReelCandidate[] = [hero];
  const seen = new Set<string>([hero.candidateKey]);
  for (const item of [...sameCategoryProducts, ...sameCategoryAny, ...sameThemeMatches]) {
    if (seen.has(item.candidateKey)) continue;
    seen.add(item.candidateKey);
    unique.push(item);
    if (unique.length >= 5) break;
  }
  return unique;
}

function buildActHudSvg(
  hero: ReelCandidate,
  showcase: ReelCandidate[],
  actIndex: 0 | 1 | 2,
  theme: ReelThemePalette
): string {
  const prices = showcase.map((s) => Number(s.price) || 0).filter((p) => p > 0);
  const minPrice = prices.length ? Math.min(...prices) : 0;

  let bestDiscount = 0;
  for (const item of showcase) {
    if (item.price && item.mrp && item.mrp > item.price) {
      bestDiscount = Math.max(
        bestDiscount,
        Math.round(((item.mrp - item.price) / item.mrp) * 100)
      );
    }
  }

  const badgeText =
    hero.shop === "wholesale"
      ? "WHOLESALE · FLASH DEAL"
      : "S MART · FLASH OFFER";

  const focusItem =
    actIndex === 1 ? showcase[1] || showcase[0] || hero : hero;

  const focusPriceLine =
    focusItem.price && focusItem.mrp && focusItem.mrp > focusItem.price
      ? `Offer Rs.${focusItem.price}  (MRP Rs.${focusItem.mrp})`
      : focusItem.price
      ? `Special Price Rs.${focusItem.price}`
      : minPrice > 0
      ? `Deals Starting Just Rs.${minPrice}`
      : `${hero.category} · Limited Offer`;

  if (actIndex === 0) {
    return buildStudioReelFrameSvg({
      badgeText,
      headline: hero.title,
      subheadline: `${hero.category} · Pan-India Fast Delivery`,
      kickerText: "TODAY'S TOP PICK · DON'T MISS",
      priceLabel: "FEATURED DEAL PRICE",
      priceLine: focusPriceLine,
      discountBadge: bestDiscount >= 5 ? `UP TO ${bestDiscount}% OFF` : "HOT DEAL",
      ctaLine: "Order WhatsApp: +91 97876 08569",
      footerLine: "yagagroup.vercel.app · Cash on Delivery",
      theme,
    });
  }

  if (actIndex === 1) {
    return buildStudioReelFrameSvg({
      badgeText,
      headline: focusItem.title,
      subheadline: `${showcase.length} Top Picks · ${focusItem.category} Deals`,
      kickerText: "TRENDING COLLECTION · BEST VALUE",
      priceLabel: "SPECIAL OFFER PRICE",
      priceLine: focusPriceLine,
      discountBadge: bestDiscount >= 5 ? `SAVE ${bestDiscount}% NOW` : "LIMITED STOCK",
      ctaLine: "DM or WhatsApp: +91 97876 08569",
      footerLine: "Fast Home Delivery · Cash on Delivery",
      theme,
    });
  }

  const finalePriceLine =
    minPrice > 0
      ? `Deals Starting Just Rs.${minPrice} Only`
      : focusPriceLine;

  return buildStudioReelFrameSvg({
    badgeText,
    headline: `${hero.title} & More`,
    subheadline: `Order Fast on WhatsApp · Limited Stock`,
    kickerText: "FINAL CALL · ORDER ON WHATSAPP",
    priceLabel: "MEGA OFFER · CASH ON DELIVERY",
    priceLine: finalePriceLine,
    discountBadge: bestDiscount >= 5 ? `UP TO ${bestDiscount}% OFF` : "ORDER TODAY",
    ctaLine: "WhatsApp Order: +91 97876 08569",
    footerLine: "yagagroup.vercel.app · Reply 'HI' on WhatsApp",
    theme,
  });
}

const ATTRACTIVE_CHIRP3_ROTATION: Array<Exclude<ReelVoiceName, "auto_alternate" | "attractive_mix">> = [
  "Zephyr",
  "Puck",
  "Leda",
  "Orus",
  "Kore",
  "Sadachbia",
];

/**
 * Alternates Male and Female Tamil voiceovers across Reels when configured
 * as `auto_alternate`, or rotates across 6 expressive Chirp 3 HD hosts for `attractive_mix`.
 */
export function resolveReelVoiceForRun(
  configured: ReelVoiceName | undefined,
  history: ReelHistoryEntry[]
): { voiceName: Exclude<ReelVoiceName, "auto_alternate" | "attractive_mix">; voiceGender: "male" | "female" } {
  const mode = configured || "attractive_mix";
  if (mode === "attractive_mix" || mode === "auto_alternate" || mode === "tamil_female" || mode === "tamil_male") {
    const live = history.filter((h) => !h.dryRun);
    const lastUsed = String(live[0]?.voiceName || "").replace(/^ta-IN-Chirp3-HD-/i, "");
    const lastIdx = ATTRACTIVE_CHIRP3_ROTATION.findIndex(
      (v) => v.toLowerCase() === lastUsed.toLowerCase()
    );
    const chosen =
      lastIdx >= 0
        ? ATTRACTIVE_CHIRP3_ROTATION[(lastIdx + 1) % ATTRACTIVE_CHIRP3_ROTATION.length]
        : ATTRACTIVE_CHIRP3_ROTATION[Math.floor(Math.random() * ATTRACTIVE_CHIRP3_ROTATION.length)];
    return { voiceName: chosen, voiceGender: isMaleReelVoice(chosen) ? "male" : "female" };
  }
  const male = isMaleReelVoice(mode);
  return { voiceName: mode, voiceGender: male ? "male" : "female" };
}

export async function prepareDailyReel(
  options: { dryRun?: boolean; forceRefresh?: boolean; renderVideo?: boolean } = {}
): Promise<{
  ok: boolean;
  prepared?: PreparedReel;
  videoRendered?: boolean;
  reason?: string;
}> {
  const dryRun = Boolean(options.dryRun);
  const renderVideo = Boolean(options.renderVideo);
  if (!dryRun) {
    await retireExpiredAutoSongs().catch(() => null);
  }
  const [settings, history, candidates, songs, existing] = await Promise.all([
    getReelsSettings(),
    listReelHistory(),
    listReelCandidates(),
    listReelSongs(),
    !dryRun && !options.forceRefresh ? getPreparedReel() : Promise.resolve(null),
  ]);

  if (existing && !dryRun && !options.forceRefresh) {
    const filteredForMode = candidates.filter((c) => {
      if (settings.sourceMode === "hot_deals") return c.shop === "hot_deals" && c.kind === "product";
      if (settings.sourceMode === "banners") return c.kind === "banner";
      if (settings.sourceMode === "wholesale") return c.shop === "wholesale";
      return true;
    });
    const recentPostedKeys = new Set(
      history
        .filter((h) => !h.dryRun)
        .slice(0, Math.max(0, filteredForMode.length - 1))
        .map((h) => h.candidateKey)
    );
    const hasFreshAlternative = filteredForMode.some((c) => !recentPostedKeys.has(c.candidateKey));
    const alreadyPublishedThisPrepared =
      recentPostedKeys.has(existing.candidate.candidateKey) && hasFreshAlternative;
    const matchesSourceMode =
      filteredForMode.length === 0 ||
      filteredForMode.some((c) => c.candidateKey === existing.candidate.candidateKey);
    const matchesCatFilter =
      !settings.categoryFilter ||
      settings.categoryFilter.toLowerCase() === "all" ||
      matchesReelCategoryOrTheme(
        { category: settings.categoryFilter, title: settings.categoryFilter },
        existing.candidate
      );
    if (!alreadyPublishedThisPrepared && matchesSourceMode && matchesCatFilter) {
      return { ok: true, prepared: existing, videoRendered: true };
    }
  }
  const candidate = pickNextReelCandidate(
    candidates,
    settings.sourceMode,
    history,
    true,
    settings.categoryFilter
  );
  if (!candidate) {
    return {
      ok: false,
      reason: `No active products/banners with images found for mode "${settings.sourceMode}".`,
    };
  }

  const recentSkillIds = history
    .filter((h) => !h.dryRun && h.skillId)
    .slice(0, 6)
    .map((h) => h.skillId as string);
  const skill: SelectedVideoSkill = selectVideoEditingSkill({
    title: candidate.title,
    category: candidate.category,
    shop: candidate.shop,
    kind: candidate.kind,
    price: candidate.price,
    mrp: candidate.mrp,
    skillOverride: settings.skillPreset || "random",
    logoOverride: settings.logoVariant || "auto",
    recentSkillIds,
  });
  const pickedSong = pickNextReelSong(songs, settings, history);

  const targetSec = Math.min(45, Math.max(30, Number(settings.durationSec) || 31));
  const cutDurationSec = Math.max(2.05, Number((targetSec / 15).toFixed(2)));
  const totalSec = Number((cutDurationSec * 15).toFixed(1));
  const theme = selectReelThemePalette(
    settings.themePreset && settings.themePreset !== "auto_rotate"
      ? settings.themePreset
      : "auto_rotate",
    Math.floor(Math.random() * 100)
  );
  const voiceEnabled = settings.voiceEnabled !== false;
  const resolvedVoice = resolveReelVoiceForRun(settings.voiceName, history);
  const voiceName = resolvedVoice.voiceName;

  const cloudinary = getCloudinaryConfig();
  const skipCloudinary = (dryRun && !renderVideo) || !cloudinary;
  const showcase = pickShowcaseSlides(candidate, candidates, settings.sourceMode);
  const cloudName = cloudinary?.cloudName || "demo";
  const stamp = Date.now().toString(36);
  const cutTimesSec = Array.from({ length: 15 }, (_, i) => Number((i * cutDurationSec).toFixed(2)));

  const skipAiAudio = dryRun && !renderVideo;

  const heroScriptSummary = {
    title: candidate.title,
    category: candidate.category,
    price: candidate.price,
    mrp: candidate.mrp,
    shop: candidate.shop,
  };
  const extraHighlights = showcase.slice(1).map((item) => ({
    title: item.title,
    category: item.category,
    price: item.price,
    mrp: item.mrp,
    shop: item.shop,
  }));

  // Phase A: Generate caption + 30s Tamil & Tanglish voice scripts + upload 5 zoom cards + 3 Act HUD SVGs in parallel
  const [caption, voiceScript, richTamilScript, hudUploads, cardUploads] = await Promise.all([
    generateReelCaption(candidate, skipAiAudio),
    voiceEnabled
      ? generatePromoVoiceScript(heroScriptSummary, extraHighlights, skipAiAudio, totalSec)
      : Promise.resolve(""),
    voiceEnabled
      ? generateRichTamilReelScript(heroScriptSummary, extraHighlights, skipAiAudio, totalSec)
      : Promise.resolve(""),
    Promise.all(
      ([0, 1, 2] as const).map(async (actIndex) => {
        const svg = buildActHudSvg(candidate, showcase, actIndex, theme);
        const uri = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
        const hudId = `hud_${theme.id}_act${actIndex}_${candidate.shop}_${candidate.id}_${stamp}`;
        return uploadImageToCloudinary(uri, hudId, {
          folder: "yaga-reels",
          dryRun: skipCloudinary,
          config: cloudinary,
        });
      })
    ),
    Promise.all(
      showcase.map(async (item) => {
        const rawId = `${item.shop}_${item.kind}_${item.id}`;
        const cardId = `card_${item.shop}_${item.kind}_${item.id}`;
        const imgRes = await uploadImageToCloudinary(item.imageUrl, rawId, {
          folder: "yaga-reels",
          dryRun: skipCloudinary,
          config: cloudinary,
        });
        if (!imgRes.ok || !imgRes.publicId) {
          return { imgRes, cardRes: null };
        }
        const zoomCardUrl = buildCleanZoomCardUrl(cloudName, imgRes.publicId);
        const cardRes = await uploadImageToCloudinary(zoomCardUrl, cardId, {
          folder: "yaga-reels",
          dryRun: skipCloudinary,
          config: cloudinary,
        });
        return { imgRes, cardRes };
      })
    ),
  ]);

  const firstFailed = cardUploads.find((s) => !s.imgRes.ok || !s.imgRes.publicId);
  if (firstFailed) {
    return {
      ok: false,
      reason: firstFailed.imgRes.reason || "Cloudinary poster upload failed",
    };
  }

  const cardPublicIds = cardUploads.map(({ imgRes, cardRes }) =>
    cardRes?.ok && cardRes.publicId
      ? cardRes.publicId
      : (imgRes.publicId as string)
  );

  // Synthesize AI Voiceover (Google Chirp 3 HD -> Gemini TTS -> Edge Neural -> GTTS)
  const tamilVoiceScript =
    voiceEnabled && (richTamilScript || voiceScript)
      ? richTamilScript || buildNativeTamilReelScript(heroScriptSummary, extraHighlights)
      : "";
  const voiceFit =
    voiceEnabled && (tamilVoiceScript || voiceScript) && !skipCloudinary && !skipAiAudio
      ? await synthesizeReelVoiceoverFitted({
          script: voiceScript || tamilVoiceScript,
          tamilScript: tamilVoiceScript,
          voiceName,
          durationSec: totalSec,
          dryRun: false,
        })
      : null;
  const voiceAudio = voiceFit?.audio || null;
  const voicePcm = voiceAudio?.format === "pcm24k" ? voiceAudio.buffer : null;
  const voiceMp3DataUri = voiceAudio?.format === "mp3" ? voiceAudio.dataUri : null;
  console.log(
    voiceFit
      ? `[voice] measured ${voiceFit.measuredSec.toFixed(1)}s of ${voiceFit.reelSec}s reel (fill ${(voiceFit.fillRatio * 100).toFixed(0)}%) · ${voiceFit.audio.format} · attempts ${voiceFit.attempts}${voiceFit.extended ? " · extended" : ""}`
      : `[voice] NONE produced · reel ${totalSec}s`
  );

  const customSongId =
    pickedSong?.publicId ||
    (settings.audioPreset === "custom" ? settings.customAudioPublicId : undefined);
  let audioPublicId =
    customSongId || resolveReelAudioId(settings, cloudinary?.audioPublicId);
  const backingSongPublicId =
    (customSongId || resolveReelAudioId(settings, cloudinary?.audioPublicId)) && voiceAudio
      ? customSongId || resolveReelAudioId(settings, cloudinary?.audioPublicId)
      : undefined;
  const shouldMixAudio =
    !skipCloudinary &&
    (Boolean(voiceAudio) || (!customSongId && settings.audioPreset !== "custom"));

  const [audioUpload, segmentUploads] = await Promise.all([
    shouldMixAudio
      ? voiceMp3DataUri
        ? uploadAudioToCloudinary(voiceMp3DataUri, `reel_voice_${stamp}`, {
            folder: "yaga-audio",
            dryRun: skipCloudinary,
            config: cloudinary,
          })
        : (() => {
            const mixed = mixMasterReelAudioWav({
              durationSec: totalSec,
              style: settings.audioPreset && settings.audioPreset !== "custom" ? settings.audioPreset : skill.sfxStyle,
              voicePcm,
              cutTimesSec,
              voiceOnly: Boolean(backingSongPublicId),
            });
            return uploadAudioToCloudinary(mixed.wavDataUri, `reel_mix_${stamp}`, {
              folder: "yaga-audio",
              dryRun: skipCloudinary,
              config: cloudinary,
            });
          })()
      : Promise.resolve({ ok: true, skipped: true, publicId: audioPublicId }),
    Promise.all(
      ([0, 1, 2] as const).map(async (actIndex) => {
        const segUrl = buildSegmentClipUrl({
          cloudName,
          cardPublicIds,
          actHudPublicId: hudUploads[actIndex]?.ok ? hudUploads[actIndex].publicId : undefined,
          actIndex,
          cutDurationSec,
        });
        const segId = `seg_${actIndex}_${candidate.shop}_${candidate.id}_${stamp}`;
        return uploadVideoToCloudinary(segUrl, segId, {
          folder: "yaga-reels-seg",
          dryRun: skipCloudinary,
          config: cloudinary,
        });
      })
    ),
  ]);

  if (audioUpload.ok && audioUpload.publicId) {
    audioPublicId = audioUpload.publicId;
  }

  const failedSegment = segmentUploads.find((seg) => !seg.ok || !seg.publicId);
  if (failedSegment) {
    return {
      ok: false,
      reason: failedSegment.reason || "Cloudinary segment render failed",
    };
  }

  const segmentPublicIds = segmentUploads.map((seg) => seg.publicId as string);
  const stitchedPreviewUrl = buildStitchedMasterVideoUrl({
    cloudName,
    segmentPublicIds,
    audioPublicId,
    backingSongPublicId,
    totalDurationSec: totalSec,
    introClipId: process.env.CLOUDINARY_INTRO_CLIP_ID?.trim() || undefined,
  });

  const prepared: PreparedReel = {
    candidate,
    caption,
    videoUrl: stitchedPreviewUrl,
    cloudinaryPublicId: cardPublicIds[0],
    segmentPublicIds,
    audioPublicId,
    backingSongPublicId,
    songPublicId: pickedSong?.publicId,
    songTitle: pickedSong?.title,
    durationSec: totalSec,
    themeId: theme.id,
    skillId: skill.id,
    skillName: skill.name,
    logoVariant: skill.logoVariantResolved,
    renderEngine: "cloudinary",
    voiceScript: voiceAudio?.spokenScript || tamilVoiceScript || voiceScript || undefined,
    voiceEnabled: Boolean(voiceAudio || (skipCloudinary && voiceEnabled)),
    voiceName: voiceAudio?.voiceUsed || voiceName,
    voiceEngineUsed: voiceAudio?.engine,
    voiceDurationSec: voiceFit ? Number(voiceFit.measuredSec.toFixed(1)) : undefined,
    voiceGender: voiceAudio?.voiceGender || resolvedVoice.voiceGender,
    stitched: false,
    preparedAt: Date.now(),
  };

  if (!dryRun) {
    await savePreparedReel(prepared);
  }

  return { ok: true, prepared, videoRendered: !skipCloudinary };
}

/**
 * Stitches the 3 prepared 10.5s segments + mixed WAV audio track into a static
 * 30s+ master MP4 stored on Cloudinary for instant zero-timeout Meta delivery.
 */
export async function stitchDailyReel(
  options: { dryRun?: boolean; renderVideo?: boolean; preparedOverride?: PreparedReel } = {}
): Promise<{
  ok: boolean;
  prepared?: PreparedReel;
  stitchedNow?: boolean;
  reason?: string;
}> {
  const dryRun = Boolean(options.dryRun);
  const renderVideo = Boolean(options.renderVideo);
  const basePrepared = options.preparedOverride || (await getPreparedReel());
  if (!basePrepared) {
    return {
      ok: false,
      reason: "No prepared 3-Act segments found. Run Prepare Reel first.",
    };
  }

  if (basePrepared.stitched && basePrepared.videoUrl) {
    return { ok: true, prepared: basePrepared, stitchedNow: false };
  }

  const cloudinary = getCloudinaryConfig();
  const skipCloudinary = (dryRun && !renderVideo) || !cloudinary;
  const cloudName = cloudinary?.cloudName || "demo";
  const segments = basePrepared.segmentPublicIds || [];

  const transformUrl =
    segments.length > 0
      ? buildStitchedMasterVideoUrl({
          cloudName,
          segmentPublicIds: segments,
          audioPublicId: basePrepared.audioPublicId,
          backingSongPublicId: basePrepared.backingSongPublicId,
          totalDurationSec: basePrepared.durationSec || 31.5,
          introClipId: process.env.CLOUDINARY_INTRO_CLIP_ID?.trim() || undefined,
        })
      : basePrepared.videoUrl;

  const masterId = `master_${basePrepared.candidate.shop}_${basePrepared.candidate.id}_${Date.now().toString(
    36
  )}`;
  const uploadRes = await uploadVideoToCloudinary(transformUrl, masterId, {
    folder: "yaga-reels-master",
    dryRun: skipCloudinary,
    config: cloudinary,
  });

  if (!uploadRes.ok) {
    return {
      ok: false,
      reason: uploadRes.reason || "Failed to stitch 30s master MP4",
    };
  }

  const finalVideoUrl =
    !skipCloudinary && uploadRes.secureUrl ? uploadRes.secureUrl : transformUrl;
  const waPreset720 = buildWhatsAppCompatibleReelUrl(finalVideoUrl, false);
  const waPreset540 = buildWhatsAppCompatibleReelUrl(finalVideoUrl, true);
  let waVideoUrl: string | undefined = waPreset720 || undefined;
  if (!skipCloudinary && waPreset720 && waPreset720 !== finalVideoUrl) {
    // Warm the Cloudinary on-the-fly Baseline 3.0 preset directly (never re-upload back to
    // /video/upload, because Cloudinary re-muxes uploaded MP4s into fragmented iso6/moof which
    // triggers Meta WhatsApp 131053 mediaEngineStatus: 0).
    for (const presetUrl of [waPreset720, waPreset540]) {
      try {
        const waFetch = await fetch(presetUrl, { signal: AbortSignal.timeout(45000) });
        if (!waFetch.ok) continue;
        const waBuf = Buffer.from(await waFetch.arrayBuffer());
        if (
          waBuf.byteLength > 0 &&
          waBuf.byteLength <= 15.5 * 1024 * 1024 &&
          !isWhatsAppIncompatibleMp4(waBuf)
        ) {
          waVideoUrl = presetUrl;
          break;
        }
      } catch {
        // Try compact 540p preset next
      }
    }
  }

  const finalized: PreparedReel = {
    ...basePrepared,
    videoUrl: finalVideoUrl,
    waVideoUrl,
    cloudinaryPublicId: uploadRes.publicId || basePrepared.cloudinaryPublicId,
    stitched: true,
    preparedAt: Date.now(),
  };

  if (!dryRun) {
    await savePreparedReel(finalized);
  }

  return { ok: true, prepared: finalized, stitchedNow: !skipCloudinary };
}

type IgAccountOutcome = MetaSocialPublishResult & { igUserId?: string };

function mergeInstagramPublishResult(
  existing: MetaSocialPublishResult | undefined,
  updates: Array<{ igUserId: string; res: MetaSocialPublishResult }>
): MetaSocialPublishResult {
  if (updates.length === 0 && existing) return existing;

  const seedRaw: IgAccountOutcome[] = [];
  if (Array.isArray(existing?.raw)) {
    for (const item of existing.raw) {
      if (item && typeof item === "object") seedRaw.push(item as IgAccountOutcome);
    }
  } else if (existing && (existing.id || existing.containerId)) {
    seedRaw.push({ ...existing });
  }

  for (const { igUserId, res } of updates) {
    const cleanId = igUserId.trim();
    const matchIdx = seedRaw.findIndex(
      (item) =>
        (cleanId && item.igUserId === cleanId) ||
        (res.containerId && item.containerId === res.containerId)
    );
    const mergedEntry: IgAccountOutcome = {
      ...(cleanId ? { igUserId: cleanId } : {}),
      ...res,
    };
    if (matchIdx >= 0) {
      // Preserve an earlier ok publish on the same account unless overwritten by an ok publish
      if (seedRaw[matchIdx].ok && !res.ok) continue;
      seedRaw[matchIdx] = mergedEntry;
    } else {
      seedRaw.push(mergedEntry);
    }
  }

  const primaryOk = seedRaw.find((item) => item.ok && !item.skipped);
  if (primaryOk) {
    return {
      ok: true,
      statusCode: "PUBLISHED",
      id: primaryOk.id,
      containerId: primaryOk.containerId,
      permalink: primaryOk.permalink,
      raw: seedRaw.length > 1 ? seedRaw : primaryOk.raw,
    };
  }
  const primary = seedRaw[0] || updates[0]?.res || { ok: false, reason: "Instagram publish pending" };
  return {
    ...primary,
    raw: seedRaw.length > 1 ? seedRaw : primary.raw,
  };
}

/**
 * Checks and completes any pending Instagram REELS containers that stayed
 * IN_PROGRESS during the 6:00 AM / 4:00 PM publish window.
 */
export async function finalizePendingInstagramReel(
  options: { dryRun?: boolean; containerIdOverride?: string } = {}
): Promise<{
  ok: boolean;
  skipped?: boolean;
  containerId?: string;
  instagram?: MetaSocialPublishResult;
  finalizedCount?: number;
  remainingPendingCount?: number;
  reason?: string;
}> {
  const dryRun = Boolean(options.dryRun);
  const defaultIgUserId =
    (process.env.IG_USER_ID?.trim() || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean)[0] || "";
  const pendingList: PendingInstagramReel[] = options.containerIdOverride
    ? [
        {
          containerId: options.containerIdOverride.trim(),
          igUserId: defaultIgUserId || undefined,
          historyId: "",
          candidateKey: "",
          title: "Manual Container",
          createdAt: Date.now(),
        },
      ]
    : await getPendingInstagramReels();

  if (pendingList.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason: "No pending Instagram container to finalize.",
    };
  }

  const useFinalizeLock = !dryRun && !options.containerIdOverride;
  if (useFinalizeLock) {
    const lockAt = await rtdbGet<number>("marketing/reelsIgFinalizeLockAt").catch(() => null);
    if (typeof lockAt === "number" && Number.isFinite(lockAt) && Date.now() - lockAt < 60_000) {
      return {
        ok: true,
        skipped: true,
        reason: "Instagram finalization already in progress.",
      };
    }
    await rtdbSet("marketing/reelsIgFinalizeLockAt", Date.now()).catch(() => null);
  }

  try {
    const socialToken = process.env.META_SOCIAL_TOKEN?.trim() || "";
    const outcomes = await Promise.all(
      pendingList.map(async (pending) => {
        const igUserId = pending.igUserId?.trim() || defaultIgUserId;
        const igRes = await finalizeInstagramReelContainer({
          igUserId,
          accessToken: socialToken,
          containerId: pending.containerId,
          dryRun,
        });
        return { pending, igUserId, igRes };
      })
    );

    const remainingPending: PendingInstagramReel[] = [];
    const resolvedByHistory = new Map<
      string,
      Array<{ igUserId: string; res: MetaSocialPublishResult }>
    >();

    for (const out of outcomes) {
      const resolved = out.igRes.ok || out.igRes.statusCode === "ERROR";
      if (!resolved) {
        remainingPending.push(out.pending);
      }
      if (resolved && out.pending.historyId) {
        const arr = resolvedByHistory.get(out.pending.historyId) || [];
        arr.push({ igUserId: out.igUserId, res: out.igRes });
        resolvedByHistory.set(out.pending.historyId, arr);
      }
    }

    if (!dryRun && !options.containerIdOverride) {
      await savePendingInstagramReels(remainingPending);
    }

    if (!dryRun && resolvedByHistory.size > 0) {
      const history = await listReelHistory();
      for (const [historyId, updates] of resolvedByHistory.entries()) {
        const existing = history.find((item) => item.id === historyId);
        if (!existing) continue;
        const nextInstagram = mergeInstagramPublishResult(existing.instagram, updates);
        await saveReelHistoryEntry({
          ...existing,
          instagram: nextInstagram,
        });
      }
    }

    const primaryOutcome =
      outcomes.find((o) => o.igRes.ok) || outcomes[0];
    const anyOk = outcomes.some((o) => o.igRes.ok || o.igRes.skipped);
    const resolvedOkCount = outcomes.filter((o) => o.igRes.ok && !o.igRes.skipped).length;

    return {
      ok: anyOk,
      containerId: primaryOutcome.pending.containerId,
      instagram: primaryOutcome.igRes,
      finalizedCount: resolvedOkCount,
      remainingPendingCount: remainingPending.length,
      ...(anyOk ? {} : { reason: primaryOutcome.igRes.reason }),
    };
  } finally {
    if (useFinalizeLock) {
      await rtdbSet("marketing/reelsIgFinalizeLockAt", null).catch(() => null);
    }
  }
}

/**
 * Converts a stored Cloudinary MP4 URL into a WhatsApp-compliant H.264 Constrained Baseline
 * Level 3.0 + AAC 44.1kHz MP4 so Meta media scrutiny never rejects it with error 131053.
 */
export function buildWhatsAppCompatibleReelUrl(videoUrl: string, compact = false): string {
  const clean = String(videoUrl || "").trim();
  if (!clean) return "";
  if (clean.includes("vc_h264:baseline")) return clean;
  const preset = compact
    ? "c_limit,w_540,vc_h264:baseline:3.0,ac_aac,af_44100,br_800k"
    : "c_limit,w_720,vc_h264:baseline:3.0,ac_aac,af_44100,br_1200k";
  if (clean.includes("/video/upload/")) {
    return clean.replace("/video/upload/", `/video/upload/${preset}/`);
  }
  return clean;
}

function isMp4HighProfile(buf: Buffer): boolean {
  const avccIdx = buf.indexOf("avcC");
  return avccIdx >= 0 && avccIdx + 5 < buf.length && buf[avccIdx + 5] === 100;
}

export function isFragmentedMp4(buf: Buffer): boolean {
  const ftyp = buf.byteLength >= 12 ? buf.toString("ascii", 8, 12) : "";
  return ftyp === "iso6" || buf.includes("moof");
}

export function isWhatsAppIncompatibleMp4(buf: Buffer): boolean {
  return isMp4HighProfile(buf) || isFragmentedMp4(buf);
}

export function buildReelWhatsAppGreeting(
  title: string,
  isOwner: boolean,
  nowMs = Date.now()
): string {
  const istHour = new Date(nowMs + 330 * 60 * 1000).getUTCHours();
  const timeGreet =
    istHour < 12 ? "Good Morning" : istHour < 16 ? "Good Afternoon" : "Good Evening";
  return isOwner
    ? `🙏 Vanakkam! ${timeGreet} ✨\nToday's YAGA'S MART 30s Reel for *${title}* is ready below:`
    : `🙏 Vanakkam! ${timeGreet} from *YAGA'S MART* ✨\nCheck out today's special offer video for *${title}* below:`;
}

async function resolveApprovedVideoReelTemplate(): Promise<{
  name: string;
  language: string;
} | null> {
  const envName = (process.env.WHATSAPP_REEL_TEMPLATE_NAME || "").trim();
  const envLang = (process.env.WHATSAPP_REEL_TEMPLATE_LANG || "en").trim() || "en";
  if (envName) {
    return { name: envName, language: envLang };
  }
  const token = (process.env.WHATSAPP_TOKEN || "").trim();
  const wabaId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "1756802511654870").trim();
  if (!token || !wabaId) return null;
  try {
    const graphVer = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";
    const res = await fetch(
      `https://graph.facebook.com/${graphVer}/${encodeURIComponent(
        wabaId
      )}/message_templates?name=yaga_daily_reel_video&fields=name,status,language`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      data?: Array<{ name?: string; status?: string; language?: string }>;
    } | null;
    const approved = (data?.data || []).find(
      (t) => t.name === "yaga_daily_reel_video" && t.status === "APPROVED"
    );
    if (approved) {
      return { name: approved.name!, language: approved.language || "en" };
    }
  } catch {
    // Non-fatal template lookup
  }
  return null;
}

export async function sendReelViaWhatsApp(
  prepared: PreparedReel,
  settings: ReelsSettings,
  dryRun: boolean
): Promise<{ mode: ReelWhatsAppMode; sentCount: number; results: WhatsAppSendResult[] }> {
  const mode = settings.whatsappMode;
  if (mode === "none") {
    return { mode, sentCount: 0, results: [] };
  }

  const recipients = new Set<string>();
  const cleanOwner = normalizeWhatsAppPhone(settings.ownerPhone || "");
  if (cleanOwner.length >= 10) {
    recipients.add(cleanOwner);
  }

  const chatWindowLastIn = new Map<string, number>();
  const now = Date.now();
  const [remoteChats, localChats] = await Promise.all([
    rtdbGet<Record<string, { profile?: { waId?: string; phone?: string; optedOut?: boolean; lastInboundAt?: number } }>>(
      "whatsapp/chats"
    ).catch(() => null),
    listLocalChats().catch(() => []),
  ]);
  const consider = (p?: { waId?: string; phone?: string; optedOut?: boolean; lastInboundAt?: number }) => {
    if (!p || p.optedOut) return;
    const phone = (p.phone || p.waId || "").replace(/\D/g, "");
    const lastIn = Number(p.lastInboundAt) || 0;
    if (phone.length >= 10 && lastIn > (chatWindowLastIn.get(phone) || 0)) {
      chatWindowLastIn.set(phone, lastIn);
    }
    if (mode === "active_24h" && now - lastIn < DAY_MS && phone.length >= 10) {
      recipients.add(phone);
    }
  };
  for (const c of localChats) consider(c.profile);
  if (remoteChats && typeof remoteChats === "object") {
    for (const c of Object.values(remoteChats)) consider(c?.profile);
  }

  const recipientsList = Array.from(recipients);
  const compactFallbackUrl = buildWhatsAppCompatibleReelUrl(prepared.videoUrl, true);
  const waCandidates = Array.from(
    new Set(
      [
        prepared.waVideoUrl,
        buildWhatsAppCompatibleReelUrl(prepared.videoUrl, false),
        compactFallbackUrl,
        prepared.videoUrl,
      ].filter((u): u is string => Boolean(u && u.trim()))
    )
  );
  // Safe fallback link MUST stay under 16 MB; prefer compact 540p preset unless an earlier candidate fits <= 15 MB.
  let waSourceUrl = compactFallbackUrl || waCandidates[0] || prepared.videoUrl;

  let uploadedMediaId: string | undefined;
  let uploadedMime = "video/mp4";
  if (!dryRun && recipientsList.length > 0 && waCandidates.length > 0) {
    const MAX_WA_BYTES = 15.0 * 1024 * 1024;
    for (let i = 0; i < waCandidates.length; i++) {
      const candUrl = waCandidates[i];
      try {
        // Fast HEAD pre-check skips >15 MB videos immediately without burning timeout budget.
        const headRes = await fetch(candUrl, { method: "HEAD", signal: AbortSignal.timeout(4000) }).catch(() => null);
        const headBytes = Number(headRes?.headers.get("content-length") || 0);
        if (headBytes > MAX_WA_BYTES) {
          continue;
        }
        const vidRes = await fetch(candUrl, { signal: AbortSignal.timeout(18000) });
        if (!vidRes.ok) continue;
        const buf = Buffer.from(await vidRes.arrayBuffer());
        if (buf.byteLength === 0 || buf.byteLength > MAX_WA_BYTES) continue;
        // Skip fragmented iso6/moof MP4s or High-Profile (avcC 100) MP4s so Meta media scrutiny never returns 131053
        if (isWhatsAppIncompatibleMp4(buf) && i < waCandidates.length - 1) {
          continue;
        }
        waSourceUrl = candUrl;
        const up = await uploadWhatsAppMedia(
          buf,
          uploadedMime,
          "yaga-6am-reel.mp4",
          dryRun,
          20000
        );
        if (up.ok && up.mediaId && !up.skipped) {
          uploadedMediaId = up.mediaId;
          break;
        }
      } catch {
        // Try next candidate
      }
    }
  }

  const anyClosed24h = recipientsList.some((p) => {
    const lastIn = chatWindowLastIn.get(p) || 0;
    return !(lastIn > 0 && now - lastIn < DAY_MS);
  });
  const approvedVideoTpl =
    !dryRun && anyClosed24h
      ? await resolveApprovedVideoReelTemplate()
      : process.env.WHATSAPP_REEL_TEMPLATE_NAME?.trim()
        ? {
            name: process.env.WHATSAPP_REEL_TEMPLATE_NAME.trim(),
            language: (process.env.WHATSAPP_REEL_TEMPLATE_LANG || "en").trim() || "en",
          }
        : null;
  const results: WhatsAppSendResult[] = [];
  let sentCount = 0;

  for (const phone of recipientsList) {
    const isOwner = phone === cleanOwner;
    const msgCaption = `${prepared.caption}`.slice(0, 1024);
    const lastIn = chatWindowLastIn.get(phone) || 0;
    const hasOpen24hWindow = lastIn > 0 && now - lastIn < DAY_MS;

    let res: WhatsAppSendResult;
    if (uploadedMediaId && approvedVideoTpl && !hasOpen24hWindow) {
      res = await sendWhatsAppVideoTemplate(
        phone,
        approvedVideoTpl.name,
        approvedVideoTpl.language,
        uploadedMediaId,
        [prepared.candidate.title, prepared.caption.slice(0, 900)],
        dryRun
      );
    } else if (!hasOpen24hWindow && !dryRun) {
      // Never send free-form text/video outside 24h (Meta accepts the API call and silently drops it with #131047).
      // Use the already-approved yaga_vip_offer_reengage template for the owner so the Reel alert + MP4 URL always arrives.
      if (isOwner) {
        res = await sendWhatsAppTemplate(
          phone,
          "yaga_vip_offer_reengage",
          "en",
          [
            "Owner",
            `${prepared.candidate.title} (Daily Reel)`,
            prepared.waVideoUrl || prepared.videoUrl,
          ],
          dryRun
        );
      } else {
        res = {
          ok: false,
          reason: "24h WhatsApp customer window closed (#131047) and no approved video template available.",
        };
      }
    } else {
      // Open 24h window: send greeting message FIRST, then playable MP4 video + caption SECOND (₹0 free-form)
      const greetingText = buildReelWhatsAppGreeting(prepared.candidate.title, isOwner, now);
      const greetRes = await sendWhatsAppText(phone, greetingText, dryRun);
      results.push(greetRes);
      if (greetRes.ok && !greetRes.skipped) sentCount += 1;
      if (!dryRun) {
        await new Promise((r) => setTimeout(r, 700));
      }
      res = uploadedMediaId
        ? await sendWhatsAppVideoById(phone, uploadedMediaId, msgCaption, dryRun)
        : await sendWhatsAppVideo(phone, waSourceUrl, msgCaption, dryRun);
    }

    if (!res.ok && isOwner && !dryRun && hasOpen24hWindow) {
      res = await sendWhatsAppText(
        phone,
        `⚠️ Video attachment fallback link:\n${prepared.videoUrl}\n\n${prepared.caption}`,
        dryRun
      );
    }
    if (res.ok && !res.skipped) sentCount += 1;
    results.push(res);
  }

  return { mode, sentCount, results };
}

/**
 * Checks whether a live (non-dryRun) Reel has already been published in the
 * current IST slot (Morning: 05:00-12:00 IST for 6 AM; Evening: 15:00-22:00 IST for 4 PM).
 * Prevents duplicate publishes across cron-job.org & GitHub Actions backup schedules.
 */
export function hasReelPostedInCurrentSlot(
  history: ReelHistoryEntry[],
  nowMs = Date.now()
): {
  posted: boolean;
  slot: "morning" | "evening" | "off_slot";
  latestAt?: number;
} {
  const istNow = new Date(nowMs + 330 * 60 * 1000);
  const istDate = istNow.toISOString().slice(0, 10);
  const hour = istNow.getUTCHours();
  const slot: "morning" | "evening" | "off_slot" =
    hour >= 5 && hour < 12 ? "morning" : hour >= 15 && hour < 22 ? "evening" : "off_slot";
  if (slot === "off_slot") return { posted: false, slot };

  const inSlot = history.find((h) => {
    if (!h || h.dryRun) return false;
    const publishedOk = Boolean(h.facebook?.ok || h.instagram?.ok);
    if (!publishedOk) return false;
    const t = new Date(Number(h.createdAt || 0) + 330 * 60 * 1000);
    if (t.toISOString().slice(0, 10) !== istDate) return false;
    const hr = t.getUTCHours();
    return slot === "morning" ? hr >= 5 && hr < 12 : hr >= 15 && hr < 22;
  });

  return {
    posted: Boolean(inSlot),
    slot,
    latestAt: inSlot?.createdAt,
  };
}

/**
 * Hourly self-healing watchdog invoked alongside `/api/whatsapp/cron/morning` (which runs
 * reliably every hour via cron-job.org). If a scheduled 6:00 AM or 4:00 PM IST Reel is missed
 * (>15 mins past slot start) or has an un-finalized IG container, it auto-finalizes or
 * dispatches the GitHub Pro recovery publish and alerts the owner on WhatsApp.
 */
export async function runReelsSlotWatchdog(
  options: { dryRun?: boolean; nowMs?: number; dispatchFn?: (mode: "publish" | "prepare" | "dry_run") => Promise<{ ok: boolean; reason?: string }> } = {}
): Promise<{
  checked: boolean;
  action: "already_posted" | "outside_recovery_window" | "paused" | "cooldown" | "ig_finalized" | "recovery_dispatched" | "dispatch_failed";
  slot?: string;
  detail?: string;
}> {
  const dryRun = Boolean(options.dryRun);
  const nowMs = options.nowMs ?? Date.now();
  const settings = await getReelsSettings();
  if (!settings.enabled && !dryRun) {
    return { checked: true, action: "paused" };
  }

  const istNow = new Date(nowMs + 330 * 60 * 1000);
  const istMins = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
  const inMorningRecovery = istMins >= 6 * 60 + 15 && istMins < 12 * 60;
  const inEveningRecovery = istMins >= 16 * 60 + 15 && istMins < 22 * 60;
  const slot = inMorningRecovery ? "morning" : inEveningRecovery ? "evening" : "off_slot";
  if (slot === "off_slot") {
    return { checked: true, action: "outside_recovery_window", slot };
  }

  // First finalize any lingering IN_PROGRESS IG containers (supports all configured IG accounts)
  const pendingIgList = await getPendingInstagramReels().catch(() => []);
  const duePendingIg = pendingIgList.some(
    (item) => nowMs - Number(item.createdAt || 0) >= 60_000
  );
  if (duePendingIg) {
    const fin = await finalizePendingInstagramReel({ dryRun }).catch(() => null);
    if (fin?.ok && !fin.skipped) {
      return { checked: true, action: "ig_finalized", slot, detail: fin.containerId };
    }
  }

  const history = await listReelHistory();
  const slotStatus = hasReelPostedInCurrentSlot(history, nowMs);
  if (slotStatus.posted) {
    // Self-heal missing YouTube channels if today's slot published elsewhere but YT missed
    const latestSlotEntry = history.find((h) => !h.dryRun && h.createdAt === slotStatus.latestAt);
    const hasMissingYt = Boolean(
      latestSlotEntry &&
        settings.postToYouTube !== false &&
        latestSlotEntry.youtube &&
        !latestSlotEntry.youtube.skipped &&
        (!latestSlotEntry.youtube.ok ||
          (Array.isArray(latestSlotEntry.youtube.accounts) &&
            latestSlotEntry.youtube.accounts.some((a) => !a.ok && !a.skipped)))
    );
    if (hasMissingYt && latestSlotEntry && !dryRun) {
      await retryReelYouTubePublish(latestSlotEntry.id).catch(() => null);
    }
    return { checked: true, action: "already_posted", slot };
  }

  const lastRecoveryAt = !dryRun
    ? await rtdbGet<number>("marketing/reelsAutoRecoveryAt").catch(() => null)
    : null;
  if (lastRecoveryAt && nowMs - Number(lastRecoveryAt) < 20 * 60 * 1000) {
    return { checked: true, action: "cooldown", slot };
  }

  if (dryRun) {
    return {
      checked: true,
      action: "recovery_dispatched",
      slot,
      detail: "dryRun: would dispatch publish recovery worker",
    };
  }

  await rtdbSet("marketing/reelsAutoRecoveryAt", nowMs).catch(() => null);
  const dispatchImpl = options.dispatchFn || ((m: "publish" | "prepare" | "dry_run") => dispatchGitHubRenderWorkflow({ mode: m }));
  const dis = await dispatchImpl("publish").catch((err) => ({
    ok: false,
    reason: err instanceof Error ? err.message : "Dispatch exception",
  }));

  const rawOwner = String(settings.ownerPhone || "917406624874").replace(/\D/g, "");
  const ownerWa = rawOwner.length === 10 ? `91${rawOwner}` : rawOwner;
  if (ownerWa) {
    const alertText = dis.ok
      ? `🛡️ *YAGA Auto-Reels Watchdog (${slot.toUpperCase()})*\nScheduled Reel was not posted by ${slot === "morning" ? "6:15 AM" : "4:15 PM"} IST, so backup Pro Renderer + Publisher was automatically triggered.`
      : `⚠️ *YAGA Auto-Reels Alert (${slot.toUpperCase()})*\nScheduled Reel missed AND auto-recovery dispatch failed: ${dis.reason || "Check GitHub/cron-job.org tokens"}.`;
    await sendWhatsAppText(ownerWa, alertText, dryRun).catch(() => null);
  }

  return {
    checked: true,
    action: dis.ok ? "recovery_dispatched" : "dispatch_failed",
    slot,
    detail: dis.reason,
  };
}

export async function runDailyReelsPipeline(
  options: {
    stage?: "prepare" | "stitch" | "publish" | "ig-finalize" | "all";
    dryRun?: boolean;
    renderVideo?: boolean;
    trigger?: "cron" | "manual";
    ifDue?: boolean;
    localVideoPath?: string;
  } = {}
) {
  const stage = options.stage || "all";
  const dryRun = Boolean(options.dryRun);
  const renderVideo = Boolean(options.renderVideo);
  const trigger = options.trigger || "cron";
  const settings = await getReelsSettings();

  if (trigger === "cron" && !settings.enabled && !dryRun) {
    return {
      ok: true,
      skipped: true,
      reason: "Daily Reels Auto-Post is paused in admin settings.",
    };
  }

  const shouldLockPublish =
    !dryRun && (stage === "publish" || stage === "all") && (trigger === "cron" || Boolean(options.ifDue));
  const publishLockOwner = shouldLockPublish
    ? `pub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    : "";
  const currentSlot = hasReelPostedInCurrentSlot([], Date.now()).slot;

  if (options.ifDue && !dryRun && (stage === "publish" || stage === "all")) {
    const history = await listReelHistory();
    const slotStatus = hasReelPostedInCurrentSlot(history);
    if (slotStatus.posted) {
      return {
        ok: true,
        skipped: true,
        stage,
        reason: `Already posted for today's ${slotStatus.slot} reel slot.`,
        slotStatus,
      };
    }
  }

  if (shouldLockPublish) {
    const locked = await acquireSlotPublishLock(currentSlot, publishLockOwner);
    if (!locked) {
      return {
        ok: true,
        skipped: true,
        stage,
        reason: `Publish already running in-flight for the ${currentSlot} slot.`,
      };
    }
  }

  try {

  if (stage === "ig-finalize") {
    const fin = await finalizePendingInstagramReel({ dryRun });
    return {
      ...fin,
      stage: "ig-finalize",
      dryRun,
    };
  }

  if (stage === "stitch") {
    const stitchRes = await stitchDailyReel({ dryRun, renderVideo });
    if (!stitchRes.ok || !stitchRes.prepared) {
      return {
        ok: false,
        stage: "stitch",
        reason: stitchRes.reason || "Failed to stitch master MP4",
      };
    }
    return {
      ok: true,
      stage: "stitch",
      dryRun,
      stitchedNow: stitchRes.stitchedNow,
      prepared: stitchRes.prepared,
    };
  }

  const prep = await prepareDailyReel({
    dryRun,
    renderVideo,
    forceRefresh: stage === "prepare" || (stage === "all" && trigger === "manual"),
  });
  if (!prep.ok || !prep.prepared) {
    return {
      ok: false,
      stage,
      reason: prep.reason || "Failed to prepare daily reel",
    };
  }

  // Prevent accidental 90s double-click / double-dispatch duplicate posting of the same Reel
  if (!dryRun && (stage === "publish" || stage === "all")) {
    const recentHist = await listReelHistory();
    const justPostedSame = recentHist.find(
      (h) =>
        !h.dryRun &&
        Date.now() - Number(h.createdAt || 0) < 90_000 &&
        (h.videoUrl === prep.prepared?.videoUrl ||
          h.candidateKey === prep.prepared?.candidate.candidateKey)
    );
    if (justPostedSame) {
      return {
        ok: true,
        skipped: true,
        stage,
        reason: `Skipped duplicate publish within 90s for "${justPostedSame.title}".`,
        entry: justPostedSame,
      };
    }
  }

  if (stage === "prepare") {
    return {
      ok: true,
      stage: "prepare",
      dryRun,
      prepared: prep.prepared,
    };
  }

  // Ensure 3 segments + audio are stitched into static master MP4 before publishing
  const stitchRes = await stitchDailyReel({
    dryRun,
    renderVideo,
    preparedOverride: prep.prepared,
  });
  if (!stitchRes.ok || !stitchRes.prepared) {
    return {
      ok: false,
      stage,
      reason: stitchRes.reason || "Failed to stitch 30s master reel before publishing",
    };
  }

  const prepared = stitchRes.prepared;
  const igUserIds = (process.env.IG_USER_ID?.trim() || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const fbPageIds = (process.env.FB_PAGE_ID?.trim() || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const socialToken = process.env.META_SOCIAL_TOKEN?.trim() || "";

  const igPollOpts =
    trigger === "cron"
      ? { maxPollAttempts: 16, pollIntervalMs: 3000 }
      : { maxPollAttempts: 15, pollIntervalMs: 3000 };

  let igAccountResults: Array<{ igUserId: string; res: MetaSocialPublishResult }> = [];
  const publishIgAccounts = async (): Promise<MetaSocialPublishResult> => {
    if (!settings.postToInstagram) {
      return { ok: true, skipped: true, reason: "Instagram disabled in settings" };
    }
    if (igUserIds.length === 0) {
      const r = await publishInstagramReel({
        igUserId: "",
        accessToken: socialToken,
        videoUrl: prepared.videoUrl,
        caption: prepared.caption,
        dryRun,
        ...igPollOpts,
      });
      igAccountResults = [{ igUserId: "", res: r }];
      return r;
    }
    igAccountResults = await Promise.all(
      igUserIds.map(async (id) => ({
        igUserId: id,
        res: await publishInstagramReel({
          igUserId: id,
          accessToken: socialToken,
          videoUrl: prepared.videoUrl,
          caption: prepared.caption,
          dryRun,
          ...igPollOpts,
        }),
      }))
    );
    const primary = igAccountResults.find((x) => x.res.ok)?.res || igAccountResults[0].res;
    return igAccountResults.length > 1
      ? { ...primary, raw: igAccountResults.map((x) => ({ igUserId: x.igUserId, ...x.res })) }
      : primary;
  };

  const publishFbPages = async (): Promise<MetaSocialPublishResult> => {
    if (!settings.postToFacebook) {
      return { ok: true, skipped: true, reason: "Facebook disabled in settings" };
    }
    if (fbPageIds.length === 0) {
      return publishFacebookReel({
        fbPageId: "",
        accessToken: socialToken,
        videoUrl: prepared.videoUrl,
        description: prepared.caption,
        dryRun,
      });
    }
    const pageResults = await Promise.all(
      fbPageIds.map((id) =>
        publishFacebookReel({
          fbPageId: id,
          accessToken: socialToken,
          videoUrl: prepared.videoUrl,
          description: prepared.caption,
          dryRun,
        })
      )
    );
    const primary = pageResults.find((r) => r.ok) || pageResults[0];
    return pageResults.length > 1 ? { ...primary, raw: pageResults } : primary;
  };

  const publishYouTube = async (): Promise<YouTubePublishResult> => {
    if (settings.postToYouTube === false) {
      return { ok: true, skipped: true, reason: "YouTube disabled in settings" };
    }
    const ytMeta = formatYouTubeShortMetadata({
      title: prepared.candidate.title,
      category: prepared.candidate.category,
      shop: prepared.candidate.shop,
      price: prepared.candidate.price,
      mrp: prepared.candidate.mrp,
      caption: prepared.caption,
      linkUrl: prepared.candidate.linkUrl,
    });
    return publishYouTubeShortAllChannels({
      videoUrl: prepared.videoUrl,
      localVideoPath: options.localVideoPath,
      title: ytMeta.title,
      description: ytMeta.description,
      tags: ytMeta.tags,
      privacyStatus: sanitizeYouTubePrivacy(settings.youtubePrivacy),
      dryRun,
    });
  };

  const [instagram, facebook, youtube, whatsapp] = await Promise.all([
    publishIgAccounts(),
    publishFbPages(),
    publishYouTube(),
    sendReelViaWhatsApp(prepared, settings, dryRun),
  ]);

  const entry: ReelHistoryEntry = {
    id: `reel_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    candidateKey: prepared.candidate.candidateKey,
    title: prepared.candidate.title,
    kind: prepared.candidate.kind,
    shop: prepared.candidate.shop,
    category: prepared.candidate.category,
    videoUrl: prepared.videoUrl,
    caption: prepared.caption,
    durationSec: prepared.durationSec,
    themeId: prepared.themeId,
    skillId: prepared.skillId,
    archetypeId: prepared.archetypeId,
    scriptAngleIndex: prepared.scriptAngleIndex,
    layoutArch: prepared.layoutArch,
    captionStyle: prepared.captionStyle,
    songPublicId: prepared.songPublicId,
    songTitle: prepared.songTitle,
    keyframeSheetUrl: prepared.keyframeSheetUrl,
    customHookLine: prepared.customHookLine,
    renderEngine: prepared.renderEngine,
    voiceEnabled: prepared.voiceEnabled,
    voiceName: prepared.voiceName,
    voiceGender: prepared.voiceGender,
    dryRun,
    createdAt: Date.now(),
    instagram,
    facebook,
    youtube,
    whatsapp: {
      mode: whatsapp.mode,
      sentCount: whatsapp.sentCount,
      results: whatsapp.results,
    },
  };

  if (!dryRun) {
    const writes: Array<Promise<unknown>> = [
      saveReelHistoryEntry(entry),
      savePreparedReel(null),
    ];
    if (prepared.customQueueId) {
      writes.push(saveCustomReelQueue(null));
    }
    if (prepared.editOverrideId) {
      writes.push(saveReelEditOverride(null));
    }
    const pendingIgItems: PendingInstagramReel[] = igAccountResults
      .filter(
        (x) =>
          !x.res.ok &&
          Boolean(x.res.containerId) &&
          (x.res.pendingContainer || /IN_PROGRESS/i.test(x.res.reason || ""))
      )
      .map((x) => ({
        containerId: x.res.containerId!,
        igUserId: x.igUserId || undefined,
        historyId: entry.id,
        candidateKey: entry.candidateKey,
        title: entry.title,
        createdAt: entry.createdAt,
      }));
    if (pendingIgItems.length > 0) {
      writes.push(savePendingInstagramReels(pendingIgItems));
    }
    writes.push(setPublishWhenReadySlot(null));
    await Promise.all(writes);

    const issues: string[] = [];
    if (settings.postToInstagram && !instagram.skipped) {
      const hardIgFails = igAccountResults.filter(
        (x) => !x.res.ok && !x.res.pendingContainer && !/IN_PROGRESS/i.test(x.res.reason || "")
      );
      if (hardIgFails.length > 0) {
        issues.push(`IG (${hardIgFails.map((x) => x.res.reason || "failed").join("; ")})`);
      }
    }
    if (settings.postToFacebook && !facebook.ok && !facebook.skipped) {
      issues.push(`FB (${facebook.reason || "failed"})`);
    }
    if (settings.postToYouTube !== false && !youtube.ok && !youtube.skipped) {
      issues.push(`YT (${youtube.reason || "failed"})`);
    }
    if (issues.length > 0) {
      await notifyReelsOwnerAlert(
        `⚠️ *YAGA Auto-Reels Partial/Failed Publish* (${entry.title}):\n${issues.join("\n")}`,
        false
      );
    } else {
      await rtdbSet("marketing/reelsLastError", null).catch(() => null);
    }
  }

  return {
    ok: true,
    stage,
    dryRun,
    entry,
  };
  } finally {
    if (publishLockOwner) {
      await releaseSlotPublishLock(publishLockOwner);
    }
  }
}

/**
 * Re-uploads an already-rendered Reel from history to YouTube Shorts without re-rendering video.
 */
export async function retryReelYouTubePublish(historyId: string): Promise<{
  ok: boolean;
  youtube?: YouTubePublishResult;
  entry?: ReelHistoryEntry;
  reason?: string;
}> {
  const [settings, history, connectedAccounts] = await Promise.all([
    getReelsSettings(),
    listReelHistory(),
    listStoredYouTubeAccounts(),
  ]);
  const entry = history.find((item) => item.id === historyId);
  if (!entry) {
    return { ok: false, reason: "History entry not found." };
  }
  if (!entry.videoUrl) {
    return { ok: false, reason: "This history item has no MP4 videoUrl to upload." };
  }

  const enabledAccounts = connectedAccounts.filter((a) => a.enabled !== false);
  if (enabledAccounts.length === 0) {
    return { ok: false, reason: "No enabled YouTube channels connected yet." };
  }

  // Determine which enabled channels already succeeded for this Reel (preserving legacy single-channel results)
  const existingOk: YouTubeChannelPublishOutcome[] = [];
  if (Array.isArray(entry.youtube?.accounts)) {
    for (const accOut of entry.youtube.accounts) {
      if (accOut?.ok && !accOut?.skipped && accOut?.id) {
        existingOk.push(accOut);
      }
    }
  } else if (entry.youtube?.ok && !entry.youtube?.skipped && entry.youtube?.id) {
    const matched =
      enabledAccounts.find(
        (a) => a.channelTitle === entry.youtube?.channelTitle || a.channelHandle === entry.youtube?.channelTitle
      ) || enabledAccounts[0];
    if (matched?.channelId) {
      existingOk.push({
        channelId: matched.channelId,
        channelTitle: matched.channelTitle || entry.youtube.channelTitle || "YouTube Channel",
        channelHandle: matched.channelHandle,
        ok: true,
        id: entry.youtube.id,
        permalink: entry.youtube.permalink,
      });
    }
  }

  const doneIds = new Set(existingOk.map((x) => x.channelId).filter(Boolean));
  const missingIds = enabledAccounts.map((a) => a.channelId || "").filter((id) => id && !doneIds.has(id));
  if (missingIds.length === 0) {
    return {
      ok: true,
      youtube: entry.youtube,
      entry,
      reason: "Already live on all connected YouTube channels.",
    };
  }

  const ytMeta = formatYouTubeShortMetadata({
    title: entry.title,
    category: entry.category,
    shop: entry.shop,
    caption: entry.caption,
  });
  const newRes = await publishYouTubeShortAllChannels({
    videoUrl: entry.videoUrl,
    title: ytMeta.title,
    description: ytMeta.description,
    tags: ytMeta.tags,
    privacyStatus: sanitizeYouTubePrivacy(settings.youtubePrivacy),
    onlyChannelIds: missingIds,
    dryRun: false,
  });

  const mergedAccounts: YouTubeChannelPublishOutcome[] = [...existingOk];
  for (const out of newRes.accounts || []) {
    const idx = mergedAccounts.findIndex((m) => m.channelId && m.channelId === out.channelId);
    if (idx >= 0) mergedAccounts[idx] = out;
    else mergedAccounts.push(out);
  }
  const primaryLive = mergedAccounts.find((m) => m.ok && !m.skipped) || existingOk[0];
  const anyNewOk = Boolean((newRes.accounts || []).some((o) => o.ok && !o.skipped) || (newRes.ok && !newRes.skipped));
  const firstErr = (newRes.accounts || []).find((o) => !o.ok)?.reason || newRes.reason;

  const youtube: YouTubePublishResult = {
    ok: Boolean(primaryLive || newRes.ok),
    skipped: !primaryLive && newRes.skipped,
    id: primaryLive?.id || newRes.id,
    permalink: primaryLive?.permalink || newRes.permalink,
    channelTitle: mergedAccounts
      .filter((m) => m.ok && !m.skipped)
      .map((m) => m.channelHandle || m.channelTitle)
      .join(" + "),
    privacyStatus: sanitizeYouTubePrivacy(settings.youtubePrivacy),
    accounts: mergedAccounts.length ? mergedAccounts : newRes.accounts,
    reason: firstErr,
  };

  const updated: ReelHistoryEntry = {
    ...entry,
    youtube,
  };
  if (anyNewOk || existingOk.length > 0) {
    await saveReelHistoryEntry(updated);
  }
  return {
    ok: anyNewOk || Boolean(primaryLive && !firstErr),
    youtube,
    entry: updated,
    reason: firstErr,
  };
}

export interface StudioRenderJob {
  candidate: ReelCandidate;
  showcase: ReelCandidate[];
  customMedia?: CustomReelMediaItem[];
  customQueueId?: string;
  caption: string;
  skill: SelectedVideoSkill;
  theme: ReelThemePalette;
  song: ReelSongClip | null;
  settings: ReelsSettings;
  studioVersion?: string;
  durationSec: number;
  voiceScript: string;
  voiceEnabled: boolean;
  voiceName?: string;
  voiceGender?: "male" | "female";
  voicePcmBase64?: string;
  voiceAudioBase64?: string;
  voiceAudioFormat?: "pcm24k" | "mp3";
  voiceEngineUsed?: string;
  captionBeats?: string[];
  timedCaptions?: TimedCaptionSegment[];
  captionStyle?: ReelCaptionStyleId;
  layoutArch?: ReelLayoutArchitecture;
  archetypeId?: ReelArchetypeId;
  scriptAngleIndex?: number;
  featureCallouts?: string[];
  focalPoint?: { x: number; y: number };
  voiceDurationSec?: number;
  customHookLine?: string;
  editOverrideId?: string;
  effectSeed?: number;
  productionMode?: ReelProductionMode;
  timeline?: EditingTimelineDocument;
}

const REEL_CAPTION_STYLES: ReelCaptionStyleId[] = [
  "viral_pop",
  "glass_karaoke",
  "neon_impact",
  "editorial_luxe",
  "headline_card",
];

const REEL_LAYOUT_ARCHITECTURES: ReelLayoutArchitecture[] = [
  "apple_takeover",
  "anamorphic_film",
  "macro_hud_loupe",
  "split_magazine",
];

/**
 * Picks one of 4 distinct visual architectures per Reel (avoiding the most recent 2)
 * so every Reel breaks away from the static single-template look automatically.
 */
export function selectRandomLayoutArchitecture(
  history: Array<{ dryRun?: boolean; layoutArch?: ReelLayoutArchitecture }> = [],
  candidateKind: "product" | "banner" = "product"
): ReelLayoutArchitecture {
  const recent = new Set(
    history
      .filter((h) => !h.dryRun && h.layoutArch)
      .slice(0, 2)
      .map((h) => h.layoutArch as ReelLayoutArchitecture)
  );
  // Pre-printed promotional banners contain embedded typography; avoid macro loupe magnifier on banners
  const allowed =
    candidateKind === "banner"
      ? REEL_LAYOUT_ARCHITECTURES.filter((id) => id !== "macro_hud_loupe")
      : REEL_LAYOUT_ARCHITECTURES;
  const pool = allowed.filter((id) => !recent.has(id));
  const candidates = pool.length > 0 ? pool : allowed;
  return candidates[Math.floor(Math.random() * candidates.length)] || "apple_takeover";
}

/**
 * Extracts 3 concise punchy callout tags from Gemini Vision analysis (or product
 * metadata fallback) for laser-callout HUDs & architectural motion frames.
 */
export function extractSmartFeatureCallouts(
  candidate: ReelCandidate,
  vision?: { featureCallouts?: string[]; visualDetails?: string; spokenCategory?: string } | null
): string[] {
  if (vision?.featureCallouts && vision.featureCallouts.length > 0) {
    return vision.featureCallouts.slice(0, 3);
  }
  const cat = (vision?.spokenCategory || candidate.category || "Studio Deal").toUpperCase().slice(0, 18);
  const priceTag = candidate.price ? `ONLY ₹${candidate.price}` : "DIRECT OFFER";
  const codTag = candidate.shop === "wholesale" ? "BULK B2B RATE" : "100% CASH DELIVERY";
  return [cat, priceTag, codTag];
}

/**
 * Randomly chooses an eye-catching bottom caption & typography style per Reel
 * while avoiding repeating the most recently used styles (zero settings needed).
 */
export function selectRandomCaptionStyle(
  history: Array<{ dryRun?: boolean; captionStyle?: ReelCaptionStyleId }> = []
): ReelCaptionStyleId {
  const recent = new Set(
    history
      .filter((h) => !h.dryRun && h.captionStyle)
      .slice(0, 2)
      .map((h) => h.captionStyle as ReelCaptionStyleId)
  );
  const pool = REEL_CAPTION_STYLES.filter((id) => !recent.has(id));
  const candidates = pool.length > 0 ? pool : REEL_CAPTION_STYLES;
  return candidates[Math.floor(Math.random() * candidates.length)] || "viral_pop";
}

/**
 * Splits spoken Tamil/Tanglish voiceover script into snappy 2-4 word subtitle
 * chunks timed proportionally across the exact voice playback window.
 */
export function buildTimedVoiceCaptions(options: {
  spokenScript?: string;
  startOffsetSec?: number;
  speechDurationSec?: number;
  totalDurationSec?: number;
  fallbackBeats?: string[];
}): TimedCaptionSegment[] {
  const totalDur = Math.max(10, Number(options.totalDurationSec) || 31);
  const startAt = Math.max(0.45, Number(options.startOffsetSec) || 0.45);
  const spoken = String(options.spokenScript || "")
    .replace(/\s+/g, " ")
    .trim();

  const phrases: string[] = [];
  if (spoken) {
    const clauses = spoken
      .split(/(?<=[.!?।])\s+|(?:\s*[—–|•·]\s*)|\s*,\s*/g)
      .map((c) => c.trim())
      .filter(Boolean);
    for (const clause of clauses) {
      const words = clause.split(/\s+/).filter(Boolean);
      let i = 0;
      while (i < words.length) {
        const remaining = words.length - i;
        let take = remaining <= 4 ? remaining : 3;
        if (take === 3 && words.slice(i, i + 3).join(" ").length > 26 && remaining > 2) {
          take = 2;
        }
        phrases.push(words.slice(i, i + take).join(" "));
        i += take;
      }
    }
  }

  const lines =
    phrases.length > 0
      ? phrases
      : (options.fallbackBeats || []).map((b) => String(b || "").trim()).filter(Boolean);
  if (lines.length === 0) return [];

  const effectiveStart = phrases.length > 0 ? startAt : 1.65;
  const maxSpan = Math.max(4, totalDur - 0.35 - effectiveStart);
  const speechDur =
    phrases.length > 0 && Number(options.speechDurationSec) > 3
      ? Math.min(maxSpan, Number(options.speechDurationSec))
      : maxSpan;

  const weights = lines.map((line) => Math.max(4, line.replace(/\s+/g, "").length) + (/[.!?]$/.test(line) ? 3 : 0));
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || lines.length;

  let cursor = effectiveStart;
  return lines.map((text, idx) => {
    const share = (weights[idx] / totalWeight) * speechDur;
    const end = idx === lines.length - 1 ? effectiveStart + speechDur : cursor + share;
    const seg: TimedCaptionSegment = {
      startSec: Number(cursor.toFixed(2)),
      endSec: Number(Math.max(cursor + 0.35, end).toFixed(2)),
      text,
      words: text.split(/\s+/).filter(Boolean),
    };
    cursor = end;
    return seg;
  });
}

/**
 * Builds the complete Motion Studio render manifest used by the Path A
 * Chrome + FFmpeg worker (GitHub Actions / local studio CLI).
 */
export async function buildStudioRenderJob(
  options: { dryRun?: boolean; includeVoicePcm?: boolean; sourceModeOverride?: ReelSourceMode } = {}
): Promise<{ ok: boolean; job?: StudioRenderJob; reason?: string }> {
  const dryRun = Boolean(options.dryRun);
  if (!dryRun) {
    await retireExpiredAutoSongs().catch(() => null);
  }
  const [rawSettings, history, candidates, songs, customQueue, editOverride] = await Promise.all([
    getReelsSettings(),
    listReelHistory(),
    listReelCandidates(),
    listReelSongs(),
    options.dryRun ? Promise.resolve(null) : getCustomReelQueue(),
    options.dryRun ? Promise.resolve(null) : getReelEditOverride(),
  ]);
  const settings: ReelsSettings = options.sourceModeOverride
    ? { ...rawSettings, sourceMode: options.sourceModeOverride }
    : rawSettings;
  const customImages = (customQueue?.media || []).filter((m) => m.type === "image");
  const customVideos = (customQueue?.media || []).filter((m) => m.type === "video");
  const hasCustomVideo = customVideos.length > 0;
  const hasCustomMedia = Boolean(customQueue?.media?.length);

  const overrideTarget =
    !hasCustomMedia && editOverride?.candidateKey
      ? candidates.find((c) => c.candidateKey === editOverride.candidateKey)
      : null;
  const matchedCustomTarget = customQueue?.candidateKey
    ? candidates.find((c) => c.candidateKey === customQueue.candidateKey)
    : null;
  let candidate = hasCustomMedia
    ? matchedCustomTarget || null
    : overrideTarget ||
      pickNextReelCandidate(candidates, settings.sourceMode, history, true, settings.categoryFilter);

  const customVideoFrameThumbUrl =
    !customImages[0]?.url && customVideos[0]?.url?.includes("/video/upload/")
      ? customVideos[0].url
          .replace("/video/upload/", "/video/upload/so_1,f_jpg/")
          .replace(/\.[a-z0-9]+$/i, ".jpg")
      : "";
  const visionUrl = customImages[0]?.url || customVideoFrameThumbUrl || candidate?.imageUrl || "";
  const vision = visionUrl
    ? await analyzeReelImageWithGeminiVision(
        visionUrl,
        {
          titleHint: customQueue?.customTitle?.trim() || candidate?.title,
          categoryHint: customQueue?.customCategory?.trim() || candidate?.category,
        },
        dryRun
      )
    : null;

  if (!candidate && hasCustomMedia) {
    const firstImg = customImages[0]?.url || customVideoFrameThumbUrl || "";
    const cat = customQueue?.customCategory?.trim() || vision?.spokenCategory || "Special Offer";
    const resolvedTitle =
      customQueue?.customTitle?.trim() ||
      vision?.visualProductName ||
      customImages[0]?.title?.trim() ||
      customVideos[0]?.title?.trim() ||
      "YAGA'S MART Special Deal";
    const resolvedPrice =
      Number(customQueue?.customPrice) > 0
        ? Number(customQueue?.customPrice)
        : vision?.printedOfferPrice || undefined;
    candidate = {
      id: `custom_${Date.now().toString(36)}`,
      candidateKey: `hot_deals:product:custom_${customQueue?.id || Date.now().toString(36)}`,
      kind: "product",
      shop: "hot_deals",
      title: resolvedTitle,
      subtitle: vision?.visualDetails || undefined,
      category: cat,
      price: resolvedPrice,
      imageUrl: firstImg || candidates[0]?.imageUrl || `${SITE_ORIGIN}/favicon.ico`,
      linkUrl: `${SITE_ORIGIN}/yaga-hot-deals?category=${encodeURIComponent(cat)}`,
    };
  }
  if (!candidate) {
    return {
      ok: false,
      reason: `No active products/banners with images found for mode "${settings.sourceMode}".`,
    };
  }
  if (hasCustomMedia) {
    const cat = customQueue?.customCategory?.trim() || candidate.category;
    const customPriceNum = Number(customQueue?.customPrice);
    const resolvedPrice =
      Number.isFinite(customPriceNum) && customPriceNum > 0
        ? customPriceNum
        : customImages.length > 0 && vision?.printedOfferPrice
        ? vision.printedOfferPrice
        : candidate.price;
    candidate = {
      ...candidate,
      title: customQueue?.customTitle?.trim() || candidate.title,
      subtitle: vision?.visualDetails || candidate.subtitle,
      price: resolvedPrice,
      category: cat,
      linkUrl:
        candidate.shop === "wholesale"
          ? `${SITE_ORIGIN}/yagawholesale?category=${encodeURIComponent(cat)}`
          : `${SITE_ORIGIN}/yaga-hot-deals?category=${encodeURIComponent(cat)}`,
    };
  } else if (vision) {
    candidate = {
      ...candidate,
      subtitle: candidate.subtitle || vision.visualDetails,
      price: candidate.price || vision.printedOfferPrice,
    };
  }
  if (editOverride) {
    const editedPrice = Number(editOverride.price);
    candidate = {
      ...candidate,
      ...(editOverride.title?.trim() ? { title: editOverride.title.trim().slice(0, 100) } : {}),
      ...(editOverride.category?.trim() ? { category: editOverride.category.trim().slice(0, 50) } : {}),
      ...(Number.isFinite(editedPrice) && editedPrice > 0 ? { price: editedPrice } : {}),
    };
  }
  const baseCandidate: ReelCandidate = candidate;

  const recentSkillIds = history
    .filter((h) => !h.dryRun && h.skillId)
    .slice(0, 6)
    .map((h) => h.skillId as string);
  const customImageSlides: ReelCandidate[] = customImages.map((img, i) => ({
    ...baseCandidate,
    id: `${baseCandidate.id}_cimg_${i}`,
    candidateKey: `${baseCandidate.candidateKey}:custom_${i}`,
    imageUrl: img.url,
    title: img.title || baseCandidate.title,
  }));
  const showcase =
    customImageSlides.length > 0
      ? customImageSlides.slice(0, 5)
      : hasCustomVideo
      ? [baseCandidate]
      : pickShowcaseSlides(baseCandidate, candidates, settings.sourceMode);
  if (customImageSlides.length > 0) {
    candidate = { ...baseCandidate, imageUrl: customImageSlides[0].imageUrl };
  }
  const skill = selectVideoEditingSkill({
    title: candidate.title,
    category: candidate.category,
    shop: candidate.shop,
    kind: candidate.kind,
    price: candidate.price,
    mrp: candidate.mrp,
    skillOverride: editOverride?.skillId || settings.skillPreset || "random",
    logoOverride: settings.logoVariant || "auto",
    recentSkillIds,
    hasCustomVideo,
  });
  const theme = selectReelThemePalette("auto_rotate", Math.floor(Math.random() * 100));
  const song = pickNextReelSong(songs, settings, history);
  const durationSec = Math.min(45, Math.max(30, Number(settings.durationSec) || 31));
  // Randomly alternate between Voiceover + Music and Pure Trending Song-Only reels
  // so every video isn't the same voiceover format.
  const lastLiveVoice = history.find((h) => !h.dryRun)?.voiceEnabled;
  const voiceEnabled =
    settings.voiceEnabled === false
      ? false
      : typeof lastLiveVoice === "boolean"
        ? !lastLiveVoice
        : Math.random() >= 0.45;
  const resolvedVoice = resolveReelVoiceForRun(editOverride?.voiceName || settings.voiceName, history);

  const extraHighlights = hasCustomMedia
    ? []
    : showcase.slice(1).map((item) => ({
        title: item.title,
        category: item.category,
        price: item.price,
        mrp: item.mrp,
        shop: item.shop,
      }));

  const heroScriptSummary = {
    title: candidate.title,
    category: candidate.category,
    price: candidate.price,
    mrp: candidate.mrp,
    shop: candidate.shop,
    visualDetails: vision?.visualDetails || candidate.subtitle,
  };

  const recentArchetypes = history
    .filter((h) => !h.dryRun && h.archetypeId)
    .slice(0, 3)
    .map((h) => h.archetypeId as string);
  const archetype = selectUniqueReelArchetype(recentArchetypes);
  const lastAngle = history.find((h) => !h.dryRun && typeof h.scriptAngleIndex === "number")?.scriptAngleIndex;
  const scriptAngleIndex = typeof lastAngle === "number" ? (lastAngle + 1) % 6 : Math.floor(Math.random() * 6);

  const [caption, voiceScript, tamilScript] = await Promise.all([
    generateReelCaption(candidate, dryRun),
    voiceEnabled
      ? generatePromoVoiceScript(heroScriptSummary, extraHighlights, dryRun, durationSec)
      : Promise.resolve(""),
    voiceEnabled
      ? generateRichTamilReelScript(heroScriptSummary, extraHighlights, dryRun, durationSec, scriptAngleIndex)
      : Promise.resolve(""),
  ]);

  let voicePcmBase64: string | undefined;
  let voiceAudioBase64: string | undefined;
  let voiceAudioFormat: "pcm24k" | "mp3" | undefined;
  let voiceEngineUsed: string | undefined;
  let voiceUsedName: string = resolvedVoice.voiceName;
  let voiceUsedGender: "male" | "female" = resolvedVoice.voiceGender;
  let voiceSpokenText = tamilScript || voiceScript || "";
  let voiceMeasuredSec: number | undefined;
  if (voiceEnabled && (tamilScript || voiceScript) && options.includeVoicePcm !== false && !dryRun) {
    const voiceFit = await synthesizeReelVoiceoverFitted({
      script: voiceScript,
      tamilScript: tamilScript || buildNativeTamilReelScript(heroScriptSummary, extraHighlights),
      voiceName: resolvedVoice.voiceName,
      durationSec,
      dryRun: false,
    });
    const voiceRes = voiceFit?.audio || null;
    if (voiceRes) {
      voiceAudioBase64 = voiceRes.buffer.toString("base64");
      voiceAudioFormat = voiceRes.format;
      voiceEngineUsed = voiceRes.engine;
      voiceUsedName = voiceRes.voiceUsed || resolvedVoice.voiceName;
      voiceUsedGender = voiceRes.voiceGender || resolvedVoice.voiceGender;
      if (voiceRes.spokenScript) voiceSpokenText = voiceRes.spokenScript;
      if (voiceFit?.measuredSec) voiceMeasuredSec = voiceFit.measuredSec;
      if (voiceRes.format === "pcm24k") {
        voicePcmBase64 = voiceAudioBase64;
      }
      console.log(
        `[voice] measured ${voiceFit!.measuredSec.toFixed(1)}s of ${voiceFit!.reelSec}s reel (fill ${(voiceFit!.fillRatio * 100).toFixed(0)}%) · ${voiceRes.format} · attempts ${voiceFit!.attempts}${voiceFit!.extended ? " · extended" : ""}`
      );
    } else {
      console.log(`[voice] NONE produced · reel ${durationSec}s`);
    }
  }

  const discPct = skill.discountPct >= 5 ? skill.discountPct : 0;
  const captionBeats = [
    "EXCLUSIVE FLASH DROP!",
    candidate.shop === "wholesale" ? "WHOLESALE DEAL!" : "TRENDING OFFER!",
    candidate.price ? `ONLY ₹${candidate.price}!` : "MEGA PRICE DROP!",
    discPct ? `SAVE ${discPct}% OFF!` : "BEST RATE GUARANTEED",
    ...(showcase.slice(1, 3).map((item) =>
      item.price ? `${item.title.split(" ").slice(0, 2).join(" ").toUpperCase()} · ₹${item.price}` : item.category.toUpperCase()
    )),
    "PREMIUM QUALITY",
    "READY STOCK TODAY",
    "CASH ON DELIVERY!",
    "FAST DISPATCH",
    "ORDER ON WHATSAPP",
    "DM 'HI' TO BOOK NOW!",
  ].filter(Boolean);

  const captionStyle = selectRandomCaptionStyle(history);
  const layoutArch = selectRandomLayoutArchitecture(history, candidate.kind);
  const featureCallouts = extractSmartFeatureCallouts(candidate, vision);
  const focalPoint = vision?.focalPoint || { x: 0.5, y: 0.44 };
  const voiceActuallyActive = voiceEnabled && Boolean(voiceAudioBase64 || dryRun);
  const timedCaptions = buildTimedVoiceCaptions({
    spokenScript: voiceActuallyActive ? voiceSpokenText : "",
    startOffsetSec: 0.45,
    speechDurationSec: voiceMeasuredSec || durationSec * 0.88,
    totalDurationSec: durationSec,
    fallbackBeats: captionBeats,
  });

  const productionMode: ReelProductionMode = settings.productionMode || "hybrid_cinematic_pro";
  const rawTimeline = buildCommercialTimeline({
    candidate,
    showcase,
    skill,
    theme,
    layoutArch,
    captionStyle,
    durationSec,
    voiceScript: voiceActuallyActive ? voiceSpokenText : "",
    voiceEnabled: voiceActuallyActive,
    voiceDurationSec: voiceMeasuredSec,
    hasCustomVideo,
    featureCallouts,
    focalPoint,
    productionMode,
  });
  const validatedTimeline = validateCommercialTimeline(rawTimeline, candidate);

  return {
    ok: true,
    job: {
      candidate,
      showcase,
      customMedia: customQueue?.media,
      customQueueId: customQueue?.id,
      caption,
      skill,
      theme,
      song,
      settings,
      durationSec,
      voiceScript,
      voiceEnabled: voiceActuallyActive,
      voiceName: voiceUsedName,
      voiceGender: voiceUsedGender,
      voicePcmBase64,
      voiceAudioBase64,
      voiceAudioFormat,
      voiceEngineUsed,
      voiceDurationSec: voiceMeasuredSec,
      captionBeats,
      timedCaptions,
      captionStyle,
      layoutArch,
      archetypeId: archetype.id,
      scriptAngleIndex,
      featureCallouts,
      focalPoint,
      customHookLine: editOverride?.customHookLine?.trim() || undefined,
      editOverrideId: editOverride?.id || undefined,
      effectSeed: Math.floor(Math.random() * 1_000_000),
      productionMode,
      studioVersion: CURRENT_STUDIO_VERSION,
      timeline: validatedTimeline.timeline,
    },
  };
}

/**
 * Dispatches the Path A GitHub Actions Motion Studio workflow when GITHUB_REPO
 * and GITHUB_ACTIONS_TOKEN are configured.
 */
export async function dispatchGitHubRenderWorkflow(options: {
  mode?: "prepare" | "dry_run" | "publish";
  workflowFile?: string;
  inputs?: Record<string, string>;
} = {}): Promise<{ ok: boolean; dispatched?: boolean; reason?: string; actionsUrl?: string }> {
  const repo = process.env.GITHUB_REPO?.trim() || "";
  const token = process.env.GITHUB_ACTIONS_TOKEN?.trim() || "";
  if (!repo || !token) {
    return {
      ok: false,
      dispatched: false,
      reason: "GITHUB_REPO or GITHUB_ACTIONS_TOKEN not configured on Vercel.",
    };
  }
  const workflow = options.workflowFile || "daily-reels-render.yml";
  const branch = process.env.GITHUB_BRANCH?.trim() || "master";
  const inputs = options.inputs || { mode: options.mode || "prepare" };

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflow}/dispatches`,
      {
        method: "POST",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "User-Agent": "YagaGroup-Platform",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: branch,
          inputs,
        }),
      }
    );
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return {
        ok: false,
        dispatched: false,
        reason: `GitHub Actions dispatch failed (${res.status}): ${txt.slice(0, 180)}`,
      };
    }
    return {
      ok: true,
      dispatched: true,
      actionsUrl: `https://github.com/${repo}/actions/workflows/${workflow}`,
    };
  } catch (err) {
    return {
      ok: false,
      dispatched: false,
      reason: err instanceof Error ? err.message : "GitHub dispatch request failed",
    };
  }
}

export async function getLatestGitHubRenderRun(workflowFile = "daily-reels-render.yml"): Promise<{
  id: number;
  status: string;
  conclusion: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  htmlUrl: string;
} | null> {
  const repo = process.env.GITHUB_REPO?.trim() || "";
  const token = process.env.GITHUB_ACTIONS_TOKEN?.trim() || "";
  if (!repo || !token) return null;
  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${workflowFile}/runs?per_page=1`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "User-Agent": "YagaGroup-Platform",
        },
        signal: AbortSignal.timeout(4000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      workflow_runs?: Array<{
        id: number;
        status: string;
        conclusion: string | null;
        created_at: string;
        updated_at: string;
        html_url: string;
      }>;
    };
    const r = data.workflow_runs?.[0];
    if (!r) return null;
    return {
      id: r.id,
      status: r.status,
      conclusion: r.conclusion,
      createdAtMs: Date.parse(r.created_at) || 0,
      updatedAtMs: Date.parse(r.updated_at) || 0,
      htmlUrl: r.html_url,
    };
  } catch {
    return null;
  }
}
