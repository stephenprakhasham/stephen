/**
 * Provider-neutral AI Voice interface and ₹0 MockVoiceProvider (Stage A).
 *
 * Paid providers (Sarvam, Vapi, Retell) are gated so real PSTN calls can never
 * fire unless both `VOICE_CALLS_ENABLED === "true"` and server credentials exist.
 */

export type VoiceProviderId = "mock" | "bolna" | "exotel" | "sarvam" | "vapi" | "retell";

export type VoiceLeadType =
  | "order_confirm"
  | "hot_deals_enquiry"
  | "wholesale_qualify"
  | "digital_qualify"
  | "mobiles_enquiry"
  | "jewellery_enquiry"
  | "whatsapp_enquiry";

export type VoiceCallScenario =
  | "confirmed"
  | "busy"
  | "no_answer"
  | "declined"
  | "human_handoff"
  | "unclear";

export type VoiceTurnSpeaker = "agent" | "customer" | "system";

export interface VoiceTranscriptEntry {
  speaker: VoiceTurnSpeaker;
  text: string;
  occurredAt: number;
}

export interface IndiaDeliveryEta {
  regionLabel: string;
  etaWindow: string;
  codAvailable: boolean;
  freeDeliveryAboveInr: number;
  note: string;
}

/**
 * Estimates realistic Indian delivery window from city/district name or 6-digit pincode.
 */
export function estimateIndiaDeliveryEta(pincodeOrAddress?: string): IndiaDeliveryEta {
  const raw = String(pincodeOrAddress || "").trim();
  const pinMatch = raw.match(/\b([1-8]\d{5})\b/);
  const pin = pinMatch ? pinMatch[1] : "";
  const low = raw.toLowerCase();

  if (
    /^(624|625|620|621)/.test(pin) ||
    /(sendurai|natham|dindigul|madurai|trichy|tiruchirappalli|karur|theni)/.test(low)
  ) {
    return {
      regionLabel: "Dindigul / Central & South Tamil Nadu Local Express",
      etaWindow: "1–2 working days",
      codAvailable: true,
      freeDeliveryAboveInr: 499,
      note: "Fast express dispatch directly from our Sendurai (Dindigul) hub — reaches within 1–2 working days.",
    };
  }

  if (
    /^6[0-4]/.test(pin) ||
    /(chennai|coimbatore|salem|erode|tiruppur|vellore|tirunelveli|tamil\s*nadu|puducherry|pondicherry)/.test(
      low
    )
  ) {
    return {
      regionLabel: "Tamil Nadu & Puducherry",
      etaWindow: "1–3 working days",
      codAvailable: true,
      freeDeliveryAboveInr: 499,
      note: "Reaches most Tamil Nadu & Puducherry addresses within 1–3 working days.",
    };
  }

  if (
    /^5\d{5}/.test(pin) ||
    /^6[7-9]\d{4}/.test(pin) ||
    /(bengaluru|bangalore|karnataka|hyderabad|telangana|andhra|kerala|kochi|trivandrum)/.test(low)
  ) {
    return {
      regionLabel: "South India (KA / KL / AP / TS)",
      etaWindow: "2–4 working days",
      codAvailable: true,
      freeDeliveryAboveInr: 499,
      note: "Express South India courier reaches within 2–4 working days with pan-India COD.",
    };
  }

  return {
    regionLabel: raw ? "Pan-India Courier" : "Tamil Nadu & Pan-India",
    etaWindow: raw ? "4–6 working days" : "2–4 working days (1–2 days within TN)",
    codAvailable: true,
    freeDeliveryAboveInr: 499,
    note: raw
      ? "Pan-India courier typically delivers in 4–6 working days outside South India, with 100% COD."
      : "Delivered in 1–3 days across Tamil Nadu and 3–6 working days across India.",
  };
}

export interface VoiceCallRequest {
  callId: string;
  orderId: string;
  orderReference: string;
  customerName: string;
  customerPhone: string;
  phoneMasked: string;
  customerAddress?: string;
  customerHistorySummary?: string;
  deliveryEtaSummary?: string;
  leadType?: VoiceLeadType;
  shopName?: string;
  leadSource?: string;
  productSummary: string;
  approvedOrderTotal: number;
  currency: "INR";
  scenario?: VoiceCallScenario;
}

export interface VoiceCallResult {
  provider: VoiceProviderId;
  providerCallId: string;
  status: "queued" | "initiated" | "completed" | "failed";
  simulatedOutcome?: VoiceCallScenario;
  durationSeconds?: number;
  summary?: string;
  customerIntent?: string;
  humanHandoffRequired?: boolean;
  transcript?: VoiceTranscriptEntry[];
  error?: string;
}

export interface VoiceProvider {
  readonly id: VoiceProviderId;
  createOutboundCall(request: VoiceCallRequest): Promise<VoiceCallResult>;
}

export interface TamilReplyClassification {
  outcome: VoiceCallScenario | "clarify" | "question";
  confidence: number;
  intent: string;
  replyTamil: string;
  isFinal: boolean;
  humanHandoffRequired: boolean;
}

export interface TamilReplyOrderContext {
  customerName?: string;
  productSummary?: string;
  approvedOrderTotal?: number;
  customerAddress?: string;
}

export function formatApprovedInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `₹${safe.toLocaleString("en-IN")}`;
}

export interface CustomerHonorificResolution {
  gender: "male" | "female" | "unknown";
  honorific: "சார்" | "மேடம்" | "";
  honorificEn: "Sir" | "Madam" | "";
}

