import crypto from "node:crypto";

export type ReelAudioStyle = "tamil_kuthu" | "flash_sfx" | "pop_groove" | "custom";
export type GeminiVoiceName = "Kore" | "Puck" | "Aoede" | "Fenrir";
export type ReelVoiceName = GeminiVoiceName | "tamil_female" | "tamil_male" | "auto_alternate";
export type TamilNeuralVoiceName = "ta-IN-PallaviNeural" | "ta-IN-ValluvarNeural";

export function isMaleReelVoice(voiceName?: string): boolean {
  const v = String(voiceName || "").toLowerCase();
  return v === "tamil_male" || v === "puck" || v === "fenrir" || v.includes("valluvar") || v.includes("male") && !v.includes("female");
}

export interface ScriptProductSummary {
  title: string;
  category: string;
  shop: "hot_deals" | "wholesale";
  price?: number;
  mrp?: number;
  visualDetails?: string;
}

export interface ReelVisionAnalysis {
  visualProductName?: string;
  visualDetails?: string;
  printedOfferPrice?: number;
  spokenCategory?: string;
}

const STORE_PHONE_SPEECH = "97876 08569";

/**
 * Inspects a product photo or promotional flyer with Gemini Vision so voiceover
 * describes the actual visible product(s), features, and printed offer price
 * instead of generating generic blind boilerplate.
 */
export async function analyzeReelImageWithGeminiVision(
  imageUrl: string,
  hint: { titleHint?: string; categoryHint?: string } = {},
  dryRun = false
): Promise<ReelVisionAnalysis | null> {
  const cleanUrl = String(imageUrl || "").trim();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (dryRun || !apiKey || !cleanUrl.startsWith("http")) return null;

  try {
    const imgRes = await fetch(cleanUrl, { signal: AbortSignal.timeout(9000) });
    if (!imgRes.ok) return null;
    const rawMime = (imgRes.headers.get("content-type") || "image/jpeg").split(";")[0].trim().toLowerCase();
    const mimeType = rawMime.startsWith("image/") ? rawMime : "image/jpeg";
    const bytes = Buffer.from(await imgRes.arrayBuffer());
    if (!bytes.length || bytes.byteLength > 8 * 1024 * 1024) return null;

    const hintBlock = [
      hint.titleHint ? `Catalog/Form title hint (verify visually against image): ${hint.titleHint}` : "",
      hint.categoryHint ? `Category hint: ${hint.categoryHint}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const prompt = [
      "Inspect this product image / offer poster for an Indian e-commerce Reel.",
      "Identify strictly what is visually present in the image (do NOT guess unseen items or invent prices).",
      hintBlock,
      "Return valid JSON ONLY with these keys:",
      '{ "visualProductName": "concise exact product name visible in image", "visualDetails": "1 short factual sentence describing items/colors/features visible (max 20 words)", "printedOfferPrice": number or null (if a selling/offer price is clearly printed on the image, NOT MRP; else null), "spokenCategory": "short category like Electronics, Jewellery, Gift, Home Care, Fashion" }',
    ]
      .filter(Boolean)
      .join("\n");

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType, data: bytes.toString("base64") } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 220,
            responseMimeType: "application/json",
          },
        }),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!rawJson) return null;
    const cleaned = rawJson.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
    const parsed = JSON.parse(cleaned) as {
      visualProductName?: unknown;
      visualDetails?: unknown;
      printedOfferPrice?: unknown;
      spokenCategory?: unknown;
    };
    const priceNum = Number(parsed.printedOfferPrice);
    const printedOfferPrice =
      Number.isFinite(priceNum) && priceNum > 0 && priceNum < 500000
        ? Math.round(priceNum)
        : undefined;
    return {
      visualProductName:
        typeof parsed.visualProductName === "string" && parsed.visualProductName.trim()
          ? parsed.visualProductName.trim().slice(0, 90)
          : undefined,
      visualDetails:
        typeof parsed.visualDetails === "string" && parsed.visualDetails.trim()
          ? parsed.visualDetails.trim().slice(0, 160)
          : undefined,
      printedOfferPrice,
      spokenCategory:
        typeof parsed.spokenCategory === "string" && parsed.spokenCategory.trim()
          ? parsed.spokenCategory.trim().slice(0, 40)
          : undefined,
    };
  } catch {
    return null;
  }
}

export function buildFallbackVoiceScript(
  hero: ScriptProductSummary,
  highlights: ScriptProductSummary[]
): string {
  const bestPct = highlights.reduce((max, item) => {
    if (item.price && item.mrp && item.mrp > item.price) {
      return Math.max(max, Math.round(((item.mrp - item.price) / item.mrp) * 100));
    }
    return max;
  }, 0);

  const pricePart = hero.price
    ? `verum ${hero.price} rubai mattume`
    : "special direct offer rate-la";

  const extraNames = highlights
    .slice(1, 3)
    .map((h) => h.title.split(" ").slice(0, 3).join(" "))
    .filter(Boolean)
    .join(", ");

  return [
    `Inraiya viral offer miss pannidathinga!`,
    `YAGA'S MART-la ippo ${hero.title}, ${pricePart}!`,
    bestPct >= 15 ? `Super saving deal-oda ready stock!` : `Top quality guaranteed!`,
    extraNames ? `Adhoda ${extraNames} ellam best price-la irukku!` : "",
    `Cash on Delivery vasadhiyudan, stock mudiyaradhukku munnadi udane WhatsApp ${STORE_PHONE_SPEECH}-la book pannunga!`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Generates an authentic, punchy Chennai/Tamil Nadu commercial voiceover script
 * focused ONLY on our direct offer rate (no MRP clutter) for Google Chirp 3 HD.
 */
export function buildNativeTamilReelScript(
  hero: ScriptProductSummary,
  highlights: ScriptProductSummary[]
): string {
  const cleanTitle = hero.title.replace(/[^\w\s&+.,'-]/g, " ").replace(/\s+/g, " ").trim();
  const pricePart = hero.price
    ? `வெறும் ${hero.price} ரூபாய் மட்டுமே!`
    : "சிறப்பு ஆஃபர் விலையில்!";

  const extraNames = highlights
    .slice(1, 3)
    .map((h) => h.title.split(" ").slice(0, 3).join(" "))
    .filter(Boolean)
    .join(", ");

  const shopLabel = hero.shop === "wholesale" ? "யாகா ஹோல்சேல்" : "யாகாஸ் மார்ட்";
  const detailLine = hero.visualDetails
    ? `${hero.visualDetails.replace(/[^\w\s\u0B80-\u0BFF&+.,'-]/g, " ").trim()}.`
    : `சூப்பர் குவாலிட்டி! ஸ்டாக் முடியறதுக்குள்ள`;

  return [
    `ஹலோ ஃப்ரெண்ட்ஸ்! இன்னைக்கு டிரெண்டிங் ஆஃபர் மிஸ் பண்ணிடாதீங்க!`,
    `நம்ம ${shopLabel}-ல இப்போ ${cleanTitle}, ${pricePart}`,
    detailLine,
    extraNames ? `அதோட ${extraNames} எல்லாம் சூப்பர் ரேட்ல ரெடி ஸ்டாக்கில் இருக்கு!` : "",
    `கேஷ் ஆன் டெலிவரி வசதியோட உடனே நம்ம வாட்ஸ்அப் நம்பர் ${STORE_PHONE_SPEECH}-ல ஆர்டர் பண்ணுங்க!`,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Generates an energetic, visually grounded spoken Tamil-script Reels voiceover
 * for Google Cloud Chirp 3 HD using exact image inspection details + verified price.
 */
export async function generateRichTamilReelScript(
  hero: ScriptProductSummary,
  highlights: ScriptProductSummary[],
  dryRun = false,
  durationSec?: number
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  // Root cause of the thin, drone-like voiceover: this gate used to return the
  // 47-word template whenever the caller passed dryRun (which the admin
  // "prepare" button does). The template then got padded with filler to fill
  // 31s. Script generation is ~1.7s and cheap, so only a missing key should
  // force the fallback. TTS itself is still gated separately by dryRun.
  if (!apiKey) {
    return buildNativeTamilReelScript(hero, highlights);
  }

  const extraLines = highlights
    .slice(0, 3)
    .map((h) => `${h.title}${h.price ? ` (Rs.${h.price})` : ""}`)
    .join("; ");

  const budget = reelVoiceWordBudget(durationSec);
  const reelSec =
    Number.isFinite(Number(durationSec)) && Number(durationSec) >= 10
      ? Number(durationSec)
      : 31;

  const prompt = [
    `Write a lively, energetic ${reelSec}-second Tamil Instagram Reels voiceover script of about ${budget} words (±10%) WRITTEN IN TAMIL SCRIPT (தமிழ் எழுத்துக்களில், natural spoken Chennai Tamil tone — you may keep English product/brand words cleanly in English or natural Tamil).`,
    `HARD LENGTH RULE: the spoken audio MUST fill ${reelSec} seconds and must never run under ${Math.round(reelSec * REEL_VOICE_MIN_FILL_RATIO)}s of speech. Do not write a short 18-second script — expand the copy instead.`,
    buildReelVoiceBeatScaffold(durationSec),
    "STRICT RULE 1: Talk ONLY about the exact product and offer rate provided below. Never invent a different product or price.",
    "STRICT RULE 2: Do NOT mention MRP or crossed-out price, and NEVER mention Sendurai / செந்துறை.",
    "STRICT RULE 3: Use the Visual Image Observation below to accurately describe what is actually visible in the video/photo.",
    `Exact Product: ${hero.title}`,
    hero.price ? `Verified Offer Price: Rs.${hero.price} (வெறும் ${hero.price} ரூபாய்)` : "Price: Special Offer Rate (சிறப்பு ஆஃபர் விலை — do NOT invent any ₹ number)",
    hero.visualDetails ? `Visual Image Observation: ${hero.visualDetails}` : "",
    extraLines ? `Additional items shown: ${extraLines}` : "Single-product spotlight: mention NO other products.",
    `End CTA cleanly with Cash on Delivery and WhatsApp ${STORE_PHONE_SPEECH}.`,
    "Output ONLY the spoken words. No emojis, no bullets, no notes.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(9000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 1600,
          },
        }),
      }
    );
    if (!res.ok) return buildNativeTamilReelScript(hero, highlights);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text!)
      .join("")
      .trim();
    if (!text || text.length < 20) return buildNativeTamilReelScript(hero, highlights);
    if (/MRP|செந்துறை|sendurai/i.test(text)) return buildNativeTamilReelScript(hero, highlights);
    if (!hero.price && /\b\d{2,5}\s*(?:ரூபாய்|rs|rupees)/i.test(text)) {
      return buildNativeTamilReelScript(hero, highlights);
    }
    return text;
  } catch {
    return buildNativeTamilReelScript(hero, highlights);
  }
}

/** Measured conversational Tamil pace for Chirp 3 HD commercial delivery. */
const REEL_WORDS_PER_SEC = 3.1;
/**
 * Fill ratio the script must reach. Below this the reel has dead air; the
 * hard-coded 18-20s prompts previously left ~17s of silence in a 31s reel.
 */
export const REEL_VOICE_MIN_FILL_RATIO = 0.9;

/**
 * Resolves the spoken word budget for a reel of the given length. Previously
 * the target was hard-coded ("18-second", "20-second") while the reel itself
 * was 30-31s, so the voiceover never filled the timeline.
 */
export function reelVoiceWordBudget(durationSec?: number): number {
  const dur = Number(durationSec);
  const safe = Number.isFinite(dur) && dur >= 10 && dur <= 60 ? dur : 31;
  return Math.round(safe * REEL_WORDS_PER_SEC);
}

/**
 * Locks the voiceover to a 5-beat structure mapped onto the actual reel
 * duration so the copy is punchy and every second is accounted for.
 */
export function buildReelVoiceBeatScaffold(durationSec?: number): string {
  const dur = Number(durationSec);
  const total = Number.isFinite(dur) && dur >= 10 && dur <= 60 ? dur : 31;
  const at = (fraction: number) => `${(total * fraction).toFixed(1)}s`;
  return [
    `STRUCTURE (must hit every beat, total ${total}s):`,
    `1. HOOK ${at(0)}-${at(0.1)} — pattern-interrupt question or "miss pannidathinga" urgency.`,
    `2. REVEAL ${at(0.1)}-${at(0.3)} — exact product name + what is visibly in the image.`,
    `3. PRICE SHOCK ${at(0.3)}-${at(0.5)} — the single direct offer rate only.`,
    `4. PROOF ${at(0.5)}-${at(0.72)} — 2 extras at best rate + ready stock / limited quantity.`,
    `5. CTA ${at(0.72)}-${at(1)} — Cash on Delivery + WhatsApp number, repeat the urgency.`,
  ].join("\n");
}

/** Exact duration of raw mono 16-bit PCM. */
export function pcmDurationSec(pcm: Buffer, sampleRate = 24000): number {
  if (!pcm || !pcm.length) return 0;
  return pcm.length / (sampleRate * 2);
}

/**
 * Measures MP3 duration by walking frame headers. Needed because word-count
 * estimates cannot be trusted: a 47-word script measured ~16s of real speech
 * against a 31s reel, leaving 15s of dead air.
 */
export function mp3DurationSec(buf: Buffer): number {
  if (!buf || buf.length < 4) return 0;
  let i = 0;
  if (buf.length > 10 && buf.toString("ascii", 0, 3) === "ID3") {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    i = 10 + size;
  }
  const BR_V1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const BR_V2L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
  const SR: Record<number, number[]> = {
    3: [44100, 48000, 32000, 0],
    2: [22050, 24000, 16000, 0],
    0: [11025, 12000, 8000, 0],
  };
  let total = 0;
  let guard = 0;
  while (i + 4 <= buf.length && guard++ < 300000) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) {
      i++;
      continue;
    }
    const verBits = (buf[i + 1] >> 3) & 0x3;
    const layerBits = (buf[i + 1] >> 1) & 0x3;
    const brIdx = (buf[i + 2] >> 4) & 0xf;
    const srIdx = (buf[i + 2] >> 2) & 0x3;
    const pad = (buf[i + 2] >> 1) & 0x1;
    if (layerBits !== 1 || brIdx === 0 || brIdx === 15 || srIdx === 3) {
      i++;
      continue;
    }
    const isV1 = verBits === 3;
    const sampleRate = SR[verBits]?.[srIdx] || 0;
    if (!sampleRate) {
      i++;
      continue;
    }
    const bitrate = (isV1 ? BR_V1L3 : BR_V2L3)[brIdx] * 1000;
    const samplesPerFrame = isV1 ? 1152 : 576;
    const frameLen = Math.floor(((samplesPerFrame / 8) * bitrate) / sampleRate) + pad;
    if (frameLen <= 0) {
      i++;
      continue;
    }
    total += samplesPerFrame / sampleRate;
    i += frameLen;
  }
  return total;
}

