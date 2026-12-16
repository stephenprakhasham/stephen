import { NextResponse } from "next/server";
import {
  enqueueOrderForVoiceCall,
  isValidOrderId,
  tryInstantVoiceDispatchForQueueItem,
} from "@/lib/voice-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Checkout notification webhook for YAGA HOT DEALS.
 * Ignores any prices/totals supplied by the browser and reads authoritative
 * order + consent data directly from Firebase RTDB `orders/<orderId>`.
 */
export async function POST(req: Request) {
  let body: { orderId?: unknown } = {};
  try {
    body = (await req.json()) as { orderId?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 });
  }

  const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
  if (!isValidOrderId(orderId)) {
    return NextResponse.json({ ok: false, error: "Invalid orderId." }, { status: 400 });
  }

  const result = await enqueueOrderForVoiceCall(orderId, {
    dispatchWhatsAppFirst: true,
  });
  let instantDispatched = false;
  if (result.ok && result.item && !result.duplicate && result.item.status === "queued") {
    const instant = await tryInstantVoiceDispatchForQueueItem(result.item).catch(() => ({
      ok: false,
    }));
    instantDispatched = Boolean(instant.ok);
  }
  const status = result.ok ? 200 : result.reason === "order_not_found" ? 404 : 400;

  return NextResponse.json(
    {
      ok: result.ok,
      queued: Boolean(result.queued),
      duplicate: Boolean(result.duplicate),
      waOutreachSent: Boolean(result.waOutreachSent),
      instantDispatched,
      reason: result.reason,
      queueStatus: result.item?.status,
      scheduledAt: result.item?.scheduledAt,
    },
    { status }
  );
}
