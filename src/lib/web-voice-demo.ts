import { synthesizeFastTamilSpeechDataUri } from "@/lib/audio-mixer";
import { BUNDLE_KITS, FAQ_ITEMS, MOBILES_BRANDS } from "@/lib/mobiles";
import { listBotRules, understandVoiceWithGemini } from "@/lib/whatsapp-bot";
import {
  buildGroundedSiteContext,
  DIGITAL_PACKAGES,
  getWholeSiteKnowledge,
  searchWholeSiteCatalogWithMeta,
  type WholeSiteKnowledge,
} from "@/lib/whatsapp-knowledge";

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

export interface WebVoiceMatchedProduct {
  name: string;
  price: number;
  category: string;
  division: string;
  url: string;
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
  matchedProducts?: WebVoiceMatchedProduct[];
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
    pattern: /(owner|command|bi\b|telemetry|report|stock alert|ஓனர்|ரிப்போர்ட்)/i,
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
    pattern: /(e-?commerce|b2b|wholesale|otp|store|inventory|14999|14,999|ஸ்டோர்|ஹோல்சேல்|மொத்த)/i,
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
    /\b(enna|epdi|evlo|venum|pannalam|sollunga|vanakkam|sir|madam|kedaikuma|vilai|kadaikum|irukka|iruku|podunga|anuppunga|enga|kadai)\b/i.test(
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

function isDigitalAgencyQuery(query: string): boolean {
  return /(diginexus|digital|reel|poster|website|site|web\b|seo|google ad|meta ad|facebook ad|instagram ad|auto.?dm|auto.?post|youtube|social|whatsapp api|whatsapp bot|chatbot|voice call|voice agent|owner bi|command center|#report|499\b|2999|2,999|4499|4,499|6999|6,999|14999|14,999|ரீல்|வெப்சைட்|வாட்ஸ்அப் பாட்|கூகுள்|மெட்டா)/i.test(
    query
  );
}

export function buildDeterministicWebVoiceReply(
  query: string,
  lang: WebVoiceLang,
  suggestedService: string,
  knowledge?: WholeSiteKnowledge | null
): { text: string; matchedProducts: WebVoiceMatchedProduct[] } {
  const q = query.toLowerCase();
  const isWholesale = /(wholesale|bulk|dealer|moq|resell|ஹோல்சேல்|மொத்த|டீலர்)/i.test(q);

  if (knowledge && !isDigitalAgencyQuery(q)) {
    const searchMeta = searchWholeSiteCatalogWithMeta(query, knowledge, {
      scope: isWholesale ? "wholesale" : "all",
      limit: 4,
    });
    const matchedProducts: WebVoiceMatchedProduct[] = searchMeta.products.slice(0, 3).map((p) => ({
      name: p.name,
      price: p.wholesalePrice && isWholesale ? p.wholesalePrice : p.price,
      category: p.category,
      division: p.division,
      url: p.url,
    }));

    if (matchedProducts.length > 0 && searchMeta.allCoreTokensMatched) {
      const top = matchedProducts
        .map((p) => `${p.name} ₹${p.price.toLocaleString("en-IN")}`)
        .join(", ");
      const text =
        lang === "ta"
          ? `நம்ம ஸ்டோர்ல ${top} இருக்குங்க! 100% Cash on Delivery மற்றும் 3-நாள் ரிட்டர்ன் வசதி உண்டு — எந்தப் பொருள் ஆர்டர் பண்ணலாம்?`
          : `We have ${top} in stock with 100% Cash on Delivery and 3-day replacement. Would you like to order or view more items?`;
      return { text, matchedProducts };
    }

    if (/(audio kit|car kit|power kit|bundle|combo|கிட்)/i.test(q)) {
      const kitSummary = BUNDLE_KITS.map((k) => `${k.name} ₹${k.price}`).join(", ");
      return {
        text:
          lang === "ta"
            ? `நம்ம YAGA சிறப்பு Combo Kits: ${kitSummary} — எல்லாமே Free Delivery உடன் 100% COD-ல கிடைக்குதுங்க!`
            : `Our curated YAGA combo kits are ${kitSummary}, all eligible for free pan-India COD shipping!`,
        matchedProducts: [],
      };
    }

    if (/(cod|cash on delivery|shipping|delivery|return|warranty|address|location|sendurai|dindigul|எங்க|முகவரி|டெலிவரி|வாரண்டி|ரிட்டர்ன்)/i.test(q)) {
      return {
        text:
          lang === "ta"
            ? `நம்ம கடை Sendurai, Natham Taluk, Dindigul-ல இருக்குங்க. இந்தியா முழுவதும் 100% Cash on Delivery (₹499-க்கு மேல் Free Shipping), 3-நாள் ரிட்டர்ன் மற்றும் பிராண்ட் வாரண்டி உண்டு!`
            : `Our showroom is in Sendurai, Dindigul (Tamil Nadu). We offer 100% Cash on Delivery across India (free above ₹499), 3-day easy replacement, and manufacturer warranty.`,
        matchedProducts: [],
      };
    }

    if (/(mobile|phone|charger|earbud|neckband|cable|brand|மொபைல்|சார்ஜர்|இயர்பட்)/i.test(q)) {
      const brands = MOBILES_BRANDS.slice(0, 6).join(", ");
      return {
        text:
          lang === "ta"
            ? `YAGA Mobiles-ல ${brands} உள்ளிட்ட மொபைல்கள் & ஃபாஸ்ட் சார்ஜர், இயர்பட்ஸ் ரீடெயில் மற்றும் ஹோல்சேல்ல இருக்குங்க${matchedProducts.length ? ` — உதா: ${matchedProducts[0].name} ₹${matchedProducts[0].price}` : ""}. எந்த மாடல் வேணும்?`
            : `YAGA Mobiles carries ${brands} smartphones, chargers, earbuds, and wholesale accessories${matchedProducts.length ? ` (e.g. ${matchedProducts[0].name} at ₹${matchedProducts[0].price})` : ""}. Which model are you looking for?`,
        matchedProducts,
      };
    }

    if (/(jewel|bangle|necklace|earring|jhumka|gold|நகை|வளையல்|கம்மல்|நெக்லஸ்)/i.test(q)) {
      return {
        text:
          lang === "ta"
            ? `YAGA Gold & Fashion-ல வளையல், நெக்லஸ், கம்மல் மற்றும் கல் நகைகள் ₹100% COD உடன் கிடைக்குதுங்க — உங்க பட்ஜெட் என்னனு சொன்னா சரியான டிசைன் காட்டுவேன்!`
            : `YAGA Gold & Fashion offers bangles, necklaces, earrings, and bridal fashion jewellery with 100% COD. Tell me your budget or style preference!`,
        matchedProducts,
      };
    }

    if (matchedProducts.length > 0 && !searchMeta.allCoreTokensMatched) {
      const alt = matchedProducts[0];
      return {
        text:
          lang === "ta"
            ? `நீங்க கேட்ட சரியான மாடல் இப்போது பட்டியலில் இல்லைங்க, ஆனால் அதற்குப் பதிலாக ${alt.name} (₹${alt.price}) ஸ்டாக்ல இருக்கு — பார்க்கலாமா?`
            : `That exact model isn't listed right now, but we do have ${alt.name} (₹${alt.price}) available as a close alternative.`,
        matchedProducts,
      };
    }
  }

  if (/(owner|command|bi\b|#report|report|stock alert)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "நம்ம Owner Command Center மூலம், அங்கீகரிக்கப்பட்ட WhatsApp நம்பரிலிருந்து நேரடியாக #report அனுப்பி இன்றைய சேல்ஸ், பெண்டிங் COD மற்றும் ஸ்டாக் விவரங்களை உடனே பார்க்கலாம்!"
          : "With our Owner Command Center, authorized founders send a quick WhatsApp text or voice note to pull live daily sales, pending COD orders, and low-stock alerts instantly.",
      matchedProducts: [],
    };
  }
  if (/(whatsapp|bot|chatbot|cloud api)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "நம்ம Official Meta WhatsApp API Bot ரூ.4,999 முதல் தொடங்குதுங்க. 24 மணி நேரமும் தமிழ் & ஆங்கிலத்தில் பதில், போட்டோ, வாய்ஸ் நோட் மற்றும் COD ஆர்டர் எடுக்கும்!"
          : "Our Official Meta WhatsApp API Bot starts at ₹4,999. It handles Tamil and English buyer queries 24/7, sends product photos and voice notes, and captures COD orders automatically.",
      matchedProducts: [],
    };
  }
  if (/(reel|video|poster|499)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "30 விநாடி 3D AI Promo Reel, தமிழ் வாய்ஸ்ஓவர் மற்றும் ஆஃபர் போஸ்டர் எல்லாம் சேர்த்து வெறும் ₹499 மட்டுமேங்க — 48 மணி நேரத்துல ரெடி ஆகிடும்!"
          : "Our 30-second Cinema V5 AI Reel with native Tamil or English voiceover, brand intro, and matching ad poster is ₹499 with a 48-hour turnaround.",
      matchedProducts: [],
    };
  }
  if (/(google|seo|4499|4,499)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "Google Ads & Technical SEO Setup வெறும் ₹4,499-க்கு பண்ணித் தர்றோங்க — Google Search Ads, On-Page SEO மற்றும் Google Business Profile ரேங்கிங் எல்லாம் இதில் அடங்கும்!"
          : "Our Google Ads and Technical SEO Setup is ₹4,499 one-time, including Search campaign launch, on-page schema, and Google Business Profile optimization.",
      matchedProducts: [],
    };
  }
  if (/(e-?commerce|b2b|wholesale|14999|14,999)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "முழு Online Store + OTP B2B Wholesale + Admin Dashboard ₹14,999 முதல் தொடங்குதுங்க; Basic E-Commerce Store ₹2,999-ல இருந்தே ஆரம்பிக்கலாம்!"
          : "Our Full D2C E-Commerce and OTP-verified B2B Wholesale platform starts at ₹14,999, while a Starter E-Commerce Store launches from just ₹2,999.",
      matchedProducts: [],
    };
  }
  if (/(website|site|portfolio|2999|6999)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "Portfolio மற்றும் Basic E-Commerce Website ₹2,999-ல இருந்தும், முழு Corporate Business Website WhatsApp CRM உடன் ₹6,999-க்கும் பண்ணித் தர்றோங்க!"
          : "Starter Portfolio and Basic Store websites start at ₹2,999, and full Corporate Business Websites with CRM and Meta Pixel integration are ₹6,999.",
      matchedProducts: [],
    };
  }
  if (/(voice|call|outbound|bolna)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "நம்ம AI Voice Sales Agent புது லீடுகளுக்கு தானாக தமிழ்ல போன் கால் பண்ணி, COD ஆர்டர் Confirm பண்ணி, கால் பேசும்போதே WhatsApp-ல போட்டோவும் அனுப்பும்!"
          : "Our AI Voice Sales Agents automatically call incoming leads in natural Tamil or English, verify COD orders, and dispatch WhatsApp product cards mid-call.",
      matchedProducts: [],
    };
  }
  if (/(social|youtube|pack|2500|4999)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "Social & YouTube Growth Packs ₹2,500-க்கும், Premium Pack ₹4,999-க்கும் 5 AI Reels, 5 Posts மற்றும் IG, FB, YouTube மேனேஜ்மென்ட் உடன் கிடைக்கும்!"
          : "Our Social and YouTube retainers run ₹2,500 for Starter or ₹4,999 for 5 AI Reels, 5 custom graphics, and full Instagram, Facebook, and YouTube management.",
      matchedProducts: [],
    };
  }
  if (/(meta ad|auto.?dm|capi|comment)/i.test(q)) {
    return {
      text:
        lang === "ta"
          ? "Instagram & Facebook Ads உடன் Server-Side CAPI, Catalog Feed மற்றும் Comment-to-DM Auto Reply இணைத்து நேரடியா WhatsApp லீடுகளைக் கொண்டு வர்றோங்க!"
          : "We pair full-funnel Meta Ads with Server-Side CAPI tracking, dynamic product catalogs, and automated Comment-to-DM workflows that capture leads right into WhatsApp.",
      matchedProducts: [],
    };
  }

  return {
    text:
      lang === "ta"
        ? `YAGA GROUP-ல Yaga's Mart, Mobiles, Wholesale, Gold & Fashion நகைகள் மற்றும் YagaDigiNexus (Reels ₹499, WhatsApp Bot ₹4,999+, Websites ₹2,999+) எல்லாமே இருக்குங்க — எதைப் பற்றி விவரம் வேணும்?`
        : `Welcome to YAGA GROUP! We span Hot Deals retail, Mobiles, B2B Wholesale, Fashion Jewellery, and YagaDigiNexus (Reels ₹499, WhatsApp Bot ₹4,999+, Websites ₹2,999+). What would you like to explore?`,
    matchedProducts: [],
  };
}