const FEMALE_EXPLICIT_RE = /\b(mrs|ms|miss|smt|madam|ma'am|mam|lady|sister|wife)\b|(மேடம்|அம்மா|அக்கா|மனைவி)/i;
const MALE_EXPLICIT_RE = /\b(mr|shri|sri|sir|bro|brother|husband)\b|(சார்|அண்ணா|கணவர்)/i;

const FEMALE_FIRST_NAMES = new Set([
  "anitha", "anita", "priya", "divya", "kavya", "kavitha", "lakshmi", "meena", "deepa",
  "nandhini", "nandini", "revathi", "subha", "swathi", "pavithra", "ramya", "sandhya",
  "keerthana", "keerthi", "janani", "aishwarya", "sneha", "shalini", "vani", "geetha",
  "kala", "chitra", "vidya", "padma", "uma", "mala", "kalyani", "gayathri", "harini",
  "bhavani", "dhanya", "eshwari", "fathima", "gouri", "hema", "indira", "jaya", "kamala",
  "latha", "madhu", "malathi", "mythili", "nithya", "pooja", "prema", "radha", "rekha",
  "roja", "sangeetha", "saranya", "shanthi", "shobha", "sita", "sowmya", "suganya",
  "sumathi", "tamilselvi", "thulasi", "vaishnavi", "vanitha", "vasanthi", "vijaya",
  "yamuna", "abarna", "abhinaya", "akshaya", "amutha", "ananya", "archana", "aruna",
  "brindha", "charulatha", "dharshini", "elakkiya", "gobika", "indhumathi", "jayanthi",
  "karpagam", "kasthuri", "kaveri", "kokila", "komathi", "krithika", "lavanya",
  "mahalakshmi", "megala", "menaka", "mohana", "monisha", "nivetha", "oviya", "padmini",
  "parvathi", "ponni", "praveena", "ragavi", "rajeshwari", "ranjani", "rasika",
  "renuka", "rohini", "rubini", "sadhana", "sahana", "selvi", "senthamarai", "sharmila",
  "sindhu", "sneka", "soundarya", "subbulakshmi", "sudha", "sujatha", "sumithra",
  "suriya", "susila", "thenmozhi", "thilagavathi", "vidhya", "vinodhini", "yashika",
]);

const MALE_FIRST_NAMES = new Set([
  "stephen", "saravanan", "kumar", "karthik", "karthikeyan", "rajesh", "ramesh", "suresh",
  "ganesh", "arun", "vijay", "ajith", "prakash", "prakhasham", "murugan", "senthil",
  "selvam", "vignesh", "dinesh", "bala", "balaji", "harish", "mani", "manikandan",
  "naveen", "praveen", "sathish", "vinoth", "vinod", "deepak", "ashok", "murali",
  "anand", "vivek", "kishore", "manoj", "gokul", "surya", "ravi", "raja", "rajan",
  "babu", "mohan", "vel", "velmurugan", "sundar", "prasad", "shankar", "krishnan",
  "natarajan", "subramanian", "palanisamy", "periyasamy", "thangavel", "arjun", "vikram",
  "sanjay", "rahul", "rohit", "ajay", "akil", "anbu", "aravind", "barath", "bharath",
  "chandru", "deva", "dhanush", "elango", "ezhil", "gopinath", "govind", "hari",
  "imran", "jagan", "jagadish", "jeeva", "kalai", "kannan", "kathir", "kavin",
  "kumaran", "logesh", "madhan", "mahesh", "manohar", "marimuthu", "mathan",
  "mugesh", "mukesh", "nandha", "naresh", "nithesh", "pandian", "parthiban",
  "prabhu", "pradeep", "pranav", "prem", "raghul", "raj", "rajkumar", "ram",
  "ramanan", "ramkumar", "ranjith", "rasu", "sabarish", "saran", "sarath",
  "sasikumar", "satish", "sekar", "selvakumar", "siva", "sivakumar", "srinivasan",
  "sri", "subash", "sudhakar", "sugumar", "thirumalai", "udhay", "varun",
  "vasanth", "venkat", "venkatesh", "vetri", "vimal", "vishnu", "yogesh",
]);

/**
 * Resolves polite Tamil honorific ("சார்" for male, "மேடம்" for female) from
 * customer name or conversational clues, avoiding mechanical "சார்/மேடம்" slashes.
 */
export function resolveCustomerHonorificTamil(
  customerName?: string,
  textHint?: string
): CustomerHonorificResolution {
  const combined = `${customerName || ""} ${textHint || ""}`.trim();
  if (FEMALE_EXPLICIT_RE.test(combined)) {
    return { gender: "female", honorific: "மேடம்", honorificEn: "Madam" };
  }
  if (MALE_EXPLICIT_RE.test(combined)) {
    return { gender: "male", honorific: "சார்", honorificEn: "Sir" };
  }

  const tokens = String(customerName || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  for (const w of tokens) {
    if (FEMALE_FIRST_NAMES.has(w)) {
      return { gender: "female", honorific: "மேடம்", honorificEn: "Madam" };
    }
    if (MALE_FIRST_NAMES.has(w)) {
      return { gender: "male", honorific: "சார்", honorificEn: "Sir" };
    }
  }

  const first = tokens[0] || "";
  if (
    /(devi|priya|lakshmi|valli|malar|selvi|rani|mathi|mozhi|kodi|amudha|srija|nisha|thini|shini)$/i.test(
      first
    )
  ) {
    return { gender: "female", honorific: "மேடம்", honorificEn: "Madam" };
  }
  if (
    /(kumar|raj|raja|babu|nathan|vel|sundar|prasad|shankar|krishnan|murugan|swamy|ganesh|samy|pandian|anand)$/i.test(
      first
    )
  ) {
    return { gender: "male", honorific: "சார்", honorificEn: "Sir" };
  }

  return { gender: "unknown", honorific: "", honorificEn: "" };
}

export function buildTamilGreetingPrompt(input: {
  customerName: string;
  productSummary: string;
  approvedOrderTotal: number;
  leadType?: VoiceLeadType;
  shopName?: string;
}): string {
  const rawName = (input.customerName || "").trim();
  const res = resolveCustomerHonorificTamil(rawName, input.shopName);
  const name = rawName && !/^(customer|guest|user|whatsapp customer)$/i.test(rawName)
    ? `${rawName}${res.honorific ? ` ${res.honorific}` : ""}`
    : res.honorific || "சார்";
  const summary = (input.productSummary || "உங்கள் பொருட்கள்").trim();
  const leadType = input.leadType || "order_confirm";

  if (leadType === "wholesale_qualify") {
    const biz = input.shopName?.trim() ? ` ${input.shopName.trim()} சார்பா` : "";
    return (
      `வணக்கம் ${name}! யாகா ஹோல்சேல்ல இருந்து பேசுறோங்க. ` +
      `நீங்க${biz} ${summary} பத்தி மொத்த விலை கேட்டிருந்தீங்க. ` +
      `உங்களுக்கு எத்தனை பீஸ் தேவைப்படுது, எந்த ஊர்-னு சொன்னா உடனே பெஸ்ட் ஹோல்சேல் ரேட் சொல்றேங்க.`
    );
  }

  if (leadType === "digital_qualify") {
    return (
      `வணக்கம் ${name}! யாகா டிஜிட்டல் நெக்ஸஸ்ல இருந்து பேசுறோங்க. ` +
      `நீங்க ${summary} பத்தி என்கொயரி போட்டிருந்தீங்க. ` +
      `உங்க பிசினஸுக்கு வெப்சைட் வேணுமா, இல்லை AI ரீல்ஸ் மற்றும் ஆட்ஸ் வேணுமாங்க?`
    );
  }

  if (leadType !== "order_confirm") {
    return (
      `வணக்கம் ${name}! யாகா குரூப்ல இருந்து பேசுறோங்க. ` +
      `நீங்க ${summary} பத்தி என்கொயரி போட்டிருந்தீங்க. ` +
      `அதோட ஆஃபர் விலையும் போட்டோவும் இப்போவே பார்க்கலாமாங்க, இல்லனா காம்போ ஆப்ஷன் சொல்லட்டுமா?`
    );
  }

  const total = formatApprovedInr(input.approvedOrderTotal);
  return (
    `வணக்கம் ${name}! நம்ம யாகா ஹாட் டீல்ஸ்ல இருந்து பேசுறோங்க. ` +
    `நீங்க ஆர்டர் பண்ணியிருக்கிற ${summary}-க்கு மொத்த ரேட் ${total} வருதுங்க. ` +
    `இதை இப்பவே கன்ஃபார்ம் பண்ணிக்கலாமா? ஆமாம்னு சொல்லுங்க, இல்லனா கேஷ் ஆன் டெலிவரி, டெலிவரி இல்ல வேற பொருளைப் பத்தியும் தாராளமா கேளுங்க.`
  );
}

export interface ParsedCallbackTime {
  scheduledAtMs: number;
  labelIst: string;
  explicitDateOrTime: boolean;
}

const IST_OFFSET_MS = 330 * 60 * 1000;

function formatIstDateTimeLabel(utcMs: number): string {
  const ist = new Date(utcMs + IST_OFFSET_MS);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = ist.getUTCDate();
  const mon = months[ist.getUTCMonth()] || "";
  const h24 = ist.getUTCHours();
  const m = ist.getUTCMinutes();
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${day} ${mon} ${h12}:${String(m).padStart(2, "0")} ${ampm} IST`;
}

/**
 * Parses natural English/Tamil/Tanglish callback timing requests into an exact UTC ms
 * aligned to IST calling hours (e.g. "tomorrow", "நாளை மாலை", "after 2 hours", "evening 6 PM").
 */
export function parseRequestedCallbackIstMs(
  rawText: string,
  nowMs = Date.now(),
  callingHours: { start: number; end: number } = { start: 9, end: 20 }
): ParsedCallbackTime | null {
  const text = String(rawText || "").trim();
  const lower = text.toLowerCase();
  if (!text) return null;

  const startHour = Math.max(6, Math.min(21, Math.round(callingHours.start ?? 9)));
  const endHour = Math.max(startHour + 1, Math.min(22, Math.round(callingHours.end ?? 20)));

  const buildIstUtc = (dayOffset: number, hour24: number, minute = 0): number => {
    const nowIst = new Date(nowMs + IST_OFFSET_MS);
    return (
      Date.UTC(
        nowIst.getUTCFullYear(),
        nowIst.getUTCMonth(),
        nowIst.getUTCDate() + dayOffset,
        hour24,
        minute,
        0,
        0
      ) - IST_OFFSET_MS
    );
  };

  const clampToIstWindow = (candidateMs: number): number => {
    const candIst = new Date(candidateMs + IST_OFFSET_MS);
    const h = candIst.getUTCHours();
    if (h < startHour) {
      return (
        Date.UTC(candIst.getUTCFullYear(), candIst.getUTCMonth(), candIst.getUTCDate(), startHour, 0, 0, 0) -
        IST_OFFSET_MS
      );
    }
    if (h >= endHour) {
      return (
        Date.UTC(candIst.getUTCFullYear(), candIst.getUTCMonth(), candIst.getUTCDate() + 1, startHour, 30, 0, 0) -
        IST_OFFSET_MS
      );
    }
    return candidateMs;
  };

  // 1. Relative duration: "after 2 hours", "2 மணி நேரம் கழிச்சு", "after 45 mins"
  const relHourMatch =
    lower.match(/(?:after|in)\s*(\d{1,2})\s*(?:hours?|hrs?|hr)\b/) ||
    text.match(/(\d{1,2})\s*மணி\s*நேரம்(?:\s*(?:கழிச்சு|அப்புறம்))?/);
  if (relHourMatch) {
    const hrs = Math.max(1, Math.min(72, Number(relHourMatch[1]) || 1));
    const ts = clampToIstWindow(nowMs + hrs * 3_600_000);
    return { scheduledAtMs: ts, labelIst: formatIstDateTimeLabel(ts), explicitDateOrTime: true };
  }
  const relMinMatch =
    lower.match(/(?:after|in)\s*(\d{1,3})\s*(?:minutes?|mins?|min)\b/) ||
    text.match(/(\d{1,3})\s*நிமி(?:ஷம்|டம்)/);
  if (relMinMatch) {
    const mins = Math.max(10, Math.min(720, Number(relMinMatch[1]) || 30));
    const ts = clampToIstWindow(nowMs + mins * 60_000);
    return { scheduledAtMs: ts, labelIst: formatIstDateTimeLabel(ts), explicitDateOrTime: true };
  }

  // 2. Day offset detection
  const hasDayAfter =
    /\bday\s*after\s*tomorrow\b/.test(lower) || /நாளை\s*மறுநாள்/.test(text);
  const hasTomorrow =
    !hasDayAfter &&
    (/\b(tomorrow|tommorow|tomorow|tmrw|tmw|next day)\b/.test(lower) ||
      /(நாளை|நாளைக்கு|நாளைய)/.test(text));
  const hasToday =
    /\b(today|this evening|tonight|this afternoon)\b/.test(lower) ||
    /(இன்று|இன்னைக்கு|இப்பவே|இன்று மாலை)/.test(text);

  // 3. Explicit clock time detection (e.g. "6 pm", "10:30 am", "மாலை 5 மணி", "at 11")
  const ampmMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  const tamilClockMatch = text.match(/(\d{1,2})(?::(\d{2}))?\s*மணி/);
  const atHourMatch = !ampmMatch ? lower.match(/\bat\s*(\d{1,2})(?::(\d{2}))?\b/) : null;

  const isMorning = /\b(morning|mrng)\b/.test(lower) || /காலை/.test(text);
  const isAfternoon = /\b(afternoon|noon)\b/.test(lower) || /மதியம்/.test(text);
  const isEvening = /\b(evening|evng|night)\b/.test(lower) || /(மாலை|சாயங்காலம்|இரவு)/.test(text);

  let targetHour: number | null = null;
  let targetMin = 0;

  if (ampmMatch) {
    let h = Number(ampmMatch[1]) || 10;
    targetMin = Number(ampmMatch[2]) || 0;
    if (ampmMatch[3] === "pm" && h < 12) h += 12;
    if (ampmMatch[3] === "am" && h === 12) h = 0;
    targetHour = h;
  } else if (tamilClockMatch || atHourMatch) {
    const m = tamilClockMatch || atHourMatch!;
    let h = Number(m[1]) || 10;
    targetMin = Number(m[2]) || 0;
    if ((isEvening || isAfternoon) && h >= 1 && h < 12) {
      h += 12;
    } else if (!isMorning && h >= 1 && h <= 7) {
      h += 12;
    }
    targetHour = h;
  } else if (isMorning) {
    targetHour = 10;
  } else if (isAfternoon) {
    targetHour = 14;
  } else if (isEvening) {
    targetHour = 17;
    targetMin = 30;
  }

  if (!hasDayAfter && !hasTomorrow && !hasToday && targetHour === null) {
    return null;
  }

  let dayOffset = hasDayAfter ? 2 : hasTomorrow ? 1 : 0;
  const resolvedHour = targetHour !== null ? targetHour : 10;
  const resolvedMin = targetMin;

  let candidateMs = buildIstUtc(dayOffset, resolvedHour, resolvedMin);
  if (dayOffset === 0 && candidateMs <= nowMs + 5 * 60_000) {
    // Same-day clock/part already passed -> roll cleanly to next day
    dayOffset = 1;
    candidateMs = buildIstUtc(dayOffset, resolvedHour, resolvedMin);
  }
  const safeMs = clampToIstWindow(candidateMs);
  return {
    scheduledAtMs: safeMs,
    labelIst: formatIstDateTimeLabel(safeMs),
    explicitDateOrTime: true,
  };
}

/**
 * Deterministic Tamil / Tanglish / English customer reply classifier used by
 * Stage A ₹0 interactive mic & text simulator. Handles COD, delivery, price,
 * and return questions cleanly before escalating ambiguous speech.
 */
export function classifyTamilCustomerReply(
  rawText: string,
  turnNumber = 1,
  orderCtx?: TamilReplyOrderContext
): TamilReplyClassification {
  const text = String(rawText || "").trim();
  const lower = text.toLowerCase();

  const matches = (patterns: RegExp[]): boolean =>
    patterns.some((rx) => rx.test(lower) || rx.test(text));

  // Prioritize explicit human escalation and cancellation/decline before confirmation
  // so phrases like "no confirm" or "talk to human first" never accidentally confirm.
  const requestedCb = parseRequestedCallbackIstMs(text);
  const explicitHumanStaffOnly = matches([
    /\b(human|person|manager|agent|staff|owner|representative|support|customer care|talk to someone)\b/,
    /(மனிதர்|மனுஷங்க|மேனேஜர்|யாராவது|நபர்|ஓனர்|கஸ்டமர் கேர்|ஸ்டாஃப்|ஆள் கிட்ட)/,
  ]);

  if (
    explicitHumanStaffOnly ||
    (!requestedCb &&
      matches([/\bcallback\b/, /(பேசணும்|கால் பேக்)/]))
  ) {
    return {
      outcome: "human_handoff",
      confidence: 0.94,
      intent: "human_requested",
      replyTamil:
        "சரிங்க, உடனே எங்க சேல்ஸ் டீம்ல இருந்து உங்களுக்கு கால் பண்ணுவாங்க. நன்றி!",
      isFinal: true,
      humanHandoffRequired: true,
    };
  }

  if (
    matches([
      /\b(cancel|no|not now|dont want|don't want|wrong|mistake|reject|decline|stop)\b/,
      /(வேண்டாம்|வேணாம்|கேன்சல்|இல்லை|தவறு|ஆர்டர் பண்ணல|ரத்து|தேவையில்லை)/,
    ])
  ) {
    return {
      outcome: "declined",
      confidence: 0.91,
      intent: "customer_declined",
      replyTamil:
        "புரிஞ்சுதுங்க. உடனே கேன்சல் பண்ணாம எங்க டீம் உங்களிடம் பேசி உறுதிப்படுத்துவாங்க. நன்றி!",
      isFinal: true,
      humanHandoffRequired: true,
    };
  }

  if (
    requestedCb ||
    matches([
      /\b(busy|later|driving|meeting|work|call later|after some time|evening|tomorrow|call me back)\b/,
      /(பிஸி|அப்புறம்|அப்புறமா|வேலை|நேரம் இல்ல|பிறகு|மாலை|நாளை|வெளிய இருக்கேன்|வண்டில இருக்கேன்)/,
    ])
  ) {
    return {
      outcome: "busy",
      confidence: 0.9,
      intent: requestedCb ? "customer_callback_scheduled" : "customer_busy",
      replyTamil: requestedCb
        ? `சரிங்க, ${requestedCb.labelIst}-க்கு தானாகவே மறுபடியும் கால் பண்ணுறோம். நன்றி!`
        : "சரிங்க, பரவாயில்லை. கொஞ்ச நேரம் கழிச்சு மறுபடியும் கூப்பிடுறோம். நன்றி!",
      isFinal: true,
      humanHandoffRequired: false,
    };
  }

  const orderTag = orderCtx?.productSummary
    ? ` (${orderCtx.productSummary}, ${formatApprovedInr(orderCtx.approvedOrderTotal || 0)})`
    : "";

  const totalInr = Math.round(Number(orderCtx?.approvedOrderTotal || 0));
  const { honorific } = resolveCustomerHonorificTamil(orderCtx?.customerName, text);
  const politeCall = honorific ? ` ${honorific}` : "";

  // Persuasive sales objection handlers (keep session open + reframe value/risk instead of aborting)
  if (
    matches([
      /\b(yochichu|think|decide|ask family|ask wife|ask husband|let me check|not sure|doubt)\b/,
      /(யோசிச்சு|யோசிக்கணும்|வீட்ல கேட்டு|குடும்பத்தோட|டவுட்|தயக்கம்|பிறகு பார்க்கலாம்)/,
    ])
  ) {
    return {
      outcome: "question",
      confidence: 0.9,
      intent: "objection_hesitation",
      replyTamil: `பரவாயில்லைங்க${politeCall}! விலை பத்தியா, பொருள் போட்டோ பார்க்கணுமா, இல்ல டெலிவரி நேரமா — எதுல சின்ன தயக்கம்னு சொன்னா உடனே தெளிவுபடுத்துறேங்க. கீழ இருக்குற ஆப்ஷன்ல கூட தட்டலாங்க!`,
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  if (
    matches([
      /\b(expensive|costly|too high|high price|reduce|discount|less|kammi|athigam|cheaper|bargain)\b/,
      /(அதிகம்|விலை அதிக|கம்மி பண்ண|குறைக்க|தள்ளுபடி|வெளியில கம்மி|பட்ஜெட்)/,
    ])
  ) {
    const shipTip =
      totalInr > 0 && totalInr < 499
        ? ` இன்னொரு ₹${499 - totalInr}+ சின்ன பொருள் சேர்த்தீங்கன்னா ₹60 டெலிவரி சார்ஜ் முழுசா மிச்சமாகி ஃப்ரீ டெலிவரி கிடைக்குங்க!`
        : ` ₹499 மேல ஃப்ரீ டெலிவரியும் 100% கைல வாங்கி பணம் தர்ற வசதியும் சேர்ந்து வருதுங்க!`;
    return {
      outcome: "question",
      confidence: 0.91,
      intent: "objection_price",
      replyTamil: `நல்ல கேள்விங்க! நம்ம ஹாட் டீல் விலை ஏற்கனவே எம்ஆர்பி ரேட்டை விட மிகக் குறைவான நேரடி ஆஃபர் விலைதான்.${shipTip} உங்க ஆர்டர்${orderTag} கன்ஃபார்ம் பண்ணிக்கலாமா?`,
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  if (
    matches([
      /\b(original|fake|genuine|real photo|send photo|photo|pic|picture|damage|trust|trusted|quality ok)\b/,
      /(ஒரிஜினல்|போலி|நல்லா இருக்குமா|போட்டோ|படம்|நம்பலாமா|டேமேஜ்|கெட்டுப் போனா)/,
    ])
  ) {
    return {
      outcome: "question",
      confidence: 0.92,
      intent: "objection_trust",
      replyTamil: `கொஞ்சம் கூட பயப்பட வேண்டாங்க! செந்துறை நேரடி ஷோரூம்ல இருந்து பக்காவா செக் பண்ணி அனுப்புறோம் — வீட்டுல பார்சல் கைக்கு வந்ததுக்கு அப்புறம் பணம் கொடுத்தா போதும், மூணு நாள் ஃப்ரீ ரீப்ளேஸ்மென்ட்டும் உண்டுங்க. இப்போவே கன்ஃபார்ம் பண்ணலாமா?`,
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  // Common customer pre-confirmation questions (keep call open so they can confirm next)
  if (
    matches([
      /\b(cod|cash on delivery|cash|pay on delivery|upi|gpay|phonepe|paytm|payment|pay)\b/,
      /(கேஷ் ஆன் டெலிவரி|சிஓடி|சி\.?ஓ\.?டி|கையில் பணம்|டெலிவரிக்கு பணம்|பணம் கொடுக்க|ஜிபே|யுபிஐ|பேமெண்ட்|கொடுக்கலாமா)/,
    ])
  ) {
    return {
      outcome: "question",
      confidence: 0.93,
      intent: "faq_cod",
      replyTamil: `ஆமாங்க! நம்மலிட்ட கேஷ் ஆன் டெலிவரி, ஜிபே வசதி எல்லாமே இருக்குங்க. பொருள் கைக்கு வந்ததுக்கு அப்புறம் பணம் கொடுத்தா போதும். உங்க ஆர்டர்${orderTag} கன்ஃபார்ம் பண்ணிக்கலாமா?`,
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  if (
    matches([
      /\b(delivery|deliver|shipping|ship|when|how many days|courier|dispatch|free delivery|charges?|eppo|days)\b/,
      /(டெலிவரி|எப்போ|எப்ப வரும்|எத்தனை நாள்|ஷிப்பிங்|சார்ஜ்|கொரியர்|ஃப்ரீ டெலிவரி)/,
    ])
  ) {
    return {
      outcome: "question",
      confidence: 0.92,
      intent: "faq_delivery",
      replyTamil: `கண்டிப்பா ரெண்டு முதல் நாலு நாளுக்குள்ள உங்க வீடு தேடி டெலிவரி வந்துருங்க. ₹499-க்கு மேல வாங்குனா ஃப்ரீ டெலிவரியும் உண்டுங்க. இந்த ஆர்டர்${orderTag} கன்ஃபார்ம் பண்ணலாமா?`,
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  if (
    matches([
      /\b(price|amount|total|cost|rate|how much|what product|which product|item|details|address|pincode)\b/,
      /(விலை|எவ்வளவு|மொத்தம்|என்ன பொருள்|ஆர்டர் விவரம்|முகவரி|பின்கோடு|பிரைஸ்|டோட்டல்)/,
    ])
  ) {
    const addrNote = orderCtx?.customerAddress ? ` அட்ரஸ்: ${orderCtx.customerAddress}.` : "";
    return {
      outcome: "question",
      confidence: 0.92,
      intent: "faq_order_details",
      replyTamil: `உங்க ஆர்டர் விவரம்${orderTag}.${addrNote} இதை கன்ஃபார்ம் பண்ணிக்கலாமாங்க?`,
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  if (
    matches([
      /\b(return|refund|exchange|replace|warranty|guarantee|quality|original)\b/,
      /(ரிட்டர்ன்|மாற்றலாமா|வாரண்டி|கேரண்டி|தரம்|நல்லா இருக்குமா|ஒரிஜினல்)/,
    ])
  ) {
    return {
      outcome: "question",
      confidence: 0.9,
      intent: "faq_return_warranty",
      replyTamil: `கொஞ்சம் கூட யோசிக்க வேண்டாங்க! எல்லாப் பொருளும் பக்காவா தரம் செக் பண்ணி அனுப்புறோம், மூணு நாள் ரிட்டர்ன் வசதியும் இருக்குங்க. உங்க ஆர்டர்${orderTag} கன்ஃபார்ம் பண்ணலாமா?`,
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  if (
    matches([
      /\b(yes|yeah|yup|confirm|confirmed|ok|okay|sure|proceed|send|deliver|correct)\b/,
      /(ஆமாம்|ஆமா|சரி|ஓகே|கன்ஃபார்ம்|உறுதி|அனுப்புங்க|பண்ணுங்க|கொண்டு வாங்க|போடுங்க|பண்ணிருங்க)/,
    ])
  ) {
    return {
      outcome: "confirmed",
      confidence: 0.95,
      intent: "order_confirmed",
      replyTamil:
        "ரொம்ப நன்றிங்க! உங்க ஆர்டர் பக்காவா கன்ஃபார்ம் ஆயிடுச்சுங்க. முழு விவரத்தை உடனே வாட்ஸ்அப்ல அனுப்புறோம். நன்றிங்க!",
      isFinal: true,
      humanHandoffRequired: false,
    };
  }

  if (turnNumber <= 2 && text.length > 0) {
    return {
      outcome: "clarify",
      confidence: 0.45,
      intent: "needs_clarification",
      replyTamil:
        "சரியா கேக்கலங்க. ஆர்டர் கன்ஃபார்ம் பண்ண ஆமாம் சொல்லுங்க, இல்லனா COD பத்தி கேளுங்க.",
      isFinal: false,
      humanHandoffRequired: false,
    };
  }

  return {
    outcome: "unclear",
    confidence: 0.35,
    intent: "unclear_response",
    replyTamil:
      "மன்னிக்கவும், குரல் சரியா கேக்கல. எங்க சேல்ஸ் டீம் நேரடியா கால் பண்ணுவாங்க. நன்றி!",
    isFinal: true,
    humanHandoffRequired: true,
  };
}

function buildScenarioTranscript(
  request: VoiceCallRequest,
  scenario: VoiceCallScenario,
  nowMs: number
): {
  transcript: VoiceTranscriptEntry[];
  durationSeconds: number;
  summary: string;
  customerIntent: string;
  humanHandoffRequired: boolean;
  status: VoiceCallResult["status"];
} {
  const opening = buildTamilGreetingPrompt({
    customerName: request.customerName,
    productSummary: request.productSummary,
    approvedOrderTotal: request.approvedOrderTotal,
  });

  if (scenario === "no_answer") {
    return {
      status: "completed",
      durationSeconds: 0,
      summary: "Mock PSTN ring timed out — customer did not answer.",
      customerIntent: "no_answer",
      humanHandoffRequired: false,
      transcript: [
        {
          speaker: "system",
          text: `Outbound call to ${request.phoneMasked} rang without answer (simulated).`,
          occurredAt: nowMs,
        },
      ],
    };
  }

  const scenarioReplies: Record<Exclude<VoiceCallScenario, "no_answer">, {
    customer: string;
    agentEnd: string;
    durationSeconds: number;
    summary: string;
    intent: string;
    handoff: boolean;
  }> = {
    confirmed: {
      customer: "ஆமாம், அதான் நான் ஆர்டர் பண்ணினேன். Confirm பண்ணுங்க.",
      agentEnd:
        "மிக்க நன்றி! உங்கள் ஆர்டர் உறுதி செய்யப்பட்டது. Confirmation விவரம் WhatsApp-ல் அனுப்பப்படுகிறது.",
      durationSeconds: 38,
      summary: `Customer confirmed ${request.productSummary} (${formatApprovedInr(
        request.approvedOrderTotal
      )}) in Tamil.`,
      intent: "order_confirmed",
      handoff: false,
    },
    busy: {
      customer: "இப்போ கொஞ்சம் பிஸியா இருக்கேன், அப்புறம் கூப்பிடுங்க.",
      agentEnd: "சரிங்க, 30 நிமிடம் கழித்து மீண்டும் அழைக்கிறோம். நன்றி!",
      durationSeconds: 21,
      summary: "Customer is currently busy; scheduled retry callback.",
      intent: "customer_busy",
      handoff: false,
    },
    declined: {
      customer: "வேண்டாம், இந்த ஆர்டர் எனக்கு இப்போது தேவையில்லை.",
      agentEnd:
        "புரிந்துகொண்டேன். எங்கள் விற்பனை குழு உங்களிடம் பேசி உறுதிப்படுத்தும். நன்றி!",
      durationSeconds: 27,
      summary: "Customer declined during call; held safely for human review.",
      intent: "customer_declined",
      handoff: true,
    },
    human_handoff: {
      customer: "Delivery time பத்தி பேசணும், Manager கிட்ட கொடுங்க.",
      agentEnd:
        "சரிங்க, உடனே எங்கள் Human Sales Representative உங்களை அழைப்பார். நன்றி!",
      durationSeconds: 29,
      summary: "Customer requested a human agent for delivery details.",
      intent: "human_requested",
      handoff: true,
    },
    unclear: {
      customer: "ஹலோ... சத்தம் சரியா கேக்கல...",
      agentEnd:
        "மன்னிக்கவும், சிக்னல் சரியில்லை. எங்கள் குழு நேரடியாக உங்களைத் தொடர்பு கொள்வார்கள்.",
      durationSeconds: 24,
      summary: "Ambiguous/noisy Tamil response; escalated for human review.",
      intent: "unclear_response",
      handoff: true,
    },
  };

  const detail = scenarioReplies[scenario];
  return {
    status: "completed",
    durationSeconds: detail.durationSeconds,
    summary: detail.summary,
    customerIntent: detail.intent,
    humanHandoffRequired: detail.handoff,
    transcript: [
      { speaker: "agent", text: opening, occurredAt: nowMs },
      { speaker: "customer", text: detail.customer, occurredAt: nowMs + 8000 },
      { speaker: "agent", text: detail.agentEnd, occurredAt: nowMs + 14000 },
    ],
  };
}

/**
 * Free ₹0 MockVoiceProvider — produces full Tamil transcripts and outcomes
 * without hitting any paid voice AI or Indian telephony carrier.
 */
export class MockVoiceProvider implements VoiceProvider {
  readonly id: VoiceProviderId = "mock";

  async createOutboundCall(request: VoiceCallRequest): Promise<VoiceCallResult> {
    const scenario: VoiceCallScenario = request.scenario || "confirmed";
    const nowMs = Date.now();
    const sim = buildScenarioTranscript(request, scenario, nowMs);
    return {
      provider: "mock",
      providerCallId: `mock_call_${request.callId}`,
      status: sim.status,
      simulatedOutcome: scenario,
      durationSeconds: sim.durationSeconds,
      summary: sim.summary,
      customerIntent: sim.customerIntent,
      humanHandoffRequired: sim.humanHandoffRequired,
      transcript: sim.transcript,
    };
  }
}

function toE164IndianPhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length >= 11 && digits.startsWith("91")) return `+${digits}`;
  return `+${digits}`;
}

export function getVoiceTelephonyReadiness(): {
  voiceCallsEnabled: boolean;
  bolnaConfigured: boolean;
  exotelConfigured: boolean;
  exotelFlowConfigured: boolean;
} {
  return {
    voiceCallsEnabled: process.env.VOICE_CALLS_ENABLED === "true",
    bolnaConfigured: Boolean(
      process.env.BOLNA_API_KEY?.trim() && process.env.BOLNA_AGENT_ID?.trim()
    ),
    exotelConfigured: Boolean(
      process.env.EXOTEL_ACCOUNT_SID?.trim() &&
        process.env.EXOTEL_API_KEY?.trim() &&
        process.env.EXOTEL_API_TOKEN?.trim() &&
        process.env.EXOTEL_CALLER_ID?.trim()
    ),
    exotelFlowConfigured: Boolean(process.env.EXOTEL_FLOW_URL?.trim()),
  };
}

class BolnaVoiceProvider implements VoiceProvider {
  readonly id: VoiceProviderId = "bolna";

  async createOutboundCall(request: VoiceCallRequest): Promise<VoiceCallResult> {
    if (process.env.VOICE_CALLS_ENABLED !== "true") {
      return {
        provider: "bolna",
        providerCallId: `blocked_bolna_${Date.now()}`,
        status: "failed",
        error: 'Real outbound calls are locked off (VOICE_CALLS_ENABLED != "true").',
      };
    }

    const apiKey = process.env.BOLNA_API_KEY?.trim() || "";
    const agentId = process.env.BOLNA_AGENT_ID?.trim() || "";
    const fromPhone = process.env.BOLNA_FROM_PHONE?.trim() || "";
    if (!apiKey || !agentId) {
      return {
        provider: "bolna",
        providerCallId: `unconfigured_bolna_${Date.now()}`,
        status: "failed",
        error: "Missing BOLNA_API_KEY or BOLNA_AGENT_ID in server environment.",
      };
    }

    const recipient = toE164IndianPhone(request.customerPhone);
    try {
      const payload: Record<string, unknown> = {
        agent_id: agentId,
        recipient_phone_number: recipient,
        user_data: {
          order_id: request.orderId,
          order_ref: request.orderReference,
          call_id: request.callId,
          customer_name: request.customerName || "Customer",
          customer_phone: recipient,
          customer_address:
            request.customerAddress?.trim() ||
            "Delivery address recorded at checkout (ask customer to confirm pincode/street if needed)",
          customer_history:
            request.customerHistorySummary?.trim() || "New checkout customer",
          delivery_eta:
            request.deliveryEtaSummary?.trim() ||
            estimateIndiaDeliveryEta(request.customerAddress).etaWindow,
          lead_type: request.leadType || "order_confirm",
          lead_source: request.leadSource || "website_checkout",
          customer_shop_name: request.shopName || "",
          order_channel: request.leadSource || "YAGA Hot Deals Website (yagagroup.vercel.app)",
          product_summary: request.productSummary,
          order_total: String(request.approvedOrderTotal),
          currency: request.currency,
          shop_name: "YAGA HOT DEALS",
          tamil_greeting: buildTamilGreetingPrompt({
            customerName: request.customerName,
            productSummary: request.productSummary,
            approvedOrderTotal: request.approvedOrderTotal,
            leadType: request.leadType,
            shopName: request.shopName,
          }),
        },
      };
      if (fromPhone) {
        payload.from_phone_number = toE164IndianPhone(fromPhone);
      }

      const res = await fetch("https://api.bolna.ai/call", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        execution_id?: string;
        call_id?: string;
        id?: string;
        status?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        return {
          provider: "bolna",
          providerCallId: `bolna_err_${request.callId}`,
          status: "failed",
          error: data.message || data.error || `Bolna API HTTP ${res.status}`,
        };
      }
      const providerCallId = data.execution_id || data.call_id || data.id || request.callId;
      return {
        provider: "bolna",
        providerCallId,
        status: "initiated",
        summary: `Bolna AI real 2-way Tamil call initiated to ${request.phoneMasked}.`,
        customerIntent: "awaiting_webhook",
      };
    } catch (err) {
      return {
        provider: "bolna",
        providerCallId: `bolna_err_${request.callId}`,
        status: "failed",
        error: err instanceof Error ? err.message : "Bolna call request failed",
      };
    }
  }
}

class ExotelVoiceProvider implements VoiceProvider {
  readonly id: VoiceProviderId = "exotel";

  async createOutboundCall(request: VoiceCallRequest): Promise<VoiceCallResult> {
    if (process.env.VOICE_CALLS_ENABLED !== "true") {
      return {
        provider: "exotel",
        providerCallId: `blocked_exotel_${Date.now()}`,
        status: "failed",
        error: 'Real outbound calls are locked off (VOICE_CALLS_ENABLED != "true").',
      };
    }

    const sid = process.env.EXOTEL_ACCOUNT_SID?.trim() || "";
    const apiKey = process.env.EXOTEL_API_KEY?.trim() || "";
    const apiToken = process.env.EXOTEL_API_TOKEN?.trim() || "";
    const callerId = process.env.EXOTEL_CALLER_ID?.trim() || "";
    const subdomain = process.env.EXOTEL_SUBDOMAIN?.trim() || "api.in.exotel.com";
    const flowUrl = process.env.EXOTEL_FLOW_URL?.trim() || "";

    if (!sid || !apiKey || !apiToken || !callerId || !flowUrl) {
      return {
        provider: "exotel",
        providerCallId: `unconfigured_exotel_${Date.now()}`,
        status: "failed",
        error:
          "Missing Exotel config (EXOTEL_ACCOUNT_SID, EXOTEL_API_KEY, EXOTEL_API_TOKEN, EXOTEL_CALLER_ID, EXOTEL_FLOW_URL).",
      };
    }

    const baseSite = (
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://yagagroup.vercel.app"
    ).replace(/\/$/, "");
    const hookSecret =
      process.env.EXOTEL_WEBHOOK_SECRET?.trim() || process.env.VOICE_WEBHOOK_SECRET?.trim() || "";
    const statusCallback = hookSecret
      ? `${baseSite}/api/voice/webhooks/exotel?secret=${encodeURIComponent(hookSecret)}`
      : `${baseSite}/api/voice/webhooks/exotel`;

    const form = new URLSearchParams({
      From: toE164IndianPhone(request.customerPhone),
      CallerId: callerId,
      Url: flowUrl,
      CustomField: `orderId=${request.orderId}|callId=${request.callId}`,
      StatusCallback: statusCallback,
      "StatusCallbackEvents[0]": "terminal",
    });

    const auth = Buffer.from(`${apiKey}:${apiToken}`, "utf8").toString("base64");
    try {
      const res = await fetch(
        `https://${subdomain}/v1/Accounts/${encodeURIComponent(sid)}/Calls/connect.json`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${auth}`,
          },
          signal: AbortSignal.timeout(12000),
          body: form,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        Call?: { Sid?: string; Status?: string };
        RestException?: { Message?: string };
      };
      if (!res.ok || !data.Call?.Sid) {
        return {
          provider: "exotel",
          providerCallId: `exotel_err_${request.callId}`,
          status: "failed",
          error: data.RestException?.Message || `Exotel API HTTP ${res.status}`,
        };
      }
      return {
        provider: "exotel",
        providerCallId: data.Call.Sid,
        status: "initiated",
        summary: `Exotel trial mobile call initiated to ${request.phoneMasked} (Sid: ${data.Call.Sid}).`,
        customerIntent: "awaiting_webhook",
      };
    } catch (err) {
      return {
        provider: "exotel",
        providerCallId: `exotel_err_${request.callId}`,
        status: "failed",
        error: err instanceof Error ? err.message : "Exotel connect request failed",
      };
    }
  }
}

