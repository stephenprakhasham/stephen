import {
  sendWhatsAppAudio,
  sendWhatsAppImage,
  sendWhatsAppTemplate,
  sendWhatsAppText,
  sendWhatsAppVideoTemplate,
} from "@/lib/whatsapp-cloud";
import { synthesizeWhatsAppTamilMp3WithEngine } from "@/lib/audio-mixer";
import {
  updateLocalChatProfile,
  type WhatsAppChatRecord,
} from "@/lib/whatsapp-store";
import {
  fetchActiveProducts,
  listWhatsAppConversations,
  normalizePhoneTail,
  rtdbDelete,
  rtdbGet,
  rtdbPatch,
  rtdbSet,
  upsertLeadAndLog,
  type FirebaseOrder,
  type FirebaseProduct,
  type Lang,
} from "@/lib/whatsapp-bot";

export const HOUR_MS = 3_600_000;
/** Stop before Meta's strict 24h customer service window closes. */
export const MAX_LEAD_AGE_MS = 23.5 * HOUR_MS;
/** Safe 30-min buffer inside Meta's 72h Click-to-WhatsApp Free Entry Point window. */
export const CTWA_FEP_WINDOW_MS = 71.5 * HOUR_MS;
/** Minimum gap between automated touches so hourly cron runs stay ~4h apart. */
export const MIN_TOUCH_COOLDOWN_MS = 3.5 * HOUR_MS;
const MAX_BATCH = 50;
const MAX_BROADCAST_BATCH = 250;

const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app";

export type FollowupTouch24h = 1 | 2 | 3 | 4 | 5 | 6;
export type CtwaTouch72h = 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;

/** Returns true during IST quiet hours (10:00 PM to 7:59 AM IST). */
export function isQuietHoursIST(now = Date.now()): boolean {
  const istHour = new Date(now + 5.5 * HOUR_MS).getUTCHours();
  return istHour >= 22 || istHour < 8;
}

/** Six automatic free-window reminders spaced at ~4h intervals inside 24 hours. */
export const TOUCH_DELAYS_MS: Record<FollowupTouch24h, number> = {
  1: 4 * HOUR_MS,
  2: 8 * HOUR_MS,
  3: 12 * HOUR_MS,
  4: 16 * HOUR_MS,
  5: 20 * HOUR_MS,
  6: 23 * HOUR_MS,
};

/** 24h-72h ₹0 Meta Free Entry Point (CTWA Ad leads only) touches every 4 hours. */
export const CTWA_TOUCH_DELAYS_MS: Record<CtwaTouch72h, number> = {
  4: 28 * HOUR_MS,
  5: 32 * HOUR_MS,
  6: 36 * HOUR_MS,
  7: 40 * HOUR_MS,
  8: 44 * HOUR_MS,
  9: 48 * HOUR_MS,
  10: 52 * HOUR_MS,
  11: 56 * HOUR_MS,
  12: 60 * HOUR_MS,
  13: 64 * HOUR_MS,
  14: 68 * HOUR_MS,
  15: 71.5 * HOUR_MS,
};

export type CampaignIntent = "hot_deals" | "wholesale" | "digital" | "jewellery" | "mobiles";
export type BroadcastBucket = "active_24h" | "ctwa_72h_fep" | "reengage_expired";

export interface FollowupCandidate {
  waId: string;
  name: string;
  phone: string;
  lang: Lang;
  lastInboundAt: number;
  ageMs: number;
  hoursAgo: number;
  followupTouch: number;
  nextDueTouch: FollowupTouch24h | null;
  lastProductIds?: string[];
  lastCategory?: string;
}

export interface Ctwa72hCandidate {
  waId: string;
  name: string;
  phone: string;
  lang: Lang;
  lastInboundAt: number;
  adReferralAt: number;
  ctwaAgeMs: number;
  ctwaHoursAgo: number;
  hoursRemaining72h: number;
  ctwaTouch: number;
  nextDueTouch: CtwaTouch72h | null;
  adSourceId?: string;
  adHeadline?: string;
  ctwaClid?: string;
  campaignIntent: CampaignIntent;
  lastProductIds?: string[];
  lastCategory?: string;
}

export interface AutoReminderPreview {
  now: number;
  quietHoursActive?: boolean;
  active24hNonBuyers: number;
  dueTouch1Count: number;
  dueTouch2Count: number;
  dueTouch3Count: number;
  dueTouch4Count?: number;
  dueTouch5Count?: number;
  dueTouch6Count?: number;
  dueTotalCount: number;
  completed3Count: number;
  completed6Count?: number;
  ctwa72hNonBuyers?: number;
  dueCtwaTouch4Count?: number;
  dueCtwaTouch5Count?: number;
  dueCtwaTotalCount?: number;
  ctwaTemplatesConfigured?: {
    day2Configured: boolean;
    day3Configured: boolean;
    day2Template: string;
    day3Template: string;
    day2Lang: string;
    day3Lang: string;
  };
  candidates: FollowupCandidate[];
  ctwaCandidates?: Ctwa72hCandidate[];
}

export interface BroadcastAudienceMember {
  waId: string;
  name: string;
  phone: string;
  lang: Lang;
  bucket: BroadcastBucket;
  isBuyer: boolean;
  isCtwa: boolean;
  adSourceId?: string;
  adHeadline?: string;
  campaignIntent: CampaignIntent;
  leadTier: "hot" | "warm" | "cold";
  lastInboundAt: number;
  hoursSinceInbound: number;
  adReferralAt?: number;
  hoursRemaining72h?: number;
  costLabel: string;
}

export interface BroadcastPreviewReport {
  now: number;
  counts: {
    active24h: number;
    ctwa72hFep: number;
    reengageExpired: number;
    optedOutExcluded: number;
    filteredTotal: number;
  };
  adSources: Array<{ adSourceId: string; count: number; headline?: string }>;
  estimatedPaidTemplateCostInr: number;
  recipients: BroadcastAudienceMember[];
}

export interface AutoReminderReport {
  ok: boolean;
  dryRun: boolean;
  trigger: "cron" | "manual";
  timestamp: number;
  quietHoursActive?: boolean;
  attempted: number;
  sent: number;
  failedCount: number;
  touchCounts: Record<FollowupTouch24h, number>;
  results: Array<{
    waId: string;
    name: string;
    touch: FollowupTouch24h;
    ok: boolean;
    error?: string;
  }>;
}

/** Fetches normalized 10-digit customer phone tails across retail & wholesale Firebase orders. */
export async function fetchBuyerPhoneTails(): Promise<Set<string>> {
  const [retailOrders, wholesaleOrders] = await Promise.all([
    rtdbGet<Record<string, FirebaseOrder>>("orders"),
    rtdbGet<Record<string, FirebaseOrder>>("wholesale/orders"),
  ]);
  const tails = new Set<string>();
  for (const bucket of [retailOrders, wholesaleOrders]) {
    if (!bucket) continue;
    for (const order of Object.values(bucket)) {
      const tail = normalizePhoneTail(order?.customerPhone);
      if (tail.length >= 10) tails.add(tail);
    }
  }
  return tails;
}

function resolveLastInboundTimestamp(chat: WhatsAppChatRecord): number {
  if (chat.profile.lastInboundAt && chat.profile.lastInboundAt > 0) {
    return chat.profile.lastInboundAt;
  }
  for (let i = chat.messages.length - 1; i >= 0; i -= 1) {
    if (chat.messages[i]?.direction === "in" && chat.messages[i].timestamp > 0) {
      return chat.messages[i].timestamp;
    }
  }
  return 0;
}

function getNextDueTouch(
  ageMs: number,
  currentTouch: number,
  lastSentAt: number | undefined,
  now: number
): FollowupTouch24h | null {
  if (currentTouch >= 6) return null;
  // Require ~3.5h gap after any earlier reminder before firing the next one.
  if (currentTouch > 0 && lastSentAt && now - lastSentAt < MIN_TOUCH_COOLDOWN_MS) {
    return null;
  }
  const touches: FollowupTouch24h[] = [1, 2, 3, 4, 5, 6];
  for (const t of touches) {
    if (currentTouch < t && ageMs >= TOUCH_DELAYS_MS[t]) return t;
  }
  return null;
}

