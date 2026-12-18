import { rtdbGet, rtdbPatch, rtdbSet } from "@/lib/rtdb";
import { DIGITAL_PACKAGES } from "@/lib/whatsapp-knowledge";
import {
  KnowledgeEntrySchema,
  SCHEMA_VERSION,
  type AiDivision,
  type KnowledgeEntry,
} from "./schemas";

const KB_CACHE_TTL_MS = 60_000;
let cachedApprovedEntries: { loadedAt: number; entries: KnowledgeEntry[] } | null = null;

/** Clears cached knowledge entries after admin publishes, edits, or rolls back a version. */
export function invalidateKnowledgeBaseCache(): void {
  cachedApprovedEntries = null;
}

/**
 * Baseline approved knowledge entries seeded into retrieval when no RTDB override exists yet.
 * Authoritative live prices/stock always come from `tools.ts`, never stale text.
 */
export const BASELINE_APPROVED_KNOWLEDGE: KnowledgeEntry[] = [
  {
    id: "kb_shipping_cod",
    title: "Shipping Charges, Free Delivery & Cash on Delivery (COD)",
    content:
      "Orders ₹499 and above qualify for FREE delivery across India. Orders below ₹499 have a flat ₹60 delivery fee. Cash on Delivery (COD) is available Pan-India. Typical delivery: 1-2 days in Sendurai/Ariyalur, 1-3 days in Tamil Nadu, 2-4 days in South India, 4-6 days Pan-India.",
    division: "all",
    locale: "all",
    tags: ["delivery", "shipping", "cod", "free delivery", "charges", "pincode"],
    aliases: ["டெலிவரி", "ஷிப்பிங்", "eppo varum", "delivery charge", "cod irukka", "cash on delivery"],
    sourceRef: "store_policy_shipping_v1",
    status: "approved",
    version: 1,
    effectiveAt: 1_700_000_000_000,
    author: "yaga_system",
    reviewer: "admin",
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    schemaVersion: SCHEMA_VERSION,
  },
  {
    id: "kb_returns_replacement",
    title: "3-Day Return & Replacement Policy",
    content:
      "YAGA offers a 3-day return or replacement window from the date of delivery for damaged, defective, or mismatched items. Customers can share an unboxing photo or order ID on WhatsApp +91 97876 08569 for quick replacement support.",
    division: "all",
    locale: "all",
    tags: ["return", "replacement", "damaged", "defective", "refund"],
    aliases: ["ரிட்டர்ன்", "மாத்த முடியுமா", "damage", "return policy", "thiruppi anuppalama"],
    sourceRef: "store_policy_returns_v1",
    status: "approved",
    version: 1,
    effectiveAt: 1_700_000_000_000,
    author: "yaga_system",
    reviewer: "admin",
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    schemaVersion: SCHEMA_VERSION,
  },
  {
    id: "kb_showroom_location",
    title: "YAGA Showroom Location & Official Contact",
    content:
      "Official Showroom Address: SMK Complex, Sendurai, Natham Taluk, Dindigul – 624403, Tamil Nadu. Official WhatsApp & Phone Support: +91 97876 08569. Storefronts: yagagroup.vercel.app/yaga-hot-deals (Retail) & /yagawholesale (B2B Wholesale).",
    division: "all",
    locale: "all",
    tags: ["address", "location", "showroom", "shop", "phone", "sendurai", "contact"],
    aliases: ["கடை எங்க", "அட்ரஸ்", "sendurai", "enga iruku", "shop address", "kadai"],
    sourceRef: "store_profile_v1",
    status: "approved",
    version: 1,
    effectiveAt: 1_700_000_000_000,
    author: "yaga_system",
    reviewer: "admin",
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    schemaVersion: SCHEMA_VERSION,
  },
  {
    id: "kb_wholesale_b2b",
    title: "YAGA Wholesale B2B Dealer & MOQ Policy",
    content:
      "YAGA Wholesale supplies mobile chargers, cables, earbuds, neckbands, keypad phones, speakers, batteries, and tempered glass to retailers & dealers with low Minimum Order Quantity (MOQ), GST billing, slab tier discounts, and same-day dispatch from https://yagagroup.vercel.app/yagawholesale.",
    division: "wholesale",
    locale: "all",
    tags: ["wholesale", "dealer", "b2b", "moq", "gst", "bulk", "shopkeeper"],
    aliases: ["ஹோல்சேல்", "டீலர்", "bulk rate", "kadaiku", "moq enna", "wholesale price"],
    sourceRef: "wholesale_policy_v1",
    status: "approved",
    version: 1,
    effectiveAt: 1_700_000_000_000,
    author: "yaga_system",
    reviewer: "admin",
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    schemaVersion: SCHEMA_VERSION,
  },
  {
    id: "kb_digital_marketing",
    title: "YagaDigiNexus — AI Reels, WhatsApp Bots & Websites",
    content: `YagaDigiNexus Services (https://yagagroup.vercel.app/digital-marketing): ${DIGITAL_PACKAGES.map((p) => `${p.name} (${p.price})`).join(" | ")}.`,
    division: "digital",
    locale: "all",
    tags: ["diginexus", "digital", "reel", "ai reel", "whatsapp bot", "website", "seo", "meta ads"],
    aliases: ["ரீல்ஸ்", "வெப்சைட்", "diginexus", "499 reel", "whatsapp bot rate", "ad run"],
    sourceRef: "diginexus_catalog_v1",
    status: "approved",
    version: 1,
    effectiveAt: 1_700_000_000_000,
    author: "yaga_system",
    reviewer: "admin",
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    schemaVersion: SCHEMA_VERSION,
  },
];

