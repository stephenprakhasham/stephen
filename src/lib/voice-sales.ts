import crypto from "crypto";
import {
  synthesizeWhatsAppTamilMp3Buffer,
  synthesizeWhatsAppTamilMp3WithEngine,
} from "@/lib/audio-mixer";
import { rtdbGet, rtdbPatch, rtdbSet, safeKey, type FirebaseOrder } from "@/lib/rtdb";
import {
  sendMetaServerConversion,
  type MetaServerConversionInput,
  type MetaServerConversionResult,
} from "@/lib/meta-capi";
import {
  sendWhatsAppAudio,
  sendWhatsAppButtons,
  sendWhatsAppImage,
  sendWhatsAppTemplate,
  sendWhatsAppText,
  type WhatsAppReplyButton,
  type WhatsAppSendResult,
} from "@/lib/whatsapp-cloud";
import {
  answerVoiceCatalogToolQuery,
  buildYagaMasterKnowledgeDocument,
  buildYagaSalesSystemPrompt,
  pickFreeDeliveryAddons,
  resolveExactYagaLink,
  resolveVoiceCatalogItemForAction,
  sendVoiceProductToWhatsAppLive,
  type VoiceCatalogProductSummary,
  type VoiceCatalogToolResult,
} from "@/lib/voice-knowledge";
import {
  getWholeSiteKnowledge,
  type WholeSiteKnowledge,
} from "@/lib/whatsapp-knowledge";
import {
  buildTamilGreetingPrompt,
  classifyTamilCustomerReply,
  estimateIndiaDeliveryEta,
  fetchBolnaExecutionDetail,
  fetchBolnaWalletStatus,
  formatApprovedInr,
  getVoiceProvider,
  getVoiceTelephonyReadiness,
  parseRequestedCallbackIstMs,
  resolveCustomerHonorificTamil,
  type TamilReplyClassification,
  type TamilReplyOrderContext,
  type VoiceCallScenario,
  type VoiceLeadType,
  type VoiceProviderId,
  type VoiceTranscriptEntry,
} from "@/lib/voice-provider";

export const VOICE_CONSENT_VERSION = "yaga_hot_deals_order_call_v1";

export type VoiceOutreachMode = "whatsapp_first" | "direct_call";
export type LeadQualityTier = "hot" | "warm" | "cold";

export interface QualifiedLeadFields {
  pincode?: string;
  district?: string;
  qtyBracket?: string;
  need?: string;
  updatedAt?: number;
}

export type VoiceQueueStatus =
  | "awaiting_wa_template"
  | "awaiting_wa_response"
  | "queued"
  | "calling"
  | "retry_eligible"
  | "callback_requested"
  | "confirmed"
  | "human_follow_up"
  | "declined_review"
  | "no_call"
  | "failed";

export interface HotDealsOrderConsent {
  granted?: boolean;
  version?: string;
  consentedAt?: number;
  source?: string;
}

export interface HotDealsOrder extends FirebaseOrder {
  customerAddress?: string;
  callConsent?: HotDealsOrderConsent;
  confirmedBy?: string;
  confirmedAt?: number;
  updatedAt?: number;
  fbp?: string;
  fbc?: string;
}

export interface VoiceConfig {
  enabled: boolean;
  provider: VoiceProviderId;
  outreachMode: VoiceOutreachMode;
  highValueAutoCallMinInr: number;
  responseCallDelayMinutes: number;
  autoVoiceOnWaEnquiry: boolean;
  callOnAnyWaResponse: boolean;
  waInitTemplateName: string;
  slaHours: number;
  callingHoursIst: {
    start: number;
    end: number;
  };
  maxAttempts: number;
  retryDelayMinutes: number;
  dailyCallLimit: number;
  autoWhatsAppOnConfirm: boolean;
  whatsappDryRun: boolean;
}

export interface VoiceQueueItem {
  orderId: string;
  idempotencyKey: string;
  entityType?: "order" | "lead";
  leadId?: string;
  leadType?: VoiceLeadType;
  shopName?: string;
  leadSource?: string;
  customerName: string;
  customerPhone: string;
  phoneMasked: string;
  customerAddress?: string;
  productSummary: string;
  approvedOrderTotal: number;
  orderStatusAtQueue: string;
  status: VoiceQueueStatus;
  eligibilityReason: string;
  outreachStage?: "wa_template" | "wa_voice" | "wa_closed_zero_cost" | "call_promoted" | "direct_call";
  waTemplateSentAt?: number;
  waAudioSentAt?: number;
  waWindowOpen?: boolean;
  willingnessScore?: number;
  willingnessReason?: string;
  leadScore?: number;
  leadTier?: LeadQualityTier;
  leadTierReasons?: string[];
  adSourceId?: string;
  adHeadline?: string;
  adSourceUrl?: string;
  ctwaClid?: string;
  utmSource?: string;
  utmCampaign?: string;
  refTag?: string;
  qualifiedFields?: QualifiedLeadFields;
  fbp?: string;
  fbc?: string;
  lastCustomerWaText?: string;
  assignedTo?: string;
  nextFollowUpAt?: number;
  staffNote?: string;
  slaDueAt?: number;
  consentStatus: "granted" | "missing" | "withdrawn";
  consentVersion?: string;
  consentedAt?: number;
  attempts: number;
  maxAttempts: number;
  scheduledAt: number;
  lastCallId?: string;
  lastOutcome?: VoiceCallScenario;
  lastSummary?: string;
  lastError?: string;
  humanHandoffRequired?: boolean;
  resolvedByHuman?: boolean;
  resolvedNote?: string;
  createdAt: number;
  updatedAt: number;
}

export interface VoiceCallLog {
  callId: string;
  queueId: string;
  orderId: string;
  provider: VoiceProviderId;
  providerCallId: string;
  phoneMasked: string;
  customerName: string;
  mode: "simulator" | "live_mic" | "whatsapp_voice" | "queue_cron" | "webhook" | "instant_lead";
  status: "initiated" | "completed" | "failed";
  outcome?: VoiceCallScenario;
  durationSeconds: number;
  summary: string;
  customerIntent?: string;
  humanHandoffRequired: boolean;
  transcript: VoiceTranscriptEntry[];
  whatsappResult?: WhatsAppSendResult;
  costAmount: number;
  costCurrency: "INR" | "CREDITS";
  istDateKey: string;
  createdAt: number;
  endedAt: number;
}

export interface VoiceStoragePort {
  get<T>(path: string): Promise<T | null>;
  set(path: string, data: unknown): Promise<boolean>;
  patch(path: string, partial: Record<string, unknown>): Promise<boolean>;
  sendWhatsAppText(to: string, body: string, dryRun?: boolean): Promise<WhatsAppSendResult>;
  sendWhatsAppButtons?(
    to: string,
    bodyText: string,
    buttons: WhatsAppReplyButton[],
    dryRun?: boolean
  ): Promise<WhatsAppSendResult>;
  sendWhatsAppImage?(
    to: string,
    imageUrl: string,
    caption?: string,
    dryRun?: boolean
  ): Promise<WhatsAppSendResult>;
  sendWhatsAppTemplate?(
    to: string,
    templateName: string,
    languageCode: string,
    bodyParams?: string[],
    dryRun?: boolean
  ): Promise<WhatsAppSendResult>;
  sendWhatsAppAudio?(to: string, audioBuffer: Buffer, dryRun?: boolean): Promise<WhatsAppSendResult>;
  synthesizeWhatsAppTamilMp3?(text: string): Promise<Buffer | null>;
  sendMetaConversion?(input: MetaServerConversionInput): Promise<MetaServerConversionResult>;
}

const defaultStorage: VoiceStoragePort = {
  get: rtdbGet,
  set: rtdbSet,
  patch: rtdbPatch,
  sendWhatsAppText,
  sendWhatsAppButtons,
  sendWhatsAppImage,
  sendWhatsAppTemplate,
  sendWhatsAppAudio,
  synthesizeWhatsAppTamilMp3: synthesizeWhatsAppTamilMp3Buffer,
  sendMetaConversion: sendMetaServerConversion,
};

let activeStorage: VoiceStoragePort = defaultStorage;

/** Allows automated unit tests to swap Firebase/WhatsApp calls for an in-memory stub. */
export function setVoiceStorageForTests(custom: VoiceStoragePort | null): void {
  activeStorage = custom || defaultStorage;
}

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  enabled: false,
  provider: "mock",
  outreachMode: "whatsapp_first",
  highValueAutoCallMinInr: 2000,
  responseCallDelayMinutes: 60,
  autoVoiceOnWaEnquiry: true,
  callOnAnyWaResponse: true,
  waInitTemplateName: "",
  slaHours: 2,
  callingHoursIst: { start: 9, end: 20 },
  maxAttempts: 2,
  retryDelayMinutes: 30,
  dailyCallLimit: 25,
  autoWhatsAppOnConfirm: false,
  whatsappDryRun: true,
};

export function isValidOrderId(orderId: unknown): orderId is string {
  return typeof orderId === "string" && /^[a-zA-Z0-9_-]{4,96}$/.test(orderId.trim());
}

/** Normalises common Indian phone formats to `91XXXXXXXXXX`, rejecting invalid numbers. */
export function normalizeIndianPhone(raw: unknown): string | null {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0") && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits;
  }
  return null;
}

export function maskPhoneNumber(normalizedPhone: string | null | undefined): string {
  const digits = String(normalizedPhone || "").replace(/\D/g, "");
  if (digits.length < 4) return "****";
  const last4 = digits.slice(-4);
  return digits.length >= 12 ? `+91 ******${last4}` : `******${last4}`;
}

export function computeIstTimeParts(
  nowMs = Date.now(),
  startHour = 9,
  endHour = 20
): {
  hour: number;
  minute: number;
  dateKey: string;
  inCallingWindow: boolean;
  nextWindowStartMs: number;
} {
  const IST_OFFSET_MS = 330 * 60 * 1000;
  const shifted = new Date(nowMs + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const dateKey = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const safeStart = Math.max(0, Math.min(23, Math.floor(startHour)));
  const safeEnd = Math.max(safeStart + 1, Math.min(24, Math.floor(endHour)));
  const inCallingWindow = hour >= safeStart && hour < safeEnd;

  let nextWindowStartMs = nowMs;
  if (!inCallingWindow) {
    const targetDayOffset = hour >= safeEnd ? 1 : 0;
    const istMidnightUtcMs = Date.UTC(year, month, day + targetDayOffset, safeStart, 0, 0, 0);
    nextWindowStartMs = istMidnightUtcMs - IST_OFFSET_MS;
  }

  return { hour, minute, dateKey, inCallingWindow, nextWindowStartMs };
}

/**
 * Schedules a post-response automated voice call cleanly after `delayMinutes`,
 * snapping outside-business-hours targets to the next 9:00 AM–8:00 PM IST window.
 */
export function computeDelayedCallIstMs(
  nowMs: number,
  delayMinutes: number,
  callingHoursIst: { start: number; end: number } = { start: 9, end: 20 }
): { scheduledAtMs: number; labelIst: string } {
  const safeDelay = Math.max(0, Math.round(delayMinutes));
  const targetMs = nowMs + safeDelay * 60_000;
  const parts = computeIstTimeParts(targetMs, callingHoursIst.start, callingHoursIst.end);
  const scheduledAtMs = parts.inCallingWindow ? targetMs : parts.nextWindowStartMs;
  const finalParts = computeIstTimeParts(scheduledAtMs, callingHoursIst.start, callingHoursIst.end);
  const hr12 = finalParts.hour % 12 || 12;
  const ampm = finalParts.hour >= 12 ? "PM" : "AM";
  const mm = String(finalParts.minute).padStart(2, "0");
  const dayWord = parts.inCallingWindow || parts.hour < callingHoursIst.start ? "இன்று" : "நாளை";
  return { scheduledAtMs, labelIst: `${dayWord} ${hr12}:${mm} ${ampm} IST` };
}

export function summarizeOrderItems(order: HotDealsOrder): string {
  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) return "YAGA Hot Deals Order";
  return items
    .slice(0, 3)
    .map((it) => `${(it.name || "Item").trim()} × ${Number(it.qty) || 1}`)
    .join(", ")
    .concat(items.length > 3 ? ` (+${items.length - 3} more)` : "");
}

function sumOrderItemsInr(items: Array<{ price?: number; qty?: number }>): number {
  return items.reduce((sum, it) => {
    const price = Number(it.price) || 0;
    const qty = Math.max(1, Number(it.qty) || 1);
    return sum + price * qty;
  }, 0);
}

export function computeAuthoritativeOrderTotal(order: HotDealsOrder): number {
  const explicit = Number(order.total);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const items = Array.isArray(order.items) ? order.items : [];
  return sumOrderItemsInr(items);
}

function sanitizeVoiceConfig(raw?: Partial<VoiceConfig> | null): VoiceConfig {
  const start = Number(raw?.callingHoursIst?.start);
  const end = Number(raw?.callingHoursIst?.end);
  const safeStart = Number.isFinite(start) ? Math.max(6, Math.min(21, Math.round(start))) : 9;
  const safeEnd = Number.isFinite(end) ? Math.max(safeStart + 1, Math.min(22, Math.round(end))) : 20;
  const provider: VoiceProviderId =
    raw?.provider === "bolna" ||
    raw?.provider === "exotel" ||
    raw?.provider === "sarvam" ||
    raw?.provider === "vapi" ||
    raw?.provider === "retell"
      ? raw.provider
      : "mock";
  const outreachMode: VoiceOutreachMode =
    raw?.outreachMode === "direct_call" ? "direct_call" : "whatsapp_first";
  const highValueRaw = Number(raw?.highValueAutoCallMinInr);
  const slaRaw = Number(raw?.slaHours);
  const delayRaw = Number(raw?.responseCallDelayMinutes);

  return {
    enabled: Boolean(raw?.enabled),
    provider,
    outreachMode,
    highValueAutoCallMinInr:
      Number.isFinite(highValueRaw) && highValueRaw >= 0 ? Math.round(highValueRaw) : 2000,
    responseCallDelayMinutes:
      Number.isFinite(delayRaw) && delayRaw >= 0 ? Math.min(360, Math.round(delayRaw)) : 60,
    autoVoiceOnWaEnquiry: raw?.autoVoiceOnWaEnquiry !== false,
    callOnAnyWaResponse: raw?.callOnAnyWaResponse !== false,
    waInitTemplateName: String(raw?.waInitTemplateName || "")
      .trim()
      .replace(/[^a-z0-9_]/gi, "")
      .slice(0, 80),
    slaHours: Number.isFinite(slaRaw) ? Math.max(1, Math.min(72, Math.round(slaRaw))) : 2,
    callingHoursIst: { start: safeStart, end: safeEnd },
    maxAttempts: Math.max(1, Math.min(5, Math.round(Number(raw?.maxAttempts) || 2))),
    retryDelayMinutes: Math.max(5, Math.min(240, Math.round(Number(raw?.retryDelayMinutes) || 30))),
    dailyCallLimit: Math.max(0, Math.min(500, Math.round(Number(raw?.dailyCallLimit ?? 25)))),
    autoWhatsAppOnConfirm: Boolean(raw?.autoWhatsAppOnConfirm),
    whatsappDryRun: raw?.whatsappDryRun !== false,
  };
}

export async function getVoiceConfig(): Promise<VoiceConfig> {
  const raw = await activeStorage.get<Partial<VoiceConfig>>("voice/config");
  return sanitizeVoiceConfig(raw);
}

export async function saveVoiceConfig(patch: Partial<VoiceConfig>): Promise<VoiceConfig> {
  const current = await getVoiceConfig();
  const merged = sanitizeVoiceConfig({
    ...current,
    ...patch,
    callingHoursIst: {
      start: patch.callingHoursIst?.start ?? current.callingHoursIst.start,
      end: patch.callingHoursIst?.end ?? current.callingHoursIst.end,
    },
  });
  await activeStorage.set("voice/config", merged);
  return merged;
}

export async function isPhoneOptedOut(normalizedPhone: string): Promise<boolean> {
  if (!normalizedPhone) return true;
  const [voiceOptOut, waChat] = await Promise.all([
    activeStorage.get<{ optedOut?: boolean }>(`voice/optout/${safeKey(normalizedPhone)}`),
    activeStorage.get<{ profile?: { optedOut?: boolean } }>(
      `whatsapp/chats/${safeKey(normalizedPhone)}`
    ),
  ]);
  return Boolean(voiceOptOut?.optedOut || waChat?.profile?.optedOut);
}

export async function setPhoneOptOut(normalizedPhone: string, optedOut: boolean): Promise<void> {
  await activeStorage.set(`voice/optout/${safeKey(normalizedPhone)}`, {
    optedOut,
    updatedAt: Date.now(),
  });
}

/**
 * Idempotently validates and queues a Hot Deals RTDB order for confirmation calling.
 * Always loads prices and product names directly from Firebase RTDB `orders/<orderId>`.
 */
export async function enqueueOrderForVoiceCall(
  orderId: string,
  options: {
    nowMs?: number;
    allowMissingConsentOverride?: boolean;
    allowExistingOrderStatus?: boolean;
    forceRequeue?: boolean;
    forceDirectCall?: boolean;
    dispatchWhatsAppFirst?: boolean;
  } = {}
): Promise<{
  ok: boolean;
  duplicate?: boolean;
  queued?: boolean;
  waOutreachSent?: boolean;
  reason: string;
  item?: VoiceQueueItem;
}> {
  if (!isValidOrderId(orderId)) {
    return { ok: false, reason: "invalid_order_id" };
  }

  const nowMs = options.nowMs ?? Date.now();
  const qKey = safeKey(orderId);
  const existing = await activeStorage.get<VoiceQueueItem>(`voice/queue/${qKey}`);

  if (existing && !options.forceRequeue) {
    const canUpgradeNoCallWithOverride =
      existing.status === "no_call" &&
      Boolean(options.allowMissingConsentOverride || options.allowExistingOrderStatus);
    if (!canUpgradeNoCallWithOverride) {
      return {
        ok: true,
        duplicate: true,
        queued: existing.status === "queued" || existing.status === "retry_eligible",
        reason: "already_queued",
        item: existing,
      };
    }
  }

  const order = await activeStorage.get<HotDealsOrder>(`orders/${orderId}`);
  if (!order) {
    return { ok: false, reason: "order_not_found" };
  }

  const config = await getVoiceConfig();
  const orderStatus = String(order.status || "new");
  const normalizedPhone = normalizeIndianPhone(order.customerPhone);
  const productSummary = summarizeOrderItems(order);
  const approvedTotal = computeAuthoritativeOrderTotal(order);

  const ist = computeIstTimeParts(
    nowMs,
    config.callingHoursIst.start,
    config.callingHoursIst.end
  );

  let status: VoiceQueueStatus = "queued";
  let eligibilityReason = "eligible";
  let consentStatus: VoiceQueueItem["consentStatus"] = order.callConsent?.granted
    ? "granted"
    : "missing";

  if (!normalizedPhone) {
    status = "no_call";
    eligibilityReason = "invalid_phone";
  } else if (await isPhoneOptedOut(normalizedPhone)) {
    status = "no_call";
    eligibilityReason = "customer_opted_out";
    consentStatus = "withdrawn";
  } else if (orderStatus !== "new" && !options.allowExistingOrderStatus) {
    status = orderStatus === "confirmed" ? "confirmed" : "no_call";
    eligibilityReason = `order_status_${orderStatus}`;
  } else if (!order.callConsent?.granted && !options.allowMissingConsentOverride) {
    status = "no_call";
    eligibilityReason = "consent_missing";
  } else if (!order.callConsent?.granted && options.allowMissingConsentOverride) {
    eligibilityReason = "admin_test_override";
  } else if (!ist.inCallingWindow) {
    eligibilityReason = "scheduled_for_ist_window";
  }

  let outreachStage: VoiceQueueItem["outreachStage"] =
    config.outreachMode === "direct_call" || options.forceDirectCall ? "direct_call" : "wa_template";
  if (
    status === "queued" &&
    config.outreachMode === "whatsapp_first" &&
    !options.forceDirectCall
  ) {
    status = "awaiting_wa_template";
    eligibilityReason = "whatsapp_first_priority";
  }

  let item: VoiceQueueItem = {
    orderId,
    idempotencyKey: `voice_order_confirm_${orderId}`,
    entityType: "order",
    customerName: String(order.customerName || "Customer").trim() || "Customer",
    customerPhone: normalizedPhone || "",
    phoneMasked: maskPhoneNumber(normalizedPhone || order.customerPhone),
    customerAddress: order.customerAddress ? String(order.customerAddress).slice(0, 300) : undefined,
    productSummary,
    approvedOrderTotal: approvedTotal,
    orderStatusAtQueue: orderStatus,
    ...(order.fbp ? { fbp: order.fbp } : {}),
    ...(order.fbc ? { fbc: order.fbc } : {}),
    status,
    eligibilityReason,
    outreachStage,
    slaDueAt:
      status === "awaiting_wa_template" || status === "queued"
        ? nowMs + config.slaHours * 3_600_000
        : existing?.slaDueAt,
    consentStatus,
    consentVersion: order.callConsent?.version || (options.allowMissingConsentOverride ? "admin_test" : undefined),
    consentedAt: order.callConsent?.consentedAt,
    attempts: existing?.attempts || 0,
    maxAttempts: config.maxAttempts,
    scheduledAt: ist.inCallingWindow ? nowMs : ist.nextWindowStartMs,
    lastCallId: existing?.lastCallId,
    lastOutcome: existing?.lastOutcome,
    lastSummary: existing?.lastSummary,
    humanHandoffRequired: existing?.humanHandoffRequired,
    assignedTo: existing?.assignedTo,
    nextFollowUpAt: existing?.nextFollowUpAt,
    staffNote: existing?.staffNote,
    createdAt: existing?.createdAt || nowMs,
    updatedAt: nowMs,
  };

  await activeStorage.set(`voice/queue/${qKey}`, item);

  let waOutreachSent = false;
  if (
    options.dispatchWhatsAppFirst &&
    item.status === "awaiting_wa_template"
  ) {
    const waRes = await startWhatsAppVoiceOutreachForItem(item, { nowMs }).catch(() => null);
    if (waRes?.item) {
      item = waRes.item;
      eligibilityReason = waRes.reason || eligibilityReason;
      waOutreachSent = Boolean(waRes.audioSent || waRes.templateSent || waRes.textSent);
    }
  }

  return {
    ok: true,
    queued:
      item.status === "queued" ||
      item.status === "awaiting_wa_template" ||
      item.status === "awaiting_wa_response",
    waOutreachSent,
    reason: eligibilityReason,
    item,
  };
}

function buildWhatsAppConfirmationMessage(order: HotDealsOrder): string {
  const lines = (order.items || [])
    .slice(0, 6)
    .map((it) => `• ${it.name || "Item"} × ${Number(it.qty) || 1} — ${formatApprovedInr((Number(it.price) || 0) * (Number(it.qty) || 1))}`)
    .join("\n");
  const total = formatApprovedInr(computeAuthoritativeOrderTotal(order));
  return (
    `✅ *Order Confirmed — YAGA HOT DEALS*\n\n` +
    `Hello ${order.customerName || "Customer"}, thank you for confirming your order!\n\n` +
    `Order ID: #${order.id.slice(0, 8)}\n` +
    `${lines ? lines + "\n\n" : ""}` +
    `Total: *${total}*\n` +
    `Delivery Address: ${order.customerAddress || "Recorded at checkout"}\n\n` +
    `Our team will pack and update you shortly. Reply here if you need any help!`
  );
}

/**
 * Applies a validated call outcome with strict event deduplication and
 * backend-owned order transitions. Never auto-cancels on declined/busy/unclear.
 */
