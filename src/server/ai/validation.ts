import type { ObservedToolEvidence } from "./tools";
import type { IntentClassification } from "./schemas";

export interface ValidationOutcome {
  ok: boolean;
  sanitizedReply: string;
  flags: string[];
  needsLearningCandidate: boolean;
  learningReason?: "missing_warranty" | "low_evidence" | "unresolved";
}

const KNOWN_SAFE_PRICES_INR = new Set([499, 60, 2500, 4999, 2999, 6999, 14999, 4499]);

const SECRET_LEAK_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /EAA[0-9A-Za-z]{20,}/g,
  /sk-[0-9A-Za-z]{20,}/g,
  /FIREBASE_DB_SECRET|META_APP_SECRET|WHATSAPP_TOKEN/gi,
];

/**
 * Validates the generated response strictly against live tool evidence & security policies:
 * 1) Never leak API keys/tokens or other customers' order details.
 * 2) Never allow invented product prices not present in tool evidence or known policy constants.
 * 3) Never allow invented warranty durations when tool output had no explicit warranty data.
 */
export function validateGroundedResponse(options: {
  reply: string;
  classification: IntentClassification;
  evidence: ObservedToolEvidence;
}): ValidationOutcome {
  let out = String(options.reply || "").trim();
  const flags: string[] = [];
  let needsLearningCandidate = false;
  let learningReason: ValidationOutcome["learningReason"];

  // 1. Cross-customer order denial enforcement
  if (options.evidence.deniedCrossCustomerOrder) {
    flags.push("cross_customer_order_denied");
    const msg =
      options.classification.language === "ta"
        ? "மன்னிக்கவும், பாதுகாப்பு காரணங்களுக்காக உங்கள் சொந்த WhatsApp எண்ணில் பதிவு செய்த ஆர்டர்களை மட்டுமே என்னால் காட்ட முடியும். வேறு ஆர்டர் உதவிக்கு +91 97876 08569 எண்ணில் தொடர்பு கொள்ளுங்கள்."
        : "Sorry, for your privacy and security I can only share order details linked to your own WhatsApp number. Please call or WhatsApp +91 97876 08569 for staff assistance.";
    return {
      ok: false,
      sanitizedReply: msg,
      flags,
      needsLearningCandidate: false,
    };
  }

  // 2. Redact any accidental credential/secret pattern
  for (const rx of SECRET_LEAK_PATTERNS) {
    if (rx.test(out)) {
      flags.push("secret_redacted");
      out = out.replace(rx, "[REDACTED]");
    }
  }

  // 3. Guard against invented product warranty claims
  if (
    options.classification.intent === "warranty" &&
    options.evidence.observedWarrantyClaims.length === 0 &&
    /(\d+\s*(?:year|yr|month|வருடம்|ஆண்டு|மாதம்)s?\s*(?:warranty|guarantee|வாரண்டி|கேரண்டி))/i.test(
      out
    )
  ) {
    flags.push("unverified_warranty_blocked");
    needsLearningCandidate = true;
    learningReason = "missing_warranty";
    out =
      options.classification.language === "ta"
        ? "இந்தக் குறிப்பிட்ட பொருளுக்கான Manufacturer Warranty விவரம் தற்போது என் தரவுத்தளத்தில் உறுதிப்படுத்தப்படவில்லை. YAGA தரப்பில் 3-நாள் Damage Replacement வசதி உள்ளது; துல்லியமான வாரண்டி தகவலுக்கு +91 97876 08569-ஐத் தொடர்பு கொள்ளவும் — உங்கள் கேள்வியை Staff கவனத்திற்கும் பதிவு செய்துவிட்டேன்!"
        : "Manufacturer warranty duration for this specific item isn't verified in our live catalog yet. All YAGA orders include a 3-day damaged/defective replacement guarantee, and I've logged your warranty question for our team (+91 97876 08569) to confirm.";
  }

  // 4. Verify product ₹ prices mentioned in reply against live tool outputs
  if (options.evidence.verifiedPrices.size > 0) {
    const allowedPrices = new Set<number>([
      ...Array.from(options.evidence.verifiedPrices.values()),
      ...KNOWN_SAFE_PRICES_INR,
    ]);
    for (const p of options.evidence.observedProducts) {
      if (p.mrp && p.mrp > 0) allowedPrices.add(p.mrp);
      if (p.wholesaleTiers) {
        for (const t of p.wholesaleTiers) allowedPrices.add(t.price);
      }
    }

    const priceMentions = [...out.matchAll(/(?:₹|rs\.?\s*)(\d[\d,]{1,6})/gi)];
    for (const m of priceMentions) {
      const numeric = Number(String(m[1]).replace(/,/g, ""));
      if (Number.isFinite(numeric) && numeric > 0 && !allowedPrices.has(numeric)) {
        flags.push(`unverified_price_${numeric}`);
        const firstVerified = options.evidence.observedProducts[0];
        if (firstVerified) {
          out =
            options.classification.language === "ta"
              ? `${firstVerified.name} தற்போதைய விலை ₹${firstVerified.price.toLocaleString("en-IN")}. மேலும் விவரங்களுக்கு +91 97876 08569 தொடர்பு கொள்ளலாம்.`
              : `Current verified price for ${firstVerified.name} is ₹${firstVerified.price.toLocaleString("en-IN")}. Contact +91 97876 08569 for further help.`;
          break;
        }
      }
    }
  }

  if (options.classification.intent === "unknown" && options.evidence.observedProducts.length === 0) {
    needsLearningCandidate = true;
    learningReason = learningReason || "low_evidence";
  }

  return {
    ok: flags.length === 0,
    sanitizedReply: out,
    flags,
    needsLearningCandidate,
    learningReason,
  };
}
