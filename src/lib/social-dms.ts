import { resolveFacebookPageToken } from "@/lib/meta-social";
import { rtdbGet, rtdbSet, safeKey } from "@/lib/rtdb";

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";

export interface SocialDmMessage {
  id: string;
  senderId: string;
  senderName: string;
  direction: "in" | "out";
  text: string;
  createdAt: string;
}

export interface SocialDmThread {
  id: string;
  platform: "instagram" | "facebook";
  accountId: string;
  accountName?: string;
  participantId: string;
  participantName: string;
  lastMessage: string;
  updatedAt: string;
  unread: boolean;
  messages: SocialDmMessage[];
}

function parseConfiguredIds(raw?: string): string[] {
  return String(raw || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function saveIncomingDmMessage(input: {
  platform: "instagram" | "facebook";
  accountId: string;
  accountName?: string;
  participantId: string;
  participantName?: string;
  messageId: string;
  text: string;
  direction: "in" | "out";
  createdAt?: string;
}): Promise<SocialDmThread> {
  const threadId = `${input.platform}_${input.accountId}_${input.participantId}`;
  const path = `social_dms/${safeKey(threadId)}`;
  const existing = await rtdbGet<SocialDmThread>(path);
  const nowIso = input.createdAt || new Date().toISOString();
  const prevMsgs = Array.isArray(existing?.messages) ? existing.messages : [];
  const existsMsg = prevMsgs.some((m) => m.id === input.messageId);
  const nextMsg: SocialDmMessage = {
    id: input.messageId,
    senderId: input.direction === "out" ? input.accountId : input.participantId,
    senderName:
      input.direction === "out"
        ? input.accountName || "YAGA Admin"
        : input.participantName || existing?.participantName || input.participantId,
    direction: input.direction,
    text: input.text,
    createdAt: nowIso,
  };
  const messages = existsMsg
    ? prevMsgs
    : [...prevMsgs, nextMsg]
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        .slice(-30);

  const thread: SocialDmThread = {
    id: threadId,
    platform: input.platform,
    accountId: input.accountId,
    accountName: input.accountName || existing?.accountName || input.accountId,
    participantId: input.participantId,
    participantName:
      input.participantName || existing?.participantName || input.participantId,
    lastMessage: input.text,
    updatedAt: nowIso,
    unread: input.direction === "in",
    messages,
  };

  await rtdbSet(path, thread).catch(() => false);
  return thread;
}

export async function listStoredSocialDms(): Promise<SocialDmThread[]> {
  const data = await rtdbGet<Record<string, SocialDmThread>>("social_dms");
  if (!data || typeof data !== "object") return [];
  return Object.values(data)
    .filter((t) => t && typeof t.participantId === "string")
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export async function syncMetaSocialDms(opts?: {
  limitPerAccount?: number;
}): Promise<{
  ok: boolean;
  threads: SocialDmThread[];
  errors: string[];
}> {
  const token =
    process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
  if (!token) {
    return {
      ok: false,
      threads: await listStoredSocialDms(),
      errors: ["META_SOCIAL_TOKEN not configured"],
    };
  }

  const limit = Math.min(20, Math.max(5, opts?.limitPerAccount ?? 10));
  const igIds = parseConfiguredIds(process.env.IG_USER_IDS || process.env.IG_USER_ID);
  const fbIds = parseConfiguredIds(process.env.FB_PAGE_IDS || process.env.FB_PAGE_ID || process.env.META_FB_PAGE_ID);
  const errors: string[] = [];
  const liveThreads: SocialDmThread[] = [];

  for (const igId of igIds) {
    try {
      const url = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        igId
      )}/conversations?platform=instagram&fields=${encodeURIComponent(
        "id,updated_time,participants,messages.limit(10){id,from,message,created_time,attachments,story}"
      )}&limit=${limit}&access_token=${encodeURIComponent(token)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        errors.push(
          `IG ${igId}: ${errJson.error?.message || `HTTP ${res.status}`}`
        );
        continue;
      }
      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<{
          id?: string;
          updated_time?: string;
          participants?: { data?: Array<{ id?: string; username?: string; name?: string }> };
          messages?: {
            data?: Array<{
              id?: string;
              from?: { id?: string; username?: string; name?: string };
              message?: string;
              created_time?: string;
              attachments?: { data?: Array<{ mime_type?: string }> };
              story?: { mention?: unknown; reply_to?: unknown };
            }>;
          };
        }>;
      };

      for (const conv of json.data || []) {
        const selfPart = (conv.participants?.data || []).find((p) => p.id === igId);
        const other = (conv.participants?.data || []).find((p) => p.id && p.id !== igId);
        const participantId = other?.id || String(conv.id || "");
        const participantName = other?.username
          ? `@${other.username}`
          : other?.name || participantId;
        const accountName = selfPart?.username
          ? `@${selfPart.username}`
          : selfPart?.name || igId;
        const msgs = (conv.messages?.data || [])
          .filter((m) => Boolean(m.id))
          .map((m) => ({
            id: String(m.id),
            senderId: String(m.from?.id || ""),
            senderName: m.from?.username
              ? `@${m.from.username}`
              : m.from?.name || participantName,
            direction: (String(m.from?.id || "") === igId ? "out" : "in") as "in" | "out",
            text:
              String(m.message || "").trim() ||
              (m.story ? "📸 Story Reply / Mention" : "📎 Shared Reel / Media"),
            createdAt: m.created_time || conv.updated_time || new Date().toISOString(),
          }))
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        if (!msgs.length) continue;
        const last = msgs[msgs.length - 1];
        const thread: SocialDmThread = {
          id: `instagram_${igId}_${participantId}`,
          platform: "instagram",
          accountId: igId,
          accountName,
          participantId,
          participantName,
          lastMessage: last.text,
          updatedAt: last.createdAt,
          unread: last.direction === "in",
          messages: msgs,
        };
        liveThreads.push(thread);
        await rtdbSet(`social_dms/${safeKey(thread.id)}`, thread).catch(() => false);
      }
    } catch (err) {
      errors.push(`IG ${igId}: ${err instanceof Error ? err.message : "sync error"}`);
    }
  }

  for (const fbId of fbIds) {
    try {
      const pageToken = await resolveFacebookPageToken(fbId, token, false);
      const url = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        fbId
      )}/conversations?fields=${encodeURIComponent(
        "id,updated_time,participants,messages.limit(10){id,from,message,created_time}"
      )}&limit=${limit}&access_token=${encodeURIComponent(pageToken)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        errors.push(
          `FB ${fbId}: ${errJson.error?.message || `HTTP ${res.status}`}`
        );
        continue;
      }
      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<{
          id?: string;
          updated_time?: string;
          participants?: { data?: Array<{ id?: string; name?: string }> };
          messages?: {
            data?: Array<{
              id?: string;
              from?: { id?: string; name?: string };
              message?: string;
              created_time?: string;
            }>;
          };
        }>;
      };

      for (const conv of json.data || []) {
        const selfPart = (conv.participants?.data || []).find((p) => p.id === fbId);
        const other = (conv.participants?.data || []).find((p) => p.id && p.id !== fbId);
        const participantId = other?.id || String(conv.id || "");
        const participantName = other?.name || participantId;
        const accountName = selfPart?.name || fbId;
        const msgs = (conv.messages?.data || [])
          .filter((m) => Boolean(m.id))
          .map((m) => ({
            id: String(m.id),
            senderId: String(m.from?.id || ""),
            senderName: m.from?.name || participantName,
            direction: (String(m.from?.id || "") === fbId ? "out" : "in") as "in" | "out",
            text: String(m.message || "").trim() || "📎 Media / Attachment",
            createdAt: m.created_time || conv.updated_time || new Date().toISOString(),
          }))
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        if (!msgs.length) continue;
        const last = msgs[msgs.length - 1];
        const thread: SocialDmThread = {
          id: `facebook_${fbId}_${participantId}`,
          platform: "facebook",
          accountId: fbId,
          accountName,
          participantId,
          participantName,
          lastMessage: last.text,
          updatedAt: last.createdAt,
          unread: last.direction === "in",
          messages: msgs,
        };
        liveThreads.push(thread);
        await rtdbSet(`social_dms/${safeKey(thread.id)}`, thread).catch(() => false);
      }
    } catch (err) {
      errors.push(`FB ${fbId}: ${err instanceof Error ? err.message : "sync error"}`);
    }
  }

  const stored = await listStoredSocialDms();
  const byId = new Map<string, SocialDmThread>();
  for (const s of stored) byId.set(s.id, s);
  for (const l of liveThreads) byId.set(l.id, l);
  const threads = Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  return { ok: true, threads, errors };
}

export async function sendSocialDmReply(input: {
  platform: "instagram" | "facebook";
  accountId: string;
  recipientId: string;
  message: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const token =
    process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
  if (!token) return { ok: false, error: "META_SOCIAL_TOKEN not configured" };

  const cleanMsg = input.message.trim();
  if (!cleanMsg) return { ok: false, error: "Message is empty" };

  const authToken =
    input.platform === "facebook"
      ? await resolveFacebookPageToken(input.accountId, token, false)
      : token;

  const payload =
    input.platform === "instagram"
      ? { recipient: { id: input.recipientId }, message: { text: cleanMsg } }
      : {
          recipient: { id: input.recipientId },
          messaging_type: "RESPONSE",
          message: { text: cleanMsg },
        };

  const res = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
      input.accountId
    )}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    message_id?: string;
    error?: { message?: string };
  };
  if (!res.ok) {
    return {
      ok: false,
      error: data.error?.message || `DM send HTTP ${res.status}`,
    };
  }

  await saveIncomingDmMessage({
    platform: input.platform,
    accountId: input.accountId,
    participantId: input.recipientId,
    messageId: data.message_id || `out_${Date.now()}`,
    text: cleanMsg,
    direction: "out",
  });

  return { ok: true, messageId: data.message_id };
}
