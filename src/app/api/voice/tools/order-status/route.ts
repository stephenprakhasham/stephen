import { NextRequest, NextResponse } from "next/server";
import { lookupCustomerOrdersForVoice } from "@/lib/voice-sales";
import {
  extractVoiceToolStringField,
  isAuthorizedVoiceToolRequest,
  parseVoiceToolBody,
} from "@/lib/voice-tool-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await isAuthorizedVoiceToolRequest(req))) {
    return NextResponse.json({ ok: false, error: "Unauthorized voice tool call." }, { status: 401 });
  }

  try {
    const phone =
      req.nextUrl.searchParams.get("phone")?.trim() ||
      req.nextUrl.searchParams.get("customer_phone")?.trim() ||
      "";
    const orderId = req.nextUrl.searchParams.get("order_id")?.trim() || "";
    const result = await lookupCustomerOrdersForVoice({ phone, orderId });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to look up orders." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorizedVoiceToolRequest(req))) {
    return NextResponse.json({ ok: false, error: "Unauthorized voice tool call." }, { status: 401 });
  }

  try {
    const body = await parseVoiceToolBody(req);
    const phone =
      extractVoiceToolStringField(body, "phone") ||
      extractVoiceToolStringField(body, "customer_phone") ||
      req.nextUrl.searchParams.get("phone")?.trim() ||
      "";
    const orderId =
      extractVoiceToolStringField(body, "order_id") ||
      req.nextUrl.searchParams.get("order_id")?.trim() ||
      "";

    const result = await lookupCustomerOrdersForVoice({ phone, orderId });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to look up orders." },
      { status: 500 }
    );
  }
}
