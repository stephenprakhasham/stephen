import crypto from "crypto";
import fs from "fs/promises";
import { rtdbGet, rtdbSet } from "@/lib/whatsapp-bot";

const SITE_ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app").replace(/\/+$/, "");
const STORE_WA_DIGITS = "919787608569";
const YOUTUBE_AUTH_RTDB_KEY = "marketing/youtubeAuth";
const YOUTUBE_ACCOUNTS_RTDB_KEY = "marketing/youtubeAccounts";
const YOUTUBE_OAUTH_SCOPE = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
].join(" ");

export type YouTubePrivacyStatus = "public" | "unlisted" | "private";

export interface YouTubeAuthRecord {
  refreshToken: string;
  channelId?: string;
  channelTitle?: string;
  channelHandle?: string;
  enabled?: boolean;
  privacyStatus?: YouTubePrivacyStatus;
  connectedAt: number;
  updatedAt: number;
}

export interface YouTubeChannelInfo {
  channelId: string;
  channelTitle: string;
  channelHandle: string;
  enabled: boolean;
  privacyStatus: YouTubePrivacyStatus;
  connectedAt: number;
}

export interface YouTubeChannelPublishOutcome {
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  ok: boolean;
  skipped?: boolean;
  id?: string;
  permalink?: string;
  reason?: string;
}

export interface YouTubeStatusSummary {
  envConfigured: boolean;
  connected: boolean;
  channelId: string;
  channelTitle: string;
  channelHandle: string;
  privacyStatus: YouTubePrivacyStatus;
  redirectUri: string;
  channels: YouTubeChannelInfo[];
  reason?: string;
}

export interface YouTubePublishResult {
  ok: boolean;
  skipped?: boolean;
  id?: string;
  permalink?: string;
  channelTitle?: string;
  privacyStatus?: YouTubePrivacyStatus;
  accounts?: YouTubeChannelPublishOutcome[];
  reason?: string;
  raw?: unknown;
}

export interface YouTubeShortMetadataInput {
  title: string;
  category?: string;
  shop?: "hot_deals" | "wholesale";
  price?: number;
  mrp?: number;
  caption?: string;
  linkUrl?: string;
}

export interface YouTubeShortUploadInput {
  videoUrl: string;
  localVideoPath?: string;
  videoBuffer?: Uint8Array;
  mimeType?: string;
  title: string;
  description: string;
  tags?: string[];
  privacyStatus?: YouTubePrivacyStatus;
  categoryId?: string;
  dryRun?: boolean;
  refreshTokenOverride?: string;
  channelTitle?: string;
  onlyChannelIds?: string[];
  skipChannelIds?: string[];
}

function getYouTubeOAuthClient(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim() || "";
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function getOAuthStateSecret(): string {
  return (
    process.env.FIREBASE_DB_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    process.env.YOUTUBE_CLIENT_SECRET?.trim() ||
    "yaga-youtube-oauth-fallback"
  );
}

function sanitizeRtdbKey(raw: string): string {
  return String(raw || "")
    .replace(/[.#$\[\]\/]/g, "_")
    .trim();
}

export function getYouTubeRedirectUri(origin?: string): string {
  const explicit = process.env.YOUTUBE_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  const base = (origin || SITE_ORIGIN).replace(/\/+$/, "");
  return `${base}/api/social/youtube/callback`;
}

export function sanitizeYouTubePrivacy(raw?: unknown): YouTubePrivacyStatus {
  if (raw === "unlisted" || raw === "private" || raw === "public") return raw;
  return "public";
}

export function signYouTubeOAuthState(payload: { origin?: string; returnTo?: string } = {}): string {
  const body = {
    ts: Date.now(),
    nonce: crypto.randomBytes(10).toString("hex"),
    origin: (payload.origin || SITE_ORIGIN).replace(/\/+$/, ""),
    returnTo: payload.returnTo || "/yaga-hot-deals",
  };
  const encoded = Buffer.from(JSON.stringify(body), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyYouTubeOAuthState(
  state: string,
  maxAgeMs = 15 * 60 * 1000
): { ok: true; origin: string; returnTo: string } | { ok: false; reason: string } {
  const raw = String(state || "").trim();
  const parts = raw.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: "Invalid OAuth state format." };
  }
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getOAuthStateSecret())
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, reason: "OAuth state signature mismatch." };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      ts?: number;
      origin?: string;
      returnTo?: string;
    };
    if (!parsed.ts || Date.now() - parsed.ts > maxAgeMs) {
      return { ok: false, reason: "OAuth session expired. Please click Connect YouTube again." };
    }
    const safeReturn =
      typeof parsed.returnTo === "string" && parsed.returnTo.startsWith("/")
        ? parsed.returnTo
        : "/yaga-hot-deals";
    return {
      ok: true,
      origin: (parsed.origin || SITE_ORIGIN).replace(/\/+$/, ""),
      returnTo: safeReturn,
    };
  } catch {
    return { ok: false, reason: "Malformed OAuth state payload." };
  }
}

