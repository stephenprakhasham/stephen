import crypto from "crypto";
import {
  synthesizeWhatsAppTamilMp3Buffer,
  synthesizeWhatsAppTamilMp3WithEngine,
} from "@/lib/audio-mixer";
import { rtdbGet, rtdbPatch, rtdbSet, safeKey, type FirebaseOrder } from "@/lib/rtdb";
import {
  sendWhatsAppAudio,
  sendWhatsAppText,
  type WhatsAppSendResult,
} from "@/lib/whatsapp-cloud";
import {
  buildTamilGreetingPrompt,
  classifyTamilCustomerReply,
  estimateIndiaDeliveryEta,
  fetchBolnaExecutionDetail,
  fetchBolnaWalletStatus,
  formatApprovedInr,
  getVoiceProvider,
  getVoiceTelephonyReadiness,
  type TamilReplyClassification,
  type TamilReplyOrderContext,
  type VoiceCallScenario,
  type VoiceLeadType,
  type VoiceProviderId,
  type VoiceTranscriptEntry,
} from "@/lib/voice-provider";

export const VOICE_CONSENT_VERSION = "yaga_hot_deals_order_call_v1";

export type VoiceQueueStatus =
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
}

export interface VoiceConfig {
  enabled: boolean;
  provider: VoiceProviderId;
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
  sendWhatsAppAudio?(to: string, audioBuffer: Buffer, dryRun?: boolean): Promise<WhatsAppSendResult>;
  synthesizeWhatsAppTamilMp3?(text: string): Promise<Buffer | null>;
}

const defaultStorage: VoiceStoragePort = {
  get: rtdbGet,
  set: rtdbSet,
  patch: rtdbPatch,
  sendWhatsAppText,
  sendWhatsAppAudio,
  synthesizeWhatsAppTamilMp3: synthesizeWhatsAppTamilMp3Buffer,
};

let activeStorage: VoiceStoragePort = defaultStorage;

