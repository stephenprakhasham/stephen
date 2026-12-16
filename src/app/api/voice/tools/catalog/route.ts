import { NextRequest, NextResponse } from "next/server";
import { answerVoiceCatalogToolQuery } from "@/lib/voice-knowledge";
import {
  extractVoiceToolStringField,
  isAuthorizedVoiceToolRequest,
  parseVoiceToolBody,
} from "@/lib/voice-tool-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeScope(raw: unknown): "all" | "wholesale" | "retail" {
  const v = String(raw || "").trim().toLowerCase();
  if (v === "wholesale" || v === "retail") return v;
  return "all";
}

export async function GET(req: NextRequest) {
  if (!(await isAuthorizedVoiceToolRequest(req))) {
    return NextResponse.json({ ok: false, error: "Unauthorized voice tool call." }, { status: 401 });
  }

  try {
    const query = req.nextUrl.searchParams.get("query")?.trim() || "";
    const topic = req.nextUrl.searchParams.get("topic")?.trim() || "";
    const scope = normalizeScope(req.nextUrl.searchParams.get("scope"));
    const pincodeOrAddress =
      req.nextUrl.searchParams.get("pincodeOrAddress")?.trim() ||
      req.nextUrl.searchParams.get("pincode_or_address")?.trim() ||
      req.nextUrl.searchParams.get("pincode")?.trim() ||
      req.nextUrl.searchParams.get("address")?.trim() ||
      undefined;

    const result = await answerVoiceCatalogToolQuery({ query, topic, scope, pincodeOrAddress });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to query YAGA catalog." },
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
    const query =
      extractVoiceToolStringField(body, "query") ||
      req.nextUrl.searchParams.get("query")?.trim() ||
      "";
    const topic =
      extractVoiceToolStringField(body, "topic") ||
      req.nextUrl.searchParams.get("topic")?.trim() ||
      "";
    const scope = normalizeScope(
      extractVoiceToolStringField(body, "scope") || req.nextUrl.searchParams.get("scope")
    );
    const pincodeOrAddress =
      extractVoiceToolStringField(body, "pincodeOrAddress") ||
      extractVoiceToolStringField(body, "pincode_or_address") ||
      extractVoiceToolStringField(body, "pincode") ||
      extractVoiceToolStringField(body, "address") ||
      undefined;

    const result = await answerVoiceCatalogToolQuery({ query, topic, scope, pincodeOrAddress });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to query YAGA catalog." },
      { status: 500 }
    );
  }
}
