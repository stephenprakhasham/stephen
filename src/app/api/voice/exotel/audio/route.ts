import { NextRequest, NextResponse } from "next/server";
import { synthesizeGoogleChirp3TelephonyWav8k } from "@/lib/audio-mixer";
import { rtdbGet, type FirebaseOrder } from "@/lib/rtdb";
import { resolveOrderContextByProviderCallId } from "@/lib/voice-sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function extractOrderIdFromCustomField(raw: string): string {
  const m = String(raw || "").match(/orderId=([^|&,]+)/i);
  return m ? m[1].trim() : "";
}

/**
 * Exotel Dynamic Audio Endpoint (`8kHz 16-bit Mono WAV` via Google Cloud Chirp 3 HD).
 * - Without `?format=wav`: returns `text/plain` pointing to `?format=wav` (Exotel App Bazaar format).
 * - With `?format=wav`: streams the synthesized 8kHz Mono WAV prompt speaking exact order details.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const format = params.get("format") || "";
  const callSid = String(params.get("CallSid") || "").trim();
  const customField = String(params.get("CustomField") || "");
  let orderId = String(params.get("orderId") || extractOrderIdFromCustomField(customField) || "").trim();

  if (!orderId && callSid) {
    const mapped = await resolveOrderContextByProviderCallId(callSid);
    if (mapped?.orderId) orderId = mapped.orderId;
  }

  if (format !== "wav") {
    const baseSite = (
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://yagagroup.vercel.app"
    ).replace(/\/$/, "");
    const wavUrl = `${baseSite}/api/voice/exotel/audio?format=wav${
      orderId ? `&orderId=${encodeURIComponent(orderId)}` : ""
    }${callSid ? `&CallSid=${encodeURIComponent(callSid)}` : ""}`;
    return new NextResponse(wavUrl, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  let customerName = "சார்";
  let productSummary = "உங்கள் பொருட்கள்";
  let total = 0;

  if (orderId) {
    const order = await rtdbGet<FirebaseOrder>(`orders/${orderId}`);
    if (order) {
      customerName = String(order.customerName || "சார்").trim() || "சார்";
      const items = Array.isArray(order.items) ? order.items : [];
      productSummary =
        items.map((it) => `${it.name || "Item"} ${Number(it.qty) > 1 ? `${it.qty} பீஸ்` : ""}`).join(", ") ||
        "உங்கள் பொருட்கள்";
      const computed = items.reduce(
        (sum, it) => sum + (Number(it.price) || 0) * Math.max(1, Number(it.qty) || 1),
        0
      );
      total = Number(order.total) || computed;
    }
  }

  const prompt =
    `வணக்கம் ${customerName}! யாகா ஹாட் டீல்ஸ்ல இருந்து பேசுறோங்க. ` +
    `நீங்க ஆர்டர் பண்ணியிருக்க ${productSummary}, மொத்த தொகை ${total > 0 ? `${total} ரூபாய்` : ""}. ` +
    `இந்த ஆர்டரை கன்ஃபார்ம் பண்ண ஒன்னை அழுத்துங்க. கேன்சல் பண்ண ரெண்டை அழுத்துங்க. நேரில் பேச ஒன்பதை அழுத்துங்க.`;

  const wav = await synthesizeGoogleChirp3TelephonyWav8k(prompt, { speakingRate: 1.1 });
  if (!wav) {
    return NextResponse.json(
      { ok: false, error: "Could not synthesize 8kHz Chirp 3 HD WAV." },
      { status: 500 }
    );
  }

  return new NextResponse(new Uint8Array(wav), {
    status: 200,
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(wav.length),
      "Cache-Control": "no-store",
    },
  });
}
