import { NextRequest, NextResponse } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { safeTokenMatch } from "@/lib/whatsapp-cloud";
import { answerVoiceCatalogToolQuery } from "@/lib/voice-knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function isAuthorizedToolRequest(req: NextRequest): Promise<boolean> {
  const expected =
    process.env.VOICE_TOOL_SECRET?.trim() ||
    process.env.BOLNA_WEBHOOK_SECRET?.trim() ||
    process.env.VOICE_WEBHOOK_SECRET?.trim() ||
    "";

  const provided =
    req.headers.get("x-voice-tool-secret")?.trim() ||
    req.headers.get("x-bolna-secret")?.trim() ||
    (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() ||
    req.nextUrl.searchParams.get("secret")?.trim() ||
    "";

  if (expected && provided && safeTokenMatch(provided, expected)) {
    return true;
  }

  if (!expected && process.env.VOICE_CALLS_ENABLED === "true") {
    return true;
  }

  try {
    await requireWhatsAppAdmin(req);
    return true;
  } catch {
    return false;
  }
}

function normalizeScope(raw: unknown): "all" | "wholesale" | "retail" {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "wholesale" || v === "retail") return v;
  return "all";
}

function extractStringField(
  obj: Record<string, unknown>,
  key: string
): string {
  const direct = obj[key];
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const nestedArgs = obj.args as Record<string, unknown> | undefined;
  if (nestedArgs && typeof nestedArgs[key] === "string" && nestedArgs[key].trim()) {
    return String(nestedArgs[key]).trim();
  }
  const nestedParams = obj.parameters as Record<string, unknown> | undefined;
  if (nestedParams && typeof nestedParams[key] === "string" && nestedParams[key].trim()) {
    return String(nestedParams[key]).trim();
  }
  return "";
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorizedToolRequest(req))) {
    return NextResponse.json({ ok: false, error: "Unauthorized voice tool call." }, { status: 401 });
  }

  try {
    const query = req.nextUrl.searchParams.get("query")?.trim() || "";
    const topic = req.nextUrl.searchParams.get("topic")?.trim() || "";
    const scope = normalizeScope(req.nextUrl.searchParams.get("scope"));

    const result = await answerVoiceCatalogToolQuery({ query, topic, scope });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to query YAGA catalog." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAuthorizedToolRequest(req))) {
    return NextResponse.json({ ok: false, error: "Unauthorized voice tool call." }, { status: 401 });
  }

  try {
    const rawBody = await req.json().catch(() => ({}));
    const body =
      rawBody && typeof rawBody === "object" ? (rawBody as Record<string, unknown>) : {};

    const query =
      extractStringField(body, "query") ||
      req.nextUrl.searchParams.get("query")?.trim() ||
      "";
    const topic =
      extractStringField(body, "topic") ||
      req.nextUrl.searchParams.get("topic")?.trim() ||
      "";
    const scope = normalizeScope(
      extractStringField(body, "scope") || req.nextUrl.searchParams.get("scope")
    );

    const result = await answerVoiceCatalogToolQuery({ query, topic, scope });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to query YAGA catalog." },
      { status: 500 }
    );
  }
}
