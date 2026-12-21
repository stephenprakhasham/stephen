import crypto from "crypto";

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";

export interface WhatsAppReplyButton {
  id: string;
  title: string;
}

export interface WhatsAppListRow {
  id: string;
  title: string;
  description?: string;
}

export interface WhatsAppListSection {
  title: string;
  rows: WhatsAppListRow[];
}

export interface WhatsAppSendResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  data?: unknown;
}

/**
 * Verifies Meta's X-Hub-Signature-256 HMAC header against the raw request body.
 */
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
  appSecret: string
): boolean {
  if (!signatureHeader || !appSecret) return false;
  const prefix = "sha256=";
  if (!signatureHeader.startsWith(prefix)) return false;

  const providedHex = signatureHeader.slice(prefix.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) return false;

  const expectedHex = crypto
    .createHmac("sha256", appSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  const providedBuf = Buffer.from(providedHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (providedBuf.length !== expectedBuf.length) return false;

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Constant-time string comparison for webhook hub.verify_token validation.
 */
export function safeTokenMatch(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function callWhatsAppMessagesApi(
  payload: Record<string, unknown>,
  dryRun = false
): Promise<WhatsAppSendResult> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

  if (dryRun || !token || !phoneNumberId) {
    return {
      ok: true,
      skipped: true,
      reason: dryRun
        ? "dryRun enabled"
        : "WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID not set",
      data: payload,
    };
  }

  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, data };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "WhatsApp API request failed",
    };
  }
}

export async function sendWhatsAppText(
  to: string,
  body: string,
  dryRun = false
): Promise<WhatsAppSendResult> {
  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: true, body: body.slice(0, 4096) },
    },
    dryRun
  );
}

export async function sendWhatsAppButtons(
  to: string,
  bodyText: string,
  buttons: WhatsAppReplyButton[],
  dryRun = false
): Promise<WhatsAppSendResult> {
  const cleanButtons = buttons.slice(0, 3).map((b) => ({
    type: "reply",
    reply: {
      id: b.id.slice(0, 256),
      title: b.title.slice(0, 20),
    },
  }));

  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: bodyText.slice(0, 1024) },
        action: { buttons: cleanButtons },
      },
    },
    dryRun
  );
}

export async function sendWhatsAppList(
  to: string,
  headerText: string,
  bodyText: string,
  buttonLabel: string,
  sections: WhatsAppListSection[],
  dryRun = false
): Promise<WhatsAppSendResult> {
  const cleanSections = sections.slice(0, 10).map((sec) => ({
    title: sec.title.slice(0, 24),
    rows: sec.rows.slice(0, 10).map((r) => ({
      id: r.id.slice(0, 200),
      title: r.title.slice(0, 24),
      ...(r.description ? { description: r.description.slice(0, 72) } : {}),
    })),
  }));

  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "interactive",
      interactive: {
        type: "list",
        header: { type: "text", text: headerText.slice(0, 60) },
        body: { text: bodyText.slice(0, 1024) },
        footer: { text: "YAGA'S MART · Sendurai, Dindigul" },
        action: {
          button: buttonLabel.slice(0, 20),
          sections: cleanSections,
        },
      },
    },
    dryRun
  );
}

export async function sendWhatsAppImage(
  to: string,
  imageUrl: string,
  caption?: string,
  dryRun = false
): Promise<WhatsAppSendResult> {
  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "image",
      image: {
        link: imageUrl,
        ...(caption ? { caption: caption.slice(0, 1024) } : {}),
      },
    },
    dryRun
  );
}

export async function sendWhatsAppVideo(
  to: string,
  videoUrl: string,
  caption?: string,
  dryRun = false
): Promise<WhatsAppSendResult> {
  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "video",
      video: {
        link: videoUrl,
        ...(caption ? { caption: caption.slice(0, 1024) } : {}),
      },
    },
    dryRun
  );
}

export async function sendWhatsAppVideoById(
  to: string,
  mediaId: string,
  caption?: string,
  dryRun = false
): Promise<WhatsAppSendResult> {
  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "video",
      video: {
        id: mediaId,
        ...(caption ? { caption: caption.slice(0, 1024) } : {}),
      },
    },
    dryRun
  );
}

/**
 * Sends a pre-approved Meta template message.
 * Required to re-open a conversation outside the 24-hour customer service window.
 */
export async function sendWhatsAppTemplate(
  to: string,
  templateName: string,
  languageCode: string,
  bodyParams: string[] = [],
  dryRun = false
): Promise<WhatsAppSendResult> {
  const cleanParams = bodyParams.slice(0, 10).map((p) => ({
    type: "text",
    text: String(p).slice(0, 1024),
  }));

  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: {
        name: templateName,
        language: { code: languageCode },
        ...(cleanParams.length > 0
          ? { components: [{ type: "body", parameters: cleanParams }] }
          : {}),
      },
    },
    dryRun
  );
}

/**
 * Sends a pre-approved Meta template with a playable VIDEO header (mediaId)
 * so daily reels arrive as video attachments even outside the 24h window.
 */
