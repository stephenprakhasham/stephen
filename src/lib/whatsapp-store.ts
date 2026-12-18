import fs from "fs/promises";
import path from "path";

export interface WhatsAppChatProfile {
  waId: string;
  name: string;
  phone: string;
  botPaused: boolean;
  updatedAt: number;
  assignedTo?: string;
  leadId?: string;
  lastMessage?: string;
  /** Customer replied STOP / unsubscribe. Suppresses all automated + staff sends. */
  optedOut?: boolean;
  optedOutAt?: number;
  /** Detected reply language, persisted so one-word follow-ups stay consistent. */
  lang?: "ta" | "hi" | "en";
  langUpdatedAt?: number;
  /** Timestamp of the customer's most recent inbound message (Meta 24h service window). */
  lastInboundAt?: number;
  /** Timestamp & metadata from Click-to-WhatsApp ad referral (grants 72h Meta free window). */
  adReferralAt?: number;
  adHeadline?: string;
  adSourceId?: string;
  adSourceUrl?: string;
  ctwaClid?: string;
  /** Campaign / link attribution tags parsed from UTM parameters or inline REF: tags. */
  utmSource?: string;
  utmCampaign?: string;
  refTag?: string;
  /** Unified buyer intent score (0-100) and Hot / Warm / Cold tier for lead triage. */
  leadScore?: number;
  leadTier?: "hot" | "warm" | "cold";
  qualifiedFields?: {
    pincode?: string;
    district?: string;
    qtyBracket?: string;
    need?: string;
    updatedAt?: number;
  };
  /** Smart 3-touch 7-day non-buyer follow-up tracking (0..3). */
  followupTouch?: number;
  followupSentAt?: number;
  /** CTWA 72h Free Entry Point follow-up tracking (Day 2 = 4 @ 36h, Day 3 = 5 @ 60h). */
  ctwaTouch?: number;
  ctwaSentAt?: number;
  /** Timestamp of the most recent Urgent / Instant reminder sent by an admin. */
  urgentSentAt?: number;
  /** Last product IDs and category shown to this customer for follow-up context & reminders. */
  lastProductIds?: string[];
  lastCategory?: string;
  /** Remembered preferred division/segment across visits (wholesale, hot_deals, mobiles, jewellery, digital). */
  preferredDivision?: "hot_deals" | "wholesale" | "mobiles" | "jewellery" | "digital";
  /** Resolved polite Tamil honorific for the customer ("சார்" or "மேடம்"). */
  honorific?: "சார்" | "மேடம்";
}

export interface BotRule {
  id: string;
  text: string;
  active: boolean;
  source: "admin_panel" | "whatsapp" | "whatsapp_voice";
  createdAt: number;
  updatedAt: number;
  createdBy?: string;
  transcript?: string;
}

export interface WhatsAppChatMessage {
  id: string;
  direction: "in" | "out";
  text: string;
  timestamp: number;
  by: "customer" | "bot" | "human" | "simulator";
  action?: string;
  /** Meta delivery status for outbound messages: sent | delivered | read | failed */
  status?: string;
  statusUpdatedAt?: number;
  errorCode?: number;
  errorMessage?: string;
}

export interface WhatsAppChatRecord {
  profile: WhatsAppChatProfile;
  messages: WhatsAppChatMessage[];
}

interface InboxDiskState {
  chats: Record<string, WhatsAppChatRecord>;
  processedIds: Record<string, number>;
  rules: Record<string, BotRule>;
}

const STORE_FILE = path.join(process.cwd(), ".data", "whatsapp-inbox.json");
const MAX_MESSAGES_PER_CHAT = 100;
const MAX_PROCESSED_IDS = 500;

let memoryState: InboxDiskState | null = null;
let loadPromise: Promise<InboxDiskState> | null = null;

