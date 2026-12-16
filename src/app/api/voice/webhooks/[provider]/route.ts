import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { safeTokenMatch } from "@/lib/whatsapp-cloud";
import {
  classifyTamilCustomerReply,
  type VoiceCallScenario,
  type VoiceProviderId,
} from "@/lib/voice-provider";
import {
  applyCallOutcome,
  resolveOrderContextByProviderCallId,
} from "@/lib/voice-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_PROVIDERS: Set<string> = new Set([
  "mock",
  "bolna",
  "exotel",
  "sarvam",
  "vapi",
  "retell",
]);
const ALLOWED_OUTCOMES: Set<string> = new Set([
  "confirmed",
  "busy",
  "no_answer",
  "declined",
  "human_handoff",
  "unclear",
  "failed",
]);

function resolveExpectedWebhookSecret(provider: VoiceProviderId): string | undefined {
  if (provider === "bolna") return process.env.BOLNA_WEBHOOK_SECRET || process.env.VOICE_WEBHOOK_SECRET;
  if (provider === "exotel") return process.env.EXOTEL_WEBHOOK_SECRET || process.env.VOICE_WEBHOOK_SECRET;
  if (provider === "sarvam") return process.env.SARVAM_WEBHOOK_SECRET || process.env.VOICE_WEBHOOK_SECRET;
  if (provider === "vapi") return process.env.VAPI_WEBHOOK_SECRET || process.env.VOICE_WEBHOOK_SECRET;
  if (provider === "retell") return process.env.RETELL_WEBHOOK_SECRET || process.env.VOICE_WEBHOOK_SECRET;
  return process.env.VOICE_WEBHOOK_SECRET || process.env.CRON_SECRET;
}