export function buildYouTubeAuthUrl(opts: { origin?: string; returnTo?: string } = {}): {
  ok: boolean;
  authUrl?: string;
  redirectUri?: string;
  reason?: string;
} {
  const client = getYouTubeOAuthClient();
  if (!client) {
    return {
      ok: false,
      reason: "YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET are not configured yet.",
    };
  }
  const redirectUri = getYouTubeRedirectUri(opts.origin);
  const state = signYouTubeOAuthState({ origin: opts.origin, returnTo: opts.returnTo });
  const params = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: YOUTUBE_OAUTH_SCOPE,
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent select_account",
    state,
  });
  return {
    ok: true,
    redirectUri,
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  };
}

/**
 * Lists all connected YouTube channels from RTDB (`marketing/youtubeAccounts`),
 * auto-including legacy single `marketing/youtubeAuth` and `YOUTUBE_REFRESH_TOKEN`.
 */
export async function listStoredYouTubeAccounts(): Promise<YouTubeAuthRecord[]> {
  const [accountsMap, legacy] = await Promise.all([
    rtdbGet<Record<string, YouTubeAuthRecord | null>>(YOUTUBE_ACCOUNTS_RTDB_KEY),
    rtdbGet<YouTubeAuthRecord>(YOUTUBE_AUTH_RTDB_KEY),
  ]);

  const byId = new Map<string, YouTubeAuthRecord>();
  if (accountsMap && typeof accountsMap === "object") {
    for (const [k, rec] of Object.entries(accountsMap)) {
      if (rec?.refreshToken) {
        const cid = rec.channelId || k;
        byId.set(cid, {
          ...rec,
          channelId: cid,
          enabled: rec.enabled !== false,
        });
      }
    }
  }

  if (legacy?.refreshToken) {
    const legacyId =
      legacy.channelId ||
      `yt_${crypto.createHash("sha1").update(legacy.refreshToken).digest("hex").slice(0, 10)}`;
    if (!byId.has(legacyId)) {
      const migrated: YouTubeAuthRecord = {
        ...legacy,
        channelId: legacyId,
        enabled: legacy.enabled !== false,
      };
      byId.set(legacyId, migrated);
      // Silently persist migration so toggles/disconnect work per-channel
      await rtdbSet(`${YOUTUBE_ACCOUNTS_RTDB_KEY}/${sanitizeRtdbKey(legacyId)}`, migrated).catch(
        () => null
      );
    }
  }

  const envRefresh = process.env.YOUTUBE_REFRESH_TOKEN?.trim();
  if (byId.size === 0 && envRefresh) {
    const envId = process.env.YOUTUBE_CHANNEL_ID?.trim() || "yt_env_default";
    byId.set(envId, {
      refreshToken: envRefresh,
      channelId: envId,
      channelTitle: process.env.YOUTUBE_CHANNEL_TITLE?.trim() || "Connected via Env",
      enabled: true,
      privacyStatus: "public",
      connectedAt: 0,
      updatedAt: 0,
    });
  }

  return Array.from(byId.values()).sort(
    (a, b) => (a.connectedAt || 0) - (b.connectedAt || 0)
  );
}

export async function getStoredYouTubeAuth(): Promise<YouTubeAuthRecord | null> {
  const accounts = await listStoredYouTubeAccounts();
  return accounts.find((a) => a.enabled !== false) || accounts[0] || null;
}

