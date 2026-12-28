import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ ok: false, error: "Authentication required" }, { status: 401 });
  }

  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    return NextResponse.json(
      { ok: false, error: "GEMINI_API_KEY is not configured." },
      { status: 500 }
    );
  }

  const form = await req.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ ok: false, error: "Invalid form data." }, { status: 400 });
  }

  const audioFile = form.get("audio");
  const notes = String(form.get("notes") || "").trim();
  const productTitle = String(form.get("productTitle") || "").trim();

  if (!(audioFile instanceof File) && !notes) {
    return NextResponse.json(
      { ok: false, error: "Record/upload a Voice Note or enter brief notes first." },
      { status: 400 }
    );
  }

  const parts: Array<Record<string, unknown>> = [];
  if (audioFile instanceof File && audioFile.size > 0) {
    const buf = Buffer.from(await audioFile.arrayBuffer());
    parts.push({
      inlineData: {
        mimeType: audioFile.type || "audio/webm",
        data: buf.toString("base64"),
      },
    });
  }

  const systemInstruction = `You are YAGA'S MART / YagaDigiNexus Performance Ad Creative Director in Tamil Nadu.
Listen to the user's voice note (Tamil, Tanglish, or English) and/or read their notes.
Return ONLY valid JSON with this exact shape:
{
  "transcript": "clean summary/transcript of what the user asked for",
  "headline": "short punchy ad headline under 45 chars",
  "cardHeadlines": ["Card 1 title", "Card 2 title", "Card 3 title", "Card 4 title"],
  "alternatives": [
    { "label": "🔥 Offer & Urgency", "text": "Tamil + English ad primary text with emojis, WhatsApp CTA +91 97876 08569, and 5-7 relevant #hashtags" },
    { "label": "🛡️ Quality & Trust", "text": "Trust-focused Tamil + English ad copy with COD, WhatsApp CTA +91 97876 08569, and 5-7 #hashtags" },
    { "label": "⚡ Short Punchy Reel", "text": "Short high-CTR Tamil + English copy with WhatsApp CTA +91 97876 08569, and 5-7 #hashtags" }
  ],
  "imagePrompt": "Clear prompt for ChatGPT to recreate uploaded raw product photos into 4-5 luxury commercial studio scenes (1:1 or 4:5 Meta ad ready, keep product unchanged, no distorted text) + also write an attractive Tamil/English caption.",
  "videoPrompt": "Clear prompt for Google Flow to turn the best studio reference image into an 8-second 9:16 vertical luxury commercial product reveal video (slow 360 orbit camera, warm rim lighting, crisp product focus, no text)."
}
Product Context: ${productTitle || "YAGA'S MART Hot Deals / Wholesale"}
User Text Notes: ${notes || "(see attached voice note)"}`;

  parts.push({ text: systemInstruction });

  const candidateModels = [
    "gemini-3.5-flash-lite",
    "gemini-flash-latest",
    "gemini-3.5-flash",
    "gemini-2.5-flash-lite",
  ];
  type GemResp = {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  let gemRes: Response | null = null;
  let gemJson: GemResp | null = null;

  for (const modelName of candidateModels) {
    gemRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(
        key
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.7,
          },
        }),
        signal: AbortSignal.timeout(45000),
      }
    );
    gemJson = (await gemRes.json().catch(() => null)) as GemResp | null;
    if (gemRes.ok) break;
  }

  if (!gemRes || !gemRes.ok) {
    return NextResponse.json(
      { ok: false, error: gemJson?.error?.message || `Gemini HTTP ${gemRes?.status || 502}` },
      { status: 502 }
    );
  }

  const rawText = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  try {
    const parsed = JSON.parse(rawText);
    return NextResponse.json({ ok: true, ...parsed });
  } catch {
    return NextResponse.json(
      { ok: false, error: "Could not parse AI creative brief JSON." },
      { status: 502 }
    );
  }
}
