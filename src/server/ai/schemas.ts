import { z } from "zod";

export const SCHEMA_VERSION = 1;

export const IntentTypeSchema = z.enum([
  "product_search",
  "product_details",
  "catalog_summary",
  "price",
  "stock",
  "warranty",
  "delivery",
  "order_status",
  "wholesale",
  "digital_marketing",
  "complaint",
  "human_handoff",
  "admin_proposal",
  "unknown",
]);
export type IntentType = z.infer<typeof IntentTypeSchema>;

export const LanguageSchema = z.enum(["ta", "en", "tanglish", "hi"]);
export type AiLanguage = z.infer<typeof LanguageSchema>;

export const DivisionSchema = z.enum([
  "hot_deals",
  "wholesale",
  "mobiles",
  "jewellery",
  "digital",
  "all",
]);
export type AiDivision = z.infer<typeof DivisionSchema>;

export const IntentEntitiesSchema = z.object({
  productQuery: z.string().max(180).optional(),
  orderRef: z.string().max(64).optional(),
  priceCeilingInr: z.number().nonnegative().max(1_000_000).optional(),
  quantity: z.number().int().positive().max(100_000).optional(),
  cityOrPincode: z.string().max(80).optional(),
  category: z.string().max(64).optional(),
  pronounRef: z.boolean().optional(),
});

export const IntentClassificationSchema = z.object({
  intent: IntentTypeSchema,
  confidence: z.number().min(0).max(1),
  language: LanguageSchema,
  division: DivisionSchema,
  entities: IntentEntitiesSchema.default({}),
  missingFields: z.array(z.string().max(40)).max(6).default([]),
  riskLevel: z.enum(["low", "medium", "high"]).default("low"),
  isCorrection: z.boolean().default(false),
  secondaryIntent: IntentTypeSchema.optional(),
});
export type IntentClassification = z.infer<typeof IntentClassificationSchema>;

// ---------------------------------------------------------------------------
// Tool Calling Contracts (strictly bounded read-only customer tools)
// ---------------------------------------------------------------------------

export const SearchProductsInputSchema = z.object({
  query: z.string().min(1).max(160),
  division: DivisionSchema.default("all"),
  maxPriceInr: z.number().positive().max(1_000_000).optional(),
  limit: z.number().int().min(1).max(8).default(5),
});

export const GetCatalogStatsInputSchema = z.object({
  division: DivisionSchema.default("all"),
});

export const GetProductInputSchema = z.object({
  productId: z.string().min(1).max(120),
});

export const GetPriceAndStockInputSchema = z.object({
  productId: z.string().max(120).optional(),
  query: z.string().max(160).optional(),
});

export const GetPolicyInputSchema = z.object({
  topic: z.enum([
    "delivery",
    "cod",
    "returns",
    "warranty",
    "address",
    "wholesale",
    "digital_marketing",
    "general",
  ]),
  division: DivisionSchema.default("all"),
});

export const GetOrderStatusInputSchema = z.object({
  orderRef: z.string().max(64).optional(),
});

export const SearchKnowledgeInputSchema = z.object({
  query: z.string().min(1).max(200),
  division: DivisionSchema.default("all"),
  locale: z.enum(["ta", "en", "tanglish", "hi", "all"]).default("all"),
  limit: z.number().int().min(1).max(6).default(4),
});

export const CreateHandoffInputSchema = z.object({
  reason: z.string().min(2).max(240),
  summary: z.string().max(400).optional(),
});

// ---------------------------------------------------------------------------
// Knowledge Base, Customer Memory (30-day retention) & Learning Queue Schemas
// ---------------------------------------------------------------------------

export const KnowledgeEntrySchema = z.object({
  id: z.string().min(1).max(120),
  title: z.string().min(2).max(160),
  content: z.string().min(5).max(1600),
  division: DivisionSchema,
  locale: z.enum(["ta", "en", "tanglish", "hi", "all"]).default("all"),
  tags: z.array(z.string().max(48)).max(16).default([]),
  aliases: z.array(z.string().max(80)).max(24).default([]),
  sourceRef: z.string().min(1).max(160),
  status: z.enum(["draft", "approved", "archived"]),
  version: z.number().int().positive(),
  effectiveAt: z.number().nonnegative(),
  expiresAt: z.number().nonnegative().optional(),
  author: z.string().min(1).max(100),
  reviewer: z.string().max(100).optional(),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
  schemaVersion: z.number().int().default(SCHEMA_VERSION),
});
export type KnowledgeEntry = z.infer<typeof KnowledgeEntrySchema>;

export const LearningCandidateSchema = z.object({
  id: z.string().min(1).max(120),
  normalizedKey: z.string().min(1).max(180),
  sampleQuestion: z.string().min(1).max(500),
  redactedExamples: z.array(z.string().max(300)).max(5).default([]),
  division: DivisionSchema,
  locale: LanguageSchema,
  reason: z.enum([
    "unresolved",
    "missing_warranty",
    "customer_correction",
    "tool_failure",
    "low_evidence",
  ]),
  proposedTitle: z.string().max(160).optional(),
  proposedAnswer: z.string().max(1400).optional(),
  sourceRefs: z.array(z.string().max(160)).max(6).default([]),
  uncertaintyNote: z.string().max(300).optional(),
  frequency: z.number().int().positive().default(1),
  status: z.enum(["pending", "approved", "rejected", "published"]).default("pending"),
  publishedKnowledgeId: z.string().optional(),
  reviewer: z.string().optional(),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
  schemaVersion: z.number().int().default(SCHEMA_VERSION),
});
export type LearningCandidate = z.infer<typeof LearningCandidateSchema>;

export const CustomerMemorySchema = z.object({
  waId: z.string().min(1),
  preferredDivision: DivisionSchema.optional(),
  preferredLanguage: LanguageSchema.optional(),
  recentProductIds: z.array(z.string()).max(6).default([]),
  recentCategories: z.array(z.string()).max(6).default([]),
  pendingQuestion: z.string().max(240).optional(),
  rollingSummary: z.string().max(600).default(""),
  lastTurns: z
    .array(
      z.object({
        direction: z.enum(["in", "out"]),
        text: z.string().max(320),
        timestamp: z.number().nonnegative(),
      })
    )
    .max(8)
    .default([]),
  updatedAt: z.number().nonnegative(),
  expiresAt: z.number().nonnegative(),
  schemaVersion: z.number().int().default(SCHEMA_VERSION),
});
export type CustomerMemory = z.infer<typeof CustomerMemorySchema>;

// ---------------------------------------------------------------------------
// Feature Flags (Safe defaults: writes OFF, intelligence configurable)
// ---------------------------------------------------------------------------

export function isAiIntelligenceEnabled(): boolean {
  const flag = (process.env.AI_INTELLIGENCE_ENABLED || "").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

export function isAiLearningEnabled(): boolean {
  const flag = (process.env.AI_LEARNING_ENABLED || "true").trim().toLowerCase();
  return flag !== "0" && flag !== "false" && flag !== "no";
}

export function isAiAdminWritesEnabled(): boolean {
  const flag = (process.env.AI_ADMIN_WRITES_ENABLED || "false").trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

export function getMemoryRetentionDays(): number {
  const raw = Number(process.env.AI_MEMORY_RETENTION_DAYS || 30);
  return Number.isFinite(raw) && raw >= 1 && raw <= 365 ? Math.floor(raw) : 30;
}
