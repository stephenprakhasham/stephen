import crypto from "crypto";

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  audioPublicId?: string;
}

export interface CloudinaryUploadResult {
  ok: boolean;
  publicId?: string;
  secureUrl?: string;
  skipped?: boolean;
  reason?: string;
}

export interface ReelSlideSpec {
  imagePublicId: string;
  overlayPublicId?: string;
  durationSec?: number;
  transition?: "fade" | "directionalwipe" | "circleopen";
  zoomTo?: number;
}

export interface MultiSlideReelOptions {
  cloudName: string;
  slides: ReelSlideSpec[];
  audioPublicId?: string;
  totalDurationSec?: number;
}

export interface ReelVideoOptions {
  cloudName: string;
  imagePublicId: string;
  headline: string;
  priceBadge: string;
  ctaLine?: string;
  durationSec?: number;
  audioPublicId?: string;
}

export type ReelThemePreset =
  | "auto_rotate"
  | "royal_gold"
  | "cyber_emerald"
  | "crimson_luxe"
  | "midnight_cyan";

export interface ReelThemePalette {
  id: Exclude<ReelThemePreset, "auto_rotate">;
  name: string;
  topBg: string;
  midBg: string;
  accent: string;
  secondaryAccent: string;
  highlight: string;
  ribbonText: string;
  badgeFill: string;
  priceCardBg: string;
  priceHeadingColor: string;
}

export const REEL_THEME_PALETTES: ReelThemePalette[] = [
  {
    id: "royal_gold",
    name: "Royal Gold",
    topBg: "#09050a",
    midBg: "#140812",
    accent: "#ff7900",
    secondaryAccent: "#ffd000",
    highlight: "#fde047",
    ribbonText: "TODAY ONLY",
    badgeFill: "#dc2626",
    priceCardBg: "#1b0f16",
    priceHeadingColor: "#fb923c",
  },
  {
    id: "cyber_emerald",
    name: "Cyber Emerald",
    topBg: "#040d0a",
    midBg: "#071a14",
    accent: "#10b981",
    secondaryAccent: "#34d399",
    highlight: "#a7f3d0",
    ribbonText: "FRESH DROP",
    badgeFill: "#047857",
    priceCardBg: "#071913",
    priceHeadingColor: "#6ee7b7",
  },
  {
    id: "crimson_luxe",
    name: "Crimson Luxe",
    topBg: "#100407",
    midBg: "#1f080d",
    accent: "#f43f5e",
    secondaryAccent: "#fb923c",
    highlight: "#fde047",
    ribbonText: "MEGA STEAL",
    badgeFill: "#be123c",
    priceCardBg: "#1f0910",
    priceHeadingColor: "#fda4af",
  },
  {
    id: "midnight_cyan",
    name: "Midnight Cyan",
    topBg: "#030914",
    midBg: "#081529",
    accent: "#06b6d4",
    secondaryAccent: "#38bdf8",
    highlight: "#bae6fd",
    ribbonText: "HOT TREND",
    badgeFill: "#0284c7",
    priceCardBg: "#081526",
    priceHeadingColor: "#7dd3fc",
  },
];

export function selectReelThemePalette(
  preset: ReelThemePreset = "auto_rotate",
  daySeed?: number
): ReelThemePalette {
  const exact = REEL_THEME_PALETTES.find((item) => item.id === preset);
  if (exact) return exact;
  const seed = Math.abs(
    typeof daySeed === "number" && Number.isFinite(daySeed)
      ? Math.floor(daySeed)
      : Math.floor(Date.now() / 86400000)
  );
  return REEL_THEME_PALETTES[seed % REEL_THEME_PALETTES.length];
}

export interface StudioFrameSvgOptions {
  badgeText: string;
  headline: string;
  subheadline?: string;
  priceLine?: string;
  priceLabel?: string;
  discountBadge?: string;
  kickerText?: string;
  ctaLine?: string;
  footerLine?: string;
  accentColor?: string;
  theme?: ReelThemePalette;
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || "";
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || "";
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || "";
  if (!cloudName || !apiKey || !apiSecret) return null;
  const audioPublicId =
    process.env.CLOUDINARY_REEL_AUDIO_ID?.trim() || "yaga-audio/tamil-kuthu-sfx";
  return { cloudName, apiKey, apiSecret, audioPublicId };
}

/**
 * Generates Cloudinary SHA-1 signature for signed Upload API parameters.
 */
export function signCloudinaryParams(
  params: Record<string, string | number | boolean>,
  apiSecret: string
): string {
  const toSign = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");

  return crypto.createHash("sha1").update(`${toSign}${apiSecret}`, "utf8").digest("hex");
}

