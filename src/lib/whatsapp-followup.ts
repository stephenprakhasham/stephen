import { sendWhatsAppText } from "@/lib/whatsapp-cloud";
import {
  updateLocalChatProfile,
  type WhatsAppChatRecord,
} from "@/lib/whatsapp-store";
import {
  fetchActiveProducts,
  listWhatsAppConversations,
  normalizePhoneTail,
  rtdbGet,
  rtdbPatch,
  upsertLeadAndLog,
  type FirebaseOrder,
  type FirebaseProduct,
  type Lang,
} from "@/lib/whatsapp-bot";

export const HOUR_MS = 3_600_000;
/** Stop before Meta's strict 24h customer service window closes. */
export const MAX_LEAD_AGE_MS = 23.5 * HOUR_MS;
/** Minimum gap between automated touches so hourly cron runs stay ~8h apart. */
export const MIN_TOUCH_COOLDOWN_MS = 7.5 * HOUR_MS;
const MAX_BATCH = 50;

const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app";

/** Three automatic free-window reminders spaced at ~8h intervals inside 24 hours. */
export const TOUCH_DELAYS_MS: Record<1 | 2 | 3, number> = {
  1: 8 * HOUR_MS,
  2: 16 * HOUR_MS,
  3: 22.5 * HOUR_MS,
};

export interface FollowupCandidate {
  waId: string;
  name: string;
  phone: string;
  lang: Lang;
  lastInboundAt: number;
  ageMs: number;
  hoursAgo: number;
  followupTouch: number;
  nextDueTouch: 1 | 2 | 3 | null;
  lastProductIds?: string[];
  lastCategory?: string;
}

export interface AutoReminderPreview {
  now: number;
  active24hNonBuyers: number;
  dueTouch1Count: number;
  dueTouch2Count: number;
  dueTouch3Count: number;
  dueTotalCount: number;
  completed3Count: number;
  candidates: FollowupCandidate[];
}

