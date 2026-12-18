import { rtdbDelete, rtdbGet, rtdbSet } from "@/lib/rtdb";
import { safeKey } from "@/lib/rtdb";
import {
  CustomerMemorySchema,
  SCHEMA_VERSION,
  getMemoryRetentionDays,
  type AiDivision,
  type AiLanguage,
  type CustomerMemory,
} from "./schemas";

const DAY_MS = 86_400_000;

/** Redacts 10+ digit phones/emails before saving rolling summaries or learning snippets. */
export function redactPiiText(text: string): string {
  return String(text || "")
    .replace(/\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g, "[PHONE]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
    .trim();
}

/**
 * Loads scoped conversation memory for a single verified WhatsApp sender.
 * Automatically treats expired (>retentionDays) records as fresh and clears stale turns.
 */
export async function loadCustomerMemory(
  waId: string,
  now = Date.now(),
  memoryOverride?: CustomerMemory | null
): Promise<CustomerMemory> {
  const retentionMs = getMemoryRetentionDays() * DAY_MS;
  const key = safeKey(waId);
  const raw =
    memoryOverride !== undefined
      ? memoryOverride
      : await rtdbGet<CustomerMemory>(`ai_customer_memory/${key}`).catch(() => null);

  if (raw) {
    const parsed = CustomerMemorySchema.safeParse(raw);
    if (parsed.success && (!parsed.data.expiresAt || parsed.data.expiresAt > now)) {
      return parsed.data;
    }
    if (parsed.success && parsed.data.expiresAt <= now && memoryOverride === undefined) {
      await rtdbDelete(`ai_customer_memory/${key}`).catch(() => {});
      await rtdbDelete(`ai_conversations/${key}`).catch(() => {});
    }
  }

  return CustomerMemorySchema.parse({
    waId,
    recentProductIds: [],
    recentCategories: [],
    rollingSummary: "",
    lastTurns: [],
    updatedAt: now,
    expiresAt: now + retentionMs,
    schemaVersion: SCHEMA_VERSION,
  });
}

/** Updates customer memory with 30-day rolling expiry, recent products & compact summary. */
export async function saveCustomerMemoryTurn(options: {
  memory: CustomerMemory;
  inboundText: string;
  outboundText: string;
  division?: AiDivision;
  language?: AiLanguage;
  referencedProductIds?: string[];
  referencedCategories?: string[];
  now?: number;
  dryRun?: boolean;
}): Promise<CustomerMemory> {
  const now = options.now ?? Date.now();
  const retentionMs = getMemoryRetentionDays() * DAY_MS;
  const key = safeKey(options.memory.waId);

  const mergedProducts = Array.from(
    new Set([...(options.referencedProductIds || []), ...options.memory.recentProductIds])
  ).slice(0, 6);

  const mergedCats = Array.from(
    new Set([...(options.referencedCategories || []), ...options.memory.recentCategories])
  ).slice(0, 6);

  const turns = [
    ...options.memory.lastTurns,
    { direction: "in" as const, text: redactPiiText(options.inboundText).slice(0, 300), timestamp: now },
    { direction: "out" as const, text: redactPiiText(options.outboundText).slice(0, 300), timestamp: now + 1 },
  ].slice(-6);

  const summaryBits = turns
    .slice(-4)
    .map((t) => `${t.direction === "in" ? "User" : "Bot"}: ${t.text.slice(0, 110)}`);
  const rollingSummary = summaryBits.join(" | ").slice(0, 600);

  const updated: CustomerMemory = CustomerMemorySchema.parse({
    waId: options.memory.waId,
    preferredDivision:
      options.division && options.division !== "all"
        ? options.division
        : options.memory.preferredDivision,
    preferredLanguage: options.language || options.memory.preferredLanguage,
    recentProductIds: mergedProducts,
    recentCategories: mergedCats,
    rollingSummary,
    lastTurns: turns,
    updatedAt: now,
    expiresAt: now + retentionMs,
    schemaVersion: SCHEMA_VERSION,
  });

  if (!options.dryRun) {
    await rtdbSet(`ai_customer_memory/${key}`, updated).catch(() => {});
    const msgId = `m_${now}`;
    await rtdbSet(`ai_conversations/${key}/messages/${msgId}`, {
      in: turns[turns.length - 2]?.text || "",
      out: turns[turns.length - 1]?.text || "",
      timestamp: now,
      expiresAt: now + retentionMs,
    }).catch(() => {});
  }

  return updated;
}

/** Deletes all AI memory and raw conversation turns for a customer (opt-out / retention cleanup). */
export async function deleteCustomerMemory(waId: string): Promise<boolean> {
  const key = safeKey(waId);
  const [a, b] = await Promise.all([
    rtdbDelete(`ai_customer_memory/${key}`).catch(() => false),
    rtdbDelete(`ai_conversations/${key}`).catch(() => false),
  ]);
  return Boolean(a || b);
}

/** Purges expired `ai_customer_memory` & `ai_conversations` entries past 30-day retention. */
export async function purgeExpiredAiMemory(now = Date.now()): Promise<{
  checked: number;
  purged: number;
}> {
  const raw = await rtdbGet<Record<string, Partial<CustomerMemory>>>("ai_customer_memory").catch(
    () => null
  );
  let checked = 0;
  let purged = 0;
  for (const [k, mem] of Object.entries(raw || {})) {
    if (!mem) continue;
    checked += 1;
    if (mem.expiresAt && Number(mem.expiresAt) > 0 && Number(mem.expiresAt) <= now) {
      await deleteCustomerMemory(k);
      purged += 1;
    }
  }
  return { checked, purged };
}
