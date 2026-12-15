import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { safeTokenMatch } from "@/lib/whatsapp-cloud";
import { type VoiceCallScenario, type VoiceProviderId } from "@/lib/voice-provider";
import { applyCallOutcome } from "@/lib/voice-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_PROVIDERS: Set<string> = new Set(["mock", "sarvam", "vapi", "retell"]);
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
    req.headers.get("x-vapi-secret") ||
    req.headers.get("x-retell-signature") ||
    (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() ||
    null;

  if (expected && headerSecret && safeTokenMatch(headerSecret, expected)) {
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

/**
 * Authenticated voice provider webhook endpoint.
 * Rejects unauthenticated/unsigned requests and deduplicates replayed events.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider: rawProvider } = await context.params;
  if (!ALLOWED_PROVIDERS.has(rawProvider)) {
    return NextResponse.json({ ok: false, error: "Unsupported voice provider." }, { status: 404 });
  }
  const provider = rawProvider as VoiceProviderId;

  if (!(await isAuthorizedWebhook(req, provider))) {
    return NextResponse.json({ ok: false, error: "Invalid webhook credentials." }, { status: 401 });
  }

  let body: {
    eventId?: string;
    callId?: string;
    providerCallId?: string;
    orderId?: string;
    outcome?: string;
    summary?: string;
    customerIntent?: string;
    durationSeconds?: number;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const orderId = String(body.orderId || "").trim();
  const eventId = String(body.eventId || "").trim();
  const callId = String(body.callId || eventId || `wh_${Date.now()}`).trim();
  const outcome = String(body.outcome || "").trim();

  if (!orderId || !eventId || !ALLOWED_OUTCOMES.has(outcome)) {
    return NextResponse.json(
      { ok: false, error: "orderId, eventId, and valid outcome are required." },
      { status: 400 }
    );
  }

  const result = await applyCallOutcome({
    orderId,
    callId,
    eventId,
    provider,
    providerCallId: String(body.providerCallId || callId),
    outcome: outcome as VoiceCallScenario | "failed",
    summary: String(body.summary || `Webhook event (${outcome})`).slice(0, 500),
    customerIntent: body.customerIntent ? String(body.customerIntent).slice(0, 120) : undefined,
    durationSeconds: Number(body.durationSeconds) || 0,
    mode: "webhook",
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