/** Duration of a synthesized voice buffer in either supported format. */
export function voiceBufferDurationSec(
  buffer: Buffer,
  format: "pcm24k" | "mp3"
): number {
  return format === "mp3" ? mp3DurationSec(buffer) : pcmDurationSec(buffer, 24000);
}

/**
 * Lines appended when measured speech falls short of the reel length. Distinct
 * copy rather than a repeated CTA, so the fill does not sound like a glitch.
 */
const REEL_VOICE_FILL_LINES = [
  `ஸ்டாக் முடியறதுக்குள்ள ரெடி ஸ்டாக்கில் இருக்கு!`,
  `கேஷ் ஆன் டெலிவரி வசதி இருக்கு!`,
  `இந்த ஆஃபர் நீண்ட நாள் இருக்காது!`,
  `நல்ல குவாலிட்டி, நல்ல விலை!`,
  `யாகா ஸ்மார்ட் மார்ட்ல எல்லாமே பெஸ்ட் ரேட்!`,
  `இன்னைக்கே ஆர்டர் பண்ணி சேவ் பண்ணுங்க!`,
  `லிமிடெட் ஸ்டாக், வேகமா முடிஞ்சிடும்!`,
  `வாட்ஸ்அப் ${STORE_PHONE_SPEECH}-ல உடனே ஆர்டர் பண்ணுங்க!`,
];

/** Cycles distinct fill lines until the word budget is reached. */
export function extendReelVoiceScript(script: string, durationSec?: number): string {
  const base = String(script || "").trim();
  if (!base) return base;
  const budget = reelVoiceWordBudget(durationSec);
  if (countSpokenWords(base) >= budget) return base;
  let out = base;
  for (let pass = 0; pass < 10 && countSpokenWords(out) < budget; pass++) {
    for (const line of REEL_VOICE_FILL_LINES) {
      if (countSpokenWords(out) >= budget) break;
      out = `${out} ${line}`;
    }
  }
  return out;
}


export function countSpokenWords(script: string): number {
  return String(script || "")
    .replace(/[।,.!?;:—–]/g, " ")
    .split(/\s+/)
    .filter((w) => w.replace(/[^\w\u0B80-\u0BFF]/g, "").length > 0).length;
}

/**
 * True when the script is long enough to fill the reel without dead air.
 * Guards against the original defect where a 20s script was voiced over a 31s
 * reel, leaving ~11s of silence at the tail.
 */
export function isReelVoiceScriptLongEnough(
  script: string,
  durationSec?: number
): boolean {
  const budget = reelVoiceWordBudget(durationSec);
  const words = countSpokenWords(script);
  const needed = Math.round(budget * REEL_VOICE_MIN_FILL_RATIO);
  return words >= needed;
}

/**
 * Pads a too-short script with the CTA urgency tail so the voice fills the
 * reel. Used only as a fallback when Gemini returns copy below the budget.
 */
export function padReelVoiceScript(script: string, durationSec?: number): string {
  const base = String(script || "").trim();
  if (!base) return base;
  if (isReelVoiceScriptLongEnough(base, durationSec)) return base;
  const budget = reelVoiceWordBudget(durationSec);
  const tails = [
    `ஸ்டாக் முடியறதுக்குள்ள ரெடி ஸ்டாக்கில் இருக்கு!`,
    `கேஷ் ஆன் டெலிவரி வசதி இருக்கு!`,
    `வாட்ஸ்அப் ${STORE_PHONE_SPEECH}-ல உடனே ஆர்டர் பண்ணுங்க!`,
  ];
  let out = base;
  // Cycle the CTA tails until the word budget is met. One pass through the
  // three tails only adds ~16 words, so a loop is required to actually fill a
  // 31s reel; capped to avoid pathological repeats.
  const maxPasses = 12;
  for (let pass = 0; pass < maxPasses; pass++) {
    if (countSpokenWords(out) >= budget) break;
    for (const tail of tails) {
      if (countSpokenWords(out) >= budget) break;
      out = `${out} ${tail}`;
    }
  }
  return out;
}