export async function sendWhatsAppVideoTemplate(
  to: string,
  templateName: string,
  languageCode: string,
  mediaId: string,
  bodyParams: string[] = [],
  dryRun = false
): Promise<WhatsAppSendResult> {
  const cleanParams = bodyParams.slice(0, 10).map((p) => ({
    type: "text",
    text: String(p).slice(0, 1024),
  }));
  const components: Array<Record<string, unknown>> = [
    {
      type: "header",
      parameters: [{ type: "video", video: { id: mediaId } }],
    },
  ];
  if (cleanParams.length > 0) {
    components.push({ type: "body", parameters: cleanParams });
  }

  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template: {
        name: templateName,
        language: { code: languageCode },
        components,
      },
    },
    dryRun
  );
}

export async function markWhatsAppRead(
  messageId: string,
  dryRun = false
): Promise<WhatsAppSendResult> {
  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
    },
    dryRun
  );
}

export interface WhatsAppMediaDownloadResult {
  ok: boolean;
  base64?: string;
  mimeType?: string;
  reason?: string;
}

const MAX_MEDIA_BYTES = 8 * 1024 * 1024;

/** Downloads inbound WhatsApp media (such as a voice note) via the Graph API media endpoint. */
export async function downloadWhatsAppMedia(
  mediaId: string,
  dryRun = false
): Promise<WhatsAppMediaDownloadResult> {
  const token = process.env.WHATSAPP_TOKEN;
  if (dryRun || !token || !mediaId) {
    return {
      ok: false,
      reason: dryRun ? "dryRun enabled" : "WHATSAPP_TOKEN or mediaId missing",
    };
  }

  try {
    const metaRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(mediaId)}`,
      { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
    );
    if (!metaRes.ok) {
      return { ok: false, reason: `Media lookup failed (${metaRes.status})` };
    }
    const meta = (await metaRes.json()) as {
      url?: string;
      mime_type?: string;
      file_size?: number;
    };
    if (!meta.url) {
      return { ok: false, reason: "Media URL missing in Graph response" };
    }
    if (meta.file_size && meta.file_size > MAX_MEDIA_BYTES) {
      return { ok: false, reason: "Media file exceeds 8 MB limit" };
    }

    const fileRes = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!fileRes.ok) {
      return { ok: false, reason: `Media binary fetch failed (${fileRes.status})` };
    }
    const buf = Buffer.from(await fileRes.arrayBuffer());
    if (buf.byteLength > MAX_MEDIA_BYTES) {
      return { ok: false, reason: "Downloaded media exceeds 8 MB limit" };
    }
    const rawMime = meta.mime_type || fileRes.headers.get("content-type") || "audio/ogg";
    const mimeType = rawMime.split(";")[0].trim() || "audio/ogg";

    return {
      ok: true,
      base64: buf.toString("base64"),
      mimeType,
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Media download failed",
    };
  }
}

export interface WhatsAppMediaUploadResult {
  ok: boolean;
  mediaId?: string;
  skipped?: boolean;
  reason?: string;
}

/**
 * Uploads an audio buffer (MP3/OGG/AAC) to Meta WhatsApp Graph API `/media`
 * so it can be delivered directly as an in-chat voice note.
 */
export async function uploadWhatsAppMedia(
  buffer: Buffer,
  mimeType = "audio/mpeg",
  filename = "yaga-tamil-voice.mp3",
  dryRun = false,
  timeoutMs = 10000
): Promise<WhatsAppMediaUploadResult> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (dryRun || !token || !phoneNumberId) {
    return {
      ok: true,
      skipped: true,
      mediaId: "dryrun_media_id",
      reason: dryRun ? "dryRun enabled" : "WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID missing",
    };
  }

  try {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mimeType);
    form.append("file", new Blob([new Uint8Array(buffer)], { type: mimeType }), filename);

    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/media`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.id) {
      return {
        ok: false,
        reason: data.error?.message || `Media upload failed (${res.status})`,
      };
    }
    return { ok: true, mediaId: data.id };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Media upload error",
    };
  }
}

/**
 * Uploads an MP3 buffer and sends it as a playable WhatsApp voice audio message.
 */
export async function sendWhatsAppAudio(
  to: string,
  audioBuffer: Buffer,
  dryRun = false
): Promise<WhatsAppSendResult> {
  const upload = await uploadWhatsAppMedia(audioBuffer, "audio/mpeg", "yaga-tamil-voice.mp3", dryRun);
  if (!upload.ok || !upload.mediaId) {
    return { ok: false, reason: upload.reason || "Audio upload failed" };
  }
  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "audio",
      audio: { id: upload.mediaId },
    },
    dryRun || Boolean(upload.skipped)
  );
}

/**
 * Sends a clickable PDF/document attachment via Meta WhatsApp Cloud API.
 */
export async function sendWhatsAppDocument(
  to: string,
  documentUrl: string,
  filename = "YAGA-Mobiles-Wholesale-Catalog.pdf",
  caption?: string,
  dryRun = false
): Promise<WhatsAppSendResult> {
  return callWhatsAppMessagesApi(
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "document",
      document: {
        link: documentUrl,
        filename,
        ...(caption ? { caption: caption.slice(0, 1024) } : {}),
      },
    },
    dryRun
  );
}
