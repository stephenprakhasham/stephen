import { synthesizeFastTamilSpeechDataUri } from "@/lib/audio-mixer";
import { understandVoiceWithGemini } from "@/lib/whatsapp-bot";
import { DIGITAL_PACKAGES } from "@/lib/whatsapp-knowledge";

export type WebVoiceLang = "ta" | "en";

export interface WebVoiceTurnInput {
  message?: string;
  audioBase64?: string;
  mimeType?: string;
  lang?: WebVoiceLang;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  skipTts?: boolean;
  transcribeOnly?: boolean;
}

export interface WebVoiceTurnResult {
  ok: boolean;
  transcript: string;
  replyText: string;
  lang: WebVoiceLang;
  audioUri: string | null;
  ttsEngine: string;
  suggestedService: string;
  whatsappPrefill: string;
  source: "gemini" | "deterministic" | "unclear_audio" | "blocked_owner_cmd";
}

const SERVICE_OPTIONS = [
  {
    label: "AI Video & Offer Creative (₹499)",
    pattern: /(reel|reels|video|poster|creative|promo|499|வீடியோ|ரீல்|போஸ்டர்)/i,
  },
  {
    label: "Automated Social Publishing",
    pattern: /(auto.?post|daily.?post|6\s*am|4\s*pm|autopilot|schedule|ஆட்டோ\s*போஸ்ட்|தினமும்)/i,
  },
  {
    label: "Social & YouTube Retainers (₹2,500 / ₹4,999)",
    pattern: /(social|youtube|shorts|pack|retainer|2500|2,500|4999|சோஷியல்|யூடியூப்)/i,
  },
  {
    label: "Owner WhatsApp BI & Command Center",
    pattern: /(owner|command|bi\b|telemetry|report|revenue|stock alert|ஓனர்|ரிப்போர்ட்)/i,
  },
  {
    label: "WhatsApp API Bot (Starting ₹4,999)",
    pattern: /(whatsapp|chatbot|cloud api|bot|வாட்ஸ்அப்|பாட்)/i,
  },
  {
    label: "AI Voice Sales Agents",
    pattern: /(voice\s*call|outbound|bolna|calling|ai call|வாய்ஸ்\s*கால்|போன்\s*கால்)/i,
  },
  {
    label: "Meta Ads, CAPI & Auto-DM",
    pattern: /(meta ad|facebook ad|instagram ad|capi|comment|auto.?dm|மெட்டா|இன்ஸ்டா\s*ஆட்)/i,
  },
  {
    label: "Google Ads & SEO Setup (₹4,499)",
    pattern: /(google ad|seo|search|ranking|4499|4,499|கூகுள்|எஸ்சிஓ)/i,
  },
  {
    label: "Websites & Starter Store (₹2,999 / ₹6,999)",
    pattern: /(portfolio|starter|company site|website|web\b|2999|2,999|6999|6,999|வெப்சைட்)/i,
  },
  {
    label: "Enterprise D2C & B2B Store (₹14,999+)",
    pattern: /(e-?commerce|b2b|wholesale|otp|store|inventory|14999|14,999|ஸ்டோர்|ஹோல்சேல்)/i,
  },
] as const;

export function detectSuggestedService(text: string): string {
  for (const item of SERVICE_OPTIONS) {
    if (item.pattern.test(text)) return item.label;
  }
  return "WhatsApp API Bot (Starting ₹4,999)";
}

export function detectSpokenLanguage(text: string, preferred: WebVoiceLang = "ta"): WebVoiceLang {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta";
  if (
    /\b(enna|epdi|evlo|venum|pannalam|sollunga|vanakkam|sir|madam|kedaikuma|vilai|kadaikum)\b/i.test(
      text
    )
  ) {
    return "ta";
  }
  if (preferred === "en") return "en";
  return /^[a-zA-Z0-9\s.,?!₹+\-/()'":&]+$/.test(text) && text.split(/\s+/).length >= 3 ? "en" : preferred;
}

function isRestrictedOwnerCommand(text: string): boolean {
  return /^#(report|summary|status|today|orders|leads|stock|rule|list|edit|pause|enable|delete)\b/i.test(
    text.trim()
  );
}

