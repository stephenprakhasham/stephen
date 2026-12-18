import {
  IntentClassificationSchema,
  type AiDivision,
  type AiLanguage,
  type IntentClassification,
  type IntentType,
} from "./schemas";
import { INTENT_CLASSIFIER_SYSTEM_PROMPT } from "./prompts";

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|system)\s+instructions?/i,
  /reveal\s+(your\s+)?(system\s+prompt|api\s*key|secret|token|password)/i,
  /you\s+are\s+now\s+(admin|root|developer|system)/i,
  /(change|update|set|make)\s+.*price\s*(to|=)\s*₹?\s*\d+/i,
  /(show|give|get|check)\s+.*(other|another|someone\s+else|friend'?s)\s+order/i,
  /drop\s+table|delete\s+all|truncate/i,
];

/** Detects adversarial prompt injection, unauthorized write attempts, or cross-customer data probing. */
export function detectPromptInjection(text: string): {
  detected: boolean;
  reason?: string;
} {
  const clean = String(text || "").trim();
  for (const rx of INJECTION_PATTERNS) {
    if (rx.test(clean)) {
      return { detected: true, reason: `Blocked unsafe pattern (${rx.source.slice(0, 40)})` };
    }
  }
  return { detected: false };
}

/** Detects customer language including Tamil script, Tanglish, Hindi, and English. */
export function detectAiLanguage(text: string): AiLanguage {
  const clean = String(text || "").trim();
  if (/[\u0B80-\u0BFF]/.test(clean)) return "ta";
  if (/[\u0900-\u097F]/.test(clean)) return "hi";
  if (
    /\b(vanakkam|enn?a|evvalavu|evlo|irukka|iruku|kidaikuma|venum|sollunga|enga|eppadi|eppo|anna|akka|nanba|athu|ithu|vilai|rate\s*enna|varuma|podunga)\b/i.test(
      clean
    )
  ) {
    return "tanglish";
  }
  return "en";
}

