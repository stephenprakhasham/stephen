import { enqueueLeadForVoiceCall } from "@/lib/voice-sales";
import { detectCommentLeadIntent, saveSocialCommentRecord } from "@/lib/social-comments";

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";
const SITE_ORIGIN = process.env.NEXT_PUBLIC_SITE_URL || "https://yagagroup.vercel.app";
const STORE_WA_DIGITS = "919787608569";

export interface MetaSocialPublishResult {
  ok: boolean;
  skipped?: boolean;
  pendingContainer?: boolean;
  statusCode?: string;
  id?: string;
  containerId?: string;
  permalink?: string;
  reason?: string;
  raw?: unknown;
}

export interface InstagramReelInput {
  igUserId: string;
  accessToken: string;
  videoUrl: string;
  caption: string;
  dryRun?: boolean;
  maxPollAttempts?: number;
  pollIntervalMs?: number;
}

export interface FacebookReelInput {
  fbPageId: string;
  accessToken: string;
  videoUrl: string;
  description: string;
  dryRun?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Exchanges a Meta System User / User token for a Page Access Token if needed.
 * Returns the original token if a direct Page Access Token was already supplied.
 */
export async function resolveFacebookPageToken(
  fbPageId: string,
  token: string,
  dryRun = false
): Promise<string> {
  if (dryRun || !fbPageId || !token) return token;
  try {
    const res = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        fbPageId
      )}?fields=access_token`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );
    if (!res.ok) return token;
    const data = (await res.json().catch(() => ({}))) as { access_token?: string };
    return data.access_token || token;
  } catch {
    return token;
  }
}

export interface InstagramFinalizeInput {
  igUserId: string;
  accessToken: string;
  containerId: string;
  dryRun?: boolean;
  maxPollAttempts?: number;
  pollIntervalMs?: number;
}

async function pollAndPublishInstagramContainer(opts: {
  igUserId: string;
  accessToken: string;
  containerId: string;
  maxPollAttempts: number;
  pollIntervalMs: number;
}): Promise<MetaSocialPublishResult> {
  const { igUserId, accessToken, containerId, maxPollAttempts, pollIntervalMs } = opts;
  let ready = false;
  let lastStatus = "IN_PROGRESS";

  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    if (attempt > 0) await sleep(pollIntervalMs);
    const statusRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        containerId
      )}?fields=status_code,status`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      }
    );
    const statusData = (await statusRes.json().catch(() => ({}))) as {
      status_code?: string;
      status?: string;
      error?: { message?: string };
    };
    lastStatus = statusData.status_code || lastStatus;
    if (lastStatus === "FINISHED" || lastStatus === "PUBLISHED") {
      ready = true;
      break;
    }
    if (lastStatus === "ERROR" || lastStatus === "EXPIRED") {
      return {
        ok: false,
        statusCode: lastStatus,
        containerId,
        reason: statusData.status || `IG video processing failed (${lastStatus})`,
        raw: statusData,
      };
    }
  }

  if (!ready) {
    return {
      ok: false,
      pendingContainer: lastStatus === "IN_PROGRESS",
      statusCode: lastStatus,
      containerId,
      reason: `IG video still ${lastStatus} after polling`,
    };
  }

  const publishRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
      igUserId
    )}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        creation_id: containerId,
        access_token: accessToken,
      }),
    }
  );
  const publishData = (await publishRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string };
  };
  if (!publishRes.ok || !publishData.id) {
    const errSub = publishData.error?.error_subcode;
    const errCode = publishData.error?.code;
    const isFatalPublish = errSub === 2207085 || errCode === -1;
    const reason = isFatalPublish
      ? "Instagram media_publish rejected (Meta 2207085 Fatal): assign this Instagram account's linked Facebook Page to your System User in Meta Business Suite → Connected Assets."
      : publishData.error?.message || `IG media_publish failed (${publishRes.status})`;
    return {
      ok: false,
      ...(isFatalPublish ? { statusCode: "ERROR" } : {}),
      containerId,
      reason,
      raw: publishData,
    };
  }

  let permalink: string | undefined;
  try {
    const linkRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        publishData.id
      )}?fields=permalink`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      }
    );
    if (linkRes.ok) {
      const linkData = (await linkRes.json()) as { permalink?: string };
      permalink = linkData.permalink;
    }
  } catch {
    // Optional permalink lookup
  }

  return {
    ok: true,
    statusCode: "PUBLISHED",
    id: publishData.id,
    containerId,
    permalink,
    raw: publishData,
  };
}

/**
 * Checks an existing Instagram REELS container and calls media_publish once ready.
 */
export async function finalizeInstagramReelContainer(
  input: InstagramFinalizeInput
): Promise<MetaSocialPublishResult> {
  if (input.dryRun || !input.igUserId || !input.accessToken || !input.containerId) {
    return {
      ok: true,
      skipped: true,
      containerId: input.containerId,
      reason: input.dryRun
        ? "dryRun enabled"
        : "Missing IG_USER_ID, META_SOCIAL_TOKEN, or containerId",
    };
  }
  try {
    return await pollAndPublishInstagramContainer({
      igUserId: input.igUserId,
      accessToken: input.accessToken,
      containerId: input.containerId,
      maxPollAttempts: input.maxPollAttempts ?? 15,
      pollIntervalMs: input.pollIntervalMs ?? 3000,
    });
  } catch (err) {
    return {
      ok: false,
      containerId: input.containerId,
      reason: err instanceof Error ? err.message : "Instagram finalize request failed",
    };
  }
}

/**
 * Publishes a vertical MP4 video to Instagram Reels via the 3-step Graph API flow:
 * 1. Create REELS media container
 * 2. Poll container status_code until FINISHED
 * 3. Publish container via media_publish
 */
export async function publishInstagramReel(
  input: InstagramReelInput
): Promise<MetaSocialPublishResult> {
  if (input.dryRun || !input.igUserId || !input.accessToken) {
    return {
      ok: true,
      skipped: true,
      reason: input.dryRun
        ? "dryRun enabled"
        : "IG_USER_ID or META_SOCIAL_TOKEN not set",
    };
  }

  try {
    const createRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        input.igUserId
      )}/media`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          media_type: "REELS",
          video_url: input.videoUrl,
          caption: input.caption.slice(0, 2200),
          share_to_feed: true,
          access_token: input.accessToken,
        }),
      }
    );
    const createData = (await createRes.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!createRes.ok || !createData.id) {
      return {
        ok: false,
        reason: createData.error?.message || `IG container create failed (${createRes.status})`,
        raw: createData,
      };
    }

    return await pollAndPublishInstagramContainer({
      igUserId: input.igUserId,
      accessToken: input.accessToken,
      containerId: createData.id,
      maxPollAttempts: input.maxPollAttempts ?? 15,
      pollIntervalMs: input.pollIntervalMs ?? 3000,
    });
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Instagram publish request failed",
    };
  }
}