async function ensureState(): Promise<InboxDiskState> {
  if (memoryState) return memoryState;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      const raw = await fs.readFile(STORE_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<InboxDiskState>;
      memoryState = {
        chats: parsed.chats && typeof parsed.chats === "object" ? parsed.chats : {},
        processedIds:
          parsed.processedIds && typeof parsed.processedIds === "object"
            ? parsed.processedIds
            : {},
        rules: parsed.rules && typeof parsed.rules === "object" ? parsed.rules : {},
      };
    } catch {
      memoryState = { chats: {}, processedIds: {}, rules: {} };
    }
    return memoryState;
  })();

  return loadPromise;
}

async function persistState(state: InboxDiskState): Promise<void> {
  try {
    await fs.mkdir(path.dirname(STORE_FILE), { recursive: true });
    await fs.writeFile(STORE_FILE, JSON.stringify(state, null, 2), "utf8");
  } catch {
    // Serverless environments with read-only disks keep state in memory + Firebase RTDB
  }
}

export async function isMessageProcessedLocal(id: string): Promise<boolean> {
  const state = await ensureState();
  return Boolean(state.processedIds[id]);
}

export async function markMessageProcessedLocal(id: string): Promise<void> {
  const state = await ensureState();
  state.processedIds[id] = Date.now();
  const keys = Object.keys(state.processedIds);
  if (keys.length > MAX_PROCESSED_IDS) {
    keys
      .sort((a, b) => state.processedIds[a] - state.processedIds[b])
      .slice(0, keys.length - MAX_PROCESSED_IDS)
      .forEach((oldKey) => delete state.processedIds[oldKey]);
  }
  await persistState(state);
}

export async function getLocalBotPaused(waId: string): Promise<boolean | undefined> {
  const state = await ensureState();
  return state.chats[waId]?.profile.botPaused;
}

export async function setLocalBotPaused(waId: string, paused: boolean): Promise<WhatsAppChatProfile> {
  const state = await ensureState();
  const existing = state.chats[waId];
  const now = Date.now();
  if (!existing) {
    state.chats[waId] = {
      profile: {
        waId,
        name: "WhatsApp Customer",
        phone: waId,
        botPaused: paused,
        updatedAt: now,
        assignedTo: "Telecaller 1",
      },
      messages: [],
    };
  } else {
    existing.profile.botPaused = paused;
    existing.profile.updatedAt = now;
  }
  await persistState(state);
  return state.chats[waId].profile;
}

export async function getLocalOptOut(waId: string): Promise<boolean> {
  const state = await ensureState();
  return Boolean(state.chats[waId]?.profile.optedOut);
}

export async function setLocalOptOut(waId: string, optedOut: boolean): Promise<WhatsAppChatProfile> {
  const state = await ensureState();
  const now = Date.now();
  const existing = state.chats[waId];
  if (!existing) {
    state.chats[waId] = {
      profile: {
        waId,
        name: "WhatsApp Customer",
        phone: waId,
        botPaused: false,
        optedOut,
        optedOutAt: optedOut ? now : undefined,
        updatedAt: now,
        assignedTo: "Telecaller 1",
      },
      messages: [],
    };
  } else {
    existing.profile.optedOut = optedOut;
    existing.profile.optedOutAt = optedOut ? now : undefined;
    existing.profile.updatedAt = now;
  }
  await persistState(state);
  return state.chats[waId].profile;
}

export async function getLocalLang(waId: string): Promise<"ta" | "hi" | "en" | undefined> {
  const state = await ensureState();
  return state.chats[waId]?.profile.lang;
}

export async function setLocalLang(
  waId: string,
  lang: "ta" | "hi" | "en"
): Promise<void> {
  const state = await ensureState();
  const existing = state.chats[waId];
  const now = Date.now();
  if (!existing) {
    state.chats[waId] = {
      profile: {
        waId,
        name: "WhatsApp Customer",
        phone: waId,
        botPaused: false,
        updatedAt: now,
        assignedTo: "Telecaller 1",
        lang,
        langUpdatedAt: now,
      },
      messages: [],
    };
  } else {
    existing.profile.lang = lang;
    existing.profile.langUpdatedAt = now;
  }
  await persistState(state);
}

/**
 * Merges a partial profile update into an existing local chat record if present.
 */