class GuardedPaidProvider implements VoiceProvider {
  readonly id: Exclude<VoiceProviderId, "mock">;

  constructor(id: Exclude<VoiceProviderId, "mock">) {
    this.id = id;
  }

  async createOutboundCall(): Promise<VoiceCallResult> {
    const enabled = process.env.VOICE_CALLS_ENABLED === "true";
    const reason = enabled
      ? `Provider "${this.id}" adapter is reserved for Stage B pilot onboarding after KYC & SIP testing.`
      : `Real outbound calls are locked off (VOICE_CALLS_ENABLED != "true"). Use MockVoiceProvider in Stage A.`;
    return {
      provider: this.id,
      providerCallId: `blocked_${this.id}_${Date.now()}`,
      status: "failed",
      error: reason,
    };
  }
}

export function getVoiceProvider(providerId: VoiceProviderId = "mock"): VoiceProvider {
  if (providerId === "mock") return new MockVoiceProvider();
  if (process.env.VOICE_CALLS_ENABLED !== "true") {
    return new GuardedPaidProvider(providerId);
  }
  if (providerId === "bolna") return new BolnaVoiceProvider();
  if (providerId === "exotel") return new ExotelVoiceProvider();
  return new GuardedPaidProvider(providerId);
}

export interface BolnaWalletStatus {
  configured: boolean;
  ok: boolean;
  walletCredits: number | null;
  lowBalance: boolean;
  lowBalanceThreshold: number;
  fetchedAt: number;
  error?: string;
}