/**
 * Publishes a Facebook Page Reel using the 3-phase Graph API upload flow:
 * 1. upload_phase=start -> obtain video_id + rupload URL
 * 2. POST rupload.facebook.com with `Authorization: OAuth <page_token>` and `file_url`
 * 3. upload_phase=finish with video_state=PUBLISHED
 */
export async function publishFacebookReel(
  input: FacebookReelInput
): Promise<MetaSocialPublishResult> {
  if (input.dryRun || !input.fbPageId || !input.accessToken) {
    return {
      ok: true,
      skipped: true,
      reason: input.dryRun
        ? "dryRun enabled"
        : "FB_PAGE_ID or META_SOCIAL_TOKEN not set",
    };
  }

  try {
    const pageToken = await resolveFacebookPageToken(input.fbPageId, input.accessToken, false);
    const edgeUrl = `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
      input.fbPageId
    )}/video_reels`;

    const startRes = await fetch(edgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        upload_phase: "start",
        access_token: pageToken,
      }),
    });
    const startData = (await startRes.json().catch(() => ({}))) as {
      video_id?: string;
      upload_url?: string;
      error?: { message?: string };
    };
    if (!startRes.ok || !startData.video_id) {
      return {
        ok: false,
        reason: startData.error?.message || `FB reel start failed (${startRes.status})`,
        raw: startData,
      };
    }

    const uploadUrl =
      startData.upload_url ||
      `https://rupload.facebook.com/video-upload/${GRAPH_VERSION}/${encodeURIComponent(
        startData.video_id
      )}`;

    const uploadRes = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        Authorization: `OAuth ${pageToken}`,
        file_url: input.videoUrl,
      },
    });
    const uploadData = (await uploadRes.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { message?: string };
      debug_info?: { message?: string };
    };
    if (!uploadRes.ok || uploadData.error) {
      return {
        ok: false,
        id: startData.video_id,
        reason:
          uploadData.error?.message ||
          uploadData.debug_info?.message ||
          `FB reel upload failed (${uploadRes.status})`,
        raw: uploadData,
      };
    }

    const finishRes = await fetch(edgeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        upload_phase: "finish",
        video_id: startData.video_id,
        video_state: "PUBLISHED",
        description: input.description.slice(0, 2200),
        access_token: pageToken,
      }),
    });
    const finishData = (await finishRes.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { message?: string };
    };
    if (!finishRes.ok || finishData.error) {
      return {
        ok: false,
        id: startData.video_id,
        reason: finishData.error?.message || `FB reel publish failed (${finishRes.status})`,
        raw: finishData,
      };
    }

    return {
      ok: true,
      id: startData.video_id,
      permalink: `https://www.facebook.com/reel/${encodeURIComponent(startData.video_id)}`,
      raw: finishData,
    };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Facebook reel publish failed",
    };
  }
}