/** Collects non-buyer chats inside the 24h free window and determines which 8h touch is due. */
export function collect24hNonBuyerCandidates(
  chats: WhatsAppChatRecord[],
  buyerTails: Set<string>,
  now = Date.now()
): FollowupCandidate[] {
  const businessTail = normalizePhoneTail(
    process.env.NEXT_PUBLIC_YAGA_WHATSAPP || "919787608569"
  );
  const out: FollowupCandidate[] = [];

  for (const chat of chats) {
    const { profile } = chat;
    if (profile.optedOut || profile.botPaused) continue;

    const tail = normalizePhoneTail(profile.phone || profile.waId);
    if (!tail || tail === businessTail) continue;
    if (buyerTails.has(tail)) continue;

    const lastInboundAt = resolveLastInboundTimestamp(chat);
    if (!lastInboundAt) continue;

    const ageMs = now - lastInboundAt;
    if (ageMs < 0 || ageMs > MAX_LEAD_AGE_MS) continue;

    const followupTouch = Math.max(0, Number(profile.followupTouch) || 0);
    const nextDueTouch = getNextDueTouch(ageMs, followupTouch, profile.followupSentAt, now);

    out.push({
      waId: profile.waId,
      name: profile.name || "Friend",
      phone: profile.phone || profile.waId,
      lang: profile.lang || "en",
      lastInboundAt,
      ageMs,
      hoursAgo: Math.round((ageMs / HOUR_MS) * 10) / 10,
      followupTouch,
      nextDueTouch,
      lastProductIds: profile.lastProductIds,
      lastCategory: profile.lastCategory,
    });
  }

  return out.sort((a, b) => b.lastInboundAt - a.lastInboundAt);
}

/** Formats a localized 4-hour interval reminder message (Touches 1..6 inside 24h). */
export function build24hReminderMessage(options: {
  name: string;
  lang: Lang;
  touch: FollowupTouch24h;
  featuredProduct?: FirebaseProduct;
}): string {
  const { name, lang, touch, featuredProduct } = options;
  const dealUrl = `${SITE_ORIGIN}/yaga-hot-deals`;
  const customerName = name && name !== "WhatsApp Customer" ? name : "";
  const featuredName =
    lang === "ta"
      ? featuredProduct?.name_ta || featuredProduct?.name || "இன்றைய சிறப்பு சலுகைகள்"
      : lang === "hi"
        ? featuredProduct?.name_hi || featuredProduct?.name || "आज के खास ऑफर"
        : featuredProduct?.name || "Today's Hot Deals";
  const priceNote =
    featuredProduct && Number(featuredProduct.price) > 0
      ? ` (₹${Number(featuredProduct.price).toLocaleString("en-IN")})`
      : "";

  const stopFooter =
    lang === "ta"
      ? `_செய்திகளை நிறுத்த *STOP* என அனுப்பவும்_`
      : lang === "hi"
        ? `_मैसेज रोकने के लिए *STOP* लिखकर भेजें_`
        : `_Reply *STOP* anytime to unsubscribe_`;

  const bodies: Record<Lang, Record<FollowupTouch24h, string>> = {
    ta: {
      1: `வணக்கம்${customerName ? ` ${customerName}` : ""}! Yaga Mart-ல் நீங்கள் பார்த்த *${featuredName}*${priceNote} இப்போது கையிருப்பில் உள்ளது. இன்றைய விலையில் ஆர்டர் செய்ய விரும்புகிறீர்களா?\n\n🛒 பார்க்க: ${dealUrl}`,
      2: `வணக்கம்${customerName ? ` ${customerName}` : ""}! *${featuredName}*${priceNote} பற்றி ஏதேனும் சந்தேகம் (விலை / COD / டெலிவரி) இருந்தால் இங்கே மெசேஜ் செய்யுங்கள், உடனே உதவுகிறோம்!\n\n🛒 ${dealUrl}`,
      3: `வணக்கம்${customerName ? ` ${customerName}` : ""}! தமிழ்நாடு முழுவதும் விரைவான டெலிவரி & COD வசதியுடன் *${featuredName}*${priceNote} இப்போது கிடைக்கிறது.\n\n🛒 ஆர்டர் செய்ய: ${dealUrl}`,
      4: `வணக்கம்${customerName ? ` ${customerName}` : ""}! எங்கள் *${featuredName}*${priceNote} சிறப்பு சலுகை இன்னும் நேரலையில் உள்ளது. விலை அல்லது டெலிவரி விவரங்களுக்கு இங்கே பதில் அனுப்பவும்:\n\n🛒 ${dealUrl}`,
      5: `வணக்கம்${customerName ? ` ${customerName}` : ""}! இன்றைய பேட்ச் ஆர்டர்கள் விரைவில் முடிவடைகின்றன — *${featuredName}*${priceNote} உங்கள் ஆர்டரை உறுதி செய்ய வேண்டுமா?\n\n🛒 ${dealUrl}`,
      6: `வணக்கம்${customerName ? ` ${customerName}` : ""}! Yaga Mart-ன் இன்றைய சலுகை விரைவில் முடிவடைகிறது. ஆர்டர் செய்ய வேண்டுமென்றால் இந்த இணைப்பில் நேரடியாக பதிவு செய்யலாம்:\n\n🛒 ${dealUrl}`,
    },
    hi: {
      1: `नमस्ते${customerName ? ` ${customerName}` : ""}! Yaga Mart पर *${featuredName}*${priceNote} अभी उपलब्ध है। क्या आप आज के ऑफर प्राइस पर ऑर्डर करना चाहेंगे?\n\n🛒 देखें: ${dealUrl}`,
      2: `नमस्ते${customerName ? ` ${customerName}` : ""}! *${featuredName}*${priceNote} की कीमत या COD डिलीवरी से जुड़ा कोई सवाल हो तो अभी रिप्लाई करें!\n\n🛒 ${dealUrl}`,
      3: `नमस्ते${customerName ? ` ${customerName}` : ""}! तेज़ डिलीवरी और COD सुविधा के साथ *${featuredName}*${priceNote} अभी उपलब्ध है।\n\n🛒 ऑर्डर करें: ${dealUrl}`,
      4: `नमस्ते${customerName ? ` ${customerName}` : ""}! *${featuredName}*${priceNote} पर हमारा खास ऑफर अभी भी चालू है। जानकारी के लिए यहाँ रिप्लाई करें:\n\n🛒 ${dealUrl}`,
      5: `नमस्ते${customerName ? ` ${customerName}` : ""}! आज के डिस्पैच स्लॉट जल्द बंद हो रहे हैं — क्या हम आपका *${featuredName}*${priceNote} ऑर्डर कन्फर्म करें?\n\n🛒 ${dealUrl}`,
      6: `नमस्ते${customerName ? ` ${customerName}` : ""}! Yaga Mart का आज का स्पेशल ऑफर जल्द समाप्त होने वाला है। ऑर्डर करने के लिए नीचे क्लिक करें:\n\n🛒 ${dealUrl}`,
    },
    en: {
      1: `Hi${customerName ? ` ${customerName}` : ""}! Just checking in from Yaga Mart — *${featuredName}*${priceNote} is in stock right now. Would you like help completing your order?\n\n🛒 View deals: ${dealUrl}`,
      2: `Hi${customerName ? ` ${customerName}` : ""}! Have any questions on *${featuredName}*${priceNote} (pricing, COD, or delivery time)? Reply here and we'll assist right away!\n\n🛒 ${dealUrl}`,
      3: `Hi${customerName ? ` ${customerName}` : ""}! *${featuredName}*${priceNote} is ready for fast dispatch with Cash on Delivery support.\n\n🛒 Order here: ${dealUrl}`,
      4: `Hi${customerName ? ` ${customerName}` : ""}! Quick reminder from Yaga Mart — our special offer on *${featuredName}*${priceNote} is still active. Reply anytime if you have questions:\n\n🛒 ${dealUrl}`,
      5: `Hi${customerName ? ` ${customerName}` : ""}! Today's dispatch batch is closing soon — would you like us to reserve *${featuredName}*${priceNote} for you?\n\n🛒 ${dealUrl}`,
      6: `Hi${customerName ? ` ${customerName}` : ""}! Final reminder for today from Yaga Mart — grab today's offer on *${featuredName}*${priceNote} before prices update.\n\n🛒 Order now: ${dealUrl}`,
    },
  };

  return `${bodies[lang][touch]}\n\n${stopFooter}`;
}

async function resolveContext(overrides?: {
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
  products?: FirebaseProduct[];
}) {
  const now = overrides?.now ?? Date.now();
  const [chats, buyerTails, products] = await Promise.all([
    overrides?.chats ? Promise.resolve(overrides.chats) : listWhatsAppConversations(),
    overrides?.buyerTails ? Promise.resolve(overrides.buyerTails) : fetchBuyerPhoneTails(),
    overrides?.products ? Promise.resolve(overrides.products) : fetchActiveProducts(false),
  ]);
  const candidates = collect24hNonBuyerCandidates(chats, buyerTails, now);
  return { now, chats, buyerTails, products, candidates };
}

/** Resolves which division / campaign vertical a WhatsApp lead belongs to. */
export function resolveCampaignIntent(profile: WhatsAppChatRecord["profile"]): CampaignIntent {
  if (profile.preferredDivision) return profile.preferredDivision;
  const signal = [
    profile.adHeadline,
    profile.adSourceId,
    profile.refTag,
    profile.utmCampaign,
    profile.lastCategory,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/\b(diginexus|agency|reel|saas|website|ai\s*bot|digital\s*marketing)\b/.test(signal)) {
    return "digital";
  }
  if (/\b(wholesale|dealer|moq|b2b|shopkeeper|bulk)\b/.test(signal)) {
    return "wholesale";
  }
  if (/\b(jewel|bangle|chain|haram|earring|necklace)\b/.test(signal)) {
    return "jewellery";
  }
  if (/\b(mobile|charger|cable|earbud|neckband|keypad|power\s*bank)\b/.test(signal)) {
    return "mobiles";
  }
  return "hot_deals";
}

