import { resolveFacebookPageToken } from "@/lib/meta-social";
import { getYouTubeAccessToken, listStoredYouTubeAccounts } from "@/lib/youtube-social";

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";

export interface SocialPostMetric {
  id: string;
  platform: "instagram" | "facebook" | "youtube";
  accountId: string;
  accountName: string;
  title: string;
  mediaType: string;
  permalink?: string;
  thumbnailUrl?: string;
  publishedAt: string;
  views: number | null;
  reach: number | null;
  likes: number;
  comments: number;
  shares: number | null;
  saves: number | null;
  engagementScore: number;
}

export interface SocialAnalyticsSummary {
  totalPosts: number;
  totalViews: number;
  totalReach: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  byPlatform: {
    instagram: number;
    facebook: number;
    youtube: number;
  };
}

function parseConfiguredIds(raw?: string): string[] {
  return String(raw || "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function computeEngagementScore(m: {
  views: number | null;
  likes: number;
  comments: number;
  shares: number | null;
  saves: number | null;
}): number {
  return (
    (m.views || 0) +
    m.likes * 5 +
    m.comments * 12 +
    (m.shares || 0) * 15 +
    (m.saves || 0) * 15
  );
}

export async function fetchSocialAnalytics(opts?: {
  limitPerAccount?: number;
}): Promise<{
  ok: boolean;
  items: SocialPostMetric[];
  summary: SocialAnalyticsSummary;
  notes: string[];
}> {
  const limit = Math.min(20, Math.max(4, opts?.limitPerAccount ?? 10));
  const token =
    process.env.META_SOCIAL_TOKEN?.trim() || process.env.WHATSAPP_TOKEN?.trim() || "";
  const igIds = parseConfiguredIds(process.env.IG_USER_ID);
  const fbIds = parseConfiguredIds(process.env.FB_PAGE_ID || process.env.META_FB_PAGE_ID);
  const items: SocialPostMetric[] = [];
  const notes: string[] = [];

  if (token) {
    let igInsightsAllowed: boolean | null = null;
    for (const igId of igIds) {
      try {
        const profRes = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
            igId
          )}?fields=username,name&access_token=${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );
        const prof = profRes.ok
          ? ((await profRes.json().catch(() => ({}))) as {
              username?: string;
              name?: string;
            })
          : {};
        const accountName = prof.username ? `@${prof.username}` : prof.name || igId;

        const mediaRes = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
            igId
          )}/media?fields=${encodeURIComponent(
            "id,caption,media_type,media_url,thumbnail_url,like_count,comments_count,timestamp,permalink"
          )}&limit=${limit}&access_token=${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );
        if (!mediaRes.ok) {
          notes.push(`IG ${igId}: HTTP ${mediaRes.status}`);
          continue;
        }
        const mediaJson = (await mediaRes.json().catch(() => ({}))) as {
          data?: Array<{
            id?: string;
            caption?: string;
            media_type?: string;
            media_url?: string;
            thumbnail_url?: string;
            like_count?: number;
            comments_count?: number;
            timestamp?: string;
            permalink?: string;
          }>;
        };

        for (const post of mediaJson.data || []) {
          const postId = String(post.id || "");
          if (!postId) continue;
          let views: number | null = null;
          let reach: number | null = null;
          let shares: number | null = null;
          let saves: number | null = null;

          if (igInsightsAllowed !== false) {
            const insRes = await fetch(
              `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
                postId
              )}/insights?metric=views,reach,saved,shares&access_token=${encodeURIComponent(token)}`,
              { cache: "no-store" }
            ).catch(() => null);
            if (insRes && insRes.ok) {
              igInsightsAllowed = true;
              const insJson = (await insRes.json().catch(() => ({}))) as {
                data?: Array<{ name?: string; values?: Array<{ value?: number }> }>;
              };
              for (const metric of insJson.data || []) {
                const v = Number(metric.values?.[0]?.value ?? 0);
                if (metric.name === "views") views = v;
                else if (metric.name === "reach") reach = v;
                else if (metric.name === "saved") saves = v;
                else if (metric.name === "shares") shares = v;
              }
            } else if (igInsightsAllowed === null) {
              igInsightsAllowed = false;
              notes.push(
                "IG Views/Reach/Saves/Shares require instagram_manage_insights permission on META_SOCIAL_TOKEN (showing Likes & Comments)."
              );
            }
          }

          const likes = Number(post.like_count || 0);
          const comments = Number(post.comments_count || 0);
          items.push({
            id: `ig_${postId}`,
            platform: "instagram",
            accountId: igId,
            accountName,
            title: String(post.caption || "Instagram Post").slice(0, 140),
            mediaType: String(post.media_type || "POST"),
            permalink: post.permalink,
            thumbnailUrl: post.thumbnail_url || post.media_url,
            publishedAt: post.timestamp || new Date().toISOString(),
            views,
            reach,
            likes,
            comments,
            shares,
            saves,
            engagementScore: computeEngagementScore({ views, likes, comments, shares, saves }),
          });
        }
      } catch (err) {
        notes.push(`IG ${igId}: ${err instanceof Error ? err.message : "error"}`);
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

        const vidRes = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
            fbId
          )}/videos?fields=${encodeURIComponent(
            "id,title,description,views,likes.summary(true),comments.summary(true),permalink_url,created_time,picture"
          )}&limit=${limit}&access_token=${encodeURIComponent(pageToken)}`,
          { cache: "no-store" }
        );
        const seenPermalinks = new Set<string>();
        if (vidRes.ok) {
          const vidJson = (await vidRes.json().catch(() => ({}))) as {
            data?: Array<{
              id?: string;
              title?: string;
              description?: string;
              views?: number;
              likes?: { summary?: { total_count?: number } };
              comments?: { summary?: { total_count?: number } };
              permalink_url?: string;
              created_time?: string;
              picture?: string;
            }>;
          };
          for (const v of vidJson.data || []) {
            if (!v.id) continue;
            const perm = v.permalink_url ? `https://www.facebook.com${v.permalink_url.startsWith("/") ? v.permalink_url : `/${v.permalink_url}`}` : undefined;
            if (perm) seenPermalinks.add(perm);
            const views = typeof v.views === "number" ? v.views : null;
            const likes = Number(v.likes?.summary?.total_count || 0);
            const comments = Number(v.comments?.summary?.total_count || 0);
            items.push({
              id: `fb_vid_${v.id}`,
              platform: "facebook",
              accountId: fbId,
              accountName,
              title: String(v.title || v.description || "Facebook Reel / Video").slice(0, 140),
              mediaType: "VIDEO / REEL",
              permalink: perm,
              thumbnailUrl: v.picture,
              publishedAt: v.created_time || new Date().toISOString(),
              views,
              reach: null,
              likes,
              comments,
              shares: null,
              saves: null,
              engagementScore: computeEngagementScore({ views, likes, comments, shares: null, saves: null }),
            });
          }
        }

        const postsRes = await fetch(
          `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
            fbId
          )}/posts?fields=${encodeURIComponent(
            "id,message,created_time,permalink_url,full_picture,shares,reactions.summary(true),comments.summary(true)"
          )}&limit=${limit}&access_token=${encodeURIComponent(pageToken)}`,
          { cache: "no-store" }
        );
        if (postsRes.ok) {
          const postsJson = (await postsRes.json().catch(() => ({}))) as {
            data?: Array<{
              id?: string;
              message?: string;
              created_time?: string;
              permalink_url?: string;
              full_picture?: string;
              shares?: { count?: number };
              reactions?: { summary?: { total_count?: number } };
              comments?: { summary?: { total_count?: number } };
            }>;
          };
          for (const p of postsJson.data || []) {
            if (!p.id || (p.permalink_url && seenPermalinks.has(p.permalink_url))) continue;
            const likes = Number(p.reactions?.summary?.total_count || 0);
            const comments = Number(p.comments?.summary?.total_count || 0);
            const shares = typeof p.shares?.count === "number" ? p.shares.count : 0;
            items.push({
              id: `fb_post_${p.id}`,
              platform: "facebook",
              accountId: fbId,
              accountName,
              title: String(p.message || "Facebook Post").slice(0, 140),
              mediaType: "POST",
              permalink: p.permalink_url,
              thumbnailUrl: p.full_picture,
              publishedAt: p.created_time || new Date().toISOString(),
              views: null,
              reach: null,
              likes,
              comments,
              shares,
              saves: null,
              engagementScore: computeEngagementScore({ views: null, likes, comments, shares, saves: null }),
            });
          }
        }
      } catch (err) {
        notes.push(`FB ${fbId}: ${err instanceof Error ? err.message : "error"}`);
      }
    }
  } else {
    notes.push("META_SOCIAL_TOKEN not configured");
  }

  try {
    const ytAccounts = await listStoredYouTubeAccounts();
    for (const acc of ytAccounts) {
      if (acc.enabled === false || !acc.refreshToken) continue;
      const ytTokenRes = await getYouTubeAccessToken({
        refreshToken: acc.refreshToken,
        channelTitle: acc.channelTitle,
      }).catch(() => null);
      if (!ytTokenRes || !ytTokenRes.ok) {
        notes.push(`YT ${acc.channelTitle || acc.channelId}: ${ytTokenRes?.reason || "token error"}`);
        continue;
      }
      const ytToken = ytTokenRes.accessToken;
      const chRes = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true",
        { headers: { Authorization: `Bearer ${ytToken}` }, cache: "no-store" }
      );
      if (!chRes.ok) {
        notes.push(`YT ${acc.channelTitle || acc.channelId}: channels HTTP ${chRes.status}`);
        continue;
      }
      const chJson = (await chRes.json().catch(() => ({}))) as {
        items?: Array<{ contentDetails?: { relatedPlaylists?: { uploads?: string } } }>;
      };
      const uploadsId = chJson.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (!uploadsId) continue;

      const plRes = await fetch(
        `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(
          uploadsId
        )}&maxResults=${limit}`,
        { headers: { Authorization: `Bearer ${ytToken}` }, cache: "no-store" }
      );
      if (!plRes.ok) continue;
      const plJson = (await plRes.json().catch(() => ({}))) as {
        items?: Array<{ contentDetails?: { videoId?: string } }>;
      };
      const videoIds = (plJson.items || [])
        .map((x) => x.contentDetails?.videoId)
        .filter((v): v is string => Boolean(v));
      if (!videoIds.length) continue;

      const vidRes = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(
          videoIds.join(",")
        )}`,
        { headers: { Authorization: `Bearer ${ytToken}` }, cache: "no-store" }
      );
      if (!vidRes.ok) continue;
      const vidJson = (await vidRes.json().catch(() => ({}))) as {
        items?: Array<{
          id?: string;
          snippet?: {
            title?: string;
            publishedAt?: string;
            thumbnails?: { medium?: { url?: string } };
          };
          statistics?: {
            viewCount?: string;
            likeCount?: string;
            commentCount?: string;
          };
        }>;
      };
      for (const v of vidJson.items || []) {
        if (!v.id) continue;
        const views = Number(v.statistics?.viewCount || 0);
        const likes = Number(v.statistics?.likeCount || 0);
        const comments = Number(v.statistics?.commentCount || 0);
        items.push({
          id: `yt_${v.id}`,
          platform: "youtube",
          accountId: acc.channelId || "youtube",
          accountName: acc.channelTitle || acc.channelId || "YouTube Channel",
          title: String(v.snippet?.title || "YouTube Short").slice(0, 140),
          mediaType: "SHORT / VIDEO",
          permalink: `https://youtube.com/shorts/${encodeURIComponent(v.id)}`,
          thumbnailUrl: v.snippet?.thumbnails?.medium?.url,
          publishedAt: v.snippet?.publishedAt || new Date().toISOString(),
          views,
          reach: null,
          likes,
          comments,
          shares: null,
          saves: null,
          engagementScore: computeEngagementScore({ views, likes, comments, shares: null, saves: null }),
        });
      }
    }
  } catch (err) {
    notes.push(`YouTube: ${err instanceof Error ? err.message : "error"}`);
  }

  items.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  const summary: SocialAnalyticsSummary = {
    totalPosts: items.length,
    totalViews: items.reduce((s, x) => s + (x.views || 0), 0),
    totalReach: items.reduce((s, x) => s + (x.reach || 0), 0),
    totalLikes: items.reduce((s, x) => s + x.likes, 0),
    totalComments: items.reduce((s, x) => s + x.comments, 0),
    totalShares: items.reduce((s, x) => s + (x.shares || 0), 0),
    totalSaves: items.reduce((s, x) => s + (x.saves || 0), 0),
    byPlatform: {
      instagram: items.filter((x) => x.platform === "instagram").length,
      facebook: items.filter((x) => x.platform === "facebook").length,
      youtube: items.filter((x) => x.platform === "youtube").length,
    },
  };

  return { ok: true, items, summary, notes };
}
