import {
  getCloudinaryConfig,
  uploadAudioToCloudinary,
} from "@/lib/cloudinary";
import {
  activateHundredSongRotation,
  addReelSong,
  computeTrendingAudioStats,
  getReelsSettings,
  listReelSongs,
  retireExpiredAutoSongs,
  saveReelsSettings,
  type ReelSongClip,
  type TrendingAudioStats,
} from "@/lib/social-reels";

export interface TrendingAudioCandidate {
  externalKey: string;
  title: string;
  artist: string;
  album?: string;
  genre?: string;
  releaseDate?: string;
  previewUrl: string;
  source: "apple_rss_tamil" | "itunes_search_tamil";
  rankScore: number;
}

const APPLE_INDIA_RSS_URL =
  "https://rss.marketingtools.apple.com/api/v2/in/music/most-played/100/songs.json";

const TAMIL_SEARCH_QUERIES = [
  "tamil",
  "think indie tamil",
  "sai abhyankkar",
  "anirudh tamil",
  "gv prakash tamil",
  "paal dabba",
  "santhosh narayanan tamil",
  "ar rahman tamil",
  "tamil kuthu",
  "yuvan tamil",
  "hiphop tamizha",
  "tamil love hits",
  "dhanush tamil",
  "tamil melody",
  "sivakarthikeyan tamil",
];