/** Reads configured Meta template names for 24h-72h CTWA Free Entry Point drips. */
export function getCtwaTemplateConfig() {
  const day2Template = (process.env.WHATSAPP_CTWA_TEMPLATE_DAY2 || "").trim();
  const day3Template = (process.env.WHATSAPP_CTWA_TEMPLATE_DAY3 || "").trim();
  const day2Lang = (process.env.WHATSAPP_CTWA_TEMPLATE_DAY2_LANG || "en").trim() || "en";
  const day3Lang = (process.env.WHATSAPP_CTWA_TEMPLATE_DAY3_LANG || day2Lang || "en").trim() || "en";
  return {
    day2Configured: Boolean(day2Template),
    day3Configured: Boolean(day3Template),
    day2Template,
    day3Template,
    day2Lang,
    day3Lang,
  };
}

function getNextCtwaDueTouch(
  ctwaAgeMs: number,
  currentCtwaTouch: number,
  lastCtwaSentAt: number | undefined,
  now: number
): CtwaTouch72h | null {
  if (currentCtwaTouch >= 15) return null;
  if (currentCtwaTouch >= 4 && lastCtwaSentAt && now - lastCtwaSentAt < MIN_TOUCH_COOLDOWN_MS) {
    return null;
  }
  const touches: CtwaTouch72h[] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  for (const t of touches) {
    if (currentCtwaTouch < t && ctwaAgeMs >= CTWA_TOUCH_DELAYS_MS[t]) return t;
  }
  return null;
}

/**
 * Collects non-buyer Meta CTWA Ad leads who are past the 24h free-form window
 * (>23.5h since lastInboundAt) but still inside Meta's 72h Free Entry Point (<=71.5h since adReferralAt).
 */
export function collect72hCtwaCandidates(
  chats: WhatsAppChatRecord[],
  buyerTails: Set<string>,
  now = Date.now()
): Ctwa72hCandidate[] {
  const businessTail = normalizePhoneTail(
    process.env.NEXT_PUBLIC_YAGA_WHATSAPP || "919787608569"
  );
  const out: Ctwa72hCandidate[] = [];

  for (const chat of chats) {
    const { profile } = chat;
    if (profile.optedOut || profile.botPaused) continue;

    const tail = normalizePhoneTail(profile.phone || profile.waId);
    if (!tail || tail === businessTail) continue;
    if (buyerTails.has(tail)) continue;

    const adReferralAt = Number(profile.adReferralAt) || 0;
    if (!adReferralAt) continue;

    const ctwaAgeMs = now - adReferralAt;
    if (ctwaAgeMs < 0 || ctwaAgeMs > CTWA_FEP_WINDOW_MS) continue;

    const lastInboundAt = resolveLastInboundTimestamp(chat);
    // While still inside the initial 24h free-form window, Day-1 touches (1..3) handle the lead.
    if (lastInboundAt > 0 && now - lastInboundAt <= MAX_LEAD_AGE_MS) continue;

    const ctwaTouch = Math.max(0, Number(profile.ctwaTouch) || 0);
    const nextDueTouch = getNextCtwaDueTouch(ctwaAgeMs, ctwaTouch, profile.ctwaSentAt, now);

    out.push({
      waId: profile.waId,
      name: profile.name || "Friend",
      phone: profile.phone || profile.waId,
      lang: profile.lang || "en",
      lastInboundAt,
      adReferralAt,
      ctwaAgeMs,
      ctwaHoursAgo: Math.round((ctwaAgeMs / HOUR_MS) * 10) / 10,
      hoursRemaining72h: Math.max(0, Math.round(((CTWA_FEP_WINDOW_MS - ctwaAgeMs) / HOUR_MS) * 10) / 10),
      ctwaTouch,
      nextDueTouch,
      adSourceId: profile.adSourceId,
      adHeadline: profile.adHeadline,
      ctwaClid: profile.ctwaClid,
      campaignIntent: resolveCampaignIntent(profile),
      lastProductIds: profile.lastProductIds,
      lastCategory: profile.lastCategory,
    });
  }

  return out.sort((a, b) => b.adReferralAt - a.adReferralAt);
}

/** Returns live 24h non-buyer counts plus 24h-72h CTWA Free Entry Point readiness. */
export async function preview24hAutoReminders(options?: {
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
  products?: FirebaseProduct[];
}): Promise<AutoReminderPreview> {
  const { now, chats, buyerTails, candidates } = await resolveContext(options);
  const ctwaCandidates = collect72hCtwaCandidates(chats, buyerTails, now);
  const dueTouch1Count = candidates.filter((c) => c.nextDueTouch === 1).length;
  const dueTouch2Count = candidates.filter((c) => c.nextDueTouch === 2).length;
  const dueTouch3Count = candidates.filter((c) => c.nextDueTouch === 3).length;
  const dueTouch4Count = candidates.filter((c) => c.nextDueTouch === 4).length;
  const dueTouch5Count = candidates.filter((c) => c.nextDueTouch === 5).length;
  const dueTouch6Count = candidates.filter((c) => c.nextDueTouch === 6).length;
  const dueCtwaTouch4Count = ctwaCandidates.filter((c) => c.nextDueTouch === 4).length;
  const dueCtwaTouch5Count = ctwaCandidates.filter((c) => c.nextDueTouch === 5).length;
  const dueCtwaTotalCount = ctwaCandidates.filter((c) => c.nextDueTouch !== null).length;

  return {
    now,
    quietHoursActive: isQuietHoursIST(now),
    active24hNonBuyers: candidates.length,
    dueTouch1Count,
    dueTouch2Count,
    dueTouch3Count,
    dueTouch4Count,
    dueTouch5Count,
    dueTouch6Count,
    dueTotalCount:
      dueTouch1Count +
      dueTouch2Count +
      dueTouch3Count +
      dueTouch4Count +
      dueTouch5Count +
      dueTouch6Count,
    completed3Count: candidates.filter((c) => c.followupTouch >= 3).length,
    completed6Count: candidates.filter((c) => c.followupTouch >= 6).length,
    ctwa72hNonBuyers: ctwaCandidates.length,
    dueCtwaTouch4Count,
    dueCtwaTouch5Count,
    dueCtwaTotalCount,
    ctwaTemplatesConfigured: getCtwaTemplateConfig(),
    candidates: candidates.slice(0, MAX_BATCH),
    ctwaCandidates: ctwaCandidates.slice(0, MAX_BATCH),
  };
}

function pickFeaturedProductForCandidate(
  candidate: { lastProductIds?: string[]; lastCategory?: string },
  products: FirebaseProduct[]
): FirebaseProduct | undefined {
  if (!products.length) return undefined;
  if (candidate.lastProductIds?.length) {
    const byId = products.find((p) => candidate.lastProductIds!.includes(p.id));
    if (byId) return byId;
  }
  if (candidate.lastCategory) {
    const catLow = candidate.lastCategory.trim().toLowerCase();
    const byCat = products.find((p) => (p.category || "").trim().toLowerCase() === catLow);
    if (byCat) return byCat;
  }
  return products[0];
}

async function recordOutboundFollowup(options: {
  id: string;
  waId: string;
  name: string;
  text: string;
  by: "bot" | "human";
  action: string;
  profilePatch?: Record<string, unknown>;
}) {
  await upsertLeadAndLog(
    {
      id: options.id,
      from: options.waId,
      senderName: options.name,
      text: "",
    },
    "out",
    options.text,
    options.by,
    options.action
  );
  if (options.profilePatch && Object.keys(options.profilePatch).length > 0) {
    await updateLocalChatProfile(options.waId, options.profilePatch);
    await rtdbPatch(`whatsapp/chats/${options.waId}/profile`, options.profilePatch);
  }
}