/** Allows automated unit tests to swap Firebase/WhatsApp calls for an in-memory stub. */
export function setVoiceStorageForTests(custom: VoiceStoragePort | null): void {
  activeStorage = custom || defaultStorage;
}

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  enabled: false,
  provider: "mock",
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

  return {
    enabled: Boolean(raw?.enabled),
    provider,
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
  } = {}
): Promise<{
  ok: boolean;
  duplicate?: boolean;
  queued?: boolean;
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

  const item: VoiceQueueItem = {
    orderId,
    idempotencyKey: `voice_order_confirm_${orderId}`,
    customerName: String(order.customerName || "Customer").trim() || "Customer",
    customerPhone: normalizedPhone || "",
    phoneMasked: maskPhoneNumber(normalizedPhone || order.customerPhone),
    customerAddress: order.customerAddress ? String(order.customerAddress).slice(0, 300) : undefined,
    productSummary,
    approvedOrderTotal: approvedTotal,
    orderStatusAtQueue: orderStatus,
    status,
    eligibilityReason,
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
    createdAt: existing?.createdAt || nowMs,
    updatedAt: nowMs,
  };

  await activeStorage.set(`voice/queue/${qKey}`, item);
  return {
    ok: true,
    queued: status === "queued",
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
    if (currentAttempts < maxAttempts) {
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
    eligibilityReason: existingQueue?.eligibilityReason || "eligible",
    consentStatus:
      existingQueue?.consentStatus || (order?.callConsent?.granted ? "granted" : "missing"),
    consentVersion: existingQueue?.consentVersion || order?.callConsent?.version,
    consentedAt: existingQueue?.consentedAt || order?.callConsent?.consentedAt,
    attempts: currentAttempts,
    maxAttempts,
    scheduledAt:
      nextQueueStatus === "retry_eligible" || nextQueueStatus === "callback_requested"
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
async function resolveOpenTamilReplyWithGemini(
  customerText: string,
  orderCtx: TamilReplyOrderContext,
  turnNumber: number
): Promise<TamilReplyClassification | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || activeStorage !== defaultStorage || !customerText.trim()) return null;

  const prompt = [
    "You are YAGA HOT DEALS polite Tamil Order Confirmation phone assistant.",
    `Verified order data (do NOT invent anything else): Product(s)=${orderCtx.productSummary || "Order"}, Total=${formatApprovedInr(orderCtx.approvedOrderTotal || 0)}, Address=${orderCtx.customerAddress || "Saved"}.`,
    "Store facts: Cash on Delivery (COD) & UPI available; Delivery in 2-4 working days; Free delivery above Rs.499; 3-day return policy; Store location Sendurai, Ariyalur; WhatsApp/Call +91 97876 08569.",
    `Customer spoke/typed (turn ${turnNumber}): "${customerText.replace(/"/g, "'")}"`,
    "Return ONLY valid JSON: { \"intent\": \"question\" | \"confirmed\" | \"declined\" | \"busy\" | \"human_handoff\" | \"unclear\", \"replyTamil\": \"short polite spoken Tamil reply ending with whether to confirm the order if still open\" }.",
    "Rules: Only return intent=\"confirmed\" if customer unambiguously confirmed the order. For questions (COD, delivery, discount, color, location, timing), return intent=\"question\" so call stays open.",
  ].join("\n");

  for (const model of ["gemini-3.5-flash-lite", "gemini-flash-latest"]) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(4500),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 200,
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
          confidence: 0.86,
          intent: `gemini_${intent}`,
          replyTamil,
          isFinal: true,
          humanHandoffRequired: intent === "declined" || intent === "human_handoff",
        };
      }
      if (intent === "question" && turnNumber <= 5) {
        return {
          outcome: "question",
          confidence: 0.85,
          intent: "gemini_question",
          replyTamil,
          isFinal: false,
          humanHandoffRequired: false,
        };
      }
    } catch {
      // Fall back to deterministic result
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
    return {
      ok: true,
      finalized: false,
      turnNumber: 1,
      agentReply: greeting,
      transcript,
      orderSummary: `${productSummary} · ${formatApprovedInr(approvedTotal)}`,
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
  if (cls.outcome === "clarify" || cls.outcome === "unclear") {
    const geminiCls = await resolveOpenTamilReplyWithGemini(customerText, orderCtx, turn);
    if (geminiCls) cls = geminiCls;
  }

  const nextTranscript: VoiceTranscriptEntry[] = [
    ...existingTranscript,
    { speaker: "customer", text: customerText, occurredAt: nowMs },
    { speaker: "agent", text: cls.replyTamil, occurredAt: nowMs + 800 },
  ];

  if (!cls.isFinal) {
    return {
      ok: true,
      finalized: false,
      turnNumber: turn + 1,
      agentReply: cls.replyTamil,
      transcript: nextTranscript,
      intent: cls.intent,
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
  const [config, queue, logs, ordersMap, walletStatus] = await Promise.all([
    getVoiceConfig(),
    listVoiceQueue(),
    listVoiceLogs(),
    activeStorage.get<Record<string, HotDealsOrder | null>>("orders"),
    fetchBolnaWalletStatus({ forceRefresh: Boolean(options.refreshWallet), nowMs }),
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

  const stats = {
    totalOrders: orders.length,
    newOrdersCount: newOrders.length,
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
    queue,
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

export interface WhatsAppVoiceSession {
  orderId: string;
  phone: string;
  active: boolean;
  turnNumber: number;
  transcript: VoiceTranscriptEntry[];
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
    startedAt: nowMs,
    updatedAt: nowMs,
  };
  await activeStorage.set(`voice/whatsappSessions/${safeKey(targetPhone)}`, session);

  const caption =
    `📞 *YAGA HOT DEALS — Order Confirmation (#${orderId.slice(0, 8)})*\n` +
    `${turn.agentReply}\n\n` +
    `🎙️ *பதில் சொல்ல WhatsApp Mic அழுத்தி தமிழில் பேசுங்கள்* (எ.கா. "ஆமாம் Confirm பண்ணுங்க" அல்லது "COD இருக்கா?")`;

  const delivered = await sendTamilVoiceAndTextToWhatsApp(
    targetPhone,
    turn.agentReply,
    caption,
    dryRun
  );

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

/**
 * Handles an incoming WhatsApp voice note (already transcribed) or text reply
 * while an order confirmation voice session is active, and replies with BOTH a
 * spoken Tamil Voice Note (`audio/mpeg`) and a short Tamil text caption.
 */
export async function handleWhatsAppVoiceOrderReply(input: {
  waId: string;
  customerText: string;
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
  const dryRun = Boolean(input.dryRun);

  if (/^(#stoptest|stop test|exit voice|quit voice)$/i.test(rawText)) {
    await clearWhatsAppVoiceSession(input.waId);
    const bye = "🛑 WhatsApp Voice Order Test ended. Normal WhatsApp Bot mode is active again.";
    sendResults.push(await activeStorage.sendWhatsAppText(session.phone, bye, dryRun));
    return { handled: true, finalized: true, outcome: "stopped", replyText: bye, sendResults };
  }

  const turn = await processLiveTamilTurn({
    orderId: session.orderId,
    customerText: rawText || "ஹலோ",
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

  const nowMs = Date.now();
  if (turn.finalized) {
    await clearWhatsAppVoiceSession(input.waId);
  } else {
    await activeStorage.set(`voice/whatsappSessions/${safeKey(session.phone)}`, {
      ...session,
      turnNumber: turn.turnNumber || session.turnNumber + 1,
      transcript: turn.transcript || session.transcript,
      updatedAt: nowMs,
    });
  }

  const caption =
    `🎙️ *YAGA AI (${session.orderId.slice(0, 8)}):*\n${turn.agentReply}` +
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
  nowMs = Date.now()
): Promise<{ attempted: boolean; ok: boolean; reason?: string; providerCallId?: string }> {
  if (item.status !== "queued") {
    return { attempted: false, ok: false, reason: item.eligibilityReason };
  }

  const config = await getVoiceConfig();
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
  } = {}
): Promise<{
  ok: boolean;
  duplicate?: boolean;
  queued?: boolean;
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
        consent: consentGranted,
        status: "new",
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
      })
      .catch(() => false);
  }

  const item: VoiceQueueItem = {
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
    orderStatusAtQueue: String(existingLead?.status || "new"),
    status,
    eligibilityReason,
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

  let instantDispatched = false;
  let instantReason: string | undefined;
  let providerCallId: string | undefined;

  if (options.tryInstantDispatch !== false && item.status === "queued") {
    const instant = await tryInstantVoiceDispatchForQueueItem(item, nowMs).catch((err) => ({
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
    queued: item.status === "queued",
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
