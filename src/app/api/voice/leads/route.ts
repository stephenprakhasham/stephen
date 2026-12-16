import { NextResponse } from "next/server";
import { enqueueLeadForVoiceCall, type VoiceLeadInput } from "@/lib/voice-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Unified automated Lead / Enquiry intake endpoint for YAGA Voice AI.
 * Ingests Hot Deals, Wholesale, Division Checkout, Digital Nexus, and WhatsApp enquiries,
 * persists into `voice/queue`, and triggers an immediate outbound call during IST business hours.
 */
export async function POST(req: Request) {
  let body: (VoiceLeadInput & { tryInstantDispatch?: unknown }) | null = null;
  try {
    body = (await req.json()) as VoiceLeadInput & { tryInstantDispatch?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || (!body.leadId && !body.phone)) {
    return NextResponse.json(
      { ok: false, error: "Either leadId or phone is required." },
      { status: 400 }
    );
  }

  const result = await enqueueLeadForVoiceCall(body, {
    tryInstantDispatch: body.tryInstantDispatch !== false,
  });

  const status = result.ok ? 200 : 400;
  return NextResponse.json(
    {
      ok: result.ok,
      queued: Boolean(result.queued),
      duplicate: Boolean(result.duplicate),
      instantDispatched: Boolean(result.instantDispatched),
      instantReason: result.instantReason,
      providerCallId: result.providerCallId,
      queueId: result.queueId,
      reason: result.reason,
      leadType: result.item?.leadType,
      queueStatus: result.item?.status,
      scheduledAt: result.item?.scheduledAt,
    },
    { status }
  );
}
