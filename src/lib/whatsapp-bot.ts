import crypto from "crypto";
import { synthesizeWhatsAppTamilMp3WithEngine } from "@/lib/audio-mixer";
import {
  downloadWhatsAppMedia,
  markWhatsAppRead,
  sendWhatsAppAudio,
  sendWhatsAppButtons,
  sendWhatsAppDocument,
  sendWhatsAppImage,
  sendWhatsAppList,
  sendWhatsAppText,
  type WhatsAppSendResult,
} from "@/lib/whatsapp-cloud";
import {
  appendLocalChatMessage,
  deleteLocalBotRule,
  getLocalBotPaused,
  getLocalChat,
  getLocalLang,
  getLocalOptOut,
  isMessageProcessedLocal,
  listLocalBotRules,
  listLocalChats,
  markMessageProcessedLocal,
  setLocalBotPaused,
  setLocalLang,
  setLocalOptOut,
  updateLocalChatProfile,
  updateLocalMessageStatus,
  upsertLocalBotRule,
  type BotRule,
  type WhatsAppChatProfile,
  type WhatsAppChatRecord,
} from "@/lib/whatsapp-store";
import {
  buildDigitalNexusReply,
  buildGroundedSiteContext,
  buildPoliciesAndFaqReply,
  extractPriceCeiling,
  findMatchingBundleKits,
  formatKnowledgeProductLine,
  getWholeSiteKnowledge,
  pickDiverseMobileWholesaleItems,
  searchWholeSiteCatalog,
  searchWholeSiteCatalogWithMeta,
  type KnowledgeProduct,
  type WholeSiteKnowledge,
} from "@/lib/whatsapp-knowledge";

import {
  clearWhatsAppVoiceSession,
  findLatestNewOrderIdForPhone,
  getActiveWhatsAppVoiceSession,
  handleWhatsAppEngagementForCustomer,
  handleWhatsAppVoiceOrderReply,
  recordLeadQualificationSignal,
  scoreLeadTier,
  startWhatsAppVoiceOrderSession,
  triggerAutoVoiceMessageForWhatsAppEnquiry,
  type HotDealsOrder,
} from "@/lib/voice-sales";
import { estimateIndiaDeliveryEta, resolveCustomerHonorificTamil } from "@/lib/voice-provider";
import {
  RTDB_BASE,
  rtdbDelete,
  rtdbGet,
  rtdbPatch,
  rtdbSet,
  safeKey,
  type FirebaseOrder,
} from "@/lib/rtdb";

export { safeKey, rtdbGet, rtdbSet, rtdbPatch, rtdbDelete, type FirebaseOrder };
export type { BotRule };

const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app";
const STORE_PHONE = "+91 97876 08569";

export interface FirebaseProduct {
  id: string;
  name: string;
  name_ta?: string;
  name_hi?: string;
  description?: string;
  description_ta?: string;
  category?: string;
  price?: number | string;
  mrp?: number | string;
  status?: string;
  hasImage?: boolean;
  imageVersion?: string | number;
  pack_size?: string;
  moq?: number | string;
}

export interface IncomingWhatsAppMessage {
  id: string;
  from: string;
  senderName?: string;
  text: string;
  interactiveId?: string;
  audio?: {
    id?: string;
    mimeType?: string;
    base64?: string;
  };
  image?: {
    id?: string;
    mimeType?: string;
    base64?: string;
    caption?: string;
  };
  adReferral?: {
    sourceId?: string;
    headline?: string;
    sourceUrl?: string;
    ctwaClid?: string;
  };
}

export interface InboundAttribution {
  adSourceId?: string;
  adHeadline?: string;
  adSourceUrl?: string;
  ctwaClid?: string;
  utmSource?: string;
  utmCampaign?: string;
  refTag?: string;
  cleanText: string;
}

