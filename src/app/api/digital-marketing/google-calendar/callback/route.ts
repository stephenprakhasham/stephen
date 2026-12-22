import { NextRequest, NextResponse } from "next/server";
import { rtdbSet } from "@/lib/whatsapp-bot";
import { getGoogleCalendarOAuthCreds } from "@/lib/google-meet";
import { verifyCalendarOAuthState } from "@/app/api/digital-marketing/google-calendar/auth/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function htmlResult(opts: {
  ok: boolean;
  title: string;
  message: string;
  redirectUrl: string;
  email?: string;
}) {
  const safeJson = JSON.stringify({
    type: "yaga_gcal_oauth",
    ok: opts.ok,
    email: opts.email || "",
    message: opts.message,
  });
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  return new NextResponse(
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${esc(opts.title)}</title>
  <style>
    body{font-family:system-ui,-apple-system,sans-serif;background:#faf8f4;color:#111827;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}
    .card{max-width:460px;background:#fff;border:1px solid ${opts.ok ? "#86efac" : "#fca5a5"};border-radius:14px;padding:24px;box-shadow:0 10px 25px rgba(0,0,0,.06)}
    h1{margin:0 0 8px;font-size:19px;color:${opts.ok ? "#166534" : "#991b1b"}}
    p{margin:0 0 16px;font-size:14px;line-height:1.5;color:#374151}
    a.btn{display:inline-block;padding:10px 16px;border-radius:8px;background:#FF6B35;color:#fff;text-decoration:none;font-weight:700;font-size:14px}
  </style>
</head>
<body>
  <div class="card">
    <h1>${esc(opts.title)}</h1>
    <p>${esc(opts.message)}</p>
    <a class="btn" href="${esc(opts.redirectUrl)}">Return to YAGA Admin Panel</a>
  </div>
  <script>
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(${safeJson}, "*");
      }
    } catch {}
    setTimeout(function () {
      if (window.opener && !window.opener.closed) window.close();
      else window.location.replace(${JSON.stringify(opts.redirectUrl)});
    }, 1500);
  </script>
</body>
</html>`,
    { status: opts.ok ? 200 : 400, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

export async function GET(req: NextRequest) {
  const errParam = req.nextUrl.searchParams.get("error");
  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";

  const verified = verifyCalendarOAuthState(state);
  const callerOrigin = verified.ok ? verified.origin : req.nextUrl.origin;
  const canonicalOrigin = (process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app").replace(/\/+$/, "");
  const redirectUrl = `${callerOrigin}${verified.ok ? verified.returnTo : "/yaga-hot-deals"}`;

  if (!verified.ok) {
    return htmlResult({
      ok: false,
      title: "Invalid OAuth State",
      message: "Security check failed or expired. Please try connecting Google Calendar again.",
      redirectUrl,
    });
  }

  if (errParam || !code) {
    return htmlResult({
      ok: false,
      title: "Google Calendar Connection Cancelled",
      message: errParam || "No authorization code returned by Google.",
      redirectUrl,
    });
  }

  const { clientId, clientSecret } = getGoogleCalendarOAuthCreds();
  const redirectUri = `${canonicalOrigin}/api/digital-marketing/google-calendar/callback`;

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.refresh_token) {
      return htmlResult({
        ok: false,
        title: "Google Calendar Token Error",
        message:
          tokenJson.error_description ||
          tokenJson.error ||
          "Google did not return a refresh token. Please remove prior access in Google Account and try again.",
        redirectUrl,
      });
    }

    let email = "";
    if (tokenJson.access_token) {
      const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }).catch(() => null);
      if (userRes?.ok) {
        const u = (await userRes.json()) as { email?: string };
        email = u.email || "";
      }
    }

    await rtdbSet("digitalMarketing/googleCalendarAuth", {
      refreshToken: tokenJson.refresh_token,
      email,
      connectedAt: Date.now(),
    });

    return htmlResult({
      ok: true,
      title: "Google Calendar Connected!",
      message: `Auto Google Meet & Email Invites are now ACTIVE for ${email || "your Google account"}.`,
      redirectUrl,
      email,
    });
  } catch (err) {
    return htmlResult({
      ok: false,
      title: "Connection Failed",
      message: err instanceof Error ? err.message : "Failed to connect Google Calendar.",
      redirectUrl,
    });
  }
}