function escapeXml(raw: string): string {
  return raw
    .replace(/₹/g, "Rs.")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
    .replace(/\s+/g, " ")
    .trim();
}

export function wrapSvgLines(raw: string, maxChars = 24, maxLines = 2): string[] {
  const clean = raw.replace(/₹/g, "Rs.").replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) return ["YAGA SPECIAL OFFER"];
  const words = clean.split(" ");
  const lines: string[] = [];
  let cur = "";

  for (const word of words) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (candidate.length <= maxChars) {
      cur = candidate;
    } else {
      if (cur) lines.push(cur);
      cur = word.slice(0, maxChars);
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

/**
 * Generates a luxury 1080x1920 transparent SVG HUD featuring a bespoke geometric
 * YAGA hexagon crest & serif wordmark, camera viewfinder corners, 3D display
 * typography, starburst offer seal, gold price card, and vector WhatsApp CTA.
 */
export function buildStudioReelFrameSvg(opts: StudioFrameSvgOptions): string {
  const palette = opts.theme ?? REEL_THEME_PALETTES[0];
  const accent = opts.accentColor || palette.accent;
  const badge = escapeXml(opts.badgeText.slice(0, 28));
  const titleLines = wrapSvgLines(opts.headline.toUpperCase(), 22, 2).map(escapeXml);
  const titleSize = titleLines.length > 1 ? 48 : 54;
  const sub = opts.subheadline ? escapeXml(opts.subheadline.slice(0, 44)) : "";
  const priceLine = opts.priceLine ? escapeXml(opts.priceLine.slice(0, 38)) : "";
  const priceLabel = escapeXml((opts.priceLabel || "SPECIAL OFFER PRICE").slice(0, 28));
  const discount = opts.discountBadge ? escapeXml(opts.discountBadge.slice(0, 16)) : "";
  const kicker = escapeXml((opts.kickerText || "LIMITED STOCK DEAL").slice(0, 26));
  const cta = escapeXml((opts.ctaLine || "WhatsApp Order: +91 97876 08569").slice(0, 36));
  const footer = escapeXml(
    (opts.footerLine || "yagagroup.vercel.app · Cash on Delivery Available").slice(0, 52)
  );

  const titleMarkup = titleLines
    .map((line, idx) => {
      const y = 248 + idx * 58;
      return (
        `<text x="544" y="${y + 4}" text-anchor="middle" font-family="sans-serif" font-size="${titleSize}" font-weight="900" fill="#000000" fill-opacity="0.75">${line}</text>` +
        `<text x="540" y="${y}" text-anchor="middle" font-family="sans-serif" font-size="${titleSize}" font-weight="900" fill="#ffffff" letter-spacing="1">${line}</text>`
      );
    })
    .join("");

  const subY = titleLines.length > 1 ? 358 : 306;
  const tagY = titleLines.length > 1 ? 378 : 334;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920">
  <defs>
    <linearGradient id="topFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${palette.topBg}" stop-opacity="0.96"/>
      <stop offset="68%" stop-color="${palette.midBg}" stop-opacity="0.78"/>
      <stop offset="100%" stop-color="${palette.midBg}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="botFade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${palette.topBg}" stop-opacity="0"/>
      <stop offset="32%" stop-color="${palette.midBg}" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="${palette.topBg}" stop-opacity="0.99"/>
    </linearGradient>
    <linearGradient id="goldMetallic" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff7cc"/>
      <stop offset="35%" stop-color="${palette.highlight}"/>
      <stop offset="70%" stop-color="${palette.secondaryAccent}"/>
      <stop offset="100%" stop-color="#b45309"/>
    </linearGradient>
    <linearGradient id="fireGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${accent}"/>
      <stop offset="50%" stop-color="${palette.secondaryAccent}"/>
      <stop offset="100%" stop-color="${palette.highlight}"/>
    </linearGradient>
    <linearGradient id="waGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#22c55e"/>
      <stop offset="100%" stop-color="#059669"/>
    </linearGradient>
    <radialGradient id="topGlow" cx="50%" cy="18%" r="48%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="botGlow" cx="50%" cy="82%" r="45%">
      <stop offset="0%" stop-color="${palette.secondaryAccent}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${palette.secondaryAccent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="1080" height="450" fill="url(#topFade)"/>
  <rect x="0" y="0" width="1080" height="490" fill="url(#topGlow)"/>
  <rect x="0" y="1390" width="1080" height="530" fill="url(#botFade)"/>
  <rect x="0" y="1360" width="1080" height="560" fill="url(#botGlow)"/>
  <rect x="30" y="404" width="1020" height="984" rx="44" fill="none" stroke="url(#goldMetallic)" stroke-opacity="0.72" stroke-width="4"/>
  <path d="M 18 474 L 18 402 Q 18 386 34 386 L 106 386" fill="none" stroke="${palette.highlight}" stroke-width="7" stroke-linecap="round"/>
  <path d="M 974 386 L 1046 386 Q 1062 386 1062 402 L 1062 474" fill="none" stroke="${palette.highlight}" stroke-width="7" stroke-linecap="round"/>
  <path d="M 18 1320 L 18 1392 Q 18 1408 34 1408 L 106 1408" fill="none" stroke="${palette.highlight}" stroke-width="7" stroke-linecap="round"/>
  <path d="M 974 1408 L 1046 1408 Q 1062 1408 1062 1392 L 1062 1320" fill="none" stroke="${palette.highlight}" stroke-width="7" stroke-linecap="round"/>
  <g transform="translate(-28, 114) rotate(-38)">
    <rect x="0" y="0" width="320" height="44" fill="url(#fireGrad)"/>
    <text x="166" y="30" text-anchor="middle" font-family="sans-serif" font-size="21" font-weight="900" fill="#180804" letter-spacing="2">${escapeXml(palette.ribbonText)}</text>
  </g>
  <g transform="translate(310, 56)">
    <polygon points="48,4 88,26 88,72 48,94 8,72 8,26" fill="${palette.priceCardBg}" stroke="url(#goldMetallic)" stroke-width="4.5"/>
    <path d="M 27 25 L 48 52 L 69 25 L 58 25 L 48 39 L 38 25 Z" fill="url(#goldMetallic)"/>
    <rect x="43" y="49" width="10" height="27" rx="3" fill="url(#goldMetallic)"/>
    <text x="108" y="54" font-family="Georgia, serif" font-size="38" font-weight="bold" fill="url(#goldMetallic)" letter-spacing="4">YAGA&apos;S MART</text>
    <rect x="110" y="64" width="338" height="3" rx="1.5" fill="url(#fireGrad)"/>
    <text x="111" y="88" font-family="sans-serif" font-size="19" font-weight="800" fill="${palette.highlight}" letter-spacing="3.5">${badge}</text>
  </g>
  ${titleMarkup}
  ${sub ? `<text x="540" y="${subY}" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="32" font-weight="bold" fill="${palette.highlight}" letter-spacing="1">${sub}</text>` : ""}
  <g transform="translate(340, ${tagY}) skewX(-16)">
    <rect x="0" y="0" width="400" height="38" rx="8" fill="url(#fireGrad)"/>
    <text x="200" y="27" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="900" fill="#180804" letter-spacing="2.5">${kicker}</text>
  </g>
  ${discount ? `<g transform="translate(724, 412)"><rect x="4" y="6" width="308" height="72" rx="36" fill="#000000" fill-opacity="0.55"/><rect x="0" y="0" width="308" height="72" rx="36" fill="${palette.badgeFill}" stroke="${palette.highlight}" stroke-width="4"/><text x="154" y="46" text-anchor="middle" font-family="sans-serif" font-size="27" font-weight="900" fill="#ffffff" letter-spacing="1">${discount}</text></g>` : ""}
  <path d="M 108 380 L 114 398 L 132 404 L 114 410 L 108 428 L 102 410 L 84 404 L 102 398 Z" fill="${palette.highlight}"/>
  <path d="M 976 1388 L 981 1402 L 995 1407 L 981 1412 L 976 1426 L 971 1412 L 957 1407 L 971 1402 Z" fill="${palette.highlight}"/>
  ${priceLine ? `<g transform="translate(110, 1418)"><rect x="6" y="8" width="860" height="122" rx="30" fill="#000000" fill-opacity="0.65"/><rect x="0" y="0" width="860" height="122" rx="30" fill="${palette.priceCardBg}" stroke="url(#goldMetallic)" stroke-width="4"/><text x="430" y="44" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="800" fill="${palette.priceHeadingColor}" letter-spacing="4">${priceLabel}</text><text x="430" y="98" text-anchor="middle" font-family="Georgia, serif" font-size="50" font-weight="bold" fill="url(#goldMetallic)" letter-spacing="1">${priceLine}</text></g>` : ""}
  <g transform="translate(150, 1582)">
    <rect x="4" y="8" width="780" height="96" rx="48" fill="#000000" fill-opacity="0.55"/>
    <rect x="0" y="0" width="780" height="96" rx="48" fill="url(#waGrad)" stroke="#a7f3d0" stroke-width="2.5"/>
    <circle cx="72" cy="48" r="26" fill="#ffffff"/>
    <path d="M 62 38 C 61 44 66 54 76 59 L 81 55 C 82 54 83 54 84 55 L 86 58 C 87 59 87 60 85 62 C 81 65 73 63 65 55 C 57 47 55 39 58 35 C 60 33 61 33 62 34 L 65 36 Z" fill="#16a34a"/>
    <text x="425" y="59" text-anchor="middle" font-family="sans-serif" font-size="33" font-weight="900" fill="#ffffff" letter-spacing="1">${cta}</text>
  </g>
  <text x="540" y="1742" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="800" fill="#f3f4f6" letter-spacing="2">YAGA&apos;S MART · SENDURAI, DINDIGUL</text>
  <text x="540" y="1782" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="24" fill="${palette.highlight}">${footer}</text>
</svg>`;
}

/**
 * Sanitizes overlay labels for Cloudinary URL `l_text:` segments.
 */
export function encodeCloudinaryOverlayText(raw: string, maxLen = 42): string {
  const cleaned = raw
    .replace(/₹/g, "Rs.")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/[,/?#%\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);

  return encodeURIComponent(cleaned || "YAGA SPECIAL OFFER");
}

function toCloudinaryLayerId(publicId: string): string {
  return publicId
    .replace(/^\/+/, "")
    .replace(/\.(jpg|jpeg|png|webp|mp4|svg|wav|mp3)$/i, "")
    .replace(/\//g, ":");
}

function buildSlideSegment(slide: ReelSlideSpec, isBase: boolean): string {
  const du = Math.min(10, Math.max(3, Number(slide.durationSec) || 4.5));
  const zoomTo = slide.zoomTo ?? 1.16;
  const imgLayer = toCloudinaryLayerId(slide.imagePublicId);

  const parts: string[] = [];
  if (!isBase) {
    const trName = slide.transition || "fade";
    parts.push(`fl_splice:transition_(name_${trName};du_0.6),l_${imgLayer}`);
  }
  if (slide.overlayPublicId) {
    // Unflattened fallback composition when flat poster wasn't pre-rendered
    parts.push("c_fill,w_1080,h_1920,g_center,e_blur:900,e_brightness:-30");
    parts.push(`l_${imgLayer},c_fit,w_1044,h_1140,r_36/fl_layer_apply,g_center,y_-48`);
    parts.push(`l_${toCloudinaryLayerId(slide.overlayPublicId)},w_1080,h_1920/fl_layer_apply`);
  }
  parts.push(`e_zoompan:du_${du};fps_30;from_(zoom_1.0);to_(zoom_${zoomTo.toFixed(2)})/c_fill,w_1080,h_1920`);
  if (!isBase) {
    parts.push("fl_layer_apply");
  }
  return parts.join("/");
}

export interface VfxFastCutReelOptions {
  cloudName: string;
  cardPublicIds: string[];
  hudOverlayPublicId?: string;
  audioPublicId?: string;
  introClipId?: string;
}

/**
 * Builds a clean, vivid 1080x1920 zoom card (saturated blurred backdrop + large
 * rounded product cutout) with no embedded text so deep zoom-in/out never clips labels.
 */
export function buildCleanZoomCardUrl(
  cloudName: string,
  rawImagePublicId: string
): string {
  const rawLayer = toCloudinaryLayerId(rawImagePublicId);
  const cleanBase = rawImagePublicId.replace(/^\/+/, "").replace(/\.[a-z0-9]+$/i, "");
  return (
    `https://res.cloudinary.com/${encodeURIComponent(cloudName)}/image/upload/` +
    `c_fill,w_1080,h_1920,g_center,e_blur:600,e_brightness:-15,e_saturation:35/` +
    `l_${rawLayer},c_fit,w_1060,h_1280,r_36/fl_layer_apply,g_center,y_-54/` +
    `q_90,f_jpg/${cleanBase}.jpg`
  );
}

interface CutMove {
  du: number;
  zoomFrom: string;
  zoomTo: string;
  tr?: string;
}

const FAST_CUT_MOVES: CutMove[] = [
  { du: 1.9, zoomFrom: "zoom_1.80", zoomTo: "zoom_1.00" },
  { du: 1.9, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.62", tr: "name_squeezeh;du_0.25" },
  { du: 1.9, zoomFrom: "zoom_1.65;y_0", zoomTo: "zoom_1.05;y_120", tr: "name_pixelize;du_0.25" },
  { du: 1.9, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.55", tr: "name_diagtl;du_0.25" },
  { du: 1.9, zoomFrom: "zoom_1.70", zoomTo: "zoom_1.00", tr: "name_circleopen;du_0.30" },
  { du: 2.2, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.35", tr: "name_hblur;du_0.25" },
];

/**
 * Builds a high-energy 6-cut Reels MP4 (~11.7s) with alternating zoom-in/zoom-out
 * pulls, diagonal pan, 5 Cloudinary VFX transitions (squeezeh, pixelize, diagtl,
 * circleopen, hblur), locked studio SVG HUD, and beat-synced whoosh/bass SFX audio.
 */
export function buildVfxFastCutReelUrl(opts: VfxFastCutReelOptions): string {
  const cards = opts.cardPublicIds.filter(Boolean);
  if (cards.length === 0) return "";

  const baseId = cards[0]
    .replace(/^\/+/, "")
    .replace(/\.(jpg|jpeg|png|webp|mp4)$/i, "");

  const chain: string[] = [];
  let totalSec = 0;

  FAST_CUT_MOVES.forEach((move, idx) => {
    const cardLayer = toCloudinaryLayerId(cards[idx % cards.length]);
    totalSec += move.du;
    if (idx === 0) {
      chain.push(
        `e_zoompan:du_${move.du};fps_30;from_(${move.zoomFrom});to_(${move.zoomTo})/c_fill,w_1080,h_1920`
      );
    } else {
      chain.push(
        `fl_splice:transition_(${move.tr}),l_${cardLayer}/` +
          `e_zoompan:du_${move.du};fps_30;from_(${move.zoomFrom});to_(${move.zoomTo})/c_fill,w_1080,h_1920/fl_layer_apply`
      );
    }
  });

  if (opts.introClipId) {
    // Optional real aerial drone/store walk-in intro clip prepended when supplied
    const introLayer = toCloudinaryLayerId(opts.introClipId);
    chain.unshift(
      `l_video:${introLayer},c_fill,w_1080,h_1920,du_3/fl_splice:transition_(name_fade;du_0.4)`
    );
    totalSec += 3;
  }

  if (opts.hudOverlayPublicId) {
    chain.push(`l_${toCloudinaryLayerId(opts.hudOverlayPublicId)},w_1080,h_1920/fl_layer_apply`);
  }

  const audioDur = Math.min(16, Math.round(totalSec * 10) / 10);
  if (opts.audioPublicId) {
    const cleanAudio = toCloudinaryLayerId(opts.audioPublicId);
    chain.push(`l_video:${cleanAudio}/e_volume:95/fl_layer_apply,so_0,du_${audioDur}`);
  }

  chain.push("f_mp4,vc_h264,ac_aac");

  return `https://res.cloudinary.com/${encodeURIComponent(
    opts.cloudName
  )}/image/upload/${chain.join("/")}/${baseId}.mp4`;
}

const STORY_ACT_MOVES: CutMove[][] = [
  // Act 1 (0s - 10.5s): Hook & Hero Spotlight
  [
    { du: 2.1, zoomFrom: "zoom_1.85", zoomTo: "zoom_1.00" },
    { du: 2.1, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.62", tr: "name_squeezeh;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.65;y_0", zoomTo: "zoom_1.05;y_120", tr: "name_diagtl;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.56", tr: "name_hblur;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.70", zoomTo: "zoom_1.00", tr: "name_circleopen;du_0.25" },
  ],
  // Act 2 (10.5s - 21.0s): Product Spotlights & Savings Showcase
  [
    { du: 2.1, zoomFrom: "zoom_1.00;x_0", zoomTo: "zoom_1.58;x_90" },
    { du: 2.1, zoomFrom: "zoom_1.72", zoomTo: "zoom_1.00", tr: "name_pixelize;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.62", tr: "name_squeezev;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.68;y_110", zoomTo: "zoom_1.05;y_0", tr: "name_diagbr;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.55", tr: "name_hlslice;du_0.25" },
  ],
  // Act 3 (21.0s - 31.5s): Mega Deal Finale & WhatsApp Order CTA
  [
    { du: 2.1, zoomFrom: "zoom_1.75", zoomTo: "zoom_1.00" },
    { du: 2.1, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.60", tr: "name_wipetr;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.65;x_90", zoomTo: "zoom_1.05;x_0", tr: "name_vdslice;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.00", zoomTo: "zoom_1.64", tr: "name_fadegrays;du_0.25" },
    { du: 2.1, zoomFrom: "zoom_1.52", zoomTo: "zoom_1.00", tr: "name_wipetl;du_0.25" },
  ],
];

export interface SegmentClipOptions {
  cloudName: string;
  cardPublicIds: string[];
  actHudPublicId?: string;
  actIndex: 0 | 1 | 2;
  cutDurationSec?: number;
}

/**
 * Builds one 10.5s (5 fast cuts x 2.1s) 1080x1920 H.264 segment MP4 URL so
 * three parallel Cloudinary renders stitch cleanly into a 30s+ master Reel.
 */
export function buildSegmentClipUrl(opts: SegmentClipOptions): string {
  const cards = opts.cardPublicIds.filter(Boolean);
  if (cards.length === 0) return "";

  const moves = STORY_ACT_MOVES[opts.actIndex] || STORY_ACT_MOVES[0];
  const du = Math.min(3.0, Math.max(1.8, Number(opts.cutDurationSec) || 2.1));
  const offset = opts.actIndex * 5;

  const baseIdx = offset % cards.length;
  const baseId = cards[baseIdx]
    .replace(/^\/+/, "")
    .replace(/\.(jpg|jpeg|png|webp|mp4)$/i, "");

  const chain: string[] = [];
  moves.forEach((move, idx) => {
    const cardLayer = toCloudinaryLayerId(cards[(offset + idx) % cards.length]);
    if (idx === 0) {
      chain.push(
        `e_zoompan:du_${du};fps_30;from_(${move.zoomFrom});to_(${move.zoomTo})/c_fill,w_1080,h_1920`
      );
    } else {
      const tr = move.tr || "name_fade;du_0.25";
      chain.push(
        `fl_splice:transition_(${tr}),l_${cardLayer}/` +
          `e_zoompan:du_${du};fps_30;from_(${move.zoomFrom});to_(${move.zoomTo})/c_fill,w_1080,h_1920/fl_layer_apply`
      );
    }
  });

  if (opts.actHudPublicId) {
    chain.push(`l_${toCloudinaryLayerId(opts.actHudPublicId)},w_1080,h_1920/fl_layer_apply`);
  }

  chain.push("f_mp4,vc_h264");

  return `https://res.cloudinary.com/${encodeURIComponent(
    opts.cloudName
  )}/image/upload/${chain.join("/")}/${baseId}.mp4`;
}

export interface StitchMasterReelOptions {
  cloudName: string;
  segmentPublicIds: string[];
  audioPublicId?: string;
  backingSongPublicId?: string;
  totalDurationSec?: number;
  introClipId?: string;
}

/**
 * Stitches pre-rendered 10.5s H.264 segments with VFX transitions and attaches
 * optional soft custom backing MP3 + 30s+ side-chained voiceover WAV track.
 */
export function buildStitchedMasterVideoUrl(opts: StitchMasterReelOptions): string {
  const segs = opts.segmentPublicIds.filter(Boolean);
  if (segs.length === 0) return "";

  const baseId = segs[0]
    .replace(/^\/+/, "")
    .replace(/\.(mp4|mov|webm)$/i, "");

  const seamTransitions = ["name_diagbl;du_0.3", "name_circleopen;du_0.3", "name_fade;du_0.3"];
  const chain: string[] = [];

  if (opts.introClipId) {
    const introLayer = toCloudinaryLayerId(opts.introClipId);
    chain.push(
      `fl_splice:transition_(name_fade;du_0.3),l_video:${introLayer}/c_fill,w_1080,h_1920,du_3/fl_layer_apply`
    );
  }

  for (let i = 1; i < segs.length; i += 1) {
    const segLayer = toCloudinaryLayerId(segs[i]);
    const tr = seamTransitions[(i - 1) % seamTransitions.length];
    chain.push(`fl_splice:transition_(${tr}),l_video:${segLayer}/fl_layer_apply`);
  }

  const audioDur = Math.min(48, Math.max(30, Math.round((opts.totalDurationSec ?? 31.5) * 10) / 10));
  const hasVoiceMix = Boolean(opts.backingSongPublicId && opts.backingSongPublicId !== opts.audioPublicId);
  if (hasVoiceMix && opts.backingSongPublicId) {
    const cleanBacking = toCloudinaryLayerId(opts.backingSongPublicId);
    // Cloudinary e_volume is a signed delta (-100..400): -82 cuts the song by 82% (~18% bed) behind voiceover
    chain.push(`l_video:${cleanBacking}/e_volume:-82/fl_layer_apply,so_0,du_${audioDur}`);
  }
  if (opts.audioPublicId) {
    const cleanAudio = toCloudinaryLayerId(opts.audioPublicId);
    chain.push(
      `l_video:${cleanAudio}/${hasVoiceMix ? "e_volume:55" : "e_volume:0"}/fl_layer_apply,so_0,du_${audioDur}`
    );
  }

  chain.push("f_mp4,vc_h264,ac_aac");

  return `https://res.cloudinary.com/${encodeURIComponent(
    opts.cloudName
  )}/video/upload/${chain.join("/")}/${baseId}.mp4`;
}

/**
 * Builds a studio multi-slide 1080x1920 H.264 + AAC MP4 Reels URL featuring
 * Ken Burns zoom motion across flattened 1080x1920 studio cards, smooth fade
 * transitions across slides, and stereo background music.
 */
export function buildMultiSlideReelUrl(opts: MultiSlideReelOptions): string {
  const slides = opts.slides.length > 0 ? opts.slides : [];
  if (slides.length === 0) return "";

  const baseId = slides[0].imagePublicId
    .replace(/^\/+/, "")
    .replace(/\.(jpg|jpeg|png|webp|mp4)$/i, "");

  const chain: string[] = [];
  slides.forEach((slide, idx) => {
    chain.push(buildSlideSegment(slide, idx === 0));
  });

  const sumDuration = slides.reduce(
    (acc, s) => acc + Math.min(10, Math.max(3, Number(s.durationSec) || 4.5)),
    0
  );
  const audioDur = Math.max(
    4,
    Math.min(16, Math.round((opts.totalDurationSec ?? sumDuration) * 10) / 10)
  );

  if (opts.audioPublicId) {
    const cleanAudio = toCloudinaryLayerId(opts.audioPublicId);
    chain.push(`l_video:${cleanAudio}/e_volume:85/fl_layer_apply,so_0,du_${audioDur}`);
  }

  chain.push("f_mp4,vc_h264,ac_aac");

  return `https://res.cloudinary.com/${encodeURIComponent(
    opts.cloudName
  )}/image/upload/${chain.join("/")}/${baseId}.mp4`;
}

/**
 * Single-slide fallback builder kept for compatibility.
 */
export function buildCloudinaryReelUrl(opts: ReelVideoOptions): string {
  const duration = Math.min(30, Math.max(6, Math.round(opts.durationSec ?? 10)));
  const cleanId = opts.imagePublicId
    .replace(/^\/+/, "")
    .replace(/\.(jpg|jpeg|png|webp|mp4)$/i, "");

  const topText = encodeCloudinaryOverlayText(opts.headline, 34);
  const priceText = encodeCloudinaryOverlayText(opts.priceBadge, 36);
  const ctaText = encodeCloudinaryOverlayText(
    opts.ctaLine || "Order WhatsApp: +91 97876 08569",
    38
  );

  const segments = [
    `e_zoompan:du_${duration};fps_30;from_(zoom_1.0);to_(zoom_1.16)`,
    "c_pad,w_1080,h_1920,b_rgb:160f0c",
    `l_text:Arial_46_bold:${topText},co_rgb:ffffff,b_rgb:e66c35`,
    "fl_layer_apply,g_north,y_110",
    `l_text:Arial_52_bold:${priceText},co_rgb:fde047,b_rgb:111827`,
    "fl_layer_apply,g_south,y_210",
    `l_text:Arial_36_bold:${ctaText},co_rgb:ffffff,b_rgb:16a34a`,
    "fl_layer_apply,g_south,y_115",
  ];

  if (opts.audioPublicId) {
    const cleanAudio = toCloudinaryLayerId(opts.audioPublicId);
    segments.push(`l_video:${cleanAudio}`, `fl_layer_apply,so_0,du_${duration}`);
  }

  segments.push("f_mp4,vc_h264,ac_aac");

  return `https://res.cloudinary.com/${encodeURIComponent(
    opts.cloudName
  )}/image/upload/${segments.join("/")}/${cleanId}.mp4`;
}

/**
 * Uploads an image (public HTTPS URL, SVG data URI, or base64 data URI) to Cloudinary.
 */
export async function uploadImageToCloudinary(
  source: string,
  publicId: string,
  options: { folder?: string; dryRun?: boolean; config?: CloudinaryConfig | null } = {}
): Promise<CloudinaryUploadResult> {
  const cfg = options.config ?? getCloudinaryConfig();
  const folder = options.folder || "yaga-reels";
  const cleanPublicId = publicId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);

  if (options.dryRun || !cfg) {
    return {
      ok: true,
      skipped: true,
      publicId: `${folder}/${cleanPublicId}`,
      secureUrl: source,
      reason: options.dryRun
        ? "dryRun enabled"
        : "CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET not configured",
    };
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signParams = {
    folder,
    overwrite: true,
    public_id: cleanPublicId,
    timestamp,
  };
  const signature = signCloudinaryParams(signParams, cfg.apiSecret);

  const form = new URLSearchParams({
    file: source,
    api_key: cfg.apiKey,
    timestamp: String(timestamp),
    public_id: cleanPublicId,
    folder,
    overwrite: "true",
    signature,
  });

  try {
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      public_id?: string;
      secure_url?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.public_id) {
      return {
        ok: false,
        reason: data.error?.message || `Cloudinary upload failed (${res.status})`,
      };
    }
    return {
      ok: true,
      publicId: data.public_id,
      secureUrl: data.secure_url,
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Cloudinary request failed",
    };
  }
}

/**
 * Uploads a custom audio track (.mp3 / .wav data URI or HTTPS URL) to Cloudinary
 * under resource_type=video so Reels can mix it in as background music.
 */
export async function uploadAudioToCloudinary(
  source: string,
  publicId: string,
  options: { folder?: string; dryRun?: boolean; config?: CloudinaryConfig | null } = {}
): Promise<CloudinaryUploadResult> {
  const cfg = options.config ?? getCloudinaryConfig();
  const folder = options.folder || "yaga-audio";
  const cleanPublicId = publicId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);

  if (options.dryRun || !cfg) {
    return {
      ok: true,
      skipped: true,
      publicId: `${folder}/${cleanPublicId}`,
      secureUrl: source,
      reason: options.dryRun
        ? "dryRun enabled"
        : "CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET not configured",
    };
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signParams = {
    folder,
    overwrite: true,
    public_id: cleanPublicId,
    timestamp,
  };
  const signature = signCloudinaryParams(signParams, cfg.apiSecret);

  const form = new URLSearchParams({
    file: source,
    api_key: cfg.apiKey,
    timestamp: String(timestamp),
    public_id: cleanPublicId,
    folder,
    overwrite: "true",
    signature,
  });

  try {
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/video/upload`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      public_id?: string;
      secure_url?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.public_id) {
      return {
        ok: false,
        reason: data.error?.message || `Cloudinary audio upload failed (${res.status})`,
      };
    }
    return { ok: true, publicId: data.public_id, secureUrl: data.secure_url };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Cloudinary audio request failed",
    };
  }
}

/**
 * Renders/uploads a video segment or stitched master MP4 via Cloudinary /video/upload
 * and stores it as a static asset for instant zero-timeout Instagram/Facebook delivery.
 */
export async function uploadVideoToCloudinary(
  source: string | Buffer,
  publicId: string,
  options: { folder?: string; dryRun?: boolean; config?: CloudinaryConfig | null } = {}
): Promise<CloudinaryUploadResult> {
  if (typeof source === "string") {
    return uploadAudioToCloudinary(source, publicId, {
      ...options,
      folder: options.folder || "yaga-reels-master",
    });
  }
  const cfg = options.config ?? getCloudinaryConfig();
  const folder = options.folder || "yaga-reels-master";
  const cleanPublicId = publicId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  if (options.dryRun || !cfg) {
    return {
      ok: true,
      skipped: true,
      publicId: `${folder}/${cleanPublicId}`,
      secureUrl: `https://res.cloudinary.com/${cfg?.cloudName || "demo"}/video/upload/${folder}/${cleanPublicId}.mp4`,
      reason: options.dryRun ? "dryRun enabled" : "Cloudinary not configured",
    };
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams(
    { folder, overwrite: true, public_id: cleanPublicId, timestamp },
    cfg.apiSecret
  );
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(source)], { type: "video/mp4" }),
    `${cleanPublicId}.mp4`
  );
  form.append("api_key", cfg.apiKey);
  form.append("timestamp", String(timestamp));
  form.append("public_id", cleanPublicId);
  form.append("folder", folder);
  form.append("overwrite", "true");
  form.append("signature", signature);
  try {
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/video/upload`,
      { method: "POST", body: form, signal: AbortSignal.timeout(30000) }
    );
    const data = (await res.json().catch(() => ({}))) as {
      public_id?: string;
      secure_url?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.public_id) {
      return {
        ok: false,
        reason: data.error?.message || `Cloudinary MP4 upload failed (${res.status})`,
      };
    }
    return { ok: true, publicId: data.public_id, secureUrl: data.secure_url };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Cloudinary MP4 buffer upload failed",
    };
  }
}

/**
 * Triggers Cloudinary on-demand video rendering ahead of Meta fetch so Instagram/Facebook
 * download the finished MP4 without timing out.
 */
export async function warmCloudinaryVideoUrl(
  videoUrl: string,
  dryRun = false
): Promise<{ ok: boolean; status?: number; reason?: string }> {
  if (dryRun) {
    return { ok: true, status: 200, reason: "dryRun enabled" };
  }
  try {
    const res = await fetch(videoUrl, {
      method: "GET",
      cache: "no-store",
    });
    if (res.ok) {
      await res.arrayBuffer().catch(() => null);
    }
    return {
      ok: res.ok,
      status: res.status,
      ...(res.ok ? {} : { reason: `Cloudinary render returned HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Failed to warm Cloudinary MP4",
    };
  }
}
