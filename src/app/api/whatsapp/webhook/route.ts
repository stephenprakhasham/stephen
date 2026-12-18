import {
  handleIncomingWhatsAppMessage,
  handleWhatsAppStatusUpdate,
} from "@/lib/whatsapp-bot";
import { safeTokenMatch, verifyMetaSignature } from "@/lib/whatsapp-cloud";

export const runtime = "nodejs";

/**
 * Meta WhatsApp Cloud API webhook verification handshake.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");

  if (
    mode === "subscribe" &&
    challenge &&
    safeTokenMatch(token, process.env.WHATSAPP_VERIFY_TOKEN)
  ) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  return new Response("Forbidden", { status: 403 });
}

interface WebhookMessagePayload {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  audio?: {
    id?: string;
    mime_type?: string;
    voice?: boolean;
  };
  image?: {
    id?: string;
    mime_type?: string;
    caption?: string;
  };
  referral?: {
    source_id?: string;
    source_type?: string;
    headline?: string;
    body?: string;
    source_url?: string;
    ctwa_clid?: string;
  };
}

interface WebhookStatusPayload {
  id?: string;
  status?: string;
  recipient_id?: string;
  errors?: Array<{
    code?: number;
    title?: string;
    message?: string;
    error_data?: { details?: string };
  }>;
}

interface WebhookChangeValue {
  contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
  messages?: WebhookMessagePayload[];
  statuses?: WebhookStatusPayload[];
  errors?: Array<{ code?: number; title?: string; message?: string }>;
}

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

    const body = JSON.parse(rawBody) as {
      object?: string;
      dryRun?: boolean;
      entry?: Array<{
        changes?: Array<{
          field?: string;
          value?: WebhookChangeValue;
        }>;
      }>;
    };

    if (body.object && body.object !== "whatsapp_business_account") {
      return Response.json({ ok: true, ignored: true });
    }

    const dryRun = Boolean(body.dryRun || isDryRunHeader);
    const results = [];
    const statusResults: Array<{
      messageId: string;
      status: string;
      ok: boolean;
      recorded: boolean;
    }> = [];

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        if (!value) continue;

        // Meta surfaces transport-level problems on the change object, not the message.
        if (value.errors?.length) {
          for (const e of value.errors) {
            console.warn(
              `[whatsapp-webhook] change error ${e.code ?? "?"}: ${e.message || e.title || "unknown"}`
            );
          }
        }

        // Delivery / read / failure callbacks for messages we sent.
        for (const st of value.statuses || []) {
          if (!st.id || !st.status) continue;
          const firstError = st.errors?.[0];
          const errDetail = [
            firstError?.message || firstError?.title,
            firstError?.error_data?.details,
          ]
            .filter(Boolean)
            .join(" — ");
          const statusResult = await handleWhatsAppStatusUpdate({
            messageId: st.id,
            recipientId: st.recipient_id,
            status: st.status,
            errorCode: firstError?.code,
            errorMessage: errDetail || undefined,
          });
          statusResults.push({ messageId: st.id, status: st.status, ...statusResult });
        }

        if (!value.messages?.length) continue;

        const contactsByWaId = new Map<string, string>();
        for (const c of value.contacts || []) {
          if (c.wa_id && c.profile?.name) {
            contactsByWaId.set(c.wa_id, c.profile.name);
          }
        }

        for (const m of value.messages) {
          if (!m.id || !m.from) continue;

          let text = "";
          let interactiveId: string | undefined;
          let audio: { id?: string; mimeType?: string } | undefined;
          let image: { id?: string; mimeType?: string; caption?: string } | undefined;

          if (m.type === "text") {
            text = m.text?.body || "";
          } else if (m.type === "interactive") {
            const br = m.interactive?.button_reply;
            const lr = m.interactive?.list_reply;
            interactiveId = br?.id || lr?.id;
            text = br?.title || lr?.title || "";
          } else if (m.type === "audio" && m.audio?.id) {
            audio = { id: m.audio.id, mimeType: m.audio.mime_type };
          } else if (m.type === "image" && m.image?.id) {
            image = {
              id: m.image.id,
              mimeType: m.image.mime_type || "image/jpeg",
              caption: m.image.caption,
            };
            text = m.image.caption || "";
          } else {
            text = "menu";
          }

          const adReferral =
            m.referral &&
            (m.referral.source_id ||
              m.referral.headline ||
              m.referral.source_url ||
              m.referral.ctwa_clid)
              ? {
                  sourceId: m.referral.source_id,
                  headline: m.referral.headline || m.referral.body,
                  sourceUrl: m.referral.source_url,
                  ctwaClid: m.referral.ctwa_clid,
                }
              : undefined;

          const res = await handleIncomingWhatsAppMessage(
            {
              id: m.id,
              from: m.from,
              senderName: contactsByWaId.get(m.from),
              text,
              interactiveId,
              audio,
              image,
              adReferral,
            },
            { dryRun }
          );
          results.push(res);
        }
      }
    }

    return Response.json({
      ok: true,
      handled: results.length,
      results,
      statuses: statusResults,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Webhook failed";
    return Response.json({ ok: false, error: message }, { status: 500 });
  }
}
