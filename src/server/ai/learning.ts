import { rtdbGet, rtdbPatch, rtdbSet, safeKey } from "@/lib/rtdb";
import {
  LearningCandidateSchema,
  SCHEMA_VERSION,
  isAiLearningEnabled,
  type AiDivision,
  type AiLanguage,
  type KnowledgeEntry,
  type LearningCandidate,
} from "./schemas";
import { upsertVersionedKnowledgeEntry } from "./retrieval";
import { redactPiiText } from "./memory";

/** Normalizes a question into a deduplication key so repeated gaps increment frequency. */
export function normalizeLearningKey(question: string, division: AiDivision): string {
  const core = String(question || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => w.length >= 2)
    .slice(0, 8)
    .join("_");
  return safeKey(`${division}_${core || "general"}`).slice(0, 120);
}

async function generateProposedDraftAnswer(options: {
  question: string;
  division: AiDivision;
  verifiedContext: string;
}): Promise<{ proposedTitle: string; proposedAnswer: string; uncertaintyNote: string }> {
  const fallbackTitle = options.question.slice(0, 80);
  const fallbackAnswer =
    options.verifiedContext ||
    "Staff review needed: add verified policy/product detail before publishing to approved FAQ.";
  const fallbackUncertainty = "Verify warranty, exact pricing, and SLA before approving.";

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      proposedTitle: fallbackTitle,
      proposedAnswer: fallbackAnswer,
      uncertaintyNote: fallbackUncertainty,
    };
  }

  try {
    const models = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-3.5-flash"];
    let rawDraftText = "";
    for (const model of models) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(5000),
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: `Draft a concise, verified YAGA GROUP FAQ entry for admin review (NEVER invent specs/prices). Return JSON {"proposedTitle","proposedAnswer","uncertaintyNote"}.\nDivision: ${options.division}\nQuestion: ${options.question}\nVerified Context: ${options.verifiedContext}`,
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 320,
              responseMimeType: "application/json",
            },
          }),
        }
      ).catch(() => null);
      if (!res || !res.ok) continue;
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawDraftText = json.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (rawDraftText) break;
    }
    if (!rawDraftText) {
      return {
        proposedTitle: fallbackTitle,
        proposedAnswer: fallbackAnswer,
        uncertaintyNote: fallbackUncertainty,
      };
    }
    const parsed = JSON.parse(rawDraftText || "{}");
    return {
      proposedTitle: String(parsed.proposedTitle || fallbackTitle).slice(0, 160),
      proposedAnswer: String(parsed.proposedAnswer || fallbackAnswer).slice(0, 1400),
      uncertaintyNote: String(parsed.uncertaintyNote || fallbackUncertainty).slice(0, 300),
    };
  } catch {
    return {
      proposedTitle: fallbackTitle,
      proposedAnswer: fallbackAnswer,
      uncertaintyNote: fallbackUncertainty,
    };
  }
}

/**
 * Captures unresolved questions, warranty gaps, or customer corrections into `ai_learning_queue`
 * for supervised admin review. Never auto-publishes into live answers!
 */