/** Sends all due 4h-interval reminders inside the 24h free window automatically (respecting 10 PM - 8 AM IST quiet hours). */
export async function run24hAutoReminders(options: {
  trigger?: "cron" | "manual";
  dryRun?: boolean;
  ignoreQuietHours?: boolean;
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
  products?: FirebaseProduct[];
} = {}): Promise<AutoReminderReport> {
  const trigger = options.trigger || "manual";
  const dryRun = Boolean(options.dryRun);
  const nowCheck = options.now ?? Date.now();

  if (!options.ignoreQuietHours && isQuietHoursIST(nowCheck)) {
    return {
      ok: true,
      dryRun,
      trigger,
      timestamp: nowCheck,
      quietHoursActive: true,
      attempted: 0,
      sent: 0,
      failedCount: 0,
      touchCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
      results: [],
    };
  }

  const { now, products, candidates } = await resolveContext(options);
  const due = candidates.filter((c) => c.nextDueTouch !== null).slice(0, MAX_BATCH);

  const report: AutoReminderReport = {
    ok: true,
    dryRun,
    trigger,
    timestamp: now,
    quietHoursActive: false,
    attempted: 0,
    sent: 0,
    failedCount: 0,
    touchCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
    results: [],
  };

  for (const candidate of due) {
    const touch = candidate.nextDueTouch!;
    const featured = pickFeaturedProductForCandidate(candidate, products);
    const text = build24hReminderMessage({
      name: candidate.name,
      lang: candidate.lang,
      touch,
      featuredProduct: featured,
    });
    report.attempted += 1;
    const res = await sendWhatsAppText(candidate.waId, text, dryRun);

    if (res.ok) {
      report.sent += 1;
      report.touchCounts[touch] = (report.touchCounts[touch] || 0) + 1;
      if (!dryRun) {
        await recordOutboundFollowup({
          id: `auto_rem_${touch}_${now}`,
          waId: candidate.waId,
          name: candidate.name,
          text,
          by: "bot",
          action: `auto_reminder_${touch}`,
          profilePatch: { followupTouch: touch, followupSentAt: now },
        });
      }
    } else {
      report.failedCount += 1;
    }

    report.results.push({
      waId: candidate.waId,
      name: candidate.name,
      touch,
      ok: Boolean(res.ok),
      error: res.reason,
    });
  }

  return report;
}

export interface Ctwa72hFollowupReport {
  ok: boolean;
  dryRun: boolean;
  trigger: "cron" | "manual";
  timestamp: number;
  quietHoursActive?: boolean;
  attempted: number;
  sent: number;
  skippedMissingTemplate: number;
  failedCount: number;
  touchCounts: Record<number, number>;
  results: Array<{
    waId: string;
    name: string;
    touch: CtwaTouch72h;
    campaignIntent: CampaignIntent;
    templateName: string;
    ok: boolean;
    costInr: number;
    error?: string;
  }>;
}

/**
 * Builds campaign-aware template parameters {{1}} Customer Name, {{2}} Offer/Item Focus, {{3}} URL
 * for 24h-72h Meta Free Entry Point (₹0) 4h-interval follow-ups (Touches 4..15).
 */
export function build72hCtwaTemplateParams(options: {
  candidate: Ctwa72hCandidate;
  touch: CtwaTouch72h;
  featuredProduct?: FirebaseProduct;
}): {
  customerName: string;
  focusOffer: string;
  destinationUrl: string;
  bodyParams: string[];
  previewText: string;
} {
  const { candidate, touch, featuredProduct } = options;
  const customerName =
    candidate.name && candidate.name !== "WhatsApp Customer" ? candidate.name : "Friend";

  const intentFocusMap: Record<CampaignIntent, { url: string; day2: string; day3: string }> = {
    digital: {
      url: `${SITE_ORIGIN}/digital-marketing`,
      day2: "₹499 AI Promo Reel + 24/7 WhatsApp Sales Bot Live Demo",
      day3: "YagaDigiNexus Launch Bundle (Reel + Meta Ads + WhatsApp Bot)",
    },
    wholesale: {
      url: `${SITE_ORIGIN}/yagawholesale`,
      day2: "Factory-Direct Mobile Accessories MOQ Slab & Dealer Rate Sheet",
      day3: "Wholesale First-Order Bonus & Same-Day Dispatch Offer",
    },
    jewellery: {
      url: `${SITE_ORIGIN}/yaga-hot-deals`,
      day2: "New Micro-Gold Plated Jewellery Showcase & Live Customer Reviews",
      day3: "Special Combo Offer on Festive Bangles & Jewellery Sets",
    },
    mobiles: {
      url: `${SITE_ORIGIN}/yagawholesale`,
      day2: "Fast-Selling Chargers, Earbuds & Neckbands Stock Update",
      day3: "Dealer Bulk Discount Closing Tonight",
    },
    hot_deals: {
      url: `${SITE_ORIGIN}/yaga-hot-deals`,
      day2: featuredProduct?.name
        ? `${featuredProduct.name}${Number(featuredProduct.price) > 0 ? ` (₹${Number(featuredProduct.price).toLocaleString("en-IN")})` : ""}`
        : "Today's Trending Yaga Mart Hot Deals",
      day3: "72h Special Ad Offer Ending Soon (Free Tamil Voice Support + COD)",
    },
  };

  const focus = intentFocusMap[candidate.campaignIntent];
  const isDay2 = touch <= 9; // 28h..48h vs 52h..71.5h
  const focusOffer = isDay2 ? focus.day2 : focus.day3;
  const destinationUrl = focus.url;
  const bodyParams = [customerName, focusOffer, destinationUrl];
  const hoursMark = Math.round((CTWA_TOUCH_DELAYS_MS[touch] / HOUR_MS) * 10) / 10;
  const previewText =
    `[CTWA 72h ₹0 Template Touch ${touch} @ ${hoursMark}h] ` +
    `Hi ${customerName} — ${focusOffer}. Check: ${destinationUrl}`;

  return { customerName, focusOffer, destinationUrl, bodyParams, previewText };
}

/**
 * Runs 24h-72h CTWA 72h Free Entry Point (₹0 only) 4h-interval template follow-ups,
 * respecting 10 PM - 8 AM IST quiet hours.
 */
export async function run72hCtwaFollowups(options: {
  trigger?: "cron" | "manual";
  dryRun?: boolean;
  ignoreQuietHours?: boolean;
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
  products?: FirebaseProduct[];
  day2TemplateOverride?: string;
  day3TemplateOverride?: string;
  languageCodeOverride?: string;
} = {}): Promise<Ctwa72hFollowupReport> {
  const trigger = options.trigger || "manual";
  const dryRun = Boolean(options.dryRun);
  const nowCheck = options.now ?? Date.now();

  if (!options.ignoreQuietHours && isQuietHoursIST(nowCheck)) {
    return {
      ok: true,
      dryRun,
      trigger,
      timestamp: nowCheck,
      quietHoursActive: true,
      attempted: 0,
      sent: 0,
      skippedMissingTemplate: 0,
      failedCount: 0,
      touchCounts: {},
      results: [],
    };
  }

  const { now, chats, buyerTails, products } = await resolveContext(options);
  const candidates = collect72hCtwaCandidates(chats, buyerTails, now);
  const due = candidates.filter((c) => c.nextDueTouch !== null).slice(0, MAX_BATCH);
  const cfg = getCtwaTemplateConfig();

  const report: Ctwa72hFollowupReport = {
    ok: true,
    dryRun,
    trigger,
    timestamp: now,
    quietHoursActive: false,
    attempted: 0,
    sent: 0,
    skippedMissingTemplate: 0,
    failedCount: 0,
    touchCounts: {},
    results: [],
  };

  for (const candidate of due) {
    const touch = candidate.nextDueTouch!;
    const useDay2 = touch % 2 === 0;
    const d2 = (options.day2TemplateOverride ?? cfg.day2Template).trim();
    const d3 = (options.day3TemplateOverride ?? cfg.day3Template).trim();
    const templateName = useDay2 ? (d2 || d3) : (d3 || d2);
    const langCode = (
      options.languageCodeOverride ?? (useDay2 ? cfg.day2Lang : cfg.day3Lang)
    ).trim() || "en";

    const featured = pickFeaturedProductForCandidate(candidate, products);
    const payload = build72hCtwaTemplateParams({
      candidate,
      touch,
      featuredProduct: featured,
    });
    report.attempted += 1;

    if (!templateName && !dryRun) {
      report.skippedMissingTemplate += 1;
      report.failedCount += 1;
      report.results.push({
        waId: candidate.waId,
        name: candidate.name,
        touch,
        campaignIntent: candidate.campaignIntent,
        templateName: "",
        ok: false,
        costInr: 0,
        error: `Missing ${touch === 4 ? "WHATSAPP_CTWA_TEMPLATE_DAY2" : "WHATSAPP_CTWA_TEMPLATE_DAY3"} Meta-approved template`,
      });
      continue;
    }

    const effectiveTemplate =
      templateName || (touch === 4 ? "yaga_ctwa_day2_showcase" : "yaga_ctwa_day3_final_offer");
    const res = await sendWhatsAppTemplate(
      candidate.waId,
      effectiveTemplate,
      langCode,
      payload.bodyParams,
      dryRun
    );

    if (res.ok) {
      report.sent += 1;
      report.touchCounts[touch] = (report.touchCounts[touch] || 0) + 1;
      if (!dryRun) {
        await recordOutboundFollowup({
          id: `ctwa_fep_${touch}_${now}`,
          waId: candidate.waId,
          name: candidate.name,
          text: payload.previewText,
          by: "bot",
          action: `auto_ctwa_touch_${touch}`,
          profilePatch: { ctwaTouch: touch, ctwaSentAt: now },
        });
      }
    } else {
      report.failedCount += 1;
    }

    report.results.push({
      waId: candidate.waId,
      name: candidate.name,
      touch,
      campaignIntent: candidate.campaignIntent,
      templateName: effectiveTemplate,
      ok: Boolean(res.ok),
      costInr: 0,
      error: res.reason,
    });
  }

  return report;
}

