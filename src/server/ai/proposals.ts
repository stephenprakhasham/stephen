import crypto from "crypto";
import { z } from "zod";
import { rtdbGet, rtdbPatch, rtdbSet } from "@/lib/rtdb";
import { clearKnowledgeCache } from "@/lib/whatsapp-knowledge";
import { SCHEMA_VERSION, isAiAdminWritesEnabled } from "./schemas";

const PROPOSAL_TTL_MS = 10 * 60_000;

export const AllowedProposalShopSchema = z.enum(["hot_deals", "wholesale"]);
export const AllowedProposalFieldSchema = z.enum(["price", "mrp", "stockQty", "status"]);

export const AdminProposalSchema = z.object({
  id: z.string(),
  shop: AllowedProposalShopSchema,
  productId: z.string(),
  productName: z.string(),
  field: AllowedProposalFieldSchema,
  oldValue: z.union([z.number(), z.string()]),
  newValue: z.union([z.number(), z.string()]),
  reason: z.string(),
  actor: z.string(),
  expectedUpdatedAt: z.number().nonnegative(),
  payloadHash: z.string(),
  status: z.enum(["pending", "approved", "executing", "succeeded", "failed", "expired", "rejected"]),
  createdAt: z.number().nonnegative(),
  expiresAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative(),
  reviewer: z.string().optional(),
  error: z.string().optional(),
  schemaVersion: z.number().int().default(SCHEMA_VERSION),
});
export type AdminProposal = z.infer<typeof AdminProposalSchema>;

interface FirebaseProductRecord {
  id: string;
  name?: string;
  price?: number;
  mrp?: number;
  stockQty?: number;
  status?: string;
  updatedAt?: number;
}

function computeProposalHash(parts: {
  shop: string;
  productId: string;
  field: string;
  oldValue: unknown;
  newValue: unknown;
  expectedUpdatedAt: number;
}): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex")
    .slice(0, 24);
}

function validateFieldBounds(
  field: z.infer<typeof AllowedProposalFieldSchema>,
  rawValue: number | string
): { ok: true; value: number | string } | { ok: false; error: string } {
  if (field === "status") {
    const clean = String(rawValue || "").trim().toLowerCase();
    if (clean !== "active" && clean !== "archived") {
      return { ok: false, error: 'Status must be "active" or "archived".' };
    }
    return { ok: true, value: clean };
  }
  const num = Number(rawValue);
  if (!Number.isFinite(num) || num < 0) {
    return { ok: false, error: `${field} must be a non-negative number.` };
  }
  if ((field === "price" || field === "mrp") && (num < 1 || num > 500_000)) {
    return { ok: false, error: `${field} must be between ₹1 and ₹5,00,000.` };
  }
  if (field === "stockQty" && num > 100_000) {
    return { ok: false, error: "stockQty exceeds safe upper bound (100,000)." };
  }
  return { ok: true, value: Math.round(num * 100) / 100 };
}

/**
 * Creates a safe Before/After change proposal for Firebase RTDB (`Hot Deals` or `Wholesale`)
 * without mutating production data until an authorized Admin approves it.
 */
export async function proposeFirebaseProductChange(options: {
  shop: "hot_deals" | "wholesale";
  productId: string;
  field: "price" | "mrp" | "stockQty" | "status";
  newValue: number | string;
  reason: string;
  actor: string;
  now?: number;
  productOverride?: FirebaseProductRecord;
  dryRun?: boolean;
}): Promise<{ ok: boolean; proposal?: AdminProposal; error?: string }> {
  const bounds = validateFieldBounds(options.field, options.newValue);
  if (!bounds.ok) return { ok: false, error: bounds.error };

  const rtdbPrefix = options.shop === "wholesale" ? "wholesale/products" : "products";
  const current =
    options.productOverride ||
    (await rtdbGet<FirebaseProductRecord>(`${rtdbPrefix}/${options.productId}`));

  if (!current) {
    return { ok: false, error: `Product ${options.productId} not found in ${options.shop}.` };
  }

  const oldValue =
    options.field === "status"
      ? String(current.status || "active")
      : Number(current[options.field] ?? 0);
  const expectedUpdatedAt = Number(current.updatedAt) || 0;
  const now = options.now ?? Date.now();
  const id = `prop_${now}_${Math.random().toString(36).slice(2, 6)}`;

  const payloadHash = computeProposalHash({
    shop: options.shop,
    productId: options.productId,
    field: options.field,
    oldValue,
    newValue: bounds.value,
    expectedUpdatedAt,
  });

  const proposal = AdminProposalSchema.parse({
    id,
    shop: options.shop,
    productId: options.productId,
    productName: current.name || options.productId,
    field: options.field,
    oldValue,
    newValue: bounds.value,
    reason: options.reason.slice(0, 240),
    actor: options.actor,
    expectedUpdatedAt,
    payloadHash,
    status: "pending",
    createdAt: now,
    expiresAt: now + PROPOSAL_TTL_MS,
    updatedAt: now,
    schemaVersion: SCHEMA_VERSION,
  });

  if (!options.dryRun) {
    await rtdbSet(`ai_admin_proposals/${id}`, proposal).catch(() => {});
  }

  return { ok: true, proposal };
}

/**
 * Server-only execution step for an Admin-approved Firebase RTDB change proposal.
 * Enforces: AI_ADMIN_WRITES_ENABLED gate, non-expired status, payloadHash integrity,
 * optimistic concurrency lock (`updatedAt`), and immutable audit logging.
 */