export interface AutoReminderReport {
  ok: boolean;
  dryRun: boolean;
  trigger: "cron" | "manual";
  timestamp: number;
  attempted: number;
  sent: number;
  failedCount: number;
  touchCounts: Record<1 | 2 | 3, number>;
  results: Array<{
    waId: string;
    name: string;
    touch: 1 | 2 | 3;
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
): 1 | 2 | 3 | null {
  if (currentTouch >= 3) return null;
  // Require ~8h gap after any earlier reminder before firing the next one.
  if (currentTouch > 0 && lastSentAt && now - lastSentAt < MIN_TOUCH_COOLDOWN_MS) {
    return null;
  }
  if (currentTouch < 1 && ageMs >= TOUCH_DELAYS_MS[1]) return 1;
  if (currentTouch < 2 && ageMs >= TOUCH_DELAYS_MS[2]) return 2;
  if (currentTouch < 3 && ageMs >= TOUCH_DELAYS_MS[3]) return 3;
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

/** Formats a localized Touch 1 (8h), Touch 2 (16h), or Touch 3 (22.5h) reminder message. */
export function build24hReminderMessage(options: {
  name: string;
  lang: Lang;
  touch: 1 | 2 | 3;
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

  const bodies: Record<Lang, Record<1 | 2 | 3, string>> = {
    ta: {
      1: `வணக்கம்${customerName ? ` ${customerName}` : ""}! Yaga Mart-ல் நீங்கள் பார்த்த *${featuredName}*${priceNote} இப்போது கையிருப்பில் உள்ளது. இன்றைய விலையில் ஆர்டர் செய்ய விரும்புகிறீர்களா?\n\n🛒 பார்க்க: ${dealUrl}`,
      2: `வணக்கம்${customerName ? ` ${customerName}` : ""}! எங்கள் *${featuredName}*${priceNote} சிறப்பு சலுகை இன்னும் நேரலையில் உள்ளது. விலை அல்லது டெலிவரி விவரங்களுக்கு இங்கே பதில் அனுப்பவும்:\n\n🛒 ${dealUrl}`,
      3: `வணக்கம்${customerName ? ` ${customerName}` : ""}! Yaga Mart-ன் இன்றைய சலுகை விரைவில் முடிவடைகிறது. ஆர்டர் செய்ய வேண்டுமென்றால் இந்த இணைப்பில் நேரடியாக பதிவு செய்யலாம்:\n\n🛒 ${dealUrl}`,
    },
    hi: {
      1: `नमस्ते${customerName ? ` ${customerName}` : ""}! Yaga Mart पर *${featuredName}*${priceNote} अभी उपलब्ध है। क्या आप आज के ऑफर प्राइस पर ऑर्डर करना चाहेंगे?\n\n🛒 देखें: ${dealUrl}`,
      2: `नमस्ते${customerName ? ` ${customerName}` : ""}! *${featuredName}*${priceNote} पर हमारा खास ऑफर अभी भी चालू है। कीमत या डिलीवरी जानकारी के लिए यहाँ रिप्लाई करें:\n\n🛒 ${dealUrl}`,
      3: `नमस्ते${customerName ? ` ${customerName}` : ""}! Yaga Mart का आज का स्पेशल ऑफर जल्द समाप्त होने वाला है। ऑर्डर करने के लिए नीचे क्लिक करें:\n\n🛒 ${dealUrl}`,
    },
    en: {
      1: `Hi${customerName ? ` ${customerName}` : ""}! Just checking in from Yaga Mart — *${featuredName}*${priceNote} is in stock right now. Would you like help completing your order?\n\n🛒 View deals: ${dealUrl}`,
      2: `Hi${customerName ? ` ${customerName}` : ""}! Quick reminder from Yaga Mart — our special offer on *${featuredName}*${priceNote} is still active. Reply anytime if you have questions:\n\n🛒 ${dealUrl}`,
      3: `Hi${customerName ? ` ${customerName}` : ""}! Final reminder for today from Yaga Mart — grab today's offer on *${featuredName}*${priceNote} before prices update.\n\n🛒 Order now: ${dealUrl}`,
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
  return { now, products, candidates };
}

/** Returns live 24h non-buyer counts broken down by 8h / 16h / 22.5h touch readiness. */
export async function preview24hAutoReminders(options?: {
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
  products?: FirebaseProduct[];
}): Promise<AutoReminderPreview> {
  const { now, candidates } = await resolveContext(options);
  const dueTouch1Count = candidates.filter((c) => c.nextDueTouch === 1).length;
  const dueTouch2Count = candidates.filter((c) => c.nextDueTouch === 2).length;
  const dueTouch3Count = candidates.filter((c) => c.nextDueTouch === 3).length;

  return {
    now,
    active24hNonBuyers: candidates.length,
    dueTouch1Count,
    dueTouch2Count,
    dueTouch3Count,
    dueTotalCount: dueTouch1Count + dueTouch2Count + dueTouch3Count,
    completed3Count: candidates.filter((c) => c.followupTouch >= 3).length,
    candidates: candidates.slice(0, MAX_BATCH),
  };
}

function pickFeaturedProductForCandidate(
  candidate: FollowupCandidate,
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

/** Sends all due 8h-interval reminders inside the 24h free window automatically. */
export async function run24hAutoReminders(options: {
  trigger?: "cron" | "manual";
  dryRun?: boolean;
  now?: number;
  chats?: WhatsAppChatRecord[];
  buyerTails?: Set<string>;
  products?: FirebaseProduct[];
} = {}): Promise<AutoReminderReport> {
  const trigger = options.trigger || "manual";
  const dryRun = Boolean(options.dryRun);
  const { now, products, candidates } = await resolveContext(options);
  const due = candidates.filter((c) => c.nextDueTouch !== null).slice(0, MAX_BATCH);

  const report: AutoReminderReport = {
    ok: true,
    dryRun,
    trigger,
    timestamp: now,
    attempted: 0,
    sent: 0,
    failedCount: 0,
    touchCounts: { 1: 0, 2: 0, 3: 0 },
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
      report.touchCounts[touch] += 1;
      if (!dryRun) {
        const patch = { followupTouch: touch, followupSentAt: now };
        await upsertLeadAndLog(
          {
            id: `auto_rem_${touch}_${now}`,
            from: candidate.waId,
            senderName: candidate.name,
            text: "",
          },
          "out",
          text,
          "bot",
          `auto_reminder_${touch}`
        );
        await updateLocalChatProfile(candidate.waId, patch);
        await rtdbPatch(`whatsapp/chats/${candidate.waId}/profile`, patch);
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