export interface BroadcastFilterOptions {
  buckets?: BroadcastBucket[];
  onlyNonBuyers?: boolean;
  onlyCtwaLeads?: boolean;
  division?: CampaignIntent | "all";
  leadTier?: "all" | "hot" | "warm" | "cold";
  adSourceId?: string;
  search?: string;
  maxRecipients?: number;
}

/**
 * Classifies every non-opted-out chat into one of 3 Meta WhatsApp windows:
 * 1) active_24h: <=23.5h since customer's last inbound message (Free-form Text/Photo/Voice; 1,000/mo free, then ₹0.1150)
 * 2) ctwa_72h_fep: >23.5h since lastInboundAt, <=71.5h since CTWA adReferralAt (₹0 via Approved Meta Template)
 * 3) reengage_expired: >23.5h since lastInboundAt & outside 72h CTWA FEP (Paid Template; replies move into Bucket 1)
 */
export function classifyBroadcastAudience(
  chats: WhatsAppChatRecord[],
  buyerTails: Set<string>,
  now = Date.now()
): { members: BroadcastAudienceMember[]; optedOutExcluded: number } {
  const businessTail = normalizePhoneTail(
    process.env.NEXT_PUBLIC_YAGA_WHATSAPP || "919787608569"
  );
  const members: BroadcastAudienceMember[] = [];
  let optedOutExcluded = 0;

  for (const chat of chats) {
    const { profile } = chat;
    if (profile.optedOut) {
      optedOutExcluded += 1;
      continue;
    }
    const tail = normalizePhoneTail(profile.phone || profile.waId);
    if (!tail || tail === businessTail) continue;

    const lastInboundAt = resolveLastInboundTimestamp(chat);
    if (!lastInboundAt) continue;

    const inboundAgeMs = now - lastInboundAt;
    const adReferralAt = Number(profile.adReferralAt) || 0;
    const ctwaAgeMs = adReferralAt > 0 ? now - adReferralAt : -1;
    const inside24h = inboundAgeMs >= 0 && inboundAgeMs <= MAX_LEAD_AGE_MS;
    const insideCtwa72h = adReferralAt > 0 && ctwaAgeMs >= 0 && ctwaAgeMs <= CTWA_FEP_WINDOW_MS;
    const isBuyer = buyerTails.has(tail);
    const isCtwa = Boolean(adReferralAt > 0 || profile.ctwaClid || profile.adSourceId);

    let bucket: BroadcastBucket;
    let costLabel: string;
    if (inside24h) {
      bucket = "active_24h";
      costLabel = insideCtwa72h
        ? "₹0 (CTWA 72h + 24h Free-form)"
        : "₹0 (1,000/mo Service Tier, then ₹0.115)";
    } else if (insideCtwa72h) {
      bucket = "ctwa_72h_fep";
      costLabel = "₹0 (72h CTWA Free Entry Point Template)";
    } else {
      bucket = "reengage_expired";
      costLabel = "Paid Template (~₹0.863 Marketing / ₹0.115 Utility)";
    }

    members.push({
      waId: profile.waId,
      name: profile.name || "Friend",
      phone: profile.phone || profile.waId,
      lang: profile.lang || "en",
      bucket,
      isBuyer,
      isCtwa,
      adSourceId: profile.adSourceId,
      adHeadline: profile.adHeadline,
      campaignIntent: resolveCampaignIntent(profile),
      leadTier: profile.leadTier || (isCtwa ? "warm" : "cold"),
      lastInboundAt,
      hoursSinceInbound: Math.max(0, Math.round((inboundAgeMs / HOUR_MS) * 10) / 10),
      ...(adReferralAt > 0 ? { adReferralAt } : {}),
      ...(insideCtwa72h
        ? { hoursRemaining72h: Math.max(0, Math.round(((CTWA_FEP_WINDOW_MS - ctwaAgeMs) / HOUR_MS) * 10) / 10) }
        : {}),
      costLabel,
    });
  }

  members.sort((a, b) => b.lastInboundAt - a.lastInboundAt);
  return { members, optedOutExcluded };
}

