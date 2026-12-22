import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { getGoogleCalendarOAuthCreds, getGoogleCalendarStatus } from "@/lib/google-meet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function stateSecret(): string {
  return (
    process.env.GOOGLE_CALENDAR_CLIENT_SECRET ||
    process.env.YOUTUBE_CLIENT_SECRET ||
    process.env.CRON_SECRET ||
    "yaga-gcal-state"
  );
}

export function signCalendarOAuthState(origin: string, returnTo = "/yaga-hot-deals"): string {
  const payload = Buffer.from(
    JSON.stringify({ origin, returnTo, ts: Date.now() }),
    "utf8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyCalendarOAuthState(
  state: string
): { ok: true; origin: string; returnTo: string } | { ok: false } {
  const parts = state.split(".");
  if (parts.length !== 2) return { ok: false };
  const [payload, sig] = parts;
  const expected = crypto.createHmac("sha256", stateSecret()).update(payload).digest("base64url");
  if (sig !== expected) return { ok: false };
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      origin?: string;
      returnTo?: string;
      ts?: number;
    };
    if (!parsed.origin || !parsed.ts || Date.now() - parsed.ts > 20 * 60 * 1000) {
      return { ok: false };
    }
    return { ok: true, origin: parsed.origin, returnTo: parsed.returnTo || "/yaga-hot-deals" };
  } catch {
    return { ok: false };
  }
}

export async function GET(req: NextRequest) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 401;
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Authentication required." },
      { status }
    );
  }

  const { clientId, clientSecret } = getGoogleCalendarOAuthCreds();
  if (!clientId || !clientSecret) {
    return NextResponse.json(
      { ok: false, error: "Google OAuth Client ID/Secret not configured in environment." },
      { status: 400 }
    );
  }

  const callerOrigin = req.nextUrl.origin;
  const canonicalOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app").replace(/\/+$/, "");
  const redirectUri = `${canonicalOrigin}/api/digital-marketing/google-calendar/callback`;
  const state = signCalendarOAuthState(callerOrigin, "/yaga-hot-deals");
  const status = await getGoogleCalendarStatus();

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set(
    "scope",
    "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email"
  );
  authUrl.searchParams.set("access_type", "offline");
  authUrl.searchParams.set("prompt", "consent");
  authUrl.searchParams.set("state", state);

  return NextResponse.json({
    ok: true,
    authUrl: authUrl.toString(),
    redirectUri,
    status,
  });
}