export async function getYouTubeStatus(origin?: string): Promise<YouTubeStatusSummary> {
  const client = getYouTubeOAuthClient();
  const accounts = await listStoredYouTubeAccounts();
  const primary = accounts.find((a) => a.enabled !== false) || accounts[0] || null;
  const channels: YouTubeChannelInfo[] = accounts.map((a) => ({
    channelId: a.channelId || "",
    channelTitle: a.channelTitle || "YouTube Channel",
    channelHandle: a.channelHandle || "",
    enabled: a.enabled !== false,
    privacyStatus: sanitizeYouTubePrivacy(a.privacyStatus),
    connectedAt: a.connectedAt || 0,
  }));
  const enabledCount = channels.filter((c) => c.enabled).length;

  return {
    envConfigured: Boolean(client),
    connected: Boolean(client && enabledCount > 0),
    channelId: primary?.channelId || "",
    channelTitle:
      channels.length > 1
        ? channels
            .filter((c) => c.enabled)
            .map((c) => c.channelHandle || c.channelTitle)
            .join(" + ")
        : primary?.channelTitle || "",
    channelHandle: primary?.channelHandle || "",
    privacyStatus: sanitizeYouTubePrivacy(primary?.privacyStatus),
    redirectUri: getYouTubeRedirectUri(origin),
    channels,
    ...(!client
      ? { reason: "Add YOUTUBE_CLIENT_ID & YOUTUBE_CLIENT_SECRET env vars" }
      : enabledCount === 0
        ? { reason: "Click Connect YouTube Channel to authorize uploads" }
        : {}),
  };
}

export async function toggleYouTubeChannel(channelId: string, enabled: boolean): Promise<boolean> {
  const key = sanitizeRtdbKey(channelId);
  if (!key) return false;
  const existing = await rtdbGet<YouTubeAuthRecord>(`${YOUTUBE_ACCOUNTS_RTDB_KEY}/${key}`);
  if (!existing?.refreshToken) return false;
  await rtdbSet(`${YOUTUBE_ACCOUNTS_RTDB_KEY}/${key}`, {
    ...existing,
    enabled,
    updatedAt: Date.now(),
  });
  return true;
}

export async function disconnectYouTubeChannel(channelId?: string): Promise<void> {
  if (channelId) {
    const key = sanitizeRtdbKey(channelId);
    const legacy = await rtdbGet<YouTubeAuthRecord>(YOUTUBE_AUTH_RTDB_KEY);
    await rtdbSet(`${YOUTUBE_ACCOUNTS_RTDB_KEY}/${key}`, null);
    if (legacy?.channelId === channelId) {
      await rtdbSet(YOUTUBE_AUTH_RTDB_KEY, null);
    }
    return;
  }
  await Promise.all([
    rtdbSet(YOUTUBE_ACCOUNTS_RTDB_KEY, null),
    rtdbSet(YOUTUBE_AUTH_RTDB_KEY, null),
  ]);
}

export async function exchangeYouTubeCodeAndSave(
  code: string,
  redirectUri: string
): Promise<{ ok: true; record: YouTubeAuthRecord } | { ok: false; reason: string }> {
  const client = getYouTubeOAuthClient();
  if (!client) {
    return { ok: false, reason: "YOUTUBE_CLIENT_ID or YOUTUBE_CLIENT_SECRET missing." };
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: client.clientId,
      client_secret: client.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15000),
  });

  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    return {
      ok: false,
      reason:
        tokenJson.error_description ||
        tokenJson.error ||
        `Google OAuth token exchange failed (${tokenRes.status})`,
    };
  }

  let channelId = "";
  let channelTitle = "YouTube Channel";
  let channelHandle = "";
  try {
    const chRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (chRes.ok) {
      const chJson = (await chRes.json().catch(() => ({}))) as {
        items?: Array<{
          id?: string;
          snippet?: { title?: string; customUrl?: string };
        }>;
      };
      const ch = chJson.items?.[0];
      if (ch) {
        channelId = ch.id || channelId;
        channelTitle = ch.snippet?.title || channelTitle;
        channelHandle = ch.snippet?.customUrl || channelHandle;
      }
    }
  } catch {
    // Channel lookup is optional metadata
  }

  const keyId = sanitizeRtdbKey(
    channelId ||
      `yt_${crypto.createHash("sha1").update(tokenJson.refresh_token || tokenJson.access_token).digest("hex").slice(0, 10)}`
  );
  const existingChannel = await rtdbGet<YouTubeAuthRecord>(`${YOUTUBE_ACCOUNTS_RTDB_KEY}/${keyId}`);
  const refreshToken = tokenJson.refresh_token || existingChannel?.refreshToken || "";
  if (!refreshToken) {
    return {
      ok: false,
      reason:
        "Google did not return a refresh token. Re-authorize and accept all YouTube upload permissions.",
    };
  }

  const record: YouTubeAuthRecord = {
    refreshToken,
    channelId: channelId || keyId,
    channelTitle,
    channelHandle: channelHandle || undefined,
    enabled: true,
    privacyStatus: sanitizeYouTubePrivacy(existingChannel?.privacyStatus),
    connectedAt: existingChannel?.connectedAt || Date.now(),
    updatedAt: Date.now(),
  };

  await Promise.all([
    rtdbSet(`${YOUTUBE_ACCOUNTS_RTDB_KEY}/${keyId}`, record),
    rtdbSet(YOUTUBE_AUTH_RTDB_KEY, record),
  ]);
  return { ok: true, record };
}