const BOLNA_LOW_CREDITS_THRESHOLD = 10;
const WALLET_CACHE_TTL_MS = 60_000;
let cachedBolnaWallet: BolnaWalletStatus | null = null;

export function clearBolnaWalletCacheForTests(): void {
  cachedBolnaWallet = null;
}

/**
 * Fetches live Bolna account credit balance (`GET https://api.bolna.ai/me`)
 * with a 60s cache. Never leaks account email/credentials into UI payloads.
 */
export async function fetchBolnaWalletStatus(options?: {
  forceRefresh?: boolean;
  nowMs?: number;
}): Promise<BolnaWalletStatus> {
  const nowMs = options?.nowMs ?? Date.now();
  const apiKey = process.env.BOLNA_API_KEY?.trim() || "";
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      walletCredits: null,
      lowBalance: false,
      lowBalanceThreshold: BOLNA_LOW_CREDITS_THRESHOLD,
      fetchedAt: nowMs,
      error: "BOLNA_API_KEY not configured",
    };
  }

  if (
    !options?.forceRefresh &&
    cachedBolnaWallet &&
    nowMs - cachedBolnaWallet.fetchedAt < WALLET_CACHE_TTL_MS
  ) {
    return cachedBolnaWallet;
  }

  try {
    const res = await fetch("https://api.bolna.ai/me", {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as { wallet?: unknown; message?: string };
    const walletNum = Number(data.wallet);
    if (!res.ok || !Number.isFinite(walletNum)) {
      return {
        configured: true,
        ok: false,
        walletCredits: null,
        lowBalance: false,
        lowBalanceThreshold: BOLNA_LOW_CREDITS_THRESHOLD,
        fetchedAt: nowMs,
        error: data.message || `HTTP ${res.status}`,
      };
    }

    const result: BolnaWalletStatus = {
      configured: true,
      ok: true,
      walletCredits: Math.round(walletNum * 100) / 100,
      lowBalance: walletNum < BOLNA_LOW_CREDITS_THRESHOLD,
      lowBalanceThreshold: BOLNA_LOW_CREDITS_THRESHOLD,
      fetchedAt: nowMs,
    };
    cachedBolnaWallet = result;
    return result;
  } catch (err) {
    return {
      configured: true,
      ok: false,
      walletCredits: null,
      lowBalance: false,
      lowBalanceThreshold: BOLNA_LOW_CREDITS_THRESHOLD,
      fetchedAt: nowMs,
      error: err instanceof Error ? err.message : "Wallet fetch failed",
    };
  }
}

/** Parses Bolna line-based transcript string into structured VoiceTranscriptEntry turns. */
export function parseBolnaTranscriptText(
  rawTranscript: unknown,
  baseTs = Date.now()
): VoiceTranscriptEntry[] {
  if (Array.isArray(rawTranscript)) {
    return rawTranscript
      .filter((t) => t && typeof t === "object" && typeof (t as { text?: unknown }).text === "string")
      .map((t, idx) => {
        const entry = t as { speaker?: string; role?: string; text: string; occurredAt?: number };
        const role = String(entry.speaker || entry.role || "").toLowerCase();
        const speaker: VoiceTurnSpeaker =
          role === "user" || role === "customer"
            ? "customer"
            : role === "system"
            ? "system"
            : "agent";
        return {
          speaker,
          text: entry.text.trim(),
          occurredAt: Number(entry.occurredAt) || baseTs + idx * 3000,
        };
      });
  }

  const text = typeof rawTranscript === "string" ? rawTranscript.trim() : "";
  if (!text) return [];

  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 40)
    .map((line, idx) => {
      const m = line.match(/^(assistant|agent|user|customer|system)\s*:\s*(.+)$/i);
      if (m) {
        const who = m[1].toLowerCase();
        const speaker: VoiceTurnSpeaker =
          who === "user" || who === "customer"
            ? "customer"
            : who === "system"
            ? "system"
            : "agent";
        return { speaker, text: m[2].trim(), occurredAt: baseTs + idx * 3000 };
      }
      return { speaker: "system", text: line, occurredAt: baseTs + idx * 3000 };
    });
}

