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

function cleanSubstitutedValue(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // Ignore unresolved Python/Bolna %(key)s templates or literal null/None markers
  if (/^%\([^)]+\)s$/.test(trimmed)) return "";
  if (/^\{[a-z0-9_]+\}$/i.test(trimmed)) return "";
  if (/^(none|null|undefined)$/i.test(trimmed)) return "";
  return trimmed;
}

export function extractVoiceToolStringField(
  obj: Record<string, unknown>,
  key: string
): string {
  const direct = cleanSubstitutedValue(obj[key]);
  if (direct) return direct;
  const nestedArgs = obj.args as Record<string, unknown> | undefined;
  if (nestedArgs) {
    const val = cleanSubstitutedValue(nestedArgs[key]);
    if (val) return val;
  }
  const nestedParams = obj.parameters as Record<string, unknown> | undefined;
  if (nestedParams) {
    const val = cleanSubstitutedValue(nestedParams[key]);
    if (val) return val;
  }
  return "";
}

export async function parseVoiceToolBody(req: NextRequest): Promise<Record<string, unknown>> {
  const rawText = await req.text().catch(() => "");
  if (!rawText.trim()) return {};

  try {
    let parsed: unknown = JSON.parse(rawText);
    if (typeof parsed === "string") {
      parsed = JSON.parse(parsed);
    }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall back to application/x-www-form-urlencoded if a webhook/tool sender formats as form
    if (rawText.includes("=")) {
      const params = new URLSearchParams(rawText);
      const out: Record<string, unknown> = {};
      for (const [k, v] of params.entries()) {
        out[k] = v;
      }
      return out;
    }
  }
  return {};
}
