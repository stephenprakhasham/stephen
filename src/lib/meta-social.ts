const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";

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