export async function applyCallOutcome(input: {
  orderId: string;
  callId: string;
  eventId: string;
  provider: VoiceProviderId;
  providerCallId: string;
  outcome: VoiceCallScenario | "failed";
  summary: string;
  customerIntent?: string;
  durationSeconds?: number;
  transcript?: VoiceTranscriptEntry[];
  mode: VoiceCallLog["mode"];
  costAmount?: number;
  costCurrency?: "INR" | "CREDITS";
  nowMs?: number;
  sendWhatsApp?: boolean;
  whatsappDryRun?: boolean;
}): Promise<{
  ok: boolean;
  duplicate?: boolean;
  orderUpdated?: boolean;
  newOrderStatus?: string;
  queueItem?: VoiceQueueItem;
  callLog?: VoiceCallLog;
  reason?: string;
}> {
  if (!isValidOrderId(input.orderId)) {
    return { ok: false, reason: "invalid_order_id" };
  }

  const nowMs = input.nowMs ?? Date.now();
  const evKey = safeKey(input.eventId);
  const existingEv = await activeStorage.get<{ processedAt?: number }>(`voice/events/${evKey}`);
  if (existingEv) {
    return { ok: true, duplicate: true, reason: "duplicate_event" };
  }

  const payloadHash = crypto
    .createHash("sha256")
    .update(JSON.stringify({ orderId: input.orderId, outcome: input.outcome, eventId: input.eventId }))
    .digest("hex")
    .slice(0, 24);

  await activeStorage.set(`voice/events/${evKey}`, {
    eventId: input.eventId,
    orderId: input.orderId,
    outcome: input.outcome,
    payloadHash,
    processedAt: nowMs,
  });

  const [config, order, existingQueue] = await Promise.all([
    getVoiceConfig(),
    activeStorage.get<HotDealsOrder>(`orders/${input.orderId}`),
    activeStorage.get<VoiceQueueItem>(`voice/queue/${safeKey(input.orderId)}`),
  ]);

  const isLeadEntity = Boolean(existingQueue?.entityType === "lead" || (!order && existingQueue?.leadId));
  const leadId = existingQueue?.leadId || (input.orderId.startsWith("lead_") ? input.orderId.slice(5) : "");
  const leadRecord =
    isLeadEntity && leadId
      ? await activeStorage.get<Record<string, unknown>>(`leads/${safeKey(leadId)}`).catch(() => null)
      : null;

  if (!order && !existingQueue) {
    return { ok: false, reason: "order_not_found" };
  }

  const customerName = String(
    order?.customerName || existingQueue?.customerName || leadRecord?.name || "Customer"
  );
  const rawPhone =
    order?.customerPhone || existingQueue?.customerPhone || String(leadRecord?.mobile || "");
  const normalizedPhone = normalizeIndianPhone(rawPhone);
  const currentAttempts = (existingQueue?.attempts || 0) + 1;
  const maxAttempts = existingQueue?.maxAttempts || config.maxAttempts;
  const retryAt = nowMs + config.retryDelayMinutes * 60 * 1000;

  let nextQueueStatus: VoiceQueueStatus = existingQueue?.status || "queued";
  let nextMaxAttempts = maxAttempts;
  let scheduledCallbackAt: number | undefined;
  let scheduledCallbackLabel: string | undefined;

  if (input.outcome === "busy" || input.customerIntent === "customer_callback_scheduled") {
    const customerSpeech = (input.transcript || [])
      .filter((t) => t.speaker === "customer")
      .map((t) => t.text)
      .join(" ");
    const parsedCb = parseRequestedCallbackIstMs(
      customerSpeech.trim() || input.summary || "",
      nowMs,
      config.callingHoursIst
    );
    if (parsedCb) {
      scheduledCallbackAt = parsedCb.scheduledAtMs;
      scheduledCallbackLabel = parsedCb.labelIst;
    }
  }

  let humanHandoff = false;
  let orderUpdated = false;
  let newOrderStatus = String(order?.status || existingQueue?.orderStatusAtQueue || "new");
  let whatsappResult: WhatsAppSendResult | undefined;

  if (input.outcome === "confirmed") {
    if (order && newOrderStatus === "new") {
      const patched = await activeStorage.patch(`orders/${input.orderId}`, {
        status: "confirmed",
        confirmedBy: "ai_voice",
        confirmedAt: nowMs,
        updatedAt: nowMs,
      });
      if (patched) {
        orderUpdated = true;
        newOrderStatus = "confirmed";
      }
    } else if (isLeadEntity && leadId) {
      await activeStorage.patch(`leads/${safeKey(leadId)}`, {
        status: "converted",
        aiOutcome: "confirmed",
        aiSummary: input.summary,
        lastCallId: input.callId,
        ...(scheduledCallbackAt ? { nextFollowUpAt: scheduledCallbackAt } : {}),
        updatedAt: nowMs,
      });
      orderUpdated = true;
      newOrderStatus = "converted";
    }
    nextQueueStatus = "confirmed";

    const shouldSendWa =
      typeof input.sendWhatsApp === "boolean" ? input.sendWhatsApp : config.autoWhatsAppOnConfirm;
    if (shouldSendWa && normalizedPhone && order) {
      const dryRun =
        typeof input.whatsappDryRun === "boolean" ? input.whatsappDryRun : config.whatsappDryRun;
      try {
        whatsappResult = await activeStorage.sendWhatsAppText(
          normalizedPhone,
          buildWhatsAppConfirmationMessage(order),
          dryRun
        );
      } catch (err) {
        // Never reverse a confirmed order if WhatsApp fails.
        whatsappResult = {
          ok: false,
          reason: err instanceof Error ? err.message : "whatsapp_send_failed",
        };
      }
    }
  } else if (input.outcome === "busy") {
    if (scheduledCallbackAt) {
      nextQueueStatus = "callback_requested";
      nextMaxAttempts = Math.max(maxAttempts, currentAttempts + 1);
    } else if (currentAttempts < maxAttempts) {
      nextQueueStatus = "callback_requested";
    } else {
      nextQueueStatus = "human_follow_up";
      humanHandoff = true;
    }
  } else if (input.outcome === "no_answer") {
    if (currentAttempts < maxAttempts) {
      nextQueueStatus = "retry_eligible";
    } else {
      nextQueueStatus = "human_follow_up";
      humanHandoff = true;
    }
  } else if (input.outcome === "declined") {
    nextQueueStatus = "declined_review";
    humanHandoff = true;
  } else if (input.outcome === "human_handoff" || input.outcome === "unclear") {
    nextQueueStatus = "human_follow_up";
    humanHandoff = true;
  } else {
    nextQueueStatus = currentAttempts < maxAttempts ? "retry_eligible" : "failed";
    humanHandoff = nextQueueStatus === "failed";
  }

  // Sync non-confirmed outcomes cleanly back to RTDB leads/{leadId}
  if (isLeadEntity && leadId && input.outcome !== "confirmed") {
    const leadStatusMap: Record<string, string> = {
      human_handoff: "qualified_handoff",
      declined: "not_interested",
      busy: "callback_needed",
      no_answer: "callback_needed",
      unclear: "callback_needed",
      failed: "callback_needed",
    };
    await activeStorage
      .patch(`leads/${safeKey(leadId)}`, {
        status: leadStatusMap[input.outcome] || "callback_needed",
        aiOutcome: input.outcome,
        aiIntent: input.customerIntent,
        aiSummary: input.summary,
        lastCallId: input.callId,
        ...(scheduledCallbackAt ? { nextFollowUpAt: scheduledCallbackAt } : {}),
        updatedAt: nowMs,
      })
      .catch(() => false);
  }

  // Notify owner on WhatsApp when a qualified/high-intent lead converts or requests human handoff
  const ownerWaPhone = normalizeIndianPhone(process.env.OWNER_WHATSAPP_PHONE || "917406624874");
  const dryRunAlert =
    typeof input.whatsappDryRun === "boolean" ? input.whatsappDryRun : config.whatsappDryRun;
  if (
    ownerWaPhone &&
    !dryRunAlert &&
    (input.outcome === "human_handoff" || (isLeadEntity && input.outcome === "confirmed"))
  ) {
    const alertText =
      `🔔 *YAGA AI Voice ${input.outcome === "confirmed" ? "Lead Converted" : "Hot Lead Handoff"}*\n` +
      `• Customer: ${customerName} (${maskPhoneNumber(normalizedPhone || rawPhone)})\n` +
      `• Topic: ${existingQueue?.productSummary || "Enquiry"}\n` +
      `• Summary: ${input.summary.slice(0, 260)}`;
    await activeStorage.sendWhatsAppText(ownerWaPhone, alertText, false).catch(() => null);
  }

  // Server-side Meta CAPI conversion feedback loop (trains Meta Ads on verified Purchase & QualifiedLead events)
  const metaSender = activeStorage.sendMetaConversion || sendMetaServerConversion;
  if (input.outcome === "confirmed") {
    const purchaseTotal = Math.max(
      0,
      Number(existingQueue?.approvedOrderTotal || (order ? computeAuthoritativeOrderTotal(order) : 0) || 0)
    );
    await metaSender({
      eventName: "Purchase",
      eventId: `purchase_${input.orderId}`,
      value: purchaseTotal,
      currency: "INR",
      orderId: input.orderId,
      contentName: existingQueue?.productSummary || "YAGA Order",
      contentCategory: existingQueue?.leadType || (isLeadEntity ? "lead_conversion" : "hot_deals"),
      phone: normalizedPhone || undefined,
      externalId: leadId || input.orderId,
      fbp: existingQueue?.fbp || order?.fbp,
      fbc: existingQueue?.fbc || order?.fbc,
      ctwaClid: existingQueue?.ctwaClid,
      actionSource: existingQueue?.ctwaClid
        ? "business_messaging"
        : existingQueue?.fbp || existingQueue?.fbc
          ? "website"
          : "system_generated",
      dryRun: dryRunAlert,
    }).catch(() => null);
  } else if (isLeadEntity && input.outcome === "human_handoff" && leadId) {
    await metaSender({
      eventName: "Lead",
      eventId: `qualified_${leadId}`,
      value: Math.max(0, Number(existingQueue?.approvedOrderTotal || 0)),
      currency: "INR",
      contentName: existingQueue?.productSummary || "Qualified Lead",
      contentCategory: existingQueue?.leadType || "qualified_handoff",
      leadTier: existingQueue?.leadTier || "hot",
      leadScore: existingQueue?.leadScore,
      phone: normalizedPhone || undefined,
      externalId: leadId,
      fbp: existingQueue?.fbp,
      fbc: existingQueue?.fbc,
      ctwaClid: existingQueue?.ctwaClid,
      actionSource: existingQueue?.ctwaClid ? "business_messaging" : "system_generated",
      dryRun: dryRunAlert,
    }).catch(() => null);
  }

  const ist = computeIstTimeParts(nowMs);
  const callLog: VoiceCallLog = {
    callId: input.callId,
    queueId: input.orderId,
    orderId: input.orderId,
    provider: input.provider,
    providerCallId: input.providerCallId,
    phoneMasked: maskPhoneNumber(normalizedPhone || rawPhone),
    customerName,
    mode: input.mode,
    status: input.outcome === "failed" ? "failed" : "completed",
    outcome: input.outcome === "failed" ? undefined : input.outcome,
    durationSeconds: Math.max(0, Math.round(input.durationSeconds ?? 0)),
    summary: input.summary,
    customerIntent: input.customerIntent,
    humanHandoffRequired: humanHandoff,
    transcript: input.transcript || [],
    whatsappResult,
    costAmount:
      typeof input.costAmount === "number" && Number.isFinite(input.costAmount) && input.costAmount >= 0
        ? Math.round(input.costAmount * 100) / 100
        : 0,
    costCurrency: input.costCurrency || (input.provider === "bolna" ? "CREDITS" : "INR"),
    istDateKey: ist.dateKey,
    createdAt: nowMs,
    endedAt: nowMs,
  };

  const updatedQueue: VoiceQueueItem = {
    orderId: input.orderId,
    idempotencyKey: existingQueue?.idempotencyKey || `voice_order_confirm_${input.orderId}`,
    entityType: existingQueue?.entityType || (order ? "order" : "lead"),
    leadId: existingQueue?.leadId,
    leadType: existingQueue?.leadType,
    shopName: existingQueue?.shopName,
    leadSource: existingQueue?.leadSource,
    customerName,
    customerPhone: normalizedPhone || existingQueue?.customerPhone || "",
    phoneMasked: maskPhoneNumber(normalizedPhone || rawPhone),
    customerAddress: order?.customerAddress || existingQueue?.customerAddress,
    productSummary: existingQueue?.productSummary || (order ? summarizeOrderItems(order) : "YAGA Enquiry"),
    approvedOrderTotal:
      existingQueue?.approvedOrderTotal ?? (order ? computeAuthoritativeOrderTotal(order) : 0),
    orderStatusAtQueue: newOrderStatus,
    status: nextQueueStatus,
    eligibilityReason: scheduledCallbackLabel
      ? `callback_scheduled:${scheduledCallbackLabel}`
      : existingQueue?.eligibilityReason || "eligible",
    outreachStage: scheduledCallbackAt
      ? "call_promoted"
      : existingQueue?.outreachStage,
    assignedTo: existingQueue?.assignedTo,
    staffNote: existingQueue?.staffNote,
    nextFollowUpAt: scheduledCallbackAt || existingQueue?.nextFollowUpAt,
    consentStatus:
      existingQueue?.consentStatus || (order?.callConsent?.granted ? "granted" : "missing"),
    consentVersion: existingQueue?.consentVersion || order?.callConsent?.version,
    consentedAt: existingQueue?.consentedAt || order?.callConsent?.consentedAt,
    attempts: currentAttempts,
    maxAttempts: nextMaxAttempts,
    scheduledAt: scheduledCallbackAt
      ? scheduledCallbackAt
      : nextQueueStatus === "retry_eligible" || nextQueueStatus === "callback_requested"
        ? retryAt
        : existingQueue?.scheduledAt || nowMs,
    lastCallId: input.callId,
    lastOutcome: input.outcome === "failed" ? existingQueue?.lastOutcome : input.outcome,
    lastSummary: input.summary,
    lastError: input.outcome === "failed" ? input.summary : undefined,
    humanHandoffRequired: humanHandoff,
    resolvedByHuman: false,
    createdAt: existingQueue?.createdAt || nowMs,
    updatedAt: nowMs,
  };

  await Promise.all([
    activeStorage.set(`voice/logs/${safeKey(input.callId)}`, callLog),
    activeStorage.set(`voice/queue/${safeKey(input.orderId)}`, updatedQueue),
  ]);

  return {
    ok: true,
    orderUpdated,
    newOrderStatus,
    queueItem: updatedQueue,
    callLog,
  };
}

export async function listVoiceLogs(): Promise<VoiceCallLog[]> {
  const map = await activeStorage.get<Record<string, VoiceCallLog | null>>("voice/logs");
  return Object.values(map || {})
    .filter((x): x is VoiceCallLog => Boolean(x && x.callId))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function listVoiceQueue(): Promise<VoiceQueueItem[]> {
  const map = await activeStorage.get<Record<string, VoiceQueueItem | null>>("voice/queue");
  return Object.values(map || {})
    .filter((x): x is VoiceQueueItem => Boolean(x && x.orderId))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function countCallsToday(nowMs = Date.now()): Promise<number> {
  const { dateKey } = computeIstTimeParts(nowMs);
  const logs = await listVoiceLogs();
  return logs.filter((l) => l.istDateKey === dateKey).length;
}

/**
 * Runs a single 1-click ₹0 MockVoiceProvider call simulation against a real
 * RTDB order and pushes it through the full backend outcome/state pipeline.
 */
export async function simulateMockCallForOrder(
  orderId: string,
  options: {
    scenario?: VoiceCallScenario;
    sendWhatsApp?: boolean;
    whatsappDryRun?: boolean;
    nowMs?: number;
    mode?: VoiceCallLog["mode"];
  } = {}
) {
  const nowMs = options.nowMs ?? Date.now();
  const enqueue = await enqueueOrderForVoiceCall(orderId, {
    nowMs,
    allowMissingConsentOverride: true,
    allowExistingOrderStatus: true,
    forceRequeue: true,
  });

  if (!enqueue.ok || !enqueue.item) {
    return { ok: false, reason: enqueue.reason };
  }

  const qItem = enqueue.item;
  if (!qItem.customerPhone) {
    return { ok: false, reason: "invalid_phone" };
  }

  const callId = `vc_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const provider = getVoiceProvider("mock");
  const providerResult = await provider.createOutboundCall({
    callId,
    orderId,
    orderReference: `#${orderId.slice(0, 8)}`,
    customerName: qItem.customerName,
    customerPhone: qItem.customerPhone,
    phoneMasked: qItem.phoneMasked,
    customerAddress: qItem.customerAddress,
    productSummary: qItem.productSummary,
    approvedOrderTotal: qItem.approvedOrderTotal,
    currency: "INR",
    scenario: options.scenario || "confirmed",
  });

  if (providerResult.status === "failed") {
    return applyCallOutcome({
      orderId,
      callId,
      eventId: `ev_${callId}`,
      provider: "mock",
      providerCallId: providerResult.providerCallId,
      outcome: "failed",
      summary: providerResult.error || "Mock call failed",
      mode: options.mode || "simulator",
      nowMs,
    });
  }

  return applyCallOutcome({
    orderId,
    callId,
    eventId: `ev_${callId}`,
    provider: "mock",
    providerCallId: providerResult.providerCallId,
    outcome: providerResult.simulatedOutcome || options.scenario || "confirmed",
    summary: providerResult.summary || "Simulated Tamil call completed",
    customerIntent: providerResult.customerIntent,
    durationSeconds: providerResult.durationSeconds,
    transcript: providerResult.transcript,
    mode: options.mode || "simulator",
    nowMs,
    sendWhatsApp: options.sendWhatsApp,
    whatsappDryRun: options.whatsappDryRun,
  });
}

export async function resolveOrderContextByProviderCallId(
  providerCallId: string
): Promise<{ orderId: string; callId: string; provider: VoiceProviderId } | null> {
  const clean = String(providerCallId || "").trim();
  if (!clean) return null;
  return activeStorage.get<{ orderId: string; callId: string; provider: VoiceProviderId }>(
    `voice/calls/${safeKey(clean)}`
  );
}

/**
 * Places a real outbound mobile call through an enabled Stage B trial telephony
 * provider (`bolna` 2-way Tamil AI or `exotel` IVR + Chirp 3 HD). Always guarded
 * off unless `VOICE_CALLS_ENABLED === "true"`.
 */
export async function dispatchRealMobileVoiceCall(
  orderId: string,
  options: {
    provider?: VoiceProviderId;
    overridePhone?: string;
    allowMissingConsentOverride?: boolean;
    nowMs?: number;
    mode?: VoiceCallLog["mode"];
  } = {}
): Promise<{
  ok: boolean;
  provider?: VoiceProviderId;
  providerCallId?: string;
  phoneMasked?: string;
  reason?: string;
  callLog?: VoiceCallLog;
}> {
  if (!isValidOrderId(orderId)) {
    return { ok: false, reason: "invalid_order_id" };
  }

  const config = await getVoiceConfig();
  const chosenProvider: VoiceProviderId =
    options.provider && options.provider !== "mock"
      ? options.provider
      : config.provider !== "mock"
      ? config.provider
      : "bolna";

  if (process.env.VOICE_CALLS_ENABLED !== "true") {
    return {
      ok: false,
      provider: chosenProvider,
      reason: 'Real outbound calls are locked off (set VOICE_CALLS_ENABLED="true" in Vercel).',
    };
  }

  const existingQueue = await activeStorage.get<VoiceQueueItem>(
    `voice/queue/${safeKey(orderId)}`
  );
  let qItem: VoiceQueueItem | undefined;
  if (existingQueue?.entityType === "lead") {
    qItem = existingQueue;
  } else {
    const enqueue = await enqueueOrderForVoiceCall(orderId, {
      nowMs: options.nowMs,
      allowMissingConsentOverride: options.allowMissingConsentOverride ?? true,
      allowExistingOrderStatus: true,
      forceRequeue: true,
    });
    if (!enqueue.ok || !enqueue.item) {
      return { ok: false, provider: chosenProvider, reason: enqueue.reason || "enqueue_failed" };
    }
    qItem = enqueue.item;
  }
  const targetPhone = normalizeIndianPhone(options.overridePhone || qItem.customerPhone);
  if (!targetPhone) {
    return { ok: false, provider: chosenProvider, reason: "invalid_phone" };
  }
  const masked = maskPhoneNumber(targetPhone);
  const nowMs = options.nowMs ?? Date.now();
  const callId = `vc_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;

  const memory = await buildCustomerVoiceMemory({
    phone: targetPhone,
    currentOrderId: orderId,
    address: qItem.customerAddress,
  }).catch(() => ({
    historySummary: "Checkout customer",
    deliveryEtaSummary: estimateIndiaDeliveryEta(qItem.customerAddress).etaWindow,
  }));

  const provider = getVoiceProvider(chosenProvider);
  const res = await provider.createOutboundCall({
    callId,
    orderId,
    orderReference: `#${orderId.slice(0, 8)}`,
    customerName: qItem.customerName,
    customerPhone: targetPhone,
    phoneMasked: masked,
    customerAddress: qItem.customerAddress,
    customerHistorySummary: memory.historySummary,
    deliveryEtaSummary: memory.deliveryEtaSummary,
    leadType: qItem.leadType,
    shopName: qItem.shopName,
    leadSource: qItem.leadSource,
    productSummary: qItem.productSummary,
    approvedOrderTotal: qItem.approvedOrderTotal,
    currency: "INR",
  });

  if (res.status === "failed") {
    const failedOutcome = await applyCallOutcome({
      orderId,
      callId,
      eventId: `ev_${callId}`,
      provider: chosenProvider,
      providerCallId: res.providerCallId,
      outcome: "failed",
      summary: res.error || "Outbound mobile call failed to start",
      mode: options.mode || "simulator",
      nowMs,
    });
    return {
      ok: false,
      provider: chosenProvider,
      reason: res.error || "Outbound call failed",
      callLog: failedOutcome.callLog,
    };
  }

  const { dateKey } = computeIstTimeParts(nowMs);
  const initialLog: VoiceCallLog = {
    callId,
    queueId: qItem.idempotencyKey,
    orderId,
    provider: chosenProvider,
    providerCallId: res.providerCallId,
    phoneMasked: masked,
    customerName: qItem.customerName,
    mode: options.mode || "simulator",
    status: "initiated",
    durationSeconds: 0,
    summary: res.summary || `Outbound call initiated via ${chosenProvider}`,
    customerIntent: res.customerIntent || "awaiting_webhook",
    humanHandoffRequired: false,
    transcript: [],
    costAmount: 0,
    costCurrency: "INR",
    istDateKey: dateKey,
    createdAt: nowMs,
    endedAt: nowMs,
  };

  await Promise.all([
    activeStorage.set(`voice/logs/${safeKey(callId)}`, initialLog),
    activeStorage.set(`voice/calls/${safeKey(res.providerCallId)}`, {
      orderId,
      callId,
      provider: chosenProvider,
      createdAt: nowMs,
    }),
    activeStorage.patch(`voice/queue/${safeKey(orderId)}`, {
      status: "calling",
      attempts: (qItem.attempts || 0) + 1,
      lastCallId: callId,
      lastSummary: initialLog.summary,
      updatedAt: nowMs,
    }),
  ]);

  return {
    ok: true,
    provider: chosenProvider,
    providerCallId: res.providerCallId,
    phoneMasked: masked,
    callLog: initialLog,
  };
}

/**
 * Uses Gemini (with 4.5s timeout) to answer open-ended Tamil/Tanglish order
 * questions when deterministic keyword matching did not hit a known FAQ/intent.
 */
const VOICE_CATALOG_ENQUIRY_RE =
  /(vera|other|another|more|all|list|catalog|site|website|store|shop|showroom|sendurai|ariyalur|dindigul|company|about|divis|wholesale|bulk|dealer|resell|moq|digital|nexus|reel|video|ads|seo|marketing|mobile|phone|smartphone|earbud|airpod|tws|neckband|headset|watch|smartwatch|charger|adapter|cable|power\s*bank|speaker|lamp|light|led|bulb|torch|frame|photo|showpiece|gift|jewel|necklace|bangle|chain|ring|combo|bundle|kit|discount|offer|less|kammi|reduce|cheap|quality|original|warranty|guarantee|apple|samsung|vivo|oppo|realme|redmi|boat|noise|oneplus|வேற|மத்த|என்னென்ன|பொருள்|பொருட்கள்|பட்டியல்|இருக்கா|கிடைக்குமா|விலை|ரேட்|தள்ளுபடி|கம்மி|மொத்த|ஹோல்சேல்|வெப்சைட்|ரீல்ஸ்|ஆட்ஸ்|மொபைல்|நகை|கடை|எங்க|குவாலிட்டி|வாரண்டி|காம்போ)/i;

const ORDER_ONLY_QUERY_RE =
  /^(my\s+order|order\s+details|what\s+did\s+i\s+order|total\s+amount|order\s+amount|என்\s*ஆர்டர்|ஆர்டர்\s*விவரம்|மொத்த\s*விலை|எவ்வளவு\s*ஆச்சு)\??$/i;

function shouldUseWholeSiteVoiceIntelligence(
  customerText: string,
  deterministicOutcome: string,
  deterministicIntent?: string
): boolean {
  const clean = customerText.trim();
  if (!clean) return false;
  if (
    deterministicIntent === "objection_price" ||
    deterministicIntent === "objection_trust" ||
    deterministicIntent === "objection_hesitation"
  ) {
    return true;
  }
  if (
    deterministicOutcome === "clarify" ||
    deterministicOutcome === "unclear" ||
    deterministicOutcome === "faq_order_details"
  ) {
    return true;
  }
  const hasQuestionOrCatalogToken =
    clean.includes("?") || VOICE_CATALOG_ENQUIRY_RE.test(clean);
  if (deterministicOutcome === "confirmed" && !hasQuestionOrCatalogToken) {
    return false;
  }
  if (
    (deterministicOutcome === "declined" ||
      deterministicOutcome === "busy" ||
      deterministicOutcome === "human_handoff") &&
    !VOICE_CATALOG_ENQUIRY_RE.test(clean)
  ) {
    return false;
  }
  return VOICE_CATALOG_ENQUIRY_RE.test(clean);
}

function clipWaButtonTitle(title: string): string {
  const clean = title.trim();
  return clean.length <= 20 ? clean : clean.slice(0, 20).trim();
}