/**
 * Generates an energetic Tamil-English commercial voiceover script scaled to
 * the reel's real duration, tailored to today's featured products and direct
 * offer prices (omitting MRP).
 */
export async function generatePromoVoiceScript(
  hero: ScriptProductSummary,
  highlights: ScriptProductSummary[],
  dryRun = false,
  durationSec?: number
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  // Same dryRun gate bug as the Tamil generator: returning the thin fallback
  // whenever dryRun was set starved the script of real content.
  if (!apiKey) {
    return buildFallbackVoiceScript(hero, highlights);
  }

  const productLines = highlights
    .slice(0, 4)
    .map((item) => `${item.title}${item.price ? ` (Offer Rate Rs.${item.price})` : ""}`)
    .join("; ");

  const budget = reelVoiceWordBudget(durationSec);
  const reelSec = Number.isFinite(Number(durationSec)) && Number(durationSec) >= 10
    ? Number(durationSec)
    : 31;

  const prompt = [
    `Write a high-energy, punchy ${reelSec}-second Instagram Reels voiceover script of about ${budget} words (±10%) in natural spoken Tamil-English (Tanglish) for YAGA'S MART.`,
    `HARD LENGTH RULE: the spoken audio MUST fill ${reelSec} seconds and must never run under ${Math.round(reelSec * REEL_VOICE_MIN_FILL_RATIO)}s of speech. Do not write a short 20-second script — expand the copy instead.`,
    buildReelVoiceBeatScaffold(durationSec),
    "STRICT RULE 1: Do NOT mention 'MRP', 'original price', or any crossed-out price — state ONLY our direct selling/offer rate.",
    "STRICT RULE 2: Do NOT mention Sendurai or any town name. Start directly with an exciting hook like 'Inraiya viral offer miss pannidathinga!'",
    "STRICT RULE 3: Never invent a product or a price that is not given below.",
    "Tone: charismatic Tamil Reels host selling directly — describe what is visible in the product image accurately + limited stock urgency & Cash on Delivery.",
    `Hero: ${hero.title}${hero.price ? ` at Rs.${hero.price}` : ""}.`,
    hero.visualDetails ? `Visible Image Details: ${hero.visualDetails}.` : "",
    productLines ? `Extras: ${productLines}.` : "Single-product spotlight: mention NO other products.",
    `Call to action: WhatsApp ${STORE_PHONE_SPEECH}, website yagagroup.vercel.app.`,
    "Output ONLY the spoken lines, no emojis, no quotes, no stage directions.",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 1600,
          },
        }),
      }
    );
    if (!res.ok) return buildFallbackVoiceScript(hero, highlights);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const text = (data.candidates?.[0]?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text!)
      .join("")
      .trim();
    return text && text.length > 20 ? text : buildFallbackVoiceScript(hero, highlights);
  } catch {
    return buildFallbackVoiceScript(hero, highlights);
  }
}

/**
 * Calls Gemini 2.5 Flash TTS to synthesize 24kHz 16-bit mono PCM speech.
 * Returns null gracefully if GEMINI_API_KEY is missing, dryRun is set, or TTS fails.
 */
