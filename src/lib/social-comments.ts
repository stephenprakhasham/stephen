import { resolveFacebookPageToken } from "@/lib/meta-social";
import { rtdbGet, rtdbPatch, rtdbSet, safeKey } from "@/lib/rtdb";

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";

export interface SocialCommentRecord {
  id: string;
  platform: "instagram" | "facebook";
  commentId: string;
  accountId: string;
  accountName?: string;
  postId?: string;
  postCaption?: string;
  postPermalink?: string;
  postMediaUrl?: string;
  authorName: string;
  authorId?: string;
  text: string;
  createdAt: string;
  replied: boolean;
  replyText?: string;
  repliedAt?: string;
  isLead: boolean;
  source: "webhook" | "graph_sync";
}

function parseConfiguredIds(raw?: string): string[] {
  return String(raw || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function detectCommentLeadIntent(text: string): boolean {
  return /\b(price|rate|cost|how much|dm|wholesale|bulk|order|details|link|whatsapp|available|cod|delivery|buy|want)\b|விலை|வேணும்|ரூபாய்|ஆர்டர்/i.test(
    text
  );
}

export async function saveSocialCommentRecord(
  record: SocialCommentRecord
): Promise<boolean> {
  const path = `social_comments/${safeKey(record.id)}`;
  const existing = await rtdbGet<SocialCommentRecord>(path);
  const merged: SocialCommentRecord = {
    ...record,
    replied: Boolean(existing?.replied || record.replied),
    replyText: existing?.replyText || record.replyText,
    repliedAt: existing?.repliedAt || record.repliedAt,
    accountName: record.accountName || existing?.accountName,
    postCaption: record.postCaption || existing?.postCaption,
    postPermalink: record.postPermalink || existing?.postPermalink,
    postMediaUrl: record.postMediaUrl || existing?.postMediaUrl,
    isLead: Boolean(existing?.isLead || record.isLead),
  };
  return rtdbSet(path, merged);
}

export async function listStoredSocialComments(): Promise<SocialCommentRecord[]> {
  const data = await rtdbGet<Record<string, SocialCommentRecord>>("social_comments");
  if (!data || typeof data !== "object") return [];
  return Object.values(data)
    .filter((item) => item && typeof item.commentId === "string")
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function syncMetaSocialComments(opts?: {
  limitPerAccount?: number;
}): Promise<{
  ok: boolean;
  comments: SocialCommentRecord[];
  errors: string[];
}> {
  const token =
    process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
  if (!token) {
    const stored = await listStoredSocialComments();
    return { ok: false, comments: stored, errors: ["META_SOCIAL_TOKEN not configured"] };
  }

  const limit = Math.min(30, Math.max(3, opts?.limitPerAccount ?? 25));
  const igIds = parseConfiguredIds(process.env.IG_USER_ID);
  const fbIds = parseConfiguredIds(process.env.FB_PAGE_ID || process.env.META_FB_PAGE_ID);
  const errors: string[] = [];
  const liveSynced: SocialCommentRecord[] = [];

  for (const igId of igIds) {
    try {
      const profileRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          igId
        )}?fields=username,name&access_token=${encodeURIComponent(token)}`,
        { cache: "no-store" }
      );
      const profileJson = profileRes.ok
        ? ((await profileRes.json().catch(() => ({}))) as {
            username?: string;
            name?: string;
          })
        : {};
      const accountName = profileJson.username
        ? `@${profileJson.username}`
        : profileJson.name || igId;

      const mediaUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        igId
      )}/media?fields=${encodeURIComponent(
        "id,caption,permalink,media_url,thumbnail_url,timestamp,comments.limit(15){id,username,text,timestamp,replies.limit(5){id,username,text,timestamp}}"
      )}&limit=${limit}&access_token=${encodeURIComponent(token)}`;
      const mediaRes = await fetch(mediaUrl, { cache: "no-store" });
      if (!mediaRes.ok) {
        const errTxt = await mediaRes.text().catch(() => "");
        errors.push(`IG ${igId}: HTTP ${mediaRes.status} ${errTxt.slice(0, 140)}`);
        continue;
      }
      const mediaJson = (await mediaRes.json().catch(() => ({}))) as {
        data?: Array<{
          id?: string;
          caption?: string;
          permalink?: string;
          media_url?: string;
          thumbnail_url?: string;
          comments?: {
            data?: Array<{
              id?: string;
              username?: string;
              text?: string;
              timestamp?: string;
              replies?: {
                data?: Array<{
                  id?: string;
                  username?: string;
                  text?: string;
                  timestamp?: string;
                }>;
              };
            }>;
          };
        }>;
      };

      for (const post of mediaJson.data || []) {
        const postId = String(post.id || "");
        const postCaption = String(post.caption || "").slice(0, 180);
        const postMediaUrl = post.thumbnail_url || post.media_url;
        for (const c of post.comments?.data || []) {
          const commentId = String(c.id || "").trim();
          const text = String(c.text || "").trim();
          if (!commentId || !text) continue;
          const ownReply = (c.replies?.data || []).find(
            (r) =>
              profileJson.username &&
              String(r.username || "").toLowerCase() === profileJson.username.toLowerCase()
          );
          const anyReply = ownReply || (c.replies?.data || [])[0];
          const rec: SocialCommentRecord = {
            id: `instagram_${commentId}`,
            platform: "instagram",
            commentId,
            accountId: igId,
            accountName,
            postId,
            postCaption,
            postPermalink: post.permalink,
            postMediaUrl,
            authorName: c.username ? `@${c.username}` : "Instagram User",
            text,
            createdAt: c.timestamp || new Date().toISOString(),
            replied: Boolean(anyReply),
            replyText: anyReply?.text,
            repliedAt: anyReply?.timestamp,
            isLead: detectCommentLeadIntent(text),
            source: "graph_sync",
          };
          liveSynced.push(rec);
          await saveSocialCommentRecord(rec);
        }
      }
    } catch (err) {
      errors.push(`IG ${igId}: ${err instanceof Error ? err.message : "sync error"}`);
    }
  }

  for (const fbId of fbIds) {
    try {
      const pageToken = await resolveFacebookPageToken(fbId, token, false);
      const pageRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          fbId
        )}?fields=name&access_token=${encodeURIComponent(pageToken)}`,
        { cache: "no-store" }
      );
      const pageJson = pageRes.ok
        ? ((await pageRes.json().catch(() => ({}))) as { name?: string })
        : {};
      const accountName = pageJson.name || fbId;

      const postsUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        fbId
      )}/posts?fields=${encodeURIComponent(
        "id,message,permalink_url,full_picture,created_time,comments.limit(15){id,from{id,name},message,created_time,comments.limit(5){id,from{id,name},message,created_time}}"
      )}&limit=${limit}&access_token=${encodeURIComponent(pageToken)}`;
      const postsRes = await fetch(postsUrl, { cache: "no-store" });
      if (!postsRes.ok) {
        const errTxt = await postsRes.text().catch(() => "");
        errors.push(`FB ${fbId}: HTTP ${postsRes.status} ${errTxt.slice(0, 140)}`);
        continue;
      }
      const postsJson = (await postsRes.json().catch(() => ({}))) as {
        data?: Array<{
          id?: string;
          message?: string;
          permalink_url?: string;
          full_picture?: string;
          comments?: {
            data?: Array<{
              id?: string;
              from?: { id?: string; name?: string };
              message?: string;
              created_time?: string;
              comments?: {
                data?: Array<{
                  id?: string;
                  from?: { id?: string; name?: string };
                  message?: string;
                  created_time?: string;
                }>;
              };
            }>;
          };
        }>;
      };

      for (const post of postsJson.data || []) {
        const postId = String(post.id || "");
        const postCaption = String(post.message || "").slice(0, 180);
        for (const c of post.comments?.data || []) {
          const commentId = String(c.id || "").trim();
          const text = String(c.message || "").trim();
          if (!commentId || !text) continue;
          const ownReply = (c.comments?.data || []).find(
            (r) => String(r.from?.id || "") === fbId
          );
          const anyReply = ownReply || (c.comments?.data || [])[0];
          const rec: SocialCommentRecord = {
            id: `facebook_${commentId}`,
            platform: "facebook",
            commentId,
            accountId: fbId,
            accountName,
            postId,
            postCaption,
            postPermalink: post.permalink_url,
            postMediaUrl: post.full_picture,
            authorName: c.from?.name || "Facebook User",
            authorId: c.from?.id,
            text,
            createdAt: c.created_time || new Date().toISOString(),
            replied: Boolean(anyReply),
            replyText: anyReply?.message,
            repliedAt: anyReply?.created_time,
            isLead: detectCommentLeadIntent(text),
            source: "graph_sync",
          };
          liveSynced.push(rec);
          await saveSocialCommentRecord(rec);
        }
      }
    } catch (err) {
      errors.push(`FB ${fbId}: ${err instanceof Error ? err.message : "sync error"}`);
    }
  }

  const stored = await listStoredSocialComments();
  const byId = new Map<string, SocialCommentRecord>();
  for (const s of stored) byId.set(s.id, s);
  for (const l of liveSynced) {
    const prev = byId.get(l.id);
    byId.set(l.id, prev ? { ...l, replied: prev.replied || l.replied, replyText: prev.replyText || l.replyText, repliedAt: prev.repliedAt || l.repliedAt } : l);
  }
  const comments = Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  return { ok: true, comments, errors };
}

export async function replyToSocialCommentAdmin(input: {
  platform: "instagram" | "facebook";
  commentId: string;
  accountId?: string;
  message: string;
}): Promise<{ ok: boolean; replyId?: string; error?: string }> {
  const token =
    process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
  if (!token) return { ok: false, error: "META_SOCIAL_TOKEN not configured" };

  const cleanMsg = input.message.trim();
  if (!cleanMsg) return { ok: false, error: "Reply message is empty" };

  const authToken =
    input.platform === "facebook" && input.accountId
      ? await resolveFacebookPageToken(input.accountId, token, false)
      : token;

  const endpoint =
    input.platform === "instagram"
      ? `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          input.commentId
        )}/replies`
      : `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          input.commentId
        )}/comments`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${authToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ message: cleanMsg }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!res.ok) {
    return {
      ok: false,
      error: data.error?.message || `Meta reply HTTP ${res.status}`,
    };
  }

  await rtdbPatch(`social_comments/${safeKey(`${input.platform}_${input.commentId}`)}`, {
    replied: true,
    replyText: cleanMsg,
    repliedAt: new Date().toISOString(),
  });

  return { ok: true, replyId: data.id };
}