function normalizeTokens(text: string): string[] {
  return String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Loads active, non-expired approved knowledge entries (merging RTDB overrides with baseline).
 */
export async function listApprovedKnowledge(options?: {
  now?: number;
  entriesOverride?: KnowledgeEntry[];
}): Promise<KnowledgeEntry[]> {
  const now = options?.now ?? Date.now();
  let pool: KnowledgeEntry[];

  if (options?.entriesOverride) {
    pool = options.entriesOverride;
  } else if (cachedApprovedEntries && now - cachedApprovedEntries.loadedAt < KB_CACHE_TTL_MS) {
    pool = cachedApprovedEntries.entries;
  } else {
    const raw = await rtdbGet<Record<string, KnowledgeEntry>>("ai_knowledge").catch(() => null);
    const byId = new Map<string, KnowledgeEntry>();
    for (const base of BASELINE_APPROVED_KNOWLEDGE) byId.set(base.id, base);
    if (raw) {
      for (const [id, entry] of Object.entries(raw)) {
        const parsed = KnowledgeEntrySchema.safeParse({ ...entry, id: entry?.id || id });
        if (parsed.success) byId.set(parsed.data.id, parsed.data);
      }
    }
    pool = Array.from(byId.values());
    cachedApprovedEntries = { loadedAt: now, entries: pool };
  }

  return pool.filter((e) => {
    if (e.status !== "approved") return false;
    if (e.effectiveAt > now) return false;
    if (e.expiresAt && e.expiresAt > 0 && e.expiresAt <= now) return false;
    return true;
  });
}

/** Lists ALL knowledge entries (draft, approved, archived) for the Admin Dashboard. */
export async function listAllKnowledgeForAdmin(): Promise<KnowledgeEntry[]> {
  const raw = await rtdbGet<Record<string, KnowledgeEntry>>("ai_knowledge").catch(() => null);
  const byId = new Map<string, KnowledgeEntry>();
  for (const base of BASELINE_APPROVED_KNOWLEDGE) byId.set(base.id, base);
  if (raw) {
    for (const [id, entry] of Object.entries(raw)) {
      const parsed = KnowledgeEntrySchema.safeParse({ ...entry, id: entry?.id || id });
      if (parsed.success) byId.set(parsed.data.id, parsed.data);
    }
  }
  return Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Retrieves top-k approved knowledge entries by normalized Tamil/English/Tanglish keyword & alias matching.
 */
export async function retrieveApprovedKnowledge(options: {
  query: string;
  division?: AiDivision;
  locale?: "ta" | "en" | "tanglish" | "hi" | "all";
  limit?: number;
  now?: number;
  entriesOverride?: KnowledgeEntry[];
}): Promise<Array<KnowledgeEntry & { score: number }>> {
  const approved = await listApprovedKnowledge({
    now: options.now,
    entriesOverride: options.entriesOverride,
  });
  const tokens = normalizeTokens(options.query);
  const qLow = options.query.toLowerCase();
  const limit = Math.min(6, Math.max(1, options.limit || 4));

  const scored: Array<KnowledgeEntry & { score: number }> = [];
  for (const entry of approved) {
    if (
      options.division &&
      options.division !== "all" &&
      entry.division !== "all" &&
      entry.division !== options.division
    ) {
      continue;
    }

    let score = 0;
    const titleLow = entry.title.toLowerCase();
    const contentLow = entry.content.toLowerCase();
    const tagSet = new Set(entry.tags.map((t) => t.toLowerCase()));

    for (const alias of entry.aliases) {
      const aLow = alias.toLowerCase();
      if (qLow.includes(aLow)) score += 6;
    }
    for (const tok of tokens) {
      if (tagSet.has(tok)) score += 5;
      if (titleLow.includes(tok)) score += 4;
      if (contentLow.includes(tok)) score += 2;
      if (entry.aliases.some((a) => a.toLowerCase().includes(tok))) score += 3;
    }
    if (entry.division !== "all" && entry.division === options.division) score += 2;
    if (entry.locale !== "all" && options.locale && entry.locale === options.locale) score += 1;

    if (score > 0) {
      scored.push({ ...entry, score });
    }
  }

  return scored.sort((a, b) => b.score - a.score || b.version - a.version).slice(0, limit);
}

/** Creates, updates, or approves a versioned knowledge base entry with full audit history in `ai_knowledge_versions`. */
export async function upsertVersionedKnowledgeEntry(input: {
  id?: string;
  title: string;
  content: string;
  division: AiDivision;
  locale?: "ta" | "en" | "tanglish" | "hi" | "all";
  tags?: string[];
  aliases?: string[];
  sourceRef: string;
  status: "draft" | "approved" | "archived";
  author: string;
  reviewer?: string;
  expiresAt?: number;
}): Promise<KnowledgeEntry> {
  const now = Date.now();
  const id =
    (input.id || "").trim() ||
    `kb_${input.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40)}_${now.toString().slice(-4)}`;

  const existing = await rtdbGet<KnowledgeEntry>(`ai_knowledge/${id}`).catch(() => null);
  const nextVersion = existing ? (Number(existing.version) || 0) + 1 : 1;

  const entry: KnowledgeEntry = KnowledgeEntrySchema.parse({
    id,
    title: input.title.trim(),
    content: input.content.trim(),
    division: input.division,
    locale: input.locale || "all",
    tags: input.tags || [],
    aliases: input.aliases || [],
    sourceRef: input.sourceRef.trim() || "admin_curated",
    status: input.status,
    version: nextVersion,
    effectiveAt: existing?.effectiveAt || now,
    ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
    author: existing?.author || input.author,
    ...(input.reviewer ? { reviewer: input.reviewer } : {}),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    schemaVersion: SCHEMA_VERSION,
  });

  await Promise.all([
    rtdbSet(`ai_knowledge/${id}`, entry),
    rtdbSet(`ai_knowledge_versions/${id}/v${nextVersion}`, entry),
  ]);
  invalidateKnowledgeBaseCache();
  return entry;
}

/** Rolls back a knowledge entry to an earlier immutable snapshot from `ai_knowledge_versions`. */
export async function rollbackKnowledgeVersion(options: {
  entryId: string;
  targetVersion: number;
  reviewer: string;
}): Promise<KnowledgeEntry | null> {
  const snap = await rtdbGet<KnowledgeEntry>(
    `ai_knowledge_versions/${options.entryId}/v${options.targetVersion}`
  );
  if (!snap) return null;
  const current = await rtdbGet<KnowledgeEntry>(`ai_knowledge/${options.entryId}`);
  const nextVer = (Number(current?.version) || options.targetVersion) + 1;
  const now = Date.now();
  const restored: KnowledgeEntry = KnowledgeEntrySchema.parse({
    ...snap,
    version: nextVer,
    status: "approved",
    reviewer: `${options.reviewer} (rollback v${options.targetVersion})`,
    updatedAt: now,
  });
  await Promise.all([
    rtdbSet(`ai_knowledge/${options.entryId}`, restored),
    rtdbSet(`ai_knowledge_versions/${options.entryId}/v${nextVer}`, restored),
  ]);
  invalidateKnowledgeBaseCache();
  return restored;
}

export async function archiveKnowledgeEntry(entryId: string, reviewer: string): Promise<boolean> {
  const ok = await rtdbPatch(`ai_knowledge/${entryId}`, {
    status: "archived",
    reviewer,
    updatedAt: Date.now(),
  });
  invalidateKnowledgeBaseCache();
  return ok;
}