export async function synthesizeGeminiVoicePcm(
  script: string,
  voiceName: GeminiVoiceName = "Kore",
  dryRun = false,
  toneInstruction = "Speak with energetic, upbeat commercial Tamil-English promo energy:",
  timeoutMs = 20000
): Promise<Buffer | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (dryRun || !apiKey || !script.trim()) return null;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(
        apiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: `${toneInstruction}\n${script}`,
                },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        }),
      }
    );
    if (!res.ok) {
      console.warn(`[audio-mixer] Gemini TTS HTTP ${res.status} for voice ${voiceName}`);
      return null;
    }
    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ inlineData?: { data?: string } }> };
      }>;
    };
    const b64 = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)
      ?.inlineData?.data;
    if (!b64) {
      console.warn(`[audio-mixer] Gemini TTS returned empty audio for voice ${voiceName}`);
      return null;
    }
    return Buffer.from(b64, "base64");
  } catch (err) {
    console.warn(
      "[audio-mixer] Gemini TTS failed:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

/**
 * Wraps raw 24kHz mono 16-bit PCM speech into a playable data:audio/wav;base64 URI.
 */
export function encodeMonoPcmWavDataUri(pcm: Buffer, sampleRate = 24000): string {
  const hdr = Buffer.alloc(44);
  hdr.write("RIFF", 0);
  hdr.writeUInt32LE(36 + pcm.length, 4);
  hdr.write("WAVEfmt ", 8);
  hdr.writeUInt32LE(16, 16);
  hdr.writeUInt16LE(1, 20);
  hdr.writeUInt16LE(1, 22);
  hdr.writeUInt32LE(sampleRate, 24);
  hdr.writeUInt32LE(sampleRate * 2, 28);
  hdr.writeUInt16LE(2, 32);
  hdr.writeUInt16LE(16, 34);
  hdr.write("data", 36);
  hdr.writeUInt32LE(pcm.length, 40);
  return `data:audio/wav;base64,${Buffer.concat([hdr, pcm]).toString("base64")}`;
}

function splitSpeechChunks(text: string, maxLen = 155): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const segments = clean.split(/(?<=[.!?।,])\s+/);
  const chunks: string[] = [];
  let cur = "";
  for (const seg of segments) {
    if (cur && cur.length + 1 + seg.length > maxLen) {
      chunks.push(cur);
      cur = seg;
    } else if (!cur && seg.length > maxLen) {
      for (let i = 0; i < seg.length; i += maxLen) {
        chunks.push(seg.slice(i, i + maxLen));
      }
      cur = "";
    } else {
      cur = cur ? `${cur} ${seg}` : seg;
    }
  }
  if (cur) chunks.push(cur);
  return chunks.slice(0, 6);
}

const TAMIL_NATIVITY_REPLACEMENTS: Array<[RegExp, string]> = [
  [/https?:\/\/\S+/gi, " "],
  [/#[A-Za-z0-9_-]{4,}/g, " "],
  // Strip parenthetical English translations like "(WhatsApp API Bot)" so Tamil TTS never reads terms twice
  [/\s*\([A-Za-z][A-Za-z0-9\s&+.\-/':,]{1,}\)/g, " "],
  [/(\d)\s*[–-]\s*(\d)/g, "$1 முதல் $2 "],
  [/(\d+)\s*[- ]?(?:day|days)\b/gi, "$1 நாள்"],
  [/(\d+)\s*[- ]?(?:year|years|yr|yrs)\b/gi, "$1 வருஷம்"],
  [/[×x]\s*1\b/gi, " ஒரு பீஸ் "],
  [/[×x]\s*(\d+)/gi, " $1 பீஸ் "],
  [/\+91\s*/g, " 91 "],
  [/YAGA\s+DIGI\s*NEXUS/gi, "யாகா டிஜிநெக்ஸ்"],
  [/YAGA\s+DIGITAL\s+NEXUS/gi, "யாகா டிஜிட்டல் நெக்ஸஸ்"],
  [/YAGA\s+GOLD\s*(?:&|மற்றும்)\s*FASHION/gi, "யாகா கோல்டு அண்ட் ஃபேஷன்"],
  [/YAGA'?S\s*MART/gi, "யாகாஸ் மார்ட்"],
  [/YAGA\s+HOT\s+DEALS[- ]?லிருந்து/gi, "யாகா ஹாட் டீல்ஸ்ல இருந்து "],
  [/YAGA\s+HOT\s+DEALS/gi, "யாகா ஹாட் டீல்ஸ்"],
  [/YAGA\s+MOBILES/gi, "யாகா மொபைல்ஸ்"],
  [/YAGA\s+WHOLESALE/gi, "யாகா ஹோல்சேல்"],
  [/YAGA\s+GROUP/gi, "யாகா குரூப்"],
  [/\bYAGA\b/gi, "யாகா"],
  [/Cash\s+on\s+Delivery\s*\(COD\)/gi, "கேஷ் ஆன் டெலிவரி"],
  [/\bCOD\b/gi, "கேஷ் ஆன் டெலிவரி"],
  [/\bUPI\b/gi, "யூ பி ஐ"],
  [/\bGPay\b/gi, "ஜிபே"],
  [/\bWhatsApp\s+API\s+Bot\b/gi, "வாட்ஸ்அப் ஏபிஐ பாட்"],
  [/\bWhatsApp\s+Cloud\s*(?:API|Bot)\b/gi, "வாட்ஸ்அப் கிளவுட் பாட்"],
  [/\bWhatsApp\b/gi, "வாட்ஸ்அப்"],
  [/\bCloud\s+AI\b/gi, "கிளவுட் ஏஐ"],
  [/\bVoice\s+Notes?\b/gi, "வாய்ஸ் நோட்ஸ்"],
  [/\bVoice\s+Agents?\b/gi, "வாய்ஸ் ஏஜென்ட்"],
  [/\bGoogle\s+Business\s+Profile\b/gi, "கூகுள் பிசினஸ் புரொஃபைல்"],
  [/\bGoogle\s+Ads\b/gi, "கூகுள் ஆட்ஸ்"],
  [/\bMeta\s+Ads\b/gi, "மெட்டா ஆட்ஸ்"],
  [/\bInstagram\b/gi, "இன்ஸ்டாகிராம்"],
  [/\bFacebook\b/gi, "ஃபேஸ்புக்"],
  [/\bYouTube\s*Shorts?\b/gi, "யூடியூப் ஷார்ட்ஸ்"],
  [/\bYouTube\b/gi, "யூடியூப்"],
  [/\bAuto[-\s]?Post(?:ing)?\b/gi, "ஆட்டோ போஸ்ட்"],
  [/\bAuto[-\s]?Pilot\b/gi, "ஆட்டோ பைலட்"],
  [/\bAuto[-\s]?DM\b/gi, "ஆட்டோ டிஎம்"],
  [/\bDashboard\b/gi, "டாஷ்போர்டு"],
  [/\bPortfolio\b/gi, "போர்ட்ஃபோலியோ"],
  [/\bCorporate\b/gi, "கார்ப்பரேட்"],
  [/\bEnterprise\b/gi, "என்டர்பிரைஸ்"],
  [/\bStarter\b/gi, "ஸ்டார்ட்டர்"],
  [/\bPremium\b/gi, "பிரீமியம்"],
  [/\bCatalog(?:ue)?\b/gi, "கேட்டலாக்"],
  [/\bManagement\b/gi, "மேனேஜ்மென்ட்"],
  [/\bTracking\b/gi, "ட்ராக்கிங்"],
  [/\bPixel\b/gi, "பிக்சல்"],
  [/\bService\b/gi, "சர்வீஸ்"],
  [/\bSupport\b/gi, "சப்போர்ட்"],
  [/\bSetup\b/gi, "செட்டப்"],
  [/\bDemo\b/gi, "டெமோ"],
  [/\bLive\b/gi, "லைவ்"],
  [/\bLead(?:s)?\b/gi, "லீட்ஸ்"],
  [/\bPromo\b/gi, "புரொமோ"],
  [/\bPoster(?:s)?\b/gi, "போஸ்டர்"],
  [/\bBusiness\b/gi, "பிசினஸ்"],
  [/\bOwner\b/gi, "ஓனர்"],
  [/\bBot\b/gi, "பாட்"],
  [/\bAPI\b/g, "ஏபிஐ"],
  [/\bSEO\b/g, "எஸ்ஈஓ"],
  [/\bCAPI\b/g, "கேப்பி"],
  [/\bCRM\b/g, "சிஆர்எம்"],
  [/\bB2B\b/gi, "பி டூ பி"],
  [/\bD2C\b/gi, "டி டூ சி"],
  [/\bOTP\b/g, "ஓடிபி"],
  [/\bAI\b/g, "ஏஐ"],
  [/\bDM\b/g, "டிஎம்"],
  [/\bFree\s+(?:Delivery|Shipping)\b/gi, "ஃப்ரீ டெலிவரி"],
  [/\bAI\s+Promotional\s+Video\b/gi, "ஏஐ புரொமோஷனல் வீடியோ"],
  [/\b30s\s*Reel\b/gi, "முப்பது செகண்ட் ரீல்"],
  [/\bAI\s+Reels?\b/gi, "ஏஐ ரீல்ஸ்"],
  [/\bReels?\b/gi, "ரீல்ஸ்"],
  [/\bSocial\s+Media\s+Content\s+Package\b/gi, "சோஷியல் மீடியா பேக்கேஜ்"],
  [/\bPremium\s+Social\s+Media\s+Package\b/gi, "பிரீமியம் சோஷியல் மீடியா பேக்கேஜ்"],
  [/\bCompany\s+Website\s+Development\b/gi, "கம்பெனி வெப்சைட் டெவலப்மெண்ட்"],
  [/\bE-?commerce\s+Online\s+Store\b/gi, "ஈ-காமர்ஸ் ஆன்லைன் ஸ்டோர்"],
  [/\bMeta\s*(?:\/|&|and|மற்றும்)?\s*Google\s+Ads\b/gi, "மெட்டா மற்றும் கூகுள் ஆட்ஸ்"],
  [/\bSmart\s+Gadgets\b/gi, "ஸ்மார்ட் கேட்ஜெட்ஸ்"],
  [/\bLED\s+Decor\b/gi, "எல்ஈடி டெகார்"],
  [/\bFashion\s+Jewellery\b/gi, "ஃபேஷன் நகைகள்"],
  [/\bJewellery\b/gi, "நகைகள்"],
  [/\bAudio\s+Kit\b/gi, "ஆடியோ கிட்"],
  [/\bCar\s+Kit\b/gi, "கார் கிட்"],
  [/\bPower\s+Kit\b/gi, "பவர் கிட்"],
  [/\bPower\s*Bank\b/gi, "பவர் பேங்க்"],
  [/\bSmart\s*watch\b/gi, "ஸ்மார்ட்வாட்ச்"],
  [/\bWireless\b/gi, "வயர்லெஸ்"],
  [/\bEarbuds\b/gi, "இயர்பட்ஸ்"],
  [/\bNeckband\b/gi, "நெக்பேண்ட்"],
  [/\bBluetooth\b/gi, "ப்ளூடூத்"],
  [/\bCharger\b/gi, "சார்ஜர்"],
  [/\bSpeaker\b/gi, "ஸ்பீக்கர்"],
  [/\bShowpiece\b/gi, "ஷோபீஸ்"],
  [/\bPhoto\s+frame\b/gi, "ஃபோட்டோ ஃபிரேம்"],
  [/\bLED\b/g, "எல்ஈடி"],
  [/\bTWS\b/g, "டி டபுள்யூ எஸ்"],
  [/\bANC\b/g, "ஏ என் சி"],
  [/\bPro\b/g, "புரோ"],
  [/\bConfirm\b/gi, "கன்ஃபார்ம்"],
  [/\bWholesale\b/gi, "ஹோல்சேல்"],
  [/\bWebsite\b/gi, "வெப்சைட்"],
  [/\bOffer\s*Price\b/gi, "ஆஃபர் விலை"],
  [/\bOffer\b/gi, "ஆஃபர்"],
  [/\bMRP\b/gi, "எம்ஆர்பி"],
  [/\bMOQ\b/gi, "மினிமம் ஆர்டர் அளவு"],
  [/\bWarranty\b/gi, "வாரண்டி"],
  [/\bReturn\b/gi, "ரிட்டர்ன்"],
  [/\bCombo\b/gi, "காம்போ"],
  [/\bDiscount\b/gi, "டிஸ்கவுண்ட்"],
  [/\bStock\b/gi, "ஸ்டாக்"],
  [/\bOriginal\b/gi, "ஒரிஜினல்"],
  [/\bQuality\b/gi, "குவாலிட்டி"],
  [/\bDelivery\b/gi, "டெலிவரி"],
  [/\bMobiles?\b/gi, "மொபைல்"],
  [/\bPackage\b/gi, "பேக்கேஜ்"],
  [/\bOrder\b/gi, "ஆர்டர்"],
  [/\bItem\b/gi, "பொருள்"],
  [/\bzero-risk\b/gi, "பயமில்லாத"],
  [/\s*&\s*/g, " மற்றும் "],
  [/\s*\/\s*/g, ", "],
  [/[—–|·]/g, ", "],
  [/['"()•*👇🎙️📞🔥✨📦🛒📲🛑🎉]/gu, " "],
  [/\s+,/g, ","],
  [/,{2,}/g, ","],
  [/\s+/g, " "],
];

function convertToNativeTamilSpeechText(
  raw: string,
  options: { skipRemainingEnglish?: boolean } = {}
): string {
  let out = String(raw || "")
    .replace(/₹\s*([\d,]+)/g, (_, n: string) => `${n.replace(/,/g, "")} ரூபாய் `)
    .replace(/\bRs\.?\s*([\d,]+)/gi, (_, n: string) => `${n.replace(/,/g, "")} ரூபாய் `);
  for (const [pattern, replacement] of TAMIL_NATIVITY_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  if (options.skipRemainingEnglish) {
    // Skip any residual standalone English words so Tamil voice never reads English text in Tamil mode
    out = out
      .replace(/[A-Za-z][A-Za-z0-9.\-_'’]*\b/g, " ")
      .replace(/\s+,/g, ",")
      .replace(/\s+/g, " ");
  }
  return out.trim();
}

function normalizeTamilSpeechText(
  raw: string,
  options: { skipRemainingEnglish?: boolean } = {}
): string {
  return convertToNativeTamilSpeechText(raw, options);
}

function splitBilingualSpeechSegments(
  normalized: string
): Array<{ lang: "ta" | "en-IN"; text: string }> {
  const rawTokens = normalized.split(
    /([A-Za-z0-9][A-Za-z0-9&+.\- ]*[A-Za-z0-9]|[A-Za-z0-9]+)/
  );
  const segs: Array<{ lang: "ta" | "en-IN"; text: string }> = [];

  for (const tok of rawTokens) {
    const t = tok.trim();
    if (!t) continue;
    const isLatinWithLetters = /^[A-Za-z0-9\s&+.\-]+$/.test(t) && /[A-Za-z]/.test(t);
    const lang: "ta" | "en-IN" = isLatinWithLetters ? "en-IN" : "ta";
    const last = segs[segs.length - 1];
    if (last && last.lang === lang && last.text.length + 1 + t.length <= 150) {
      last.text = `${last.text} ${t}`;
    } else if (t.length > 150) {
      for (const chunk of splitSpeechChunks(t, 150)) {
        segs.push({ lang, text: chunk });
      }
    } else {
      segs.push({ lang, text: t });
    }
  }
  return segs.slice(0, 10);
}

/**
 * Converts currency, quantities, brand/product English terms, and symbols into
 * pure spoken Tamil Nadu phonetic script for authentic native Tamil pronunciation.
 */
function prepareNativeTamilNeuralText(
  raw: string,
  options: { skipRemainingEnglish?: boolean } = {}
): string {
  return convertToNativeTamilSpeechText(raw, options);
}

let cachedGcpTtsToken: { accessToken: string; expiresAt: number } | null = null;

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function loadGcpServiceAccountFromEnv(): ServiceAccountCreds | null {
  const raw =
    process.env.GOOGLE_CLOUD_TTS_SERVICE_ACCOUNT_JSON?.trim() ||
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() ||
    process.env.GCP_SERVICE_ACCOUNT_JSON?.trim() ||
    "";
  if (raw) {
    try {
      const jsonStr = raw.startsWith("{")
        ? raw
        : Buffer.from(raw, "base64").toString("utf8");
      const parsed = JSON.parse(jsonStr) as Partial<ServiceAccountCreds>;
      if (parsed.client_email && parsed.private_key) {
        return {
          client_email: parsed.client_email,
          private_key: parsed.private_key.replace(/\\n/g, "\n"),
          token_uri: parsed.token_uri || "https://oauth2.googleapis.com/token",
        };
      }
    } catch {
      console.warn("[audio-mixer] Invalid GCP Service Account JSON in env.");
    }
  }
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || "";
  const pk = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim() || "";
  if (email && pk) {
    return {
      client_email: email,
      private_key: pk.replace(/\\n/g, "\n"),
      token_uri: "https://oauth2.googleapis.com/token",
    };
  }
  return null;
}

async function resolveGoogleCloudTtsBearer(): Promise<string | null> {
  const direct = process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN?.trim();
  if (direct) return direct;

  if (cachedGcpTtsToken && cachedGcpTtsToken.expiresAt - Date.now() > 60_000) {
    return cachedGcpTtsToken.accessToken;
  }

  const creds = loadGcpServiceAccountFromEnv();
  if (!creds) return null;

  try {
    const nowSec = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
    const tokenUri = creds.token_uri || "https://oauth2.googleapis.com/token";
    const claim = Buffer.from(
      JSON.stringify({
        iss: creds.client_email,
        scope: "https://www.googleapis.com/auth/cloud-platform",
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      })
    ).toString("base64url");
    const signingInput = `${header}.${claim}`;
    const signature = crypto
      .createSign("RSA-SHA256")
      .update(signingInput)
      .sign(creds.private_key, "base64url");
    const jwt = `${signingInput}.${signature}`;

    const res = await fetch(tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(6000),
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: jwt,
      }),
    });
    if (!res.ok) {
      console.warn(`[audio-mixer] GCP OAuth token HTTP ${res.status}`);
      return null;
    }
    const data = (await res.json()) as { access_token?: string; expires_in?: number };
    if (!data.access_token) return null;
    cachedGcpTtsToken = {
      accessToken: data.access_token,
      expiresAt: Date.now() + (Number(data.expires_in) || 3500) * 1000,
    };
    return data.access_token;
  } catch (err) {
    console.warn(
      "[audio-mixer] GCP Service Account token exchange failed:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

/**
 * Synthesizes natural native Tamil Nadu MP3 speech using Google Cloud
 * Text-to-Speech `Chirp 3: HD` (`ta-IN-Chirp3-HD-*`, 1M chars/month free tier).
 */
async function synthesizeGoogleChirp3Audio(
  text: string,
  options: {
    voiceName?: string;
    speakingRate?: number;
    timeoutMs?: number;
    audioEncoding?: "MP3" | "LINEAR16";
    sampleRateHertz?: number;
    skipRemainingEnglish?: boolean;
  } = {}
): Promise<Buffer | null> {
  const spoken = prepareNativeTamilNeuralText(text, {
    skipRemainingEnglish: options.skipRemainingEnglish,
  });
  if (!spoken) return null;

  const voiceName =
    options.voiceName ||
    process.env.GOOGLE_CHIRP3_TAMIL_VOICE?.trim() ||
    "ta-IN-Chirp3-HD-Aoede";
  const envRate = Number(process.env.GOOGLE_CHIRP3_SPEAKING_RATE);
  const speakingRate = Math.min(
    2.0,
    Math.max(0.75, Number.isFinite(envRate) && envRate > 0 ? envRate : options.speakingRate ?? 1.08)
  );
  const encoding = options.audioEncoding === "LINEAR16" ? "LINEAR16" : "MP3";

  const bearer = await resolveGoogleCloudTtsBearer();
  if (!bearer) {
    // Worker relay: if running in GitHub Actions without GCP JSON secret, delegate Chirp 3 HD to Vercel
    const dbSecret = process.env.FIREBASE_DB_SECRET?.trim();
    const siteOrigin = (
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://yagagroup.vercel.app"
    ).replace(/\/$/, "");
    if (
      dbSecret &&
      process.env.VERCEL !== "1" &&
      !process.env.GOOGLE_CLOUD_TTS_ACCESS_TOKEN &&
      encoding === "MP3"
    ) {
      try {
        const workerKey = crypto
          .createHash("sha256")
          .update(`${dbSecret}:yaga-tts-relay`)
          .digest("hex");
        const relayRes = await fetch(`${siteOrigin}/api/social/cron/daily-reels?stage=synthesize-voice`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-yaga-worker-key": workerKey,
          },
          signal: AbortSignal.timeout(options.timeoutMs ?? 12000),
          body: JSON.stringify({
            stage: "synthesize-voice",
            text: spoken,
            voiceName,
            speakingRate,
          }),
        });
        if (relayRes.ok) {
          const relayJson = (await relayRes.json().catch(() => null)) as {
            ok?: boolean;
            mp3Base64?: string;
          } | null;
          if (relayJson?.ok && relayJson.mp3Base64) {
            const buf = Buffer.from(relayJson.mp3Base64, "base64");
            if (buf.length > 0) return buf;
          }
        }
      } catch {
        // continue to fallback providers cleanly
      }
    }
    return null;
  }
  const audioConfig: {
    audioEncoding: "MP3" | "LINEAR16";
    speakingRate: number;
    sampleRateHertz?: number;
  } = {
    audioEncoding: encoding,
    speakingRate,
  };
  if (options.sampleRateHertz) {
    audioConfig.sampleRateHertz = options.sampleRateHertz;
  }

  try {
    const res = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${bearer}`,
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
      body: JSON.stringify({
        input: { text: spoken },
        voice: {
          languageCode: "ta-IN",
          name: voiceName,
        },
        audioConfig,
      }),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      console.warn(`[audio-mixer] Google Chirp3 HD HTTP ${res.status}: ${errTxt.slice(0, 180)}`);
      return null;
    }
    const data = (await res.json()) as { audioContent?: string };
    if (!data.audioContent) return null;
    const buf = Buffer.from(data.audioContent, "base64");
    if (!buf.length) return null;

    if (encoding === "LINEAR16" && buf.subarray(0, 4).toString("ascii") !== "RIFF") {
      const sr = options.sampleRateHertz || 8000;
      const hdr = Buffer.alloc(44);
      hdr.write("RIFF", 0);
      hdr.writeUInt32LE(36 + buf.length, 4);
      hdr.write("WAVEfmt ", 8);
      hdr.writeUInt32LE(16, 16);
      hdr.writeUInt16LE(1, 20);
      hdr.writeUInt16LE(1, 22);
      hdr.writeUInt32LE(sr, 24);
      hdr.writeUInt32LE(sr * 2, 28);
      hdr.writeUInt16LE(2, 32);
      hdr.writeUInt16LE(16, 34);
      hdr.write("data", 36);
      hdr.writeUInt32LE(buf.length, 40);
      return Buffer.concat([hdr, buf]);
    }
    return buf;
  } catch (err) {
    console.warn(
      "[audio-mixer] Google Chirp3 HD request failed:",
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

export async function synthesizeGoogleChirp3TamilMp3(
  text: string,
  options: {
    voiceName?: string;
    speakingRate?: number;
    timeoutMs?: number;
    skipRemainingEnglish?: boolean;
  } = {}
): Promise<Buffer | null> {
  return synthesizeGoogleChirp3Audio(text, { ...options, audioEncoding: "MP3" });
}

/**
 * Generates Exotel-compliant 8kHz 16-bit Mono WAV audio using Google Cloud Chirp 3 HD.
 */
export async function synthesizeGoogleChirp3TelephonyWav8k(
  text: string,
  options: { voiceName?: string; speakingRate?: number; timeoutMs?: number } = {}
): Promise<Buffer | null> {
  return synthesizeGoogleChirp3Audio(text, {
    ...options,
    audioEncoding: "LINEAR16",
    sampleRateHertz: 8000,
  });
}

/**
 * Synthesizes fast, authentic Chennai/Tamil Nadu neural MP3 audio via Microsoft
 * Azure/Edge Tamil voices (`ta-IN-PallaviNeural` / `ta-IN-ValluvarNeural`) at `₹0`.
 */
export async function synthesizeEdgeNeuralTamilMp3(
  text: string,
  voice: TamilNeuralVoiceName = "ta-IN-PallaviNeural",
  rate = "+28%",
  timeoutMs = 8500,
  skipRemainingEnglish = false
): Promise<Buffer | null> {
  const spoken = prepareNativeTamilNeuralText(text, { skipRemainingEnglish });
  if (!spoken) return null;

  const safeRate = /^[+-]?\d{1,2}%$/.test(rate) ? rate : "+28%";
  const safeVoice: TamilNeuralVoiceName =
    voice === "ta-IN-ValluvarNeural" ? "ta-IN-ValluvarNeural" : "ta-IN-PallaviNeural";

  let closeTts = () => {};
  try {
    const { MsEdgeTTS, OUTPUT_FORMAT } = await import("msedge-tts");
    const instance = new MsEdgeTTS();
    closeTts = () => instance.close();
    await Promise.race([
      instance.setMetadata(safeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Edge TTS metadata timeout")), timeoutMs)
      ),
    ]);

    return await new Promise<Buffer | null>((resolve) => {
      const chunks: Buffer[] = [];
      let done = false;
      const finish = (buf: Buffer | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try {
          closeTts();
        } catch {
          // ignore close errors
        }
        resolve(buf);
      };

      const timer = setTimeout(() => finish(null), timeoutMs);
      const { audioStream } = instance.toStream(spoken, { rate: safeRate });
      audioStream.on("data", (c: Buffer) => {
        if (Buffer.isBuffer(c) && c.length > 0) chunks.push(c);
      });
      audioStream.on("end", () => {
        const merged = chunks.length > 0 ? Buffer.concat(chunks) : null;
        finish(merged && merged.length > 0 ? merged : null);
      });
      audioStream.on("error", () => finish(null));
    });
  } catch (err) {
    console.warn(
      "[audio-mixer] Edge Neural Tamil TTS failed:",
      err instanceof Error ? err.message : String(err)
    );
    try {
      closeTts();
    } catch {
      // ignore
    }
    return null;
  }
}

/**
 * Generates fast conversational Tamil + Indian-English audio.
 * Priority:
 *  1. Google Cloud `Chirp 3: HD` (`ta-IN-Chirp3-HD-*`, 1M chars/month free)
 *  2. Native Tamil Neural TTS (`ta-IN-PallaviNeural` / `ta-IN-ValluvarNeural` at +28% speed)
 *  3. Optional Gemini studio TTS if `VOICE_USE_GEMINI_TTS === "true"`
 *  4. Bilingual `translate_tts` (`ta` + `en-IN`) fallback
 */
export async function synthesizeFastTamilSpeechDataUri(
  text: string,
  options: {
    voice?: TamilNeuralVoiceName;
    rate?: string;
    speakingRate?: number;
    timeoutMs?: number;
    skipRemainingEnglish?: boolean;
  } = {}
): Promise<{
  audioUri: string | null;
  engine: "google_chirp3_hd" | "edge_neural" | "gemini_tts" | "translate_tts" | "none";
}> {
  const clean = String(text || "").trim();
  if (!clean) return { audioUri: null, engine: "none" };

  const chirpVoice =
    options.voice === "ta-IN-ValluvarNeural"
      ? "ta-IN-Chirp3-HD-Fenrir"
      : process.env.GOOGLE_CHIRP3_TAMIL_VOICE?.trim() || "ta-IN-Chirp3-HD-Aoede";
  const chirpBuf = await synthesizeGoogleChirp3TamilMp3(clean, {
    voiceName: chirpVoice,
    speakingRate: options.speakingRate ?? 1.08,
    timeoutMs: options.timeoutMs ?? 8000,
    skipRemainingEnglish: options.skipRemainingEnglish,
  });
  if (chirpBuf) {
    return {
      audioUri: `data:audio/mpeg;base64,${chirpBuf.toString("base64")}`,
      engine: "google_chirp3_hd",
    };
  }

  const neuralBuf = await synthesizeEdgeNeuralTamilMp3(
    clean,
    options.voice || "ta-IN-PallaviNeural",
    options.rate || "+18%",
    8500,
    Boolean(options.skipRemainingEnglish)
  );
  if (neuralBuf) {
    return {
      audioUri: `data:audio/mpeg;base64,${neuralBuf.toString("base64")}`,
      engine: "edge_neural",
    };
  }

  if (process.env.VOICE_USE_GEMINI_TTS === "true") {
    const pcm = await synthesizeGeminiVoicePcm(
      clean.slice(0, 420),
      "Kore",
      false,
      "Speak warmly at a natural brisk native Chennai Tamil phone pace:",
      7000
    );
    if (pcm && pcm.length > 0) {
      return { audioUri: encodeMonoPcmWavDataUri(pcm), engine: "gemini_tts" };
    }
  }

  const mp3Buf = await synthesizeWhatsAppTamilMp3Buffer(clean, { skipNeural: true });
  if (mp3Buf) {
    return {
      audioUri: `data:audio/mpeg;base64,${mp3Buf.toString("base64")}`,
      engine: "translate_tts",
    };
  }

  return { audioUri: null, engine: "none" };
}

/**
 * Generates native Tamil MP3 (`audio/mpeg`) speech bytes + engine metadata compatible
 * with Meta WhatsApp Cloud API `/media` uploads:
 * Google Cloud Chirp 3 HD -> Edge Neural (+28%) -> cleaned GTTS fallback.
 */
export async function synthesizeWhatsAppTamilMp3WithEngine(
  text: string,
  options: {
    voice?: TamilNeuralVoiceName;
    rate?: string;
    skipNeural?: boolean;
    speakingRate?: number;
    skipRemainingEnglish?: boolean;
  } = {}
): Promise<{
  buffer: Buffer | null;
  engine: "google_chirp3_hd" | "edge_neural" | "translate_tts" | "none";
}> {
  const clean = String(text || "").trim();
  if (!clean) return { buffer: null, engine: "none" };

  if (!options.skipNeural) {
    const chirpVoice =
      options.voice === "ta-IN-ValluvarNeural"
        ? "ta-IN-Chirp3-HD-Fenrir"
        : process.env.GOOGLE_CHIRP3_TAMIL_VOICE?.trim() || "ta-IN-Chirp3-HD-Aoede";
    const chirp = await synthesizeGoogleChirp3TamilMp3(clean, {
      voiceName: chirpVoice,
      speakingRate: options.speakingRate ?? 1.08,
      skipRemainingEnglish: options.skipRemainingEnglish,
    });
    if (chirp) return { buffer: chirp, engine: "google_chirp3_hd" };

    const neural = await synthesizeEdgeNeuralTamilMp3(
      clean,
      options.voice || "ta-IN-PallaviNeural",
      options.rate || "+18%",
      8500,
      Boolean(options.skipRemainingEnglish)
    );
    if (neural) return { buffer: neural, engine: "edge_neural" };
  }

  const normalized = normalizeTamilSpeechText(clean, {
    skipRemainingEnglish: options.skipRemainingEnglish,
  });
  if (!normalized) return { buffer: null, engine: "none" };

  try {
    const segments = splitBilingualSpeechSegments(normalized);
    const buffers = await Promise.all(
      segments.map(async (seg) => {
        const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=${seg.lang}&ttsspeed=1&q=${encodeURIComponent(
          seg.text
        )}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
        if (!res.ok) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        return buf.length > 0 ? buf : null;
      })
    );
    const valid = buffers.filter((b): b is NonNullable<typeof b> => Boolean(b));
    return valid.length > 0
      ? { buffer: Buffer.concat(valid), engine: "translate_tts" }
      : { buffer: null, engine: "none" };
  } catch (err) {
    console.warn(
      "[audio-mixer] WhatsApp Tamil MP3 synthesis failed:",
      err instanceof Error ? err.message : String(err)
    );
    return { buffer: null, engine: "none" };
  }
}

export async function synthesizeWhatsAppTamilMp3Buffer(
  text: string,
  options: { voice?: TamilNeuralVoiceName; rate?: string; skipNeural?: boolean } = {}
): Promise<Buffer | null> {
  const res = await synthesizeWhatsAppTamilMp3WithEngine(text, options);
  return res.buffer;
}

export interface ReelVoiceoverResult {
  buffer: Buffer;
  format: "pcm24k" | "mp3";
  dataUri: string;
  engine: "google_chirp3_hd" | "gemini_tts" | "edge_neural" | "translate_tts";
  spokenScript: string;
  voiceUsed?: string;
  voiceGender?: "male" | "female";
}

/**
 * Bulletproof Reels voiceover generator: tries crisp Google Cloud Chirp 3 HD Tamil
 * (Male/Female alternation supported), then Gemini 2.5 Flash TTS, then Chennai
 * Neural (`ta-IN-ValluvarNeural` / `ta-IN-PallaviNeural`), then Translate TTS.
 */
export async function synthesizeReelVoiceoverAudio(options: {
  script: string;
  tamilScript?: string;
  voiceName?: ReelVoiceName;
  dryRun?: boolean;
}): Promise<ReelVoiceoverResult | null> {
  if (options.dryRun) return null;
  const rawVoice = options.voiceName || "tamil_male";
  // Default alternation resolves to Tamil MALE (operator preference: the female
  // Chirp3 voice read too slowly/softly for the 6AM reel).
  const resolvedVoice: Exclude<ReelVoiceName, "auto_alternate"> =
    rawVoice === "auto_alternate" ? "tamil_male" : rawVoice;
  const tanglishScript = String(options.script || "").trim();
  const tamilScript = String(options.tamilScript || tanglishScript).trim();
  if (!tanglishScript && !tamilScript) return null;

  const male = isMaleReelVoice(resolvedVoice);
  const voiceGender: "male" | "female" = male ? "male" : "female";
  const chirpVoice = male ? "ta-IN-Chirp3-HD-Fenrir" : "ta-IN-Chirp3-HD-Aoede";
  const geminiVoice: GeminiVoiceName =
    resolvedVoice === "Kore" ||
    resolvedVoice === "Puck" ||
    resolvedVoice === "Aoede" ||
    resolvedVoice === "Fenrir"
      ? resolvedVoice
      : male
      ? "Fenrir"
      : "Aoede";
  const neuralVoice: TamilNeuralVoiceName = male
    ? "ta-IN-ValluvarNeural"
    : "ta-IN-PallaviNeural";

  // 1. Primary: Google Cloud Chirp 3 HD native Tamil (ultra-crisp energetic commercial pace)
  const chirpMp3 = await synthesizeGoogleChirp3TamilMp3(tamilScript || tanglishScript, {
    voiceName: chirpVoice,
    // Tuned against measured output: a real 86-97 word Gemini ad script lands
    // at 27.6-29.1s here, so the reel fills WITHOUT filler padding. At 1.24 the
    // same script stretched long and the padded fallback sounded like a drone.
    speakingRate: 1.40,
    timeoutMs: 12000,
  });
  if (chirpMp3 && chirpMp3.length > 0) {
    return {
      buffer: chirpMp3,
      format: "mp3",
      dataUri: `data:audio/mpeg;base64,${chirpMp3.toString("base64")}`,
      engine: "google_chirp3_hd",
      spokenScript: tamilScript || tanglishScript,
      voiceUsed: chirpVoice,
      voiceGender,
    };
  }

  // 2. Fallback: Gemini 2.5 Flash TTS (expressive Tamil commercial voice instead of slow robot)
  const geminiPcm = await synthesizeGeminiVoicePcm(
    tamilScript || tanglishScript,
    geminiVoice,
    false,
    `Speak fast, lively, and warmly like an authentic native Tamil Nadu ${male ? "male" : "female"} TV/Reels host with crisp Chennai pronunciation:`,
    12000
  );
  if (geminiPcm && geminiPcm.length > 0) {
    return {
      buffer: geminiPcm,
      format: "pcm24k",
      dataUri: encodeMonoPcmWavDataUri(geminiPcm, 24000),
      engine: "gemini_tts",
      spokenScript: tamilScript || tanglishScript,
      voiceUsed: geminiVoice,
      voiceGender,
    };
  }

  // 3. Fallback: Microsoft Azure Edge Neural Tamil (+24% energetic pace)
  const edgeMp3 = await synthesizeEdgeNeuralTamilMp3(
    tamilScript || tanglishScript,
    neuralVoice,
    "+24%",
    9500
  );
  if (edgeMp3 && edgeMp3.length > 0) {
    return {
      buffer: edgeMp3,
      format: "mp3",
      dataUri: `data:audio/mpeg;base64,${edgeMp3.toString("base64")}`,
      engine: "edge_neural",
      spokenScript: tamilScript || tanglishScript,
      voiceUsed: neuralVoice,
      voiceGender,
    };
  }

  const gttsMp3 = await synthesizeWhatsAppTamilMp3Buffer(tamilScript || tanglishScript, {
    skipNeural: true,
  });
  if (gttsMp3 && gttsMp3.length > 0) {
    return {
      buffer: gttsMp3,
      format: "mp3",
      dataUri: `data:audio/mpeg;base64,${gttsMp3.toString("base64")}`,
      engine: "translate_tts",
      spokenScript: tamilScript || tanglishScript,
      voiceUsed: "translate_tts",
      voiceGender,
    };
  }

  return null;
}

/** Result of a fitted synthesis, including how much of the reel is actually covered. */
export interface ReelVoiceoverFitResult {
  audio: ReelVoiceoverResult;
  measuredSec: number;
  reelSec: number;
  fillRatio: number;
  attempts: number;
  extended: boolean;
}

/** Cycles distinct fill lines until the script reaches a target word count. */
export function extendReelVoiceScriptToWords(
  script: string,
  targetWords: number
): string {
  const base = String(script || "").trim();
  if (!base) return base;
  const target = Math.max(countSpokenWords(base), Math.round(targetWords));
  let out = base;
  for (let pass = 0; pass < 12 && countSpokenWords(out) < target; pass++) {
    for (const line of REEL_VOICE_FILL_LINES) {
      if (countSpokenWords(out) >= target) break;
      out = `${out} ${line}`;
    }
  }
  return out;
}

/**
 * Shrinks a script to a word target at sentence boundaries, keeping the opening
 * hook and the closing CTA intact. Needed because the fitted loop can overshoot
 * (95 Gemini words measured 33.7s on a 31s reel) and extension alone can never
 * bring it back down.
 */
export function trimReelVoiceScriptToWords(script: string, targetWords: number): string {
  const base = String(script || "").trim();
  if (!base) return base;
  const target = Math.max(20, Math.round(targetWords));
  if (countSpokenWords(base) <= target) return base;

  const sentences = base.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length <= 2) {
    return base.split(/\s+/).slice(0, target).join(" ");
  }

  const head = sentences[0];
  const tail = sentences[sentences.length - 1];
  let middle = sentences.slice(1, -1);
  while (
    middle.length > 0 &&
    countSpokenWords([head, ...middle, tail].join(" ")) > target
  ) {
    middle = middle.slice(0, -1);
  }

  const out = [head, ...middle, tail].join(" ");
  return countSpokenWords(out) > target
    ? out.split(/\s+/).slice(0, target).join(" ")
    : out;
}

/**
 * Synthesizes the voiceover, then MEASURES the produced audio and extends the
 * script until speech covers the reel. This is the fix for voice stopping at
 * ~16s of a 31s reel: word-count estimates are unreliable across TTS engines,
 * so the only trustworthy signal is the decoded duration of the returned buffer.
 */
export async function synthesizeReelVoiceoverFitted(options: {
  script: string;
  tamilScript?: string;
  voiceName?: ReelVoiceName;
  durationSec?: number;
  dryRun?: boolean;
  minFillRatio?: number;
  maxAttempts?: number;
}): Promise<ReelVoiceoverFitResult | null> {
  const reelSec =
    Number.isFinite(Number(options.durationSec)) && Number(options.durationSec) >= 10
      ? Number(options.durationSec)
      : 31;
  const minFill = Number(options.minFillRatio) || REEL_VOICE_MIN_FILL_RATIO;
  const maxAttempts = Math.max(1, Math.min(4, Number(options.maxAttempts) || 3));
  const targetSec = reelSec * minFill;

  const baseScript = String(options.script || "").trim();
  const baseTamilRaw = String(options.tamilScript || baseScript).trim();
  const targetStartWords = Math.round(reelVoiceWordBudget(reelSec) * 0.92);
  let script =
    countSpokenWords(baseScript) < targetStartWords
      ? extendReelVoiceScriptToWords(baseScript, targetStartWords)
      : baseScript;
  let tamilScript =
    countSpokenWords(baseTamilRaw) < targetStartWords
      ? extendReelVoiceScriptToWords(baseTamilRaw, targetStartWords)
      : baseTamilRaw;
  let best: ReelVoiceoverFitResult | null = null;
  let extended = tamilScript !== baseTamilRaw || script !== baseScript;

  // Score prefers audio that covers the reel without overrunning it; a 50s
  // track on a 31s reel is as wrong as a 16s one.
  const score = (result: ReelVoiceoverFitResult) => {
    const over = result.measuredSec - result.reelSec;
    if (over > 0) return 1000 + over; // overrun: always worse than any fit
    if (result.measuredSec >= targetSec) return result.reelSec - result.measuredSec;
    return 2000 + (targetSec - result.measuredSec); // underfill: worst
  };

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const audio = await synthesizeReelVoiceoverAudio({
      script,
      tamilScript,
      voiceName: options.voiceName,
      dryRun: options.dryRun,
    });
    if (!audio) return best;

    const measuredSec = voiceBufferDurationSec(audio.buffer, audio.format);
    const result: ReelVoiceoverFitResult = {
      audio,
      measuredSec,
      reelSec,
      fillRatio: reelSec > 0 ? measuredSec / reelSec : 0,
      attempts: attempt,
      extended,
    };
    if (!best || score(result) < score(best)) best = result;
    if (measuredSec >= targetSec && measuredSec <= reelSec) return best;

    // Retarget by OBSERVED pace against the script actually spoken (`tamilScript` when present),
    // trimming or extending from the current string rather than snapping back to short base text.
    const activeSpoken = tamilScript || script;
    const wordsNow = countSpokenWords(activeSpoken);
    if (wordsNow > 0 && measuredSec > 0 && attempt < maxAttempts) {
      const scaled = Math.round((wordsNow * targetSec) / measuredSec);
      const minFloorWords = Math.min(wordsNow, Math.max(25, countSpokenWords(baseTamilRaw) + 5));
      if (measuredSec > reelSec) {
        const nextWords = Math.max(minFloorWords, Math.min(scaled, wordsNow - 2));
        script = trimReelVoiceScriptToWords(script || activeSpoken, nextWords);
        tamilScript = trimReelVoiceScriptToWords(tamilScript || activeSpoken, nextWords);
      } else {
        const nextWords = Math.max(wordsNow + 6, Math.min(scaled, wordsNow * 3));
        script = extendReelVoiceScriptToWords(script || activeSpoken, nextWords);
        tamilScript = extendReelVoiceScriptToWords(tamilScript || activeSpoken, nextWords);
      }
      extended = true;
    }
  }

  return best;
}

export interface MasterAudioMixInput {
  durationSec: number;
  style?: ReelAudioStyle;
  voicePcm?: Buffer | null;
  cutTimesSec?: number[];
  voiceOnly?: boolean;
}

/**
 * Renders a stereo 24kHz WAV master audio track combining background music
 * (Tamil Folk-Bass Kuthu, Flash-SFX Drop, or Commercial Pop), cut-synced air
 * whooshes & sub-bass booms, and side-chain ducked Gemini AI voiceover.
 */
export function mixMasterReelAudioWav(input: MasterAudioMixInput): {
  wavDataUri: string;
  durationSec: number;
  bytes: number;
  hasVoice: boolean;
} {
  const sr = 24000;
  const dur = Math.max(30, Math.min(45, input.durationSec));
  const total = Math.floor(sr * dur);
  const pcmOut = Buffer.alloc(total * 4);
  const style = input.style || "tamil_kuthu";
  const cutTimes =
    input.cutTimesSec && input.cutTimesSec.length > 0
      ? input.cutTimesSec
      : Array.from({ length: Math.floor(dur / 2.1) }, (_, k) => k * 2.1);

  const bpm = style === "pop_groove" ? 114 : style === "flash_sfx" ? 128 : 132;
  const beatSec = 60 / bpm;
  const stepSec = beatSec / 2;

  const melody =
    style === "tamil_kuthu"
      ? [523.25, 587.33, 659.25, 783.99, 880.0, 783.99, 659.25, 587.33]
      : style === "flash_sfx"
      ? [261.63, 392.0, 311.13, 466.16, 392.0, 523.25, 349.23, 392.0]
      : [261.63, 329.63, 392.0, 523.25, 440.0, 392.0, 329.63, 293.66];

  let noiseState = 2026;
  let lpPrev = 0;
  let hpPrev = 0;
  let lastNoise = 0;
  const whiteNoise = () => {
    noiseState = (noiseState * 1664525 + 1013904223) >>> 0;
    return (noiseState / 0xffffffff) * 2 - 1;
  };

  const voicePcm = input.voicePcm;
  const voiceSamplesCount = voicePcm ? Math.floor(voicePcm.length / 2) : 0;
  const hasVoice = voiceSamplesCount > sr; // at least 1s of speech
  const voiceStartSample = Math.floor(0.9 * sr);
  let voiceGain = 1.45;
  if (hasVoice && voicePcm) {
    let sumSq = 0;
    let voicePeak = 0;
    for (let k = 0; k < voiceSamplesCount; k++) {
      const s = voicePcm.readInt16LE(k * 2) / 32768;
      const abs = Math.abs(s);
      if (abs > voicePeak) voicePeak = abs;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, voiceSamplesCount));
    const rmsTarget = rms > 0.01 ? 0.3 / rms : 1.5;
    const peakCap = voicePeak > 0.05 ? 0.92 / voicePeak : 2.5;
    voiceGain = Math.min(3.2, Math.max(1.25, Math.min(rmsTarget, peakCap)));
  }
  let envFollow = 0;

  for (let i = 0; i < total; i++) {
    const t = i / sr;
    const n = whiteNoise();
    hpPrev = 0.88 * (hpPrev + n - lastNoise);
    lastNoise = n;

    const sixteenth = t % (beatSec / 4);
    const stepIdx = Math.floor(t / (beatSec / 4));
    const beatPos = t % beatSec;

    // Kick
    const kickF = 44 + 140 * Math.exp(-beatPos * 40);
    const kick =
      (style === "pop_groove" ? 0.28 : 0.38) *
      Math.exp(-beatPos * 12) *
      Math.sin(2 * Math.PI * kickF * beatPos);

    // Folk / Percussive hit
    const dappuHit = [0, 2, 3, 5, 6, 8, 10, 11, 13, 14].includes(stepIdx % 16);
    const dappuFreq = (stepIdx % 4 === 0 ? 115 : 165) + 115 * Math.exp(-sixteenth * 45);
    const perc = dappuHit
      ? 0.28 * Math.exp(-sixteenth * 22) * Math.sin(2 * Math.PI * dappuFreq * sixteenth) +
        0.12 * Math.exp(-sixteenth * 55) * hpPrev
      : 0;

    // Lead instrument
    const mIdx = Math.floor(t / stepSec) % melody.length;
    const mTime = t % stepSec;
    const vibrato = style === "tamil_kuthu" ? 1 + 0.008 * Math.sin(2 * Math.PI * 6.5 * t) : 1;
    const f = melody[mIdx] * vibrato;
    const leadEnv = Math.min(1, mTime / 0.018) * Math.exp(-mTime * 3.8);
    const lead =
      0.22 *
      leadEnv *
      Math.tanh(
        1.6 * (0.65 * Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(3 * Math.PI * f * t))
      );

    // Drone / sub bass
    const bass =
      0.15 * (Math.sin(2 * Math.PI * 65.41 * t) + 0.5 * Math.sin(2 * Math.PI * 98.0 * t));

    // Cut-synced VFX SFX (air whoosh riser + sub-bass boom)
    let sfx = 0;
    for (const ct of cutTimes) {
      const dt = t - ct;
      if (dt >= -0.25 && dt < 0.02) {
        const p = (dt + 0.25) / 0.27;
        lpPrev = lpPrev + (0.06 + 0.45 * p) * (n - lpPrev);
        sfx += 0.27 * Math.pow(p, 1.5) * lpPrev;
      }
      if (dt >= 0 && dt < 0.35) {
        const boomF = 40 + 90 * Math.exp(-dt * 24);
        sfx +=
          0.35 * Math.exp(-dt * 9) * Math.sin(2 * Math.PI * boomF * dt) +
          0.11 * Math.exp(-dt * 42) * hpPrev;
      }
    }

    let voiceSample = 0;
    if (hasVoice && voicePcm) {
      const vIdx = i - voiceStartSample;
      if (vIdx >= 0 && vIdx < voiceSamplesCount) {
        voiceSample = (voicePcm.readInt16LE(vIdx * 2) / 32768) * voiceGain;
      }
    }

    const absV = Math.abs(voiceSample);
    envFollow =
      absV > envFollow ? envFollow * 0.78 + absV * 0.22 : envFollow * 0.996 + absV * 0.004;
    const speechActive = Math.min(1, envFollow * 4.5);
    const duck = hasVoice ? Math.max(0.65, 1 - speechActive * 0.35) : 1;
    const sfxDuck = hasVoice ? Math.max(0.45, 1 - speechActive * 0.55) : 1;

    const fade = Math.min(1, t / 0.08) * Math.min(1, (dur - t) / 0.6);
    const bed =
      input.voiceOnly && hasVoice
        ? sfx * 0.35 * sfxDuck
        : (kick + perc + lead + bass) * duck + sfx * 0.55 * sfxDuck;
    const musicGain = hasVoice ? (input.voiceOnly ? 1.0 : 0.15) : 0.72;
    const mixed = Math.tanh((bed * musicGain + voiceSample) * fade) * 0.94;
    const sampleInt = Math.round(Math.max(-1, Math.min(1, mixed)) * 32767);
    pcmOut.writeInt16LE(sampleInt, i * 4);
    pcmOut.writeInt16LE(sampleInt, i * 4 + 2);
  }

  const wavHdr = Buffer.alloc(44);
  wavHdr.write("RIFF", 0);
  wavHdr.writeUInt32LE(36 + pcmOut.length, 4);
  wavHdr.write("WAVEfmt ", 8);
  wavHdr.writeUInt32LE(16, 16);
  wavHdr.writeUInt16LE(1, 20);
  wavHdr.writeUInt16LE(2, 22);
  wavHdr.writeUInt32LE(sr, 24);
  wavHdr.writeUInt32LE(sr * 4, 28);
  wavHdr.writeUInt16LE(4, 32);
  wavHdr.writeUInt16LE(16, 34);
  wavHdr.write("data", 36);
  wavHdr.writeUInt32LE(pcmOut.length, 40);

  const fullBuf = Buffer.concat([wavHdr, pcmOut]);
  return {
    wavDataUri: `data:audio/wav;base64,${fullBuf.toString("base64")}`,
    durationSec: dur,
    bytes: fullBuf.length,
    hasVoice,
  };
}