export function shouldAutoReplyToSocialComment(text: string): {
  match: boolean;
  isWholesale: boolean;
  isDigital: boolean;
} {
  const clean = String(text || "").trim();
  if (!clean) return { match: false, isWholesale: false, isDigital: false };
  const isWholesale = /\b(wholesale|bulk|dealer|moq|retailer)\b|மொத்த|ஹோல்சேல்/i.test(clean);
  const isDigital = /\b(website|reel|digital|ads|marketing)\b|வெப்சைட்|டிஜிட்டல்/i.test(clean);
  const match =
    isWholesale ||
    isDigital ||
    /\b(price|pp|rate|link|details?|order|cod|dm|info|available|cost)\b/i.test(clean) ||
    /(விலை|ரேட்|லிங்க்|ஆர்டர்|எவ்ளோ|எவ்வளவு)/.test(clean);
  return { match, isWholesale, isDigital };
}

export interface SocialCommentReplyResult {
  platform: "instagram" | "facebook";
  commentId: string;
  replied: boolean;
  dmSent: boolean;
  skipped?: boolean;
  reason?: string;
}

function parseConfiguredIds(raw?: string): string[] {
  return (raw || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function resolveTargetSocialId(rawEnv: string | undefined, preferred?: string): string {
  const ids = parseConfiguredIds(rawEnv);
  if (preferred && ids.includes(preferred)) return preferred;
  return preferred || ids[0] || "";
}

export async function replyToMetaSocialComment(input: {
  platform: "instagram" | "facebook";
  commentId: string;
  commentText: string;
  accountId?: string;
  dryRun?: boolean;
}): Promise<SocialCommentReplyResult> {
  const intent = shouldAutoReplyToSocialComment(input.commentText);
  if (!intent.match) {
    return {
      platform: input.platform,
      commentId: input.commentId,
      replied: false,
      dmSent: false,
      skipped: true,
      reason: "no_purchase_intent_keyword",
    };
  }

  const refTag = intent.isWholesale ? "WHOLESALE" : intent.isDigital ? "DIGITAL" : "HOTDEALS";
  const targetUrl = intent.isWholesale
    ? `${SITE_ORIGIN}/yagawholesale`
    : intent.isDigital
      ? `${SITE_ORIGIN}/digital-marketing`
      : `${SITE_ORIGIN}/yaga-hot-deals`;
  const waLink = `https://wa.me/${STORE_WA_DIGITS}?text=${encodeURIComponent(`Hi REF:${refTag}`)}`;
  const publicReply =
    intent.isWholesale
      ? `Check DM / WhatsApp! Wholesale slab rates & order link sent (${targetUrl}) 🏭`
      : `Sent full price & COD order link to your DM / WhatsApp! 🛍️ (${targetUrl})`;
  const dmText =
    `Vanakkam from YAGA'S MART! 🙏\n` +
    (intent.isWholesale
      ? `Here is our Mobile Wholesale link (106+ SKUs, low MOQ):\n🔗 ${targetUrl}\n📲 Instant WhatsApp Rate Card: ${waLink}`
      : intent.isDigital
        ? `YAGA Digital Nexus — AI Reels ₹499 & Websites ₹6,999:\n🔗 ${targetUrl}\n📲 WhatsApp: ${waLink}`
        : `Today's Offer & 100% COD Order Link (Free Delivery ₹499+):\n🔗 ${targetUrl}\n📲 Order / Ask Price in Tamil on WhatsApp: ${waLink}`);

  const token = process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
  if (input.dryRun || !token) {
    return {
      platform: input.platform,
      commentId: input.commentId,
      replied: Boolean(input.dryRun),
      dmSent: Boolean(input.dryRun),
      skipped: !input.dryRun,
      reason: input.dryRun ? "dry_run" : "META_SOCIAL_TOKEN not set",
    };
  }

  let replied = false;
  let dmSent = false;

  if (input.platform === "instagram") {
    const igUserId = resolveTargetSocialId(process.env.IG_USER_ID, input.accountId);
    const r1 = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(input.commentId)}/replies`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: publicReply, access_token: token }),
      }
    ).catch(() => null);
    replied = Boolean(r1?.ok);

    if (igUserId) {
      const r2 = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(igUserId)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipient: { comment_id: input.commentId },
            message: { text: dmText },
            access_token: token,
          }),
        }
      ).catch(() => null);
      dmSent = Boolean(r2?.ok);
    }
  } else {
    const fbPageId = resolveTargetSocialId(
      process.env.FB_PAGE_ID || process.env.META_FB_PAGE_ID,
      input.accountId
    );
    const pageToken = fbPageId ? await resolveFacebookPageToken(fbPageId, token, false) : token;
    const r1 = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(input.commentId)}/comments`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: publicReply, access_token: pageToken }),
      }
    ).catch(() => null);
    replied = Boolean(r1?.ok);

    if (fbPageId) {
      const r2 = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(fbPageId)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            recipient: { comment_id: input.commentId },
            message: { text: dmText },
            access_token: pageToken,
          }),
        }
      ).catch(() => null);
      dmSent = Boolean(r2?.ok);
    }
  }

  return { platform: input.platform, commentId: input.commentId, replied, dmSent };
}

