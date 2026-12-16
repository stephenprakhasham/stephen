import { NextRequest } from "next/server";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { safeTokenMatch } from "@/lib/whatsapp-cloud";

export async function isAuthorizedVoiceToolRequest(req: NextRequest): Promise<boolean> {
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

export function extractVoiceToolStringField(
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

export async function parseVoiceToolBody(req: NextRequest): Promise<Record<string, unknown>> {
  const rawBody = await req.json().catch(() => ({}));
  return rawBody && typeof rawBody === "object" ? (rawBody as Record<string, unknown>) : {};
}
