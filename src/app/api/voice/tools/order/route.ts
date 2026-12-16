import { NextRequest, NextResponse } from "next/server";
import { resolveVoiceCatalogItemForAction } from "@/lib/voice-knowledge";
import { applyVoiceOrderAddOrConfirm, type VoiceOrderToolAction } from "@/lib/voice-sales";
import {
  extractVoiceToolStringField,
  isAuthorizedVoiceToolRequest,
  parseVoiceToolBody,
} from "@/lib/voice-tool-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeAction(raw: string): VoiceOrderToolAction {
  const v = raw.trim().toLowerCase();
  if (v === "add_item") return "add_item";
  if (v === "add_and_confirm") return "add_and_confirm";
  return "confirm_order";
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorizedVoiceToolRequest(req))) {
    return NextResponse.json({ ok: false, error: "Unauthorized voice tool call." }, { status: 401 });
  }

  try {
    const body = await parseVoiceToolBody(req);
    const action = normalizeAction(
      extractVoiceToolStringField(body, "action") ||
        req.nextUrl.searchParams.get("action") ||
        "confirm_order"
    );
    const orderId =
      extractVoiceToolStringField(body, "order_id") ||
      req.nextUrl.searchParams.get("order_id")?.trim() ||
      "";
    const customerPhone =
      extractVoiceToolStringField(body, "customer_phone") ||
      extractVoiceToolStringField(body, "phone") ||
      "";
    const customerName = extractVoiceToolStringField(body, "customer_name") || undefined;
    const productQuery =
      extractVoiceToolStringField(body, "product_query") ||
      extractVoiceToolStringField(body, "query") ||
      "";

    const rawQty = body.quantity ?? (body.args as Record<string, unknown> | undefined)?.quantity;
    const quantity = Number(rawQty) || 1;

    let resolvedProduct: { id?: string; name: string; priceInr: number } | undefined;
    if (productQuery) {
      const found = await resolveVoiceCatalogItemForAction(productQuery);
      if (found && found.priceInr > 0) {
        resolvedProduct = { id: found.id, name: found.name, priceInr: found.priceInr };
      }
    }

    const result = await applyVoiceOrderAddOrConfirm({
      action,
      orderId,
      customerPhone,
      customerName,
      product: resolvedProduct,
      quantity,
      sendWhatsApp: true,
      whatsappDryRun: false,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to update or confirm order." },
      { status: 500 }
    );
  }
}