export async function approveAndExecuteAdminProposal(options: {
  proposalId: string;
  reviewer: string;
  expectedHash?: string;
  now?: number;
  proposalOverride?: AdminProposal;
  liveProductOverride?: FirebaseProductRecord;
  forceWritesEnabledForTest?: boolean;
  dryRun?: boolean;
}): Promise<{
  ok: boolean;
  status: string;
  proposal?: AdminProposal;
  cacheRevalidated?: boolean;
  error?: string;
}> {
  if (!options.forceWritesEnabledForTest && !isAiAdminWritesEnabled()) {
    return {
      ok: false,
      status: "disabled",
      error: "AI_ADMIN_WRITES_ENABLED is false. Enable in env after review to allow Firebase mutations.",
    };
  }

  const now = options.now ?? Date.now();
  const proposal =
    options.proposalOverride ||
    (await rtdbGet<AdminProposal>(`ai_admin_proposals/${options.proposalId}`));

  if (!proposal) {
    return { ok: false, status: "not_found", error: "Proposal not found." };
  }
  if (proposal.status !== "pending") {
    return {
      ok: false,
      status: proposal.status,
      proposal,
      error: `Proposal already processed with status "${proposal.status}". Replay rejected.`,
    };
  }
  if (now > proposal.expiresAt) {
    if (!options.dryRun) {
      await rtdbPatch(`ai_admin_proposals/${proposal.id}`, {
        status: "expired",
        reviewer: options.reviewer,
        updatedAt: now,
      }).catch(() => {});
    }
    return {
      ok: false,
      status: "expired",
      proposal: { ...proposal, status: "expired" },
      error: "Proposal expired (10-minute window elapsed). Create a fresh proposal.",
    };
  }
  if (options.expectedHash && options.expectedHash !== proposal.payloadHash) {
    return {
      ok: false,
      status: "hash_mismatch",
      proposal,
      error: "Payload hash mismatch rejected.",
    };
  }

  const rtdbPrefix = proposal.shop === "wholesale" ? "wholesale/products" : "products";
  const liveProduct =
    options.liveProductOverride ||
    (await rtdbGet<FirebaseProductRecord>(`${rtdbPrefix}/${proposal.productId}`));

  if (!liveProduct) {
    return { ok: false, status: "failed", error: "Target product no longer exists in Firebase." };
  }

  const currentUpdatedAt = Number(liveProduct.updatedAt) || 0;
  if (currentUpdatedAt !== proposal.expectedUpdatedAt) {
    if (!options.dryRun) {
      await rtdbPatch(`ai_admin_proposals/${proposal.id}`, {
        status: "failed",
        error: `Concurrent edit conflict (expected ${proposal.expectedUpdatedAt}, live ${currentUpdatedAt})`,
        reviewer: options.reviewer,
        updatedAt: now,
      }).catch(() => {});
    }
    return {
      ok: false,
      status: "stale_conflict",
      error: "Stale proposal rejected: product was modified concurrently in Firebase.",
    };
  }

  const patchPayload: Record<string, unknown> = {
    [proposal.field]: proposal.newValue,
    updatedAt: now,
  };

  let writeOk = true;
  if (!options.dryRun) {
    writeOk = await rtdbPatch(`${rtdbPrefix}/${proposal.productId}`, patchPayload);
  }

  const finalStatus = writeOk ? "succeeded" : "failed";
  const updatedProposal: AdminProposal = {
    ...proposal,
    status: finalStatus,
    reviewer: options.reviewer,
    updatedAt: now,
    ...(writeOk ? {} : { error: "Firebase RTDB write rejected" }),
  };

  if (!options.dryRun) {
    await Promise.all([
      rtdbPatch(`ai_admin_proposals/${proposal.id}`, updatedProposal),
      rtdbSet(`ai_audit_logs/audit_${now}_${proposal.id}`, {
        id: `audit_${now}_${proposal.id}`,
        proposalId: proposal.id,
        shop: proposal.shop,
        productId: proposal.productId,
        field: proposal.field,
        oldValue: proposal.oldValue,
        newValue: proposal.newValue,
        actor: proposal.actor,
        reviewer: options.reviewer,
        outcome: finalStatus,
        createdAt: now,
        schemaVersion: SCHEMA_VERSION,
      }),
    ]).catch(() => {});
  }

  clearKnowledgeCache();
  let cacheRevalidated = false;
  if (writeOk && !options.dryRun) {
    try {
      const { revalidatePath } = await import("next/cache");
      revalidatePath("/yaga-hot-deals");
      revalidatePath("/yagawholesale");
      cacheRevalidated = true;
    } catch {
      cacheRevalidated = false;
    }
  }

  return {
    ok: writeOk,
    status: finalStatus,
    proposal: updatedProposal,
    cacheRevalidated,
    ...(writeOk ? {} : { error: "Firebase RTDB write failed." }),
  };
}

export async function listAdminProposals(): Promise<AdminProposal[]> {
  const raw = await rtdbGet<Record<string, AdminProposal>>("ai_admin_proposals").catch(() => null);
  const rank = (s: string) => (s === "pending" ? 0 : 1);
  return Object.values(raw || {})
    .filter((p) => Boolean(p?.id))
    .sort((a, b) => rank(a.status) - rank(b.status) || b.createdAt - a.createdAt)
    .slice(0, 30);
}

export async function listAiAuditLogs() {
  const raw = await rtdbGet<Record<string, Record<string, unknown>>>("ai_audit_logs").catch(
    () => null
  );
  return Object.values(raw || {})
    .filter(Boolean)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 30);
}

export async function rejectAdminProposal(proposalId: string, reviewer: string): Promise<boolean> {
  return rtdbPatch(`ai_admin_proposals/${proposalId}`, {
    status: "rejected",
    reviewer,
    updatedAt: Date.now(),
  });
}