/** Extracts Click-to-WhatsApp referral metadata, UTM params, and inline REF: tags cleanly. */
export function extractInboundAttribution(msg: IncomingWhatsAppMessage): InboundAttribution {
  const rawText = String(msg.text || "").trim();
  const refMatch = rawText.match(/(?:^|\s)[#?]?REF[:=]([A-Za-z0-9_-]{2,48})\b/i);
  const utmCampaignMatch =
    rawText.match(/\butm_campaign=([A-Za-z0-9_-]{2,48})\b/i) ||
    (msg.adReferral?.sourceUrl || "").match(/[?&]utm_campaign=([^&#]+)/i);
  const utmSourceMatch =
    rawText.match(/\butm_source=([A-Za-z0-9_-]{2,48})\b/i) ||
    (msg.adReferral?.sourceUrl || "").match(/[?&]utm_source=([^&#]+)/i);

  const refTag = refMatch?.[1]?.trim();
  const cleaned = rawText
    .replace(/(?:^|\s)[#?]?REF[:=][A-Za-z0-9_-]{2,48}\b/gi, " ")
    .replace(/\butm_(?:source|campaign)=[A-Za-z0-9_-]{2,48}\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  let effectiveText = cleaned || rawText;
  if (refTag && (!cleaned || /^(hi|hello|hey|vanakkam|வணக்கம்|namaste|नमस्ते|start)$/i.test(cleaned))) {
    if (/^(ws|wholesale|bulk|dealer)/i.test(refTag)) effectiveText = "wholesale";
    else if (/^(dig|digital|nexus|reel|web)/i.test(refTag)) effectiveText = "digital nexus";
    else if (/^(deal|deals|hot)/i.test(refTag)) effectiveText = "deals";
    else effectiveText = refTag.replace(/[-_]+/g, " ");
  }

  return {
    adSourceId: msg.adReferral?.sourceId?.slice(0, 80),
    adHeadline: msg.adReferral?.headline?.slice(0, 140),
    adSourceUrl: msg.adReferral?.sourceUrl?.slice(0, 240),
    ctwaClid: msg.adReferral?.ctwaClid?.slice(0, 140),
    utmSource: utmSourceMatch?.[1] ? decodeURIComponent(utmSourceMatch[1]).slice(0, 60) : msg.adReferral ? "meta_ctwa" : undefined,
    utmCampaign: utmCampaignMatch?.[1] ? decodeURIComponent(utmCampaignMatch[1]).slice(0, 80) : undefined,
    refTag,
    cleanText: effectiveText,
  };
}

export interface BotHandleResult {
  action: string;
  botPaused?: boolean;
  duplicate?: boolean;
  matchedCount?: number;
  replyText?: string;
  sendResults: WhatsAppSendResult[];
}

// Fast in-memory deduplication & pause cache (augmented by Firebase when RTDB permits writes)
const recentMessageIds = new Set<string>();
const localPausedUsers = new Set<string>();
const localOptOutUsers = new Set<string>();

const DEFAULT_BOT_ADMIN_PHONES = ["917406624874"];
const MAX_BOT_RULES = 30;
let rulesCache: { rules: BotRule[]; fetchedAt: number } | null = null;
const RULES_TTL_MS = 60 * 1000;

export function clearBotRulesCache(): void {
  rulesCache = null;
}

export function isBotAdminPhone(waId: string): boolean {
  const tail = normalizePhoneTail(waId);
  if (tail.length < 10) return false;
  const rawList = process.env.BOT_ADMIN_PHONES?.trim();
  const allowed = rawList
    ? rawList.split(",").map((s) => normalizePhoneTail(s)).filter((s) => s.length >= 10)
    : DEFAULT_BOT_ADMIN_PHONES.map((s) => normalizePhoneTail(s));
  return allowed.includes(tail);
}

/** Lists all Owner Bot Rules merged across local storage and Firebase RTDB (`whatsapp/instructions`). */
export async function listBotRules(forceRefresh = false): Promise<BotRule[]> {
  if (!forceRefresh && rulesCache && Date.now() - rulesCache.fetchedAt < RULES_TTL_MS) {
    return rulesCache.rules;
  }
  const [local, remote] = await Promise.all([
    listLocalBotRules(),
    rtdbGet<Record<string, BotRule>>("whatsapp/instructions"),
  ]);
  const merged = new Map<string, BotRule>();
  for (const r of local) {
    if (r?.id && r?.text) merged.set(r.id, r);
  }
  if (remote && typeof remote === "object") {
    for (const [id, r] of Object.entries(remote)) {
      if (!r || !r.text) continue;
      const candidate: BotRule = {
        id: r.id || id,
        text: String(r.text).trim(),
        active: r.active !== false,
        source:
          r.source === "whatsapp_voice"
            ? "whatsapp_voice"
            : r.source === "whatsapp"
            ? "whatsapp"
            : "admin_panel",
        createdAt: Number(r.createdAt) || 0,
        updatedAt: Number(r.updatedAt) || Number(r.createdAt) || 0,
        createdBy: r.createdBy,
        ...(r.transcript ? { transcript: String(r.transcript) } : {}),
      };
      const existing = merged.get(candidate.id);
      if (!existing || candidate.updatedAt >= existing.updatedAt) {
        merged.set(candidate.id, candidate);
      }
    }
  }
  const sorted = [...merged.values()].sort(
    (a, b) => (a.createdAt || 0) - (b.createdAt || 0)
  );
  rulesCache = { rules: sorted, fetchedAt: Date.now() };
  return sorted;
}

export async function addBotRule(
  text: string,
  options: {
    source?: "admin_panel" | "whatsapp" | "whatsapp_voice";
    createdBy?: string;
    transcript?: string;
  } = {}
): Promise<BotRule> {
  const clean = text.trim().slice(0, 300);
  if (!clean) throw new Error("Instruction text cannot be empty.");
  const existing = await listBotRules(true);
  if (existing.length >= MAX_BOT_RULES) {
    throw new Error(`Maximum ${MAX_BOT_RULES} rules reached. Delete or edit old rules first.`);
  }
  const now = Date.now();
  const rule: BotRule = {
    id: crypto.randomUUID(),
    text: clean,
    active: true,
    source: options.source || "admin_panel",
    createdAt: now,
    updatedAt: now,
    ...(options.createdBy ? { createdBy: options.createdBy } : {}),
    ...(options.transcript ? { transcript: options.transcript.trim().slice(0, 400) } : {}),
  };
  await upsertLocalBotRule(rule);
  await rtdbSet(`whatsapp/instructions/${rule.id}`, rule);
  clearBotRulesCache();
  return rule;
}

export async function updateBotRule(
  idOrOneBasedIndex: string | number,
  patch: { text?: string; active?: boolean }
): Promise<BotRule | null> {
  const rules = await listBotRules(true);
  const target =
    typeof idOrOneBasedIndex === "number"
      ? rules[idOrOneBasedIndex - 1]
      : /^\d+$/.test(idOrOneBasedIndex)
      ? rules[Number(idOrOneBasedIndex) - 1]
      : rules.find((r) => r.id === idOrOneBasedIndex);
  if (!target) return null;

  const updated: BotRule = {
    ...target,
    text: patch.text !== undefined ? patch.text.trim().slice(0, 300) || target.text : target.text,
    active: patch.active !== undefined ? Boolean(patch.active) : target.active,
    updatedAt: Date.now(),
  };
  await upsertLocalBotRule(updated);
  await rtdbSet(`whatsapp/instructions/${updated.id}`, updated);
  clearBotRulesCache();
  return updated;
}

export async function deleteBotRule(idOrOneBasedIndex: string | number): Promise<BotRule | null> {
  const rules = await listBotRules(true);
  const target =
    typeof idOrOneBasedIndex === "number"
      ? rules[idOrOneBasedIndex - 1]
      : /^\d+$/.test(idOrOneBasedIndex)
      ? rules[Number(idOrOneBasedIndex) - 1]
      : rules.find((r) => r.id === idOrOneBasedIndex);
  if (!target) return null;

  await deleteLocalBotRule(target.id);
  await rtdbDelete(`whatsapp/instructions/${target.id}`);
  clearBotRulesCache();
  return target;
}

export type OwnerReportTopic = "summary" | "orders" | "leads" | "stock";

function toIstDateKey(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function formatInrReport(amount: number): string {
  return `₹${Math.round(Number(amount) || 0).toLocaleString("en-IN")}`;
}

export async function buildOwnerBusinessReport(
  topic: OwnerReportTopic,
  nowMs = Date.now()
): Promise<string> {
  const todayKey = toIstDateKey(nowMs);
  const [ordersMap, leadsMap, queueMap, reelsSched, rules, knowledge] = await Promise.all([
    rtdbGet<Record<string, HotDealsOrder | null>>("orders"),
    rtdbGet<Record<string, Record<string, unknown> | null>>("leads"),
    rtdbGet<Record<string, { status?: string; customerName?: string; total?: number; humanHandoffRequired?: boolean; resolvedByHuman?: boolean } | null>>("voice/queue"),
    rtdbGet<{ lastRunAt?: number; lastStatus?: string; lastSlot?: string }>("marketing/reelsSchedule"),
    listBotRules(true),
    getWholeSiteKnowledge().catch(() => null),
  ]);

  const orders = Object.values(ordersMap || {})
    .filter((o): o is HotDealsOrder => Boolean(o && o.id))
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

  const todayOrders = orders.filter((o) => toIstDateKey(Number(o.createdAt) || 0) === todayKey);
  const todayRevenue = todayOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
  const pendingCod = orders.filter((o) => (o.status || "new") === "new");
  const confirmedOrders = orders.filter((o) => o.status === "confirmed");

  const leads = Object.values(leadsMap || {})
    .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === "object"))
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  const todayLeads = leads.filter((l) => toIstDateKey(Number(l.createdAt) || 0) === todayKey);
  const hotLeads = leads.filter((l) => l.tier === "hot" || l.leadTier === "hot");
  const warmLeads = leads.filter((l) => l.tier === "warm" || l.leadTier === "warm");

  const queueItems = Object.values(queueMap || {}).filter(Boolean);
  const humanFollowUps = queueItems.filter(
    (q) => q && (q.status === "human_follow_up" || q.humanHandoffRequired) && !q.resolvedByHuman
  );

  const allProducts = knowledge?.allProducts || [];
  const lowStockItems = allProducts.filter((p) => p.stockQty !== undefined && p.stockQty <= 5);
  const outOfStockCount = lowStockItems.filter((p) => (p.stockQty ?? 0) <= 0).length;

  if (topic === "orders") {
    const recentLines = orders.slice(0, 5).map((o, i) => {
      const status = (o.status || "new").toUpperCase();
      return `${i + 1}. *${o.customerName || "Customer"}* · ${formatInrReport(Number(o.total) || 0)} · ${status} (\`${o.id.slice(0, 14)}\`)`;
    });
    return (
      `📦 *Owner Orders Report (${todayKey})*\n\n` +
      `• *Today:* ${todayOrders.length} orders · ${formatInrReport(todayRevenue)}\n` +
      `• *Pending COD (new):* ${pendingCod.length}\n` +
      `• *Confirmed Total:* ${confirmedOrders.length} / ${orders.length}\n\n` +
      (recentLines.length > 0 ? `*Latest Orders:*\n${recentLines.join("\n")}` : `_No orders recorded yet._`)
    );
  }

  if (topic === "leads") {
    const recentLeadLines = leads.slice(0, 5).map((l, i) => {
      const name = String(l.name || l.customerName || "Lead");
      const phone = String(l.phone || l.waId || "").slice(-10);
      const tier = String(l.tier || l.leadTier || "warm").toUpperCase();
      const summary = String(l.productSummary || l.source || "Enquiry").slice(0, 32);
      return `${i + 1}. [${tier}] *${name}* (${phone || "N/A"}) — ${summary}`;
    });
    return (
      `🎯 *Owner Leads & CRM Report (${todayKey})*\n\n` +
      `• *Today's New Leads:* ${todayLeads.length} (Total: ${leads.length})\n` +
      `• *Pipeline:* 🔥 ${hotLeads.length} Hot · 🟡 ${warmLeads.length} Warm\n` +
      `• *Human Callbacks Due:* ${humanFollowUps.length}\n\n` +
      (recentLeadLines.length > 0 ? `*Latest Leads:*\n${recentLeadLines.join("\n")}` : `_No CRM leads recorded yet._`)
    );
  }

  if (topic === "stock") {
    const lowLines = lowStockItems.slice(0, 6).map((p, i) =>
      `${i + 1}. *${p.name}* (${p.division}) — ${p.stockQty === 0 ? "OUT OF STOCK" : `${p.stockQty} left`}`
    );
    return (
      `📊 *Owner Inventory & Catalog Report (${todayKey})*\n\n` +
      `• *Active Catalog:* ${allProducts.length} SKUs (Hot Deals: ${knowledge?.hotDeals.length ?? 0} · Wholesale: ${knowledge?.wholesale.length ?? 0} · Supabase: ${knowledge?.supabaseCatalog.length ?? 0})\n` +
      `• *Low/Out-of-Stock (≤5 qty):* ${lowStockItems.length} (${outOfStockCount} at 0)\n\n` +
      (lowLines.length > 0 ? `*Restock Attention:*\n${lowLines.join("\n")}` : `✅ All tracked inventory SKUs have healthy stock (>5 units).`)
    );
  }

  const reelsText = reelsSched?.lastRunAt
    ? `${reelsSched.lastStatus || "ran"} (${toIstDateKey(reelsSched.lastRunAt)})`
    : "Ready (6 AM & 4 PM IST)";
  const activeRulesCount = rules.filter((r) => r.active !== false).length;

  return (
    `📈 *YAGA Executive Business Brief (${todayKey})*\n\n` +
    `💰 *Today's Sales:* ${formatInrReport(todayRevenue)} (${todayOrders.length} orders)\n` +
    `📦 *Pending COD Confirmations:* ${pendingCod.length} (${confirmedOrders.length} confirmed total)\n` +
    `🎯 *Leads Pipeline:* ${todayLeads.length} today · ${hotLeads.length} Hot · ${humanFollowUps.length} callbacks due\n` +
    `🛒 *Catalog & Stock:* ${allProducts.length} active SKUs · ${lowStockItems.length} low-stock alerts\n` +
    `🤖 *Automation:* ${activeRulesCount} active bot rules · Reels: ${reelsText}\n\n` +
    `_Quick Commands:_ \`#orders\`, \`#leads\`, \`#stock\`, \`#list\`, \`#help\``
  );
}

async function tryHandleAdminRuleCommand(
  waId: string,
  text: string,
  dryRun: boolean
): Promise<{ handled: true; action: string; replyText: string; sendResults: WhatsAppSendResult[] } | { handled: false }> {
  const trimmed = text.trim();
  if (!trimmed.startsWith("#")) return { handled: false };
  if (!isBotAdminPhone(waId)) return { handled: false };

  const reportMatch = trimmed.match(/^#(report|summary|status|today|orders|leads|stock)\b/i);
  if (reportMatch) {
    const cmdWord = reportMatch[1].toLowerCase();
    const topic: OwnerReportTopic =
      cmdWord === "orders" ? "orders" : cmdWord === "leads" ? "leads" : cmdWord === "stock" ? "stock" : "summary";
    const replyText = await buildOwnerBusinessReport(topic);
    const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
    return { handled: true, action: `admin_report_${topic}`, replyText, sendResults };
  }

  const addMatch = trimmed.match(/^#(?:rule|add|train|instruction)\s+([\s\S]+)$/i);
  if (addMatch) {
    try {
      const rule = await addBotRule(addMatch[1], { source: "whatsapp", createdBy: waId });
      const all = await listBotRules(true);
      const idx = all.findIndex((r) => r.id === rule.id) + 1;
      const replyText =
        `✅ *Bot Rule #${idx} Saved*\n"${rule.text}"\n\n` +
        `Total rules: ${all.length}. Send any normal message without \`#\` to test how customers see it.`;
      const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
      return { handled: true, action: "admin_rule_added", replyText, sendResults };
    } catch (err) {
      const replyText = `⚠️ ${err instanceof Error ? err.message : "Could not save rule."}`;
      const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
      return { handled: true, action: "admin_rule_error", replyText, sendResults };
    }
  }

  if (/^#(?:list|rules)\b/i.test(trimmed)) {
    const all = await listBotRules(true);
    const replyText =
      all.length > 0
        ? `📋 *Active Owner Bot Rules (${all.length}):*\n\n` +
          all
            .map((r, i) => `${i + 1}. ${r.active ? "✅" : "⏸️"} ${r.text}`)
            .join("\n") +
          `\n\nUse \`#edit <no> <new text>\`, \`#pause <no>\`, \`#enable <no>\`, or \`#delete <no>\`.`
        : `📋 No custom rules saved yet.\n\nSend \`#rule Our support email is ...\` from this number to add one.`;
    const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
    return { handled: true, action: "admin_rule_list", replyText, sendResults };
  }

  const editMatch = trimmed.match(/^#edit\s+(\d+)\s+([\s\S]+)$/i);
  if (editMatch) {
    const num = Number(editMatch[1]);
    const updated = await updateBotRule(num, { text: editMatch[2] });
    const replyText = updated
      ? `✏️ *Rule #${num} Updated*\n"${updated.text}"`
      : `⚠️ Rule #${num} not found. Send \`#list\` to check numbers.`;
    const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
    return { handled: true, action: "admin_rule_updated", replyText, sendResults };
  }

  const toggleMatch = trimmed.match(/^#(pause|enable)\s+(\d+)\s*$/i);
  if (toggleMatch) {
    const enable = toggleMatch[1].toLowerCase() === "enable";
    const num = Number(toggleMatch[2]);
    const updated = await updateBotRule(num, { active: enable });
    const replyText = updated
      ? `${enable ? "✅ Rule #" + num + " enabled" : "⏸️ Rule #" + num + " paused"}: "${updated.text}"`
      : `⚠️ Rule #${num} not found. Send \`#list\` to check numbers.`;
    const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
    return { handled: true, action: "admin_rule_toggled", replyText, sendResults };
  }

  const delMatch = trimmed.match(/^#(?:delete|del|remove)\s+(\d+)\s*$/i);
  if (delMatch) {
    const num = Number(delMatch[1]);
    const deleted = await deleteBotRule(num);
    const replyText = deleted
      ? `🗑️ *Rule #${num} Deleted*\nRemoved: "${deleted.text}"`
      : `⚠️ Rule #${num} not found. Send \`#list\` to check numbers.`;
    const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
    return { handled: true, action: "admin_rule_deleted", replyText, sendResults };
  }

  if (/^#help\b/i.test(trimmed)) {
    const replyText =
      `🛠️ *Owner Bot Commands (Executive BI & Rules):*\n` +
      `• \`#report\` / \`#today\` — Live Sales, COD, Leads & Stock Brief\n` +
      `• \`#orders\` — Today's Revenue & Latest Orders\n` +
      `• \`#leads\` — Hot/Warm Leads & Callback Queue\n` +
      `• \`#stock\` — Catalog Count & Low-Stock Alerts\n` +
      `• \`#rule <instruction>\` — Add a new bot rule\n` +
      `• \`#list\` — Show all saved rules\n` +
      `• \`#edit <no> <new text>\` — Edit rule\n` +
      `• \`#pause <no>\` / \`#enable <no>\` — Toggle rule\n` +
      `• \`#delete <no>\` — Delete rule\n\n` +
      `_Send messages without \`#\` to test normal customer replies._`;
    const sendResults = [await sendWhatsAppText(waId, replyText, dryRun)];
    return { handled: true, action: "admin_rule_help", replyText, sendResults };
  }

  return { handled: false };
}

/**
 * Chooses the reply language for this message.
 * Precedence: explicit English request > this message's language signal >
 * stored preference > English. The choice is persisted so ambiguous follow-ups
 * ("bangles") keep answering in the same language.
 */
export async function resolveLanguage(waId: string, text: string): Promise<Lang> {
  const explicit = detectExplicitLangSwitch(text);
  const detected = detectLanguage(text);
  const stored =
    (await getLocalLang(waId)) ||
    ((await rtdbGet<Lang>(`whatsapp/chats/${waId}/profile/lang`)) ?? undefined);

  let lang: Lang;
  if (explicit) lang = explicit;
  else if (detected !== "en") lang = detected;
  else lang = stored || "en";

  if (lang !== stored) {
    await setLocalLang(waId, lang);
    await rtdbPatch(`whatsapp/chats/${waId}/profile`, {
      lang,
      langUpdatedAt: Date.now(),
    });
  }

  return lang;
}

/** Probes whether the bot can read and write Firebase RTDB. Used by the diagnostics route. */
export async function probeRtdb(): Promise<{
  configured: boolean;
  hasSecret: boolean;
  canReadProducts: boolean;
  canReadChats: boolean;
  canWrite: boolean;
  error?: string;
}> {
  const configured = Boolean(RTDB_BASE);
  const hasSecret = Boolean(process.env.FIREBASE_DB_SECRET);

  if (!configured) {
    return {
      configured: false,
      hasSecret: false,
      canReadProducts: false,
      canReadChats: false,
      canWrite: false,
      error: "FIREBASE_RTDB_URL is not set.",
    };
  }

  const probePath = `whatsapp/_diag_${Date.now()}`;
  const [products, chats, wrote] = await Promise.all([
    rtdbGet<unknown>("products"),
    rtdbGet<unknown>("whatsapp/chats"),
    rtdbSet(probePath, { probe: true }),
  ]);

  if (wrote) {
    // Best-effort cleanup of the probe record.
    await rtdbDelete(probePath).catch(() => {});
  }

  return {
    configured,
    hasSecret,
    canReadProducts: products !== null,
    canReadChats: chats !== null,
    canWrite: wrote,
  };
}

function formatInr(val: number | string | undefined): string {
  const n = Number(val) || 0;
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function normalizePhoneTail(phone: string | undefined): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export type Lang = "ta" | "hi" | "en";

/** Romanised Tamil (Tanglish) markers. Deliberately excludes English words. */
const TANGLISH = new Set([
  "vanakkam", "vanakam", "tamil", "tamizh", "thamizh", "evlo", "evvalavu", "ethana", "vilai", "vilay",
  "irukka", "irukku", "irukkuthu", "illa", "illaya", "venum", "vennum",
  "kudunga", "kuduthurunga", "sollu", "sollunga", "pesu", "pesunga", "anuppu", "anuppunga",
  "romba", "konjam", "seri", "aama", "enna", "yaaru", "enga", "enge",
  "epdi", "eppo", "pannanum", "pannunga", "paakalam", "kaattu", "kaattunga",
  "mudiyuma", "kidaikuma", "kidaikum", "nandri", "thallupadi", "mattum",
  "parcel", "vangi", "vaanganum",
]);

/** Romanised Hindi (Hinglish) markers. */
const HINGLISH = new Set([
  "namaste", "namaskar", "hindi", "kitna", "kitne", "kitni", "kya", "kaise", "kaisa",
  "chahiye", "chahie", "bhejo", "bhejna", "bhejiye", "karo", "karna", "kijiye",
  "paisa", "paise", "sasta", "sasti", "saste", "mehnga", "mehngi", "dikhao",
  "dikhaiye", "bata", "batao", "bataiye", "theek", "thik", "haan", "nahi", "nahin",
  "milega", "milegi", "dhanyavaad", "shukriya", "kahan", "kab", "jaldi",
  "khareedna", "hai", "hain", "aur", "bhai", "bolo",
]);

/**
 * Detects an explicit instruction to respond in Tamil, Hindi, or English
 * (e.g. "respond in tamil", "reply in hindi", "tamil please", "in english").
 */
export function detectExplicitLangSwitch(text: string): Lang | null {
  const raw = String(text || "").trim();
  if (!raw) return null;

  if (
    /^(?:please\s+)?(?:in\s+)?(?:tamil|tamizh|thamizh|தமிழ்|தமிழில்)(?:\s+please)?[.!?]*$/i.test(raw) ||
    /\b(?:respond|reply|talk|speak|chat|write|answer|switch|use|change|message|type)\b.*\b(?:tamil|tamizh|thamizh)\b/i.test(raw) ||
    /\b(?:in|to)\s+(?:tamil|tamizh|thamizh)\b/i.test(raw) ||
    /(?:தமிழில்|தமிழ்\s*ல)/.test(raw)
  ) {
    return "ta";
  }

  if (
    /^(?:please\s+)?(?:in\s+)?(?:hindi|हिंदी|हिन्दी)(?:\s+please)?[.!?]*$/i.test(raw) ||
    /\b(?:respond|reply|talk|speak|chat|write|answer|switch|use|change|message|type)\b.*\bhindi\b/i.test(raw) ||
    /\b(?:in|to)\s+hindi\b/i.test(raw) ||
    /(?:हिंदी\s*में|हिन्दी\s*में)/.test(raw)
  ) {
    return "hi";
  }

  if (isEnglishRequest(raw)) {
    return "en";
  }

  return null;
}

/** Strips standalone language-switch phrases so pure switches route cleanly to the menu. */
function isPureLanguageSwitchCommand(text: string): boolean {
  const cleaned = String(text || "")
    .toLowerCase()
    .replace(
      /\b(?:please|pls|plz|can|you|could|would|respond|reply|talk|speak|chat|write|answer|switch|use|change|message|type|me|only|language|lang|in|to|from|now|onwards|tamil|tamizh|thamizh|hindi|english|angilam|la|pesu|pesunga|sollu|sollunga|bolo)\b/gi,
      " "
    )
    .replace(/(?:தமிழ்|தமிழில்|हिंदी|हिन्दी|में)/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return cleaned.length === 0;
}

/**
 * Detects the customer's language. Native scripts win outright; otherwise
 * romanised lexicons are scored so mixed input like "rate kya hai" resolves to
 * Hindi instead of defaulting to English on the first match.
 */
export function detectLanguage(text: string): Lang {
  const raw = String(text || "");
  if (/[\u0B80-\u0BFF]/.test(raw)) return "ta";
  if (/[\u0900-\u097F]/.test(raw)) return "hi";

  const words = raw
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let ta = 0;
  let hi = 0;
  for (const w of words) {
    if (TANGLISH.has(w)) ta += 1;
    if (HINGLISH.has(w)) hi += 1;
  }

  if (ta === 0 && hi === 0) return "en";
  return ta >= hi ? "ta" : "hi";
}

/** Explicit "switch back to English" requests. */
export function isEnglishRequest(text: string): boolean {
  return /\b(english|angilam|in english|english please)\b/i.test(text);
}

interface MenuRow {
  id: string;
  title: string;
  description: string;
}

interface LangCopy {
  sectionTitle: string;
  button: string;
  welcomeHeader: string;
  welcomeBody: string;
  optOut: string;
  handoff: string;
  rows: MenuRow[];
  xmasTitle: (count: number) => string;
  xmasFooter: (count: number, url: string) => string;
  dealsTitle: (count: number) => string;
  dealsFooter: (url: string) => string;
  wholesaleBody: (count: number, url: string, phone: string) => string;
  shopInfo: (url: string, phone: string) => string;
  orderFound: (summary: string, phone: string) => string;
  orderNotFound: (phone: string) => string;
  orderButtons: [MenuRow, MenuRow, MenuRow];
  searchTitle: string;
  searchFooter: string;
  fallback: (query: string, phone: string) => string;
}

/** Native-script copy (Option A). STORE_PHONE is substituted at send time. */
export const COPY: Record<Lang, LangCopy> = {
  en: {
    sectionTitle: "Browse & Order",
    button: "Choose Option",
    welcomeHeader: "YAGA'S MART · Welcome!",
    welcomeBody:
      "Vanakkam! Welcome to *YAGA'S MART* 🛍️\nTap an option below or type any product name (e.g., *Christmas star*, *Bangles*, *Tree under 400*):",
    optOut:
      'You have been unsubscribed from *YAGA\'S MART* automated messages. Reply *"menu"* anytime to opt back in.',
    handoff:
      'Connecting you to our *YAGA\'S MART* team (STORE_PHONE). Auto-replies are now paused so our staff can assist you directly.\n\n(Send *"menu"* anytime to bring back automated options.)',
    rows: [
      { id: "menu_xmas", title: "🎄 Christmas Special", description: "Stars, LED lights & trees from ₹149" },
      { id: "menu_deals", title: "🔥 Hot Deals & Categories", description: "All latest retail offers" },
      { id: "menu_wholesale", title: "🏭 Wholesale Store", description: "Bulk dealer prices & low MOQ" },
      { id: "menu_order", title: "📦 Track My Order", description: "Check order status by phone or ID" },
      { id: "menu_shop", title: "📍 Shop Address & COD", description: "Sendurai, Dindigul store & delivery info" },
      { id: "menu_agent", title: "👤 Talk to Staff", description: "Connect with our support team" },
    ],
    xmasTitle: (count) =>
      `🎄 *YAGA Christmas Special* (${count} products available, from ₹149!)`,
    xmasFooter: (count, url) =>
      `🛍️ View all ${count} Christmas offers:\n${url}\n\n_Reply with any product name for price/details, or type "agent" to chat with our team._`,
    dealsTitle: (count) => `🔥 *YAGA HOT DEALS* (${count} active offers)`,
    dealsFooter: (url) =>
      `🛍️ Shop all offers:\n${url}\n\n_Type any product name (e.g., "Bangles", "Helicopter", "Tree") to check live price._`,
    wholesaleBody: (count, url, phone) =>
      `🏭 *YAGA MOBILES WHOLESALE*\n` +
      `Bulk dealer pricing · Low MOQ · Fast dispatch · GST billing\n` +
      `📦 ${count} wholesale items currently listed.\n\n` +
      `🔗 Open Wholesale Store:\n${url}\n\n` +
      `Need dealer support? Call/WhatsApp *${phone}* or reply *"agent"*.`,
    shopInfo: (url, phone) =>
      `📍 *YAGA'S MART Store & Delivery*\n` +
      `SMK Complex, Sendurai,\nNatham Taluk, Dindigul – 624403\n\n` +
      `🚚 Free delivery above ₹499 (₹60 flat shipping below ₹499)\n` +
      `💵 Cash on Delivery (COD) across India\n` +
      `🔄 3-day return & replacement · 🛡️ 1-year manufacturer warranty\n` +
      `📞 Phone & WhatsApp: *${phone}*\n` +
      `🌐 ${url}`,
    orderFound: (summary, phone) =>
      `📦 *Your Recent Order(s):*\n\n${summary}\n\nFor dispatch updates, reply *"agent"* or call ${phone}.`,
    orderNotFound: (phone) =>
      `📦 No orders found for your WhatsApp number yet.\n` +
      `Please reply with your *Order ID* (e.g., \`a1b2c3d4-...\`) or type *"agent"* to check with our team on ${phone}.`,
    orderButtons: [
      { id: "menu_agent", title: "Talk to Staff", description: "" },
      { id: "menu_deals", title: "Browse Offers", description: "" },
      { id: "menu_shop", title: "Shop Address", description: "" },
    ],
    searchTitle: "🔍 *Matching Products from YAGA'S MART:*",
    searchFooter: `🛒 To order, tap the link above or reply *"agent"* to order directly here.`,
    fallback: (query, phone) =>
      `Thanks for messaging *YAGA GROUP*! I couldn't find an exact match for *"${query.slice(0, 60)}"*.\n\n• Type *"menu"* to browse all categories\n• Ask for *"Top 10 deals"*, *"Wholesale 105 list"*, *"Mobiles"*, or *"YagaDigiNexus services"*\n• Type *"agent"* to chat directly with our team (${phone})`,
  },
  ta: {
    sectionTitle: "வாங்க & ஆர்டர் செய்யுங்க",
    button: "விருப்பம் தேர்வு",
    welcomeHeader: "YAGA'S MART · நல்வரவு!",
    welcomeBody:
      "வணக்கம்! *YAGA'S MART*-க்கு நல்வரவு 🛍️\nகீழே உள்ள விருப்பத்தைத் தேர்வு செய்யவும் அல்லது பொருளின் பெயரை (எ.கா: *Christmas star*, *Bangles*) அனுப்பவும்:",
    optOut:
      'நீங்கள் *YAGA\'S MART* தானியங்கி செய்திகளிலிருந்து விலகிவிட்டீர்கள். மீண்டும் பெற *"menu"* என அனுப்பவும்.',
    handoff:
      'உங்களை எங்கள் *YAGA\'S MART* குழுவுடன் இணைக்கிறோம் (STORE_PHONE). எங்கள் குழு நேரடியாக உதவும் வகையில் தானியங்கி பதில்கள் நிறுத்தப்பட்டுள்ளன.\n\n(மீண்டும் தானியங்கி விருப்பங்களுக்கு *"menu"* என அனுப்பவும்.)',
    rows: [
      { id: "menu_xmas", title: "🎄 கிறிஸ்துமஸ் சிறப்பு", description: "நட்சத்திரங்கள், LED விளக்குகள் ₹149 முதல்" },
      { id: "menu_deals", title: "🔥 சிறப்பு ஆஃபர்கள்", description: "அனைத்து புதிய விற்பனை ஆஃபர்கள்" },
      { id: "menu_wholesale", title: "🏭 மொத்த விற்பனை", description: "மொத்த விலை & குறைந்த MOQ" },
      { id: "menu_order", title: "📦 ஆர்டர் நிலை", description: "எண் அல்லது ID மூலம் நிலையை அறியவும்" },
      { id: "menu_shop", title: "📍 கடை முகவரி & COD", description: "செந்துறை, திண்டுக்கல் & டெலிவரி தகவல்" },
      { id: "menu_agent", title: "👤 ஊழியரிடம் பேசு", description: "எங்கள் குழுவுடன் இணையுங்கள்" },
    ],
    xmasTitle: (count) =>
      `🎄 *YAGA கிறிஸ்துமஸ் சிறப்பு சலுகைகள்* (${count} பொருட்கள் ₹149 முதல்!)`,
    xmasFooter: (count, url) =>
      `🛍️ அனைத்து ${count} கிறிஸ்துமஸ் ஆஃபர்களையும் பார்க்க:\n${url}\n\n_விலை/விவரங்களுக்கு பொருளின் பெயரை அனுப்பவும், அல்லது எங்கள் குழுவுடன் பேச *"agent"* என அனுப்பவும்._`,
    dealsTitle: (count) => `🔥 *YAGA சிறப்பு ஆஃபர்கள்* (${count} சலுகைகள்)`,
    dealsFooter: (url) =>
      `🛍️ அனைத்து ஆஃபர்களையும் பார்க்க:\n${url}\n\n_உடனடி விலை அறிய பொருளின் பெயரை (எ.கா: "Bangles", "Tree") அனுப்பவும்._`,
    wholesaleBody: (count, url, phone) =>
      `🏭 *YAGA MOBILES மொத்த விற்பனை*\n` +
      `டீலர் மொத்த விலை · குறைந்த MOQ · விரைவு டெலிவரி · GST பில்\n` +
      `📦 தற்போது ${count} மொத்த விற்பனை பொருட்கள் உள்ளன.\n\n` +
      `🔗 மொத்த விற்பனை தளம்:\n${url}\n\n` +
      `டீலர் உதவிக்கு *${phone}* அழைக்கவும் அல்லது *"agent"* என அனுப்பவும்.`,
    shopInfo: (url, phone) =>
      `📍 *YAGA'S MART கடை & டெலிவரி*\n` +
      `SMK காம்ப்ளக்ஸ், செந்துறை,\nநத்தம் தாலுகா, திண்டுக்கல் – 624403\n\n` +
      `🚚 ₹499 மேல் இலவச டெலிவரி (₹499 கீழ் ₹60 கட்டணம்)\n` +
      `💵 Cash on Delivery (COD) இந்தியா முழுவதும் உண்டு\n` +
      `🔄 3 நாட்கள் Return · 🛡️ 1 வருட வாரண்டி\n` +
      `📞 தொலைபேசி & வாட்ஸ்அப்: *${phone}*\n` +
      `🌐 ${url}`,
    orderFound: (summary, phone) =>
      `📦 *உங்கள் சமீபத்திய ஆர்டர் விவரம்:*\n\n${summary}\n\nடெஸ்பாட்ச் தகவலுக்கு *"agent"* என அனுப்பவும் அல்லது ${phone} அழைக்கவும்.`,
    orderNotFound: (phone) =>
      `📦 உங்கள் வாட்ஸ்அப் எண்ணில் ஆர்டர்கள் எதுவும் கிடைக்கவில்லை.\n` +
      `உங்கள் *Order ID*-ஐ அனுப்பவும் அல்லது ${phone}-ல் எங்கள் குழுவுடன் பேச *"agent"* என அனுப்பவும்.`,
    orderButtons: [
      { id: "menu_agent", title: "ஊழியரிடம் பேசு", description: "" },
      { id: "menu_deals", title: "ஆஃபர்கள் பார்க்க", description: "" },
      { id: "menu_shop", title: "கடை முகவரி", description: "" },
    ],
    searchTitle: "🔍 *YAGA'S MART-இல் கிடைத்த பொருட்கள்:*",
    searchFooter: `🛒 ஆர்டர் செய்ய மேலே உள்ள லிங்கை கிளிக் செய்யவும் அல்லது *"agent"* என அனுப்பவும்.`,
    fallback: (query, phone) =>
      `மன்னிக்கவும், *"${query.slice(0, 60)}"* என்பதற்கான தகவல் கிடைக்கவில்லை.\n\n• வகைகளைப் பார்க்க *"menu"* என அனுப்பவும்\n• *"Top 10 deals"*, *"Wholesale"*, *"Mobiles"*, அல்லது *"YagaDigiNexus"* எனக் கேட்கலாம்\n• எங்கள் குழுவுடன் பேச *"agent"* என அனுப்பவும் (${phone})`,
  },
  hi: {
    sectionTitle: "देखें और ऑर्डर करें",
    button: "विकल्प चुनें",
    welcomeHeader: "YAGA'S MART · स्वागत है!",
    welcomeBody:
      "नमस्ते! *YAGA'S MART* में आपका स्वागत है 🛍️\nनीचे कोई विकल्प चुनें या उत्पाद का नाम लिखें (जैसे *Christmas star*, *Bangles*):",
    optOut:
      'आपने *YAGA\'S MART* के स्वचालित संदेशों से सदस्यता रद्द कर दी है। दोबारा पाने के लिए *"menu"* भेजें।',
    handoff:
      'आपको हमारी *YAGA\'S MART* टीम से जोड़ रहे हैं (STORE_PHONE)। टीम सीधे सहायता कर सके इसलिए स्वचालित उत्तर रोक दिए गए हैं।\n\n(स्वचालित विकल्पों के लिए *"menu"* भेजें।)',
    rows: [
      { id: "menu_xmas", title: "🎄 क्रिसमस स्पेशल", description: "स्टार, LED लाइट और ट्री ₹149 से" },
      { id: "menu_deals", title: "🔥 हॉट डील्स", description: "सभी नए ऑफर" },
      { id: "menu_wholesale", title: "🏭 थोक विक्रय", description: "थोक कीमत और कम MOQ" },
      { id: "menu_order", title: "📦 ऑर्डर ट्रैक करें", description: "नंबर या ID से स्थिति देखें" },
      { id: "menu_shop", title: "📍 दुकान पता और COD", description: "सेंदुरै, दिंडुक्कल और डिलीवरी" },
      { id: "menu_agent", title: "👤 स्टाफ से बात करें", description: "हमारी टीम से जुड़ें" },
    ],
    xmasTitle: (count) =>
      `🎄 *YAGA क्रिसमस स्पेशल ऑफर* (${count} उत्पाद ₹149 से!)`,
    xmasFooter: (count, url) =>
      `🛍️ सभी ${count} क्रिसमस ऑफर देखें:\n${url}\n\n_कीमत/जानकारी के लिए किसी उत्पाद का नाम लिखें, या हमारी टीम से बात करने के लिए *"agent"* भेजें।_`,
    dealsTitle: (count) => `🔥 *YAGA हॉट डील्स* (${count} सक्रिय ऑफर)`,
    dealsFooter: (url) =>
      `🛍️ सभी ऑफर देखें:\n${url}\n\n_लाइव कीमत जानने के लिए उत्पाद का नाम लिखें (जैसे "Bangles", "Tree")।_`,
    wholesaleBody: (count, url, phone) =>
      `🏭 *YAGA MOBILES थोक स्टोर*\n` +
      `थोक डीलर कीमत · कम MOQ · तेज़ डिस्पैच · GST बिल\n` +
      `📦 अभी ${count} थोक उत्पाद उपलब्ध हैं।\n\n` +
      `🔗 थोक स्टोर खोलें:\n${url}\n\n` +
      `डीलर सहायता के लिए *${phone}* पर कॉल/WhatsApp करें या *"agent"* भेजें।`,
    shopInfo: (url, phone) =>
      `📍 *YAGA'S MART दुकान पता और डिलीवरी*\n` +
      `SMK कॉम्प्लेक्स, सेंदुरै,\nनथम तालुक, दिंडुक्कल – 624403\n\n` +
      `🚚 ₹499 से ऊपर मुफ्त डिलीवरी (₹499 से कम पर ₹60 शुल्क)\n` +
      `💵 Cash on Delivery (COD) पूरे भारत में उपलब्ध\n` +
      `🔄 3-दिन Return · 🛡️ 1-वर्ष वारंटी\n` +
      `📞 फ़ोन और WhatsApp: *${phone}*\n` +
      `🌐 ${url}`,
    orderFound: (summary, phone) =>
      `📦 *आपके हाल के ऑर्डर:*\n\n${summary}\n\nडिस्पैच अपडेट के लिए *"agent"* भेजें या ${phone} पर कॉल करें।`,
    orderNotFound: (phone) =>
      `📦 आपके WhatsApp नंबर से अभी कोई ऑर्डर नहीं मिला।\n` +
      `कृपया अपना *Order ID* भेजें या ${phone} पर हमारी टीम से जांचने के लिए *"agent"* लिखें।`,
    orderButtons: [
      { id: "menu_agent", title: "स्टाफ से बात करें", description: "" },
      { id: "menu_deals", title: "ऑफर देखें", description: "" },
      { id: "menu_shop", title: "दुकान का पता", description: "" },
    ],
    searchTitle: "🔍 *YAGA'S MART में मिले उत्पाद:*",
    searchFooter: `🛒 ऑर्डर करने के लिए ऊपर दिए लिंक पर टैप करें या *"agent"* भेजें।`,
    fallback: (query, phone) =>
      `माफ़ कीजिए, *"${query.slice(0, 60)}"* के लिए जानकारी नहीं मिली।\n\n• श्रेणियाँ देखने के लिए *"menu"* भेजें\n• *"Top 10 deals"*, *"Wholesale"*, *"Mobiles"*, या *"YagaDigiNexus"* पूछ सकते हैं\n• हमारी टीम से बात करने के लिए *"agent"* भेजें (${phone})`,
  },
};

/** Substitutes runtime values into a copy template. */
export function fillCopy(template: string, storePhone: string): string {
  return template.replace(/STORE_PHONE/g, storePhone);
}


function tokenizeQuery(query: string): string[] {
  const cleaned = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  const stopWords = new Set([
    "hi",
    "hello",
    "hey",
    "vanakkam",
    "price",
    "rate",
    "cost",
    "how",
    "much",
    "is",
    "the",
    "for",
    "show",
    "me",
    "i",
    "want",
    "need",
    "under",
    "below",
    "above",
    "rs",
    "inr",
    "rupees",
    "irukka",
    "enna",
    "விலை",
  ]);

  const out: string[] = [];
  for (const w of cleaned) {
    if (stopWords.has(w) || /^\d+$/.test(w)) continue;
    // Handle common Christmas spelling variation in Firebase titles ("Chirstmas")
    if (w === "christmas" || w === "xmas") {
      out.push("christmas", "chirstmas");
      continue;
    }
    out.push(w);
    if (w.endsWith("s") && w.length > 3) {
      out.push(w.slice(0, -1));
    }
  }
  return [...new Set(out)];
}

function extractMaxPriceFilter(query: string): number | null {
  const m = query.match(/(?:under|below|less than|max|<|kulla)\s*(?:rs\.?|₹)?\s*(\d{2,6})/i);
  if (m) return Number(m[1]);
  return null;
}

export async function fetchActiveProducts(wholesale = false): Promise<FirebaseProduct[]> {
  const raw = await rtdbGet<Record<string, FirebaseProduct>>(
    wholesale ? "wholesale/products" : "products"
  );
  return Object.values(raw || {}).filter(
    (p): p is FirebaseProduct => Boolean(p && p.id && p.status === "active" && p.name)
  );
}

export function searchProducts(query: string, products: FirebaseProduct[]): FirebaseProduct[] {
  const tokens = tokenizeQuery(query);
  const maxPrice = extractMaxPriceFilter(query);

  const filtered =
    maxPrice !== null
      ? products.filter((p) => (Number(p.price) || 0) > 0 && (Number(p.price) || 0) <= maxPrice)
      : products;

  if (tokens.length === 0) {
    if (maxPrice !== null) {
      return filtered.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0)).slice(0, 3);
    }
    return [];
  }

  const scored = filtered
    .map((p) => {
      const hay = [
        p.name,
        p.name_ta,
        p.category,
        p.description,
        p.description_ta,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      let score = 0;
      for (const t of tokens) {
        if (hay.includes(t)) {
          score += p.name.toLowerCase().includes(t) ? 3 : 1;
        }
      }
      return { product: p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (Number(a.product.price) || 0) - (Number(b.product.price) || 0));

  return scored.slice(0, 3).map((x) => x.product);
}

export async function lookupOrdersForSender(
  senderPhone: string,
  text: string
): Promise<FirebaseOrder[]> {
  const [retailOrders, wholesaleOrders] = await Promise.all([
    rtdbGet<Record<string, FirebaseOrder>>("orders"),
    rtdbGet<Record<string, FirebaseOrder>>("wholesale/orders"),
  ]);

  const all = [
    ...Object.values(retailOrders || {}),
    ...Object.values(wholesaleOrders || {}),
  ].filter((o): o is FirebaseOrder => Boolean(o && o.id));

  const senderTail = normalizePhoneTail(senderPhone);
  if (!senderTail) return [];

  const uuidMatch = text.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  );
  if (uuidMatch) {
    const idTarget = uuidMatch[0].toLowerCase();
    return all.filter(
      (o) => o.id.toLowerCase() === idTarget && normalizePhoneTail(o.customerPhone) === senderTail
    );
  }

  return all
    .filter((o) => normalizePhoneTail(o.customerPhone) === senderTail)
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
    .slice(0, 3);
}

function formatProductLine(p: FirebaseProduct, index: number, lang: Lang): string {
  const title =
    lang === "ta" && p.name_ta
      ? p.name_ta
      : lang === "hi" && p.name_hi
      ? p.name_hi
      : p.name;
  const price = Number(p.price) || 0;
  const mrp = Number(p.mrp) || 0;
  const discount =
    mrp > price ? ` (MRP ${formatInr(mrp)}, ${Math.round((1 - price / mrp) * 100)}% OFF)` : "";
  const catLink = `${SITE_ORIGIN}/yaga-hot-deals?category=${encodeURIComponent(p.category || "All")}`;
  return `${index + 1}. *${title}*\n   💰 *${formatInr(price)}*${discount}\n   🔗 ${catLink}`;
}

async function isBotPaused(waId: string): Promise<boolean> {
  // Firebase is the source of truth. The in-memory Set is only a mirror: a
  // stale entry must never override a "resumed" state written elsewhere
  // (admin UI on another instance, direct DB edit, or a fresh deploy).
  const profile = await rtdbGet<{ botPaused?: boolean }>(`whatsapp/chats/${waId}/profile`);

  if (profile && typeof profile.botPaused === "boolean") {
    if (profile.botPaused) {
      localPausedUsers.add(waId);
      return true;
    }
    localPausedUsers.delete(waId);
    return false;
  }

  // Firebase unreachable or no flag yet: fall back to the local store.
  const localFlag = await getLocalBotPaused(waId);
  if (typeof localFlag === "boolean") return localFlag;

  return localPausedUsers.has(waId);
}

export async function setWhatsAppBotPaused(waId: string, paused: boolean): Promise<void> {
  if (paused) localPausedUsers.add(waId);
  else localPausedUsers.delete(waId);
  await setLocalBotPaused(waId, paused);
  await rtdbPatch(`whatsapp/chats/${waId}/profile`, {
    botPaused: paused,
    updatedAt: Date.now(),
  });
}

async function setBotPaused(waId: string, paused: boolean): Promise<void> {
  await setWhatsAppBotPaused(waId, paused);
}

/**
 * Opt-out state. Mirrors local disk state into Firebase when RTDB writes are permitted.
 */
export async function isWhatsAppOptedOut(waId: string): Promise<boolean> {
  // Same rule as isBotPaused: Firebase wins, memory is a mirror only.
  const flag = await rtdbGet<boolean>(`whatsapp/chats/${waId}/profile/optedOut`);

  if (typeof flag === "boolean") {
    if (flag) {
      localOptOutUsers.add(waId);
      return true;
    }
    localOptOutUsers.delete(waId);
    return false;
  }

  if (await getLocalOptOut(waId)) {
    localOptOutUsers.add(waId);
    return true;
  }

  return localOptOutUsers.has(waId);
}

export async function setWhatsAppOptOut(waId: string, optedOut: boolean): Promise<void> {
  if (optedOut) localOptOutUsers.add(waId);
  else localOptOutUsers.delete(waId);
  await setLocalOptOut(waId, optedOut);
  await rtdbPatch(`whatsapp/chats/${waId}/profile`, {
    optedOut,
    updatedAt: Date.now(),
  });
}

const OPT_OUT_PATTERN =
  /^(stop|unsubscribe|opt[\s-]?out|do not (?:message|contact)|dont (?:message|contact)|நிறுத்து|வேண்டாம்)$/i;

function isOptOutCommand(cmd: string): boolean {
  return OPT_OUT_PATTERN.test(cmd.trim());
}

/**
 * Meta delivery-status webhook callback (sent / delivered / read / failed).
 * Records the result against the logged outbound message. Never replies.
 */
export async function handleWhatsAppStatusUpdate(update: {
  messageId: string;
  recipientId?: string;
  status: string;
  errorCode?: number;
  errorMessage?: string;
}): Promise<{ ok: boolean; recorded: boolean }> {
  const waId = (update.recipientId || "").replace(/\D/g, "");
  const localRecorded = waId
    ? await updateLocalMessageStatus({
        waId,
        messageId: update.messageId,
        status: update.status,
        errorCode: update.errorCode,
        errorMessage: update.errorMessage,
      })
    : false;

  if (waId) {
    await rtdbPatch(`whatsapp/chats/${waId}/messages/${update.messageId}`, {
      messageId: update.messageId,
      status: update.status,
      statusUpdatedAt: Date.now(),
      ...(typeof update.errorCode === "number" ? { errorCode: update.errorCode } : {}),
      ...(update.errorMessage ? { errorMessage: update.errorMessage } : {}),
    });

    // Surface Reel & template delivery webhook outcomes directly to Marketing Admin Health
    if (update.status === "failed" || update.status === "delivered" || update.status === "read") {
      const historyMap = await rtdbGet<Record<string, { id?: string; createdAt?: number; whatsapp?: { results?: Array<{ data?: { messages?: Array<{ id?: string }> } }> } }>>("marketing/reelsHistory").catch(() => null);
      const matchingReel = historyMap && typeof historyMap === "object"
        ? Object.entries(historyMap).find(([, entry]) =>
            (entry?.whatsapp?.results || []).some((r) =>
              (r?.data?.messages || []).some((m) => m?.id === update.messageId)
            )
          )
        : undefined;

      if (matchingReel || update.status === "failed") {
        const healthPatch = {
          status: update.status,
          wamid: update.messageId,
          recipient: waId,
          updatedAt: Date.now(),
          ...(typeof update.errorCode === "number" ? { errorCode: update.errorCode } : { errorCode: null }),
          ...(update.errorMessage ? { errorMessage: update.errorMessage } : { errorMessage: null }),
        };
        await Promise.all([
          rtdbSet("marketing/reelsWaHealth", healthPatch).catch(() => null),
          matchingReel
            ? rtdbPatch(`marketing/reelsHistory/${matchingReel[0]}/whatsapp`, {
                deliveryStatus: update.status,
                ...(typeof update.errorCode === "number" ? { deliveryErrorCode: update.errorCode } : {}),
                ...(update.errorMessage ? { deliveryError: update.errorMessage } : {}),
              }).catch(() => null)
            : Promise.resolve(),
        ]);
      }
    }
  }

  return { ok: true, recorded: localRecorded };
}

export async function upsertLeadAndLog(
  msg: IncomingWhatsAppMessage,
  direction: "in" | "out",
  text: string,
  by: "customer" | "bot" | "human" | "simulator",
  action?: string
): Promise<void> {
  const waId = msg.from;
  const now = Date.now();
  const msgKey =
    direction === "in"
      ? msg.id
      : `${by}_${now}_${Math.random().toString(36).slice(2, 6)}`;

  await appendLocalChatMessage({
    waId,
    senderName: msg.senderName,
    id: msgKey,
    direction,
    text,
    by,
    action,
  });

  await rtdbPatch(`whatsapp/chats/${waId}/profile`, {
    name: msg.senderName || "WhatsApp Customer",
    phone: waId,
    updatedAt: now,
  });
  await rtdbSet(`whatsapp/chats/${waId}/messages/${msgKey}`, {
    messageId: msgKey,
    direction,
    text: text.slice(0, 2000),
    timestamp: now,
    by,
    ...(action ? { action } : {}),
  });

  if (direction === "in") {
    const existingLocal = await getLocalChat(waId);
    const existingLeadId =
      existingLocal?.profile.leadId ||
      (await rtdbGet<string>(`whatsapp/chats/${waId}/profile/leadId`));
    if (!existingLeadId) {
      const leadId = crypto.randomUUID();
      const attr = extractInboundAttribution(msg);
      const initialTier = scoreLeadTier({
        text: attr.cleanText,
        ctwaClid: attr.ctwaClid,
        adSourceId: attr.adSourceId,
        refTag: attr.refTag,
        utmCampaign: attr.utmCampaign,
      });
      await appendLocalChatMessage({
        waId,
        id: msgKey,
        direction,
        text,
        by,
        leadId,
      });
      await updateLocalChatProfile(waId, {
        ...(attr.adSourceId ? { adSourceId: attr.adSourceId } : {}),
        ...(attr.adHeadline ? { adHeadline: attr.adHeadline } : {}),
        ...(attr.adSourceUrl ? { adSourceUrl: attr.adSourceUrl } : {}),
        ...(attr.ctwaClid ? { ctwaClid: attr.ctwaClid } : {}),
        ...(attr.utmSource ? { utmSource: attr.utmSource } : {}),
        ...(attr.utmCampaign ? { utmCampaign: attr.utmCampaign } : {}),
        ...(attr.refTag ? { refTag: attr.refTag } : {}),
        leadScore: initialTier.leadScore,
        leadTier: initialTier.leadTier,
      });
      await rtdbSet(`leads/${leadId}`, {
        leadId,
        page: "whatsapp-bot",
        name: msg.senderName || "WhatsApp Customer",
        mobile: waId,
        address: attr.cleanText.slice(0, 120),
        division: "retail",
        source: attr.ctwaClid || attr.adSourceId ? "meta_ctwa" : attr.refTag ? `ref_${attr.refTag}` : "whatsapp_bot",
        ...(attr.adSourceId ? { adSourceId: attr.adSourceId } : {}),
        ...(attr.adHeadline ? { adHeadline: attr.adHeadline } : {}),
        ...(attr.adSourceUrl ? { adSourceUrl: attr.adSourceUrl } : {}),
        ...(attr.ctwaClid ? { ctwaClid: attr.ctwaClid } : {}),
        ...(attr.utmSource ? { utmSource: attr.utmSource } : {}),
        ...(attr.utmCampaign ? { utmCampaign: attr.utmCampaign } : {}),
        ...(attr.refTag ? { refTag: attr.refTag } : {}),
        leadScore: initialTier.leadScore,
        leadTier: initialTier.leadTier,
        leadTierReasons: initialTier.reasons,
        consent: true,
        status: "new",
        assignedTo: "Telecaller 1",
        escalateTo: "Manager",
        createdAt: now,
      });
      await rtdbPatch(`whatsapp/chats/${waId}/profile`, {
        leadId,
        leadScore: initialTier.leadScore,
        leadTier: initialTier.leadTier,
      });
    }
  }
}

/** Copies persisted runtime & follow-up metadata from RTDB onto a local profile without overwriting fresher local values. */
function mergeRemoteProfileFields(
  target: WhatsAppChatProfile,
  remote?: Partial<WhatsAppChatProfile>
): void {
  if (!remote) return;
  const numericFields = [
    "lastInboundAt",
    "optedOutAt",
    "langUpdatedAt",
    "adReferralAt",
    "followupTouch",
    "followupSentAt",
    "ctwaTouch",
    "ctwaSentAt",
    "urgentSentAt",
  ] as const;
  for (const field of numericFields) {
    const remoteVal = Number(remote[field]);
    if (target[field] === undefined && Number.isFinite(remoteVal) && remoteVal > 0) {
      target[field] = remoteVal;
    }
  }
  target.optedOut = target.optedOut || (remote.optedOut ? true : undefined);
  if (!target.lang && remote.lang) target.lang = remote.lang;
  if (!target.leadId && remote.leadId) target.leadId = remote.leadId;
  if (!target.adHeadline && remote.adHeadline) target.adHeadline = remote.adHeadline;
  if (!target.adSourceId && remote.adSourceId) target.adSourceId = remote.adSourceId;
  if (!target.adSourceUrl && remote.adSourceUrl) target.adSourceUrl = remote.adSourceUrl;
  if (!target.ctwaClid && remote.ctwaClid) target.ctwaClid = remote.ctwaClid;
  if (!target.utmSource && remote.utmSource) target.utmSource = remote.utmSource;
  if (!target.utmCampaign && remote.utmCampaign) target.utmCampaign = remote.utmCampaign;
  if (!target.refTag && remote.refTag) target.refTag = remote.refTag;
  if (typeof remote.leadScore === "number" && (target.leadScore === undefined || remote.leadScore > target.leadScore)) {
    target.leadScore = remote.leadScore;
  }
  if (!target.leadTier && remote.leadTier) target.leadTier = remote.leadTier;
  if (!target.qualifiedFields && remote.qualifiedFields) target.qualifiedFields = remote.qualifiedFields;
  if (!target.lastCategory && remote.lastCategory) target.lastCategory = remote.lastCategory;
  if (!target.preferredDivision && remote.preferredDivision) target.preferredDivision = remote.preferredDivision;
  if (!target.honorific && remote.honorific) target.honorific = remote.honorific;
  if ((!target.lastProductIds || !target.lastProductIds.length) && Array.isArray(remote.lastProductIds)) {
    target.lastProductIds = remote.lastProductIds;
  }
}

export async function listWhatsAppConversations(): Promise<WhatsAppChatRecord[]> {
  const local = await listLocalChats();
  const remote = await rtdbGet<
    Record<
      string,
      {
        profile?: Partial<WhatsAppChatRecord["profile"]>;
        messages?: Record<string, Omit<WhatsAppChatRecord["messages"][number], "id">>;
      }
    >
  >("whatsapp/chats");

  if (!remote) return local;

  const merged = new Map<string, WhatsAppChatRecord>(
    local.map((rec) => [rec.profile.waId, rec])
  );

  for (const [waId, entry] of Object.entries(remote)) {
    if (!entry) continue;

    const remoteMsgs = Object.entries(entry.messages || {})
      .map(([id, m]) => ({
        id,
        direction: m.direction || "in",
        text: m.text || "",
        timestamp: Number(m.timestamp) || 0,
        by: m.by || "customer",
        action: m.action,
      }))
      .sort((a, b) => a.timestamp - b.timestamp);

    const existing = merged.get(waId);
    if (existing) {
      // Local record wins for messages, while RTDB carries runtime/follow-up metadata.
      mergeRemoteProfileFields(existing.profile, entry.profile);
      // Prefer a real customer name over the local placeholder.
      const localName = existing.profile.name;
      const remoteName = entry.profile?.name;
      if (
        remoteName &&
        remoteName !== "WhatsApp Customer" &&
        (!localName || localName === "WhatsApp Customer")
      ) {
        existing.profile.name = remoteName;
      }
      // Merge histories by message id instead of preferring local. The local
      // store often holds only our own writes, which hid real customer history.
      const byId = new Map<string, (typeof existing.messages)[number]>();
      for (const m of remoteMsgs) {
        byId.set(m.id, {
          id: m.id,
          direction: m.direction === "out" ? "out" : "in",
          text: m.text,
          timestamp: m.timestamp,
          by: m.by as (typeof existing.messages)[number]["by"],
          action: m.action,
        });
      }
      for (const m of existing.messages) byId.set(m.id, m);

      // RTDB keys are sanitised ("wamid_x") while local keeps "wamid.x", so the
      // same message can appear under two ids. Collapse by content signature.
      const seen = new Set<string>();
      const deduped: (typeof existing.messages)[number][] = [];
      for (const m of byId.values()) {
        const sig = `${m.direction}|${m.by}|${m.timestamp}|${m.text}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        deduped.push(m);
      }

      existing.messages = deduped.sort(
        (a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)
      );

      if (existing.messages.length > 0) {
        existing.profile.lastMessage =
          existing.messages[existing.messages.length - 1]?.text.slice(0, 140) ||
          existing.profile.lastMessage;
      }
      continue;
    }

    const remoteProfile: WhatsAppChatProfile = {
      waId,
      name: entry.profile?.name || "WhatsApp Customer",
      phone: entry.profile?.phone || waId,
      botPaused: Boolean(entry.profile?.botPaused),
      updatedAt: Number(entry.profile?.updatedAt) || remoteMsgs[remoteMsgs.length - 1]?.timestamp || 0,
      assignedTo: entry.profile?.assignedTo || "Telecaller 1",
      lastMessage: remoteMsgs[remoteMsgs.length - 1]?.text.slice(0, 140),
    };
    mergeRemoteProfileFields(remoteProfile, entry.profile);

    merged.set(waId, {
      profile: remoteProfile,
      messages: remoteMsgs,
    });
  }

  return [...merged.values()].sort(
    (a, b) => (b.profile.updatedAt || 0) - (a.profile.updatedAt || 0)
  );
}

export async function getWhatsAppConversation(waId: string): Promise<WhatsAppChatRecord | null> {
  const all = await listWhatsAppConversations();
  return all.find((c) => c.profile.waId === waId) ?? null;
}

export async function sendHumanWhatsAppReply(
  waId: string,
  text: string,
  options: { pauseBot?: boolean; dryRun?: boolean } = {}
): Promise<{ sendResult: WhatsAppSendResult; record: WhatsAppChatRecord }> {
  const cleanText = text.trim();
  const shouldPause = options.pauseBot ?? true;

  const sendResult = await sendWhatsAppText(waId, cleanText, Boolean(options.dryRun));

  // Only take over the conversation if the reply actually went out. A failed
  // send must not silently pause the bot for the customer.
  if (shouldPause && sendResult.ok && !sendResult.skipped) {
    await setWhatsAppBotPaused(waId, true);
  }

  await upsertLeadAndLog(
    { id: `staff_${Date.now()}`, from: waId, text: cleanText },
    "out",
    cleanText,
    "human",
    "manual_reply"
  );
  const record = (await getLocalChat(waId)) ?? {
    profile: {
      waId,
      name: "WhatsApp Customer",
      phone: waId,
      botPaused: shouldPause,
      updatedAt: Date.now(),
    },
    messages: [],
  };
  return { sendResult, record };
}

async function getRecentChatHistory(
  waId: string
): Promise<Array<{ direction: "in" | "out"; text: string }>> {
  const local = await getLocalChat(waId);
  if (local?.messages?.length) {
    return local.messages
      .slice(-6)
      .map((m) => ({ direction: m.direction, text: m.text }));
  }
  const remote = await rtdbGet<
    Record<string, { direction?: string; text?: string; timestamp?: number }>
  >(`whatsapp/chats/${waId}/messages`);
  if (!remote) return [];
  return Object.values(remote)
    .filter((m) => m && m.text)
    .sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0))
    .slice(-6)
    .map((m) => ({
      direction: m.direction === "out" ? "out" : "in",
      text: String(m.text || ""),
    }));
}

async function getProfileMeta(
  waId: string
): Promise<{
  lastProductIds: string[];
  lastCategory?: string;
  preferredDivision?: WhatsAppChatProfile["preferredDivision"];
  honorific?: WhatsAppChatProfile["honorific"];
}> {
  const local = await getLocalChat(waId);
  if (
    local?.profile?.lastProductIds?.length ||
    local?.profile?.lastCategory ||
    local?.profile?.preferredDivision ||
    local?.profile?.honorific
  ) {
    return {
      lastProductIds: local.profile.lastProductIds || [],
      lastCategory: local.profile.lastCategory,
      preferredDivision: local.profile.preferredDivision,
      honorific: local.profile.honorific,
    };
  }
  const remote = await rtdbGet<{
    lastProductIds?: string[];
    lastCategory?: string;
    preferredDivision?: WhatsAppChatProfile["preferredDivision"];
    honorific?: WhatsAppChatProfile["honorific"];
  }>(`whatsapp/chats/${waId}/profile`);
  return {
    lastProductIds: Array.isArray(remote?.lastProductIds) ? remote.lastProductIds : [],
    lastCategory: remote?.lastCategory,
    preferredDivision: remote?.preferredDivision,
    honorific: remote?.honorific,
  };
}

async function rememberCustomerSegment(
  waId: string,
  meta: {
    preferredDivision?: WhatsAppChatProfile["preferredDivision"];
    honorific?: WhatsAppChatProfile["honorific"];
  },
  dryRun: boolean
): Promise<void> {
  const patch: Partial<WhatsAppChatProfile> = {};
  if (meta.preferredDivision) patch.preferredDivision = meta.preferredDivision;
  if (meta.honorific) patch.honorific = meta.honorific;
  if (Object.keys(patch).length === 0) return;
  await updateLocalChatProfile(waId, patch);
  if (!dryRun) {
    await rtdbPatch(`whatsapp/chats/${waId}/profile`, patch);
  }
}

async function rememberLastShownProducts(
  waId: string,
  products: Array<{ id: string; category?: string }>,
  dryRun: boolean
): Promise<void> {
  if (!products.length) return;
  const lastProductIds = products.slice(0, 6).map((p) => p.id);
  const lastCategory = products[0]?.category || undefined;
  const patch: Record<string, unknown> = { lastProductIds };
  if (lastCategory) patch.lastCategory = lastCategory;
  await updateLocalChatProfile(waId, { lastProductIds, lastCategory });
  if (!dryRun) {
    await rtdbPatch(`whatsapp/chats/${waId}/profile`, patch);
  }
}

const GEMINI_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "search_catalog",
        description:
          "Search live YAGA products across Hot Deals, Wholesale, Mobiles, Jewellery, and Bundle Kits.",
        parameters: {
          type: "OBJECT",
          properties: {
            query: { type: "STRING", description: "Keywords or product description" },
            scope: {
              type: "STRING",
              enum: ["all", "retail", "wholesale"],
              description: "Catalog scope (default all)",
            },
          },
          required: ["query"],
        },
      },
      {
        name: "send_product_image",
        description:
          "Actually send a WhatsApp product photo card to the customer. Call this whenever the customer asks for a photo/image/pic or asks closely about one specific product that has [photo].",
        parameters: {
          type: "OBJECT",
          properties: {
            product_id_or_name: {
              type: "STRING",
              description: "Product ID (e.g. from id:...) or exact product name",
            },
          },
          required: ["product_id_or_name"],
        },
      },
      {
        name: "get_store_facts",
        description:
          "Get official YAGA GROUP store address, delivery/COD, returns/warranty, Digital Nexus pricing, and active Owner Special Rules.",
        parameters: {
          type: "OBJECT",
          properties: {
            topic: { type: "STRING", description: "Optional topic such as email, shipping, returns, digital" },
          },
        },
      },
      {
        name: "lookup_customer_orders",
        description: "Check recent orders placed by this customer's WhatsApp number.",
        parameters: {
          type: "OBJECT",
          properties: {
            order_id: { type: "STRING", description: "Optional full or partial order ID" },
          },
        },
      },
      {
        name: "handoff_to_human",
        description: "Pause the auto-bot and hand off to a human staff member when explicitly requested.",
        parameters: {
          type: "OBJECT",
          properties: {
            reason: { type: "STRING", description: "Short reason for staff handoff" },
          },
        },
      },
      {
        name: "send_voice_note",
        description:
          "Generate and send a real spoken Tamil/English audio voice note on WhatsApp whenever the customer asks for a voice note, audio message, or speaks in a voice note.",
        parameters: {
          type: "OBJECT",
          properties: {
            spoken_text: {
              type: "STRING",
              description: "Natural conversational Tamil or English speech script (no URLs, markdown stars, or emojis; keep under 450 characters).",
            },
          },
          required: ["spoken_text"],
        },
      },
    ],
  },
];

interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { name: string; args?: Record<string, unknown> };
  functionResponse?: { name: string; response: Record<string, unknown> };
}

async function askGeminiFallback(
  query: string,
  knowledge: WholeSiteKnowledge,
  history: Array<{ direction: "in" | "out"; text: string }>,
  lang: Lang,
  ctx?: {
    waId: string;
    dryRun: boolean;
    shouldLog: boolean;
    sendResults: WhatsAppSendResult[];
    rules: BotRule[];
    lastProductIds: string[];
    preferredDivision?: string;
    honorific?: string;
  }
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !query.trim()) return null;

  const systemPrompt = buildGroundedSiteContext({
    knowledge,
    query,
    history,
    lang,
    rules: ctx?.rules,
    lastProductIds: ctx?.lastProductIds,
    preferredDivision: ctx?.preferredDivision,
    honorific: ctx?.honorific,
  });

  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = Array.from(
    new Set(
      [preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-flash-latest"].filter(
        (m): m is string => Boolean(m)
      )
    )
  );

  const shownProducts: Array<{ id: string; category?: string }> = [];

  async function executeTool(
    name: string,
    args: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (name === "search_catalog") {
      const q = String(args.query || query);
      const scopeRaw = String(args.scope || "all");
      const scope =
        scopeRaw === "wholesale" || scopeRaw === "retail" ? scopeRaw : "all";
      const meta = searchWholeSiteCatalogWithMeta(q, knowledge, { scope, limit: 8 });
      for (const p of meta.products) shownProducts.push(p);
      return {
        allKeywordsMatched: meta.allCoreTokensMatched,
        matches: meta.products.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          price: p.price,
          mrp: p.mrp,
          source: p.source,
          hasImage: p.hasImage,
          url: p.url,
        })),
      };
    }

    if (name === "send_product_image" && ctx) {
      const needle = String(args.product_id_or_name || "").trim();
      const needleLow = needle.toLowerCase();
      const firstMatch =
        knowledge.allProducts.find((p) => p.id.toLowerCase() === needleLow) ||
        knowledge.allProducts.find((p) => p.name.toLowerCase() === needleLow) ||
        searchWholeSiteCatalog(needle || query, knowledge, { scope: "all", limit: 1 })[0];
      const target =
        firstMatch ||
        (ctx.lastProductIds.length > 0
          ? knowledge.allProducts.find((p) => p.id === ctx.lastProductIds[0])
          : undefined);
      if (!target) {
        return { sent: false, reason: "Product not found in catalog." };
      }
      shownProducts.push(target);
      const resolvedUrl = resolveKnowledgeProductImageUrl(target);
      if (resolvedUrl) {
        const caption = `${target.name} — ${formatInr(target.price)}${target.moq ? ` (MOQ ${target.moq})` : ""}`;
        ctx.sendResults.push(
          await sendWhatsAppImage(ctx.waId, resolvedUrl, caption, ctx.dryRun)
        );
        return {
          sent: true,
          productId: target.id,
          name: target.name,
          price: target.price,
          url: target.url,
        };
      }
      return {
        sent: false,
        reason: "Direct WhatsApp image file is not attached for this item; share the product link instead.",
        name: target.name,
        price: target.price,
        url: target.url,
      };
    }

    if (name === "get_store_facts") {
      return {
        storeName: "YAGA GROUP (YAGA'S MART / YAGA MOBILES / YAGA DIGITAL NEXUS)",
        address: "SMK Complex, Sendurai, Natham Taluk, Dindigul – 624403, Tamil Nadu",
        phone: STORE_PHONE,
        delivery: "Free delivery above ₹499; ₹60 flat shipping below ₹499. Pan-India COD available.",
        returnsAndWarranty: "3-day return/replacement from delivery; manufacturer warranty (typically 1 year).",
        emailPolicy: "Only state an email address if explicitly specified inside Owner Special Rules; otherwise invite customer to WhatsApp/call +91 97876 08569.",
        ownerRules: (ctx?.rules || []).filter((r) => r.active !== false).map((r) => r.text),
      };
    }

    if (name === "lookup_customer_orders" && ctx) {
      const orderHint = String(args.order_id || query);
      const matches = await lookupOrdersForSender(ctx.waId, orderHint);
      return {
        count: matches.length,
        orders: matches.map((o) => ({
          id: o.id.slice(0, 8),
          status: String(o.status || "new").toUpperCase(),
          total: o.total || 0,
          items: (o.items || []).map((it) => `${it.name || "Item"} x${it.qty || 1}`),
        })),
      };
    }

    if (name === "handoff_to_human" && ctx) {
      if (ctx.shouldLog) await setBotPaused(ctx.waId, true);
      return { paused: true, staffPhone: STORE_PHONE };
    }

    if (name === "send_voice_note" && ctx) {
      const spoken = String(args.spoken_text || "").trim().slice(0, 500);
      if (!spoken) return { sent: false, reason: "Empty voice script" };
      const synth = await synthesizeWhatsAppTamilMp3WithEngine(spoken, {
        speakingRate: 1.04,
        skipRemainingEnglish: lang === "ta",
      });
      if (!synth.buffer) {
        return { sent: false, reason: "Audio synthesis unavailable" };
      }
      const audioRes = await sendWhatsAppAudio(ctx.waId, synth.buffer, ctx.dryRun);
      ctx.sendResults.push(audioRes);
      return {
        sent: Boolean(audioRes.ok),
        engine: synth.engine,
        skipped: Boolean(audioRes.skipped),
      };
    }

    return { error: `Unknown tool ${name}` };
  }

  for (const model of models) {
    try {
      const contents: Array<{ role: string; parts: GeminiPart[] }> = [
        {
          role: "user",
          parts: [{ text: `${systemPrompt}\n\nCustomer latest message: ${query}` }],
        },
      ];

      for (let round = 0; round < 3; round += 1) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents,
              ...(ctx ? { tools: GEMINI_TOOLS } : {}),
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 800,
              },
            }),
          }
        );
        if (!res.ok) break;
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
        };
        const parts = data.candidates?.[0]?.content?.parts || [];
        const fnCalls = parts.filter((p) => Boolean(p.functionCall?.name));

        if (fnCalls.length > 0 && ctx) {
          contents.push({ role: "model", parts });
          const responseParts: GeminiPart[] = [];
          for (const call of fnCalls) {
            const fc = call.functionCall!;
            const result = await executeTool(fc.name, fc.args || {});
            responseParts.push({
              functionResponse: {
                name: fc.name,
                response: { result },
              },
            });
          }
          contents.push({ role: "user", parts: responseParts });
          continue;
        }

        const reply = parts
          .filter((p) => !p.thought && typeof p.text === "string")
          .map((p) => p.text)
          .join("")
          .trim();
        if (reply) {
          if (ctx && shownProducts.length > 0) {
            await rememberLastShownProducts(ctx.waId, shownProducts, ctx.dryRun);
          }
          return reply;
        }
        break;
      }
    } catch {
      // try next fallback model
    }
  }
  return null;
}

export interface VoiceUnderstandingResult {
  intent:
    | "question"
    | "add_rule"
    | "list_rules"
    | "edit_rule"
    | "delete_rule"
    | "business_report"
    | "test_query"
    | "unclear";
  transcript: string;
  ruleText?: string;
  reportTopic?: OwnerReportTopic;
  deleteIndex?: number;
  editIndex?: number;
}

function hasExplicitRuleSaveDirective(text: string): boolean {
  const clean = String(text || "").trim();
  if (!clean) return false;
  return (
    /^(?:#rule|#add|#instruction|#train)\b/i.test(clean) ||
    /\b(?:add\s+(?:a\s+|new\s+)?(?:bot\s+)?rule|save\s+(?:this\s+|as\s+(?:a\s+)?)?(?:rule|instruction)|create\s+(?:a\s+)?rule|new\s+bot\s+rule|remember\s+(?:this|that)\s+for\s+customers|tell\s+customers\s+to)\b/i.test(
      clean
    ) ||
    /(புது\s*ரூல்|ரூல்\s*(?:சேர்|ஆட்|போடு)|ரூலா\s*(?:சேர்|சேவ்)|இன்ஸ்ட்ரக்ஷன்\s*(?:சேர்|சேவ்|ஆட்)|இனிமேல்\s*கஸ்டமர|கஸ்டமர்களுக்கு\s*(?:இப்படி\s*)?சொல்லு|ஞாபகம்\s*வச்சுக்கோ)/.test(
      clean
    )
  );
}

function isLikelyQuestionOrChatForOwner(text: string): boolean {
  const clean = String(text || "").trim();
  if (!clean) return false;
  if (hasExplicitRuleSaveDirective(clean)) return false;
  if (/\?/.test(clean)) return true;
  if (
    /\b(?:what|why|how|where|when|which|who|explain|tell\s+me|describe|meaning|does|is\s+it|can\s+we|can\s+i|check|price|rate|stock|available|hi|hello|vanakkam)\b/i.test(
      clean
    )
  ) {
    return true;
  }
  if (
    /(என்ன|எதுக்கு|ஏன்|எப்படி|எவ்வளவு|எப்ப|எங்க|யார்|இருக்கா|இருக்கு|கிடைக்குமா|முடியுமா|சொல்லுங்க|சொல்லு|விளக்கு|பத்தி|அர்த்தம்|வணக்கம்|ஹலோ|அது என்ன|இது என்ன)/.test(
      clean
    )
  ) {
    return true;
  }
  if (
    /\b(?:ai\s*brain|learning\s*queue|knowledge\s*base|bulk\s*broadcast|admin\s*panel|meta\s*template|ctwa|sandbox)\b/i.test(
      clean
    )
  ) {
    return true;
  }
  return false;
}

function isOwnerPlatformQuestion(text: string): boolean {
  const clean = String(text || "").trim();
  if (!clean || hasExplicitRuleSaveDirective(clean) || clean.startsWith("#")) return false;
  return (
    /\b(?:ai\s*brain|ai\s*v2|learning\s*queue|knowledge\s*base|bulk\s*broadcast|broadcast\s*(?:tab|panel|bucket|feature)|ctwa\s*72|meta\s*templates?|admin\s*panel|bot\s*rules?|voice\s*instruction|feature\s*flags?|sandbox|handoff\s*tickets?|reels?\s*auto[-\s]*post|ai_admin_writes|yaga\s*ai)\b/i.test(
      clean
    ) ||
    /(அட்மின்\s*பேனல்|ஏஐ\s*பிரெயின்|பிரெயின்|லெர்னிங்\s*க்யூ|பல்க்\s*பிராட்காஸ்ட்|வாய்ஸ்\s*இன்ஸ்ட்ரக்ஷன்)/.test(
      clean
    )
  );
}

function isOwnerNaturalReportQuestion(text: string): OwnerReportTopic | null {
  const clean = String(text || "").trim();
  if (!clean || clean.startsWith("#") || isOwnerPlatformQuestion(clean)) return null;
  const asksTodayOrSummary =
    /\b(?:today'?s?|daily|business|sales|revenue)\s*(?:report|summary|status|stats|count)\b/i.test(clean) ||
    /(இன்றைய|இன்னைக்கு).*(சேல்ஸ்|வியாபாரம்|ரிப்போர்ட்|ஸ்டேட்டஸ்|ஆர்டர்)/.test(clean);
  if (asksTodayOrSummary) return "summary";

  if (
    /\b(?:how\s+many|pending|today'?s?|recent|list)\s+(?:cod\s+)?orders?\b/i.test(clean) ||
    /(?:pending|எத்தனை|இன்னைக்கு).*(?:ஆர்டர்|cod)/.test(clean)
  ) {
    return "orders";
  }
  if (
    /\b(?:how\s+many|hot|warm|today'?s?|recent|list)\s+leads?\b/i.test(clean) ||
    /(?:எத்தனை|இன்னைக்கு).*லீட்ஸ்?/.test(clean)
  ) {
    return "leads";
  }
  if (/\b(?:low\s*stock|stock\s*(?:status|alert|count))\b/i.test(clean)) {
    return "stock";
  }
  return null;
}

const YAGA_OWNER_PLATFORM_REFERENCE = `
YAGA GROUP Platform & Admin Panel Modules (Exact Live Facts):
1. 🧠 AI Brain (Admin Panel -> AI Brain tab, powered by YAGA AI v2):
   - Live Feature Flags: AI_INTELLIGENCE_ENABLED (active), AI_LEARNING_ENABLED (active), AI_ADMIN_WRITES_ENABLED (LOCKED OFF for safety so no customer/chat write can change live product prices), AI_MEMORY_RETENTION_DAYS (30 days with automatic PII redaction).
   - 🧪 Sandbox Tester: Test customer queries like "அது எவ்வளவு?" or "Treams charger warranty?" in dry-run mode without sending live WhatsApp messages, and inspect Intent, Language, Risk Level, Tools Used, and Validator Guards.
   - 📥 Learning Queue: Automatically collects unanswered questions, missing manufacturer warranties, and customer corrections from chats so Admin can approve and add the verified answer once.
   - 📚 Versioned Knowledge Base: Approved FAQs (v1, v2, etc.) with division targeting (Hot Deals / Wholesale / Mobiles / Jewellery / Digital), Tamil/Tanglish aliases, effective/expiry dates, and 1-click rollback.
   - 🎫 Human Handoffs & Phase 4 Proposals: View escalated customer support tickets and preview audited before/after price/stock change proposals safely.
2. 📢 Bulk Broadcast (Admin Panel -> Bulk Broadcast tab):
   - 3 Compliance Buckets to avoid Meta #131047 error:
     * Bucket 1 (0–24h Active Responders): Free-form text + image + Tamil MP3 voice note (1,000/mo Service free, then ₹0.115/msg + GST).
     * Bucket 2 (24–72h CTWA Meta Ad Leads): Approved Meta Template at ₹0 inside the 72h Free Entry Point.
     * Bucket 3 (>72h Old Orders & CSV/VCF Contacts): Approved Meta Marketing/Utility Templates (₹0.8631 Marketing / ₹0.1150 Utility + 18% GST). Shows exact pre-send Est. Cost (₹) and saves reusable Contact Lists.
3. 💬 WhatsApp CRM & Bot Rules:
   - #report / #orders / #leads / #stock for live Executive BI, #rule <text> / #list / #edit / #pause / #delete to manage custom instructions.
   - Voice notes from whitelisted owner numbers now answer questions intelligently (both Text & Tamil Voice Note reply!) and ONLY save Bot Rules when explicitly asked to add/save a rule.
4. 🤖 2x Daily Auto-Reels (6:00 AM & 4:00 PM IST): Auto-renders Cinema V5 reels with Tamil voiceover and posts to Instagram, Facebook Page, and forwards MP4 to Owner WhatsApp.
`.trim();

function buildOwnerPlatformDeterministicAnswer(text: string, lang: Lang): string {
  const q = text.toLowerCase();
  const isTa = lang === "ta" || /[\u0B80-\u0BFF]/.test(text);

  if (/\b(?:ai\s*brain|ai\s*v2|learning\s*queue|knowledge\s*base|sandbox|feature\s*flag)\b/.test(q) || /(ஏஐ\s*பிரெயின்|பிரெயின்)/.test(text)) {
    return isTa
      ? `🧠 *Admin Panel-ல் உள்ள AI Brain என்றால் என்ன?*\n\nஇது நம் WhatsApp AI பாட்டின் **அறிவு மற்றும் பாதுகாப்பு கட்டுப்பாட்டு மையம் (YAGA AI v2 Control Center)** ஆகும். இதில் 5 முக்கிய வசதிகள் உள்ளன:\n\n` +
        `1️⃣ *Live Status & Safety Flags:* AI v2 On-ஆ உள்ளதா, 30-நாள் Customer Memory & Price Protection Lock (` +
        "`AI_ADMIN_WRITES_ENABLED=OFF`" +
        `) நிலையைக் காட்டும்.\n` +
        `2️⃣ *🧪 Sandbox Tester:* கஸ்டமர்களுக்கு மெசேஜ் அனுப்பாமலேயே *"அது எவ்வளவு?"*, *"Warranty இருக்கா?"* போன்ற கேள்விகளை நீங்கள் டெஸ்ட் செய்து பாட் எப்படி பதில் தருகிறது என்று பார்க்கலாம்.\n` +
        `3️⃣ *📥 Learning Queue:* கஸ்டமர் கேட்ட கேள்விக்குத் தரவுத்தளத்தில் தகவல் இல்லையென்றால் (உதா: Warranty விவரம்), அது தானாக இங்கே சேரும் — நீங்கள் ஒருமுறை பதில் சேர்த்தால் போதும், இனி அந்தக் கேள்விக்குப் பாட் சரியாகப் பதில் சொல்லும்!\n` +
        `4️⃣ *📚 Versioned Knowledge Base:* Delivery, COD, GST, Digital Nexus போன்ற FAQ-களை தமிழ்/English-ல் சேமித்து, பழைய Offer முடிந்தால் auto-expire செய்யலாம்.\n` +
        `5️⃣ *🎫 Handoffs & Proposals:* Staff உதவி கேட்ட டிக்கெட்டுகள் மற்றும் Price/Stock மாற்ற Proposals இங்கே இருக்கும்.\n\n` +
        `🔗 பார்க்க: https://yagagroup.vercel.app/yaga-hot-deals (Admin → AI Brain)`
      : `🧠 *What is AI Brain in the Admin Panel?*\n\nIt is the **control & training center for YAGA AI v2**:\n` +
        `1. *Live Guardrails:* Shows active flags (30-day memory, anti-hallucination guard, price-write safety lock).\n` +
        `2. *🧪 Sandbox Tester:* Dry-test customer queries without messaging live users.\n` +
        `3. *📥 Learning Queue:* Captures unanswered questions, missing warranties & corrections for 1-click admin approval.\n` +
        `4. *📚 Versioned Knowledge Base:* Publish Tamil/English FAQs with version history & expiry dates.\n` +
        `5. *🎫 Human Handoffs:* Tracks escalations needing staff follow-up.\n\n` +
        `🔗 https://yagagroup.vercel.app/yaga-hot-deals (Admin → AI Brain)`;
  }

  if (/\b(?:bulk\s*broadcast|broadcast|ctwa|meta\s*template)\b/.test(q) || /(பல்க்\s*பிராட்காஸ்ட்)/.test(text)) {
    return isTa
      ? `📢 *Bulk Broadcast Tab:*\nWhatsApp கஸ்டமர்களை 3 பாதுகாப்பான பிரிவுகளாகப் பிரித்து மெசேஜ் அனுப்பும் வசதி:\n• *0–24h Active:* Free-form Text + Photo + Tamil Voice Note (1,000/mo ₹0)\n• *24–72h Ad Leads (CTWA):* Meta Template ₹0-ல் Follow-up\n• *>72h & CSV Contacts:* Approved Meta Templates (அனுப்புவதற்கு முன்பே Est. Cost ₹ காட்டும்).`
      : `📢 *Bulk Broadcast Tab:*\nSplits contacts into 3 Meta-compliant buckets: 0–24h Free-form + Voice, 24–72h CTWA Ad Leads (₹0 Template), and >72h / CSV Contacts (Approved Meta Templates with pre-send cost preview).`;
  }

  return isTa
    ? `🛠️ *YAGA Admin & AI System சுருக்கம்:*\n• *🧠 AI Brain:* YAGA AI v2 Sandbox, Learning Queue, Versioned Knowledge Base & Safety Guardrails.\n• *📢 Bulk Broadcast:* 0–24h Free/Voice, 24–72h CTWA (₹0) & CSV Approved Templates.\n• *💬 Bot Rules & BI:* \`#report\`, \`#orders\`, \`#leads\`, \`#stock\`, \`#rule <text>\` அல்லது சாதாரணமாக வாய்ஸ்/டெக்ஸ்ட் கேள்வி கேட்கலாம்.\n• *🎬 Reels Auto-Post:* தினமும் காலை 6:00 AM & மாலை 4:00 PM IST.\n\nஎந்தப் பகுதியைப் பற்றி விரிவாகத் தெரிய வேண்டும் என்று கேளுங்கள்!`
    : `🛠️ *YAGA Admin & AI System Overview:*\n• *🧠 AI Brain:* YAGA AI v2 Sandbox, Learning Queue, Knowledge Base & Guardrails.\n• *📢 Bulk Broadcast:* 0–24h Free/Voice, 24–72h CTWA (₹0), and CSV Approved Templates.\n• *💬 Bot Rules & BI:* Ask questions naturally or use \`#report\`, \`#orders\`, \`#leads\`, \`#stock\`, \`#rule <text>\`.\n• *🎬 Reels Auto-Post:* Daily 6:00 AM & 4:00 PM IST.`;
}

async function answerOwnerPlatformQuestion(
  text: string,
  lang: Lang,
  dryRun: boolean
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || dryRun) {
    return buildOwnerPlatformDeterministicAnswer(text, lang);
  }
  const prefersTamil = lang === "ta" || /[\u0B80-\u0BFF]/.test(text);
  const prompt = [
    "You are YAGA GROUP's intelligent Owner Technical Assistant answering the business owner on WhatsApp.",
    prefersTamil
      ? "Reply in clear, natural conversational Tamil (keep exact English UI tab names like 'AI Brain', 'Learning Queue', 'Bulk Broadcast', 'Sandbox' clean and easy to read — no awkward brackets repeating words)."
      : "Reply clearly and concisely in English.",
    "Answer ONLY the owner's actual question accurately using the verified system documentation below. Use bullet points and practical clarity (max 1100 chars).",
    "",
    YAGA_OWNER_PLATFORM_REFERENCE,
    "",
    `Owner's question: ${text}`,
  ].join("\n");

  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = Array.from(
    new Set(
      [preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-flash-latest"].filter(
        (m): m is string => Boolean(m)
      )
    )
  );

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.25, maxOutputTokens: 520 },
          }),
        }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
      };
      const out = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (out) return out.slice(0, 1400);
    } catch {
      // try next fallback model
    }
  }
  return buildOwnerPlatformDeterministicAnswer(text, lang);
}

/** Uses Gemini multimodal audio input to transcribe Tamil/Hindi/English voice notes and classify owner questions vs explicit rules. */
export async function understandVoiceWithGemini(options: {
  base64: string;
  mimeType: string;
  isOwner: boolean;
  preferredLang?: "ta" | "en";
}): Promise<VoiceUnderstandingResult | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || !options.base64) return null;

  const cleanMime = (options.mimeType || "audio/ogg").split(";")[0].trim() || "audio/ogg";
  const domainVocabulary =
    "YAGA GROUP, YAGA Hot Deals (NEVER write 'hard deals' — always write 'YAGA Hot Deals'), Yaga's Mart, Yaga Wholesale, YagaDigiNexus, Yaga Mobiles, Gold & Fashion, Admin Panel, AI Brain, Learning Queue, Bulk Broadcast, WhatsApp API Bot, Owner BI, AI Reels, Posters, Google Ads, SEO, Meta Ads, Bangles, Chargers, Neckbands, Earbuds, Cash on Delivery (COD), Sendurai, Dindigul";
  const customerVoicePrompt =
    options.preferredLang === "en"
      ? `Listen carefully to this customer voice query about ${domainVocabulary}.
Transcribe the spoken English accurately (keeping any Tamil terms clearly if spoken).
If there is only silence, breathing, or unintelligible background noise, return { "transcript": "" }. NEVER invent speech.
Return ONLY valid JSON: { "transcript": "exact spoken text or empty string" }.`
      : `CRITICAL LANGUAGE LOCK — TAMIL SPEAKER:
Listen carefully to this Tamil (ta-IN) or Tamil+English mixed voice query about ${domainVocabulary}.
RULES:
1. Write all spoken Tamil words STRICTLY in clean pure TAMIL SCRIPT (தமிழ் எழுத்து).
2. NEVER write Tamil words in English letters (like 'vanakkam', 'evlo', 'kataikka') and NEVER use IPA/IAST diacritics or Malayalam/Hindi/Telugu scripts.
3. Keep only genuine English product/brand/tech words (e.g., WhatsApp API Bot, AI Brain, Admin Panel, Reels, Google Ads, SEO, COD, Charger, Bangles, Website, Owner BI) in clean English.
4. If the clip is silent or has only background noise, return { "transcript": "" }. NEVER invent words.
Return ONLY valid JSON: { "transcript": "exact spoken query in Tamil script" }.`;

  const instructionPrompt = options.isOwner
    ? `You are processing a WhatsApp voice message sent by the business owner of YAGA GROUP (+91 7406624874).
The owner may speak in Tamil, English, Hindi, or mixed Tanglish/Hinglish. Write Tamil speech cleanly in Tamil script (keeping genuine English tech/product words like AI Brain, Admin Panel, Bulk Broadcast, Charger in English).
Listen carefully and return ONLY valid JSON with these keys:
{
  "intent": "question" | "business_report" | "add_rule" | "list_rules" | "edit_rule" | "delete_rule" | "unclear",
  "transcript": "accurate word-for-word transcription in the spoken language",
  "ruleText": "ONLY filled when intent is add_rule or edit_rule; otherwise empty string",
  "reportTopic": "summary" | "orders" | "leads" | "stock" | null,
  "editIndex": number or null,
  "deleteIndex": number or null
}
CRITICAL RULES:
1. If there is only silence, background noise, or no clear spoken words, return intent="unclear", transcript="", ruleText="". NEVER invent speech.
2. intent="question" (DEFAULT for ALL questions & enquiries): Whenever the owner asks a question ("அது என்ன?", "AI Brain என்றால் என்ன?", "Admin panel-ல ... இருக்கு அது என்ன?", "What is...?", "How does...?", "Why...?"), asks about products/prices/stock/delivery/digital services, greets, or tests the bot, you MUST return intent="question". NEVER save a question as add_rule!
3. intent="business_report": When the owner asks for live store metrics, today's sales/revenue, pending COD orders, customer leads, or low stock/inventory, return intent="business_report" and set reportTopic ("orders"|"leads"|"stock"|"summary").
4. intent="list_rules" / "delete_rule" / "edit_rule": Only when explicitly asking to view, delete rule N, or edit rule N.
5. intent="add_rule": STRICTLY ONLY when the owner explicitly gives a permanent store instruction/policy to save for customer bot replies (e.g., "Add a rule...", "Save instruction...", "புது ரூல் சேர்...", "இனிமேல் கஸ்டமருக்கு இப்படி சொல்லு...", or an unambiguous declarative policy statement with NO question like "Sunday shop open 10am to 6pm and email support@yagagroup.in").`
    : customerVoicePrompt;

  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = Array.from(
    new Set(
      [preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-flash-latest"].filter(
        (m): m is string => Boolean(m)
      )
    )
  );

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(7000),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { inlineData: { mimeType: cleanMime, data: options.base64 } },
                  { text: instructionPrompt },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.05,
              maxOutputTokens: 320,
              responseMimeType: "application/json",
            },
          }),
        }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: GeminiPart[] } }>;
      };
      const rawText = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (!rawText) continue;
      const cleanJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleanJson) as Partial<VoiceUnderstandingResult>;
      const transcript = String(parsed.transcript || "").trim();
      if (!options.isOwner) {
        return {
          intent: transcript ? "test_query" : "unclear",
          transcript,
        };
      }
      let resolvedIntent: VoiceUnderstandingResult["intent"] =
        parsed.intent || (transcript ? "question" : "unclear");
      if (resolvedIntent === "add_rule" && isLikelyQuestionOrChatForOwner(transcript)) {
        resolvedIntent = "question";
      }
      return {
        intent: resolvedIntent,
        transcript,
        ruleText:
          resolvedIntent === "add_rule" || resolvedIntent === "edit_rule"
            ? parsed.ruleText
              ? String(parsed.ruleText).trim()
              : transcript
            : undefined,
        reportTopic: parsed.reportTopic || undefined,
        editIndex: typeof parsed.editIndex === "number" ? parsed.editIndex : undefined,
        deleteIndex: typeof parsed.deleteIndex === "number" ? parsed.deleteIndex : undefined,
      };
    } catch {
      // try next fallback model
    }
  }
  return null;
}

