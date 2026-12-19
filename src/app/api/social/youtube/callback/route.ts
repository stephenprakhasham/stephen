import { NextRequest, NextResponse } from "next/server";
import {
  exchangeYouTubeCodeAndSave,
  getYouTubeRedirectUri,
  verifyYouTubeOAuthState,
} from "@/lib/youtube-social";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function htmlResult(opts: {
  ok: boolean;
  title: string;
  message: string;
  redirectUrl: string;
  channelTitle?: string;
}) {
  const safeJson = JSON.stringify({
    type: "yaga_youtube_oauth",
    ok: opts.ok,
    channelTitle: opts.channelTitle || "",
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
      window.location.replace(${JSON.stringify(opts.redirectUrl)});
    }, 1800);
  </script>
</body>
</html>`,
    {
      status: opts.ok ? 200 : 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    }
  );
}

export async function GET(req: NextRequest) {
  const errParam = req.nextUrl.searchParams.get("error");
  const code = req.nextUrl.searchParams.get("code") || "";
  const state = req.nextUrl.searchParams.get("state") || "";

  const verified = verifyYouTubeOAuthState(state);
  const fallbackOrigin = req.nextUrl.origin;
  const origin = verified.ok ? verified.origin : fallbackOrigin;
  const returnTo = verified.ok ? verified.returnTo : "/yaga-hot-deals";

  if (!verified.ok) {
    return htmlResult({
      ok: false,
      title: "YouTube Connection Verification Failed",
      message: verified.reason,
      redirectUrl: `${origin}${returnTo}?yt=error`,
    });
  }

  if (errParam) {
    return htmlResult({
      ok: false,
      title: "YouTube Connection Cancelled",
      message: `Google returned: ${errParam}. Please try connecting again and accept upload permissions.`,
      redirectUrl: `${origin}${returnTo}?yt=cancelled`,
    });
  }

  if (!code) {
    return htmlResult({
      ok: false,
      title: "Missing Authorization Code",
      message: "Google OAuth callback did not include an authorization code.",
      redirectUrl: `${origin}${returnTo}?yt=error`,
    });
  }

  const redirectUri = getYouTubeRedirectUri(origin);
  const saved = await exchangeYouTubeCodeAndSave(code, redirectUri);
  if (!saved.ok) {
    return htmlResult({
      ok: false,
      title: "YouTube Token Exchange Failed",
      message: saved.reason,
      redirectUrl: `${origin}${returnTo}?yt=error`,
    });
  }

  const chName = saved.record.channelTitle || "YouTube Channel";
  return htmlResult({
    ok: true,
    title: "YouTube Channel Connected!",
    message: `Authorized "${chName}" for automatic 6:00 AM & 4:00 PM YouTube Shorts publishing. Redirecting back to Admin...`,
    redirectUrl: `${origin}${returnTo}?yt=connected`,
    channelTitle: chName,
  });
}