export function extractProviderCallCost(body: Record<string, unknown>): number {
  const telephony = (body.telephony_data as Record<string, unknown> | undefined) || {};
  const breakdown = (body.cost_breakdown as Record<string, unknown> | undefined) || {};
  const raw =
    body.total_cost ??
    body.costAmount ??
    body.cost ??
    telephony.cost ??
    breakdown.total ??
    0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : 0;
}

export function inferOutcomeFromProviderPayload(
  provider: VoiceProviderId,
  body: Record<string, unknown>
): { outcome: VoiceCallScenario | "failed"; summary: string; intent?: string } | null {
  if (provider === "exotel") {
    const digits = String(body.digits || body.Digits || "").replace(/["']/g, "").trim();
    const status = String(body.Status || body.DialCallStatus || "").toLowerCase();
    if (digits === "1") {
      return { outcome: "confirmed", summary: "Customer pressed 1 on mobile call (Confirmed)", intent: "dtmf_1_confirm" };
    }
    if (digits === "2") {
      return { outcome: "declined", summary: "Customer pressed 2 on mobile call (Cancel/Review)", intent: "dtmf_2_decline" };
    }
    if (digits === "9") {
      return { outcome: "human_handoff", summary: "Customer pressed 9 to talk to human representative", intent: "dtmf_9_human" };
    }
    if (status === "busy") return { outcome: "busy", summary: "Exotel mobile line busy", intent: "busy" };
    if (status === "no-answer" || status === "no_answer") {
      return { outcome: "no_answer", summary: "Exotel mobile call not answered", intent: "no_answer" };
    }
    if (status === "failed" || status === "canceled") {
      return { outcome: "failed", summary: `Exotel call ${status}`, intent: status };
    }
    if (status === "completed") {
      return { outcome: "unclear", summary: "Exotel call ended without keypad confirmation", intent: "no_dtmf" };
    }
    return null;
  }

  if (provider === "bolna") {
    const status = String(body.status || "").toLowerCase();
    const extracted =
      (body.extracted_data as Record<string, unknown> | undefined) ||
      (body.extractedData as Record<string, unknown> | undefined);
    const extractedOutcome = String(
      extracted?.outcome || extracted?.order_status || extracted?.decision || ""
    ).toLowerCase();
    const transcriptStr = String(body.transcript || "");
    const summaryStr = String(body.summary || "").trim();

    if (/confirm/i.test(extractedOutcome)) {
      return { outcome: "confirmed", summary: summaryStr || "Customer confirmed order via Bolna Tamil AI", intent: "bolna_confirmed" };
    }
    if (/declin|cancel|reject/i.test(extractedOutcome)) {
      return { outcome: "declined", summary: summaryStr || "Customer declined via Bolna Tamil AI", intent: "bolna_declined" };
    }
    if (/human|handoff|agent/i.test(extractedOutcome)) {
      return { outcome: "human_handoff", summary: summaryStr || "Customer asked for human agent", intent: "bolna_human" };
    }
    if (status === "busy") return { outcome: "busy", summary: "Customer mobile line busy (Bolna)", intent: "busy" };
    if (status === "no-answer" || status === "no_answer") return { outcome: "no_answer", summary: "No answer (Bolna)", intent: "no_answer" };
    if (status === "failed" || status === "call-disconnected" || status === "canceled" || status === "balance-low" || status === "error") {
      return { outcome: "failed", summary: summaryStr || `Bolna status: ${status}`, intent: status };
    }
    if (transcriptStr) {
      // Only inspect customer utterances if speaker-labeled so agent prompts don't false-match
      const customerOnly = transcriptStr
        .split(/\r?\n/)
        .filter((l) => /^\s*(user|customer)\s*:/i.test(l))
        .map((l) => l.replace(/^\s*(user|customer)\s*:\s*/i, ""))
        .join(" ");
      const inspectText = customerOnly || transcriptStr;
      const classified = classifyTamilCustomerReply(inspectText, 2);
      if (classified.outcome !== "clarify" && classified.outcome !== "question") {
        return {
          outcome: classified.outcome,
          summary: summaryStr || `Bolna transcript classified (${classified.intent})`,
          intent: classified.intent,
        };
      }
      if (parseRequestedCallbackIstMs(inspectText)) {
        return {
          outcome: "busy",
          summary: summaryStr || `Bolna callback scheduled from transcript`,
          intent: "customer_callback_scheduled",
        };
      }
      return {
        outcome: "unclear",
        summary: summaryStr || "Bolna call completed without clear final decision",
        intent: classified.intent,
      };
    }
    if (status === "completed" || status === "stopped") {
      return { outcome: "unclear", summary: summaryStr || "Bolna call completed without transcript", intent: status };
    }
  }
  return null;
}

const BOLNA_TERMINAL_STATUSES = new Set([
  "completed",
  "busy",
  "no-answer",
  "no_answer",
  "failed",
  "canceled",
  "error",
  "balance-low",
  "stopped",
  "call-disconnected",
]);

/** Fetches a specific Bolna call execution for dropped-webhook reconciliation & cost capture. */
export async function fetchBolnaExecutionDetail(executionId: string): Promise<{
  ok: boolean;
  terminal: boolean;
  status?: string;
  durationSeconds: number;
  totalCostCredits: number;
  outcome?: VoiceCallScenario | "failed";
  summary?: string;
  intent?: string;
  transcript: VoiceTranscriptEntry[];
}> {
  const apiKey = process.env.BOLNA_API_KEY?.trim() || "";
  const cleanId = String(executionId || "").trim();
  if (!apiKey || !cleanId) {
    return { ok: false, terminal: false, durationSeconds: 0, totalCostCredits: 0, transcript: [] };
  }

  try {
    const res = await fetch(`https://api.bolna.ai/executions/${encodeURIComponent(cleanId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!res.ok) {
      return { ok: false, terminal: false, durationSeconds: 0, totalCostCredits: 0, transcript: [] };
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const rawStatus = String(body.status || "").toLowerCase();
    const terminal = BOLNA_TERMINAL_STATUSES.has(rawStatus);
    const durationSeconds = Math.max(
      0,
      Math.round(Number(body.conversation_duration ?? body.durationSeconds ?? 0) || 0)
    );
    const totalCostCredits = extractProviderCallCost(body);
    const inferred = terminal ? inferOutcomeFromProviderPayload("bolna", body) : null;
    const transcript = parseBolnaTranscriptText(body.transcript);

    return {
      ok: true,
      terminal,
      status: rawStatus,
      durationSeconds,
      totalCostCredits,
      outcome: inferred?.outcome,
      summary: inferred?.summary,
      intent: inferred?.intent,
      transcript,
    };
  } catch {
    return { ok: false, terminal: false, durationSeconds: 0, totalCostCredits: 0, transcript: [] };
  }
}