export async function recordLearningCandidate(options: {
  question: string;
  division: AiDivision;
  locale: AiLanguage;
  reason: LearningCandidate["reason"];
  verifiedContext?: string;
  sourceRefs?: string[];
  now?: number;
  dryRun?: boolean;
}): Promise<LearningCandidate | null> {
  if (!isAiLearningEnabled()) return null;
  const cleanQ = redactPiiText(options.question).slice(0, 500);
  if (!cleanQ) return null;

  const now = options.now ?? Date.now();
  const normalizedKey = normalizeLearningKey(cleanQ, options.division);
  const candidateId = `learn_${normalizedKey}`;

  const existing = options.dryRun
    ? null
    : await rtdbGet<LearningCandidate>(`ai_learning_queue/${candidateId}`).catch(() => null);

  if (existing && existing.status === "pending") {
    const nextFreq = (Number(existing.frequency) || 1) + 1;
    const examples = Array.from(new Set([...(existing.redactedExamples || []), cleanQ])).slice(-5);
    const updated: LearningCandidate = LearningCandidateSchema.parse({
      ...existing,
      frequency: nextFreq,
      redactedExamples: examples,
      updatedAt: now,
    });
    if (!options.dryRun) {
      await rtdbPatch(`ai_learning_queue/${candidateId}`, {
        frequency: nextFreq,
        redactedExamples: examples,
        updatedAt: now,
      }).catch(() => {});
    }
    return updated;
  }

  const draft = options.dryRun
    ? {
        proposedTitle: cleanQ.slice(0, 80),
        proposedAnswer: options.verifiedContext || "Pending admin verification.",
        uncertaintyNote: "Requires human review before publishing.",
      }
    : await generateProposedDraftAnswer({
        question: cleanQ,
        division: options.division,
        verifiedContext: options.verifiedContext || "",
      });

  const entry: LearningCandidate = LearningCandidateSchema.parse({
    id: candidateId,
    normalizedKey,
    sampleQuestion: cleanQ,
    redactedExamples: [cleanQ],
    division: options.division,
    locale: options.locale,
    reason: options.reason,
    proposedTitle: draft.proposedTitle,
    proposedAnswer: draft.proposedAnswer,
    sourceRefs: options.sourceRefs || [],
    uncertaintyNote: draft.uncertaintyNote,
    frequency: 1,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    schemaVersion: SCHEMA_VERSION,
  });

  if (!options.dryRun) {
    await rtdbSet(`ai_learning_queue/${candidateId}`, entry).catch(() => {});
  }
  return entry;
}

/** Lists learning queue items ordered by status ("pending" first) & frequency. */
export async function listLearningCandidates(): Promise<LearningCandidate[]> {
  const raw = await rtdbGet<Record<string, LearningCandidate>>("ai_learning_queue").catch(
    () => null
  );
  const rank = (s: string) => (s === "pending" ? 0 : s === "approved" ? 1 : 2);
  return Object.values(raw || {})
    .filter((c) => Boolean(c?.id))
    .sort(
      (a, b) =>
        rank(a.status) - rank(b.status) ||
        (Number(b.frequency) || 1) - (Number(a.frequency) || 1) ||
        b.updatedAt - a.updatedAt
    );
}

/** Approves a learning candidate, publishes a versioned `ai_knowledge` entry, and invalidates RAG cache. */
export async function approveAndPublishLearningCandidate(options: {
  candidateId: string;
  title: string;
  content: string;
  division: AiDivision;
  locale?: "ta" | "en" | "tanglish" | "hi" | "all";
  tags?: string[];
  aliases?: string[];
  sourceRef: string;
  reviewer: string;
}): Promise<{ candidate: LearningCandidate | null; knowledge: KnowledgeEntry }> {
  const now = Date.now();
  const existing = await rtdbGet<LearningCandidate>(`ai_learning_queue/${options.candidateId}`).catch(
    () => null
  );

  const knowledge = await upsertVersionedKnowledgeEntry({
    title: options.title,
    content: options.content,
    division: options.division,
    locale: options.locale || "all",
    tags: options.tags || [],
    aliases: Array.from(
      new Set([
        ...(options.aliases || []),
        ...(existing?.sampleQuestion ? [existing.sampleQuestion] : []),
      ])
    ).slice(0, 20),
    sourceRef: options.sourceRef || `learning_${options.candidateId}`,
    status: "approved",
    author: options.reviewer,
    reviewer: options.reviewer,
  });

  if (existing) {
    await rtdbPatch(`ai_learning_queue/${options.candidateId}`, {
      status: "published",
      publishedKnowledgeId: knowledge.id,
      reviewer: options.reviewer,
      proposedTitle: options.title,
      proposedAnswer: options.content,
      updatedAt: now,
    }).catch(() => {});
  }

  return {
    candidate: existing
      ? {
          ...existing,
          status: "published",
          publishedKnowledgeId: knowledge.id,
          reviewer: options.reviewer,
          updatedAt: now,
        }
      : null,
    knowledge,
  };
}

/** Rejects a noisy or invalid learning candidate cleanly. */
export async function rejectLearningCandidate(
  candidateId: string,
  reviewer: string
): Promise<boolean> {
  return rtdbPatch(`ai_learning_queue/${candidateId}`, {
    status: "rejected",
    reviewer,
    updatedAt: Date.now(),
  });
}