function buildVoiceMultipleChoiceButtons(input: {
  intent?: string;
  topic?: string;
  featuredProduct?: VoiceCatalogProductSummary | null;
  freeDeliveryAddon?: VoiceCatalogProductSummary | null;
  approvedOrderTotal?: number;
}): WhatsAppReplyButton[] {
  const totalInr = Math.round(Number(input.approvedOrderTotal || 0));
  const confirmTitle = clipWaButtonTitle(
    totalInr > 0 ? `✅ Confirm ₹${totalInr}` : "✅ Confirm Order"
  );

  if (input.topic === "wholesale" || input.intent?.startsWith("catalog_wholesale")) {
    return [
      { id: "wv_ws_catalog", title: clipWaButtonTitle("🏭 Mobiles Bulk") },
      { id: "wv_staff", title: clipWaButtonTitle("📞 Dealer Callback") },
      { id: "wv_confirm", title: confirmTitle },
    ];
  }

  if (input.topic === "digital" || input.intent === "catalog_digital_nexus") {
    return [
      { id: "wv_dig_reel", title: clipWaButtonTitle("🎬 AI Reel ₹499") },
      { id: "wv_dig_web", title: clipWaButtonTitle("🌐 Website ₹6,999") },
      { id: "wv_confirm", title: confirmTitle },
    ];
  }

  if (
    input.intent === "objection_hesitation" ||
    input.intent === "objection_price" ||
    input.intent === "objection_trust" ||
    input.intent === "negotiation_value"
  ) {
    const addon = input.freeDeliveryAddon;
    return [
      addon
        ? {
            id: `wv_add:${addon.id.slice(0, 48)}`,
            title: clipWaButtonTitle(`➕ FreeShip ₹${addon.priceInr}`),
          }
        : { id: "wv_price_help", title: clipWaButtonTitle("💰 Best Offer Info") },
      {
        id: input.featuredProduct?.id
          ? `wv_photo:${input.featuredProduct.id.slice(0, 48)}`
          : "wv_photo_order",
        title: clipWaButtonTitle("📸 See Real Photo"),
      },
      { id: "wv_confirm", title: confirmTitle },
    ];
  }

  if (input.featuredProduct && input.intent === "catalog_product_match") {
    const fp = input.featuredProduct;
    const effPrice = Math.round(fp.wholesalePriceInr || fp.priceInr || 0);
    return [
      {
        id: `wv_add:${fp.id.slice(0, 48)}`,
        title: clipWaButtonTitle(effPrice > 0 ? `➕ Add ₹${effPrice}` : "➕ Add to Order"),
      },
      {
        id: `wv_photo:${fp.id.slice(0, 48)}`,
        title: clipWaButtonTitle("📸 See Photo"),
      },
      { id: "wv_confirm", title: confirmTitle },
    ];
  }

  if (input.freeDeliveryAddon && totalInr > 0 && totalInr < 499) {
    const addon = input.freeDeliveryAddon;
    return [
      {
        id: `wv_add:${addon.id.slice(0, 48)}`,
        title: clipWaButtonTitle(`➕ FreeShip ₹${addon.priceInr}`),
      },
      { id: "wv_other", title: clipWaButtonTitle("🛍️ Other Products") },
      { id: "wv_confirm", title: confirmTitle },
    ];
  }

  return [
    { id: "wv_confirm", title: confirmTitle },
    { id: "wv_other", title: clipWaButtonTitle("🛍️ Other Products") },
    { id: "wv_cod", title: clipWaButtonTitle("💵 COD & Delivery") },
  ];
}

function summarizeSiteCategoriesTamil(
  knowledge: WholeSiteKnowledge | null,
  catalogResult: VoiceCatalogToolResult | null
): string {
  const cats = (
    catalogResult?.categoriesAvailable?.length
      ? catalogResult.categoriesAvailable
      : (knowledge?.hotDealsCategories || []).map((c) => c.name)
  )
    .filter(Boolean)
    .slice(0, 5);
  return cats.length > 0 ? cats.join(", ") : "Smart Gadgets, LED Decor, Mobiles, Fashion Jewellery";
}

function buildCatalogAwareFallbackTamilReply(input: {
  customerText: string;
  orderCtx: TamilReplyOrderContext;
  catalogResult: VoiceCatalogToolResult | null;
  knowledge: WholeSiteKnowledge | null;
  deterministicIntent?: string;
}): { intent: string; replyTamil: string } {
  const { customerText, orderCtx, catalogResult, knowledge, deterministicIntent } = input;
  const orderSummary = orderCtx.productSummary || "உங்கள் ஆர்டர்";
  const totalInr = Math.round(Number(orderCtx.approvedOrderTotal || 0));
  const freeGap = totalInr > 0 && totalInr < 499 ? 499 - totalInr : 0;
  const addon = catalogResult?.freeDeliveryAddons?.[0];
  const upsellLine =
    freeGap > 0
      ? addon
        ? ` ₹60 டெலிவரி சார்ஜ் மிச்சம் பண்ண, நம்மலிட்ட ₹${addon.priceInr}-க்கு ${addon.name} இருக்கு — அதைச் சேர்த்தாலே ₹499 தாண்டி Free Delivery கிடைக்குங்க!`
        : ` இன்னொரு ₹${freeGap}+ சின்ன பொருள் அல்லது Combo சேர்த்தா ₹499 தாண்டி Free Delivery கிடைக்குங்க!`
      : " இது ₹499-க்கு மேல இருக்குறதால Free Delivery + 100% கைல வாங்கி பணம் தர்ற COD வசதியும் உண்டுங்க!";

  const topic = catalogResult?.topic || "product";
  const products = catalogResult?.products || [];
  const catListText = summarizeSiteCategoriesTamil(knowledge, catalogResult);
  const { honorific } = resolveCustomerHonorificTamil(orderCtx.customerName, customerText);
  const politeCall = honorific ? ` ${honorific}` : "";

  if (deterministicIntent === "objection_hesitation") {
    return {
      intent: "objection_hesitation",
      replyTamil:
        `பரவாயில்லைங்க${politeCall}, கொஞ்சம் கூட அவசரமில்லைங்க! விலை பத்தியா, பொருள் போட்டோ பாக்கணுமா, இல்ல டெலிவரி எப்ப வருமான்னு சின்ன டவுட்டா? கீழ இருக்குற ஆப்ஷன்ல தட்டுங்க — உடனே உதவி பண்றேங்க.`,
    };
  }

  if (deterministicIntent === "objection_trust") {
    return {
      intent: "objection_trust",
      replyTamil:
        `கொஞ்சம் கூட பயப்பட வேண்டாங்க! நம்ம செந்துறை நேரடி ஷோரூம்ல இருந்து பக்காவா குவாலிட்டி செக் பண்ணி அனுப்புறோம் — வீட்டுல பார்சல் கைக்கு வந்ததும் பணம் கொடுத்தா போதும், 3-நாள் ஃப்ரீ ரீப்ளேஸ்மென்ட்டும் உண்டுங்க. இப்போவே ரியல் போட்டோ அனுப்பட்டுமா, இல்ல Confirm பண்ணலாமா?`,
    };
  }

  if (topic === "digital") {
    const pkgText = (catalogResult?.digitalPackages || [])
      .slice(0, 4)
      .map((p) => `${p.name} (${p.price})`)
      .join(", ");
    return {
      intent: "catalog_digital_nexus",
      replyTamil:
        `கண்டிப்பாங்க! நம்ம YAGA DIGITAL NEXUS-ல ${pkgText || "AI Promo Reels ₹499, Business Website ₹6,999, E-commerce Store ₹14,999"} மற்றும் Meta/Google Ads சர்வீஸ் பண்றோம். ` +
        `உங்க பிசினஸுக்கு எது வேணும்? கூடவே உங்க ${orderSummary} ஆர்டரையும் Confirm பண்ணலாமா?`,
    };
  }

  if (topic === "wholesale") {
    const wsTop = products
      .filter((p) => p.division === "wholesale" || (p.wholesalePriceInr || 0) > 0)
      .slice(0, 3);
    const wsCats = (catalogResult?.wholesaleCategories || []).slice(0, 6).join(", ");
    if (wsTop.length > 0) {
      const wsLine = wsTop
        .map(
          (p) =>
            `${p.name} (₹${p.wholesalePriceInr || p.priceInr}${p.moq ? `, MOQ ${p.moq}` : ""})`
        )
        .join("; ");
      if (catalogResult?.exactMatch) {
        return {
          intent: "catalog_wholesale",
          replyTamil:
            `ஆமாங்க${politeCall}! YAGA MOBILES Wholesale-ல ${wsLine} சிறப்பு மொத்த விலையில் இருக்குங்க${wsCats ? ` (வகைகள்: ${wsCats})` : ""}. ` +
            `எத்தனை பீஸ் வேணும் சொல்லுங்க, ஓனர் கிட்ட பெஸ்ட் டீலர் ரேட் பேச வைக்கவா? இல்ல உங்க ${orderSummary} ஆர்டரை முதல்ல Confirm பண்ணலாமா?`,
        };
      }
      return {
        intent: "catalog_wholesale_similar",
        replyTamil:
          `நீங்க கேட்ட '${customerText.slice(0, 40)}' மாடல் இப்போ ஹோல்சேல்ல நேரடி ஸ்டாக்ல இல்லைங்க; ஆனா இதே மாதிரி YAGA Wholesale-ல ${wsLine} மொத்த விலையில் இருக்குங்க${wsCats ? ` (${wsCats})` : ""}. ` +
          `இதைப் பார்க்கலாமா, இல்ல உங்க ${orderSummary} ஆர்டரை Confirm பண்ணலாமா?`,
      };
    }
    return {
      intent: "catalog_wholesale",
      replyTamil:
        `கண்டிப்பாங்க! YAGA MOBILES Wholesale-ல ${wsCats || "Chargers, Data Cables, Neckbands, Earbuds, Keypad Phones, Batteries, Power Banks"} எல்லாம் MOQ மொத்த விலையில் தமிழ்நாடு முழுவதும் அனுப்புறோங்க. ` +
        `என்ன பொருள் எத்தனை பீஸ் வேணும்னு சொல்லுங்க, இல்ல உங்க ${orderSummary} ஆர்டரை Confirm பண்ணலாமா?`,
    };
  }

  if (topic === "bundles") {
    const kitText = (catalogResult?.bundleKits || [])
      .map((k) => `${k.name} ₹${k.priceInr} (MRP ₹${k.originalPriceInr})`)
      .join(", ");
    return {
      intent: "catalog_bundles",
      replyTamil:
        `சூப்பர் சாய்ஸ்! நம்மலிட்ட ${kitText} காம்போ பேக் இருக்கு — எல்லாமே ₹499 Free Delivery + MRP-யை விட பெரிய சேமிப்பு! ` +
        `இதுல எது வேணும், இல்ல உங்க ${orderSummary} ஆர்டரை COD-ல அனுப்பட்டா?`,
    };
  }

  if (topic === "company") {
    return {
      intent: "catalog_company_info",
      replyTamil:
        `நம்ம YAGA GROUP செந்துறை (அரியலூர் மாவட்டம்) நேரடி ஷோரூம்ல இருந்து 4 பிரிவுகளா இயங்குது: YAGA'S MART Hot Deals, YAGA MOBILES, YAGA GOLD & FASHION நகைகள், மற்றும் YAGA DIGITAL NEXUS! ` +
        `100% கைல பொருள் வாங்கி பணம் தர்ற COD, 3-நாள் ரிட்டர்ன் & 1-வருட பிராண்ட் வாரண்டி உண்டு. ${orderSummary} ஆர்டரை Confirm பண்ணலாமா?`,
    };
  }

  if (
    deterministicIntent === "objection_price" ||
    /(discount|less|kammi|reduce|bargain|expensive|costly|athigam|தள்ளுபடி|கம்மி|குறை|அதிகம்)/i.test(
      customerText
    )
  ) {
    const matched = products[0];
    const dealNote = matched?.savingsInr
      ? `${matched.name} ஏற்கனவே MRP ₹${matched.mrpInr}-ல இருந்து ₹${matched.savingsInr} தள்ளுபடி போய் Offer ₹${matched.priceInr}-ல இருக்குங்க!`
      : `நம்ம ஹாட் டீல் விலை ஏற்கனவே MRP-யை விட மிகக் குறைவான நேரடி ஆஃபர் ரேட்ல தான் இருக்குங்க!`;
    return {
      intent: "objection_price",
      replyTamil:
        `நல்ல கேள்விங்க! ${dealNote}${upsellLine} ` +
        `100% zero-risk COD-ல இப்போவே கன்ஃபார்ம் பண்ணலாமா, இல்ல Free-Ship ஆப்ஷன் பார்க்கலாமா?`,
    };
  }

  if (ORDER_ONLY_QUERY_RE.test(customerText.trim())) {
    const eta = catalogResult?.deliveryEta?.etaWindow || "2–4 நாட்களில்";
    return {
      intent: "order_details_upsell",
      replyTamil:
        `உங்க ஆர்டர் ${orderSummary}, மொத்தத் தொகை ₹${totalInr} (100% COD, டெலிவரி ${eta}).${upsellLine} ` +
        `இதை இப்பவே Confirm பண்ணலாமா, இல்ல வேற பொருள் பார்க்கணுமா?`,
    };
  }

  if (products.length > 0) {
    const topProducts = products.slice(0, 2);
    const itemsText = topProducts
      .map((p) => {
        const displayName = p.nameTamil || p.name;
        const effectivePrice = p.wholesalePriceInr || p.priceInr;
        const saveText =
          p.savingsInr && p.mrpInr
            ? ` (MRP ₹${p.mrpInr}, ₹${p.savingsInr} மிச்சம்!)`
            : "";
        return `${displayName} — Offer ₹${effectivePrice}${saveText}`;
      })
      .join("; ");
    const guideTip = catalogResult?.buyingGuide?.guidance
      ? ` (${catalogResult.buyingGuide.guidance.slice(0, 95)})`
      : "";
    if (!catalogResult?.exactMatch) {
      return {
        intent: "catalog_product_similar",
        replyTamil:
          `நீங்க கேட்ட '${customerText.slice(0, 42)}' மாடல் இப்போதைக்கு நேரடி ஸ்டாக்ல இல்லைங்க; ஆனா அதுக்குப் பதிலா இதே மாதிரி நம்ம YAGA-ல ${itemsText} பக்காவா இருக்குங்க.${upsellLine} ` +
          `இதுல எதுனா சேர்த்து பார்க்கலாமா, இல்ல உங்க ${orderSummary} ஆர்டரை Confirm பண்ணலாமா?`,
      };
    }
    return {
      intent: "catalog_product_match",
      replyTamil:
        `ஆமாங்க${politeCall}! நம்ம YAGA-ல ${itemsText} பக்காவா ஸ்டாக்ல இருக்குங்க${guideTip}.${upsellLine} ` +
        `இதையும் சேர்த்து ஆர்டர் பண்ணிக்கலாமா, இல்ல ${orderSummary} ஆர்டரை Confirm பண்ணலாமா?`,
    };
  }

  return {
    intent: "catalog_overview",
    replyTamil:
      `நீங்க கேட்ட "${customerText.slice(0, 45)}" பத்தி செக் பண்ணேங்க — நம்ம YAGA GROUP-ல 4 பிரிவுகளா பொருட்கள் & சர்வீஸ் இருக்கு: YAGA'S MART (${catListText}), YAGA MOBILES, YAGA Gold & Fashion நகைகள், YAGA Wholesale, மற்றும் YAGA Digital Nexus (Reels ₹499 / Website ₹6,999)! ` +
      `எல்லாமே 100% COD + 3-நாள் ரிட்டர்ன் வசதி உண்டு. எந்த பொருள்/மாடல் வேணும்னு சொல்லுங்க, இல்ல ${orderSummary} ஆர்டரை Confirm பண்ணலாமா?`,
  };
}

async function resolveOpenTamilReplyWithGemini(
  customerText: string,
  orderCtx: TamilReplyOrderContext,
  turnNumber: number,
  transcriptSoFar: VoiceTranscriptEntry[],
  catalogResult: VoiceCatalogToolResult | null,
  masterKnowledgeDoc: string,
  deterministicIntent?: string
): Promise<TamilReplyClassification | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || activeStorage !== defaultStorage || !customerText.trim()) return null;

  const recentHistory = transcriptSoFar
    .slice(-6)
    .map((t) => `${t.speaker === "customer" ? "Customer" : "YAGA AI"}: ${t.text}`)
    .join("\n");

  const matchedProductsText = (catalogResult?.products || [])
    .slice(0, 5)
    .map((p) => {
      const save = p.savingsInr ? `, MRP Rs.${p.mrpInr}, Save Rs.${p.savingsInr}` : "";
      const moq = p.moq ? `, MOQ ${p.moq}` : "";
      const slabs = p.wholesaleTiers?.length
        ? `, Slabs: ${p.wholesaleTiers.map((t) => `${t.minQty}+=Rs.${t.price}`).join("/")}`
        : "";
      const stock = p.stockQty !== undefined ? `, Stock:${p.stockQty}` : "";
      const desc = p.description ? ` — ${p.description.slice(0, 110)}` : "";
      return `• ${p.name} [${p.division}/${p.category}]: Rs.${p.priceInr}${save}${moq}${slabs}${stock}${desc}`;
    })
    .join("\n");

  const addon = catalogResult?.freeDeliveryAddons?.[0];
  const addonPitch = addon
    ? `Suggested ₹499 Free-Delivery Add-on (pitch by exact name & price): ${addon.name} at Rs.${addon.priceInr}`
    : "";

  const objectionPlaybook =
    deterministicIntent === "objection_price"
      ? "BUYER OBJECTION DETECTED = PRICE TOO HIGH / DISCOUNT REQUEST: Reassure warmly using exact MRP savings, highlight ₹0 advance COD, and pitch the ₹60 shipping waiver via adding a low-cost item/combo above ₹499."
      : deterministicIntent === "objection_trust"
      ? "BUYER OBJECTION DETECTED = TRUST / QUALITY / PHOTO DOUBT: Use Feel-Felt-Found empathy + Sendurai direct showroom + pay only after parcel reaches hand + 3-day replacement, and mention you're sending the real photo."
      : deterministicIntent === "objection_hesitation"
      ? "BUYER OBJECTION DETECTED = THINKING / HESITATION: Stay warm and non-pushy (intent='question'). Ask which small detail is holding them back (Price, Photo, or Delivery speed) and invite them to tap one of the quick-choice buttons below."
      : "";

  const resolvedHonorific = resolveCustomerHonorificTamil(
    orderCtx.customerName,
    `${customerText} ${recentHistory}`
  );
  const honorificInstruction = resolvedHonorific.honorific
    ? `MUST address this customer respectfully as "${resolvedHonorific.honorific}" (${resolvedHonorific.honorificEn}) — NEVER use "சார்/மேடம்".`
    : `Infer whether customer is male ("சார்") or female ("மேடம்") from their name (${orderCtx.customerName || "Customer"}) or context; if truly unclear use polite "-ங்க" endings and NEVER say "சார்/மேடம்" together.`;

  const prompt = [
    buildYagaSalesSystemPrompt(),
    "",
    "CURRENT WHATSAPP VOICE / PHONE SESSION CONTEXT:",
    `- Customer Name & Honorific Rule: Name=${orderCtx.customerName || "Customer"} | ${honorificInstruction}`,
    `- Active Order/Enquiry: Product(s)=${orderCtx.productSummary || "Enquiry"}, Current Total=${formatApprovedInr(orderCtx.approvedOrderTotal || 0)}, Saved Address=${orderCtx.customerAddress || "Saved"}`,
    `- Delivery Estimate for this customer: ${catalogResult?.deliveryEta?.etaWindow || "2-4 working days"}`,
    `- Upsell Hint: ${catalogResult?.upsellHint || "Free delivery above Rs.499"}`,
    addonPitch ? `- ${addonPitch}` : "",
    objectionPlaybook ? `- ${objectionPlaybook}` : "",
    `- Exact Website Link for this topic (will be appended below audio by backend — DO NOT paste raw URLs in spoken Tamil): ${catalogResult?.exactWebsiteUrl || "https://yagagroup.vercel.app/yaga-hot-deals"}`,
    `- Negotiation Hint: ${catalogResult?.negotiationTip || "Highlight MRP savings & 100% COD"}`,
    `- Match Status: ${catalogResult?.exactMatch ? "EXACT MATCH FOUND" : (catalogResult?.products?.length || 0) > 0 ? "NO EXACT MATCH — SIMILAR ITEMS ONLY (state clearly exact item isn't in stock, then suggest closest similar items)" : "NO EXACT MATCH FOUND — suggest real categories / wholesale / dealer callback"}`,
    catalogResult?.wholesaleCategories?.length ? `- Available Mobile Wholesale Categories: ${catalogResult.wholesaleCategories.join(", ")}` : "",
    matchedProductsText ? `- Top Catalog Items for Customer Query:\n${matchedProductsText}` : "",
    catalogResult?.buyingGuide ? `- Buying Guide Tip: ${catalogResult.buyingGuide.guidance}` : "",
    catalogResult?.ownerRules?.length ? `- Owner Rules:\n${catalogResult.ownerRules.join("\n")}` : "",
    "",
    "VERIFIED WHOLE-SITE YAGA KNOWLEDGE (HOT DEALS, MOBILES, JEWELLERY, WHOLESALE, BUNDLES, DIGITAL NEXUS):",
    masterKnowledgeDoc.slice(0, 7800),
    "",
    recentHistory ? `CONVERSATION SO FAR:\n${recentHistory}\n` : "",
    `CUSTOMER JUST SAID (Turn ${turnNumber}): "${customerText.replace(/"/g, "'")}"`,
    "",
    "OUTPUT INSTRUCTIONS:",
    'Return ONLY valid JSON: { "intent": "question" | "confirmed" | "declined" | "busy" | "human_handoff" | "unclear", "replyTamil": "spoken Tamil reply" }.',
    "CRITICAL RULES:",
    "- ANSWER EXACTLY WHAT THE CUSTOMER ASKED FOR. Do NOT waste sentences listing all 4 divisions when answering a focused question/objection. Never substitute a different product silently as if it were the product they asked.",
    "- USE PERSUASIVE L.A.E.C. CONVINCING SKILLS: Empathy -> Exact Value/Savings (MRP difference, 0-advance COD, 3-day replacement, Sendurai showroom, or exact ₹499 Free-Delivery add-on item) -> End with a crisp 2-option Alternative Choice Close (never a dry yes/no).",
    "- Tell customer they can tap any quick-choice button below to add the item, view photo, or confirm COD.",
    "- Speak in authentic, warm, friendly Tamil Nadu native spoken dialect (இயல்பான தமிழ்நாட்டு பேச்சுத் தமிழ் — using warm endings like -ங்க, 'கண்டிப்பாங்க', 'பக்காவா இருக்குங்க', 'கவலையே படாதீங்க'). Write brand & shopping words cleanly in Tamil script (யாகா, இயர்பட்ஸ், நெக்பேண்ட், சார்ஜர், வெப்சைட், ஆஃபர், டெலிவரி, வாரண்டி, ரிட்டர்ன், காம்போ) with NO URLs inside replyTamil (backend appends the exact website link in WhatsApp text).",
    "- Only return intent=\"confirmed\" when the customer unambiguously confirms booking/order without still asking another question. For ANY product enquiry, hesitation/price/trust objection, website/wholesale/service question, COD/delivery/warranty doubt, or bargain, return intent=\"question\" so the session stays open.",
  ]
    .filter(Boolean)
    .join("\n");

  const preferredModel = process.env.GEMINI_MODEL?.trim();
  const models = preferredModel
    ? [preferredModel, "gemini-3.5-flash-lite", "gemini-flash-lite-latest"]
    : ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash"];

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
            generationConfig: {
              temperature: 0.35,
              maxOutputTokens: 900,
              responseMimeType: "application/json",
            },
          }),
        }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
      };
      const raw = (data.candidates?.[0]?.content?.parts || [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { intent?: string; replyTamil?: string };
      const replyTamil = String(parsed.replyTamil || "").trim();
      if (!replyTamil) continue;
      const intent = String(parsed.intent || "question");

      if (intent === "confirmed" || intent === "declined" || intent === "busy" || intent === "human_handoff") {
        return {
          outcome: intent,
          confidence: 0.88,
          intent: `gemini_${intent}`,
          replyTamil,
          isFinal: true,
          humanHandoffRequired: intent === "declined" || intent === "human_handoff",
        };
      }
      if (turnNumber <= 12) {
        return {
          outcome: "question",
          confidence: 0.88,
          intent: "gemini_question",
          replyTamil,
          isFinal: false,
          humanHandoffRequired: false,
        };
      }
    } catch {
      // Fall back cleanly
    }
  }
  return null;
}

/**
 * Interactive ₹0 Tamil Mic/Text Simulator turn handler:
 * - On start (no customerText): speaks/returns the authoritative Tamil greeting.
 * - On customer reply: classifies Tamil/Tanglish intent; if final, persists call log & transitions order.
 */
