import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { rtdbGet, rtdbPatch, rtdbSet } from "@/lib/rtdb";
import {
  SCHEMA_VERSION,
  getMemoryRetentionDays,
  isAiAdminWritesEnabled,
  isAiIntelligenceEnabled,
  isAiLearningEnabled,
  type AiDivision,
} from "@/server/ai/schemas";
import {
  archiveKnowledgeEntry,
  listAllKnowledgeForAdmin,
  rollbackKnowledgeVersion,
  upsertVersionedKnowledgeEntry,
} from "@/server/ai/retrieval";
import {
  approveAndPublishLearningCandidate,
  listLearningCandidates,
  rejectLearningCandidate,
} from "@/server/ai/learning";
import {
  approveAndExecuteAdminProposal,
  listAdminProposals,
  listAiAuditLogs,
  proposeFirebaseProductChange,
  rejectAdminProposal,
} from "@/server/ai/proposals";
import { processWithIntelligentAi } from "@/server/ai/orchestrator";

export const runtime = "nodejs";

function unauthorizedOrError(err: unknown) {
  const status = err instanceof AuthError ? err.status : 401;
  const message = err instanceof Error ? err.message : "Authentication required.";
  return NextResponse.json({ ok: false, error: message }, { status });
}

function resolveActorName(auth: Awaited<ReturnType<typeof requireWhatsAppAdmin>>): string {
  return auth.via === "firebase" ? `firebase:${auth.uid.slice(0, 8)}` : `staff:${auth.ctx.user.id}`;
}

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    return unauthorizedOrError(err);
  }

  const [knowledge, learningQueue, handoffsRaw, evalRunsRaw, proposals, auditLogs] = await Promise.all([
    listAllKnowledgeForAdmin().catch(() => []),
    listLearningCandidates().catch(() => []),
    rtdbGet<Record<string, Record<string, unknown>>>("ai_handoffs").catch(() => null),
    rtdbGet<Record<string, Record<string, unknown>>>("ai_evaluation_runs").catch(() => null),
    listAdminProposals().catch(() => []),
    listAiAuditLogs().catch(() => []),
  ]);

  const handoffs = Object.values(handoffsRaw || {})
    .filter(Boolean)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 30);

  const evaluations = Object.values(evalRunsRaw || {})
    .filter(Boolean)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .slice(0, 10);

  return NextResponse.json({
    ok: true,
    flags: {
      intelligenceEnabled: isAiIntelligenceEnabled(),
      learningEnabled: isAiLearningEnabled(),
      adminWritesEnabled: isAiAdminWritesEnabled(),
      memoryRetentionDays: getMemoryRetentionDays(),
    },
    stats: {
      approvedKnowledgeCount: knowledge.filter((k) => k.status === "approved").length,
      totalKnowledgeCount: knowledge.length,
      pendingLearningCount: learningQueue.filter((l) => l.status === "pending").length,
      openHandoffCount: handoffs.filter((h) => h.status === "open").length,
      pendingProposalCount: proposals.filter((p) => p.status === "pending").length,
    },
    knowledge,
    learningQueue,
    handoffs,
    evaluations,
    proposals,
    auditLogs,
  });
}