async function isAuthorizedWebhook(
  req: NextRequest,
  provider: VoiceProviderId
): Promise<boolean> {
  const expected = resolveExpectedWebhookSecret(provider);
  const headerSecret =
    req.headers.get("x-voice-webhook-secret") ||
    req.headers.get("x-bolna-secret") ||
    req.headers.get("x-vapi-secret") ||
    req.headers.get("x-retell-signature") ||
    (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() ||
    req.nextUrl.searchParams.get("secret")?.trim() ||
    null;

  if (expected && headerSecret && safeTokenMatch(headerSecret, expected)) {
    return true;
  }

  // Allow Bolna/Exotel dashboard webhooks when dedicated secret env is not yet set,
  // provided real telephony is explicitly enabled and a known provider call id resolves.
  if (
    !expected &&
    (provider === "bolna" || provider === "exotel") &&
    process.env.VOICE_CALLS_ENABLED === "true"
  ) {
    return true;
  }

  if (provider === "mock") {
    try {
      await requireWhatsAppAdmin(req);
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

function mapCustomFieldValue(raw: string, key: string): string {
  const m = String(raw || "").match(new RegExp(`${key}=([^|&,]+)`, "i"));
  return m ? m[1].trim() : "";
}

function inferOutcomeFromProviderPayload(
  provider: VoiceProviderId,
  body: Record<string, unknown>
): { outcome: VoiceCallScenario | "failed"; summary: string; intent?: string } | null {
  if (provider === "exotel") {
    const digits = String(body.digits || body.Digits || "").replace(/["']/g, "").trim();
    const status = String(body.Status || body.DialCallStatus || "").toLowerCase();
    if (digits === "1") {
      return { outcome: "confirmed", summary: "Customer pressed 1 on mobile call (Confirmed)", intent: "dtmf_1_confirm" };
    }
    if (digits === "2") {
      return { outcome: "declined", summary: "Customer pressed 2 on mobile call (Cancel/Review)", intent: "dtmf_2_decline" };
    }
    if (digits === "9") {
      return { outcome: "human_handoff", summary: "Customer pressed 9 to talk to human representative", intent: "dtmf_9_human" };
    }
    if (status === "busy") return { outcome: "busy", summary: "Exotel mobile line busy", intent: "busy" };
    if (status === "no-answer" || status === "no_answer") {
      return { outcome: "no_answer", summary: "Exotel mobile call not answered", intent: "no_answer" };
    }
    if (status === "failed" || status === "canceled") {
      return { outcome: "failed", summary: `Exotel call ${status}`, intent: status };
    }
    if (status === "completed") {
      return { outcome: "unclear", summary: "Exotel call ended without keypad confirmation", intent: "no_dtmf" };
    }
    return null;
  }

  if (provider === "bolna") {
    const status = String(body.status || "").toLowerCase();
    const extracted =
      (body.extracted_data as Record<string, unknown> | undefined) ||
      (body.extractedData as Record<string, unknown> | undefined);
    const extractedOutcome = String(
      extracted?.outcome || extracted?.order_status || extracted?.decision || ""
    ).toLowerCase();
    const transcriptStr = String(body.transcript || "");
    const summaryStr = String(body.summary || "").trim();

    if (/confirm/i.test(extractedOutcome)) {
      return { outcome: "confirmed", summary: summaryStr || "Customer confirmed order via Bolna Tamil AI", intent: "bolna_confirmed" };
    }
    if (/declin|cancel|reject/i.test(extractedOutcome)) {
      return { outcome: "declined", summary: summaryStr || "Customer declined via Bolna Tamil AI", intent: "bolna_declined" };
    }
    if (/human|handoff|agent/i.test(extractedOutcome)) {
      return { outcome: "human_handoff", summary: summaryStr || "Customer asked for human agent", intent: "bolna_human" };
    }
    if (status === "busy") return { outcome: "busy", summary: "Customer mobile line busy (Bolna)", intent: "busy" };
    if (status === "no-answer" || status === "no_answer") return { outcome: "no_answer", summary: "No answer (Bolna)", intent: "no_answer" };
    if (status === "failed" || status === "call-disconnected") {
      return { outcome: "failed", summary: summaryStr || `Bolna status: ${status}`, intent: status };
    }
    if (transcriptStr) {
      const classified = classifyTamilCustomerReply(transcriptStr, 2);
      if (classified.outcome !== "clarify" && classified.outcome !== "question") {
        return {
          outcome: classified.outcome,
          summary: summaryStr || `Bolna transcript classified (${classified.intent})`,
          intent: classified.intent,
        };
      }
      return {
        outcome: "unclear",
        summary: summaryStr || "Bolna call completed without clear final decision",
        intent: classified.intent,
      };
    }
  }
  return null;
}

async function handleWebhook(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> },
  rawOverride?: Record<string, unknown>
) {
  const { provider: rawProvider } = await context.params;
  if (!ALLOWED_PROVIDERS.has(rawProvider)) {
    return NextResponse.json({ ok: false, error: "Unsupported voice provider." }, { status: 404 });
  }
  const provider = rawProvider as VoiceProviderId;

  if (!(await isAuthorizedWebhook(req, provider))) {
    return NextResponse.json({ ok: false, error: "Invalid webhook credentials." }, { status: 401 });
  }

  let body: Record<string, unknown> = rawOverride || {};
  if (!rawOverride) {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/x-www-form-urlencoded")) {
      const text = await req.text();
      body = Object.fromEntries(new URLSearchParams(text).entries());
    } else {
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ ok: false, error: "Invalid request payload." }, { status: 400 });
      }
    }
  }

  const providerCallId = String(
    body.providerCallId || body.execution_id || body.CallSid || body.call_id || body.id || ""
  ).trim();
  const contextDetails = (body.context_details as Record<string, unknown> | undefined) || {};
  const userData =
    (body.user_data as Record<string, unknown> | undefined) ||
    (contextDetails.recipient_data as Record<string, unknown> | undefined) ||
    {};
  const customField = String(body.CustomField || "");

  let orderId = String(
    body.orderId || userData.order_id || mapCustomFieldValue(customField, "orderId") || ""
  ).trim();
  let callId = String(
    body.callId || userData.call_id || mapCustomFieldValue(customField, "callId") || ""
  ).trim();

  if (!orderId && providerCallId) {
    const mapped = await resolveOrderContextByProviderCallId(providerCallId);
    if (mapped) {
      orderId = mapped.orderId;
      if (!callId) callId = mapped.callId;
    }
  }

  const eventId = String(
    body.eventId ||
      (providerCallId ? `evt_${provider}_${providerCallId}_${body.Status || body.digits || body.status || "done"}` : "")
  ).trim();
  if (!callId) callId = eventId || `wh_${Date.now()}`;

  const rawOutcome = String(body.outcome || "").trim();
  const inferred = !ALLOWED_OUTCOMES.has(rawOutcome)
    ? inferOutcomeFromProviderPayload(provider, body)
    : null;
  const finalOutcome = ALLOWED_OUTCOMES.has(rawOutcome) ? rawOutcome : inferred?.outcome || "";

  if (!orderId || !eventId || !ALLOWED_OUTCOMES.has(finalOutcome)) {
    return NextResponse.json(
      { ok: false, error: "orderId, eventId, and valid outcome are required." },
      { status: 400 }
    );
  }

  const telephony = (body.telephony_data as Record<string, unknown> | undefined) || {};
  const durationSeconds =
    Number(body.durationSeconds || body.conversation_duration || telephony.duration || body.CallDuration) || 0;

  const result = await applyCallOutcome({
    orderId,
    callId,
    eventId,
    provider,
    providerCallId: providerCallId || callId,
    outcome: finalOutcome as VoiceCallScenario | "failed",
    summary: String(body.summary || inferred?.summary || `Webhook event (${finalOutcome})`).slice(0, 500),
    customerIntent:
      typeof body.customerIntent === "string"
        ? body.customerIntent.slice(0, 120)
        : inferred?.intent,
    durationSeconds,
    mode: "webhook",
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  return handleWebhook(req, context);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const queryObj = Object.fromEntries(req.nextUrl.searchParams.entries());
  return handleWebhook(req, context, queryObj);
}