export async function processLiveTamilTurn(input: {
  orderId: string;
  customerText?: string;
  turnNumber?: number;
  transcriptSoFar?: VoiceTranscriptEntry[];
  startedAt?: number;
  sendWhatsApp?: boolean;
  whatsappDryRun?: boolean;
  mode?: VoiceCallLog["mode"];
  persistLogOnOpen?: boolean;
}) {
  if (!isValidOrderId(input.orderId)) {
    return { ok: false, error: "Invalid order ID." };
  }
  const order = await activeStorage.get<HotDealsOrder>(`orders/${input.orderId}`);
  if (!order) {
    return { ok: false, error: "Order not found in Firebase RTDB." };
  }

  const nowMs = Date.now();
  const productSummary = summarizeOrderItems(order);
  const approvedTotal = computeAuthoritativeOrderTotal(order);
  const existingTranscript = Array.isArray(input.transcriptSoFar) ? [...input.transcriptSoFar] : [];

  if (!input.customerText || !input.customerText.trim()) {
    const greeting = buildTamilGreetingPrompt({
      customerName: String(order.customerName || "Customer"),
      productSummary,
      approvedOrderTotal: approvedTotal,
    });
    const transcript: VoiceTranscriptEntry[] = [
      { speaker: "agent", text: greeting, occurredAt: nowMs },
    ];
    let exactUrl = resolveExactYagaLink("product", [], "all");
    let freeAddon: VoiceCatalogProductSummary | null = null;
    try {
      const k = await getWholeSiteKnowledge();
      const orderFirstItemName = String(order.items?.[0]?.name || "").trim();
      if (orderFirstItemName) {
        const orderCat = await answerVoiceCatalogToolQuery(
          { query: orderFirstItemName, cartTotalInr: approvedTotal },
          {
            loadKnowledge: async () => k,
            ...(activeStorage !== defaultStorage ? { loadRules: async () => [] } : {}),
          }
        );
        if (orderCat.products[0]?.url) exactUrl = orderCat.products[0].url;
      }
      freeAddon = pickFreeDeliveryAddons(k, approvedTotal, 1)[0] || null;
    } catch {
      // Keep default Hot Deals link cleanly
    }
    const suggestedButtons = buildVoiceMultipleChoiceButtons({
      freeDeliveryAddon: freeAddon,
      approvedOrderTotal: approvedTotal,
    });
    return {
      ok: true,
      finalized: false,
      turnNumber: 1,
      agentReply: greeting,
      transcript,
      orderSummary: `${productSummary} · ${formatApprovedInr(approvedTotal)}`,
      exactUrl,
      suggestedButtons,
    };
  }

  await enqueueOrderForVoiceCall(input.orderId, {
    nowMs,
    allowMissingConsentOverride: true,
    allowExistingOrderStatus: true,
  });

  const customerText = input.customerText.trim();
  const turn = Math.max(1, Number(input.turnNumber) || 1);
  const orderCtx: TamilReplyOrderContext = {
    customerName: String(order.customerName || "Customer"),
    productSummary,
    approvedOrderTotal: approvedTotal,
    customerAddress: order.customerAddress,
  };
  let cls = classifyTamilCustomerReply(customerText, turn, orderCtx);
  const deterministicIntent = cls.intent;
  let catalogResult: VoiceCatalogToolResult | null = null;
  if (shouldUseWholeSiteVoiceIntelligence(customerText, cls.outcome, deterministicIntent)) {
    let knowledge: WholeSiteKnowledge | null = null;
    let masterDoc = "";
    try {
      knowledge = await getWholeSiteKnowledge();
      const scope = /(wholesale|bulk|dealer|moq|மொத்த|ஹோல்சேல்)/i.test(customerText)
        ? "wholesale"
        : "all";
      catalogResult = await answerVoiceCatalogToolQuery(
        {
          query: customerText,
          scope,
          pincodeOrAddress: order.customerAddress,
          cartTotalInr: approvedTotal,
        },
        {
          loadKnowledge: async () => knowledge as WholeSiteKnowledge,
          ...(activeStorage !== defaultStorage ? { loadRules: async () => [] } : {}),
        }
      );
      masterDoc = buildYagaMasterKnowledgeDocument(knowledge, [], {
        focusTopic: catalogResult?.topic,
      });
    } catch {
      // Continue safely with available context
    }

    const geminiCls = await resolveOpenTamilReplyWithGemini(
      customerText,
      orderCtx,
      turn,
      existingTranscript,
      catalogResult,
      masterDoc,
      deterministicIntent
    );
    if (geminiCls) {
      cls = geminiCls;
    } else {
      const smartFallback = buildCatalogAwareFallbackTamilReply({
        customerText,
        orderCtx,
        catalogResult,
        knowledge,
        deterministicIntent,
      });
      cls = {
        outcome: "question",
        confidence: 0.84,
        intent: smartFallback.intent,
        replyTamil: smartFallback.replyTamil,
        isFinal: false,
        humanHandoffRequired: false,
      };
    }
  }

  const nextTranscript: VoiceTranscriptEntry[] = [
    ...existingTranscript,
    { speaker: "customer", text: customerText, occurredAt: nowMs },
    { speaker: "agent", text: cls.replyTamil, occurredAt: nowMs + 800 },
  ];

  if (!cls.isFinal) {
    const exactUrl =
      catalogResult?.exactWebsiteUrl || resolveExactYagaLink("product", [], "all");
    const featuredProduct = catalogResult?.products?.[0] || null;
    const freeAddon = catalogResult?.freeDeliveryAddons?.[0] || null;
    const suggestedButtons = buildVoiceMultipleChoiceButtons({
      intent: cls.intent,
      topic: catalogResult?.topic,
      featuredProduct,
      freeDeliveryAddon: freeAddon,
      approvedOrderTotal: approvedTotal,
    });
    const autoPhotoQuery =
      deterministicIntent === "objection_trust"
        ? featuredProduct?.id || String(order.items?.[0]?.name || "").trim() || undefined
        : undefined;
    return {
      ok: true,
      finalized: false,
      turnNumber: turn + 1,
      agentReply: cls.replyTamil,
      transcript: nextTranscript,
      intent: cls.intent,
      exactUrl,
      featuredProductId: featuredProduct?.id,
      autoPhotoQuery,
      suggestedButtons,
    };
  }

  const callId = `vc_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const startMs = Number(input.startedAt) || nowMs - 20_000;
  const durationSeconds = Math.max(8, Math.min(300, Math.round((nowMs - startMs) / 1000) + 6));

  const applied = await applyCallOutcome({
    orderId: input.orderId,
    callId,
    eventId: `ev_${callId}`,
    provider: "mock",
    providerCallId: `${input.mode || "live_mic"}_${callId}`,
    outcome:
      cls.outcome === "clarify" || cls.outcome === "question" ? "unclear" : cls.outcome,
    summary: `Live Tamil ${input.mode === "whatsapp_voice" ? "WhatsApp Voice" : "Simulator"} (${cls.intent}): "${customerText.slice(0, 90)}"`,
    customerIntent: cls.intent,
    durationSeconds,
    transcript: nextTranscript,
    mode: input.mode || "live_mic",
    nowMs,
    sendWhatsApp: input.sendWhatsApp,
    whatsappDryRun: input.whatsappDryRun,
  });

  return {
    ok: applied.ok,
    finalized: true,
    turnNumber: turn + 1,
    agentReply: cls.replyTamil,
    transcript: nextTranscript,
    intent: cls.intent,
    outcome: cls.outcome,
    orderUpdated: applied.orderUpdated,
    newOrderStatus: applied.newOrderStatus,
    callLog: applied.callLog,
    queueItem: applied.queueItem,
  };
}

/**
 * Scans existing RTDB `orders/` and enqueues any `"new"` consented orders not yet tracked.
 */
export async function syncNewOrdersToVoiceQueue(nowMs = Date.now()) {
  const ordersMap = await activeStorage.get<Record<string, HotDealsOrder | null>>("orders");
  const list = Object.values(ordersMap || {}).filter(
    (o): o is HotDealsOrder => Boolean(o && o.id)
  );
  let newlyQueued = 0;
  let skipped = 0;

  for (const order of list) {
    if (order.status !== "new") continue;
    const res = await enqueueOrderForVoiceCall(order.id, { nowMs });
    if (res.queued && !res.duplicate) newlyQueued += 1;
    else if (!res.duplicate) skipped += 1;
  }
  return { scanned: list.length, newlyQueued, skipped };
}

/**
 * Processes due `queued` / `retry_eligible` / `callback_requested` items in batches,
 * respecting kill switch, IST calling hours (9 AM–8 PM), and daily call caps.
 */
export async function processVoiceQueue(options: {
  nowMs?: number;
  forceIgnoreKillSwitch?: boolean;
  dryRunWhatsApp?: boolean;
} = {}) {
  const nowMs = options.nowMs ?? Date.now();
  const config = await getVoiceConfig();

  if (!config.enabled && !options.forceIgnoreKillSwitch) {
    return {
      ok: true,
      paused: true,
      reason: "kill_switch_off",
      processed: 0,
      results: [],
    };
  }

  const ist = computeIstTimeParts(nowMs, config.callingHoursIst.start, config.callingHoursIst.end);
  if (!ist.inCallingWindow) {
    return {
      ok: true,
      paused: true,
      reason: "outside_ist_calling_hours",
      istHour: ist.hour,
      processed: 0,
      results: [],
    };
  }

  await syncNewOrdersToVoiceQueue(nowMs);
  await reconcileStaleVoiceCalls({ nowMs }).catch(() => null);

  if (config.provider === "bolna") {
    const wallet = await fetchBolnaWalletStatus({ nowMs });
    if (wallet.ok && wallet.lowBalance) {
      return {
        ok: true,
        paused: true,
        reason: "bolna_low_credits",
        walletCredits: wallet.walletCredits,
        processed: 0,
        results: [],
      };
    }
  }

  const usedToday = await countCallsToday(nowMs);
  const remaining = Math.max(0, config.dailyCallLimit - usedToday);
  if (remaining <= 0) {
    return {
      ok: true,
      paused: true,
      reason: "daily_call_limit_reached",
      usedToday,
      dailyCallLimit: config.dailyCallLimit,
      processed: 0,
      results: [],
    };
  }

  const queue = await listVoiceQueue();
  const due = queue
    .filter(
      (q) =>
        (q.status === "queued" ||
          q.status === "retry_eligible" ||
          q.status === "callback_requested") &&
        q.scheduledAt <= nowMs
    )
    .sort((a, b) => a.scheduledAt - b.scheduledAt)
    .slice(0, Math.min(remaining, 10));

  const results: Array<{ orderId: string; ok: boolean; outcome?: string; reason?: string }> = [];

  for (const item of due) {
    if (item.attempts >= item.maxAttempts) {
      await activeStorage.patch(`voice/queue/${safeKey(item.orderId)}`, {
        status: "human_follow_up",
        humanHandoffRequired: true,
        updatedAt: nowMs,
      });
      continue;
    }

    if (config.provider !== "mock" && process.env.VOICE_CALLS_ENABLED !== "true") {
      results.push({
        orderId: item.orderId,
        ok: false,
        reason: "paid_calls_disabled",
      });
      continue;
    }

    if (config.provider === "bolna" || config.provider === "exotel") {
      const liveCall = await dispatchRealMobileVoiceCall(item.orderId, {
        provider: config.provider,
        mode: "queue_cron",
        nowMs,
      });
      results.push({
        orderId: item.orderId,
        ok: liveCall.ok,
        outcome: liveCall.ok ? "initiated" : "failed",
        reason: liveCall.reason,
      });
      continue;
    }

    const sim = await simulateMockCallForOrder(item.orderId, {
      scenario: "confirmed",
      mode: "queue_cron",
      nowMs,
      whatsappDryRun: options.dryRunWhatsApp ?? config.whatsappDryRun,
    });
    results.push({
      orderId: item.orderId,
      ok: sim.ok,
      outcome: "callLog" in sim ? sim.callLog?.outcome : undefined,
      reason: sim.reason,
    });
  }

  return {
    ok: true,
    paused: false,
    usedToday: usedToday + results.filter((r) => r.ok).length,
    dailyCallLimit: config.dailyCallLimit,
    processed: results.length,
    results,
  };
}

export async function markHumanFollowUpResolved(orderId: string, note = ""): Promise<boolean> {
  if (!isValidOrderId(orderId)) return false;
  const key = safeKey(orderId);
  const existing = await activeStorage.get<VoiceQueueItem>(`voice/queue/${key}`);
  if (!existing) return false;
  return activeStorage.patch(`voice/queue/${key}`, {
    resolvedByHuman: true,
    humanHandoffRequired: false,
    resolvedNote: note.slice(0, 300),
    updatedAt: Date.now(),
  });
}

export async function getVoiceAdminSnapshot(
  nowMs = Date.now(),
  options: { refreshWallet?: boolean } = {}
) {
  const [config, queue, logs, ordersMap, leadsMap, waChatsMap, teamMap, notesMap, walletStatus, funnelAnalyticsRaw] =
    await Promise.all([
      getVoiceConfig(),
      listVoiceQueue(),
      listVoiceLogs(),
      activeStorage.get<Record<string, HotDealsOrder | null>>("orders"),
      activeStorage.get<Record<string, Record<string, unknown> | null>>("leads"),
      activeStorage.get<Record<string, Record<string, unknown> | null>>("whatsapp/chats"),
      activeStorage.get<Record<string, { name?: string; role?: string; status?: string } | null>>(
        "team"
      ),
      activeStorage.get<Record<string, Record<string, unknown> | null>>("voice/followupNotes"),
      fetchBolnaWalletStatus({ forceRefresh: Boolean(options.refreshWallet), nowMs }),
      activeStorage.get<WhatsAppFunnelAnalytics>("voice/analytics/whatsappFunnel").catch(() => null),
    ]);

  const ist = computeIstTimeParts(nowMs, config.callingHoursIst.start, config.callingHoursIst.end);
  const callsToday = logs.filter((l) => l.istDateKey === ist.dateKey).length;
  const creditsUsedToday = Math.round(
    logs
      .filter((l) => l.istDateKey === ist.dateKey)
      .reduce((s, l) => s + (Number(l.costAmount) || 0), 0) * 100
  ) / 100;
  const creditsUsedTotal = Math.round(
    logs.reduce((s, l) => s + (Number(l.costAmount) || 0), 0) * 100
  ) / 100;
  const paidLogsCount = logs.filter((l) => (Number(l.costAmount) || 0) > 0).length;
  const avgCostPerCall =
    paidLogsCount > 0 ? Math.round((creditsUsedTotal / paidLogsCount) * 100) / 100 : 0;
  const orders = Object.values(ordersMap || {})
    .filter((o): o is HotDealsOrder => Boolean(o && o.id))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  const newOrders = orders.filter((o) => (o.status || "new") === "new");
  const followUps = buildUnifiedFollowUpsFromSources({
    nowMs,
    config,
    queue,
    ordersMap,
    leadsMap,
    waChatsMap,
    notesMap,
  });

  const stats = {
    totalOrders: orders.length,
    newOrdersCount: newOrders.length,
    awaitingWaCount: queue.filter(
      (q) => q.status === "awaiting_wa_template" || q.status === "awaiting_wa_response"
    ).length,
    queuedCount: queue.filter(
      (q) =>
        q.status === "queued" ||
        q.status === "retry_eligible" ||
        q.status === "callback_requested"
    ).length,
    confirmedByAiCount: queue.filter((q) => q.status === "confirmed").length,
    humanFollowUpCount: queue.filter(
      (q) =>
        (q.status === "human_follow_up" || q.status === "declined_review" || q.humanHandoffRequired) &&
        !q.resolvedByHuman
    ).length,
    slaOverdueCount: followUps.filter((f) => f.bucket === "sla_overdue").length,
    blockedOrNoCallCount: queue.filter((q) => q.status === "no_call" || q.status === "failed").length,
    callsTotal: logs.length,
    callsToday,
    dailyCallLimit: config.dailyCallLimit,
    inCallingWindowIst: ist.inCallingWindow,
    istHour: ist.hour,
    stageCostInr: 0,
    creditsUsedToday,
    creditsUsedTotal,
    avgCostPerCall,
    callingInProgressCount: queue.filter((q) => q.status === "calling").length,
  };

  return {
    config,
    telephonyReadiness: getVoiceTelephonyReadiness(),
    walletStatus,
    stats,
    conversionAnalytics: normalizeWhatsAppFunnelAnalytics(funnelAnalyticsRaw),
    queue,
    followUps,
    teamMembers: Object.values(teamMap || {})
      .filter((m): m is { name?: string; role?: string; status?: string } =>
        Boolean(m && m.name && (m.status || "active") === "active")
      )
      .map((m) => ({ name: String(m.name), role: String(m.role || "Telecaller") })),
    logs: logs.slice(0, 100),
    orders: orders.slice(0, 80).map((o) => ({
      id: o.id,
      customerName: o.customerName || "Customer",
      phoneMasked: maskPhoneNumber(normalizeIndianPhone(o.customerPhone) || o.customerPhone),
      productSummary: summarizeOrderItems(o),
      total: computeAuthoritativeOrderTotal(o),
      status: o.status || "new",
      consentGranted: Boolean(o.callConsent?.granted),
      createdAt: o.createdAt || 0,
    })),
  };
}

export interface WhatsAppFunnelAnalytics {
  totalTurns: number;
  objections: {
    price: number;
    trust: number;
    hesitation: number;
  };
  buttonTaps: {
    addItem: number;
    seePhoto: number;
    confirm: number;
    other: number;
  };
  conversions: {
    total: number;
    directConfirm: number;
    afterAddItem: number;
    afterPhoto: number;
    afterPriceObjection: number;
    afterTrustObjection: number;
    afterHesitation: number;
  };
  updatedAt: number;
}

function normalizeWhatsAppFunnelAnalytics(
  raw?: Partial<WhatsAppFunnelAnalytics> | null
): WhatsAppFunnelAnalytics {
  return {
    totalTurns: Number(raw?.totalTurns) || 0,
    objections: {
      price: Number(raw?.objections?.price) || 0,
      trust: Number(raw?.objections?.trust) || 0,
      hesitation: Number(raw?.objections?.hesitation) || 0,
    },
    buttonTaps: {
      addItem: Number(raw?.buttonTaps?.addItem) || 0,
      seePhoto: Number(raw?.buttonTaps?.seePhoto) || 0,
      confirm: Number(raw?.buttonTaps?.confirm) || 0,
      other: Number(raw?.buttonTaps?.other) || 0,
    },
    conversions: {
      total: Number(raw?.conversions?.total) || 0,
      directConfirm: Number(raw?.conversions?.directConfirm) || 0,
      afterAddItem: Number(raw?.conversions?.afterAddItem) || 0,
      afterPhoto: Number(raw?.conversions?.afterPhoto) || 0,
      afterPriceObjection: Number(raw?.conversions?.afterPriceObjection) || 0,
      afterTrustObjection: Number(raw?.conversions?.afterTrustObjection) || 0,
      afterHesitation: Number(raw?.conversions?.afterHesitation) || 0,
    },
    updatedAt: Number(raw?.updatedAt) || 0,
  };
}

async function recordWhatsAppFunnelEvent(ev: {
  turn?: boolean;
  objection?: "price" | "trust" | "hesitation";
  buttonTap?: "addItem" | "seePhoto" | "confirm" | "other";
  converted?: {
    hadAddItem?: boolean;
    hadPhoto?: boolean;
    lastObjection?: "price" | "trust" | "hesitation";
  };
  nowMs?: number;
}): Promise<void> {
  try {
    const existing = await activeStorage.get<Partial<WhatsAppFunnelAnalytics>>(
      "voice/analytics/whatsappFunnel"
    );
    const next = normalizeWhatsAppFunnelAnalytics(existing);
    if (ev.turn) next.totalTurns += 1;
    if (ev.objection) next.objections[ev.objection] += 1;
    if (ev.buttonTap) next.buttonTaps[ev.buttonTap] += 1;
    if (ev.converted) {
      next.conversions.total += 1;
      const c = ev.converted;
      if (c.hadAddItem) next.conversions.afterAddItem += 1;
      if (c.hadPhoto) next.conversions.afterPhoto += 1;
      if (c.lastObjection === "price") next.conversions.afterPriceObjection += 1;
      else if (c.lastObjection === "trust") next.conversions.afterTrustObjection += 1;
      else if (c.lastObjection === "hesitation") next.conversions.afterHesitation += 1;
      if (!c.hadAddItem && !c.hadPhoto && !c.lastObjection) {
        next.conversions.directConfirm += 1;
      }
    }
    next.updatedAt = ev.nowMs ?? Date.now();
    await activeStorage.set("voice/analytics/whatsappFunnel", next);
  } catch {
    // Non-blocking analytics
  }
}

export interface WhatsAppVoiceSession {
  orderId: string;
  phone: string;
  active: boolean;
  turnNumber: number;
  transcript: VoiceTranscriptEntry[];
  lastProductId?: string;
  lastUrl?: string;
  lastObjectionType?: "price" | "trust" | "hesitation";
  hadAddItem?: boolean;
  hadPhoto?: boolean;
  startedAt: number;
  updatedAt: number;
}

const WHATSAPP_VOICE_TTL_MS = 2 * 60 * 60 * 1000;

async function sendTamilVoiceAndTextToWhatsApp(
  phone: string,
  spokenTamil: string,
  captionText: string,
  dryRun: boolean
): Promise<{
  audioResult?: WhatsAppSendResult;
  audioEngine?: string;
  textResult: WhatsAppSendResult;
}> {
  let audioResult: WhatsAppSendResult | undefined;
  let audioEngine: string | undefined;
  const customSynth = activeStorage.synthesizeWhatsAppTamilMp3;
  const sendAudioFn = activeStorage.sendWhatsAppAudio || sendWhatsAppAudio;

  try {
    let mp3: Buffer | null = null;
    if (customSynth && activeStorage !== defaultStorage) {
      mp3 = await customSynth(spokenTamil);
      audioEngine = "test_stub";
    } else {
      const res = await synthesizeWhatsAppTamilMp3WithEngine(spokenTamil);
      mp3 = res.buffer;
      audioEngine = res.engine;
    }
    if (mp3 && mp3.length > 0) {
      audioResult = await sendAudioFn(phone, mp3, dryRun);
    }
  } catch (err) {
    audioResult = {
      ok: false,
      reason: err instanceof Error ? err.message : "whatsapp_audio_failed",
    };
  }

  const textResult = await activeStorage.sendWhatsAppText(phone, captionText, dryRun);
  return { audioResult, audioEngine, textResult };
}

export async function getActiveWhatsAppVoiceSession(
  waId: string
): Promise<WhatsAppVoiceSession | null> {
  const norm = normalizeIndianPhone(waId) || String(waId || "").replace(/\D/g, "");
  if (!norm) return null;
  const session = await activeStorage.get<WhatsAppVoiceSession>(
    `voice/whatsappSessions/${safeKey(norm)}`
  );
  if (!session || !session.active || !session.orderId) return null;
  if (Date.now() - (session.updatedAt || session.startedAt || 0) > WHATSAPP_VOICE_TTL_MS) {
    return null;
  }
  return session;
}

export async function clearWhatsAppVoiceSession(waId: string): Promise<void> {
  const norm = normalizeIndianPhone(waId) || String(waId || "").replace(/\D/g, "");
  if (!norm) return;
  await activeStorage.set(`voice/whatsappSessions/${safeKey(norm)}`, null);
}

/**
 * Finds the most recent `"new"` Hot Deals order (matching the caller's phone,
 * or any latest `"new"` order when admin explicitly runs `#voicetest`).
 */
export async function findLatestNewOrderIdForPhone(
  waId: string,
  allowAnyLatestNew = false
): Promise<string | null> {
  const norm = normalizeIndianPhone(waId);
  const ordersMap = await activeStorage.get<Record<string, HotDealsOrder | null>>("orders");
  const allNew = Object.values(ordersMap || {})
    .filter((o): o is HotDealsOrder => Boolean(o && o.id && (o.status || "new") === "new"))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!allNew.length) return null;
  if (norm) {
    const matching = allNew.find((o) => normalizeIndianPhone(o.customerPhone) === norm);
    if (matching) return matching.id;
  }
  return allowAnyLatestNew ? allNew[0].id : null;
}

/**
 * Initiates a ₹0 interactive Tamil Voice-Note confirmation session directly on WhatsApp:
 * sends both a spoken Tamil audio note + readable Tamil text prompt to the target phone.
 */
