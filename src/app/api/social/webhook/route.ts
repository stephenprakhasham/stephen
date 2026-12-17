import { handleMetaSocialWebhookPayload } from "@/lib/meta-social";
import { safeTokenMatch, verifyMetaSignature } from "@/lib/whatsapp-cloud";

export const runtime = "nodejs";

/**
 * Meta Instagram & Facebook Social Webhook verification handshake.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const expected =
    process.env.META_SOCIAL_VERIFY_TOKEN || process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === "subscribe" && challenge && safeTokenMatch(token, expected)) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return new Response("Forbidden", { status: 403 });
}

/**
 * Receives signed Instagram/Facebook Reel comment triggers (Comment-to-DM)
 * and Meta Instant Form (`leadgen`) submissions.
 */
export async function POST(req: Request) {
  try {
    const rawBody = await req.text();
    const appSecret = process.env.META_APP_SECRET;
    const signature = req.headers.get("x-hub-signature-256");
    const host = (req.headers.get("host") || "").toLowerCase();
    const isLocalHost = host.startsWith("localhost:") || host.startsWith("127.0.0.1:");
    const isDryRunHeader = isLocalHost && req.headers.get("x-yaga-dry-run") === "1";

    if (appSecret) {
      if (!verifyMetaSignature(rawBody, signature, appSecret)) {
        return Response.json({ ok: false, error: "Invalid signature" }, { status: 401 });
      }
    } else if (!isDryRunHeader) {
      return Response.json(
        { ok: false, error: "META_APP_SECRET not configured" },
        { status: 503 }
      );
    }

    const body = JSON.parse(rawBody) as Parameters<typeof handleMetaSocialWebhookPayload>[0];
    const result = await handleMetaSocialWebhookPayload(body, {
      dryRun: Boolean(body.dryRun || isDryRunHeader),
    });

    return Response.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Social webhook failed";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
