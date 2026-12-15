import { AuthError, requireAuth, type AuthContext } from "@/lib/admin-auth";
import { verifyFirebaseIdToken } from "@/lib/firebase-verify";

/** Firebase project that issues the admin panel's ID tokens. */
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "yaga-hot-deals";

/**
 * Firebase users allowed into the hot-deals admin panel. Mirrors the panel's
 * own ADMIN_UIDS allowlist so both layers agree.
 */
const ADMIN_UIDS = (process.env.FIREBASE_ADMIN_UIDS || "Nl9YeBmXE6W4Pmg9t2RXvu4X0v72")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export type WhatsAppAuth =
  | { via: "supabase"; ctx: AuthContext }
  | { via: "firebase"; uid: string };

/**
 * Accepts EITHER a Supabase staff session OR a verified Firebase ID token.
 *
 * The admin panel is already gated by Firebase (ADMIN_UIDS), so requiring a
 * second Supabase login just to send a reply was needless friction that made
 * the buttons appear dead.
 */
export async function requireWhatsAppAdmin(req: Request): Promise<WhatsAppAuth> {
  try {
    const ctx = await requireAuth();
    return { via: "supabase", ctx };
  } catch {
    // fall through to Firebase
  }

  const header = req.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (match) {
    try {
      const { uid } = await verifyFirebaseIdToken(match[1], PROJECT_ID);
      if (ADMIN_UIDS.includes(uid)) return { via: "firebase", uid };
      console.warn(`[whatsapp-auth] firebase uid not allowed: ${uid}`);
    } catch (err) {
      console.warn(
        `[whatsapp-auth] firebase token rejected: ${
          err instanceof Error ? err.message : "unknown"
        }`
      );
    }
  } else {
    console.warn("[whatsapp-auth] no supabase session and no Authorization header");
  }

  throw new AuthError("Authentication required.", 401);
}
