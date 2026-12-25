import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

const PUBLIC_ADMIN_PATHS = ["/admin/login"];

/**
 * These API routes enforce their own auth (Supabase session OR a verified
 * Firebase ID token), so the middleware must NOT pre-empt them with a
 * Supabase-only 401 — doing so broke every button in the hot-deals admin panel.
 */
const SELF_AUTH_API_PATHS = [
  "/api/admin/whatsapp",
  "/api/admin/social/reels",
  "/api/admin/social/comments",
  "/api/admin/social/quick-post",
  "/api/admin/social/dms",
  "/api/admin/social/analytics",
  "/api/admin/social/ads",
];

function isSelfAuthApi(pathname: string): boolean {
  return SELF_AUTH_API_PATHS.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
}

function isPublicAdminPath(pathname: string): boolean {
  return PUBLIC_ADMIN_PATHS.some(
    (p) => pathname === p || pathname.startsWith(p + "/")
  );
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Only guard admin surfaces. Public storefront stays untouched.
  const guardsAdmin =
    pathname.startsWith("/admin") || pathname.startsWith("/api/admin");
  if (!guardsAdmin) return NextResponse.next();

  // WhatsApp admin API performs its own dual auth (Supabase or Firebase token).
  if (isSelfAuthApi(pathname)) return NextResponse.next();

  if (isPublicAdminPath(pathname)) return NextResponse.next();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // If Supabase isn't configured, block admin entirely rather than fail open.
  if (!url || !anonKey) {
    const dest = req.nextUrl.clone();
    dest.pathname = "/admin/login";
    dest.searchParams.set("error", "not_configured");
    return NextResponse.redirect(dest);
  }

  let response = NextResponse.next({ request: req });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return req.cookies.getAll();
      },
      setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
        for (const { name, value } of cookiesToSet) {
          req.cookies.set(name, value);
        }
        response = NextResponse.next({ request: req });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    if (pathname.startsWith("/api/admin")) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }
    const dest = req.nextUrl.clone();
    dest.pathname = "/admin/login";
    dest.searchParams.set("next", pathname);
    return NextResponse.redirect(dest);
  }

  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};