export function resolveKnowledgeProductImageUrl(p: KnowledgeProduct): string | null {
  if (p.imageUrl && /^https?:\/\//i.test(p.imageUrl)) return p.imageUrl;
  if ((p.source === "hot_deals" || p.source === "wholesale") && p.hasImage) {
    const shopParam = p.source === "wholesale" ? "&shop=wholesale" : "";
    return `${SITE_ORIGIN}/api/meta/image/${encodeURIComponent(p.id)}?v=${encodeURIComponent(String(p.imageVersion || "1"))}${shopParam}`;
  }
  return null;
}

export interface ImageProductIdentification {
  keywords: string;
  itemLabel: string;
  categoryHint?: string;
  wantsWholesale?: boolean;
}

export async function identifyProductFromImageWithGemini(options: {
  base64: string;
  mimeType?: string;
  caption?: string;
  categoryHints?: string[];
}): Promise<ImageProductIdentification | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const caption = String(options.caption || "").trim();
  if (!apiKey || !options.base64) {
    return caption
      ? {
          keywords: caption,
          itemLabel: caption,
          wantsWholesale: /(wholesale|bulk|moq|dealer|ஹோல்சேல்|மொத்த)/i.test(caption),
        }
      : null;
  }

  const normalizedMime = (options.mimeType || "image/jpeg").split(";")[0].trim() || "image/jpeg";
  const catsHint =
    options.categoryHints && options.categoryHints.length > 0
      ? `Store categories: ${options.categoryHints.slice(0, 20).join(", ")}.`
      : "";
  const prompt = [
    "You are inspecting a customer's product photo sent on WhatsApp to YAGA Store (Hot Deals LED lights, Christmas stars/trees, photo frames, earbuds, neckbands, chargers, cables, kitchen items, bangles, fashion jewellery, wholesale accessories).",
    catsHint,
    caption ? `Customer caption: "${caption}".` : "No text caption provided.",
    "Identify what physical product is shown in the image so we can match it in our catalog.",
    "Return strictly JSON ONLY (no markdown):",
    '{ "itemLabel": "<short English name of object seen, e.g. Wireless Earbuds / Christmas Star>", "keywords": "<2 to 5 best English search keywords for catalog search, e.g. earbuds tws bluetooth or christmas star led>", "categoryHint": "<best matching category name if clear>", "wantsWholesale": false }',
  ].join("\n");

  const preferred = process.env.GEMINI_MODEL?.trim();
  const models = Array.from(
    new Set(
      [preferred, "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash", "gemini-flash-latest"].filter(
        (m): m is string => Boolean(m)
      )
    )
  );

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(7000),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType: normalizedMime, data: options.base64 } },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 200,
              ...(model.includes("2.5") ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            },
          }),
        }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      };
      const rawText = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();
      if (!rawText) continue;
      const cleanJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(cleanJson) as Partial<ImageProductIdentification>;
      const keywords = String(parsed.keywords || parsed.itemLabel || caption).trim();
      if (!keywords) continue;
      return {
        keywords,
        itemLabel: String(parsed.itemLabel || keywords).trim(),
        categoryHint: parsed.categoryHint ? String(parsed.categoryHint).trim() : undefined,
        wantsWholesale:
          Boolean(parsed.wantsWholesale) ||
          /(wholesale|bulk|moq|dealer|ஹோல்சேல்|மொத்த)/i.test(caption),
      };
    } catch {
      // try next fallback model
    }
  }

  return caption
    ? {
        keywords: caption,
        itemLabel: caption,
        wantsWholesale: /(wholesale|bulk|moq|dealer|ஹோல்சேல்|மொத்த)/i.test(caption),
      }
    : null;
}