export async function POST(req: Request) {
  let auth: Awaited<ReturnType<typeof requireWhatsAppAdmin>>;
  try {
    auth = await requireWhatsAppAdmin(req);
  } catch (err) {
    return unauthorizedOrError(err);
  }
  const actor = resolveActorName(auth);

  const body = (await req.json().catch(() => null)) as {
    action?:
      | "upsert_knowledge"
      | "rollback_knowledge"
      | "archive_knowledge"
      | "publish_learning"
      | "reject_learning"
      | "resolve_handoff"
      | "test_sandbox"
      | "propose_write"
      | "approve_proposal"
      | "reject_proposal";
    id?: string;
    title?: string;
    content?: string;
    division?: AiDivision;
    locale?: "ta" | "en" | "tanglish" | "hi" | "all";
    tags?: string[];
    aliases?: string[];
    sourceRef?: string;
    status?: "draft" | "approved" | "archived";
    targetVersion?: number;
    testQuery?: string;
    shop?: "hot_deals" | "wholesale";
    productId?: string;
    field?: "price" | "mrp" | "stockQty" | "status";
    newValue?: number | string;
    reason?: string;
    expectedHash?: string;
  } | null;

  if (!body?.action) {
    return NextResponse.json({ ok: false, error: "action is required." }, { status: 400 });
  }

  if (body.action === "upsert_knowledge") {
    const title = (body.title || "").trim();
    const content = (body.content || "").trim();
    if (!title || !content) {
      return NextResponse.json({ ok: false, error: "title and content are required." }, { status: 400 });
    }
    const saved = await upsertVersionedKnowledgeEntry({
      id: body.id,
      title,
      content,
      division: body.division || "all",
      locale: body.locale || "all",
      tags: body.tags || [],
      aliases: body.aliases || [],
      sourceRef: body.sourceRef || "admin_editor",
      status: body.status || "approved",
      author: actor,
      reviewer: actor,
    });
    const knowledge = await listAllKnowledgeForAdmin();
    return NextResponse.json({ ok: true, entry: saved, knowledge });
  }

  if (body.action === "rollback_knowledge") {
    if (!body.id || !body.targetVersion) {
      return NextResponse.json({ ok: false, error: "id and targetVersion are required." }, { status: 400 });
    }
    const restored = await rollbackKnowledgeVersion({
      entryId: body.id,
      targetVersion: Number(body.targetVersion),
      reviewer: actor,
    });
    if (!restored) {
      return NextResponse.json({ ok: false, error: "Target version snapshot not found." }, { status: 404 });
    }
    const knowledge = await listAllKnowledgeForAdmin();
    return NextResponse.json({ ok: true, entry: restored, knowledge });
  }

  if (body.action === "archive_knowledge") {
    if (!body.id) return NextResponse.json({ ok: false, error: "id required." }, { status: 400 });
    await archiveKnowledgeEntry(body.id, actor);
    const knowledge = await listAllKnowledgeForAdmin();
    return NextResponse.json({ ok: true, knowledge });
  }

  if (body.action === "publish_learning") {
    if (!body.id || !body.title || !body.content) {
      return NextResponse.json({ ok: false, error: "id, title and content are required." }, { status: 400 });
    }
    const out = await approveAndPublishLearningCandidate({
      candidateId: body.id,
      title: body.title,
      content: body.content,
      division: body.division || "all",
      locale: body.locale || "all",
      tags: body.tags || [],
      aliases: body.aliases || [],
      sourceRef: body.sourceRef || `learning_approved_by_${actor}`,
      reviewer: actor,
    });
    const [knowledge, learningQueue] = await Promise.all([
      listAllKnowledgeForAdmin(),
      listLearningCandidates(),
    ]);
    return NextResponse.json({ ok: true, ...out, knowledge, learningQueue });
  }

  if (body.action === "reject_learning") {
    if (!body.id) return NextResponse.json({ ok: false, error: "id required." }, { status: 400 });
    await rejectLearningCandidate(body.id, actor);
    const learningQueue = await listLearningCandidates();
    return NextResponse.json({ ok: true, learningQueue });
  }

  if (body.action === "resolve_handoff") {
    if (!body.id) return NextResponse.json({ ok: false, error: "id required." }, { status: 400 });
    await rtdbPatch(`ai_handoffs/${body.id}`, {
      status: "resolved",
      resolvedBy: actor,
      resolvedAt: Date.now(),
    });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "test_sandbox") {
    const q = (body.testQuery || "").trim();
    if (!q) return NextResponse.json({ ok: false, error: "testQuery required." }, { status: 400 });
    const sim = await processWithIntelligentAi({
      messageId: `sandbox_${Date.now()}`,
      senderWaId: "919000000888",
      senderName: "Admin AI Sandbox",
      text: q,
      dryRun: true,
    });
    await rtdbSet(`ai_evaluation_runs/${sim.correlationId}`, {
      id: sim.correlationId,
      query: q,
      intent: sim.classification.intent,
      language: sim.classification.language,
      division: sim.classification.division,
      toolsUsed: sim.toolsUsed,
      knowledgeIds: sim.knowledgeIds,
      validationFlags: sim.validationFlags,
      latencyMs: sim.latencyMs,
      createdAt: Date.now(),
      schemaVersion: SCHEMA_VERSION,
    }).catch(() => {});
    return NextResponse.json({ ok: true, simulation: sim });
  }

  if (body.action === "propose_write") {
    if (!body.productId || !body.field || body.newValue === undefined) {
      return NextResponse.json(
        { ok: false, error: "productId, field and newValue are required." },
        { status: 400 }
      );
    }
    const created = await proposeFirebaseProductChange({
      shop: body.shop === "wholesale" ? "wholesale" : "hot_deals",
      productId: body.productId.trim(),
      field: body.field,
      newValue: body.newValue,
      reason: body.reason || "Admin panel proposal",
      actor,
    });
    if (!created.ok) {
      return NextResponse.json({ ok: false, error: created.error }, { status: 400 });
    }
    const proposals = await listAdminProposals();
    return NextResponse.json({ ok: true, proposal: created.proposal, proposals });
  }

  if (body.action === "approve_proposal") {
    if (!body.id) return NextResponse.json({ ok: false, error: "id required." }, { status: 400 });
    const execRes = await approveAndExecuteAdminProposal({
      proposalId: body.id,
      reviewer: actor,
      expectedHash: body.expectedHash,
    });
    const [proposals, auditLogs] = await Promise.all([
      listAdminProposals(),
      listAiAuditLogs(),
    ]);
    return NextResponse.json({
      ok: execRes.ok,
      result: execRes,
      error: execRes.error,
      proposals,
      auditLogs,
    });
  }

  if (body.action === "reject_proposal") {
    if (!body.id) return NextResponse.json({ ok: false, error: "id required." }, { status: 400 });
    await rejectAdminProposal(body.id, actor);
    const proposals = await listAdminProposals();
    return NextResponse.json({ ok: true, proposals });
  }

  return NextResponse.json({ ok: false, error: "Unsupported action." }, { status: 400 });
}