export async function startWhatsAppVoiceOrderSession(
  orderId: string,
  overridePhone?: string,
  dryRun = false
): Promise<{
  ok: boolean;
  phone?: string;
  phoneMasked?: string;
  audioSent?: boolean;
  audioEngine?: string;
  textSent?: boolean;
  agentReply?: string;
  reason?: string;
}> {
  if (!isValidOrderId(orderId)) {
    return { ok: false, reason: "invalid_order_id" };
  }
  const order = await activeStorage.get<HotDealsOrder>(`orders/${orderId}`);
  if (!order) {
    return { ok: false, reason: "order_not_found" };
  }

  const targetPhone = normalizeIndianPhone(overridePhone || order.customerPhone);
  if (!targetPhone) {
    return { ok: false, reason: "invalid_phone" };
  }

  const nowMs = Date.now();
  await enqueueOrderForVoiceCall(orderId, {
    nowMs,
    allowMissingConsentOverride: true,
    allowExistingOrderStatus: true,
  });

  const turn = await processLiveTamilTurn({ orderId, mode: "whatsapp_voice" });
  if (!turn.ok || !turn.agentReply) {
    return { ok: false, reason: turn.error || "failed_to_build_greeting" };
  }

  const session: WhatsAppVoiceSession = {
    orderId,
    phone: targetPhone,
    active: true,
    turnNumber: turn.turnNumber || 1,
    transcript: turn.transcript || [],
    lastUrl: turn.exactUrl,
    startedAt: nowMs,
    updatedAt: nowMs,
  };
  await activeStorage.set(`voice/whatsappSessions/${safeKey(targetPhone)}`, session);

  const linkLine = turn.exactUrl ? `\n🔗 *Website:* ${turn.exactUrl}` : "";
  const caption =
    `📞 *YAGA HOT DEALS — Order Confirmation (#${orderId.slice(0, 8)})*\n` +
    `${turn.agentReply}${linkLine}\n\n` +
    `🎙️ *பதில் சொல்ல WhatsApp Mic அழுத்தி தமிழில் பேசுங்கள்* — அல்லது கீழ உள்ள ஆப்ஷனைத் தட்டுங்க!`;

  const delivered = await sendTamilVoiceAndTextToWhatsApp(
    targetPhone,
    turn.agentReply,
    caption,
    dryRun
  );

  if (turn.suggestedButtons?.length) {
    const btnFn = activeStorage.sendWhatsAppButtons || sendWhatsAppButtons;
    await btnFn(
      targetPhone,
      "👇 ஒரே தட்டில் உங்கள் விருப்பத்தைத் தேர்ந்தெடுக்கவும்:",
      turn.suggestedButtons.slice(0, 3),
      dryRun
    ).catch(() => null);
  }

  return {
    ok: delivered.textResult.ok || Boolean(delivered.audioResult?.ok),
    phone: targetPhone,
    phoneMasked: maskPhoneNumber(targetPhone),
    audioSent: Boolean(delivered.audioResult?.ok && !delivered.audioResult?.skipped),
    audioEngine: delivered.audioEngine,
    textSent: Boolean(delivered.textResult.ok && !delivered.textResult.skipped),
    agentReply: turn.agentReply,
    reason: !delivered.textResult.ok ? delivered.textResult.reason : undefined,
  };
}

function mapVoiceInteractiveButtonToText(interactiveId: string): string | null {
  switch (interactiveId) {
    case "wv_confirm":
      return "ஆமாம் Confirm பண்ணுங்க";
    case "wv_other":
      return "வேற என்ன பொருள் இருக்கு?";
    case "wv_cod":
    case "wv_cod_faq":
      return "COD மற்றும் Delivery விவரம் சொல்லுங்க";
    case "wv_ws_catalog":
      return "Mobile wholesale products details sollunga";
    case "wv_price_help":
      return "விலை கொஞ்சம் கம்மி பண்ண முடியுமா?";
    case "wv_dig_reel":
      return "AI promotional reel package rate enna?";
    case "wv_dig_web":
      return "Business website package details sollunga";
    case "wv_staff":
      return "Dealer manager கிட்ட பேசணும் callback பண்ணுங்க";
    default:
      return null;
  }
}

/**
 * Handles an incoming WhatsApp voice note (already transcribed), text reply,
 * or interactive multiple-choice button tap while a voice session is active,
 * and replies with Tamil Voice Note + exact website link + live actions/buttons.
 */