const ENQUIRY_AUTO_VOICE_ACTIONS = new Set([
  "product_search",
  "wholesale_info",
  "christmas_special",
  "hot_deals_overview",
  "digital_nexus",
  "ai_fallback",
]);

function wantsWhatsAppVoiceReply(rawText: string, hasInboundAudio: boolean): boolean {
  if (hasInboundAudio) return true;
  const t = String(rawText || "").trim();
  if (!t) return false;
  return (
    /(voice\s*note|voice\s*message|voice\s*reply|audio\s*(?:note|message|reply)|send\s*voice|voice[-\s]?(?:la|lo)|speak\s*(?:in\s*)?(?:tamil|english)|வாய்ஸ்\s*நோட்|வாய்ஸ்\s*மெசேஜ்|வாய்ஸ்\s*அனுப்பு|வாய்ஸ்ல\s*சொல்லு|ஆடியோ\s*அனுப்பு|பேசி\s*அனுப்பு)/i.test(
      t
    )
  );
}

function buildVoiceNoteTextFromReply(replyText: string): string {
  return String(replyText || "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/[*_`#•🔥🛍️💰🔗📦📲💬🚚💵🔄🛡️🏭🎬🌐📈📞👇📸✨🔎⚠️🎙️🙏✅📅]/gu, " ")
    .replace(/\s*\([A-Za-z][A-Za-z0-9\s&+.\-/':,]{1,}\)/g, "")
    .replace(/\n+/g, ". ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 480);
}

export async function handleIncomingWhatsAppMessage(
  msg: IncomingWhatsAppMessage,
  options: { dryRun?: boolean; logChat?: boolean; forceVoiceEnquiry?: boolean } = {}
): Promise<BotHandleResult> {
  const result = await routeIncomingWhatsAppMessage(msg, options);
  const dryRun = Boolean(options.dryRun);
  const alreadySentAudio = result.sendResults.some(
    (r) => (r.data as { type?: string } | undefined)?.type === "audio"
  );
  const shouldSendVoiceReply =
    !result.duplicate &&
    !result.botPaused &&
    result.action !== "opted_out" &&
    result.action !== "suppressed_opted_out" &&
    !result.action.startsWith("admin_") &&
    Boolean(result.replyText) &&
    !alreadySentAudio &&
    wantsWhatsAppVoiceReply(msg.text || "", Boolean(msg.audio));

  if (shouldSendVoiceReply) {
    const spokenScript = buildVoiceNoteTextFromReply(result.replyText || "");
    if (spokenScript) {
      const replyHasTamil = /[\u0B80-\u0BFF]/.test(spokenScript);
      const synth = await synthesizeWhatsAppTamilMp3WithEngine(spokenScript, {
        speakingRate: 1.04,
        skipRemainingEnglish: replyHasTamil,
      }).catch(() => ({ buffer: null, engine: "none" as const }));
      if (synth.buffer) {
        const audioRes = await sendWhatsAppAudio(msg.from, synth.buffer, dryRun).catch((err) => ({
          ok: false,
          reason: err instanceof Error ? err.message : "Audio send failed",
        }));
        result.sendResults.push(audioRes);
      }
    }
  }

  if (
    (!dryRun || options.forceVoiceEnquiry) &&
    !isBotAdminPhone(msg.from) &&
    ENQUIRY_AUTO_VOICE_ACTIONS.has(result.action)
  ) {
    const division =
      result.action === "wholesale_info"
        ? "wholesale"
        : result.action === "digital_nexus"
        ? "digital"
        : "hot_deals";
    await triggerAutoVoiceMessageForWhatsAppEnquiry({
      waId: msg.from,
      customerName: msg.senderName,
      enquiryText: msg.text,
      division,
      dryRun,
    }).catch(() => null);
  }
  return result;
}

async function routeIncomingWhatsAppMessage(
  msg: IncomingWhatsAppMessage,
  options: { dryRun?: boolean; logChat?: boolean; forceVoiceEnquiry?: boolean } = {}
): Promise<BotHandleResult> {
  const dryRun = Boolean(options.dryRun);
  const shouldLog = options.logChat ?? !dryRun;
  const waId = msg.from;
  const attribution = extractInboundAttribution(msg);
  let text = attribution.cleanText;
  const sendResults: WhatsAppSendResult[] = [];

  // 1. Idempotency check
  if (!dryRun) {
    if (recentMessageIds.has(msg.id) || (await isMessageProcessedLocal(msg.id))) {
      return { action: "duplicate_skipped", duplicate: true, sendResults };
    }
    const alreadySeen = await rtdbGet<number>(`whatsapp/processed/${msg.id}`);
    if (alreadySeen) {
      recentMessageIds.add(msg.id);
      await markMessageProcessedLocal(msg.id);
      return { action: "duplicate_skipped", duplicate: true, sendResults };
    }
    recentMessageIds.add(msg.id);
    if (recentMessageIds.size > 500) {
      const first = recentMessageIds.values().next().value;
      if (first) recentMessageIds.delete(first);
    }
    await markMessageProcessedLocal(msg.id);
    await rtdbSet(`whatsapp/processed/${msg.id}`, Date.now());
  }

  const activeVoiceSession = await getActiveWhatsAppVoiceSession(waId);

  // 1.2 Voice message handling
  // - If an AI Voice Order Confirmation session is active on this WhatsApp number,
  //   transcribe speech as customer intent & reply with a spoken Tamil voice note.
  // - Otherwise, Owner voice notes from 7406624874 train/manage Bot Rules and customer notes transcribe into text.
  if (msg.audio && (msg.audio.base64 || msg.audio.id)) {
    const isOwner = isBotAdminPhone(waId);
    const inOrderVoiceMode = Boolean(activeVoiceSession?.active);
    const media = msg.audio.base64
      ? { ok: true, base64: msg.audio.base64, mimeType: msg.audio.mimeType || "audio/ogg" }
      : await downloadWhatsAppMedia(msg.audio.id!, dryRun);

    if (!media.ok || !media.base64) {
      if (isOwner && !inOrderVoiceMode) {
        const replyText =
          `⚠️ Could not download your voice note (${media.reason || "media unavailable"}).\n` +
          `Please verify WHATSAPP_TOKEN or send your instruction via \`#rule <text>\`.`;
        sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
        return { action: "admin_voice_error", replyText, sendResults };
      }
      text = text || "menu";
    } else {
      const parsed = await understandVoiceWithGemini({
        base64: media.base64,
        mimeType: media.mimeType || "audio/ogg",
        isOwner: isOwner && !inOrderVoiceMode,
      });

      if (inOrderVoiceMode) {
        await markWhatsAppRead(msg.id, dryRun).catch(() => {});
        const heard = parsed?.transcript?.trim() || "";
        const wantsMobileCall = /(call\s*me|please\s*call|கால்\s*பண்ணு|கூப்பிடு)/i.test(heard);
        if (!wantsMobileCall) {
          if (shouldLog) {
            await upsertLeadAndLog(msg, "in", heard ? `[Voice Order] ${heard}` : "[Voice Order]", "customer");
          }
          const voiceReply = await handleWhatsAppVoiceOrderReply({
            waId,
            customerText: heard,
            dryRun,
          });
          if (voiceReply.handled) {
            if (shouldLog && voiceReply.replyText) {
              await upsertLeadAndLog(msg, "out", voiceReply.replyText, "bot", "whatsapp_voice_order");
            }
            return {
              action: voiceReply.finalized ? "whatsapp_voice_order_final" : "whatsapp_voice_order_turn",
              replyText: voiceReply.replyText,
              sendResults: [...sendResults, ...voiceReply.sendResults],
            };
          }
        }
      }

      if (isOwner && !inOrderVoiceMode) {
        const heard = (parsed?.transcript || "").trim();
        let ownerVoiceIntent = parsed?.intent || (heard ? "question" : "unclear");
        if (ownerVoiceIntent === "add_rule" && isLikelyQuestionOrChatForOwner(heard)) {
          ownerVoiceIntent = "question";
        }

        if (!parsed || ownerVoiceIntent === "unclear" || !heard) {
          await markWhatsAppRead(msg.id, dryRun).catch(() => {});
          if (shouldLog) {
            await upsertLeadAndLog(msg, "in", heard ? `[Voice Note] ${heard}` : "[Voice Note]", "customer");
          }
          const replyText =
            `🎙️ Could not clearly hear speech in that voice message. Please speak clearly or send \`#rule <your instruction>\`.`;
          sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
          if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "admin_voice_unclear");
          return { action: "admin_voice_unclear", replyText, sendResults };
        }

        // If the whitelisted owner asked a question or greeted/tested the bot, NEVER save it as a Bot Rule — answer it!
        if (ownerVoiceIntent === "question" || ownerVoiceIntent === "test_query") {
          text = heard;
        } else {
          await markWhatsAppRead(msg.id, dryRun).catch(() => {});
          if (shouldLog) {
            await upsertLeadAndLog(msg, "in", `[Voice Note] ${heard}`, "customer");
          }

          if (ownerVoiceIntent === "business_report") {
            const topicFlag = parsed.reportTopic && ["orders", "leads", "stock"].includes(parsed.reportTopic)
              ? `#${parsed.reportTopic}`
              : "#report";
            const reportCmd = await tryHandleAdminRuleCommand(waId, topicFlag, dryRun);
            if (reportCmd.handled) {
              if (shouldLog) await upsertLeadAndLog(msg, "out", reportCmd.replyText, "bot", reportCmd.action);
              return { action: reportCmd.action, replyText: reportCmd.replyText, sendResults: reportCmd.sendResults };
            }
          }

          if (ownerVoiceIntent === "list_rules") {
            const listCmd = await tryHandleAdminRuleCommand(waId, "#list", dryRun);
            if (listCmd.handled) {
              if (shouldLog) await upsertLeadAndLog(msg, "out", listCmd.replyText, "bot", listCmd.action);
              return { action: listCmd.action, replyText: listCmd.replyText, sendResults: listCmd.sendResults };
            }
          }

          if (ownerVoiceIntent === "delete_rule" && parsed.deleteIndex) {
            const delCmd = await tryHandleAdminRuleCommand(waId, `#delete ${parsed.deleteIndex}`, dryRun);
            if (delCmd.handled) {
              if (shouldLog) await upsertLeadAndLog(msg, "out", delCmd.replyText, "bot", delCmd.action);
              return { action: delCmd.action, replyText: delCmd.replyText, sendResults: delCmd.sendResults };
            }
          }

          if (ownerVoiceIntent === "edit_rule" && parsed.editIndex && parsed.ruleText) {
            const editCmd = await tryHandleAdminRuleCommand(
              waId,
              `#edit ${parsed.editIndex} ${parsed.ruleText}`,
              dryRun
            );
            if (editCmd.handled) {
              if (shouldLog) await upsertLeadAndLog(msg, "out", editCmd.replyText, "bot", editCmd.action);
              return { action: editCmd.action, replyText: editCmd.replyText, sendResults: editCmd.sendResults };
            }
          }

          if (ownerVoiceIntent === "add_rule") {
            const ruleBody = (parsed.ruleText || heard).trim();
            try {
              const rule = await addBotRule(ruleBody, {
                source: "whatsapp_voice",
                createdBy: waId,
                transcript: heard,
              });
              const all = await listBotRules(true);
              const idx = all.findIndex((r) => r.id === rule.id) + 1;
              const replyText =
                `🎙️ *Voice Instruction Saved (#${idx})*\n` +
                `🗣️ Heard: "${heard}"\n` +
                `📋 Saved Rule: "${rule.text}"\n\n` +
                `Total rules: ${all.length}. Visible in your Admin Panel & active now!`;
              sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
              if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "admin_voice_rule_added");
              return { action: "admin_voice_rule_added", replyText, sendResults };
            } catch (err) {
              const replyText = `⚠️ ${err instanceof Error ? err.message : "Could not save voice rule."}`;
              sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
              if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "admin_voice_error");
              return { action: "admin_voice_error", replyText, sendResults };
            }
          }

          // Safe fallback: treat any unexpected owner intent as a question rather than mutating bot rules
          text = heard;
        }
      } else {
        // Customer voice note -> continue normal bot flow with transcribed text
        text = parsed?.transcript?.trim() || "menu";
      }
    }
  }

  const cmd = (msg.interactiveId || text).trim().toLowerCase();

  // 1.5 Owner WhatsApp Commands (#rule, #list, #edit, #pause, #enable, #delete, #help from BOT_ADMIN_PHONES e.g. 917406624874)
  const adminCmd = await tryHandleAdminRuleCommand(waId, text, dryRun);
  if (adminCmd.handled) {
    await markWhatsAppRead(msg.id, dryRun).catch(() => {});
    if (shouldLog) {
      await upsertLeadAndLog(msg, "in", text, "customer");
      await upsertLeadAndLog(msg, "out", adminCmd.replyText, "bot", adminCmd.action);
    }
    return {
      action: adminCmd.action,
      replyText: adminCmd.replyText,
      sendResults: [...sendResults, ...adminCmd.sendResults],
    };
  }

  // 1.55 Whitelisted Owner Intelligent Copilot (Admin Panel / AI Brain Q&A + Natural Business Reports)
  if (isBotAdminPhone(waId) && text && !msg.interactiveId) {
    if (isOwnerPlatformQuestion(text)) {
      const ownerLang = await resolveLanguage(waId, text);
      await markWhatsAppRead(msg.id, dryRun).catch(() => {});
      if (shouldLog) {
        await upsertLeadAndLog(msg, "in", msg.audio ? `[Voice Note] ${text}` : text, "customer");
      }
      const replyText = await answerOwnerPlatformQuestion(text, ownerLang, dryRun);
      sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
      if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "owner_platform_answer");
      return { action: "owner_platform_answer", replyText, sendResults };
    }
    const naturalTopic = isOwnerNaturalReportQuestion(text);
    if (naturalTopic) {
      const reportCmd = await tryHandleAdminRuleCommand(
        waId,
        naturalTopic === "summary" ? "#report" : `#${naturalTopic}`,
        dryRun
      );
      if (reportCmd.handled) {
        await markWhatsAppRead(msg.id, dryRun).catch(() => {});
        if (shouldLog) {
          await upsertLeadAndLog(msg, "in", msg.audio ? `[Voice Note] ${text}` : text, "customer");
          await upsertLeadAndLog(msg, "out", reportCmd.replyText, "bot", reportCmd.action);
        }
        return {
          action: reportCmd.action,
          replyText: reportCmd.replyText,
          sendResults: [...sendResults, ...reportCmd.sendResults],
        };
      }
    }
  }

  // 1.6 Interactive Tamil Voice-Note Order Confirmation (#voicetest, checkout Order ID message, or active voice session)
  const voiceTestMatch = text.trim().match(/^#voicetest(?:\s+([a-zA-Z0-9_-]{4,90}))?$/i);
  if (voiceTestMatch) {
    await markWhatsAppRead(msg.id, dryRun).catch(() => {});
    const targetOrderId =
      voiceTestMatch[1] ||
      (await findLatestNewOrderIdForPhone(waId, isBotAdminPhone(waId)));
    if (!targetOrderId) {
      const replyText = "ℹ️ No `new` Hot Deals order found to start a Tamil voice confirmation test.";
      sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
      return { action: "whatsapp_voice_no_order", replyText, sendResults };
    }
    const started = await startWhatsAppVoiceOrderSession(targetOrderId, waId, dryRun);
    if (shouldLog) {
      await upsertLeadAndLog(msg, "in", text, "customer");
      if (started.agentReply) await upsertLeadAndLog(msg, "out", started.agentReply, "bot", "whatsapp_voice_started");
    }
    return { action: "whatsapp_voice_started", replyText: started.agentReply, sendResults };
  }

  const checkoutOrderMatch = text.match(/Order ID:\s*([a-zA-Z0-9_-]{8,90})/i);
  if (checkoutOrderMatch && /want to order/i.test(text)) {
    const ord = await rtdbGet<HotDealsOrder>(`orders/${checkoutOrderMatch[1]}`);
    if (ord && (ord.status || "new") === "new" && ord.callConsent?.granted) {
      await markWhatsAppRead(msg.id, dryRun).catch(() => {});
      if (shouldLog) await upsertLeadAndLog(msg, "in", text, "customer");
      const started = await startWhatsAppVoiceOrderSession(checkoutOrderMatch[1], waId, dryRun);
      if (started.ok && started.agentReply) {
        if (shouldLog) await upsertLeadAndLog(msg, "out", started.agentReply, "bot", "whatsapp_voice_checkout_started");
        return { action: "whatsapp_voice_started", replyText: started.agentReply, sendResults };
      }
    }
  }

  if (
    activeVoiceSession?.active &&
    !isOptOutCommand(cmd) &&
    !/^vo_(call_me|confirm|details|hear_voice)$/i.test(msg.interactiveId || "")
  ) {
    await markWhatsAppRead(msg.id, dryRun).catch(() => {});
    if (shouldLog) await upsertLeadAndLog(msg, "in", text, "customer");
    const voiceReply = await handleWhatsAppVoiceOrderReply({
      waId,
      customerText: text,
      interactiveId: msg.interactiveId,
      dryRun,
    });
    if (voiceReply.handled) {
      if (shouldLog && voiceReply.replyText) {
        await upsertLeadAndLog(msg, "out", voiceReply.replyText, "bot", "whatsapp_voice_order");
      }
      return {
        action: voiceReply.finalized ? "whatsapp_voice_order_final" : "whatsapp_voice_order_turn",
        replyText: voiceReply.replyText,
        sendResults: [...sendResults, ...voiceReply.sendResults],
      };
    }
  }

  // Resolve the reply language once, after dedupe so duplicates don't write.
  const lang = await resolveLanguage(waId, text || msg.interactiveId || "");
  const c = COPY[lang];
  const resolvedSenderHonorific = resolveCustomerHonorificTamil(msg.senderName, text).honorific;
  if (resolvedSenderHonorific) {
    await rememberCustomerSegment(waId, { honorific: resolvedSenderHonorific }, dryRun);
  }

  await markWhatsAppRead(msg.id, dryRun).catch(() => {});

  if (shouldLog) {
    const inboundLogText =
      text ||
      msg.interactiveId ||
      (msg.image ? `[Image Search${msg.image.caption ? `: ${msg.image.caption}` : ""}]` : "");
    await upsertLeadAndLog(msg, "in", inboundLogText, "customer");
  }

  // Track latest inbound timestamp (24h window) and reset the 3-touch 24h auto-reminder counter.
  if (!dryRun) {
    const inboundAt = Date.now();
    const profilePatch: Record<string, unknown> = {
      lastInboundAt: inboundAt,
      followupTouch: 0,
    };
    if (msg.adReferral || attribution.refTag || attribution.utmCampaign) {
      if (msg.adReferral) profilePatch.adReferralAt = inboundAt;
      if (attribution.adHeadline) profilePatch.adHeadline = attribution.adHeadline;
      if (attribution.adSourceId) profilePatch.adSourceId = attribution.adSourceId;
      if (attribution.adSourceUrl) profilePatch.adSourceUrl = attribution.adSourceUrl;
      if (attribution.ctwaClid) profilePatch.ctwaClid = attribution.ctwaClid;
      if (attribution.utmSource) profilePatch.utmSource = attribution.utmSource;
      if (attribution.utmCampaign) profilePatch.utmCampaign = attribution.utmCampaign;
      if (attribution.refTag) profilePatch.refTag = attribution.refTag;
    }
    await updateLocalChatProfile(waId, profilePatch);
    await rtdbPatch(`whatsapp/chats/${waId}/profile`, profilePatch);
  }

  // 2. Opt-out takes absolute priority — honour it before any routing or sending.
  if (isOptOutCommand(cmd)) {
    // Compliance state must persist regardless of logging/dry-run flags.
    await setWhatsAppOptOut(waId, true);
    const replyText = fillCopy(c.optOut, STORE_PHONE);
    // The confirmation is the single permitted send after opting out.
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "opted_out");
    return { action: "opted_out", replyText, sendResults };
  }

  // 3. Suppress every automated reply for opted-out customers.
  if (await isWhatsAppOptedOut(waId)) {
    return { action: "suppressed_opted_out", sendResults };
  }

  // 4. Allow resuming bot if user explicitly asks for menu after pausing
  if (/^(menu|resume|bot|start)$/i.test(cmd)) {
    if (shouldLog) await setBotPaused(waId, false);
  } else if (await isBotPaused(waId)) {
    return { action: "bot_paused_for_human", botPaused: true, sendResults };
  }

  // 4.5 Priority #1 WhatsApp-Voice -> 1h Delayed Auto-Call Gate
  // Only short-circuit the reply when the buyer tapped a confirmation/call button or gave a pure confirmation/callback reply.
  // Whenever the buyer sent a photo or asked an actual product/service question, update CRM/schedule quietly and let the bot answer their question!
  const explicitStaffAsk =
    cmd === "menu_agent" ||
    cmd === "menu_order" ||
    /\b(agent|human|staff|manager|track|order\s*status)\b/i.test(cmd);
  if (!explicitStaffAsk) {
    const waEngage = await handleWhatsAppEngagementForCustomer({
      waId,
      customerText: text,
      interactiveId: msg.interactiveId,
      dryRun,
    }).catch(() => null);
    const isPureEngagementAck =
      !msg.image &&
      Boolean(
        msg.interactiveId ||
          waEngage?.decision === "opt_out" ||
          waEngage?.decision === "schedule_callback" ||
          waEngage?.decision === "close_zero_cost" ||
          /^(yes|ok|okay|sure|confirm|confirmed|thanks?|thank\s*you|call\s*me|please\s*call|ஆமாம்|ஆம்|சரி|ஓகே|நன்றி|கால்\s*பண்ணு|கூப்பிடு)[!.\s]*$/i.test(
            cmd
          )
      );
    if (waEngage?.handled && isPureEngagementAck) {
      if (
        waEngage.decision === "promote_to_call" ||
        waEngage.decision === "close_zero_cost" ||
        waEngage.decision === "schedule_callback"
      ) {
        await clearWhatsAppVoiceSession(waId).catch(() => {});
      }
      const replyText = waEngage.replyText || c.optOut;
      if (waEngage.decision !== "send_voice_intro" && replyText) {
        sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
      }
      if (shouldLog && replyText) {
        await upsertLeadAndLog(
          msg,
          "out",
          replyText,
          "bot",
          waEngage.decision || "wa_voice_engagement"
        );
      }
      return {
        action:
          waEngage.decision === "promote_to_call"
            ? "whatsapp_willingness_autocall"
            : waEngage.decision === "schedule_callback"
              ? "whatsapp_callback_scheduled"
              : waEngage.decision === "close_zero_cost"
                ? "whatsapp_zero_cost_confirm"
                : "whatsapp_voice_intro_sent",
        replyText,
        sendResults,
      };
    }
  }

  // 4.6 Inbound Image Search (Customer sends a product photo -> AI identifies item -> Fetch matching photos & details from live DB)
  if (msg.image && (msg.image.base64 || msg.image.id)) {
    const knowledge = await getWholeSiteKnowledge();
    const imgMedia = msg.image.base64
      ? { ok: true, base64: msg.image.base64, mimeType: msg.image.mimeType || "image/jpeg" }
      : await downloadWhatsAppMedia(msg.image.id!, dryRun);

    const catHints = Array.from(
      new Set([
        ...knowledge.hotDealsCategories.map((cat) => cat.name),
        ...knowledge.wholesaleCategories.map((cat) => cat.name),
      ])
    );

    const vision =
      imgMedia.ok && imgMedia.base64
        ? await identifyProductFromImageWithGemini({
            base64: imgMedia.base64,
            mimeType: imgMedia.mimeType,
            caption: msg.image.caption || text,
            categoryHints: catHints,
          })
        : msg.image.caption
          ? { keywords: msg.image.caption, itemLabel: msg.image.caption, wantsWholesale: false }
          : null;

    if (!vision || !vision.keywords) {
      const unclearText =
        lang === "ta"
          ? `📸 உங்கள் புகைப்படத்தைப் பெற்றோம்! சரியான பொருளைக் காட்ட, பொருளின் பெயரை (உதா: *Earbuds*, *Christmas Star*, *Charger*, *Bangles*) சிறிய message-ஆக அனுப்புங்க.`
          : `📸 We received your image! To match the exact item, reply with the product name (e.g. *Earbuds*, *Christmas Star*, *Charger*, *Bangles*).`;
      sendResults.push(await sendWhatsAppText(waId, unclearText, dryRun));
      if (shouldLog) await upsertLeadAndLog(msg, "out", unclearText, "bot", "image_product_search");
      return { action: "image_product_search", matchedCount: 0, replyText: unclearText, sendResults };
    }

    const searchInput = [vision.keywords, msg.image.caption || ""].filter(Boolean).join(" ").trim();
    let imgMeta = searchWholeSiteCatalogWithMeta(searchInput, knowledge, {
      scope: vision.wantsWholesale ? "wholesale" : "all",
      limit: 5,
    });
    if (imgMeta.products.length === 0 && vision.categoryHint) {
      imgMeta = searchWholeSiteCatalogWithMeta(vision.categoryHint, knowledge, {
        scope: vision.wantsWholesale ? "wholesale" : "all",
        limit: 5,
      });
    }
    const matched = imgMeta.products.slice(0, 4);

    if (matched.length > 0) {
      let sentPhotoCount = 0;
      for (const item of matched) {
        if (sentPhotoCount >= 3) break;
        const url = resolveKnowledgeProductImageUrl(item);
        if (!url) continue;
        const cap = `${item.name} — ${formatInr(item.price)}${item.mrp && item.mrp > item.price ? ` (Save ${formatInr(item.mrp - item.price)})` : ""}`;
        sendResults.push(await sendWhatsAppImage(waId, url, cap, dryRun));
        sentPhotoCount += 1;
      }
      await rememberLastShownProducts(waId, matched, dryRun);
      if (matched[0]?.division) {
        await rememberCustomerSegment(waId, { preferredDivision: matched[0].division }, dryRun);
      }
      const lines = matched.map((p, i) => formatKnowledgeProductLine(p, i, lang)).join("\n\n");
      const header =
        lang === "ta"
          ? `📸 உங்கள் புகைப்படத்தின் படி *"${vision.itemLabel}"* தொடர்பான பொருட்கள்:`
          : `📸 Matching items in our store for *"${vision.itemLabel}"*:`;
      const replyText = `${header}\n\n${lines}\n\n${c.searchFooter}`;
      sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
      await sendWhatsAppButtons(
        waId,
        lang === "ta" ? "👇 அடுத்து என்ன பார்க்கலாம்?" : "👇 Quick next steps:",
        [
          { id: "menu_deals", title: "🔥 Hot Deals" },
          { id: "menu_wholesale", title: "🏭 Wholesale" },
          { id: "menu_shop", title: "💵 COD & Delivery" },
        ],
        dryRun
      ).catch(() => null);
      if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "image_product_search");
      return { action: "image_product_search", matchedCount: matched.length, replyText, sendResults };
    }

    const noMatchText =
      lang === "ta"
        ? `📸 உங்கள் புகைப்படத்தில் *"${vision.itemLabel}"* போல் தெரிகிறது — ஆனால் தற்போது இந்த மாடல் ஸ்டாக்கில் இல்லை.\n\n🛍️ எங்களிடம் உள்ள பொருட்களைப் பார்க்க: ${SITE_ORIGIN}/yaga-hot-deals\n🏭 Wholesale: ${SITE_ORIGIN}/yagawholesale\n📞 ${STORE_PHONE}`
        : `📸 Your image appears to show *"${vision.itemLabel}"*, which isn't currently stocked in our live catalog.\n\n🛍️ Browse live deals: ${SITE_ORIGIN}/yaga-hot-deals\n🏭 Wholesale: ${SITE_ORIGIN}/yagawholesale\n📞 ${STORE_PHONE}`;
    sendResults.push(await sendWhatsAppText(waId, noMatchText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", noMatchText, "bot", "image_product_search");
    return { action: "image_product_search", matchedCount: 0, replyText: noMatchText, sendResults };
  }

  // 5. Human handoff
  if (
    cmd === "menu_agent" ||
    /\b(agent|human|staff|support|call me|manager)\b/i.test(cmd) ||
    /(ஊழியர்|பேசணும்|ஸ்டாஃப்|स्टाफ|इंसान|बात करनी)/.test(cmd)
  ) {
    if (shouldLog) await setBotPaused(waId, true);
    const replyText = fillCopy(c.handoff, STORE_PHONE);
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "human_handoff");
    return { action: "human_handoff", botPaused: true, replyText, sendResults };
  }

  // 4. Greeting / Interactive Menu / Pure Language Switch ("respond in tamil")
  const explicitSwitch = detectExplicitLangSwitch(text);
  if (
    /^(hi|hello|hey|vanakkam|vanakam|வணக்கம்|நமஸ்காரம்|namaste|namaskar|नमस्ते|नमस्कार|menu|மெனு|मेनू|start|help|hii+)$/i.test(
      cmd
    ) ||
    (explicitSwitch !== null && isPureLanguageSwitchCommand(text))
  ) {
    const header = c.welcomeHeader;
    const bodyText = c.welcomeBody;
    const sections = [
      {
        title: c.sectionTitle,
        rows: c.rows,
      },
    ];
    sendResults.push(
      await sendWhatsAppList(waId, header, bodyText, c.button, sections, dryRun)
    );
    if (shouldLog) await upsertLeadAndLog(msg, "out", bodyText, "bot", "welcome_menu");
    return { action: "welcome_menu", replyText: bodyText, sendResults };
  }

  // 5. Christmas Special quick action
  if (
    cmd === "menu_xmas" ||
    (/\b(christmas|chirstmas|xmas)\b/i.test(cmd) && tokenizeQuery(cmd).length <= 2) ||
    /(கிறிஸ்துமஸ்|क्रिसमस)/.test(cmd)
  ) {
    const products = await fetchActiveProducts(false);
    const xmas = products.filter((p) =>
      /chirstmas special|christmas special/i.test(p.category || "")
    );
    const top = xmas.slice(0, 5);
    let xmasPhotoCount = 0;
    for (const xp of top) {
      if (xmasPhotoCount >= 2) break;
      if (xp.hasImage) {
        const xImg = `${SITE_ORIGIN}/api/meta/image/${encodeURIComponent(xp.id)}?v=${encodeURIComponent(String(xp.imageVersion || "1"))}`;
        sendResults.push(
          await sendWhatsAppImage(waId, xImg, `${xp.name} — ${formatInr(xp.price)}`, dryRun)
        );
        xmasPhotoCount += 1;
      }
    }
    const lines = top.map((p, i) => formatProductLine(p, i, lang)).join("\n\n");
    const xmasUrl = `${SITE_ORIGIN}/yaga-hot-deals?category=Chirstmas%20special`;
    const replyText =
      `${c.xmasTitle(xmas.length)}\n\n` +
      `${lines}\n\n` +
      c.xmasFooter(xmas.length, xmasUrl);
    await rememberLastShownProducts(waId, top, dryRun);
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "christmas_special");
    return { action: "christmas_special", matchedCount: xmas.length, replyText, sendResults };
  }

  // 5.55 2-Tap Micro-Qualification (Wholesale Qty Brackets, Digital Need, and Delivery Pincode)
  const localSnap = await getLocalChat(waId);
  const leadIdForQual = localSnap?.profile?.leadId;

  if (cmd === "qual_ws_10_25" || cmd === "qual_ws_25_50" || cmd === "qual_ws_50_plus") {
    const qtyLabel =
      cmd === "qual_ws_50_plus" ? "50+ pcs" : cmd === "qual_ws_25_50" ? "25-50 pcs" : "10-25 pcs";
    const qualifiedFields = { ...(localSnap?.profile?.qualifiedFields || {}), qtyBracket: qtyLabel, updatedAt: Date.now() };
    const scored = await recordLeadQualificationSignal({
      phone: waId,
      leadId: leadIdForQual,
      division: "wholesale",
      productSummary: `Wholesale ${qtyLabel}`,
      qualifiedFields,
      attribution,
      willingnessScore: cmd === "qual_ws_50_plus" ? 90 : 75,
      dryRun,
    });
    await updateLocalChatProfile(waId, {
      preferredDivision: "wholesale",
      qualifiedFields,
      leadScore: scored.leadScore,
      leadTier: scored.leadTier,
    });
    const knowledge = await getWholeSiteKnowledge();
    const picks = pickDiverseMobileWholesaleItems(knowledge, 3);
    const slabLines = picks
      .map((p, i) => {
        const tierMatch =
          p.wholesaleTiers?.find((t) =>
            cmd === "qual_ws_50_plus" ? t.minQty >= 50 : cmd === "qual_ws_25_50" ? t.minQty >= 20 : t.minQty >= 10
          ) || p.wholesaleTiers?.[0];
        const slabNote = tierMatch ? ` (${tierMatch.minQty}+ pcs ₹${Math.round(tierMatch.price)}/pc)` : "";
        return `${i + 1}. *${p.name}* — ₹${Math.round(p.price)}${slabNote}`;
      })
      .join("\n");
    const replyText =
      lang === "ta"
        ? `🏭 நன்றி! *${qtyLabel}* Wholesale டீலர் அளவிற்கு சிறந்த ரேட் ஸ்லாப் கிடைக்கும்.\n\n📦 *மாதிரி மொத்த விலை:*\n${slabLines}\n\n🔗 ${SITE_ORIGIN}/yagawholesale\n📞 *${STORE_PHONE}* — உங்கள் கடை பெயர் அல்லது ஊர் சொல்லுங்க, உடனே Dealer Quote அனுப்புகிறோம்!`
        : `🏭 Got it — *${qtyLabel}* Wholesale Slab unlocked!\n\n📦 *Sample Dealer Rates:*\n${slabLines}\n\n🔗 ${SITE_ORIGIN}/yagawholesale\n📞 *${STORE_PHONE}* — Reply with your *Shop Name / City* to lock dealer billing!`;
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    await sendWhatsAppButtons(
      waId,
      lang === "ta" ? "👇 டீலர் ஆர்டருக்கு அடுத்து என்ன செய்யலாம்?" : "👇 Next quick step for dealer billing:",
      [
        { id: "vo_call_me", title: "📞 Request Dealer Call" },
        { id: "menu_shop", title: "💵 COD & Dispatch" },
        { id: "menu_wholesale", title: "🏭 All 106 Wholesale" },
      ],
      dryRun
    ).catch(() => null);
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "lead_qualified_wholesale");
    return { action: "lead_qualified_wholesale", replyText, sendResults };
  }

  if (cmd === "qual_dig_reel" || cmd === "qual_dig_web" || cmd === "qual_dig_growth") {
    const needLabel =
      cmd === "qual_dig_reel"
        ? "AI Video Reel ₹499"
        : cmd === "qual_dig_web"
          ? "Company Website ₹6,999"
          : "Monthly Growth Ads & Reels";
    const qualifiedFields = { ...(localSnap?.profile?.qualifiedFields || {}), need: needLabel, updatedAt: Date.now() };
    const scored = await recordLeadQualificationSignal({
      phone: waId,
      leadId: leadIdForQual,
      division: "digital",
      productSummary: needLabel,
      qualifiedFields,
      attribution,
      willingnessScore: 80,
      dryRun,
    });
    await updateLocalChatProfile(waId, {
      preferredDivision: "digital",
      qualifiedFields,
      leadScore: scored.leadScore,
      leadTier: scored.leadTier,
    });
    const replyText =
      lang === "ta"
        ? `🎬 அருமை! *${needLabel}* தேர்வு பதிவு செய்யப்பட்டது.\n🔗 ${SITE_ORIGIN}/digital-marketing\n\nஉங்கள் Business பெயர் அல்லது Instagram ID அனுப்புங்க — நம் Digital Nexus டீம் டெமோ + திட்டத்துடன் உங்களைத் தொடர்பு கொள்ளும்!`
        : `🎬 Noted: *${needLabel}* saved!\n🔗 ${SITE_ORIGIN}/digital-marketing\n\nShare your *Business Name / Instagram link* — our Digital Nexus team will send a sample concept & call you!`;
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    await sendWhatsAppButtons(
      waId,
      lang === "ta" ? "👇 விரைவு தேர்வு:" : "👇 Next quick step:",
      [
        { id: "vo_call_me", title: "📞 Talk to Digital Team" },
        { id: "menu_deals", title: "🔥 Shop Hot Deals" },
      ],
      dryRun
    ).catch(() => null);
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "lead_qualified_digital");
    return { action: "lead_qualified_digital", replyText, sendResults };
  }

  if (/^[1-9]\d{5}$/.test(cmd)) {
    const eta = estimateIndiaDeliveryEta(cmd);
    const qualifiedFields = {
      ...(localSnap?.profile?.qualifiedFields || {}),
      pincode: cmd,
      district: eta.regionLabel,
      updatedAt: Date.now(),
    };
    const scored = await recordLeadQualificationSignal({
      phone: waId,
      leadId: leadIdForQual,
      division: localSnap?.profile?.preferredDivision || "hot_deals",
      productSummary: `Pincode ${cmd} (${eta.regionLabel})`,
      qualifiedFields,
      attribution,
      willingnessScore: 82,
      dryRun,
    });
    await updateLocalChatProfile(waId, {
      qualifiedFields,
      leadScore: scored.leadScore,
      leadTier: scored.leadTier,
    });
    const replyText =
      lang === "ta"
        ? `🚚 Pincode *${cmd}* (${eta.regionLabel}) — டெலிவரி *${eta.etaWindow}* கிடைக்கும்!\n✅ 100% Cash on Delivery + 3-நாள் Replacement உண்டு.\n🎁 ₹499+ ஆர்டருக்கு *Free Delivery*!\n\n🔗 ${SITE_ORIGIN}/yaga-hot-deals`
        : `🚚 Pincode *${cmd}* (${eta.regionLabel}) qualifies for *${eta.etaWindow}* delivery!\n✅ 100% Cash on Delivery + 3-day Return Guarantee.\n🎁 Orders ₹499+ unlock *FREE Delivery*!\n\n🔗 ${SITE_ORIGIN}/yaga-hot-deals`;
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    await sendWhatsAppButtons(
      waId,
      lang === "ta" ? "👇 அடுத்து என்ன பார்க்கலாம்?" : "👇 Quick choices:",
      [
        { id: "menu_deals", title: "🔥 Hot Deals" },
        { id: "vo_call_me", title: "📞 Request Call" },
        { id: "menu_wholesale", title: "🏭 Wholesale" },
      ],
      dryRun
    ).catch(() => null);
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "lead_qualified_pincode");
    return { action: "lead_qualified_pincode", replyText, sendResults };
  }

  // 5.5 Yaga Digital Nexus (/digital & /digital-marketing)
  if (
    cmd === "menu_digital" ||
    /\b(diginexus|yagadiginexus|digital\s*nexus|digital\s*marketing|social\s*media|instagram\s*manage|meta\s*ads|google\s*ads|promotional\s*video|ai\s*video|seo\s*setup|company\s*website|ecommerce\s*website|chatbot\s*dev)\b/i.test(
      cmd
    ) ||
    /(டிஜிட்டல்|வெப்சைட்|விளம்பர வீடியோ|डिजिटल|वेबसाइट)/.test(cmd)
  ) {
    await rememberCustomerSegment(waId, { preferredDivision: "digital" }, dryRun);
    const replyText = buildDigitalNexusReply(lang);
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    await sendWhatsAppButtons(
      waId,
      lang === "ta" ? "👇 உங்களுக்கு எந்த சேவை வேண்டும்?" : "👇 Select the Digital Nexus service you need:",
      [
        { id: "qual_dig_reel", title: "🎬 AI Reel ₹499" },
        { id: "qual_dig_web", title: "🌐 Website ₹6,999" },
        { id: "qual_dig_growth", title: "📈 Ads + Growth" },
      ],
      dryRun
    ).catch(() => null);
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "digital_nexus");
    return { action: "digital_nexus", replyText, sendResults };
  }

  // 6. Hot Deals / Categories overview
  if (
    cmd === "menu_deals" ||
    /^(deals|offers|categories|catalog|catalogue)$/i.test(cmd) ||
    /^(ஆஃபர்|ஆஃபர்கள்|சலுகை|ऑफर|डील्स)$/.test(cmd)
  ) {
    const knowledge = await getWholeSiteKnowledge();
    const topCats = knowledge.hotDealsCategories
      .slice(0, 6)
      .map((cat) => `• *${cat.name}* (${cat.count})`)
      .join("\n");
    const replyText =
      `${c.dealsTitle(knowledge.hotDeals.length)}\n\n` +
      `${topCats}\n\n` +
      c.dealsFooter(`${SITE_ORIGIN}/yaga-hot-deals`);
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "hot_deals_overview");
    return {
      action: "hot_deals_overview",
      matchedCount: knowledge.hotDeals.length,
      replyText,
      sendResults,
    };
  }

  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const deferMultiTopicToAi = hasGemini && wordCount >= 8;
  const asksUnscriptedContact = /\b(email|e-mail|mail|owner|founder|employees?|staff\s*count)\b/i.test(cmd);

  // 7. Wholesale (/yagawholesale — searches live wholesale/products + sends interactive PDF catalog)
  if (
    cmd === "menu_wholesale" ||
    /\b(wholesale|bulk|dealer|moq|retailer|105\s*items?|rate\s*list|price\s*list|pdf\s*catalog|catalog\s*pdf)\b/i.test(cmd) ||
    /(மொத்த|ஹோல்சேல்|थोक)/.test(cmd)
  ) {
    await rememberCustomerSegment(waId, { preferredDivision: "wholesale" }, dryRun);
    const knowledge = await getWholeSiteKnowledge();
    const wsMeta = searchWholeSiteCatalogWithMeta(text, knowledge, {
      scope: "wholesale",
      limit: 5,
    });
    const wantsPdfCatalog = /\b(pdf|rate\s*list|price\s*list|catalog|catalogue)\b/i.test(cmd);
    const isBroadWholesaleRequest =
      cmd === "menu_wholesale" ||
      wantsPdfCatalog ||
      wsMeta.coreTokens.length === 0 ||
      /^(mobile|mobiles|phone|phones|accessories|accessory)$/i.test(wsMeta.coreTokens.join(" ")) ||
      /\b(105\s*items?|list|catalog|catalogue|categories?|all)\b/i.test(cmd);

    // If the user asked for a specific wholesale SKU/brand that didn't strictly match, let Gemini handle or state honestly
    if (!isBroadWholesaleRequest && !wsMeta.exactMatch) {
      if (!hasGemini) {
        const catNames = knowledge.wholesaleCategories
          .slice(0, 10)
          .map((cat) => `${cat.name} (${cat.count})`)
          .join(", ");
        const similarBlock =
          wsMeta.products.length > 0
            ? `\n\n🔎 *Closest Related Wholesale Items:*\n` +
              wsMeta.products.map((p, i) => formatKnowledgeProductLine(p, i, lang)).join("\n\n")
            : "";
        const honestMsg =
          lang === "ta"
            ? `மன்னிக்கவும், *"${text.slice(0, 60)}"* மொத்த விற்பனைப் பட்டியலில் நேரடி பொருத்தம் கிடைக்கவில்லை.\n\n📦 *உள்ள மொபைல் ஹோல்சேல் வகைகள்:* ${catNames || "Chargers, Data Cables, Keypad Phones, Earbuds, Neckbands, Batteries"}${similarBlock}\n\n🔗 ${SITE_ORIGIN}/yagawholesale · 📞 ${STORE_PHONE}`
            : `No exact wholesale match found for *"${text.slice(0, 60)}"*.\n\n📦 *Available Mobile Wholesale Categories:* ${catNames || "Chargers, Data Cables, Keypad Phones, Earbuds, Neckbands, Batteries"}${similarBlock}\n\n🔗 ${SITE_ORIGIN}/yagawholesale · 📞 ${STORE_PHONE}`;
        sendResults.push(await sendWhatsAppText(waId, honestMsg, dryRun));
        if (shouldLog) await upsertLeadAndLog(msg, "out", honestMsg, "bot", "wholesale_info");
        return {
          action: "wholesale_info",
          matchedCount: wsMeta.products.length,
          replyText: honestMsg,
          sendResults,
        };
      }
      // Fall through to Section 11 (Gemini AI with full wholesale + category context)
    } else {
      const sampleWs =
        wsMeta.products.length > 0 && !isBroadWholesaleRequest
          ? wsMeta.products
          : isBroadWholesaleRequest
          ? pickDiverseMobileWholesaleItems(knowledge, 5)
          : wsMeta.products;
      const wsCatsLine =
        isBroadWholesaleRequest && knowledge.wholesaleCategories.length > 0
          ? `\n\n🏷️ *Wholesale Categories:* ` +
            knowledge.wholesaleCategories
              .slice(0, 12)
              .map((cat) => `${cat.name} (${cat.count})`)
              .join(", ")
          : "";
      const sampleLines =
        sampleWs.length > 0
          ? `\n\n📦 *${isBroadWholesaleRequest ? "Top Mobile Wholesale Items" : "Matching Wholesale Items"}:*\n` +
            sampleWs.map((p, i) => formatKnowledgeProductLine(p, i, lang)).join("\n\n")
          : "";
      const replyText =
        c.wholesaleBody(knowledge.wholesale.length, `${SITE_ORIGIN}/yagawholesale`, STORE_PHONE) +
        `\n\n📦 *MOQ:* 5 Pcs | 🎉 *Above ₹5,000:* Extra 5% Offer | 🚚 *Free Delivery All Over Tamil Nadu*` +
        wsCatsLine +
        sampleLines;
      sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
      if (isBroadWholesaleRequest) {
        const pdfMeta = await rtdbGet<{ url?: string }>("wholesale/marketing/catalogPdf").catch(() => null);
        const pdfUrl =
          pdfMeta?.url && /^https?:\/\//i.test(pdfMeta.url)
            ? pdfMeta.url
            : `${SITE_ORIGIN}/api/wholesale/catalog-pdf`;
        const pdfCaption =
          lang === "ta"
            ? "📄 YAGA Mobiles Wholesale Rate List PDF (Category & Brand Breakup · MOQ 5 Pcs · Above ₹5,000 Extra 5% Off · Free TN Delivery)"
            : "📄 YAGA Mobiles Wholesale Rate List PDF (Click any Category or Brand inside to jump directly!)";
        sendResults.push(
          await sendWhatsAppDocument(
            waId,
            pdfUrl,
            "YAGA-Mobiles-Wholesale-Catalog.pdf",
            pdfCaption,
            dryRun
          )
        );
        await sendWhatsAppButtons(
          waId,
          lang === "ta"
            ? "👇 எத்தனை பீஸ் தேவை? ஒரே தட்டில் Slab ரேட் பார்க்கலாம்:"
            : "👇 How many pieces do you need? Tap to unlock dealer slab pricing:",
          [
            { id: "qual_ws_10_25", title: "📦 10–25 pcs" },
            { id: "qual_ws_25_50", title: "📦 25–50 pcs" },
            { id: "qual_ws_50_plus", title: "🏭 50+ Bulk" },
          ],
          dryRun
        ).catch(() => null);
      }
      if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "wholesale_info");
      return {
        action: "wholesale_info",
        matchedCount: knowledge.wholesale.length,
        replyText,
        sendResults,
      };
    }
  }

  // 8. Shop Address / COD / Delivery Info (short direct queries; multi-topic & email questions go to AI + Owner Rules)
  if (
    cmd === "menu_shop" ||
    (!deferMultiTopicToAi &&
      !asksUnscriptedContact &&
      (/\b(address|location|shop|store|timings?|cod|delivery|shipping|contact)\b/i.test(cmd) ||
        /(முகவரி|கடை|டெலிவரி|पता|दुकान|डिलीवरी)/.test(cmd)))
  ) {
    const replyText = c.shopInfo(`${SITE_ORIGIN}/yaga-hot-deals`, STORE_PHONE);
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "shop_info");
    return { action: "shop_info", replyText, sendResults };
  }

  // 8.5 Return Policy, Warranty & Mobile Brands FAQ (generic policy queries; product-specific warranty queries go to YAGA AI v2)
  const aiV2EnabledForPolicy = ["1", "true", "yes"].includes(
    (process.env.AI_INTELLIGENCE_ENABLED || "").trim().toLowerCase()
  );
  const nonGenericPolicyTokens = tokenizeQuery(cmd).filter(
    (t) =>
      !/^(?:return|returns|policy|refund|replace|replacement|warranty|guarantee|mobile|brands?|available|irukka|iruku|enna|have|any|the|for|with|and|or|is|does|it)$/i.test(
        t
      )
  );
  const isProductSpecificWarrantyQuery =
    aiV2EnabledForPolicy &&
    /\b(warranty|guarantee|வாரண்டி)\b/i.test(cmd) &&
    nonGenericPolicyTokens.length >= 1;

  if (
    !deferMultiTopicToAi &&
    !isProductSpecificWarrantyQuery &&
    (/\b(return\s*policy|returns?|refund|replace|replacement|warranty|guarantee|mobile\s*brands?|available\s*brands?)\b/i.test(
      cmd
    ) ||
      /(ரிட்டர்ன்|வாரண்டி|वापसी|वारंटी)/.test(cmd))
  ) {
    const replyText = buildPoliciesAndFaqReply(lang, text);
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "policy_faq");
    return { action: "policy_faq", replyText, sendResults };
  }

  // 9. Order Status Lookup (keep clear of "how to order" / "want to order")
  if (
    cmd === "menu_order" ||
    (/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(text)) ||
    (!/\b(?:how\s+to\s+order|place\s+(?:an?\s+)?order|want\s+to\s+order)\b/i.test(cmd) &&
      (/\b(order|track|tracking|status)\b/i.test(cmd) ||
        /(ஆர்டர்|ऑर्डर|ट्रैक)/.test(cmd)))
  ) {
    const matches = await lookupOrdersForSender(waId, text);
    let replyText: string;
    if (matches.length > 0) {
      const summary = matches
        .map((o, i) => {
          const itemNames = (o.items || [])
            .map((it) => `${it.name || "Item"} × ${it.qty || 1}`)
            .join(", ");
          return `${i + 1}. Order \`${o.id.slice(0, 8)}...\`\n   Status: *${String(o.status || "new").toUpperCase()}*\n   Total: *${formatInr(o.total)}*\n   Items: ${itemNames || "See order"}`;
        })
        .join("\n\n");
      replyText = c.orderFound(summary, STORE_PHONE);
      sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    } else {
      replyText = c.orderNotFound(STORE_PHONE);
      // A compact 3-button reply is a better fit than a full list here.
      sendResults.push(
        await sendWhatsAppButtons(
          waId,
          replyText,
          c.orderButtons.map((b) => ({ id: b.id, title: b.title })),
          dryRun
        )
      );
    }
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "order_lookup");
    return { action: "order_lookup", matchedCount: matches.length, replyText, sendResults };
  }

  // 9.5 Polite acknowledgements before search / Gemini ("ok", "Okk okkk", "thanks", "noted")
  if (
    /^(?:ok+|okay+|kk+|k|thanks?|thank\s*you|tq|thx|noted|நன்றி|धन्यवाद|शुक्रिया)(?:[\s,!.]*(?:ok+|okay+|kk+|k|thanks?|thank\s*you|tq|thx|ji|bro|sir|madam))*[!.\s]*$/i.test(
      cmd
    )
  ) {
    const courtesy =
      lang === "ta"
        ? `நன்றி! மேலும் பொருட்கள், விலை, ஆர்டர் நிலை அல்லது *YagaDigiNexus* சேவைகள் பற்றி எப்போது வேண்டுமானாலும் கேட்கலாம். (${SITE_ORIGIN}/yaga-hot-deals)`
        : lang === "hi"
        ? `धन्यवाद! उत्पाद, कीमत, ऑर्डर स्थिति या *YagaDigiNexus* सेवाओं के बारे में कभी भी पूछें। (${SITE_ORIGIN}/yaga-hot-deals)`
        : `You're welcome! Message anytime for product prices, order status, wholesale, or YagaDigiNexus services. (${SITE_ORIGIN}/yaga-hot-deals)`;
    sendResults.push(await sendWhatsAppText(waId, courtesy, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", courtesy, "bot", "courtesy_reply");
    return { action: "courtesy_reply", replyText: courtesy, sendResults };
  }

  // 10. Unified Whole-Site Product & Catalog Search (Hot Deals + Supabase Mobiles/Jewellery + Bundles + Wholesale)
  const [knowledge, profileMetaEarly] = await Promise.all([
    getWholeSiteKnowledge(),
    getProfileMeta(waId),
  ]);
  const wantsPhoto = /\b(photo|photos|image|images|pic|pics|picture|pictures)\b/i.test(cmd);
  const isBroadList =
    /\b(?:what|which|show|give|list|send|share|top\s*\d*)\s+(?:all\s+|available\s+|the\s+|your\s+)?(?:products?|items?|deals?|offers?|catalog|catalogue|categories?|price\s*list)\b/i.test(
      cmd
    ) ||
    /\b(?:product|products|item|items)\s+available\b/i.test(cmd) ||
    /^(products?|items?|list|top\s*\d+)$/i.test(cmd) ||
    (extractPriceCeiling(text) !== null && wordCount <= 8);

  const preferWholesaleScope =
    profileMetaEarly.preferredDivision === "wholesale" &&
    !/\b(retail|gift|jewel|bangles?|necklace|christmas|chirstmas|combo)\b/i.test(cmd);
  let searchMeta = searchWholeSiteCatalogWithMeta(text, knowledge, {
    scope: preferWholesaleScope ? "wholesale" : "all",
    limit: isBroadList ? 6 : 4,
  });
  if (preferWholesaleScope && !searchMeta.exactMatch) {
    const allMeta = searchWholeSiteCatalogWithMeta(text, knowledge, {
      scope: "all",
      limit: isBroadList ? 6 : 4,
    });
    if (allMeta.exactMatch || searchMeta.products.length === 0) {
      searchMeta = allMeta;
    }
  }
  let matchedProducts = searchMeta.products;

  if (matchedProducts.length === 0 && isBroadList) {
    const maxPrice = extractPriceCeiling(text);
    const pool = [...knowledge.hotDeals, ...knowledge.supabaseCatalog];
    matchedProducts = (
      maxPrice !== null
        ? pool.filter((p) => p.price > 0 && p.price <= maxPrice).sort((a, b) => a.price - b.price)
        : pool
    ).slice(0, 6);
  }

  const matchedBundles = findMatchingBundleKits(text);
  const weakPartialQuery =
    !isBroadList &&
    searchMeta.coreTokens.length >= 2 &&
    !searchMeta.exactMatch &&
    matchedBundles.length === 0;
  const weakPartialWithAi = hasGemini && weakPartialQuery;

  const aiV2EnabledHere = ["1", "true", "yes"].includes(
    (process.env.AI_INTELLIGENCE_ENABLED || "").trim().toLowerCase()
  );
  const isCatalogCountQuestion =
    /\b(?:how\s*many|total|count|number\s*of)\s*(?:live\s*|active\s*|listed\s*)?(?:products?|items?|skus?|categories?|deals?|offers?)\b/i.test(
      cmd
    ) ||
    /(?:மொத்தம்\s*எத்தனை|எத்தனை\s*(?:ப்ராடக்ட்|பொருள்|பொருட்கள்|ஐட்டம்|கேட்டகிரி|வகைகள்)|லிஸ்ட்\s*ஆயிருக்கு)/.test(
      cmd
    );

  if (
    !asksUnscriptedContact &&
    !(aiV2EnabledHere && isCatalogCountQuestion) &&
    !(hasGemini && wantsPhoto && matchedProducts.length === 0) &&
    !weakPartialWithAi &&
    (!deferMultiTopicToAi || isBroadList) &&
    (matchedProducts.length > 0 || matchedBundles.length > 0)
  ) {
    const first = matchedProducts[0];
    if (!weakPartialQuery) {
      let photoCount = 0;
      for (const item of matchedProducts) {
        if (photoCount >= 3) break;
        const imgUrl = resolveKnowledgeProductImageUrl(item);
        if (!imgUrl) continue;
        sendResults.push(
          await sendWhatsAppImage(
            waId,
            imgUrl,
            `${item.name} — ${formatInr(item.price)}`,
            dryRun
          )
        );
        photoCount += 1;
      }
    }
    await rememberLastShownProducts(waId, matchedProducts, dryRun);
    if (!weakPartialQuery && first?.division) {
      await rememberCustomerSegment(waId, { preferredDivision: first.division }, dryRun);
    }
    const productLines = matchedProducts.map((p, i) => formatKnowledgeProductLine(p, i, lang));
    const bundleLines = matchedBundles.map(
      (b, i) =>
        `${productLines.length + i + 1}. *${b.emoji} ${b.name}* (${b.items})\n   💰 *${formatInr(b.price)}* (MRP ${formatInr(b.originalPrice)})\n   🔗 ${SITE_ORIGIN}/mobiles`
    );
    const listText = [...productLines, ...bundleLines].join("\n\n");
    const headerLine = weakPartialQuery
      ? lang === "ta"
        ? `🔎 *"${text.slice(0, 50)}"* நேரடி பொருத்தம் கிடைக்கவில்லை — ஆனால் இதே போன்ற பொருட்கள்:`
        : `🔎 Exact match for *"${text.slice(0, 50)}"* wasn't found — closest similar items:`
      : c.searchTitle;
    const replyText = `${headerLine}\n\n${listText}\n\n${c.searchFooter}`;
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (!weakPartialQuery) {
      await sendWhatsAppButtons(
        waId,
        lang === "ta"
          ? "👇 அடுத்து என்ன பார்க்கணும்? ஒரே தட்டில் தேர்ந்தெடுக்கவும்:"
          : "👇 Choose your next option:",
        [
          { id: "menu_deals", title: "🔥 Hot Deals" },
          { id: "menu_wholesale", title: "🏭 Wholesale" },
          { id: "menu_shop", title: "💵 COD & Delivery" },
        ],
        dryRun
      ).catch(() => null);
    }
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "product_search");
    return {
      action: "product_search",
      matchedCount: matchedProducts.length + matchedBundles.length,
      replyText,
      sendResults,
    };
  }

  // 11. YAGA AI v2 Orchestrator (behind AI_INTELLIGENCE_ENABLED feature flag) OR Grounded Gemini AI
  const aiV2Flag = (process.env.AI_INTELLIGENCE_ENABLED || "").trim().toLowerCase();
  if (aiV2Flag === "1" || aiV2Flag === "true" || aiV2Flag === "yes") {
    try {
      const { processWithIntelligentAi } = await import("@/server/ai/orchestrator");
      const v2 = await processWithIntelligentAi({
        messageId: msg.id,
        senderWaId: waId,
        senderName: msg.senderName,
        text,
        dryRun,
        knowledgeOverride: knowledge,
      });
      if (v2.deduplicated) {
        return { action: "deduplicated", replyText: "", sendResults };
      }
      if (v2.replyText) {
        sendResults.push(await sendWhatsAppText(waId, v2.replyText, dryRun));
        if (shouldLog) await upsertLeadAndLog(msg, "out", v2.replyText, "bot", "ai_v2_orchestrator");
        return { action: "ai_v2_orchestrator", matchedCount: 0, replyText: v2.replyText, sendResults };
      }
    } catch (err) {
      console.warn("[whatsapp-bot] AI v2 fallback triggered:", err instanceof Error ? err.message : err);
    }
  }

  // 11.2 Catalog product & category count summary fallback (if AI v2 module unavailable or disabled)
  if (isCatalogCountQuestion) {
    const hdFocus = /\b(hot\s*deals?|hard\s*deals?|heart\s*deals?|yaga'?s?\s*mart)\b/i.test(cmd);
    const catList = knowledge.hotDealsCategories
      .map((cat) => `• ${cat.name}: ${cat.count}`)
      .join("\n");
    const replyText = hdFocus
      ? lang === "ta"
        ? `🛍️ *YAGA Hot Deals* தளத்தில் தற்போது மொத்தம் *${knowledge.hotDeals.length} பொருட்கள்* (*${knowledge.hotDealsCategories.length} கேட்டகிரிகள்*) லைவ் ஆக உள்ளன:\n\n${catList}\n\n🔗 ${SITE_ORIGIN}/yaga-hot-deals`
        : `🛍️ *YAGA Hot Deals* currently has *${knowledge.hotDeals.length} active products* across *${knowledge.hotDealsCategories.length} categories*:\n\n${catList}\n\n🔗 ${SITE_ORIGIN}/yaga-hot-deals`
      : lang === "ta"
        ? `📊 *YAGA GROUP நேரடிப் பட்டியல் எண்ணிக்கை:*\n• *YAGA Hot Deals:* ${knowledge.hotDeals.length} பொருட்கள் (${knowledge.hotDealsCategories.length} கேட்டகிரிகள்)\n• *YAGA Wholesale:* ${knowledge.wholesale.length} பொருட்கள் (${knowledge.wholesaleCategories.length} கேட்டகிரிகள்)\n• *மொத்த Active SKUs:* ${knowledge.allProducts.length}\n\n🔗 ${SITE_ORIGIN}/yaga-hot-deals`
        : `📊 *YAGA GROUP Live Catalog Count:*\n• *YAGA Hot Deals:* ${knowledge.hotDeals.length} products (${knowledge.hotDealsCategories.length} categories)\n• *YAGA Wholesale:* ${knowledge.wholesale.length} products (${knowledge.wholesaleCategories.length} categories)\n• *Total Active SKUs:* ${knowledge.allProducts.length}\n\n🔗 ${SITE_ORIGIN}/yaga-hot-deals`;
    sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
    if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", "catalog_summary");
    return {
      action: "catalog_summary",
      matchedCount: knowledge.hotDeals.length,
      replyText,
      sendResults,
    };
  }

  // Grounded Gemini AI with Tool Calling (Owner Rules + Full Catalog + Send Photos + Chat History)
  const [history, rules, profileMeta] = await Promise.all([
    getRecentChatHistory(waId),
    listBotRules(),
    getProfileMeta(waId),
  ]);
  const aiReply = await askGeminiFallback(text, knowledge, history, lang, {
    waId,
    dryRun,
    shouldLog,
    sendResults,
    rules,
    lastProductIds: profileMeta.lastProductIds,
    preferredDivision: profileMeta.preferredDivision,
    honorific: profileMeta.honorific || resolvedSenderHonorific || undefined,
  });
  const replyText = aiReply || c.fallback(text, STORE_PHONE);
  const fallbackAction = aiReply ? "ai_fallback" : "fallback";
  sendResults.push(await sendWhatsAppText(waId, replyText, dryRun));
  if (aiReply && replyText.includes("?")) {
    await sendWhatsAppButtons(
      waId,
      lang === "ta" ? "👇 விரைவு தேர்வு:" : "👇 Quick choices:",
      [
        { id: "menu_deals", title: "🔥 Hot Deals" },
        { id: "menu_wholesale", title: "🏭 Mobiles Bulk" },
        { id: "menu_agent", title: "👤 Talk to Staff" },
      ],
      dryRun
    ).catch(() => null);
  }
  if (shouldLog) await upsertLeadAndLog(msg, "out", replyText, "bot", fallbackAction);
  return { action: fallbackAction, matchedCount: 0, replyText, sendResults };
}