/** Filters classified broadcast members by bucket, division, buyer status, CTWA ad source, tier, or search query. */
export function filterBroadcastRecipients(
  members: BroadcastAudienceMember[],
  filter: BroadcastFilterOptions = {}
): BroadcastAudienceMember[] {
  const buckets = new Set<BroadcastBucket>(
    filter.buckets?.length ? filter.buckets : ["active_24h", "ctwa_72h_fep"]
  );
  const adFilter = (filter.adSourceId || "").trim();
  const q = (filter.search || "").trim().toLowerCase();
  const cap = Math.min(MAX_BROADCAST_BATCH, Math.max(1, Number(filter.maxRecipients) || 100));

  return members
    .filter((m) => {
      if (!buckets.has(m.bucket)) return false;
      if (filter.onlyNonBuyers && m.isBuyer) return false;
      if (filter.onlyCtwaLeads && !m.isCtwa) return false;
      if (filter.division && filter.division !== "all" && m.campaignIntent !== filter.division) {
        return false;
      }
      if (filter.leadTier && filter.leadTier !== "all" && m.leadTier !== filter.leadTier) {
        return false;
      }
      if (adFilter && (m.adSourceId || "") !== adFilter) return false;
      if (q) {
        const hay = `${m.name} ${m.waId} ${m.phone} ${m.adHeadline || ""} ${m.adSourceId || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .slice(0, cap);
}

/** Previews live 3-bucket broadcast counts and filtered recipients with estimated Meta fee. */
export async function previewBulkBroadcast(
  options: BroadcastFilterOptions & {
    now?: number;
    chats?: WhatsAppChatRecord[];
    buyerTails?: Set<string>;
    templateCategory?: "marketing" | "utility";
  } = {}
): Promise<BroadcastPreviewReport> {
  const now = options.now ?? Date.now();
  const [chats, buyerTails] = await Promise.all([
    options.chats ? Promise.resolve(options.chats) : listWhatsAppConversations(),
    options.buyerTails ? Promise.resolve(options.buyerTails) : fetchBuyerPhoneTails(),
  ]);
  const { members, optedOutExcluded } = classifyBroadcastAudience(chats, buyerTails, now);
  const recipients = filterBroadcastRecipients(members, options);

  const adMap = new Map<string, { adSourceId: string; count: number; headline?: string }>();
  for (const m of members) {
    if (!m.adSourceId) continue;
    const prev = adMap.get(m.adSourceId);
    if (prev) {
      prev.count += 1;
      if (!prev.headline && m.adHeadline) prev.headline = m.adHeadline;
    } else {
      adMap.set(m.adSourceId, { adSourceId: m.adSourceId, count: 1, headline: m.adHeadline });
    }
  }

  const paidUnitCost = options.templateCategory === "utility" ? 0.115 : 0.8631;
  const expiredSelectedCount = recipients.filter((r) => r.bucket === "reengage_expired").length;

  return {
    now,
    counts: {
      active24h: members.filter((m) => m.bucket === "active_24h").length,
      ctwa72hFep: members.filter((m) => m.bucket === "ctwa_72h_fep").length,
      reengageExpired: members.filter((m) => m.bucket === "reengage_expired").length,
      optedOutExcluded,
      filteredTotal: recipients.length,
    },
    adSources: Array.from(adMap.values()).sort((a, b) => b.count - a.count),
    estimatedPaidTemplateCostInr: Math.round(expiredSelectedCount * paidUnitCost * 100) / 100,
    recipients,
  };
}

function personalizeBroadcastCopy(template: string, recipient: BroadcastAudienceMember): string {
  const friendlyName =
    recipient.name && recipient.name !== "WhatsApp Customer" ? recipient.name : "Friend";
  const body = template
    .replace(/\{\{\s*name\s*\}\}/gi, friendlyName)
    .replace(/\{\s*name\s*\}/gi, friendlyName)
    .trim();
  if (/reply\s*\*?stop\*?|நிறுத்த|STOP/i.test(body)) return body;
  const footer =
    recipient.lang === "ta"
      ? "_நிறுத்த *STOP* என அனுப்பவும்_"
      : "_Reply *STOP* anytime to unsubscribe_";
  return `${body}\n\n${footer}`;
}

export interface HybridBroadcastRunOptions extends BroadcastFilterOptions {
  /** Custom free-form copy sent directly to Bucket 1 (0-24h Active Service Window) contacts. */
  freeFormText?: string;
  /** Optional public image URL sent before text for Bucket 1 contacts. */
  imageUrl?: string;
  /** Optional Tamil voice script synthesized once as an MP3 voice note for Bucket 1 contacts. */
  voiceText?: string;
  /** Meta-approved template name for Bucket 2 (24-72h CTWA ₹0) & Bucket 3 (72h+ Re-engage). */
  templateName?: string;
  templateLanguage?: string;
  /** Optional comma/array parameters ({{1}}, {{2}}...). Use {{name}} to substitute customer name. */
  templateBodyParams?: string[];
  /** Optional uploaded Meta video mediaId if the chosen template has a VIDEO header. */
  templateVideoMediaId?: string;
  templateCategory?: "marketing" | "utility";
  dryRun?: boolean;
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
}

export interface HybridBroadcastResult {
  ok: boolean;
  broadcastId: string;
  dryRun: boolean;
  timestamp: number;
  attempted: number;
  sent: number;
  failedCount: number;
  skippedNoTemplate: number;
  bucketStats: {
    active24hSent: number;
    ctwa72hFepSent: number;
    reengageSent: number;
  };
  voiceEngineUsed?: string;
  estimatedPaidCostInr: number;
  results: Array<{
    waId: string;
    name: string;
    bucket: BroadcastBucket;
    mode: "free_form_24h" | "template_72h_fep" | "template_paid";
    ok: boolean;
    error?: string;
  }>;
}

async function dispatchHybridBroadcastToRecipients(
  recipients: Array<BroadcastAudienceMember & { customTag?: string }>,
  now: number,
  options: HybridBroadcastRunOptions,
  auditExtras?: Record<string, unknown>
): Promise<HybridBroadcastResult> {
  const dryRun = Boolean(options.dryRun);
  const broadcastId = `bc_${now}_${Math.random().toString(36).slice(2, 6)}`;

  const cfg = getCtwaTemplateConfig();
  const resolvedTplName = (options.templateName || cfg.day2Template || "").trim();
  const resolvedTplLang = (options.templateLanguage || cfg.day2Lang || "en").trim() || "en";
  const freeFormCopy = (options.freeFormText || "").trim();
  const voiceScript = (options.voiceText || "").trim();
  const imageUrl = (options.imageUrl || "").trim();

  // Synthesize Tamil MP3 voice note once and reuse across all Bucket 1 contacts.
  let cachedVoiceBuffer: Buffer | null = null;
  let voiceEngineUsed: string | undefined;
  if (voiceScript && recipients.some((r) => r.bucket === "active_24h") && !dryRun) {
    try {
      const synth = await synthesizeWhatsAppTamilMp3WithEngine(voiceScript, {
        speakingRate: 1.03,
        skipRemainingEnglish: true,
      });
      if (synth.buffer) {
        cachedVoiceBuffer = synth.buffer;
        voiceEngineUsed = synth.engine;
      }
    } catch {
      cachedVoiceBuffer = null;
    }
  } else if (voiceScript && dryRun) {
    voiceEngineUsed = "dry_run_tts";
  }

  const report: HybridBroadcastResult = {
    ok: true,
    broadcastId,
    dryRun,
    timestamp: now,
    attempted: 0,
    sent: 0,
    failedCount: 0,
    skippedNoTemplate: 0,
    bucketStats: {
      active24hSent: 0,
      ctwa72hFepSent: 0,
      reengageSent: 0,
    },
    ...(voiceEngineUsed ? { voiceEngineUsed } : {}),
    estimatedPaidCostInr: 0,
    results: [],
  };

  for (const recipient of recipients) {
    report.attempted += 1;

    const useFreeForm =
      recipient.bucket === "active_24h" &&
      (Boolean(freeFormCopy || imageUrl || voiceScript) || !resolvedTplName);

    if (useFreeForm) {
      if (!freeFormCopy && !imageUrl && !voiceScript) {
        report.failedCount += 1;
        report.results.push({
          waId: recipient.waId,
          name: recipient.name,
          bucket: recipient.bucket,
          mode: "free_form_24h",
          ok: false,
          error:
            "Enter broadcast message text, image URL, Tamil voice script, or select an Approved Template.",
        });
        continue;
      }

      let primaryOk = true;
      let errMsg: string | undefined;
      let loggedSummary = "";

      if (imageUrl) {
        const caption = freeFormCopy
          ? personalizeBroadcastCopy(freeFormCopy, recipient).slice(0, 1024)
          : undefined;
        const imgRes = await sendWhatsAppImage(recipient.waId, imageUrl, caption, dryRun);
        if (!imgRes.ok) {
          primaryOk = false;
          errMsg = imgRes.reason;
        } else {
          loggedSummary = caption || `[Broadcast Image] ${imageUrl}`;
        }
      } else if (freeFormCopy) {
        const text = personalizeBroadcastCopy(freeFormCopy, recipient);
        const txtRes = await sendWhatsAppText(recipient.waId, text, dryRun);
        if (!txtRes.ok) {
          primaryOk = false;
          errMsg = txtRes.reason;
        } else {
          loggedSummary = text;
        }
      }

      if (voiceScript && (dryRun || cachedVoiceBuffer)) {
        const audioRes = cachedVoiceBuffer
          ? await sendWhatsAppAudio(recipient.waId, cachedVoiceBuffer, dryRun)
          : { ok: true };
        if (!audioRes.ok) {
          primaryOk = false;
          errMsg = errMsg || ("reason" in audioRes ? audioRes.reason : "Voice note send failed");
        } else if (!loggedSummary) {
          loggedSummary = `[🎙️ Voice Broadcast] ${voiceScript}`;
        }
      }

      if (primaryOk) {
        report.sent += 1;
        report.bucketStats.active24hSent += 1;
        if (!dryRun && loggedSummary) {
          await recordOutboundFollowup({
            id: `${broadcastId}_${recipient.waId}`,
            waId: recipient.waId,
            name: recipient.name,
            text: loggedSummary,
            by: "human",
            action: "bulk_broadcast_24h",
          });
        }
      } else {
        report.failedCount += 1;
      }

      report.results.push({
        waId: recipient.waId,
        name: recipient.name,
        bucket: recipient.bucket,
        mode: "free_form_24h",
        ok: primaryOk,
        error: errMsg,
      });
    } else {
      const mode = recipient.bucket === "ctwa_72h_fep" ? "template_72h_fep" : "template_paid";
      if (!resolvedTplName && !dryRun) {
        report.skippedNoTemplate += 1;
        report.failedCount += 1;
        report.results.push({
          waId: recipient.waId,
          name: recipient.name,
          bucket: recipient.bucket,
          mode,
          ok: false,
          error:
            "Approved Meta template name required for >24h / CSV recipients (prevents error #131047).",
        });
        continue;
      }

      const tplName = resolvedTplName || "yaga_ctwa_day2_showcase";
      const friendlyName =
        recipient.name && recipient.name !== "WhatsApp Customer" ? recipient.name : "Friend";
      const tagVal = recipient.customTag || "";
      const resolvedParams = (options.templateBodyParams || []).map((p) =>
        p
          .replace(/\{\{\s*name\s*\}\}|\{\s*name\s*\}/gi, friendlyName)
          .replace(/\{\{\s*tag\s*\}\}|\{\s*tag\s*\}|\{\{\s*city\s*\}\}|\{\s*city\s*\}/gi, tagVal)
      );

      const tplRes = options.templateVideoMediaId
        ? await sendWhatsAppVideoTemplate(
            recipient.waId,
            tplName,
            resolvedTplLang,
            options.templateVideoMediaId,
            resolvedParams,
            dryRun
          )
        : await sendWhatsAppTemplate(
            recipient.waId,
            tplName,
            resolvedTplLang,
            resolvedParams,
            dryRun
          );

      if (tplRes.ok) {
        report.sent += 1;
        if (recipient.bucket === "ctwa_72h_fep") {
          report.bucketStats.ctwa72hFepSent += 1;
        } else if (recipient.bucket === "active_24h") {
          report.bucketStats.active24hSent += 1;
        } else {
          report.bucketStats.reengageSent += 1;
          report.estimatedPaidCostInr += options.templateCategory === "utility" ? 0.115 : 0.8631;
        }
        if (!dryRun) {
          await recordOutboundFollowup({
            id: `${broadcastId}_${recipient.waId}`,
            waId: recipient.waId,
            name: recipient.name,
            text: `[Template: ${tplName}] ${resolvedParams.join(" | ")}`.trim(),
            by: "human",
            action:
              recipient.bucket === "ctwa_72h_fep"
                ? "bulk_broadcast_72h_fep"
                : auditExtras?.source === "csv_contacts"
                  ? "bulk_broadcast_csv"
                  : "bulk_broadcast_reengage",
          });
        }
      } else {
        report.failedCount += 1;
      }

      report.results.push({
        waId: recipient.waId,
        name: recipient.name,
        bucket: recipient.bucket,
        mode,
        ok: Boolean(tplRes.ok),
        error: tplRes.reason,
      });
    }

    if (!dryRun && recipients.length > 5) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  report.estimatedPaidCostInr = Math.round(report.estimatedPaidCostInr * 100) / 100;

  if (!dryRun) {
    await rtdbSet(`whatsapp/broadcasts/${broadcastId}`, {
      broadcastId,
      timestamp: now,
      attempted: report.attempted,
      sent: report.sent,
      failedCount: report.failedCount,
      bucketStats: report.bucketStats,
      estimatedPaidCostInr: report.estimatedPaidCostInr,
      templateName: resolvedTplName || null,
      hadFreeForm: Boolean(freeFormCopy),
      hadVoiceNote: Boolean(voiceScript),
      hadImage: Boolean(imageUrl),
      ...(auditExtras || {}),
    }).catch(() => {});
  }

  return report;
}

/**
 * Hybrid Smart-Router Bulk Broadcaster:
 * - Bucket 1 (active_24h): sends free-form text (+ optional image + Tamil voice note) under Service Free Tier.
 * - Bucket 2 (ctwa_72h_fep): sends Meta-approved template under ₹0 CTWA 72h Free Entry Point.
 * - Bucket 3 (reengage_expired): sends Meta-approved template (paid per delivered msg; replies unlock Bucket 1).
 */
export async function runHybridBulkBroadcast(
  options: HybridBroadcastRunOptions
): Promise<HybridBroadcastResult> {
  const preview = await previewBulkBroadcast(options);
  return dispatchHybridBroadcastToRecipients(preview.recipients, preview.now, options, {
    source: "audience_buckets",
  });
}

export interface MetaTemplateSummary {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  rejectedReason?: string;
  bodyText: string;
  placeholderCount: number;
  hasVideoHeader: boolean;
  hasImageHeader: boolean;
}

/** Fetches live Meta WhatsApp Business message templates (APPROVED / PENDING / REJECTED) from Graph API. */
export async function fetchMetaMessageTemplates(): Promise<{
  ok: boolean;
  templates: MetaTemplateSummary[];
  error?: string;
}> {
  const token = (process.env.WHATSAPP_TOKEN || "").trim();
  const wabaId = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || "").trim();
  const ver = (process.env.WHATSAPP_GRAPH_VERSION || "v22.0").trim() || "v22.0";

  if (!token || !wabaId) {
    return {
      ok: false,
      templates: [],
      error: "WHATSAPP_TOKEN or WHATSAPP_BUSINESS_ACCOUNT_ID is not configured.",
    };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(ver)}/${encodeURIComponent(wabaId)}/message_templates?fields=id,name,status,category,language,rejected_reason,components&limit=100`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    const json = (await res.json().catch(() => null)) as {
      data?: Array<{
        id?: string;
        name?: string;
        status?: string;
        category?: string;
        language?: string;
        rejected_reason?: string;
        components?: Array<{ type?: string; format?: string; text?: string }>;
      }>;
      error?: { message?: string };
    } | null;

    if (!res.ok || !json?.data) {
      return {
        ok: false,
        templates: [],
        error: json?.error?.message || `Meta Graph API returned HTTP ${res.status}`,
      };
    }

    const templates: MetaTemplateSummary[] = json.data.map((t) => {
      const comps = t.components || [];
      const bodyComp = comps.find((c) => (c.type || "").toUpperCase() === "BODY");
      const headerComp = comps.find((c) => (c.type || "").toUpperCase() === "HEADER");
      const bodyText = bodyComp?.text || "";
      let maxPlaceholder = 0;
      for (const m of bodyText.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) {
        const idx = Number(m[1]) || 0;
        if (idx > maxPlaceholder) maxPlaceholder = idx;
      }
      return {
        id: String(t.id || ""),
        name: String(t.name || ""),
        status: String(t.status || "UNKNOWN").toUpperCase(),
        category: String(t.category || "MARKETING").toUpperCase(),
        language: String(t.language || "en"),
        ...(t.rejected_reason && t.rejected_reason !== "NONE"
          ? { rejectedReason: t.rejected_reason }
          : {}),
        bodyText,
        placeholderCount: maxPlaceholder,
        hasVideoHeader: (headerComp?.format || "").toUpperCase() === "VIDEO",
        hasImageHeader: (headerComp?.format || "").toUpperCase() === "IMAGE",
      };
    });

    const rank = (s: string) => (s === "APPROVED" ? 0 : s === "PENDING" ? 1 : 2);
    templates.sort((a, b) => rank(a.status) - rank(b.status) || a.name.localeCompare(b.name));

    return { ok: true, templates };
  } catch (err) {
    return {
      ok: false,
      templates: [],
      error: err instanceof Error ? err.message : "Failed to fetch Meta templates.",
    };
  }
}

export interface CsvContactItem {
  waId: string;
  name: string;
  phone: string;
  customTag?: string;
}

export interface CsvParseResult {
  contacts: CsvContactItem[];
  stats: {
    totalRows: number;
    validCount: number;
    invalidCount: number;
    duplicatesRemoved: number;
    selfExcluded: number;
  };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === "," || ch === "\t") && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/** Normalizes Indian/E.164 mobile strings into clean digits-only WhatsApp IDs. */
export function normalizeCsvPhoneToWaId(rawPhone: string): string | null {
  const firstSegment = String(rawPhone || "").split(":::")[0] || "";
  const digits = firstSegment.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    return digits;
  }
  if (digits.length >= 10 && digits.length <= 15 && !/^0+$/.test(digits)) {
    return digits;
  }
  return null;
}

/**
 * Parses Google Contacts CSV exports, standard Name+Phone CSVs, or plain pasted phone lines
 * into deduplicated WhatsApp-ready contacts.
 */
export function parseBulkContactsCsv(rawInput: string): CsvParseResult {
  const businessTail = normalizePhoneTail(
    process.env.NEXT_PUBLIC_YAGA_WHATSAPP || "919787608569"
  );
  const lines = String(rawInput || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length) {
    return {
      contacts: [],
      stats: { totalRows: 0, validCount: 0, invalidCount: 0, duplicatesRemoved: 0, selfExcluded: 0 },
    };
  }

  let startIdx = 0;
  let nameIdx = -1;
  let firstNameIdx = -1;
  let lastNameIdx = -1;
  let phoneIdx = -1;
  let tagIdx = -1;

  const firstCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
  const looksLikeHeader = firstCols.some((c) =>
    /phone|mobile|whatsapp|contact|first\s*name|given\s*name|\bname\b/.test(c)
  );

  if (looksLikeHeader) {
    startIdx = 1;
    nameIdx = firstCols.findIndex((c) => /^(name|full\s*name|customer|customer\s*name)$/.test(c));
    firstNameIdx = firstCols.findIndex((c) => /^(first\s*name|given\s*name)$/.test(c));
    lastNameIdx = firstCols.findIndex((c) => /^(last\s*name|family\s*name)$/.test(c));
    phoneIdx = firstCols.findIndex((c) =>
      /(phone\s*1\s*-\s*value|mobile|whatsapp|phone\s*number|phone|number|contact)/.test(c)
    );
    tagIdx = firstCols.findIndex((c) => /(city|tag|group|division|notes|label|district)/.test(c));
  }

  const seen = new Set<string>();
  const contacts: CsvContactItem[] = [];
  let totalRows = 0;
  let invalidCount = 0;
  let duplicatesRemoved = 0;
  let selfExcluded = 0;

  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    totalRows += 1;

    let rawName = "";
    let rawPhone = "";
    let rawTag = "";

    const cols = splitCsvLine(line);
    if (looksLikeHeader && phoneIdx >= 0) {
      rawPhone = cols[phoneIdx] || "";
      if (!normalizeCsvPhoneToWaId(rawPhone)) {
        for (let c = 0; c < firstCols.length; c += 1) {
          if (/phone|mobile/.test(firstCols[c]) && normalizeCsvPhoneToWaId(cols[c] || "")) {
            rawPhone = cols[c] || "";
            break;
          }
        }
      }
      if (nameIdx >= 0 && cols[nameIdx]) {
        rawName = cols[nameIdx];
      } else {
        rawName = [cols[firstNameIdx] || "", cols[lastNameIdx] || ""]
          .filter(Boolean)
          .join(" ")
          .trim();
      }
      if (tagIdx >= 0) rawTag = cols[tagIdx] || "";
    } else if (cols.length >= 2) {
      const c0Phone = normalizeCsvPhoneToWaId(cols[0]);
      const c1Phone = normalizeCsvPhoneToWaId(cols[1]);
      if (!c0Phone && c1Phone) {
        rawName = cols[0];
        rawPhone = cols[1];
        rawTag = cols[2] || "";
      } else if (c0Phone && !c1Phone) {
        rawPhone = cols[0];
        rawName = cols[1];
        rawTag = cols[2] || "";
      } else {
        rawName = cols[0];
        rawPhone = cols[1] || cols[0];
        rawTag = cols[2] || "";
      }
    } else {
      const dashSplit = line.match(/^(.+?)\s*[-:|]\s*(\+?\d[\d\s()-]{8,})$/);
      if (dashSplit) {
        rawName = dashSplit[1].trim();
        rawPhone = dashSplit[2].trim();
      } else {
        rawPhone = line;
      }
    }

    const waId = normalizeCsvPhoneToWaId(rawPhone);
    if (!waId) {
      invalidCount += 1;
      continue;
    }
    if (normalizePhoneTail(waId) === businessTail) {
      selfExcluded += 1;
      continue;
    }
    if (seen.has(waId)) {
      duplicatesRemoved += 1;
      continue;
    }
    seen.add(waId);

    contacts.push({
      waId,
      phone: waId,
      name: rawName.replace(/\s+/g, " ").trim() || "Friend",
      ...(rawTag ? { customTag: rawTag.trim() } : {}),
    });
  }

  return {
    contacts,
    stats: {
      totalRows,
      validCount: contacts.length,
      invalidCount,
      duplicatesRemoved,
      selfExcluded,
    },
  };
}

