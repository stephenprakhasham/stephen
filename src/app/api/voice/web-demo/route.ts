import { NextRequest, NextResponse } from "next/server";
import {
  handleWebVoiceDemoTurn,
  warmWebVoiceDemoCache,
  type WebVoiceLang,
  type WebVoiceScope,
} from "@/lib/web-voice-demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("warm") === "1") {
    const warmed = await warmWebVoiceDemoCache().catch(() => ({ products: 0, rules: 0 }));
    return NextResponse.json({ ok: true, warmed: true, ...warmed });
  }
  return NextResponse.json({ ok: true, endpoint: "/api/voice/web-demo" });
}

const RATE_WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 25;
const ipHits = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const cur = ipHits.get(ip);
  if (!cur || now > cur.resetAt) {
    ipHits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (cur.count >= MAX_REQUESTS_PER_WINDOW) return false;
  cur.count += 1;
  return true;
}

export async function POST(req: NextRequest) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";

  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      { ok: false, error: "Too many voice demo requests. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  let body: {
    message?: unknown;
    audioBase64?: unknown;
    mimeType?: unknown;
    lang?: unknown;
    scope?: unknown;
    history?: unknown;
    transcribeOnly?: unknown;
  } | null = null;
  try {
    body = (await req.json()) as {
      message?: unknown;
      audioBase64?: unknown;
      mimeType?: unknown;
      lang?: unknown;
      scope?: unknown;
      history?: unknown;
      transcribeOnly?: unknown;
    };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  const audioBase64 = typeof body?.audioBase64 === "string" ? body.audioBase64.trim() : "";
  if (audioBase64.length > 3_500_000) {
    return NextResponse.json(
      { ok: false, error: "Voice clip is too long. Please keep clips under 25 seconds." },
      { status: 413 }
    );
  }

  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!message && !audioBase64) {
    return NextResponse.json(
      { ok: false, error: "Either message text or audio clip is required." },
      { status: 400 }
    );
  }

  const lang: WebVoiceLang = body?.lang === "en" ? "en" : "ta";
  const scope: WebVoiceScope = body?.scope === "diginexus" ? "diginexus" : "all";
  const history = Array.isArray(body?.history)
    ? body.history.filter(
        (h): h is { role: "user" | "assistant"; text: string } =>
          Boolean(h && typeof h === "object" && (h.role === "user" || h.role === "assistant") && typeof h.text === "string")
      )
    : [];

  const result = await handleWebVoiceDemoTurn({
    message,
    audioBase64: audioBase64 || undefined,
    mimeType: typeof body?.mimeType === "string" ? body.mimeType : undefined,
    lang,
    scope,
    history,
    transcribeOnly: body?.transcribeOnly === true,
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