export async function updateLocalChatProfile(
  waId: string,
  patch: Partial<WhatsAppChatProfile>
): Promise<void> {
  const state = await ensureState();
  const existing = state.chats[waId];
  if (!existing) return;
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) {
      (existing.profile as unknown as Record<string, unknown>)[key] = value;
    }
  }
  await persistState(state);
}

export async function setLocalLastInboundAt(waId: string, at: number): Promise<void> {
  await updateLocalChatProfile(waId, { lastInboundAt: at });
}

/**
 * Records a Meta delivery status update on an existing outbound message.
 * Falls back gracefully when the message was never logged locally.
 */
export async function updateLocalMessageStatus(params: {
  waId: string;
  messageId: string;
  status: string;
  errorCode?: number;
  errorMessage?: string;
}): Promise<boolean> {
  const state = await ensureState();
  const chat = state.chats[params.waId];
  if (!chat) return false;

  const msg = chat.messages.find((m) => m.id === params.messageId);
  if (!msg) return false;

  msg.status = params.status;
  msg.statusUpdatedAt = Date.now();
  if (typeof params.errorCode === "number") msg.errorCode = params.errorCode;
  if (params.errorMessage) msg.errorMessage = params.errorMessage;

  await persistState(state);
  return true;
}

export async function appendLocalChatMessage(params: {
  waId: string;
  senderName?: string;
  id?: string;
  direction: "in" | "out";
  text: string;
  by: WhatsAppChatMessage["by"];
  action?: string;
  botPaused?: boolean;
  leadId?: string;
}): Promise<WhatsAppChatRecord> {
  const state = await ensureState();
  const now = Date.now();
  const existing = state.chats[params.waId] ?? {
    profile: {
      waId: params.waId,
      name: params.senderName || "WhatsApp Customer",
      phone: params.waId,
      botPaused: false,
      updatedAt: now,
      assignedTo: "Telecaller 1",
    },
    messages: [],
  };

  if (params.senderName && params.senderName !== "WhatsApp Customer") {
    existing.profile.name = params.senderName;
  }
  if (typeof params.botPaused === "boolean") {
    existing.profile.botPaused = params.botPaused;
  }
  if (params.leadId) {
    existing.profile.leadId = params.leadId;
  }
  existing.profile.updatedAt = now;
  existing.profile.lastMessage = params.text.slice(0, 140);

  const msg: WhatsAppChatMessage = {
    id: params.id || `${params.by}_${now}_${Math.random().toString(36).slice(2, 6)}`,
    direction: params.direction,
    text: params.text.slice(0, 2000),
    timestamp: now,
    by: params.by,
    action: params.action,
  };

  if (!existing.messages.some((m) => m.id === msg.id)) {
    existing.messages.push(msg);
    if (existing.messages.length > MAX_MESSAGES_PER_CHAT) {
      existing.messages = existing.messages.slice(-MAX_MESSAGES_PER_CHAT);
    }
  }

  state.chats[params.waId] = existing;
  await persistState(state);
  return existing;
}

export async function listLocalChats(): Promise<WhatsAppChatRecord[]> {
  const state = await ensureState();
  return Object.values(state.chats).sort(
    (a, b) => (b.profile.updatedAt || 0) - (a.profile.updatedAt || 0)
  );
}

export async function getLocalChat(waId: string): Promise<WhatsAppChatRecord | null> {
  const state = await ensureState();
  return state.chats[waId] ?? null;
}

export async function listLocalBotRules(): Promise<BotRule[]> {
  const state = await ensureState();
  return Object.values(state.rules || {})
    .filter((r): r is BotRule => Boolean(r && r.id && r.text))
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function upsertLocalBotRule(rule: BotRule): Promise<BotRule> {
  const state = await ensureState();
  state.rules = state.rules || {};
  state.rules[rule.id] = rule;
  await persistState(state);
  return rule;
}

export async function deleteLocalBotRule(id: string): Promise<boolean> {
  const state = await ensureState();
  if (!state.rules || !state.rules[id]) return false;
  delete state.rules[id];
  await persistState(state);
  return true;
}