function normalizeSongKeyTitle(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .replace(/\(from [^)]*\)/gi, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isDuplicateSong(
  candidate: { externalKey: string; title: string },
  existingSongs: ReelSongClip[]
): boolean {
  const normTitle = normalizeSongKeyTitle(candidate.title);
  return existingSongs.some((s) => {
    if (s.externalKey && s.externalKey === candidate.externalKey) return true;
    const existingNorm = normalizeSongKeyTitle(s.title);
    if (normTitle && existingNorm && existingNorm === normTitle) return true;
    return false;
  });
}

interface AppleRssItem {
  id?: string;
  name?: string;
  artistName?: string;
  genres?: Array<{ name?: string }>;
}

interface ItunesTrackItem {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  previewUrl?: string;
}

/**
 * Fetches fresh Tamil trending songs with official 30-second AAC/M4A previews
 * from Apple Music India Most-Played Charts + iTunes India Search API.
 */
export async function fetchAppleTamilTrendingCandidates(
  existingSongs: ReelSongClip[] = []
): Promise<TrendingAudioCandidate[]> {
  const found = new Map<string, TrendingAudioCandidate>();

  // 1. Apple Music India Top 100 Most-Played -> filter [Tamil] tracks -> batch iTunes lookup
  try {
    const rssRes = await fetch(APPLE_INDIA_RSS_URL, {
      headers: { "User-Agent": "YagaStudio/1.0" },
      signal: AbortSignal.timeout(12000),
    });
    if (rssRes.ok) {
      const rssJson = (await rssRes.json().catch(() => null)) as {
        feed?: { results?: AppleRssItem[] };
      } | null;
      const results = rssJson?.feed?.results || [];
      const tamilIds = results
        .filter((r) => (r.genres || []).some((g) => /tamil/i.test(g.name || "")))
        .map((r) => String(r.id || "").trim())
        .filter(Boolean);

      if (tamilIds.length > 0) {
        const lookupUrl = `https://itunes.apple.com/lookup?id=${encodeURIComponent(
          tamilIds.slice(0, 40).join(",")
        )}&country=IN`;
        const lookRes = await fetch(lookupUrl, {
          headers: { "User-Agent": "YagaStudio/1.0" },
          signal: AbortSignal.timeout(12000),
        });
        if (lookRes.ok) {
          const lookJson = (await lookRes.json().catch(() => null)) as {
            results?: ItunesTrackItem[];
          } | null;
          for (const item of lookJson?.results || []) {
            if (!item.trackId || !item.previewUrl || !item.trackName) continue;
            const extKey = `itunes:${item.trackId}`;
            const cand: TrendingAudioCandidate = {
              externalKey: extKey,
              title: item.trackName,
              artist: item.artistName || "Tamil Artist",
              album: item.collectionName,
              genre: item.primaryGenreName || "Tamil",
              releaseDate: item.releaseDate,
              previewUrl: item.previewUrl,
              source: "apple_rss_tamil",
              rankScore: 1000,
            };
            if (!isDuplicateSong(cand, existingSongs)) {
              found.set(extKey, cand);
            }
          }
        }
      }
    }
  } catch {
    // Non-fatal; iTunes search queries below serve as resilient fallback
  }

  // 2. iTunes India Search across latest Tamil trending queries
  for (const term of TAMIL_SEARCH_QUERIES) {
    if (found.size >= 60) break;
    try {
      const searchUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(
        term
      )}&country=IN&media=music&entity=song&limit=15`;
      const sRes = await fetch(searchUrl, {
        headers: { "User-Agent": "YagaStudio/1.0" },
        signal: AbortSignal.timeout(10000),
      });
      if (!sRes.ok) continue;
      const sJson = (await sRes.json().catch(() => null)) as {
        results?: ItunesTrackItem[];
      } | null;
      for (const item of sJson?.results || []) {
        if (!item.trackId || !item.previewUrl || !item.trackName) continue;
        const extKey = `itunes:${item.trackId}`;
        if (found.has(extKey)) continue;
        const relYear = Number((item.releaseDate || "").slice(0, 4)) || 2020;
        const genreBonus = /tamil/i.test(item.primaryGenreName || "") ? 200 : 0;
        const yearBonus = relYear >= 2026 ? 300 : relYear >= 2025 ? 180 : relYear >= 2024 ? 90 : 0;
        const cand: TrendingAudioCandidate = {
          externalKey: extKey,
          title: item.trackName,
          artist: item.artistName || "Tamil Artist",
          album: item.collectionName,
          genre: item.primaryGenreName || "Tamil",
          releaseDate: item.releaseDate,
          previewUrl: item.previewUrl,
          source: "itunes_search_tamil",
          rankScore: 400 + genreBonus + yearBonus,
        };
        if (!isDuplicateSong(cand, existingSongs)) {
          found.set(extKey, cand);
        }
      }
    } catch {
      // Continue across remaining queries
    }
  }

  return [...found.values()].sort((a, b) => {
    if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
    return String(b.releaseDate || "").localeCompare(String(a.releaseDate || ""));
  });
}

export interface TrendingSyncResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  retiredCount: number;
  addedSong?: ReelSongClip;
  milestoneReached?: boolean;
  stats: TrendingAudioStats;
}

/**
 * Automated 3-Day Trending Audio Agent lifecycle:
 *  1. Unpins & marks inactive any 3-day spotlight song whose timer expired.
 *  2. Checks if 100-song milestone was reached -> activates 100-Song Auto-Rotation.
 *  3. Picks a fresh non-duplicate trending Tamil track, polishes/uploads to Cloudinary,
 *     saves to `marketing/reelsSongs`, and pins it for the next 3 days.
 */
export async function syncTrendingTamilSong(options: {
  dryRun?: boolean;
  force?: boolean;
  now?: number;
  overrideCandidates?: TrendingAudioCandidate[];
  polishAudioFn?: (
    previewUrl: string,
    candidate: TrendingAudioCandidate
  ) => Promise<{ sourceUri: string; durationSec?: number }>;
} = {}): Promise<TrendingSyncResult> {
  const now = options.now ?? Date.now();
  const dryRun = Boolean(options.dryRun);
  const force = Boolean(options.force);

  const retired = dryRun
    ? { retiredIds: [], retiredCount: 0 }
    : await retireExpiredAutoSongs(now);

  let [settings, songs] = await Promise.all([getReelsSettings(), listReelSongs()]);
  const targetPool = Math.max(10, Number(settings.autoTrendingMaxPool) || 100);
  const intervalDays = Math.max(1, Number(settings.autoTrendingIntervalDays) || 3);
  const intervalMs = intervalDays * 24 * 60 * 60 * 1000;

  if (!force && settings.autoTrendingAudio === false) {
    return {
      ok: true,
      skipped: true,
      reason: "3-Day Auto-Trending Audio Agent is disabled in Settings.",
      retiredCount: retired.retiredCount,
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  // Milestone: 100 songs accumulated -> unlock 100-Song Auto-Rotation
  if (songs.length >= targetPool) {
    if (!settings.masterRotationActivatedAt && !dryRun) {
      const rot = await activateHundredSongRotation();
      songs = await listReelSongs();
      return {
        ok: true,
        milestoneReached: true,
        reason: `${rot.totalSongs}-song library complete! Activated 100-Song Auto-Rotation.`,
        retiredCount: retired.retiredCount,
        stats: computeTrendingAudioStats(songs, rot.settings),
      };
    }
    if (!force) {
      return {
        ok: true,
        skipped: true,
        reason: `Library already reached ${songs.length}/${targetPool} songs in rotation.`,
        retiredCount: retired.retiredCount,
        stats: computeTrendingAudioStats(songs, settings),
      };
    }
  }

  // Respect 3-day cadence unless forced
  const activeAutoSpotlight = songs.find(
    (s) =>
      s.active &&
      s.source === "auto_trending" &&
      typeof s.autoInactivateAt === "number" &&
      s.autoInactivateAt > now
  );
  if (!force && activeAutoSpotlight) {
    return {
      ok: true,
      skipped: true,
      reason: `Current 3-day spotlight "${activeAutoSpotlight.title}" stays pinned until ${new Date(
        activeAutoSpotlight.autoInactivateAt as number
      ).toISOString()}.`,
      retiredCount: retired.retiredCount,
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  const candidates =
    options.overrideCandidates || (await fetchAppleTamilTrendingCandidates(songs));
  const nextTrack = candidates[0];
  if (!nextTrack) {
    return {
      ok: false,
      reason: "No fresh Tamil trending track found with audio preview.",
      retiredCount: retired.retiredCount,
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  let audioSource = nextTrack.previewUrl;
  let durationSec = 30.5;
  if (options.polishAudioFn && !dryRun) {
    const polished = await options.polishAudioFn(nextTrack.previewUrl, nextTrack);
    audioSource = polished.sourceUri;
    if (polished.durationSec) durationSec = polished.durationSec;
  }

  const cleanSlug = normalizeSongKeyTitle(nextTrack.title).replace(/\s+/g, "_").slice(0, 32) || "tamil_hit";
  const publicId = `trending_${cleanSlug}_${now}`;

  const cfg = getCloudinaryConfig();
  const up = await uploadAudioToCloudinary(audioSource, publicId, {
    folder: "yaga-audio",
    dryRun,
  });
  if (!up.ok || !up.publicId) {
    return {
      ok: false,
      reason: up.reason || "Cloudinary audio upload failed.",
      retiredCount: retired.retiredCount,
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  // Ensure Cloudinary delivers clean .mp3 stream for Motion Studio FFmpeg
  const rawUrl = up.secureUrl || "";
  const mp3Url =
    cfg && up.publicId
      ? `https://res.cloudinary.com/${encodeURIComponent(cfg.cloudName)}/video/upload/f_mp3/${encodeURIComponent(
          up.publicId
        ).replace(/%2F/g, "/")}.mp3`
      : rawUrl.replace(/\.(m4a|aac|mp4|wav|ogg)(\?.*)?$/i, ".mp3");

  const displayTitle = `${nextTrack.title} — ${nextTrack.artist}`.slice(0, 64);

  if (dryRun) {
    return {
      ok: true,
      skipped: true,
      reason: `dryRun: would add & pin "${displayTitle}" (${nextTrack.source}) for ${intervalDays} days.`,
      retiredCount: retired.retiredCount,
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  const expiry = now + intervalMs;
  const added = await addReelSong({
    title: displayTitle,
    publicId: up.publicId,
    secureUrl: mp3Url,
    durationSec,
    moodTag: nextTrack.genre || "Tamil Trending",
    source: "auto_trending",
    externalKey: nextTrack.externalKey,
    artist: nextTrack.artist,
    sourceUrl: nextTrack.previewUrl,
    pinnedUntil: expiry,
    autoInactivateAt: expiry,
    archivedForRotation: false,
    active: true,
  });

  const savedSettings = await saveReelsSettings({
    songMode: "pin_song",
    pinnedSongId: added.id,
    audioPreset: "custom",
    customAudioPublicId: added.publicId,
    lastTrendingSyncAt: now,
  });

  const refreshedSongs = await listReelSongs();
  return {
    ok: true,
    retiredCount: retired.retiredCount,
    addedSong: added,
    stats: computeTrendingAudioStats(refreshedSongs, savedSettings),
  };
}

export interface TrendingBatchSyncResult {
  ok: boolean;
  reason?: string;
  addedCount: number;
  addedSongs: ReelSongClip[];
  milestoneReached?: boolean;
  stats: TrendingAudioStats;
}

/**
 * Batch-imports up to `count` (default 25) unique Tamil trending 30s tracks in parallel
 * Cloudinary uploads and activates them immediately for multi-song Auto-Rotation.
 */
export async function syncTrendingTamilSongBatch(options: {
  count?: number;
  dryRun?: boolean;
  now?: number;
  overrideCandidates?: TrendingAudioCandidate[];
} = {}): Promise<TrendingBatchSyncResult> {
  const now = options.now ?? Date.now();
  const dryRun = Boolean(options.dryRun);
  const requestedCount = Math.min(35, Math.max(1, Number(options.count) || 25));

  const [settings, songs] = await Promise.all([getReelsSettings(), listReelSongs()]);
  const targetPool = Math.max(10, Number(settings.autoTrendingMaxPool) || 100);
  const remainingSlots = Math.max(0, targetPool - songs.length);

  if (remainingSlots === 0) {
    if (!settings.masterRotationActivatedAt && !dryRun) {
      const rot = await activateHundredSongRotation();
      const updated = await listReelSongs();
      return {
        ok: true,
        addedCount: 0,
        addedSongs: [],
        milestoneReached: true,
        reason: `${targetPool}-song library already full! Master Auto-Rotation is active.`,
        stats: computeTrendingAudioStats(updated, rot.settings),
      };
    }
    return {
      ok: true,
      addedCount: 0,
      addedSongs: [],
      reason: `Library already has ${songs.length}/${targetPool} songs.`,
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  const take = Math.min(requestedCount, remainingSlots);
  const candidates = (
    options.overrideCandidates || (await fetchAppleTamilTrendingCandidates(songs))
  ).slice(0, take);

  if (candidates.length === 0) {
    return {
      ok: false,
      addedCount: 0,
      addedSongs: [],
      reason: "No new unused Tamil trending tracks found right now.",
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  const cfg = getCloudinaryConfig();
  const uploaded: Array<{
    cand: TrendingAudioCandidate;
    publicId: string;
    mp3Url: string;
  }> = [];

  // Upload in fast 5-wide concurrent batches to stay well below Vercel 60s timeout
  for (let i = 0; i < candidates.length; i += 5) {
    const chunk = candidates.slice(i, i + 5);
    const resChunk = await Promise.all(
      chunk.map(async (cand, offset) => {
        const cleanSlug =
          normalizeSongKeyTitle(cand.title).replace(/\s+/g, "_").slice(0, 28) || "tamil_hit";
        const publicId = `trending_${cleanSlug}_${now}_${i + offset}`;
        const up = await uploadAudioToCloudinary(cand.previewUrl, publicId, {
          folder: "yaga-audio",
          dryRun,
        });
        if (!up.ok || !up.publicId) return null;
        const rawUrl = up.secureUrl || "";
        const mp3Url =
          cfg && up.publicId
            ? `https://res.cloudinary.com/${encodeURIComponent(
                cfg.cloudName
              )}/video/upload/f_mp3/${encodeURIComponent(up.publicId).replace(/%2F/g, "/")}.mp3`
            : rawUrl.replace(/\.(m4a|aac|mp4|wav|ogg)(\?.*)?$/i, ".mp3");
        return { cand, publicId: up.publicId, mp3Url };
      })
    );
    for (const r of resChunk) {
      if (r) uploaded.push(r);
    }
  }

  if (uploaded.length === 0) {
    return {
      ok: false,
      addedCount: 0,
      addedSongs: [],
      reason: "Cloudinary upload failed for trending tracks.",
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  if (dryRun) {
    return {
      ok: true,
      addedCount: uploaded.length,
      addedSongs: [],
      reason: `dryRun: would batch-import ${uploaded.length} active Tamil tracks.`,
      stats: computeTrendingAudioStats(songs, settings),
    };
  }

  // Persist sequentially to avoid local JSON state write races
  const addedSongs: ReelSongClip[] = [];
  for (const item of uploaded) {
    const displayTitle = `${item.cand.title} — ${item.cand.artist}`.slice(0, 64);
    const saved = await addReelSong({
      title: displayTitle,
      publicId: item.publicId,
      secureUrl: item.mp3Url,
      durationSec: 30.5,
      moodTag: item.cand.genre || "Tamil Trending",
      source: "auto_trending",
      externalKey: item.cand.externalKey,
      artist: item.cand.artist,
      sourceUrl: item.cand.previewUrl,
      archivedForRotation: false,
      active: true,
    });
    addedSongs.push(saved);
  }

  const savedSettings = await saveReelsSettings({
    songMode: "auto_rotate",
    pinnedSongId: "",
    audioPreset: "custom",
    customAudioPublicId: addedSongs[0]?.publicId,
    lastTrendingSyncAt: now,
  });

  let refreshedSongs = await listReelSongs();
  let milestoneReached = false;
  if (refreshedSongs.length >= targetPool && !savedSettings.masterRotationActivatedAt) {
    await activateHundredSongRotation();
    refreshedSongs = await listReelSongs();
    milestoneReached = true;
  }

  return {
    ok: true,
    addedCount: addedSongs.length,
    addedSongs,
    milestoneReached,
    reason: `Batch-imported ${addedSongs.length} active 30s Tamil trending songs for Auto-Rotation!`,
    stats: computeTrendingAudioStats(refreshedSongs, savedSettings),
  };
}