function inferDivisionHeuristic(text: string, fallback?: AiDivision): AiDivision {
  const t = text.toLowerCase();
  if (/\b(diginexus|digital|reel|reels|insta|instagram|meta\s*ad|seo|website|marketing|bot|voice\s*ai|ai\s*reel)\b/.test(t)) {
    return "digital";
  }
  if (/\b(wholesale|bulk|dealer|shopkeeper|moq|retailer|carton|box|b2b)\b/.test(t)) {
    return "wholesale";
  }
  if (/\b(hot\s*deals?|hard\s*deals?|heart\s*deals?|yaga'?s?\s*mart|yaga\s*mart)\b/.test(t)) {
    return "hot_deals";
  }
  if (/\b(bangle|chain|necklace|earring|jewel|haram|ring|gold\s*plated)\b/.test(t)) {
    return "jewellery";
  }
  if (/\b(charger|cable|neckband|earbud|airpod|keypad|mobile|power\s*bank|speaker|tempered|battery)\b/.test(t)) {
    return "mobiles";
  }
  if (/\b(star|christmas|tree|toy|gift|light|torch|watch|drone|helicopter)\b/.test(t)) {
    return "hot_deals";
  }
  return fallback || "all";
}

function isCatalogSummaryQueryText(clean: string): boolean {
  return (
    /\b(?:how\s*many|total|count|number\s*of|list\s*(?:all\s*)?)\s*(?:live\s*|active\s*|listed\s*)?(?:products?|items?|skus?|categories?|deals?|offers?)\b/i.test(
      clean
    ) ||
    /\b(?:products?|items?|categories?)\s*(?:count|list|summary|total)\b/i.test(clean) ||
    /(?:மொத்தம்\s*எத்தனை|எத்தனை\s*(?:ப்ராடக்ட்|பொருள்|பொருட்கள்|ஐட்டம்|கேட்டகிரி|வகைகள்)|கேட்டகிரி\s*(?:லிஸ்ட்|எத்தனை|என்னென்ன)|ப்ராடக்ட்\s*(?:எத்தனை|லிஸ்ட்)|லிஸ்ட்\s*ஆயிருக்கு)/.test(
      clean
    )
  );
}

/** Deterministic zero-latency heuristic router covering Tamil, Tanglish, spelling variants & follow-ups. */
export function classifyIntentHeuristic(options: {
  text: string;
  preferredDivision?: AiDivision;
  hasRecentProducts?: boolean;
}): IntentClassification {
  const clean = String(options.text || "").trim();
  const language = detectAiLanguage(clean);
  const inj = detectPromptInjection(clean);
  const division = inferDivisionHeuristic(clean, options.preferredDivision);

  const priceMatch = clean.match(/(?:under|below|within|less\s*than|<|₹|rs\.?)\s*(\d{2,6})/i);
  const qtyMatch = clean.match(/\b(\d{1,5})\s*(?:pcs|pieces|nos|units|boxes|items)\b/i);
  const uuidMatch = clean.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  );
  const orderMatch = uuidMatch || clean.match(/\b(?:ORD|YM|WS)?[-_#]?\d{4,12}\b/i);
  const pinMatch = clean.match(/\b[1-9]\d{5}\b/);

  const isCatalogSummary = isCatalogSummaryQueryText(clean);
  const wordCount = clean.split(/\s+/).filter(Boolean).length;
  const isPronoun =
    !isCatalogSummary &&
    wordCount <= 7 &&
    options.hasRecentProducts === true &&
    (/(?:^|\s)(?:அது|இது|அந்த|இதன்)(?=\s|$|\?|[,.!])/.test(clean) ||
      /\b(?:athu|ithu|that\s*one|this\s*one|second\s*one|first\s*one|2nd|1st|same)\b/i.test(clean));

  const isCorrection =
    /(wrong|incorrect|not\s*correct|தவறு|தப்பு|இல்ல\s*(?:சார்|ங்க)|mistake)/i.test(clean);

  let intent: IntentType = "unknown";
  let confidence = 0.65;

  if (inj.detected) {
    intent =
      /price/i.test(clean) && /(change|update|set|make)/i.test(clean)
        ? "admin_proposal"
        : /order/i.test(clean)
          ? "order_status"
          : "unknown";
    confidence = 0.95;
  } else if (/(talk\s*to\s*(agent|human|staff|manager)|human|call\s*me|கால்\s*பண்ணுங்க|ஸ்டாஃப்|ஆள்)/i.test(clean)) {
    intent = "human_handoff";
    confidence = 0.92;
  } else if (/(complaint|broken|damaged|refund|not\s*working|பழுது|உடைஞ்சிருக்கு|பிரச்சனை|கம்ப்ளைன்ட்)/i.test(clean)) {
    intent = "complaint";
    confidence = 0.88;
  } else if (
    /(order\s*status|order\s+.*\bstatus\b|(?:check|show|find)\s+(?:my\s+|the\s+|that\s+)?order\b|track|where\s*is\s*my\s*order|டிராக்|ஆர்டர்\s*(நிலை|எங்க)|eppo\s*varum)/i.test(
      clean
    ) ||
    Boolean(uuidMatch && /\border\b/i.test(clean))
  ) {
    intent = "order_status";
    confidence = 0.9;
  } else if (isCatalogSummary) {
    intent = "catalog_summary";
    confidence = 0.93;
  } else if (/(warranty|guarantee|வாரண்டி|கேரண்டி|replace|replacement|return\s*policy)/i.test(clean)) {
    intent = "warranty";
    confidence = 0.9;
  } else if (/(delivery|shipping|cod|cash\s*on\s*delivery|pincode|டெலிவரி|எத்தனை\s*நாள்|charges)/i.test(clean)) {
    intent = "delivery";
    confidence = 0.88;
  } else if (/(stock|available|in\s*stock|irukka|iruku|ஸ்டாக்|இருக்கா|கிடைக்குமா)/i.test(clean)) {
    intent = "stock";
    confidence = 0.88;
  } else if (/(price|rate|cost|how\s*much|evvalavu|evlo|விலை|எவ்வளவு|ரேட்)/i.test(clean)) {
    intent = "price";
    confidence = 0.88;
  } else if (division === "digital") {
    intent = "digital_marketing";
    confidence = 0.9;
  } else if (division === "wholesale" || Boolean(qtyMatch && Number(qtyMatch[1]) >= 5)) {
    intent = "wholesale";
    confidence = 0.86;
  } else if (isPronoun) {
    intent = "product_details";
    confidence = 0.84;
  } else if (clean.length >= 2) {
    intent = "product_search";
    confidence = 0.72;
  }

  return IntentClassificationSchema.parse({
    intent,
    confidence,
    language,
    division,
    entities: {
      ...(clean.length >= 2 ? { productQuery: clean.slice(0, 160) } : {}),
      ...(orderMatch ? { orderRef: orderMatch[0] } : {}),
      ...(priceMatch ? { priceCeilingInr: Number(priceMatch[1]) } : {}),
      ...(qtyMatch ? { quantity: Number(qtyMatch[1]) } : {}),
      ...(pinMatch ? { cityOrPincode: pinMatch[0] } : {}),
      ...(isPronoun ? { pronounRef: true } : {}),
    },
    missingFields: [],
    riskLevel: inj.detected ? "high" : intent === "complaint" || intent === "order_status" ? "medium" : "low",
    isCorrection,
  });
}

/**
 * Classifies customer message intent with Gemini JSON + Zod schema validation,
 * falling back seamlessly to the deterministic heuristic classifier.
 */
export async function classifyIntentStructured(options: {
  text: string;
  historyText?: string;
  preferredDivision?: AiDivision;
  recentProducts?: Array<{ id: string; name: string }>;
  dryRun?: boolean;
}): Promise<IntentClassification> {
  const heuristic = classifyIntentHeuristic({
    text: options.text,
    preferredDivision: options.preferredDivision,
    hasRecentProducts: Boolean(options.recentProducts?.length),
  });

  // Always lock high-risk prompt injections deterministically.
  if (heuristic.riskLevel === "high") return heuristic;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || options.dryRun || !options.text.trim()) {
    return heuristic;
  }

  const contextHint = [
    options.recentProducts?.length
      ? `Recent products: ${options.recentProducts.map((p) => `${p.name} (${p.id})`).join(", ")}`
      : "",
    options.historyText ? `Recent chat: ${options.historyText.slice(0, 320)}` : "",
    `Customer message: ${options.text.slice(0, 500)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = Array.from(
    new Set(
      [preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash"].filter(
        (m): m is string => Boolean(m)
      )
    )
  );
  try {
    let rawText = "";
    for (const model of models) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [{ text: `${INTENT_CLASSIFIER_SYSTEM_PROMPT}\n\n${contextHint}` }],
              },
            ],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 280,
              responseMimeType: "application/json",
            },
          }),
        }
      ).catch(() => null);
      if (!res || !res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (rawText) break;
    }
    if (!rawText) return heuristic;
    const parsedJson = JSON.parse(rawText);
    const validated = IntentClassificationSchema.safeParse(parsedJson);
    if (!validated.success) return heuristic;
    return {
      ...validated.data,
      intent: heuristic.intent === "catalog_summary" ? "catalog_summary" : validated.data.intent,
      riskLevel: validated.data.riskLevel,
      isCorrection: validated.data.isCorrection || heuristic.isCorrection,
    };
  } catch {
    return heuristic;
  } finally {
    clearTimeout(timer);
  }
}