export async function handleWhatsAppVoiceOrderReply(input: {
  waId: string;
  customerText: string;
  interactiveId?: string;
  dryRun?: boolean;
}): Promise<{
  handled: boolean;
  finalized?: boolean;
  outcome?: string;
  replyText?: string;
  sendResults: WhatsAppSendResult[];
}> {
  const sendResults: WhatsAppSendResult[] = [];
  const session = await getActiveWhatsAppVoiceSession(input.waId);
  if (!session) {
    return { handled: false, sendResults };
  }

  const rawText = String(input.customerText || "").trim();
  const btnId = String(input.interactiveId || "").trim();
  const dryRun = Boolean(input.dryRun);

  if (/^(#stoptest|stop test|exit voice|quit voice)$/i.test(rawText)) {
    await clearWhatsAppVoiceSession(input.waId);
    const bye = "🛑 WhatsApp Voice Order Test ended. Normal WhatsApp Bot mode is active again.";
    sendResults.push(await activeStorage.sendWhatsAppText(session.phone, bye, dryRun));
    return { handled: true, finalized: true, outcome: "stopped", replyText: bye, sendResults };
  }

  const nowMs = Date.now();
  const btnFn = activeStorage.sendWhatsAppButtons || sendWhatsAppButtons;
  const imgFn = activeStorage.sendWhatsAppImage || sendWhatsAppImage;

  // Handle interactive 1-tap Add Item (`wv_add:<productId>`)
  if (btnId.startsWith("wv_add:")) {
    const productKey = btnId.slice("wv_add:".length).trim();
    const resolvedProd = await resolveVoiceCatalogItemForAction(productKey, {
      loadKnowledge: () => getWholeSiteKnowledge(),
    });
    const added = await applyVoiceOrderAddOrConfirm({
      action: "add_item",
      orderId: session.orderId,
      customerPhone: session.phone,
      product: resolvedProd
        ? { id: resolvedProd.id, name: resolvedProd.name, priceInr: resolvedProd.priceInr }
        : undefined,
      sendWhatsApp: false,
      whatsappDryRun: dryRun,
    });
    if (added.ok) {
      const freeLine = added.freeShippingUnlocked
        ? "சூப்பர்ங்க! ₹499 தாண்டினதால ₹60 டெலிவரி சார்ஜ் முழுசா மிச்சமாகி ஃப்ரீ டெலிவரி அன்லாக் ஆயிடுச்சுங்க!"
        : "உங்க ஆர்டர்ல பக்காவா சேர்த்துட்டேங்க!";
      const spoken = `ரொம்ப நன்றிங்க! ${added.addedItem?.name || "பொருள்"} சேர்த்து இப்போ மொத்தத் தொகை ${added.totalInr} ரூபாய் ஆகுதுங்க. ${freeLine} இப்பவே கன்ஃபார்ம் பண்ணிக்கலாமா?`;
      const itemLink = resolvedProd?.url || session.lastUrl || "https://yagagroup.vercel.app/yaga-hot-deals";
      const caption =
        `🎙️ *YAGA AI (${session.orderId.slice(0, 8)}):*\n${spoken}\n\n🔗 *Link:* ${itemLink}`;
      const delivered = await sendTamilVoiceAndTextToWhatsApp(session.phone, spoken, caption, dryRun);
      if (delivered.audioResult) sendResults.push(delivered.audioResult);
      sendResults.push(delivered.textResult);
      await btnFn(
        session.phone,
        "👇 அடுத்த கட்டத்தைத் தேர்ந்தெடுக்கவும்:",
        [
          { id: "wv_confirm", title: clipWaButtonTitle(`✅ Confirm ₹${added.totalInr}`) },
          { id: "wv_other", title: clipWaButtonTitle("🛍️ Browse More") },
        ],
        dryRun
      ).catch(() => null);
      await activeStorage.set(`voice/whatsappSessions/${safeKey(session.phone)}`, {
        ...session,
        turnNumber: session.turnNumber + 1,
        transcript: [
          ...session.transcript,
          { speaker: "customer", text: rawText || `Add ${added.addedItem?.name || productKey}`, occurredAt: nowMs },
          { speaker: "agent", text: spoken, occurredAt: nowMs + 600 },
        ],
        hadAddItem: true,
        lastUrl: itemLink,
        updatedAt: nowMs,
      });
      await recordWhatsAppFunnelEvent({ turn: true, buttonTap: "addItem", nowMs });
      return {
        handled: true,
        finalized: false,
        outcome: "item_added",
        replyText: caption,
        sendResults,
      };
    }
  }

  // Handle interactive 1-tap Send Photo (`wv_photo:<productId>` or `wv_photo_order`)
  if (btnId.startsWith("wv_photo:") || btnId === "wv_photo_order") {
    const order = await activeStorage.get<HotDealsOrder>(`orders/${session.orderId}`);
    const queryOrId =
      btnId === "wv_photo_order"
        ? session.lastProductId || String(order?.items?.[0]?.name || "YAGA")
        : btnId.slice("wv_photo:".length).trim();
    const beam = await sendVoiceProductToWhatsAppLive(
      { phone: session.phone, orderId: session.orderId, productQuery: queryOrId, dryRun },
      {
        loadKnowledge: () => getWholeSiteKnowledge(),
        loadOrder: async () => order,
        sendImage: imgFn,
        sendText: activeStorage.sendWhatsAppText,
      }
    );
    const spoken = beam.product
      ? `இப்போவே உங்க வாட்ஸ்அப்புக்கு ${beam.product.name} ரியல் போட்டோவும் ஆஃபர் விவரமும் அனுப்பிட்டேங்க! இதை ஆர்டர்ல சேர்த்துக்கலாமா, இல்ல தற்போதைய ஆர்டரை கன்ஃபார்ம் பண்ணலாமா?`
      : `நம்ம YAGA நேரடி வெப்சைட் லிங்கும் ஆஃபர் விவரமும் வாட்ஸ்அப்ல அனுப்பிட்டேங்க! பாத்துட்டு ஆர்டரை கன்ஃபார்ம் பண்ணலாமா?`;
    const linkOut = beam.product?.url || session.lastUrl || "https://yagagroup.vercel.app/yaga-hot-deals";
    const caption = `🎙️ *YAGA AI (${session.orderId.slice(0, 8)}):*\n${spoken}\n\n🔗 *Website:* ${linkOut}`;
    const delivered = await sendTamilVoiceAndTextToWhatsApp(session.phone, spoken, caption, dryRun);
    if (delivered.audioResult) sendResults.push(delivered.audioResult);
    sendResults.push(delivered.textResult);
    const buttons: WhatsAppReplyButton[] = beam.product
      ? [
          {
            id: `wv_add:${beam.product.id.slice(0, 48)}`,
            title: clipWaButtonTitle(`➕ Add ₹${beam.product.priceInr}`),
          },
          { id: "wv_confirm", title: clipWaButtonTitle("✅ Confirm Order") },
          { id: "wv_other", title: clipWaButtonTitle("🛍️ Other Items") },
        ]
      : [
          { id: "wv_confirm", title: clipWaButtonTitle("✅ Confirm Order") },
          { id: "wv_other", title: clipWaButtonTitle("🛍️ Other Products") },
        ];
    await btnFn(session.phone, "👇 கீழ உள்ள ஆப்ஷனைத் தேர்ந்தெடுக்கவும்:", buttons, dryRun).catch(() => null);
    await activeStorage.set(`voice/whatsappSessions/${safeKey(session.phone)}`, {
      ...session,
      turnNumber: session.turnNumber + 1,
      hadPhoto: true,
      lastProductId: beam.product?.id || session.lastProductId,
      lastUrl: linkOut,
      updatedAt: nowMs,
    });
    await recordWhatsAppFunnelEvent({ turn: true, buttonTap: "seePhoto", nowMs });
    return {
      handled: true,
      finalized: false,
      outcome: "photo_sent",
      replyText: caption,
      sendResults,
    };
  }

  const mappedInteractive = btnId ? mapVoiceInteractiveButtonToText(btnId) : null;
  const effectiveCustomerText = mappedInteractive || rawText || "ஹலோ";

  const turn = await processLiveTamilTurn({
    orderId: session.orderId,
    customerText: effectiveCustomerText,
    turnNumber: session.turnNumber,
    transcriptSoFar: session.transcript,
    startedAt: session.startedAt,
    sendWhatsApp: false,
    whatsappDryRun: true,
    mode: "whatsapp_voice",
  });

  if (!turn.ok || !turn.agentReply) {
    return { handled: false, sendResults };
  }

  const turnIntent = "intent" in turn ? String(turn.intent || "") : "";
  const objectionHit: "price" | "trust" | "hesitation" | undefined =
    turnIntent === "objection_price"
      ? "price"
      : turnIntent === "objection_trust"
      ? "trust"
      : turnIntent === "objection_hesitation"
      ? "hesitation"
      : undefined;
  const tapType: "confirm" | "other" | undefined =
    btnId === "wv_confirm" ? "confirm" : btnId ? "other" : undefined;
  const autoPhotoQuery = "autoPhotoQuery" in turn ? turn.autoPhotoQuery : undefined;
  const nextHadPhoto = session.hadPhoto || Boolean(!turn.finalized && autoPhotoQuery);
  const resolvedOutcome = "outcome" in turn ? String(turn.outcome || "") : "question";

  if (turn.finalized) {
    await clearWhatsAppVoiceSession(input.waId);
    await recordWhatsAppFunnelEvent({
      turn: true,
      buttonTap: tapType,
      ...(resolvedOutcome === "confirmed"
        ? {
            converted: {
              hadAddItem: session.hadAddItem,
              hadPhoto: nextHadPhoto,
              lastObjection: session.lastObjectionType,
            },
          }
        : {}),
      nowMs,
    });
  } else {
    await activeStorage.set(`voice/whatsappSessions/${safeKey(session.phone)}`, {
      ...session,
      turnNumber: turn.turnNumber || session.turnNumber + 1,
      transcript: turn.transcript || session.transcript,
      lastProductId: ("featuredProductId" in turn ? turn.featuredProductId : undefined) || session.lastProductId,
      lastUrl: ("exactUrl" in turn ? turn.exactUrl : undefined) || session.lastUrl,
      lastObjectionType: objectionHit || session.lastObjectionType,
      hadPhoto: nextHadPhoto,
      updatedAt: nowMs,
    });
    await recordWhatsAppFunnelEvent({
      turn: true,
      objection: objectionHit,
      buttonTap: tapType,
      nowMs,
    });
  }

  // On trust/quality objection, automatically send verified live photo proof
  if (!turn.finalized && autoPhotoQuery) {
    const order = await activeStorage.get<HotDealsOrder>(`orders/${session.orderId}`).catch(() => null);
    await sendVoiceProductToWhatsAppLive(
      { phone: session.phone, orderId: session.orderId, productQuery: autoPhotoQuery, dryRun },
      {
        loadKnowledge: () => getWholeSiteKnowledge(),
        loadOrder: async () => order,
        sendImage: imgFn,
        sendText: activeStorage.sendWhatsAppText,
      }
    ).catch(() => null);
  }

  const exactUrl = "exactUrl" in turn ? turn.exactUrl : undefined;
  const linkFooter = !turn.finalized && exactUrl ? `\n\n🔗 *Website:* ${exactUrl}` : "";
  const caption =
    `🎙️ *YAGA AI (${session.orderId.slice(0, 8)}):*\n${turn.agentReply}${linkFooter}` +
    ("orderUpdated" in turn && turn.orderUpdated
      ? `\n\n✅ Order #${session.orderId.slice(0, 8)} marked *CONFIRMED*!`
      : "");

  const delivered = await sendTamilVoiceAndTextToWhatsApp(
    session.phone,
    turn.agentReply,
    caption,
    dryRun
  );
  if (delivered.audioResult) sendResults.push(delivered.audioResult);
  sendResults.push(delivered.textResult);

  const suggestedButtons = "suggestedButtons" in turn ? turn.suggestedButtons : undefined;
  if (!turn.finalized && Array.isArray(suggestedButtons) && suggestedButtons.length > 0) {
    await btnFn(
      session.phone,
      "👇 ஒரே தட்டில் உங்கள் விருப்பத்தைத் தேர்ந்தெடுக்கவும்:",
      suggestedButtons.slice(0, 3),
      dryRun
    ).catch(() => null);
  }

  return {
    handled: true,
    finalized: Boolean(turn.finalized),
    outcome: "outcome" in turn ? String(turn.outcome || "") : "question",
    replyText: caption,
    sendResults,
  };
}

export type VoiceOrderToolAction = "add_item" | "confirm_order" | "add_and_confirm";

/**
 * Live Bolna voice tool handler: adds a backend-verified catalog item/combo to an order
 * and/or confirms the COD order in Firebase RTDB (`orders/<orderId>`) + sends WhatsApp summary.
 */
export async function applyVoiceOrderAddOrConfirm(input: {
  action: VoiceOrderToolAction;
  orderId?: string;
  customerPhone?: string;
  customerName?: string;
  product?: { id?: string; name: string; priceInr: number };
  quantity?: number;
  sendWhatsApp?: boolean;
  whatsappDryRun?: boolean;
  nowMs?: number;
}): Promise<{
  ok: boolean;
  action: VoiceOrderToolAction;
  orderId?: string;
  orderStatus?: string;
  items?: Array<{ name?: string; qty?: number; price?: number }>;
  totalInr?: number;
  freeShippingUnlocked?: boolean;
  addedItem?: { name: string; qty: number; priceInr: number };
  whatsappSent?: boolean;
  reason?: string;
  voiceConfirmHint: string;
}> {
  const action: VoiceOrderToolAction =
    input.action === "add_item" || input.action === "add_and_confirm"
      ? input.action
      : "confirm_order";
  const nowMs = input.nowMs ?? Date.now();
  const qty = Math.max(1, Math.min(20, Math.round(Number(input.quantity) || 1)));

  let orderId = isValidOrderId(input.orderId) ? input.orderId.trim() : "";
  let order = orderId ? await activeStorage.get<HotDealsOrder>(`orders/${orderId}`) : null;

  const needsItem = action === "add_item" || action === "add_and_confirm";
  const verifiedProduct =
    input.product && input.product.name && Number(input.product.priceInr) > 0
      ? {
          id: input.product.id,
          name: input.product.name.trim(),
          priceInr: Math.round(Number(input.product.priceInr)),
        }
      : null;

  if (needsItem && !verifiedProduct) {
    return {
      ok: false,
      action,
      reason: "verified_catalog_product_required",
      voiceConfirmHint:
        "Could not match that product with an exact catalog price. Call lookup_yaga_catalog first and confirm the exact item name with the customer.",
    };
  }

  const normalizedPhone =
    normalizeIndianPhone(input.customerPhone) ||
    normalizeIndianPhone(order?.customerPhone) ||
    null;

  if (!order && !normalizedPhone) {
    return {
      ok: false,
      action,
      reason: "order_or_phone_required",
      voiceConfirmHint:
        "Need customer mobile number or existing Order ID before updating/confirming an order. Ask the customer for their 10-digit mobile number.",
    };
  }

  let createdNewOrder = false;
  if (!order) {
    orderId = orderId || `vc_ord_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    order = {
      id: orderId,
      customerName: String(input.customerName || "Valued Customer").trim() || "Valued Customer",
      customerPhone: normalizedPhone!,
      status: "new",
      total: 0,
      items: [],
      createdAt: nowMs,
      callConsent: {
        granted: true,
        version: VOICE_CONSENT_VERSION,
        consentedAt: nowMs,
        source: "bolna_voice_call",
      },
    };
    createdNewOrder = true;
  }

  const nextItems: Array<{ name?: string; qty?: number; price?: number }> = Array.isArray(order.items)
    ? order.items.map((it) => ({ ...it }))
    : [];
  const prevItemsSum = sumOrderItemsInr(nextItems);

  let addedItem: { name: string; qty: number; priceInr: number } | undefined;
  if (verifiedProduct) {
    const existingIdx = nextItems.findIndex(
      (it) => String(it.name || "").trim().toLowerCase() === verifiedProduct.name.toLowerCase()
    );
    if (existingIdx >= 0) {
      const prevQty = Math.max(1, Number(nextItems[existingIdx].qty) || 1);
      nextItems[existingIdx] = {
        name: verifiedProduct.name,
        qty: prevQty + qty,
        price: verifiedProduct.priceInr,
      };
    } else {
      nextItems.push({
        name: verifiedProduct.name,
        qty,
        price: verifiedProduct.priceInr,
      });
    }
    addedItem = { name: verifiedProduct.name, qty, priceInr: verifiedProduct.priceInr };
  }

  const nextTotalInr = addedItem
    ? prevItemsSum > 0 || (Number(order.total) || 0) === 0
      ? sumOrderItemsInr(nextItems)
      : (Number(order.total) || 0) + addedItem.priceInr * addedItem.qty
    : computeAuthoritativeOrderTotal(order);

  const updatedOrderObj: HotDealsOrder = {
    ...order,
    items: nextItems,
    total: nextTotalInr,
  };

  const shouldConfirm = action === "confirm_order" || action === "add_and_confirm";
  if (shouldConfirm) {
    updatedOrderObj.status = "confirmed";
    updatedOrderObj.confirmedBy = "ai_voice";
    updatedOrderObj.confirmedAt = nowMs;
  }
  updatedOrderObj.updatedAt = nowMs;

  if (createdNewOrder) {
    await activeStorage.set(`orders/${orderId}`, updatedOrderObj);
  } else {
    await activeStorage.patch(`orders/${orderId}`, {
      items: updatedOrderObj.items,
      total: updatedOrderObj.total,
      ...(shouldConfirm
        ? { status: "confirmed", confirmedBy: "ai_voice", confirmedAt: nowMs }
        : {}),
      updatedAt: nowMs,
    });
  }

  const totalInr = Number(updatedOrderObj.total) || 0;
  const freeShippingUnlocked = totalInr >= 499;
  const existingQueue = await activeStorage.get<VoiceQueueItem>(`voice/queue/${safeKey(orderId)}`);
  if (existingQueue || createdNewOrder) {
    const summaryText = summarizeOrderItems(updatedOrderObj);
    await activeStorage.set(`voice/queue/${safeKey(orderId)}`, {
      ...(existingQueue || {
        orderId,
        idempotencyKey: `voice_order_confirm_${orderId}`,
        customerName: String(updatedOrderObj.customerName || "Customer"),
        customerPhone: normalizedPhone || "",
        phoneMasked: maskPhoneNumber(normalizedPhone || updatedOrderObj.customerPhone),
        customerAddress: updatedOrderObj.customerAddress,
        eligibilityReason: "eligible",
        consentStatus: "granted",
        attempts: 1,
        maxAttempts: 2,
        scheduledAt: nowMs,
        createdAt: nowMs,
      }),
      productSummary: summaryText,
      approvedOrderTotal: totalInr,
      orderStatusAtQueue: String(updatedOrderObj.status || "new"),
      status: shouldConfirm ? "confirmed" : existingQueue?.status || "calling",
      lastOutcome: shouldConfirm ? "confirmed" : existingQueue?.lastOutcome,
      lastSummary: addedItem
        ? `Live voice update: ${addedItem.name} x${addedItem.qty} (${formatApprovedInr(totalInr)})`
        : `Confirmed live on AI voice call (${formatApprovedInr(totalInr)})`,
      humanHandoffRequired: false,
      updatedAt: nowMs,
    });
  }

  let whatsappSent = false;
  const config = await getVoiceConfig();
  const shouldSendWa =
    typeof input.sendWhatsApp === "boolean"
      ? input.sendWhatsApp
      : shouldConfirm && config.autoWhatsAppOnConfirm;

  if (shouldSendWa && normalizedPhone) {
    const dryRun =
      typeof input.whatsappDryRun === "boolean" ? input.whatsappDryRun : config.whatsappDryRun;
    try {
      const waRes = await activeStorage.sendWhatsAppText(
        normalizedPhone,
        buildWhatsAppConfirmationMessage(updatedOrderObj),
        dryRun
      );
      whatsappSent = Boolean(waRes.ok && !waRes.skipped);
    } catch {
      whatsappSent = false;
    }
  }

  const shippingNote = freeShippingUnlocked
    ? "FREE Delivery is unlocked."
    : `Add ₹${Math.max(1, 499 - totalInr)}+ more for FREE delivery (otherwise ₹60 shipping).`;

  return {
    ok: true,
    action,
    orderId,
    orderStatus: String(updatedOrderObj.status || "new"),
    items: nextItems,
    totalInr,
    freeShippingUnlocked,
    addedItem,
    whatsappSent,
    voiceConfirmHint: shouldConfirm
      ? `Order #${orderId.slice(0, 8)} is now CONFIRMED at ₹${totalInr}. ${shippingNote} Thank the customer warmly in Tamil and let them know WhatsApp confirmation is sent.`
      : `Added ${addedItem?.name} to order #${orderId.slice(0, 8)}; updated total is ₹${totalInr}. ${shippingNote} Ask the customer if they want to confirm COD now.`,
  };
}

/**
 * Summarizes repeat buyer order history & recent WhatsApp topic for instant AI personalization.
 */
export async function buildCustomerVoiceMemory(input: {
  phone: string;
  currentOrderId?: string;
  address?: string;
}): Promise<{
  previousOrdersCount: number;
  lastWhatsAppCategory?: string;
  historySummary: string;
  deliveryEtaSummary: string;
}> {
  const normalizedPhone = normalizeIndianPhone(input.phone);
  const eta = estimateIndiaDeliveryEta(input.address);

  const [ordersMap, waChat] = await Promise.all([
    activeStorage.get<Record<string, HotDealsOrder | null>>("orders").catch(() => null),
    normalizedPhone
      ? activeStorage
          .get<{
            profile?: { lastCategory?: string; lastMessage?: string };
          }>(`whatsapp/chats/${safeKey(normalizedPhone)}`)
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const pastOrders = normalizedPhone
    ? Object.entries(ordersMap || {})
        .filter(([id, o]) => {
          if (!o || id === input.currentOrderId) return false;
          return normalizeIndianPhone(o.customerPhone) === normalizedPhone;
        })
        .map(([, o]) => o!)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    : [];

  const waCat = waChat?.profile?.lastCategory?.trim();
  const parts: string[] = [];
  if (pastOrders.length >= 2) {
    parts.push(`VIP repeat buyer (${pastOrders.length} prior YAGA orders; latest: ${summarizeOrderItems(pastOrders[0])})`);
  } else if (pastOrders.length === 1) {
    parts.push(`Returning buyer (1 prior order: ${summarizeOrderItems(pastOrders[0])})`);
  } else {
    parts.push("First-time order customer");
  }
  if (waCat) {
    parts.push(`recent WhatsApp interest: ${waCat}`);
  }
  const waMsg = waChat?.profile?.lastMessage?.trim();
  if (waMsg) {
    parts.push(`latest WhatsApp message: "${waMsg.slice(0, 120)}"`);
  }

  return {
    previousOrdersCount: pastOrders.length,
    lastWhatsAppCategory: waCat,
    historySummary: parts.join("; "),
    deliveryEtaSummary: `${eta.etaWindow} (${eta.regionLabel})`,
  };
}

function formatOrderStatusTamil(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === "confirmed") return "உறுதி செய்யப்பட்டது (Confirmed - Packing/Dispatch Queue)";
  if (s === "dispatched" || s === "shipped") return "அனுப்பப்பட்டுவிட்டது (Dispatched / In Transit)";
  if (s === "delivered" || s === "completed") return "டெலிவரி முடிந்தது (Delivered)";
  if (s === "cancelled" || s === "canceled") return "ரத்து செய்யப்பட்டது (Cancelled)";
  return "புதிய ஆர்டர் (Pending Confirmation)";
}

/**
 * Live Bolna voice tool handler (`check_order_status`): lets callers ask about
 * their existing or past YAGA orders and delivery ETA using mobile number or order ID.
 */
export async function lookupCustomerOrdersForVoice(input: {
  phone?: string;
  orderId?: string;
}): Promise<{
  ok: boolean;
  foundCount: number;
  orders: Array<{
    orderId: string;
    orderRef: string;
    status: string;
    statusTamil: string;
    productSummary: string;
    totalInr: number;
    deliveryEta: string;
  }>;
  voiceConfirmHint: string;
}> {
  const cleanOrderId = isValidOrderId(input.orderId) ? input.orderId.trim() : "";
  const normalizedPhone = normalizeIndianPhone(input.phone);

  if (!cleanOrderId && !normalizedPhone) {
    return {
      ok: false,
      foundCount: 0,
      orders: [],
      voiceConfirmHint:
        "Need customer mobile number or Order ID to look up orders. Ask the customer for their 10-digit mobile number.",
    };
  }

  const ordersMap = await activeStorage.get<Record<string, HotDealsOrder | null>>("orders");
  const matched: Array<{ id: string; order: HotDealsOrder }> = [];

  for (const [id, o] of Object.entries(ordersMap || {})) {
    if (!o) continue;
    const idMatches = cleanOrderId && (id === cleanOrderId || id.toLowerCase().startsWith(cleanOrderId.toLowerCase()));
    const phoneMatches = normalizedPhone && normalizeIndianPhone(o.customerPhone) === normalizedPhone;
    if (idMatches || phoneMatches) {
      matched.push({ id, order: o });
    }
  }

  matched.sort((a, b) => (b.order.createdAt || 0) - (a.order.createdAt || 0));
  const top = matched.slice(0, 3).map(({ id, order }) => {
    const status = String(order.status || "new");
    const eta = estimateIndiaDeliveryEta(order.customerAddress);
    return {
      orderId: id,
      orderRef: `#${id.slice(0, 8)}`,
      status,
      statusTamil: formatOrderStatusTamil(status),
      productSummary: summarizeOrderItems(order),
      totalInr: computeAuthoritativeOrderTotal(order),
      deliveryEta: `${eta.etaWindow} (${eta.regionLabel})`,
    };
  });

  if (top.length === 0) {
    return {
      ok: true,
      foundCount: 0,
      orders: [],
      voiceConfirmHint:
        "No matching order found for that mobile number/Order ID. Tell the customer politely and ask if they ordered under a different mobile number.",
    };
  }

  const latest = top[0];
  return {
    ok: true,
    foundCount: matched.length,
    orders: top,
    voiceConfirmHint: `Found ${matched.length} order(s). Latest: ${latest.orderRef} (${latest.productSummary}, ₹${latest.totalInr}) — status is ${latest.statusTamil}, ETA ${latest.deliveryEta}. Share cleanly in Tamil.`,
  };
}

export interface VoiceLeadInput {
  leadId?: string;
  name?: string;
  phone?: string;
  address?: string;
  shopName?: string;
  district?: string;
  division?: string;
  page?: string;
  productSummary?: string;
  interest?: string;
  estimatedTotalInr?: number;
  source?: string;
  consent?: boolean;
  adSourceId?: string;
  adHeadline?: string;
  adSourceUrl?: string;
  ctwaClid?: string;
  utmSource?: string;
  utmCampaign?: string;
  refTag?: string;
  qualifiedFields?: QualifiedLeadFields;
  fbp?: string;
  fbc?: string;
}

/**
 * Deterministic 0-100 Hot/Warm/Cold buyer qualification scorer used uniformly across
 * WhatsApp Bot, Voice AI, Website Lead forms, and Admin Follow-Ups.
 */
export function scoreLeadTier(input: {
  division?: string;
  leadType?: VoiceLeadType;
  shopName?: string;
  productSummary?: string;
  text?: string;
  estimatedTotalInr?: number;
  pincode?: string;
  district?: string;
  qtyBracket?: string;
  need?: string;
  ctwaClid?: string;
  adSourceId?: string;
  refTag?: string;
  utmCampaign?: string;
  willingnessScore?: number;
  optedOut?: boolean;
  callbackRequested?: boolean;
  confirmed?: boolean;
}): { leadScore: number; leadTier: LeadQualityTier; reasons: string[] } {
  if (input.optedOut) {
    return { leadScore: 0, leadTier: "cold", reasons: ["opted_out"] };
  }

  let score = 15;
  const reasons: string[] = [];
  const hay = `${input.division || ""} ${input.productSummary || ""} ${input.text || ""}`.toLowerCase();

  if (
    input.leadType === "wholesale_qualify" ||
    input.leadType === "digital_qualify" ||
    /(wholesale|bulk|dealer|moq|digital|website|reel|ads)/i.test(hay)
  ) {
    score += 25;
    reasons.push("high_margin_segment");
  } else if (/(charger|neckband|earbud|bangle|necklace|lamp|star|tree|showpiece|price|விலை|ஆர்டர்)/i.test(hay)) {
    score += 15;
    reasons.push("product_intent");
  }

  if (input.ctwaClid || input.adSourceId || input.refTag || input.utmCampaign) {
    score += 15;
    reasons.push(input.ctwaClid ? "ctwa_ad_referral" : input.refTag ? `ref_${input.refTag}` : "campaign_attributed");
  }

  if (input.shopName) {
    score += 15;
    reasons.push("shop_name_shared");
  }
  if (input.pincode || input.district) {
    score += 20;
    reasons.push("location_qualified");
  }
  if (input.qtyBracket) {
    score += /50\+|25|bulk/i.test(input.qtyBracket) ? 30 : 20;
    reasons.push(`qty_${input.qtyBracket}`);
  }
  if (input.need) {
    score += 20;
    reasons.push(`need_${input.need}`);
  }
  if (Number(input.estimatedTotalInr || 0) >= 2000) {
    score += 25;
    reasons.push("high_value_order");
  } else if (Number(input.estimatedTotalInr || 0) >= 499) {
    score += 10;
    reasons.push("free_delivery_tier");
  }
  if (input.callbackRequested || Number(input.willingnessScore || 0) >= 80 || input.confirmed) {
    score += 25;
    reasons.push("closing_willingness");
  }

  const bounded = Math.max(0, Math.min(100, Math.round(score)));
  const leadTier: LeadQualityTier = bounded >= 75 ? "hot" : bounded >= 40 ? "warm" : "cold";
  return { leadScore: bounded, leadTier, reasons };
}

/**
 * Persists structured 2-tap qualification & attribution updates onto both
 * `leads/{leadId}` and any active `voice/queue/{queueId}` record.
 */
export async function recordLeadQualificationSignal(input: {
  phone?: string;
  leadId?: string;
  division?: string;
  shopName?: string;
  productSummary?: string;
  qualifiedFields?: QualifiedLeadFields;
  attribution?: {
    adSourceId?: string;
    adHeadline?: string;
    adSourceUrl?: string;
    ctwaClid?: string;
    utmSource?: string;
    utmCampaign?: string;
    refTag?: string;
  };
  willingnessScore?: number;
  nowMs?: number;
  dryRun?: boolean;
}): Promise<{ leadScore: number; leadTier: LeadQualityTier; reasons: string[] }> {
  const nowMs = input.nowMs ?? Date.now();
  const norm = normalizeIndianPhone(input.phone);
  const scored = scoreLeadTier({
    division: input.division,
    shopName: input.shopName,
    productSummary: input.productSummary,
    pincode: input.qualifiedFields?.pincode,
    district: input.qualifiedFields?.district,
    qtyBracket: input.qualifiedFields?.qtyBracket,
    need: input.qualifiedFields?.need,
    ctwaClid: input.attribution?.ctwaClid,
    adSourceId: input.attribution?.adSourceId,
    refTag: input.attribution?.refTag,
    utmCampaign: input.attribution?.utmCampaign,
    willingnessScore: input.willingnessScore,
  });

  const sharedPatch: Record<string, unknown> = {
    leadScore: scored.leadScore,
    leadTier: scored.leadTier,
    leadTierReasons: scored.reasons,
    updatedAt: nowMs,
  };
  if (input.qualifiedFields) {
    sharedPatch.qualifiedFields = { ...input.qualifiedFields, updatedAt: nowMs };
    if (input.qualifiedFields.pincode) sharedPatch.pincode = input.qualifiedFields.pincode;
    if (input.qualifiedFields.district) sharedPatch.district = input.qualifiedFields.district;
    if (input.qualifiedFields.qtyBracket) sharedPatch.qtyBracket = input.qualifiedFields.qtyBracket;
    if (input.qualifiedFields.need) sharedPatch.need = input.qualifiedFields.need;
  }
  if (input.attribution?.ctwaClid) sharedPatch.ctwaClid = input.attribution.ctwaClid;
  if (input.attribution?.adSourceId) sharedPatch.adSourceId = input.attribution.adSourceId;
  if (input.attribution?.adHeadline) sharedPatch.adHeadline = input.attribution.adHeadline;
  if (input.attribution?.adSourceUrl) sharedPatch.adSourceUrl = input.attribution.adSourceUrl;
  if (input.attribution?.utmSource) sharedPatch.utmSource = input.attribution.utmSource;
  if (input.attribution?.utmCampaign) sharedPatch.utmCampaign = input.attribution.utmCampaign;
  if (input.attribution?.refTag) sharedPatch.refTag = input.attribution.refTag;

  if (input.leadId) {
    const leadPatch: Record<string, unknown> = { ...sharedPatch };
    if (scored.leadTier === "hot") {
      leadPatch.status = "qualified";
    }
    await activeStorage.patch(`leads/${safeKey(input.leadId)}`, leadPatch).catch(() => false);
  }

  if (norm) {
    const queue = await listVoiceQueue();
    const activeItem = queue.find(
      (q) =>
        normalizeIndianPhone(q.customerPhone) === norm &&
        q.status !== "confirmed" &&
        q.status !== "no_call"
    );
    if (activeItem) {
      await activeStorage
        .patch(`voice/queue/${safeKey(activeItem.orderId)}`, sharedPatch)
        .catch(() => false);
    }
  }

  if (scored.leadTier === "hot") {
    const metaSender = activeStorage.sendMetaConversion || sendMetaServerConversion;
    const dedupeKey = input.leadId || norm || String(nowMs);
    await metaSender({
      eventName: "Lead",
      eventId: `qualified_${dedupeKey}`,
      value: 0,
      currency: "INR",
      contentName: input.productSummary || "Qualified Lead",
      contentCategory: input.division || "retail",
      leadTier: scored.leadTier,
      leadScore: scored.leadScore,
      phone: norm || undefined,
      externalId: input.leadId || norm || undefined,
      ctwaClid: input.attribution?.ctwaClid,
      actionSource: input.attribution?.ctwaClid ? "business_messaging" : "system_generated",
      dryRun: Boolean(input.dryRun),
    }).catch(() => null);
  }

  return scored;
}

export function inferVoiceLeadType(raw: {
  division?: string;
  page?: string;
  source?: string;
  productSummary?: string;
}): VoiceLeadType {
  const hay = `${raw.division || ""} ${raw.page || ""} ${raw.source || ""} ${raw.productSummary || ""}`.toLowerCase();
  if (/(wholesale|bulk|dealer|shopkeeper|distributor)/.test(hay)) return "wholesale_qualify";
  if (/(digital|website|nexus|reel|ads|seo|marketing)/.test(hay)) return "digital_qualify";
  if (/(jewel|necklace|bangle|earring|gold)/.test(hay)) return "jewellery_enquiry";
  if (/(mobile|smartphone|charger|earbud|neckband)/.test(hay)) return "mobiles_enquiry";
  if (/(whatsapp)/.test(hay)) return "whatsapp_enquiry";
  return "hot_deals_enquiry";
}

/**
 * Fires an immediate outbound voice call (~15s speed-to-lead) when auto-calling
 * is enabled, inside IST 9 AM - 8 PM, and daily cap has capacity.
 */
export async function tryInstantVoiceDispatchForQueueItem(
  item: VoiceQueueItem,
  nowMs = Date.now(),
  options: { bypassWhatsAppFirstGate?: boolean } = {}
): Promise<{ attempted: boolean; ok: boolean; reason?: string; providerCallId?: string }> {
  const config = await getVoiceConfig();
  if (
    config.outreachMode === "whatsapp_first" &&
    !options.bypassWhatsAppFirstGate &&
    item.outreachStage !== "call_promoted"
  ) {
    return { attempted: false, ok: false, reason: "whatsapp_first_priority" };
  }
  if (item.status !== "queued") {
    return { attempted: false, ok: false, reason: item.eligibilityReason };
  }

  if (!config.enabled) {
    return { attempted: false, ok: false, reason: "auto_call_kill_switch_off" };
  }
  if (config.provider === "mock" || process.env.VOICE_CALLS_ENABLED !== "true") {
    return { attempted: false, ok: false, reason: "telephony_not_enabled" };
  }

  const ist = computeIstTimeParts(nowMs, config.callingHoursIst.start, config.callingHoursIst.end);
  if (!ist.inCallingWindow) {
    return { attempted: false, ok: false, reason: "outside_ist_calling_hours" };
  }

  const usedToday = await countCallsToday(nowMs);
  if (usedToday >= config.dailyCallLimit) {
    return { attempted: false, ok: false, reason: "daily_call_limit_reached" };
  }

  if (config.provider === "bolna") {
    const wallet = await fetchBolnaWalletStatus({ nowMs });
    if (wallet.ok && wallet.lowBalance) {
      return { attempted: false, ok: false, reason: "bolna_low_credits" };
    }
  }

  const dispatched = await dispatchRealMobileVoiceCall(item.orderId, {
    provider: config.provider,
    mode: "instant_lead",
    nowMs,
  });

  return {
    attempted: true,
    ok: dispatched.ok,
    reason: dispatched.reason,
    providerCallId: dispatched.providerCallId,
  };
}

/**
 * Idempotently ingests any website/wholesale/division/WhatsApp enquiry or lead into
 * `voice/queue` and optionally dispatches an instant AI sales call.
 */
export async function enqueueLeadForVoiceCall(
  input: VoiceLeadInput,
  options: {
    nowMs?: number;
    tryInstantDispatch?: boolean;
    forceRequeue?: boolean;
    forceDirectCall?: boolean;
  } = {}
): Promise<{
  ok: boolean;
  duplicate?: boolean;
  queued?: boolean;
  waOutreachSent?: boolean;
  instantDispatched?: boolean;
  instantReason?: string;
  providerCallId?: string;
  reason: string;
  queueId?: string;
  item?: VoiceQueueItem;
}> {
  const nowMs = options.nowMs ?? Date.now();
  const rawLeadId =
    isValidOrderId(input.leadId)
      ? input.leadId.trim()
      : `ld_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

  const existingLead = await activeStorage
    .get<Record<string, unknown>>(`leads/${safeKey(rawLeadId)}`)
    .catch(() => null);

  const queueId = `lead_${rawLeadId}`;
  const qKey = safeKey(queueId);
  const existingQueue = await activeStorage.get<VoiceQueueItem>(`voice/queue/${qKey}`);

  if (existingQueue && !options.forceRequeue) {
    return {
      ok: true,
      duplicate: true,
      queued: existingQueue.status === "queued" || existingQueue.status === "retry_eligible",
      instantDispatched: false,
      reason: "already_queued",
      queueId,
      item: existingQueue,
    };
  }

  const customerName =
    String(input.name || existingLead?.name || "Valued Customer").trim() || "Valued Customer";
  const rawPhone = String(input.phone || existingLead?.mobile || existingLead?.phone || "").trim();
  const normalizedPhone = normalizeIndianPhone(rawPhone);
  const addressParts = [
    input.address || existingLead?.address,
    input.district || existingLead?.district,
  ]
    .map((x) => String(x || "").trim())
    .filter(Boolean);
  const customerAddress = addressParts.join(", ") || undefined;
  const shopName = String(input.shopName || existingLead?.shopName || "").trim() || undefined;
  const division = String(input.division || existingLead?.division || "").trim();
  const page = String(input.page || existingLead?.page || "").trim();
  const source = String(input.source || existingLead?.source || page || "website_enquiry").trim();
  const productSummary =
    String(
      input.productSummary ||
        input.interest ||
        existingLead?.productSummary ||
        existingLead?.interest ||
        (page === "wholesale" || division === "wholesale"
          ? "Wholesale Bulk Deal Enquiry"
          : "YAGA Product Offer Enquiry")
    ).trim();

  const leadType = inferVoiceLeadType({ division, page, source, productSummary });
  const consentGranted =
    input.consent !== false && existingLead?.consent !== false;

  const config = await getVoiceConfig();
  const ist = computeIstTimeParts(nowMs, config.callingHoursIst.start, config.callingHoursIst.end);

  let status: VoiceQueueStatus = "queued";
  let eligibilityReason = "eligible";
  let consentStatus: VoiceQueueItem["consentStatus"] = consentGranted ? "granted" : "missing";

  if (!normalizedPhone) {
    status = "no_call";
    eligibilityReason = "invalid_phone";
  } else if (await isPhoneOptedOut(normalizedPhone)) {
    status = "no_call";
    eligibilityReason = "customer_opted_out";
    consentStatus = "withdrawn";
  } else if (!consentGranted) {
    status = "no_call";
    eligibilityReason = "consent_missing";
  } else if (!ist.inCallingWindow) {
    eligibilityReason = "scheduled_for_ist_window";
  }

  const scoredLead = scoreLeadTier({
    division,
    leadType,
    shopName,
    productSummary,
    estimatedTotalInr: Math.max(0, Number(input.estimatedTotalInr) || 0),
    pincode: input.qualifiedFields?.pincode,
    district: input.district || input.qualifiedFields?.district,
    qtyBracket: input.qualifiedFields?.qtyBracket,
    need: input.qualifiedFields?.need,
    ctwaClid: input.ctwaClid,
    adSourceId: input.adSourceId,
    refTag: input.refTag,
    utmCampaign: input.utmCampaign,
    optedOut: eligibilityReason === "customer_opted_out",
  });

  if (!existingLead) {
    await activeStorage
      .set(`leads/${safeKey(rawLeadId)}`, {
        leadId: rawLeadId,
        page: page || division || "website",
        name: customerName,
        mobile: normalizedPhone || rawPhone,
        address: customerAddress || "",
        shopName: shopName || "",
        division: division || "retail",
        productSummary,
        source,
        ...(input.adSourceId ? { adSourceId: input.adSourceId } : {}),
        ...(input.adHeadline ? { adHeadline: input.adHeadline } : {}),
        ...(input.adSourceUrl ? { adSourceUrl: input.adSourceUrl } : {}),
        ...(input.ctwaClid ? { ctwaClid: input.ctwaClid } : {}),
        ...(input.utmSource ? { utmSource: input.utmSource } : {}),
        ...(input.utmCampaign ? { utmCampaign: input.utmCampaign } : {}),
        ...(input.refTag ? { refTag: input.refTag } : {}),
        ...(input.qualifiedFields ? { qualifiedFields: input.qualifiedFields } : {}),
        leadScore: scoredLead.leadScore,
        leadTier: scoredLead.leadTier,
        leadTierReasons: scoredLead.reasons,
        consent: consentGranted,
        status: scoredLead.leadTier === "hot" ? "qualified" : "new",
        voiceQueueId: queueId,
        createdAt: nowMs,
        updatedAt: nowMs,
      })
      .catch(() => false);
  } else {
    await activeStorage
      .patch(`leads/${safeKey(rawLeadId)}`, {
        voiceQueueId: queueId,
        voiceQueuedAt: nowMs,
        leadScore: scoredLead.leadScore,
        leadTier: scoredLead.leadTier,
        leadTierReasons: scoredLead.reasons,
        ...(input.ctwaClid ? { ctwaClid: input.ctwaClid } : {}),
        ...(input.refTag ? { refTag: input.refTag } : {}),
      })
      .catch(() => false);
  }

  const useWaFirst = config.outreachMode === "whatsapp_first" && !options.forceDirectCall;
  if (status === "queued" && useWaFirst) {
    status = "awaiting_wa_template";
    eligibilityReason = "whatsapp_first_priority";
  }

  let item: VoiceQueueItem = {
    orderId: queueId,
    idempotencyKey: `voice_lead_${rawLeadId}`,
    entityType: "lead",
    leadId: rawLeadId,
    leadType,
    shopName,
    leadSource: source,
    customerName,
    customerPhone: normalizedPhone || "",
    phoneMasked: maskPhoneNumber(normalizedPhone || rawPhone),
    customerAddress,
    productSummary,
    approvedOrderTotal: Math.max(0, Number(input.estimatedTotalInr) || 0),
    orderStatusAtQueue: String(existingLead?.status || (scoredLead.leadTier === "hot" ? "qualified" : "new")),
    leadScore: scoredLead.leadScore,
    leadTier: scoredLead.leadTier,
    leadTierReasons: scoredLead.reasons,
    ...(input.adSourceId ? { adSourceId: input.adSourceId } : {}),
    ...(input.adHeadline ? { adHeadline: input.adHeadline } : {}),
    ...(input.adSourceUrl ? { adSourceUrl: input.adSourceUrl } : {}),
    ...(input.ctwaClid ? { ctwaClid: input.ctwaClid } : {}),
    ...(input.utmSource ? { utmSource: input.utmSource } : {}),
    ...(input.utmCampaign ? { utmCampaign: input.utmCampaign } : {}),
    ...(input.refTag ? { refTag: input.refTag } : {}),
    ...(input.qualifiedFields ? { qualifiedFields: input.qualifiedFields } : {}),
    ...(input.fbp ? { fbp: input.fbp } : {}),
    ...(input.fbc ? { fbc: input.fbc } : {}),
    status,
    eligibilityReason,
    outreachStage: useWaFirst ? "wa_template" : "direct_call",
    slaDueAt:
      status === "awaiting_wa_template" || status === "queued"
        ? nowMs + config.slaHours * 3_600_000
        : existingQueue?.slaDueAt,
    assignedTo:
      typeof existingLead?.assignedTo === "string"
        ? String(existingLead.assignedTo)
        : existingQueue?.assignedTo,
    consentStatus,
    consentVersion: consentGranted ? "yaga_lead_callback_v1" : undefined,
    consentedAt: consentGranted ? nowMs : undefined,
    attempts: existingQueue?.attempts || 0,
    maxAttempts: config.maxAttempts,
    scheduledAt: ist.inCallingWindow ? nowMs : ist.nextWindowStartMs,
    createdAt: existingQueue?.createdAt || nowMs,
    updatedAt: nowMs,
  };

  await activeStorage.set(`voice/queue/${qKey}`, item);

  let waOutreachSent = false;
  let instantDispatched = false;
  let instantReason: string | undefined;
  let providerCallId: string | undefined;

  if (options.tryInstantDispatch !== false && useWaFirst && item.status === "awaiting_wa_template") {
    const waRes = await startWhatsAppVoiceOutreachForItem(item, { nowMs }).catch((err) => ({
      ok: false,
      audioSent: false,
      templateSent: false,
      textSent: false,
      reason: err instanceof Error ? err.message : "whatsapp_outreach_error",
      item,
    }));
    if (waRes.item) item = waRes.item;
    waOutreachSent = Boolean(waRes.audioSent || waRes.templateSent || waRes.textSent);
    instantReason = waRes.reason;
    eligibilityReason = waRes.reason || eligibilityReason;
  } else if (options.tryInstantDispatch !== false && item.status === "queued") {
    const instant = await tryInstantVoiceDispatchForQueueItem(item, nowMs, {
      bypassWhatsAppFirstGate: Boolean(options.forceDirectCall),
    }).catch((err) => ({
      attempted: false,
      ok: false,
      reason: err instanceof Error ? err.message : "instant_dispatch_error",
      providerCallId: undefined,
    }));
    instantDispatched = instant.ok;
    instantReason = instant.reason;
    providerCallId = instant.providerCallId;
  }

  return {
    ok: true,
    queued:
      item.status === "queued" ||
      item.status === "awaiting_wa_template" ||
      item.status === "awaiting_wa_response",
    waOutreachSent,
    instantDispatched,
    instantReason,
    providerCallId,
    reason: eligibilityReason,
    queueId,
    item,
  };
}

/**
 * Polls Bolna execution logs for calls stuck in `calling` past `staleAfterMs`
 * (e.g. if a webhook was missed), capturing final status, transcript & real credits.
 */
export async function reconcileStaleVoiceCalls(options: {
  staleAfterMs?: number;
  nowMs?: number;
  limit?: number;
} = {}): Promise<{ checked: number; reconciled: number }> {
  if (!process.env.BOLNA_API_KEY?.trim()) {
    return { checked: 0, reconciled: 0 };
  }

  const nowMs = options.nowMs ?? Date.now();
  const staleAfterMs = options.staleAfterMs ?? 180_000;
  const maxBatch = options.limit ?? 8;

  const [queue, logs] = await Promise.all([listVoiceQueue(), listVoiceLogs()]);
  const logByCallId = new Map(logs.map((l) => [l.callId, l]));

  const pendingCalls = queue
    .filter(
      (q) =>
        q.status === "calling" &&
        q.lastCallId &&
        nowMs - (q.updatedAt || q.createdAt || 0) >= staleAfterMs
    )
    .slice(0, maxBatch);

  let checked = 0;
  let reconciled = 0;

  for (const qItem of pendingCalls) {
    const callLog = logByCallId.get(qItem.lastCallId!);
    if (!callLog || callLog.provider !== "bolna" || !callLog.providerCallId) continue;

    checked += 1;
    const detail = await fetchBolnaExecutionDetail(callLog.providerCallId);
    if (!detail.ok || !detail.terminal) continue;

    const applied = await applyCallOutcome({
      orderId: qItem.orderId,
      callId: callLog.callId,
      eventId: `reconcile_${callLog.providerCallId}`,
      provider: "bolna",
      providerCallId: callLog.providerCallId,
      outcome: detail.outcome || "unclear",
      summary: detail.summary || `Reconciled Bolna status: ${detail.status || "completed"}`,
      customerIntent: detail.intent,
      durationSeconds: detail.durationSeconds,
      transcript: detail.transcript,
      costAmount: detail.totalCostCredits,
      costCurrency: "CREDITS",
      mode: "queue_cron",
      nowMs,
    });
    if (applied.ok && !applied.duplicate) {
      reconciled += 1;
    }
  }

  return { checked, reconciled };
}

const WHATSAPP_24H_WINDOW_MS = 23.5 * 60 * 60 * 1000;

export type WillingnessDecision =
  | "promote_to_call"
  | "schedule_callback"
  | "close_zero_cost"
  | "send_voice_intro"
  | "keep_nurturing"
  | "opt_out";

export interface WillingnessEvaluation {
  decision: WillingnessDecision;
  score: number;
  reason: string;
  scheduledAtMs?: number;
  labelIst?: string;
}

export interface UnifiedFollowUpRow {
  phone: string;
  phoneMasked: string;
  customerName: string;
  bucket: "sla_overdue" | "due_today" | "willing_hot" | "awaiting_wa" | "resolved";
  slaOverdue: boolean;
  slaHoursElapsed: number;
  primaryType: "order" | "lead";
  primaryId: string;
  queueId?: string;
  leadId?: string;
  orderId?: string;
  productSummary: string;
  totalInr: number;
  statusLabel: string;
  outreachStage?: string;
  willingnessScore?: number;
  willingnessReason?: string;
  leadScore?: number;
  leadTier?: LeadQualityTier;
  refTag?: string;
  ctwaClid?: string;
  assignedTo?: string;
  nextFollowUpAt?: number;
  scheduledAt?: number;
  staffNote?: string;
  lastWaSnippet?: string;
  waTouchCount?: number;
  createdAt: number;
  updatedAt: number;
}

export interface Customer360TimelineEvent {
  at: number;
  channel: "order" | "lead" | "whatsapp" | "voice_call" | "staff_note";
  title: string;
  detail: string;
  status?: string;
}

export interface Customer360Summary {
  phone: string;
  phoneMasked: string;
  customerName: string;
  assignedTo?: string;
  nextFollowUpAt?: number;
  staffNote?: string;
  ordersCount: number;
  leadsCount: number;
  waMessagesCount: number;
  voiceCallsCount: number;
  timeline: Customer360TimelineEvent[];
}

export async function hasOpenWhatsApp24hWindow(
  normalizedPhone: string,
  nowMs = Date.now()
): Promise<boolean> {
  if (!normalizedPhone) return false;
  const chat = await activeStorage
    .get<{
      profile?: { lastInboundAt?: number };
      messages?: Record<string, { direction?: string; timestamp?: number }>;
    }>(`whatsapp/chats/${safeKey(normalizedPhone)}`)
    .catch(() => null);
  if (!chat) return false;
  let lastIn = Number(chat.profile?.lastInboundAt || 0);
  if (!lastIn && chat.messages) {
    for (const m of Object.values(chat.messages)) {
      if (m?.direction === "in" && Number(m.timestamp) > lastIn) {
        lastIn = Number(m.timestamp);
      }
    }
  }
  return lastIn > 0 && nowMs - lastIn >= 0 && nowMs - lastIn <= WHATSAPP_24H_WINDOW_MS;
}

function buildWhatsAppVoiceOutreachCopy(item: VoiceQueueItem): {
  spokenTamil: string;
  caption: string;
  buttons: WhatsAppReplyButton[];
} {
  const name = item.customerName || "நண்பரே";
  const product = item.productSummary || "YAGA Special Offer";
  const isLead = item.entityType === "lead";
  const pricePhrase =
    item.approvedOrderTotal > 0 ? `மொத்த தொகை ${item.approvedOrderTotal} ரூபாய்.` : "";

  const spokenTamil = isLead
    ? `வணக்கம் ${name}! யாகா மார்ட்ல இருந்து பேசுறோம். ${product} பத்தின உங்க enquiry கிடைச்சது. ${pricePhrase} உடனே விலை, டிஸ்கவுண்ட், டெலிவரி விவரம் தெரிஞ்சுக்கணும்னா கீழ உள்ள Call பண்ணுங்க பட்டனை அழுத்துங்க, இல்ல Voice message-ல சொல்லுங்க.`
    : `வணக்கம் ${name}! யாகா ஹாட் டீல்ஸ்ல இருந்து பேசுறோம். உங்க ${product} ஆர்டர் கிடைச்சது. ${pricePhrase} ஆர்டரை உறுதி செய்ய Confirm அழுத்துங்க, இல்ல பேசணும்னா Call பண்ணுங்க பட்டனை அழுத்துங்க.`;

  const caption =
    (isLead
      ? `🎙️ *YAGA Sales — ${product}*\nவணக்கம் ${name}! விவரம் கேட்க மேலே உள்ள Tamil Voice Note-ஐ கேளுங்கள்.`
      : `🎙️ *YAGA Order (#${item.orderId.slice(0, 8)}) — ${product}*\n${
          item.approvedOrderTotal > 0 ? `Total: *₹${item.approvedOrderTotal.toLocaleString("en-IN")}*\n` : ""
        }உறுதி செய்ய அல்லது பேச கீழே தட்டவும்:`);

  const buttons: WhatsAppReplyButton[] = [
    { id: "vo_confirm", title: isLead ? "✅ Yes Interested" : "✅ Confirm Order" },
    { id: "vo_call_me", title: "📞 Call Me Now" },
    { id: "vo_details", title: "💬 Ask Price/Info" },
  ];

  return { spokenTamil, caption, buttons };
}

/**
 * Priority #1 WhatsApp Voice Outreach for any Order or Lead.
 * Sends Chirp 3 HD Tamil Voice Recording + Quick Reply Buttons when the 24h WA window
 * is open, or falls back to a pre-approved Meta Utility Template when configured.
 */
export async function startWhatsAppVoiceOutreachForItem(
  itemOrOrderId: VoiceQueueItem | string,
  options: {
    nowMs?: number;
    assumeWindowOpen?: boolean;
    dryRun?: boolean;
  } = {}
): Promise<{
  ok: boolean;
  audioSent: boolean;
  templateSent: boolean;
  textSent: boolean;
  reason: string;
  item?: VoiceQueueItem;
}> {
  const nowMs = options.nowMs ?? Date.now();
  const item =
    typeof itemOrOrderId === "string"
      ? await activeStorage.get<VoiceQueueItem>(`voice/queue/${safeKey(itemOrOrderId)}`)
      : itemOrOrderId;

  if (!item || !item.customerPhone) {
    return {
      ok: false,
      audioSent: false,
      templateSent: false,
      textSent: false,
      reason: "invalid_queue_item_or_phone",
    };
  }

  const config = await getVoiceConfig();
  const dryRun = options.dryRun ?? false;
  const windowOpen =
    options.assumeWindowOpen || (await hasOpenWhatsApp24hWindow(item.customerPhone, nowMs));
  const templateName =
    config.waInitTemplateName || (process.env.WHATSAPP_VOICE_INIT_TEMPLATE || "").trim();

  if (windowOpen) {
    const copy = buildWhatsAppVoiceOutreachCopy(item);
    const delivered = await sendTamilVoiceAndTextToWhatsApp(
      item.customerPhone,
      copy.spokenTamil,
      copy.caption,
      dryRun
    );
    const btnFn = activeStorage.sendWhatsAppButtons || sendWhatsAppButtons;
    await btnFn(
      item.customerPhone,
      "👇 ஒரே தட்டில் உங்கள் விருப்பத்தைத் தேர்ந்தெடுக்கவும்:",
      copy.buttons,
      dryRun
    ).catch(() => null);

    if (item.entityType !== "lead") {
      await activeStorage.set(`voice/whatsappSessions/${safeKey(item.customerPhone)}`, {
        orderId: item.orderId,
        phone: item.customerPhone,
        active: true,
        turnNumber: 1,
        transcript: [{ speaker: "agent", text: copy.spokenTamil, occurredAt: nowMs }],
        startedAt: nowMs,
        updatedAt: nowMs,
      });
    }

    const patched: VoiceQueueItem = {
      ...item,
      status: "awaiting_wa_response",
      outreachStage: "wa_voice",
      waAudioSentAt: nowMs,
      waWindowOpen: true,
      eligibilityReason: "whatsapp_first_voice_sent",
      slaDueAt: item.slaDueAt || nowMs + config.slaHours * 3_600_000,
      updatedAt: nowMs,
    };
    await activeStorage.set(`voice/queue/${safeKey(item.orderId)}`, patched);

    return {
      ok: Boolean(delivered.audioResult?.ok || delivered.textResult.ok),
      audioSent: Boolean(delivered.audioResult?.ok && !delivered.audioResult?.skipped),
      templateSent: false,
      textSent: Boolean(delivered.textResult.ok && !delivered.textResult.skipped),
      reason: "whatsapp_first_voice_sent",
      item: patched,
    };
  }

  if (templateName) {
    const tplFn = activeStorage.sendWhatsAppTemplate || sendWhatsAppTemplate;
    const tplLang = (process.env.WHATSAPP_VOICE_INIT_TEMPLATE_LANG || "en").trim() || "en";
    const tplRes = await tplFn(
      item.customerPhone,
      templateName,
      tplLang,
      [item.customerName || "Customer", item.productSummary || "YAGA Offer"],
      dryRun
    );
    const patched: VoiceQueueItem = {
      ...item,
      status: "awaiting_wa_template",
      outreachStage: "wa_template",
      waTemplateSentAt: nowMs,
      waWindowOpen: false,
      eligibilityReason: tplRes.ok ? "whatsapp_template_sent" : "whatsapp_template_failed",
      lastError: tplRes.ok ? undefined : tplRes.reason,
      slaDueAt: item.slaDueAt || nowMs + config.slaHours * 3_600_000,
      updatedAt: nowMs,
    };
    await activeStorage.set(`voice/queue/${safeKey(item.orderId)}`, patched);
    return {
      ok: tplRes.ok,
      audioSent: false,
      templateSent: Boolean(tplRes.ok && !tplRes.skipped),
      textSent: false,
      reason: tplRes.ok ? "whatsapp_template_sent" : tplRes.reason || "whatsapp_template_failed",
      item: patched,
    };
  }

  const waitingItem: VoiceQueueItem = {
    ...item,
    status: "awaiting_wa_template",
    outreachStage: "wa_template",
    waWindowOpen: false,
    eligibilityReason: "awaiting_wa_window_or_template",
    slaDueAt: item.slaDueAt || nowMs + config.slaHours * 3_600_000,
    updatedAt: nowMs,
  };
  await activeStorage.set(`voice/queue/${safeKey(item.orderId)}`, waitingItem);
  return {
    ok: true,
    audioSent: false,
    templateSent: false,
    textSent: false,
    reason: "awaiting_wa_window_or_template",
    item: waitingItem,
  };
}

/**
 * Scores an inbound WhatsApp reply / button tap / voice-note transcript to decide
 * whether to trigger a paid Bolna mobile call, close for ₹0 on WhatsApp, or keep nurturing.
 */
export function evaluateWhatsAppClosingWillingness(input: {
  text?: string;
  interactiveId?: string;
  totalInr?: number;
  entityType?: "order" | "lead";
  leadType?: VoiceLeadType;
  config?: Pick<VoiceConfig, "highValueAutoCallMinInr"> & {
    callingHoursIst?: { start: number; end: number };
  };
  nowMs?: number;
}): WillingnessEvaluation {
  const id = String(input.interactiveId || "").trim().toLowerCase();
  const text = String(input.text || "").trim();
  const lower = text.toLowerCase();
  const nowMs = input.nowMs ?? Date.now();
  const highValueMin = input.config?.highValueAutoCallMinInr ?? 2000;
  const isWholesaleOrHigh =
    input.leadType === "wholesale_qualify" ||
    Number(input.totalInr || 0) >= highValueMin;

  if (
    /^(stop|unsubscribe|cancel order|not interested|no need|wrong number)$/i.test(lower) ||
    /(வேண்டாம்|கேன்சல்|தேவையில்லை)/i.test(text)
  ) {
    return { decision: "opt_out", score: 0, reason: "customer_declined_or_stop" };
  }

  if (
    id === "vo_hear_voice" ||
    /hear\s*voice|voice\s*details|தமிழ்\s*ஆடியோ/i.test(text)
  ) {
    return { decision: "send_voice_intro", score: 60, reason: "template_voice_optin" };
  }

  // Schedule for exact requested IST time (e.g. "call me tomorrow", "நாளை காலை", "evening 6 PM")
  // before immediate cold dialing so "tomorrow" never dials right now.
  const scheduledCb = parseRequestedCallbackIstMs(
    text,
    nowMs,
    input.config?.callingHoursIst || { start: 9, end: 20 }
  );
  if (scheduledCb && id !== "vo_call_me") {
    return {
      decision: "schedule_callback",
      score: 85,
      reason: `wa_callback:${scheduledCb.labelIst}`,
      scheduledAtMs: scheduledCb.scheduledAtMs,
      labelIst: scheduledCb.labelIst,
    };
  }

  if (
    id === "vo_call_me" ||
    id === "qual_ws_50_plus" ||
    /(call\s*me|please\s*call|phone\s*call|call\s*now|கால்\s*பண்ணு|கூப்பிடு|பேசுங்க|ஃபோன்|எனக்கு\s*பேசணும்)/i.test(
      text
    )
  ) {
    return {
      decision: "promote_to_call",
      score: 100,
      reason: id === "qual_ws_50_plus" ? "qualified_wholesale_50_plus" : "requested_call",
    };
  }

  if (id === "qual_ws_10_25" || id === "qual_ws_25_50" || id.startsWith("qual_dig_")) {
    return {
      decision: "keep_nurturing",
      score: id === "qual_ws_25_50" ? 78 : 70,
      reason: `micro_qualified:${id}`,
    };
  }

  if (/^[1-9]\d{5}$/.test(text)) {
    return {
      decision: "keep_nurturing",
      score: 82,
      reason: `pincode_qualified:${text}`,
    };
  }

  if (
    id === "vo_details" ||
    /(price|discount|offer|final\s*rate|wholesale|bulk|moq|stock|deliver|when|shipping|cod|warranty|quality|விலை|டிஸ்கவுண்ட்|குறைக்க|எப்போ|டெலிவரி|ஸ்டாக்|மொத்த)/i.test(
      text
    )
  ) {
    return { decision: "promote_to_call", score: 88, reason: "asking_closing_or_price_details" };
  }

  const isPositiveConfirm =
    id === "vo_confirm" ||
    /^(yes|ok|okay|sure|confirm|confirmed|interested|order|book|send|ஆமாம்|ஆம்|சரி|கன்பார்ம்|ஓகே)\b/i.test(
      text
    ) ||
    /(ஆமாம்.*confirm|yes.*confirm|want to buy|ready to order|வாங்கணும்)/i.test(text);

  if (isPositiveConfirm) {
    if (input.entityType === "lead" || isWholesaleOrHigh) {
      return {
        decision: "promote_to_call",
        score: 92,
        reason: input.entityType === "lead" ? "lead_interested_closing_call" : "high_value_verification_call",
      };
    }
    return {
      decision: "close_zero_cost",
      score: 96,
      reason: "clean_retail_confirm_zero_cost",
    };
  }

  return { decision: "keep_nurturing", score: 35, reason: "browsing_or_unclear_intent" };
}

/**
 * Evaluates a customer's incoming WhatsApp reply/voice-note against their newest
 * active `voice/queue` item, promoting to an instant Bolna mobile call ONLY when
 * closing willingness is detected.
 */
export async function handleWhatsAppEngagementForCustomer(input: {
  waId: string;
  customerText: string;
  interactiveId?: string;
  dryRun?: boolean;
  nowMs?: number;
}): Promise<{
  handled: boolean;
  decision?: WillingnessDecision;
  willingnessScore?: number;
  willingnessReason?: string;
  callDispatched?: boolean;
  callReason?: string;
  zeroCostConfirmed?: boolean;
  scheduledAtMs?: number;
  scheduledLabelIst?: string;
  replyText?: string;
  queueItem?: VoiceQueueItem;
}> {
  const nowMs = input.nowMs ?? Date.now();
  const norm = normalizeIndianPhone(input.waId);
  if (!norm) return { handled: false };

  const [config, queue] = await Promise.all([getVoiceConfig(), listVoiceQueue()]);
  const candidate = queue
    .filter(
      (q) =>
        normalizeIndianPhone(q.customerPhone) === norm &&
        (q.status === "awaiting_wa_template" ||
          q.status === "awaiting_wa_response" ||
          q.status === "callback_requested" ||
          q.status === "queued")
    )
    .sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))[0];

  if (!candidate) return { handled: false };

  const alreadyPromoted =
    candidate.outreachStage === "call_promoted" ||
    candidate.status === "callback_requested" ||
    candidate.status === "queued";

  const evaluation = evaluateWhatsAppClosingWillingness({
    text: input.customerText,
    interactiveId: input.interactiveId,
    totalInr: candidate.approvedOrderTotal,
    entityType: candidate.entityType || "order",
    leadType: candidate.leadType,
    config,
    nowMs,
  });

  // Never keep hijacking normal follow-up Q&A once a delayed/scheduled call is already queued:
  // only honor opt-out, explicit callback time changes, or explicit confirmation/call buttons.
  if (alreadyPromoted) {
    const isExplicitCallbackOrAction =
      evaluation.decision === "opt_out" ||
      evaluation.decision === "schedule_callback" ||
      String(input.interactiveId || "").toLowerCase() === "vo_call_me" ||
      String(input.interactiveId || "").toLowerCase() === "vo_confirm";
    if (!isExplicitCallbackOrAction) {
      return { handled: false };
    }
  }

  if (evaluation.decision === "send_voice_intro") {
    const sent = await startWhatsAppVoiceOutreachForItem(candidate, {
      nowMs,
      assumeWindowOpen: true,
      dryRun: Boolean(input.dryRun),
    });
    return {
      handled: true,
      decision: evaluation.decision,
      willingnessScore: evaluation.score,
      willingnessReason: evaluation.reason,
      replyText: sent.item?.lastSummary || "Tamil WhatsApp Voice sent.",
      queueItem: sent.item,
    };
  }

  if (evaluation.decision === "opt_out") {
    await activeStorage.patch(`voice/queue/${safeKey(candidate.orderId)}`, {
      status: "declined_review",
      willingnessScore: 0,
      willingnessReason: evaluation.reason,
      lastCustomerWaText: input.customerText.slice(0, 200),
      updatedAt: nowMs,
    });
    return { handled: false, decision: "opt_out" };
  }

  if (evaluation.decision === "close_zero_cost" && candidate.entityType !== "lead") {
    const callId = `wa_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const applied = await applyCallOutcome({
      orderId: candidate.orderId,
      callId,
      eventId: `ev_${callId}`,
      provider: "mock",
      providerCallId: `wa_zero_${callId}`,
      outcome: "confirmed",
      summary: `Confirmed for ₹0 via WhatsApp response: "${input.customerText.slice(0, 80)}"`,
      customerIntent: "confirm",
      durationSeconds: 0,
      transcript: [{ speaker: "customer", text: input.customerText, occurredAt: nowMs }],
      mode: "whatsapp_voice",
      nowMs,
      sendWhatsApp: true,
      whatsappDryRun: Boolean(input.dryRun),
    });
    await activeStorage.patch(`voice/queue/${safeKey(candidate.orderId)}`, {
      outreachStage: "wa_closed_zero_cost",
      willingnessScore: evaluation.score,
      willingnessReason: evaluation.reason,
      lastCustomerWaText: input.customerText.slice(0, 200),
      waWindowOpen: true,
      updatedAt: nowMs,
    });
    const replyText =
      `✅ *ஆர்டர் உறுதி செய்யப்பட்டது (#${candidate.orderId.slice(0, 8)})!*\n` +
      `மிக்க நன்றி ${candidate.customerName}! உங்கள் COD ஆர்டர் பேக்கிங் குழுவிற்கு அனுப்பப்பட்டுவிட்டது.`;
    return {
      handled: true,
      decision: "close_zero_cost",
      willingnessScore: evaluation.score,
      willingnessReason: evaluation.reason,
      zeroCostConfirmed: Boolean(applied.orderUpdated),
      callDispatched: false,
      replyText,
      queueItem: applied.queueItem,
    };
  }

  if (evaluation.decision === "schedule_callback" && evaluation.scheduledAtMs) {
    const scheduledQueue: VoiceQueueItem = {
      ...candidate,
      status: "callback_requested",
      outreachStage: "call_promoted",
      eligibilityReason: `wa_callback_scheduled:${evaluation.labelIst || "scheduled"}`,
      willingnessScore: evaluation.score,
      willingnessReason: evaluation.reason,
      lastCustomerWaText: input.customerText.slice(0, 240),
      waWindowOpen: true,
      maxAttempts: Math.max(candidate.maxAttempts || config.maxAttempts, (candidate.attempts || 0) + 2),
      nextFollowUpAt: evaluation.scheduledAtMs,
      scheduledAt: evaluation.scheduledAtMs,
      updatedAt: nowMs,
    };
    await activeStorage.set(`voice/queue/${safeKey(candidate.orderId)}`, scheduledQueue);

    if (candidate.leadId) {
      await activeStorage
        .patch(`leads/${safeKey(candidate.leadId)}`, {
          status: "callback",
          nextFollowUpAt: evaluation.scheduledAtMs,
          updatedAt: nowMs,
        })
        .catch(() => false);
    }

    const replyText =
      `📅 சரிங்க ${candidate.customerName}! *${evaluation.labelIst}*-க்கு எங்கள் YAGA Sales AI ` +
      `தானாகவே உங்கள் எண்ணிற்கு Call செய்யும். நன்றி!`;
    return {
      handled: true,
      decision: "schedule_callback",
      willingnessScore: evaluation.score,
      willingnessReason: evaluation.reason,
      callDispatched: false,
      scheduledAtMs: evaluation.scheduledAtMs,
      scheduledLabelIst: evaluation.labelIst,
      replyText,
      queueItem: scheduledQueue,
    };
  }

  const effectiveDecision =
    evaluation.decision === "keep_nurturing" &&
    config.callOnAnyWaResponse &&
    (candidate.outreachStage === "wa_voice" || candidate.status === "awaiting_wa_response")
      ? {
          decision: "promote_to_call" as WillingnessDecision,
          score: Math.max(evaluation.score, 80),
          reason: "wa_voice_response",
        }
      : {
          decision: evaluation.decision,
          score: evaluation.score,
          reason: evaluation.reason,
        };

  if (effectiveDecision.decision === "promote_to_call") {
    const delayMins = Math.max(0, Number(config.responseCallDelayMinutes ?? 60));
    const explicitCallNow =
      String(input.interactiveId || "").toLowerCase() === "vo_call_me" ||
      /\bcall\s*now\b/i.test(input.customerText || "");

    if (delayMins > 0 && !explicitCallNow) {
      const delayed = computeDelayedCallIstMs(nowMs, delayMins, config.callingHoursIst);
      const scheduled: VoiceQueueItem = {
        ...candidate,
        status: "callback_requested",
        outreachStage: "call_promoted",
        eligibilityReason: `wa_response_delayed_${delayMins}m:${effectiveDecision.reason}`,
        willingnessScore: effectiveDecision.score,
        willingnessReason: effectiveDecision.reason,
        lastCustomerWaText: input.customerText.slice(0, 240),
        waWindowOpen: true,
        maxAttempts: Math.max(candidate.maxAttempts || config.maxAttempts, (candidate.attempts || 0) + 2),
        nextFollowUpAt: delayed.scheduledAtMs,
        scheduledAt: delayed.scheduledAtMs,
        updatedAt: nowMs,
      };
      await activeStorage.set(`voice/queue/${safeKey(candidate.orderId)}`, scheduled);

      if (candidate.leadId) {
        await activeStorage
          .patch(`leads/${safeKey(candidate.leadId)}`, {
            status: "callback",
            willingnessScore: effectiveDecision.score,
            nextFollowUpAt: delayed.scheduledAtMs,
            updatedAt: nowMs,
          })
          .catch(() => false);
      }

      const delayLabel =
        delayMins >= 60 && delayMins % 60 === 0
          ? `${delayMins / 60} மணி நேரம்`
          : `${delayMins} நிமிடங்கள்`;
      const replyText =
        `🙏 மிக்க நன்றி ${candidate.customerName}! உங்கள் பதில் பதிவானது. ` +
        `இன்னும் *${delayLabel}* கழித்து (${delayed.labelIst}) எங்கள் YAGA Sales AI உங்கள் எண்ணிற்கு நேரடியாக Call செய்யும்.`;

      return {
        handled: true,
        decision: "promote_to_call",
        willingnessScore: effectiveDecision.score,
        willingnessReason: effectiveDecision.reason,
        callDispatched: false,
        scheduledAtMs: delayed.scheduledAtMs,
        scheduledLabelIst: delayed.labelIst,
        replyText,
        queueItem: scheduled,
      };
    }

    const promoted: VoiceQueueItem = {
      ...candidate,
      status: "queued",
      outreachStage: "call_promoted",
      eligibilityReason: `wa_willingness:${effectiveDecision.reason}`,
      willingnessScore: effectiveDecision.score,
      willingnessReason: effectiveDecision.reason,
      lastCustomerWaText: input.customerText.slice(0, 240),
      waWindowOpen: true,
      scheduledAt: nowMs,
      updatedAt: nowMs,
    };
    await activeStorage.set(`voice/queue/${safeKey(candidate.orderId)}`, promoted);

    if (candidate.leadId) {
      await activeStorage
        .patch(`leads/${safeKey(candidate.leadId)}`, {
          status: "qualified",
          willingnessScore: effectiveDecision.score,
          updatedAt: nowMs,
        })
        .catch(() => false);
    }

    const callRes = await tryInstantVoiceDispatchForQueueItem(promoted, nowMs, {
      bypassWhatsAppFirstGate: true,
    }).catch((err) => ({
      attempted: false,
      ok: false,
      reason: err instanceof Error ? err.message : "instant_dispatch_error",
    }));

    const replyText = callRes.ok
      ? `📞 மிக்க நன்றி ${candidate.customerName}! எங்கள் YAGA Sales AI இப்போது உங்கள் எண்ணிற்கு நேரடியாக call செய்கிறது — தயவுசெய்து எடுத்துப் பேசுங்கள்.`
      : `🙏 நன்றி ${candidate.customerName}! உங்கள் விருப்பம் பதிவு செய்யப்பட்டது — எங்கள் குழு / Voice Call உங்களை மிக விரைவில் தொடர்பு கொள்ளும்.`;

    return {
      handled: true,
      decision: "promote_to_call",
      willingnessScore: effectiveDecision.score,
      willingnessReason: effectiveDecision.reason,
      callDispatched: Boolean(callRes.ok),
      callReason: callRes.reason,
      replyText,
      queueItem: promoted,
    };
  }

  await activeStorage.patch(`voice/queue/${safeKey(candidate.orderId)}`, {
    willingnessScore: evaluation.score,
    willingnessReason: evaluation.reason,
    lastCustomerWaText: input.customerText.slice(0, 200),
    waWindowOpen: true,
    updatedAt: nowMs,
  });
  return {
    handled: false,
    decision: "keep_nurturing",
    willingnessScore: evaluation.score,
    willingnessReason: evaluation.reason,
    queueItem: candidate,
  };
}

/**
 * Automatically dispatches the introductory Tamil WhatsApp Voice Note once per 24h
 * when a customer sends a product/wholesale/digital enquiry on WhatsApp, placing
 * them into `awaiting_wa_response` so any follow-up reply schedules the 1-hour call.
 */
export async function triggerAutoVoiceMessageForWhatsAppEnquiry(input: {
  waId: string;
  customerName?: string;
  enquiryText?: string;
  enquirySummary?: string;
  division?: string;
  dryRun?: boolean;
  nowMs?: number;
}): Promise<{ ok: boolean; sent: boolean; reason: string; queueItem?: VoiceQueueItem }> {
  const nowMs = input.nowMs ?? Date.now();
  const norm = normalizeIndianPhone(input.waId);
  if (!norm) return { ok: false, sent: false, reason: "invalid_phone" };

  if (await isPhoneOptedOut(norm)) {
    return { ok: true, sent: false, reason: "customer_opted_out" };
  }

  const [config, queue] = await Promise.all([getVoiceConfig(), listVoiceQueue()]);
  if (!config.autoVoiceOnWaEnquiry) {
    return { ok: true, sent: false, reason: "auto_voice_disabled" };
  }

  const recentOrActive = queue.find(
    (q) =>
      normalizeIndianPhone(q.customerPhone) === norm &&
      (q.status === "awaiting_wa_response" ||
        q.status === "callback_requested" ||
        q.status === "queued" ||
        (typeof q.waAudioSentAt === "number" && nowMs - q.waAudioSentAt < 24 * 3_600_000))
  );
  if (recentOrActive) {
    return { ok: true, sent: false, reason: "already_sent_24h", queueItem: recentOrActive };
  }

  const ist = computeIstTimeParts(nowMs, config.callingHoursIst.start, config.callingHoursIst.end);
  const leadId = `wa_${norm}_${ist.dateKey}`;
  const enq = await enqueueLeadForVoiceCall(
    {
      leadId,
      name: input.customerName || "WhatsApp Customer",
      phone: norm,
      division: input.division || "hot_deals",
      productSummary:
        input.enquirySummary ||
        String(input.enquiryText || "").trim().slice(0, 80) ||
        "WhatsApp Offer Enquiry",
      source: "whatsapp_enquiry",
      consent: true,
    },
    { nowMs, tryInstantDispatch: false }
  );

  if (!enq.ok || !enq.item) {
    return { ok: false, sent: false, reason: enq.reason };
  }

  const sent = await startWhatsAppVoiceOutreachForItem(enq.item, {
    nowMs,
    assumeWindowOpen: true,
    dryRun: Boolean(input.dryRun),
  });

  return {
    ok: sent.ok,
    sent: Boolean(sent.audioSent || sent.textSent),
    reason: sent.reason,
    queueItem: sent.item,
  };
}

function buildUnifiedFollowUpsFromSources(input: {
  nowMs: number;
  config: VoiceConfig;
  queue: VoiceQueueItem[];
  ordersMap?: Record<string, HotDealsOrder | null> | null;
  leadsMap?: Record<string, Record<string, unknown> | null> | null;
  waChatsMap?: Record<string, Record<string, unknown> | null> | null;
  notesMap?: Record<string, Record<string, unknown> | null> | null;
}): UnifiedFollowUpRow[] {
  const { nowMs, config, queue, ordersMap, leadsMap, waChatsMap, notesMap } = input;
  const slaWindowMs = Math.max(1, config.slaHours || 2) * 3_600_000;
  const byPhone = new Map<string, UnifiedFollowUpRow>();

  const chatByPhone = new Map<string, { lastMessage?: string; followupTouch?: number }>();
  for (const [k, raw] of Object.entries(waChatsMap || {})) {
    const p = normalizeIndianPhone(k);
    if (!p || !raw) continue;
    const prof = (raw.profile as Record<string, unknown> | undefined) || {};
    chatByPhone.set(p, {
      lastMessage: typeof prof.lastMessage === "string" ? prof.lastMessage : undefined,
      followupTouch: Number(prof.followupTouch || 0),
    });
  }

  const endOfTodayIst = computeIstTimeParts(nowMs, 9, 20).nextWindowStartMs;

  const upsertRow = (candidate: UnifiedFollowUpRow) => {
    const existing = byPhone.get(candidate.phone);
    if (!existing) {
      byPhone.set(candidate.phone, candidate);
      return;
    }
    const rank = { sla_overdue: 5, willing_hot: 4, due_today: 3, awaiting_wa: 2, resolved: 1 };
    const keepNew = rank[candidate.bucket] > rank[existing.bucket] || candidate.updatedAt > existing.updatedAt;
    const base = keepNew ? candidate : existing;
    const merged: UnifiedFollowUpRow = {
      ...base,
      orderId: existing.orderId || candidate.orderId,
      leadId: existing.leadId || candidate.leadId,
      queueId: existing.queueId || candidate.queueId,
      assignedTo: base.assignedTo || existing.assignedTo || candidate.assignedTo,
      staffNote: base.staffNote || existing.staffNote || candidate.staffNote,
      nextFollowUpAt: base.nextFollowUpAt || existing.nextFollowUpAt || candidate.nextFollowUpAt,
      totalInr: Math.max(existing.totalInr || 0, candidate.totalInr || 0),
    };
    byPhone.set(candidate.phone, merged);
  };

  for (const q of queue) {
    const normPhone = normalizeIndianPhone(q.customerPhone);
    if (!normPhone) continue;
    const noteEntry = notesMap?.[safeKey(normPhone)] as Record<string, unknown> | undefined;
    const chat = chatByPhone.get(normPhone);
    const updatedAt = q.updatedAt || q.createdAt || nowMs;
    const isResolved =
      Boolean(q.resolvedByHuman) || q.status === "confirmed" || q.status === "no_call";
    const needsHumanOrCallback =
      !isResolved &&
      (q.status === "human_follow_up" ||
        q.status === "declined_review" ||
        q.status === "callback_requested" ||
        q.status === "failed" ||
        Boolean(q.humanHandoffRequired));
    const slaDueAt = q.slaDueAt || updatedAt + slaWindowMs;
    const overdueByTime = !isResolved && ((needsHumanOrCallback && nowMs >= slaDueAt) || (q.nextFollowUpAt ? q.nextFollowUpAt <= nowMs : false));
    const slaHoursElapsed = Math.round(((nowMs - updatedAt) / 3_600_000) * 10) / 10;

    let bucket: UnifiedFollowUpRow["bucket"] = "awaiting_wa";
    if (isResolved) bucket = "resolved";
    else if (overdueByTime) bucket = "sla_overdue";
    else if (q.outreachStage === "call_promoted" || (q.willingnessScore || 0) >= 80) bucket = "willing_hot";
    else if (needsHumanOrCallback || (q.nextFollowUpAt && q.nextFollowUpAt <= endOfTodayIst)) bucket = "due_today";

    upsertRow({
      phone: normPhone,
      phoneMasked: q.phoneMasked || maskPhoneNumber(normPhone),
      customerName: q.customerName || "Customer",
      bucket,
      slaOverdue: overdueByTime,
      slaHoursElapsed,
      primaryType: q.entityType === "lead" ? "lead" : "order",
      primaryId: q.orderId,
      queueId: q.orderId,
      leadId: q.leadId,
      orderId: q.entityType === "lead" ? undefined : q.orderId,
      productSummary: q.productSummary,
      totalInr: q.approvedOrderTotal || 0,
      statusLabel: q.status.replace(/_/g, " "),
      outreachStage: q.outreachStage,
      willingnessScore: q.willingnessScore,
      willingnessReason: q.willingnessReason,
      leadScore: q.leadScore,
      leadTier: q.leadTier,
      refTag: q.refTag,
      ctwaClid: q.ctwaClid,
      assignedTo: q.assignedTo || (noteEntry?.assignedTo as string | undefined),
      nextFollowUpAt: q.nextFollowUpAt || (noteEntry?.nextFollowUpAt as number | undefined),
      scheduledAt: q.scheduledAt,
      staffNote: q.staffNote || q.resolvedNote || (noteEntry?.staffNote as string | undefined),
      lastWaSnippet: q.lastCustomerWaText || chat?.lastMessage,
      waTouchCount: chat?.followupTouch,
      createdAt: q.createdAt || nowMs,
      updatedAt,
    });
  }

  for (const [leadKey, rawLead] of Object.entries(leadsMap || {})) {
    if (!rawLead) continue;
    const normPhone = normalizeIndianPhone(rawLead.mobile || rawLead.phone);
    if (!normPhone) continue;
    const status = String(rawLead.status || "new").toLowerCase();
    const isResolved = status === "closed" || status === "lost" || status === "converted" || status === "not_interested";
    const updatedAt = Number(rawLead.updatedAt || rawLead.createdAt || nowMs);
    const nextFollowUpAt = Number(rawLead.nextFollowUpAt || 0) || undefined;
    const isOverdue = !isResolved && Boolean((nextFollowUpAt && nextFollowUpAt <= nowMs) || (status === "callback" && nowMs - updatedAt >= slaWindowMs));
    const bucket: UnifiedFollowUpRow["bucket"] = isResolved
      ? "resolved"
      : isOverdue
        ? "sla_overdue"
        : status === "qualified" || status === "qualified_handoff"
          ? "willing_hot"
          : "due_today";

    upsertRow({
      phone: normPhone,
      phoneMasked: maskPhoneNumber(normPhone),
      customerName: String(rawLead.name || "Lead"),
      bucket,
      slaOverdue: isOverdue,
      slaHoursElapsed: Math.round(((nowMs - updatedAt) / 3_600_000) * 10) / 10,
      primaryType: "lead",
      primaryId: String(rawLead.leadId || leadKey),
      leadId: String(rawLead.leadId || leadKey),
      queueId: typeof rawLead.voiceQueueId === "string" ? rawLead.voiceQueueId : undefined,
      productSummary: String(rawLead.productSummary || rawLead.shopName || rawLead.page || "Website Lead"),
      totalInr: 0,
      statusLabel: status.replace(/_/g, " "),
      leadScore: typeof rawLead.leadScore === "number" ? rawLead.leadScore : undefined,
      leadTier:
        rawLead.leadTier === "hot" || rawLead.leadTier === "warm" || rawLead.leadTier === "cold"
          ? rawLead.leadTier
          : undefined,
      refTag: typeof rawLead.refTag === "string" ? rawLead.refTag : undefined,
      ctwaClid: typeof rawLead.ctwaClid === "string" ? rawLead.ctwaClid : undefined,
      assignedTo: typeof rawLead.assignedTo === "string" ? rawLead.assignedTo : undefined,
      nextFollowUpAt,
      staffNote: typeof rawLead.staffNote === "string" ? rawLead.staffNote : undefined,
      lastWaSnippet: chatByPhone.get(normPhone)?.lastMessage,
      createdAt: Number(rawLead.createdAt || updatedAt),
      updatedAt,
    });
  }

  for (const order of Object.values(ordersMap || {})) {
    if (!order || !order.id) continue;
    const normPhone = normalizeIndianPhone(order.customerPhone);
    if (!normPhone || byPhone.has(normPhone)) continue;
    const st = String(order.status || "new").toLowerCase();
    const updatedAt = Number(order.updatedAt || order.createdAt || nowMs);
    const isResolved = st === "confirmed" || st === "delivered" || st === "cancelled";
    upsertRow({
      phone: normPhone,
      phoneMasked: maskPhoneNumber(normPhone),
      customerName: String(order.customerName || "Customer"),
      bucket: isResolved ? "resolved" : nowMs - updatedAt >= slaWindowMs ? "sla_overdue" : "due_today",
      slaOverdue: !isResolved && nowMs - updatedAt >= slaWindowMs,
      slaHoursElapsed: Math.round(((nowMs - updatedAt) / 3_600_000) * 10) / 10,
      primaryType: "order",
      primaryId: order.id,
      orderId: order.id,
      productSummary: summarizeOrderItems(order),
      totalInr: computeAuthoritativeOrderTotal(order),
      statusLabel: `order ${st}`,
      createdAt: Number(order.createdAt || updatedAt),
      updatedAt,
    });
  }

  const orderRank = { sla_overdue: 0, willing_hot: 1, due_today: 2, awaiting_wa: 3, resolved: 4 };
  return Array.from(byPhone.values()).sort(
    (a, b) => orderRank[a.bucket] - orderRank[b.bucket] || b.updatedAt - a.updatedAt
  );
}

/**
 * Returns unified chronological Customer 360 timeline (Orders + Leads + WhatsApp + Voice Calls + Staff Notes)
 * for any customer phone number.
 */
export async function getCustomer360Timeline(phoneOrId: string): Promise<Customer360Summary | null> {
  let targetPhone = normalizeIndianPhone(phoneOrId);
  const [ordersMap, leadsMap, queue, logs, notesMap] = await Promise.all([
    activeStorage.get<Record<string, HotDealsOrder | null>>("orders"),
    activeStorage.get<Record<string, Record<string, unknown> | null>>("leads"),
    listVoiceQueue(),
    listVoiceLogs(),
    activeStorage.get<Record<string, Record<string, unknown> | null>>("voice/followupNotes"),
  ]);

  if (!targetPhone) {
    const qMatch = queue.find((q) => q.orderId === phoneOrId || q.leadId === phoneOrId);
    if (qMatch) targetPhone = normalizeIndianPhone(qMatch.customerPhone);
    else if (ordersMap?.[phoneOrId]) targetPhone = normalizeIndianPhone(ordersMap[phoneOrId]?.customerPhone);
    else if (leadsMap?.[phoneOrId]) {
      targetPhone = normalizeIndianPhone(leadsMap[phoneOrId]?.mobile || leadsMap[phoneOrId]?.phone);
    }
  }
  if (!targetPhone) return null;

  const waChat = await activeStorage
    .get<{
      profile?: Record<string, unknown>;
      messages?: Record<string, { direction?: string; text?: string; timestamp?: number; tag?: string }>;
    }>(`whatsapp/chats/${safeKey(targetPhone)}`)
    .catch(() => null);

  const timeline: Customer360TimelineEvent[] = [];
  let customerName = String(waChat?.profile?.name || "Customer");

  const matchingOrders = Object.values(ordersMap || {}).filter(
    (o): o is HotDealsOrder => Boolean(o && o.id && normalizeIndianPhone(o.customerPhone) === targetPhone)
  );
  for (const o of matchingOrders) {
    if (o.customerName) customerName = o.customerName;
    timeline.push({
      at: Number(o.createdAt || Date.now()),
      channel: "order",
      title: `Order #${o.id.slice(0, 8)} · ₹${computeAuthoritativeOrderTotal(o)}`,
      detail: `${summarizeOrderItems(o)}${o.customerAddress ? ` · ${o.customerAddress}` : ""}`,
      status: String(o.status || "new"),
    });
  }

  const matchingLeads = Object.entries(leadsMap || {}).filter(
    ([, l]) => Boolean(l && normalizeIndianPhone(l.mobile || l.phone) === targetPhone)
  );
  for (const [id, l] of matchingLeads) {
    if (!l) continue;
    if (typeof l.name === "string" && l.name) customerName = l.name;
    timeline.push({
      at: Number(l.createdAt || Date.now()),
      channel: "lead",
      title: `Lead (${String(l.page || l.source || "web")})`,
      detail: String(l.productSummary || l.shopName || l.address || id),
      status: String(l.status || "new"),
    });
  }

  const waMessages = Object.values(waChat?.messages || {});
  for (const m of waMessages) {
    if (!m || !m.text) continue;
    timeline.push({
      at: Number(m.timestamp || Date.now()),
      channel: "whatsapp",
      title: m.direction === "in" ? "Customer WhatsApp" : `YAGA WhatsApp${m.tag ? ` (${m.tag})` : ""}`,
      detail: m.text.slice(0, 260),
    });
  }

  const matchingQueueIds = new Set(
    queue
      .filter((q) => normalizeIndianPhone(q.customerPhone) === targetPhone)
      .map((q) => q.orderId)
  );
  const matchingLogs = logs.filter((l) => matchingQueueIds.has(l.orderId) || matchingQueueIds.has(l.queueId));
  for (const l of matchingLogs) {
    timeline.push({
      at: Number(l.createdAt || Date.now()),
      channel: "voice_call",
      title: `AI Voice (${l.provider}) · ${l.outcome || l.status} · ${l.durationSeconds}s`,
      detail: `${l.summary}${l.costAmount ? ` · Cost: ${l.costAmount} ${l.costCurrency}` : ""}`,
      status: l.outcome || l.status,
    });
  }

  const noteRecord = notesMap?.[safeKey(targetPhone)] as
    | { assignedTo?: string; nextFollowUpAt?: number; staffNote?: string; updatedAt?: number }
    | undefined;
  if (noteRecord?.staffNote) {
    timeline.push({
      at: Number(noteRecord.updatedAt || Date.now()),
      channel: "staff_note",
      title: `Staff Note${noteRecord.assignedTo ? ` (${noteRecord.assignedTo})` : ""}`,
      detail: noteRecord.staffNote,
    });
  }

  timeline.sort((a, b) => b.at - a.at);
  const primaryQueue = queue.find((q) => matchingQueueIds.has(q.orderId));

  return {
    phone: targetPhone,
    phoneMasked: maskPhoneNumber(targetPhone),
    customerName,
    assignedTo: noteRecord?.assignedTo || primaryQueue?.assignedTo,
    nextFollowUpAt: noteRecord?.nextFollowUpAt || primaryQueue?.nextFollowUpAt,
    staffNote: noteRecord?.staffNote || primaryQueue?.staffNote,
    ordersCount: matchingOrders.length,
    leadsCount: matchingLeads.length,
    waMessagesCount: waMessages.length,
    voiceCallsCount: matchingLogs.length,
    timeline: timeline.slice(0, 60),
  };
}

/**
 * Updates Telecaller Assignee, Next Follow-Up Date/Time, Staff Note, or Resolved state
 * across RTDB `voice/queue`, `leads`, `orders`, and `voice/followupNotes`.
 */
export async function updateFollowUpMeta(input: {
  phone?: string;
  queueId?: string;
  leadId?: string;
  orderId?: string;
  assignedTo?: string;
  nextFollowUpAt?: number | null;
  autoCallAtScheduled?: boolean;
  staffNote?: string;
  resolved?: boolean;
  nowMs?: number;
}): Promise<{ ok: boolean; updatedAt: number; autoCallArmed?: boolean }> {
  const nowMs = input.nowMs ?? Date.now();
  const normPhone = normalizeIndianPhone(input.phone);
  const patchPayload: Record<string, unknown> = { updatedAt: nowMs };

  if (input.assignedTo !== undefined) patchPayload.assignedTo = String(input.assignedTo).trim().slice(0, 60);
  if (input.nextFollowUpAt !== undefined) patchPayload.nextFollowUpAt = input.nextFollowUpAt || null;
  if (input.staffNote !== undefined) patchPayload.staffNote = String(input.staffNote).trim().slice(0, 400);
  if (input.resolved) {
    patchPayload.resolvedByHuman = true;
    patchPayload.humanHandoffRequired = false;
  }

  let autoCallArmed = false;
  const tasks: Array<Promise<unknown>> = [];
  const effectiveQueueId = input.queueId || input.orderId;
  if (effectiveQueueId && isValidOrderId(effectiveQueueId)) {
    const queuePatch: Record<string, unknown> = { ...patchPayload };
    if (input.autoCallAtScheduled && input.nextFollowUpAt && input.nextFollowUpAt > 0 && !input.resolved) {
      const existingQ = await activeStorage
        .get<VoiceQueueItem>(`voice/queue/${safeKey(effectiveQueueId)}`)
        .catch(() => null);
      const nextAttemptsCap = Math.max(
        existingQ?.maxAttempts || 2,
        (existingQ?.attempts || 0) + 1
      );
      queuePatch.status = "callback_requested";
      queuePatch.outreachStage = "call_promoted";
      queuePatch.scheduledAt = input.nextFollowUpAt;
      queuePatch.maxAttempts = nextAttemptsCap;
      queuePatch.eligibilityReason = "admin_scheduled_autocall";
      queuePatch.resolvedByHuman = false;
      queuePatch.humanHandoffRequired = false;
      autoCallArmed = true;
    }
    tasks.push(activeStorage.patch(`voice/queue/${safeKey(effectiveQueueId)}`, queuePatch));
  }
  if (input.leadId && isValidOrderId(input.leadId)) {
    const leadPatch: Record<string, unknown> = { updatedAt: nowMs };
    if (input.assignedTo !== undefined) leadPatch.assignedTo = patchPayload.assignedTo;
    if (input.nextFollowUpAt !== undefined) leadPatch.nextFollowUpAt = patchPayload.nextFollowUpAt;
    if (input.staffNote !== undefined) leadPatch.staffNote = patchPayload.staffNote;
    if (autoCallArmed) leadPatch.status = "callback";
    if (input.resolved) leadPatch.status = "closed";
    tasks.push(activeStorage.patch(`leads/${safeKey(input.leadId)}`, leadPatch));
  }
  if (normPhone) {
    tasks.push(activeStorage.patch(`voice/followupNotes/${safeKey(normPhone)}`, patchPayload));
  }

  await Promise.all(tasks);
  return { ok: true, updatedAt: nowMs, autoCallArmed };
}