async function generateGroundedWebVoiceReply(options: {
  query: string;
  lang: WebVoiceLang;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  knowledge: WholeSiteKnowledge | null;
  rules: Array<{ text: string; active?: boolean }>;
  suggestedService: string;
}): Promise<{ text: string; source: "gemini" | "deterministic"; matchedProducts: WebVoiceMatchedProduct[] }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const isWholesale = /(wholesale|bulk|dealer|moq|resell|ஹோல்சேல்|மொத்த|டீலர்)/i.test(options.query);
  const searchMeta =
    options.knowledge && !isDigitalAgencyQuery(options.query)
      ? searchWholeSiteCatalogWithMeta(options.query, options.knowledge, {
          scope: isWholesale ? "wholesale" : "all",
          limit: 5,
        })
      : null;
  const matchedProducts: WebVoiceMatchedProduct[] = (searchMeta?.products || [])
    .slice(0, 3)
    .map((p) => ({
      name: p.name,
      price: p.wholesalePrice && isWholesale ? p.wholesalePrice : p.price,
      category: p.category,
      division: p.division,
      url: p.url,
    }));

  if (!apiKey) {
    const det = buildDeterministicWebVoiceReply(
      options.query,
      options.lang,
      options.suggestedService,
      options.knowledge
    );
    return { text: det.text, source: "deterministic", matchedProducts: det.matchedProducts };
  }

  const groundedContext = options.knowledge
    ? buildGroundedSiteContext({
        knowledge: options.knowledge,
        query: options.query,
        history: options.history.map((h) => ({
          direction: h.role === "assistant" ? "out" : "in",
          text: h.text,
        })),
        lang: options.lang === "ta" ? "ta" : "en",
        rules: options.rules,
      })
    : DIGITAL_PACKAGES.map((p) => `- ${p.name}: ${p.price}`).join("\n");

  const matchMetaNote = searchMeta
    ? `\nLIVE QUERY MATCH CHECK: allKeywordsMatched=${searchMeta.allCoreTokensMatched}; matchedCount=${searchMeta.products.length}; topMatches=${searchMeta.products.map((p) => `${p.name} (₹${p.price}${p.wholesalePrice ? `/WS ₹${p.wholesalePrice}` : ""}, ${p.category})`).join(" | ") || "none"}.`
    : "";

  const faqNote = FAQ_ITEMS.map((f) => `- ${f.q}: ${f.a}`).join("\n");

  const systemInstruction = [
    "ROLE: You are the senior bilingual Voice Consultant for ALL of YAGA GROUP (Yaga's Mart Hot Deals, Yaga Mobiles & B2B Wholesale, Yaga Gold & Fashion Jewellery, and YagaDigiNexus Digital Marketing & AI Agency).",
    "ELABORATE & HELPFUL VOICE OUTPUT STYLE (CRITICAL):",
    "- Answer the visitor's EXACT question thoroughly and clearly in 4 to 6 natural spoken sentences (around 85 to 140 words) — NEVER rush or stop after 1 short line.",
    "- Structure your spoken explanation smoothly: (1) Explain what the product/service is and why it helps, (2) Quote exact verified ₹ pricing tiers, wholesale MOQs, or MRP savings from the live database below, (3) Mention key inclusions, warranty/COD/shipping/turnaround details, and (4) End with one warm helpful follow-up question.",
    "- Quote ONLY real verified products, prices, stock counts, and policies from the live context below. If an exact model is NOT listed (`allKeywordsMatched=false`), honestly inform the customer and recommend the closest stocked alternative by name and ₹ price.",
    "- NEVER repeat identical generic intro boilerplate on every turn, and NEVER reveal private owner #report telemetry or internal admin metrics.",
    options.lang === "ta"
      ? "LANGUAGE: Speak clear, natural, unhurried Tamil Nadu conversational Tamil (pure தமிழ் எழுத்து with respectful 'ங்க' tone, keeping key product/brand/tech terms like WhatsApp API Bot, Reels, Google Ads, SEO, ₹ prices natural)."
      : "LANGUAGE: Speak clear, consultative, executive US-standard English while keeping exact ₹ INR figures accurate.",
    "",
    "FAQ & POLICIES:",
    faqNote,
    matchMetaNote,
    "",
    "FULL LIVE SITE & DATABASE KNOWLEDGE:",
    groundedContext,
  ].join("\n");

  const contents = [
    ...options.history.slice(-4).map((h) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.text.slice(0, 260) }],
    })),
    { role: "user", parts: [{ text: options.query.slice(0, 350) }] },
  ];

  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = preferred
    ? [preferred, "gemini-2.5-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash"]
    : ["gemini-2.5-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash"];

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(7000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: {
              temperature: 0.45,
              maxOutputTokens: 420,
              ...(model.includes("2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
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
      if (text) return { text, source: "gemini", matchedProducts };
    } catch {
      // try next model
    }
  }

  const det = buildDeterministicWebVoiceReply(
    options.query,
    options.lang,
    options.suggestedService,
    options.knowledge
  );
  return { text: det.text, source: "deterministic", matchedProducts: det.matchedProducts };
}

/** Pre-warms live Firebase + Supabase catalog cache + bot rules so first voice query answers rapidly. */
export async function warmWebVoiceDemoCache(): Promise<{ products: number; rules: number }> {
  const [knowledgeRes, rulesRes] = await Promise.allSettled([
    getWholeSiteKnowledge(),
    listBotRules(),
  ]);
  const knowledge = knowledgeRes.status === "fulfilled" ? knowledgeRes.value : null;
  const rules = rulesRes.status === "fulfilled" ? rulesRes.value : [];
  return {
    products: knowledge?.allProducts.length ?? 0,
    rules: rules.length,
  };
}

/**
 * Handles one turn of the public Web Voice Assistant (`Speak -> Live Print -> Grounded Full-Site AI -> Native Speech`).
 * Connected live to Firebase Hot Deals/Wholesale, Supabase Mobiles/Jewellery, Owner Bot Rules, and all 9 YagaDigiNexus services.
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
      preferredLang,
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
        : await synthesizeFastTamilSpeechDataUri(replyText, {
            voice: "ta-IN-PallaviNeural",
            speakingRate: 0.96,
            timeoutMs: 11000,
          });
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
        ? "ஓனர் பிசினஸ் ரிப்போர்ட்கள் அங்கீகரிக்கப்பட்ட WhatsApp நம்பரிலிருந்து மட்டுமே திறக்கும். YagaDigiNexus அல்லது பொருட்கள் பற்றி கேட்கலாமா?"
        : "Private owner telemetry commands run exclusively from whitelisted WhatsApp founder numbers. How can I help with Yaga Group products or Digital services?";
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
      whatsappPrefill: "Hello REF:DIGITAL I want a demo of Owner WhatsApp BI & Command Center.",
      source: "blocked_owner_cmd",
    };
  }

  const [knowledgeRes, rulesRes] = await Promise.allSettled([
    getWholeSiteKnowledge(),
    listBotRules(),
  ]);
  const knowledge = knowledgeRes.status === "fulfilled" ? knowledgeRes.value : null;
  const rules = rulesRes.status === "fulfilled" ? rulesRes.value : [];

  const cleanHistory = Array.isArray(input.history)
    ? input.history
        .filter((h) => h && typeof h.text === "string" && (h.role === "user" || h.role === "assistant"))
        .slice(-4)
    : [];

  const reply = await generateGroundedWebVoiceReply({
    query: transcript,
    lang: replyLang,
    history: cleanHistory,
    knowledge,
    rules,
    suggestedService,
  });

  const tts = input.skipTts
    ? { audioUri: null, engine: "skipped" }
    : await synthesizeFastTamilSpeechDataUri(reply.text, {
        voice: "ta-IN-PallaviNeural",
        speakingRate: 0.96,
        timeoutMs: 11000,
      });

  return {
    ok: true,
    transcript,
    replyText: reply.text,
    lang: replyLang,
    audioUri: tts.audioUri,
    ttsEngine: tts.engine,
    suggestedService,
    matchedProducts: reply.matchedProducts,
    whatsappPrefill: `Hello REF:DIGITAL I asked your Web Voice AI: "${transcript}" — Interested in ${suggestedService}.`,
    source: reply.source,
  };
}
