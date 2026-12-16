import { NextRequest, NextResponse } from "next/server";
import { sendVoiceProductToWhatsAppLive } from "@/lib/voice-knowledge";
import {
  extractVoiceToolStringField,
  isAuthorizedVoiceToolRequest,
  parseVoiceToolBody,
} from "@/lib/voice-tool-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const productQuery =
      extractVoiceToolStringField(body, "product_query") ||
      extractVoiceToolStringField(body, "query") ||
      req.nextUrl.searchParams.get("product_query")?.trim() ||
      "";
    const customNote = extractVoiceToolStringField(body, "message") || undefined;

    if (!productQuery) {
      return NextResponse.json(
        {
          ok: false,
          error: "product_query is required",
          voiceConfirmHint: "Ask the customer which product they want to see on WhatsApp.",
        },
        { status: 400 }
      );
    }

    const result = await sendVoiceProductToWhatsAppLive({
      phone,
      orderId,
      productQuery,
      customNote,
      dryRun: false,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to send WhatsApp product card." },
      { status: 500 }
    );
  }
}