export async function handleMetaSocialWebhookPayload(
  body: {
    object?: string;
    dryRun?: boolean;
    entry?: Array<{
      id?: string;
      changes?: Array<{
        field?: string;
        value?: Record<string, unknown>;
      }>;
    }>;
  },
  options: { dryRun?: boolean } = {}
): Promise<{
  ok: boolean;
  commentsProcessed: number;
  commentResults: SocialCommentReplyResult[];
  leadsIngested: number;
  leadResults: Array<{ leadId: string; ok: boolean; queueId?: string; reason?: string }>;
}> {
  const dryRun = Boolean(options.dryRun ?? body.dryRun);
  const obj = String(body.object || "").toLowerCase();
  const commentResults: SocialCommentReplyResult[] = [];
  const leadResults: Array<{ leadId: string; ok: boolean; queueId?: string; reason?: string }> = [];
  const token = process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
  const ownIgIds = parseConfiguredIds(process.env.IG_USER_ID);
  const ownPageIds = parseConfiguredIds(process.env.FB_PAGE_ID || process.env.META_FB_PAGE_ID);

  for (const entry of body.entry || []) {
    const entryId = String(entry.id || "").trim();
    for (const change of entry.changes || []) {
      const field = String(change.field || "").toLowerCase();
      const val = (change.value || {}) as Record<string, unknown>;

      if (field === "comments" && (obj === "instagram" || !obj)) {
        const commentId = String(val.id || "").trim();
        const text = String(val.text || "").trim();
        const fromObj = (val.from as { id?: string; username?: string } | undefined) || {};
        const fromId = String(fromObj.id || "").trim();
        if (!commentId || !text || (fromId && ownIgIds.includes(fromId))) continue;
        const replyRes = await replyToMetaSocialComment({
          platform: "instagram",
          commentId,
          commentText: text,
          accountId: entryId || undefined,
          dryRun,
        });
        commentResults.push(replyRes);
        if (!dryRun) {
          await saveSocialCommentRecord({
            id: `instagram_${commentId}`,
            platform: "instagram",
            commentId,
            accountId: entryId || ownIgIds[0] || "",
            postId: String((val.media as { id?: string } | undefined)?.id || ""),
            authorName: fromObj.username ? `@${fromObj.username}` : "Instagram User",
            authorId: fromId || undefined,
            text,
            createdAt: new Date().toISOString(),
            replied: Boolean(replyRes.replied),
            isLead: detectCommentLeadIntent(text),
            source: "webhook",
          }).catch(() => false);
        }
      } else if (field === "feed" && String(val.item || "") === "comment" && String(val.verb || "") === "add") {
        const commentId = String(val.comment_id || "").trim();
        const text = String(val.message || "").trim();
        const fromObj = (val.from as { id?: string; name?: string } | undefined) || {};
        const fromId = String(fromObj.id || "").trim();
        if (!commentId || !text || (fromId && ownPageIds.includes(fromId))) continue;
        const replyRes = await replyToMetaSocialComment({
          platform: "facebook",
          commentId,
          commentText: text,
          accountId: entryId || undefined,
          dryRun,
        });
        commentResults.push(replyRes);
        if (!dryRun) {
          await saveSocialCommentRecord({
            id: `facebook_${commentId}`,
            platform: "facebook",
            commentId,
            accountId: entryId || ownPageIds[0] || "",
            postId: String(val.post_id || ""),
            authorName: fromObj.name || "Facebook User",
            authorId: fromId || undefined,
            text,
            createdAt: new Date().toISOString(),
            replied: Boolean(replyRes.replied),
            isLead: detectCommentLeadIntent(text),
            source: "webhook",
          }).catch(() => false);
        }
      } else if (field === "leadgen") {
        const leadgenId = String(val.leadgen_id || "").trim();
        const adId = typeof val.ad_id === "string" ? val.ad_id : undefined;
        const formId = typeof val.form_id === "string" ? val.form_id : undefined;
        if (!leadgenId) continue;

        let name = typeof val.name === "string" ? val.name : "";
        let phone = typeof val.phone === "string" ? val.phone : "";
        let city = typeof val.city === "string" ? val.city : "";
        let shopName = typeof val.shop_name === "string" ? val.shop_name : "";
        let interest = typeof val.interest === "string" ? val.interest : "";

        if ((!phone || !name) && !dryRun && token) {
          const fbRes = await fetch(
            `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
              leadgenId
            )}?fields=field_data,ad_id,form_id,created_time&access_token=${encodeURIComponent(token)}`
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
          const fieldData = (fbRes?.field_data as Array<{ name?: string; values?: string[] }> | undefined) || [];
          for (const fd of fieldData) {
            const k = String(fd.name || "").toLowerCase();
            const v = String(fd.values?.[0] || "").trim();
            if (!v) continue;
            if (/phone|mobile/.test(k) && !phone) phone = v;
            else if (/name/.test(k) && !name) name = v;
            else if (/city|district|pincode/.test(k) && !city) city = v;
            else if (/shop|company|business/.test(k) && !shopName) shopName = v;
            else if (!interest) interest = v;
          }
        }

        const enq = await enqueueLeadForVoiceCall(
          {
            leadId: `lg_${leadgenId}`,
            name: name || "Meta Lead Customer",
            phone,
            district: city || undefined,
            shopName: shopName || undefined,
            productSummary: interest || (shopName ? "Wholesale Instant Form Lead" : "Meta Instant Form Enquiry"),
            division: shopName ? "wholesale" : "hot_deals",
            page: "meta-leadgen",
            source: "meta_leadgen",
            adSourceId: adId,
            utmSource: obj === "instagram" ? "instagram_leadgen" : "facebook_leadgen",
            utmCampaign: formId,
            consent: true,
          },
          { tryInstantDispatch: !dryRun }
        );
        leadResults.push({
          leadId: `lg_${leadgenId}`,
          ok: enq.ok,
          queueId: enq.queueId,
          reason: enq.reason,
        });
      }
    }
  }

  return {
    ok: true,
    commentsProcessed: commentResults.length,
    commentResults,
    leadsIngested: leadResults.filter((r) => r.ok).length,
    leadResults,
  };
}