export async function getYouTubeAccessToken(opts?: {
  refreshToken?: string;
  channelTitle?: string;
}): Promise<
  | { ok: true; accessToken: string; channelTitle?: string }
  | { ok: false; missingConfig?: boolean; reason: string }
> {
  const client = getYouTubeOAuthClient();
  if (!client) {
    return {
      ok: false,
      missingConfig: true,
      reason: "YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET not configured",
    };
  }
  let refreshToken = opts?.refreshToken?.trim() || "";
  let channelTitle = opts?.channelTitle;
  if (!refreshToken) {
    const auth = await getStoredYouTubeAuth();
    refreshToken = auth?.refreshToken || "";
    channelTitle = channelTitle || auth?.channelTitle;
  }
  if (!refreshToken) {
    return {
      ok: false,
      missingConfig: true,
      reason: "YouTube channel not connected yet",
    };
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(12000),
  });
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    const isInvalidGrant = data.error === "invalid_grant";
    return {
      ok: false,
      reason: isInvalidGrant
        ? `YouTube refresh token expired/revoked (${channelTitle || "channel"}) — reconnect YouTube in Admin & ensure Google OAuth Consent Screen is 'In Production'.`
        : data.error_description || data.error || `YouTube token refresh failed (${res.status})`,
    };
  }
  return { ok: true, accessToken: data.access_token, channelTitle };
}

/**
 * Formats YouTube Data API v3 Shorts metadata adhering to YouTube limits:
 * - Title <= 100 chars (always includes #Shorts)
 * - Description <= 5000 chars (includes WhatsApp order link + product URL + #Shorts)
 * - Tags total <= 500 chars
 */