export interface CsvBroadcastPreview {
  now: number;
  parseStats: CsvParseResult["stats"];
  optedOutExcluded: number;
  buyersExcluded: number;
  counts: {
    totalReady: number;
    active24h: number;
    ctwa72hFep: number;
    paidTemplateNeeded: number;
  };
  estimatedPaidTemplateCostInr: number;
  recipients: Array<BroadcastAudienceMember & { customTag?: string }>;
}

/**
 * Previews an uploaded/pasted CSV or mobile contact list, cross-checking against existing
 * WhatsApp chats & buyers so opted-out numbers are suppressed and open 24h/72h windows cost ₹0.
 */
export async function previewCsvBroadcast(options: {
  rawContacts?: string;
  contacts?: CsvContactItem[];
  onlyNonBuyers?: boolean;
  templateCategory?: "marketing" | "utility";
  maxRecipients?: number;
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
}): Promise<CsvBroadcastPreview> {
  const now = options.now ?? Date.now();
  const parsed: CsvParseResult = options.contacts?.length
    ? {
        contacts: options.contacts,
        stats: {
          totalRows: options.contacts.length,
          validCount: options.contacts.length,
          invalidCount: 0,
          duplicatesRemoved: 0,
          selfExcluded: 0,
        },
      }
    : parseBulkContactsCsv(options.rawContacts || "");

  const [chats, buyerTails] = await Promise.all([
    options.chats ? Promise.resolve(options.chats) : listWhatsAppConversations(),
    options.buyerTails ? Promise.resolve(options.buyerTails) : fetchBuyerPhoneTails(),
  ]);

  const chatByTail = new Map<string, WhatsAppChatRecord>();
  for (const ch of chats) {
    const t = normalizePhoneTail(ch.profile.phone || ch.profile.waId);
    if (t) chatByTail.set(t, ch);
  }

  let optedOutExcluded = 0;
  let buyersExcluded = 0;
  const recipients: Array<BroadcastAudienceMember & { customTag?: string }> = [];
  const cap = Math.min(MAX_BROADCAST_BATCH, Math.max(1, Number(options.maxRecipients) || 250));

  for (const item of parsed.contacts) {
    const tail = normalizePhoneTail(item.phone || item.waId);
    const existing = chatByTail.get(tail);
    if (existing?.profile.optedOut) {
      optedOutExcluded += 1;
      continue;
    }
    const isBuyer = buyerTails.has(tail);
    if (options.onlyNonBuyers && isBuyer) {
      buyersExcluded += 1;
      continue;
    }

    const lastInboundAt = existing ? resolveLastInboundTimestamp(existing) : 0;
    const inboundAgeMs = lastInboundAt > 0 ? now - lastInboundAt : -1;
    const adReferralAt = Number(existing?.profile.adReferralAt) || 0;
    const ctwaAgeMs = adReferralAt > 0 ? now - adReferralAt : -1;
    const inside24h = lastInboundAt > 0 && inboundAgeMs >= 0 && inboundAgeMs <= MAX_LEAD_AGE_MS;
    const insideCtwa72h = adReferralAt > 0 && ctwaAgeMs >= 0 && ctwaAgeMs <= CTWA_FEP_WINDOW_MS;

    let bucket: BroadcastBucket;
    let costLabel: string;
    if (inside24h) {
      bucket = "active_24h";
      costLabel = insideCtwa72h
        ? "₹0 (CTWA 72h + 24h Active)"
        : "₹0 (24h Service Tier 1,000/mo)";
    } else if (insideCtwa72h) {
      bucket = "ctwa_72h_fep";
      costLabel = "₹0 (72h CTWA Free Entry Point)";
    } else {
      bucket = "reengage_expired";
      costLabel =
        options.templateCategory === "utility"
          ? "₹0.115 + GST (Utility Template)"
          : "₹0.8631 + GST (Marketing Template)";
    }

    recipients.push({
      waId: item.waId,
      name:
        item.name !== "Friend"
          ? item.name
          : existing?.profile.name || "Friend",
      phone: item.phone,
      lang: existing?.profile.lang || "ta",
      bucket,
      isBuyer,
      isCtwa: Boolean(adReferralAt > 0 || existing?.profile.ctwaClid),
      adSourceId: existing?.profile.adSourceId,
      adHeadline: existing?.profile.adHeadline,
      campaignIntent: existing ? resolveCampaignIntent(existing.profile) : "hot_deals",
      leadTier: existing?.profile.leadTier || "cold",
      lastInboundAt,
      hoursSinceInbound:
        lastInboundAt > 0 ? Math.max(0, Math.round((inboundAgeMs / HOUR_MS) * 10) / 10) : -1,
      ...(adReferralAt > 0 ? { adReferralAt } : {}),
      ...(insideCtwa72h
        ? {
            hoursRemaining72h: Math.max(
              0,
              Math.round(((CTWA_FEP_WINDOW_MS - ctwaAgeMs) / HOUR_MS) * 10) / 10
            ),
          }
        : {}),
      costLabel,
      ...(item.customTag ? { customTag: item.customTag } : {}),
    });

    if (recipients.length >= cap) break;
  }

  const paidUnitCost = options.templateCategory === "utility" ? 0.115 : 0.8631;
  const paidCount = recipients.filter((r) => r.bucket === "reengage_expired").length;

  return {
    now,
    parseStats: parsed.stats,
    optedOutExcluded,
    buyersExcluded,
    counts: {
      totalReady: recipients.length,
      active24h: recipients.filter((r) => r.bucket === "active_24h").length,
      ctwa72hFep: recipients.filter((r) => r.bucket === "ctwa_72h_fep").length,
      paidTemplateNeeded: paidCount,
    },
    estimatedPaidTemplateCostInr: Math.round(paidCount * paidUnitCost * 100) / 100,
    recipients,
  };
}

