import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";
import { probeRtdb } from "@/lib/whatsapp-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Read-only connectivity diagnostic for the WhatsApp Cloud API.
 * GET /api/admin/whatsapp/diagnose
 *
 * Reports which environment variables are missing, and — when the token and
 * phone number ID are present — performs a live Graph API call to confirm the
 * credentials actually work and to reveal the real business phone number.
 */
export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 401;
    const message = err instanceof Error ? err.message : "Authentication required.";
    return NextResponse.json({ ok: false, error: message }, { status });
  }

  const token = process.env.WHATSAPP_TOKEN || "";
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || "";
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN || "";
  const appSecret = process.env.META_APP_SECRET || "";
  const graphVersion = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";

  const env = {
    WHATSAPP_TOKEN: Boolean(token),
    WHATSAPP_PHONE_NUMBER_ID: Boolean(phoneNumberId),
    WHATSAPP_VERIFY_TOKEN: Boolean(verifyToken),
    META_APP_SECRET: Boolean(appSecret),
  };

  const missing = Object.entries(env)
    .filter(([, present]) => !present)
    .map(([key]) => key);

  // Probe Firebase RTDB: without write access the inbox cannot persist on Vercel.
  const rtdb = await probeRtdb();

  const persistence = {
    ...rtdb,
    durable: rtdb.canWrite,
    note: rtdb.canWrite
      ? "Conversations persist to Firebase RTDB and survive redeploys."
      : "Writes to Firebase RTDB are DENIED. Local .data storage is ephemeral on Vercel, so conversations will be lost on redeploy. Set FIREBASE_DB_SECRET or grant write access to whatsapp/** and leads/** in Firebase rules.",
  };

  const base = {
    ok: true,
    env,
    missing,
    verifyTokenConfigured: Boolean(verifyToken),
    canSend: Boolean(token && phoneNumberId),
    canReceive: Boolean(token && phoneNumberId && verifyToken && appSecret),
    persistence,
  };

  // Without credentials we cannot probe Meta; report the exact blocker instead.
  if (!token || !phoneNumberId) {
    return NextResponse.json({
      ...base,
      reachable: false,
      verdict:
        "Not connected to Meta yet. Set WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID, then restart the server.",
    });
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(phoneNumberId)}` +
        `?fields=display_phone_number,verified_name,quality_rating,code_verification_status`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );

    const data = (await res.json().catch(() => ({}))) as {
      display_phone_number?: string;
      verified_name?: string;
      quality_rating?: string;
      code_verification_status?: string;
      error?: { message?: string; code?: number; type?: string };
    };

    if (!res.ok || data.error) {
      return NextResponse.json({
        ...base,
        reachable: true,
        credentialsValid: false,
        error: data.error?.message || `Graph API returned ${res.status}`,
        errorCode: data.error?.code,
        verdict:
          "Meta rejected the credentials. Regenerate the System User token with whatsapp_business_messaging and confirm the Phone Number ID.",
      });
    }

    return NextResponse.json({
      ...base,
      reachable: true,
      credentialsValid: true,
      phone: {
        displayPhoneNumber: data.display_phone_number,
        verifiedName: data.verified_name,
        qualityRating: data.quality_rating,
        codeVerification: data.code_verification_status,
      },
      verdict:
        missing.length === 0
          ? "Credentials valid. Register the webhook in Meta to start receiving messages."
          : `Credentials valid, but still missing: ${missing.join(", ")}.`,
    });
  } catch (err) {
    return NextResponse.json({
      ...base,
      reachable: false,
      credentialsValid: false,
      error: err instanceof Error ? err.message : "Graph API request failed",
      verdict: "Could not reach graph.facebook.com from this server.",
    });
  }
}