export function buildDeterministicWebVoiceReply(
  query: string,
  lang: WebVoiceLang,
  suggestedService: string
): string {
  const q = query.toLowerCase();

  if (/(owner|command|bi\b|#report|report|stock alert)/i.test(q)) {
    return lang === "ta"
      ? "நம்ம Owner Command Center மூலம், அங்கீகரிக்கப்பட்ட WhatsApp நம்பரிலிருந்து நேரடியாக #report அனுப்பி இன்றைய சேல்ஸ், பெண்டிங் COD மற்றும் ஸ்டாக் விவரங்களை உடனே பார்க்கலாம்!"
      : "With our Owner Command Center, authorized founders send a quick WhatsApp text or voice note to pull live daily sales, pending COD orders, and low-stock alerts instantly.";
  }
  if (/(whatsapp|bot|chatbot|cloud api)/i.test(q)) {
    return lang === "ta"
      ? "நம்ம Official Meta WhatsApp API Bot ரூ.4,999 முதல் தொடங்குதுங்க. 24 மணி நேரமும் தமிழ் & ஆங்கிலத்தில் பதில், போட்டோ, வாய்ஸ் நோட் மற்றும் COD ஆர்டர் எடுக்கும்!"
      : "Our Official Meta WhatsApp API Bot starts at ₹4,999. It handles Tamil and English buyer queries 24/7, sends product photos and voice notes, and captures COD orders automatically.";
  }
  if (/(reel|video|poster|499)/i.test(q)) {
    return lang === "ta"
      ? "30 விநாடி 3D AI Promo Reel, தமிழ் வாய்ஸ்ஓவர் மற்றும் ஆஃபர் போஸ்டர் எல்லாம் சேர்த்து வெறும் ₹499 மட்டுமேங்க — 48 மணி நேரத்துல ரெடி ஆகிடும்!"
      : "Our 30-second Cinema V5 AI Reel with native Tamil or English voiceover, brand intro, and matching ad poster is ₹499 with a 48-hour turnaround.";
  }
  if (/(google|seo|4499|4,499)/i.test(q)) {
    return lang === "ta"
      ? "Google Ads & Technical SEO Setup வெறும் ₹4,499-க்கு பண்ணித் தர்றோங்க — Google Search Ads, On-Page SEO மற்றும் Google Business Profile ரேங்கிங் எல்லாம் இதில் அடங்கும்!"
      : "Our Google Ads and Technical SEO Setup is ₹4,499 one-time, including Search campaign launch, on-page schema, and Google Business Profile optimization.";
  }
  if (/(e-?commerce|b2b|wholesale|14999|14,999)/i.test(q)) {
    return lang === "ta"
      ? "முழு Online Store + OTP B2B Wholesale + Admin Dashboard ₹14,999 முதல் தொடங்குதுங்க; Basic E-Commerce Store ₹2,999-ல இருந்தே ஆரம்பிக்கலாம்!"
      : "Our Full D2C E-Commerce and OTP-verified B2B Wholesale platform starts at ₹14,999, while a Starter E-Commerce Store launches from just ₹2,999.";
  }
  if (/(website|site|portfolio|2999|6999)/i.test(q)) {
    return lang === "ta"
      ? "Portfolio மற்றும் Basic E-Commerce Website ₹2,999-ல இருந்தும், முழு Corporate Business Website WhatsApp CRM உடன் ₹6,999-க்கும் பண்ணித் தர்றோங்க!"
      : "Starter Portfolio and Basic Store websites start at ₹2,999, and full Corporate Business Websites with CRM and Meta Pixel integration are ₹6,999.";
  }
  if (/(voice|call|outbound|bolna)/i.test(q)) {
    return lang === "ta"
      ? "நம்ம AI Voice Sales Agent புது லீடுகளுக்கு தானாக தமிழ்ல போன் கால் பண்ணி, COD ஆர்டர் Confirm பண்ணி, கால் பேசும்போதே WhatsApp-ல போட்டோவும் அனுப்பும்!"
      : "Our AI Voice Sales Agents automatically call incoming leads in natural Tamil or English, verify COD orders, and dispatch WhatsApp product cards mid-call.";
  }
  if (/(social|youtube|pack|2500|4999)/i.test(q)) {
    return lang === "ta"
      ? "Social & YouTube Growth Packs ₹2,500-க்கும், Premium Pack ₹4,999-க்கும் 5 AI Reels, 5 Posts மற்றும் IG, FB, YouTube மேனேஜ்மென்ட் உடன் கிடைக்கும்!"
      : "Our Social and YouTube retainers run ₹2,500 for Starter or ₹4,999 for 5 AI Reels, 5 custom graphics, and full Instagram, Facebook, and YouTube management.";
  }
  if (/(meta ad|auto.?dm|capi|comment)/i.test(q)) {
    return lang === "ta"
      ? "Instagram & Facebook Ads உடன் Server-Side CAPI, Catalog Feed மற்றும் Comment-to-DM Auto Reply இணைத்து நேரடியா WhatsApp லீடுகளைக் கொண்டு வர்றோங்க!"
      : "We pair full-funnel Meta Ads with Server-Side CAPI tracking, dynamic product catalogs, and automated Comment-to-DM workflows that capture leads right into WhatsApp.";
  }

  return lang === "ta"
    ? `நம்ம YagaDigiNexus-ல AI Reels ₹499, Official WhatsApp API Bot ₹4,999+, Google Ads & SEO ₹4,499, மற்றும் Websites ₹2,999 முதல் ₹14,999+ வரை எல்லாமே இருக்குங்க — ${suggestedService} டெமோ பார்க்கலாமா?`
    : `At YagaDigiNexus we offer AI Reels from ₹499, Official WhatsApp API Bots from ₹4,999, Google Ads & SEO at ₹4,499, and Websites from ₹2,999. Would you like a demo of ${suggestedService}?`;
}

async function generateGroundedWebVoiceReply(options: {
  query: string;
  lang: WebVoiceLang;
  history: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<{ text: string; source: "gemini" | "deterministic" }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const suggested = detectSuggestedService(options.query);
  if (!apiKey) {
    return {
      text: buildDeterministicWebVoiceReply(options.query, options.lang, suggested),
      source: "deterministic",
    };
  }

  const pkgBlock = DIGITAL_PACKAGES.map((p) => `- ${p.name}: ${p.price}`).join("\n");
  const systemInstruction = [
    "ROLE: You are the live interactive Tamil & English AI Voice Consultant for YagaDigiNexus (a division of YAGA GROUP, India).",
    "STYLE: Warm, confident, executive showroom tone. Reply in MAXIMUM 1 to 2 crisp spoken sentences (under 42 words total) suitable for instant voice playback.",
    options.lang === "ta"
      ? "LANGUAGE: Reply in natural, conversational spoken Tamil (polite 'ங்க' style, keep clear brand/price terms like WhatsApp API Bot, ₹4,999, Meta Ads cleanly readable)."
      : "LANGUAGE: Reply in crisp, executive US-business English while keeping verified INR pricing exact.",
    "STRICT GROUNDING (ZERO FABRICATION — ONLY USE VERIFIED SERVICES & FACTS BELOW):",
    pkgBlock,
    "- Owner Command Center (#report, #orders, #leads, #stock): Included with Official WhatsApp API Bot & Enterprise Store for whitelisted founders only (never exposed to customers).",
    "- Storefront Proof: YAGA'S MART (/yaga-hot-deals, D2C + 100% COD + 3-day return) & YAGA WHOLESALE (/yagawholesale, OTP B2B portal). WhatsApp: +91 97876 08569.",
    "- NEVER invent unverified discounts, fake guarantees, or private business sales numbers.",
  ].join("\n");

  const contents = [
    ...options.history.slice(-4).map((h) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.text.slice(0, 220) }],
    })),
    { role: "user", parts: [{ text: options.query.slice(0, 350) }] },
  ];

  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = preferred
    ? [preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest"]
    : ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash"];

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: 160,
            },
          }),
        }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      };
      const text = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .replace(/[*_`#]/g, "")
        .trim();
      if (text) return { text, source: "gemini" };
    } catch {
      // try next model
    }
  }

  return {
    text: buildDeterministicWebVoiceReply(options.query, options.lang, suggested),
    source: "deterministic",
  };
}

/**
 * Handles one turn of the public Web Voice Assistant (`Speak -> Live Print -> AI Reply -> Native Speech`).
 * Intentionally blocks private Owner `#report` / CRM commands on this public endpoint.
 */
export async function handleWebVoiceDemoTurn(
  input: WebVoiceTurnInput
): Promise<WebVoiceTurnResult> {
  const preferredLang: WebVoiceLang = input.lang === "en" ? "en" : "ta";
  let transcript = String(input.message || "").trim().slice(0, 400);

  if (!transcript && input.audioBase64) {
    const parsed = await understandVoiceWithGemini({
      base64: input.audioBase64,
      mimeType: input.mimeType || "audio/webm",
      isOwner: false,
    });
    transcript = parsed?.transcript?.trim().slice(0, 400) || "";
    if (input.transcribeOnly) {
      return {
        ok: true,
        transcript,
        replyText: "",
        lang: transcript ? detectSpokenLanguage(transcript, preferredLang) : preferredLang,
        audioUri: null,
        ttsEngine: "none",
        suggestedService: transcript ? detectSuggestedService(transcript) : "WhatsApp API Bot (Starting ₹4,999)",
        whatsappPrefill: transcript
          ? `Hello REF:DIGITAL I asked your Web Voice AI: "${transcript}".`
          : "Hello REF:DIGITAL I would like to learn about YagaDigiNexus services.",
        source: transcript ? "gemini" : "unclear_audio",
      };
    }
    if (!transcript) {
      const replyText =
        preferredLang === "ta"
          ? "மன்னிக்கவும், உங்கள் குரல் தெளிவாகக் கேட்கவில்லை. தயவுசெய்து மீண்டும் மைக்கில் பேசுங்கள் அல்லது கீழே டைப் செய்யுங்கள்."
          : "I couldn't catch that clearly. Please tap the mic and speak again or type your question below.";
      const tts = input.skipTts
        ? { audioUri: null, engine: "skipped" }
        : await synthesizeFastTamilSpeechDataUri(replyText, { voice: "ta-IN-PallaviNeural" });
      return {
        ok: true,
        transcript: "",
        replyText,
        lang: preferredLang,
        audioUri: tts.audioUri,
        ttsEngine: tts.engine,
        suggestedService: "WhatsApp API Bot (Starting ₹4,999)",
        whatsappPrefill: "Hello REF:DIGITAL I would like to learn about YagaDigiNexus services.",
        source: "unclear_audio",
      };
    }
  }

  if (!transcript) {
    return {
      ok: false,
      transcript: "",
      replyText:
        preferredLang === "ta"
          ? "தயவுசெய்து ஒரு கேள்வியைப் பேசுங்கள் அல்லது டைப் செய்யுங்கள்."
          : "Please speak or enter a question first.",
      lang: preferredLang,
      audioUri: null,
      ttsEngine: "none",
      suggestedService: "WhatsApp API Bot (Starting ₹4,999)",
      whatsappPrefill: "Hello REF:DIGITAL I would like to learn about YagaDigiNexus services.",
      source: "deterministic",
    };
  }

  const replyLang = detectSpokenLanguage(transcript, preferredLang);
  const suggestedService = detectSuggestedService(transcript);

  if (isRestrictedOwnerCommand(transcript)) {
    const replyText =
      replyLang === "ta"
        ? "ஓனர் பிசினஸ் ரிப்போர்ட்கள் அங்கீகரிக்கப்பட்ட WhatsApp நம்பரிலிருந்து மட்டுமே திறக்கும். YagaDigiNexus சர்வீஸ் விவரங்கள் வேண்டுமா?"
        : "Private owner telemetry commands run exclusively from whitelisted WhatsApp founder numbers. How can I help with YagaDigiNexus services?";
    const tts = input.skipTts
      ? { audioUri: null, engine: "skipped" }
      : await synthesizeFastTamilSpeechDataUri(replyText, { voice: "ta-IN-PallaviNeural" });
    return {
      ok: true,
      transcript,
      replyText,
      lang: replyLang,
      audioUri: tts.audioUri,
      ttsEngine: tts.engine,
      suggestedService: "Owner WhatsApp BI & Command Center",
      whatsappPrefill: `Hello REF:DIGITAL I want a demo of Owner WhatsApp BI & Command Center.`,
      source: "blocked_owner_cmd",
    };
  }

  const cleanHistory = Array.isArray(input.history)
    ? input.history
        .filter((h) => h && typeof h.text === "string" && (h.role === "user" || h.role === "assistant"))
        .slice(-4)
    : [];

  const reply = await generateGroundedWebVoiceReply({
    query: transcript,
    lang: replyLang,
    history: cleanHistory,
  });

  const tts = input.skipTts
    ? { audioUri: null, engine: "skipped" }
    : await synthesizeFastTamilSpeechDataUri(reply.text, { voice: "ta-IN-PallaviNeural" });

  return {
    ok: true,
    transcript,
    replyText: reply.text,
    lang: replyLang,
    audioUri: tts.audioUri,
    ttsEngine: tts.engine,
    suggestedService,
    whatsappPrefill: `Hello REF:DIGITAL I asked your Web Voice AI: "${transcript}" — Interested in ${suggestedService}.`,
    source: reply.source,
  };
}