export interface SavedContactList {
  id: string;
  name: string;
  count: number;
  createdAt: number;
  contacts: CsvContactItem[];
}

/** Saves an uploaded/parsed mobile or CSV contact list in RTDB for one-click campaign reuse. */
export async function saveBulkContactList(
  name: string,
  contacts: CsvContactItem[]
): Promise<SavedContactList> {
  const cleanName = String(name || "").trim().slice(0, 80) || "Imported Contacts";
  const now = Date.now();
  const id = `list_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: SavedContactList = {
    id,
    name: cleanName,
    count: contacts.length,
    createdAt: now,
    contacts: contacts.slice(0, MAX_BROADCAST_BATCH),
  };
  await rtdbSet(`whatsapp/contact_lists/${id}`, entry).catch(() => {});
  return entry;
}

/** Lists saved CSV / mobile contact lists sorted newest-first. */
export async function listSavedContactLists(): Promise<SavedContactList[]> {
  const raw = await rtdbGet<Record<string, SavedContactList>>("whatsapp/contact_lists").catch(
    () => null
  );
  return Object.values(raw || {})
    .filter((l) => Boolean(l?.id && Array.isArray(l.contacts)))
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 20);
}

/** Deletes a saved contact list from RTDB. */
export async function deleteSavedContactList(id: string): Promise<boolean> {
  const clean = String(id || "").trim();
  if (!clean) return false;
  await rtdbDelete(`whatsapp/contact_lists/${clean}`).catch(() => {});
  return true;
}

/**
 * Dispatches a CSV / Mobile Contacts broadcast safely:
 * enforces Approved Meta Templates on cold/>24h numbers while auto-routing any open 24h/72h
 * window overlaps cleanly and logging all outbound messages into whatsapp/chats.
 */
export async function runCsvBulkBroadcast(
  options: HybridBroadcastRunOptions & {
    rawContacts?: string;
    contacts?: CsvContactItem[];
    listName?: string;
    saveList?: boolean;
  }
): Promise<HybridBroadcastResult & { savedListId?: string }> {
  const preview = await previewCsvBroadcast(options);
  let savedListId: string | undefined;
  if (options.saveList && options.listName && !options.dryRun && preview.recipients.length > 0) {
    const saved = await saveBulkContactList(
      options.listName,
      preview.recipients.map((r) => ({
        waId: r.waId,
        name: r.name,
        phone: r.phone,
        ...(r.customTag ? { customTag: r.customTag } : {}),
      }))
    );
    savedListId = saved.id;
  }

  const result = await dispatchHybridBroadcastToRecipients(
    preview.recipients,
    preview.now,
    options,
    {
      source: "csv_contacts",
      listName: options.listName || null,
    }
  );
  return { ...result, ...(savedListId ? { savedListId } : {}) };
}
