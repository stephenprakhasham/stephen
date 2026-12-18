# YAGA AI v2 — Architecture, Setup & Rollback Guide

Feature branch: `feat/yaga-ai-v2` (non-breaking, gated by feature flags).

## 1. Feature Flags (`.env.example`)
- `AI_INTELLIGENCE_ENABLED=false` (set `true` on staging/preview first to enable YAGA AI v2 orchestrator for customer WhatsApp replies)
- `AI_LEARNING_ENABLED=true` (captures unresolved queries, missing warranties, and customer corrections into `ai_learning_queue`)
- `AI_ADMIN_WRITES_ENABLED=false` (Phase 4 admin price/stock mutations stay disabled until audited & approved)
- `AI_MEMORY_RETENTION_DAYS=30` (auto-purged daily via `/api/whatsapp/cron/morning`)

## 2. Implemented Modules
- `src/server/ai/schemas.ts` — Zod intent, entity, tool contract, knowledge, learning & memory schemas
- `src/server/ai/prompts.ts` — Versioned prompts (`v2.0.0`) with strict grounded-truth & anti-injection policies
- `src/server/ai/intent.ts` — Adversarial injection detector + Gemini JSON/heuristic multilingual intent classifier (`ta` / `en` / `tanglish` / `hi`)
- `src/server/ai/tools.ts` — 7 Zod-validated bounded read-only customer tools + strict sender-only order ownership lock
- `src/server/ai/validation.ts` — Grounded response validator preventing hallucinated prices, invented warranties, secret leaks & cross-customer data leaks
- `src/server/ai/retrieval.ts` — Versioned approved knowledge base (`ai_knowledge`, `ai_knowledge_versions`) with alias matching, expiry checks & rollback
- `src/server/ai/memory.ts` — 30-day scoped customer memory (`ai_customer_memory`) with phone/email PII redaction & cron purge
- `src/server/ai/learning.ts` — Supervised learning queue (`ai_learning_queue`) with frequency tracking and Admin Approve-to-Publish
- `src/server/ai/orchestrator.ts` — End-to-end orchestration + `ai_inbound_events` deduplication
- `src/app/api/ai/admin/route.ts` & `src/components/admin/AiBrainAdminPanel.tsx` — Admin Knowledge Editor, Learning Queue review, Handoffs & Dry Sandbox (`🧠 AI Brain & Learning` tab in `/admin/whatsapp`)

## 3. Firebase RTDB Security Rules (`firebase-rules.json`)
All 13 `ai_*` nodes are locked with default-deny client rules (readable/writable only by `ADMIN_UIDS` or server `FIREBASE_DB_SECRET`), indexed on `status`, `createdAt`, `division`, `normalizedKey`, `updatedAt`, and `expiresAt`.
Deploy updated rules in Firebase Console → Realtime Database → Rules, or via `firebase deploy --only database`.

## 4. Verification Commands
```bash
npm run test:ai         # YAGA AI v2 security, validator, memory, RAG & 50-case Golden Dataset
npm run test:whatsapp   # WhatsApp webhook, bot routing, bulk broadcast & CTWA 72h tests
npm run test:voice      # Voice AI & showroom knowledge tests
npx tsc --noEmit        # Full TypeScript check
npm run build           # Next.js production build check
```

## 5. Rollback Plan
1. Instant runtime rollback: set `AI_INTELLIGENCE_ENABLED=false` (zero redeploy needed if toggled in env). Legacy WhatsApp bot pipeline handles 100% of traffic identically.
2. Code rollback: `git checkout master` (all v2 code lives cleanly on `feat/yaga-ai-v2`).
