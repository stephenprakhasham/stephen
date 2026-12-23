import { NextResponse } from "next/server";
import { AuthError } from "@/lib/admin-auth";
import { fetchSocialAnalytics } from "@/lib/social-analytics";
import { requireWhatsAppAdmin } from "@/lib/whatsapp-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    await requireWhatsAppAdmin(req);
    const data = await fetchSocialAnalytics({ limitPerAccount: 10 });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to load social analytics",
      },
      { status: 500 }
    );
  }
}