export function formatYouTubeShortMetadata(input: YouTubeShortMetadataInput): {
  title: string;
  description: string;
  tags: string[];
} {
  const cleanTitle = String(input.title || "YAGA'S MART Deal")
    .replace(/[\r\n]+/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const cleanCat = String(input.category || "Hot Deals")
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const priceTag = input.price && Number(input.price) > 0 ? `Only ₹${Math.round(Number(input.price))}` : "";
  const brand = input.shop === "wholesale" ? "YAGA Wholesale" : "YAGA'S MART";

  const suffix = " #Shorts";
  let titleCore = cleanTitle;
  if (priceTag && !cleanTitle.includes("₹")) {
    titleCore = `${cleanTitle} - ${priceTag}`;
  }
  if (titleCore.length + brand.length + 3 + suffix.length <= 100) {
    titleCore = `${titleCore} | ${brand}`;
  }
  const hasShortsTag = /#shorts\b/i.test(titleCore);
  const maxCoreLen = hasShortsTag ? 100 : 100 - suffix.length;
  if (titleCore.length > maxCoreLen) {
    titleCore = titleCore.slice(0, maxCoreLen - 1).trimEnd() + "…";
  }
  const title = hasShortsTag ? titleCore : `${titleCore}${suffix}`;

  const cleanCaption = String(input.caption || "")
    .replace(/[<>]/g, "")
    .trim();
  const shopUrl = input.linkUrl || `${SITE_ORIGIN}/${input.shop === "wholesale" ? "yagawholesale" : "yaga-hot-deals"}`;
  const catHash = cleanCat.replace(/[^a-zA-Z0-9\u0B80-\u0BFF]+/g, "");
  const footerLines = [
    `Order on WhatsApp: https://wa.me/${STORE_WA_DIGITS} (+91 97876 08569)`,
    `Shop Online: ${shopUrl}`,
    `#Shorts #YagasMart #TamilDeals ${catHash ? `#${catHash}` : ""}`.trim(),
  ];
  const combinedDesc = [cleanCaption, "", ...footerLines]
    .filter((line, i, arr) => !(line === "" && (i === 0 || arr[i - 1] === "")))
    .join("\n");
  const description = combinedDesc.slice(0, 4950);

  const rawTags = [
    "Shorts",
    "YagasMart",
    "Yaga Group",
    cleanCat,
    input.shop === "wholesale" ? "Wholesale India" : "Hot Deals Tamil",
    "Cash On Delivery",
    "Tamil Shopping",
  ]
    .map((t) => t.replace(/[<>,"]/g, "").trim())
    .filter(Boolean);

  const tags: string[] = [];
  let charBudget = 0;
  for (const tag of rawTags) {
    if (tags.some((t) => t.toLowerCase() === tag.toLowerCase())) continue;
    const addedLen = tag.length + 2;
    if (charBudget + addedLen > 480) break;
    tags.push(tag);
    charBudget += addedLen;
  }

  return { title, description, tags };
}

async function resolveVideoPayload(input: YouTubeShortUploadInput): Promise<
  | { ok: true; bytes: Uint8Array; mimeType: string }
  | { ok: false; reason: string }
> {
  if (input.videoBuffer && input.videoBuffer.byteLength > 0) {
    return {
      ok: true,
      bytes: input.videoBuffer,
      mimeType: input.mimeType || "video/mp4",
    };
  }
  if (input.localVideoPath) {
    try {
      const buf = await fs.readFile(input.localVideoPath);
      if (buf.byteLength > 0) {
        return { ok: true, bytes: new Uint8Array(buf), mimeType: "video/mp4" };
      }
    } catch {
      // Fallback to remote videoUrl below
    }
  }
  if (!input.videoUrl) {
    return { ok: false, reason: "Missing videoUrl for YouTube Short upload" };
  }
  const mediaRes = await fetch(input.videoUrl, {
    signal: AbortSignal.timeout(25000),
  });
  if (!mediaRes.ok) {
    return {
      ok: false,
      reason: `Failed to download MP4 for YouTube upload (${mediaRes.status})`,
    };
  }
  const arr = await mediaRes.arrayBuffer();
  if (!arr.byteLength) {
    return { ok: false, reason: "Downloaded MP4 is empty (0 bytes)" };
  }
  return {
    ok: true,
    bytes: new Uint8Array(arr),
    mimeType: mediaRes.headers.get("content-type")?.split(";")[0].trim() || "video/mp4",
  };
}

/**
 * Uploads a vertical 9:16 MP4 video directly to a single YouTube channel via Data API v3 Resumable Upload.
 */
export async function publishYouTubeShort(
  input: YouTubeShortUploadInput
): Promise<YouTubePublishResult> {
  if (input.dryRun) {
    return { ok: true, skipped: true, reason: "dryRun enabled" };
  }

  const tokenRes = await getYouTubeAccessToken({
    refreshToken: input.refreshTokenOverride,
    channelTitle: input.channelTitle,
  });
  if (!tokenRes.ok) {
    if (tokenRes.missingConfig) {
      return { ok: true, skipped: true, reason: tokenRes.reason };
    }
    return { ok: false, reason: tokenRes.reason, channelTitle: input.channelTitle };
  }

  const privacyStatus = sanitizeYouTubePrivacy(input.privacyStatus);

  try {
    const media = await resolveVideoPayload(input);
    if (!media.ok) return { ok: false, reason: media.reason };
    const { bytes, mimeType } = media;

    const initRes = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tokenRes.accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(bytes.byteLength),
          "X-Upload-Content-Type": mimeType,
        },
        body: JSON.stringify({
          snippet: {
            title: input.title.slice(0, 100),
            description: input.description.slice(0, 4950),
            tags: input.tags && input.tags.length ? input.tags : ["Shorts", "YagasMart"],
            categoryId: input.categoryId || "22",
            defaultLanguage: "ta",
          },
          status: {
            privacyStatus,
            selfDeclaredMadeForKids: false,
          },
        }),
        signal: AbortSignal.timeout(15000),
      }
    );

    const uploadUrl = initRes.headers.get("location");
    if (!initRes.ok || !uploadUrl) {
      const errJson = (await initRes.json().catch(() => ({}))) as {
        error?: { message?: string; errors?: Array<{ reason?: string; message?: string }> };
      };
      const reason =
        errJson.error?.errors?.[0]?.message ||
        errJson.error?.message ||
        `YouTube resumable upload init failed (${initRes.status})`;
      return { ok: false, reason, channelTitle: tokenRes.channelTitle, raw: errJson };
    }

    let lastStatus = 0;
    let lastPayload: { id?: string; error?: { message?: string } } = {};
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
          "Content-Length": String(bytes.byteLength),
          "Content-Type": mimeType,
        },
        body: new Uint8Array(bytes),
        signal: AbortSignal.timeout(35000),
      });
      lastStatus = putRes.status;
      lastPayload = (await putRes.json().catch(() => ({}))) as {
        id?: string;
        error?: { message?: string };
      };
      if (putRes.ok && lastPayload.id) {
        return {
          ok: true,
          id: lastPayload.id,
          permalink: `https://www.youtube.com/shorts/${lastPayload.id}`,
          channelTitle: tokenRes.channelTitle,
          privacyStatus,
          raw: { id: lastPayload.id },
        };
      }
      if (putRes.status < 500 || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 1500));
    }

    return {
      ok: false,
      channelTitle: tokenRes.channelTitle,
      reason:
        lastPayload.error?.message || `YouTube video binary upload failed (${lastStatus || "timeout"})`,
      raw: lastPayload,
    };
  } catch (err) {
    return {
      ok: false,
      channelTitle: tokenRes.channelTitle,
      reason: err instanceof Error ? err.message : "YouTube upload request failed",
    };
  }
}

/**
 * Publishes a YouTube Short across ALL enabled connected channels in parallel
 * while downloading/reading the MP4 payload only once.
 */
export async function publishYouTubeShortAllChannels(
  input: YouTubeShortUploadInput
): Promise<YouTubePublishResult> {
  if (input.dryRun) {
    return { ok: true, skipped: true, reason: "dryRun enabled" };
  }
  const client = getYouTubeOAuthClient();
  if (!client) {
    return {
      ok: true,
      skipped: true,
      reason: "YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET not configured",
    };
  }

  const allAccounts = await listStoredYouTubeAccounts();
  let targets = allAccounts.filter((a) => a.enabled !== false);
  if (input.onlyChannelIds && input.onlyChannelIds.length > 0) {
    const idSet = new Set(input.onlyChannelIds);
    targets = targets.filter((a) => a.channelId && idSet.has(a.channelId));
  }
  if (input.skipChannelIds && input.skipChannelIds.length > 0) {
    const skipSet = new Set(input.skipChannelIds);
    targets = targets.filter((a) => !a.channelId || !skipSet.has(a.channelId));
  }

  if (targets.length === 0) {
    return {
      ok: true,
      skipped: true,
      reason:
        allAccounts.length === 0
          ? "No YouTube channels connected yet"
          : "All connected YouTube channels are disabled",
    };
  }

  const media = await resolveVideoPayload(input);
  if (!media.ok) {
    return { ok: false, reason: media.reason };
  }

  const outcomes: YouTubeChannelPublishOutcome[] = await Promise.all(
    targets.map(async (acc): Promise<YouTubeChannelPublishOutcome> => {
      const res = await publishYouTubeShort({
        ...input,
        videoBuffer: media.bytes,
        mimeType: media.mimeType,
        refreshTokenOverride: acc.refreshToken,
        channelTitle: acc.channelTitle,
        privacyStatus: sanitizeYouTubePrivacy(input.privacyStatus || acc.privacyStatus),
      });
      return {
        channelId: acc.channelId || "",
        channelTitle: acc.channelTitle || "YouTube Channel",
        channelHandle: acc.channelHandle,
        ok: res.ok,
        skipped: res.skipped,
        id: res.id,
        permalink: res.permalink,
        reason: res.reason,
      };
    })
  );

  const primaryOk = outcomes.find((o) => o.ok && !o.skipped);
  const firstFail = outcomes.find((o) => !o.ok);
  const allOk = outcomes.every((o) => o.ok);
  return {
    ok: Boolean(primaryOk || allOk),
    skipped: !primaryOk && outcomes.every((o) => o.skipped),
    id: primaryOk?.id,
    permalink: primaryOk?.permalink,
    channelTitle: outcomes
      .map((o) => o.channelHandle || o.channelTitle)
      .filter(Boolean)
      .join(" + "),
    privacyStatus: sanitizeYouTubePrivacy(input.privacyStatus),
    accounts: outcomes,
    reason: primaryOk
      ? firstFail
        ? `Partial: ${firstFail.channelHandle || firstFail.channelTitle}: ${firstFail.reason}`
        : undefined
      : firstFail?.reason || outcomes[0]?.reason,
  };
}
