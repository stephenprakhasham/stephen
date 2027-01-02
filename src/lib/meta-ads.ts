import { rtdbGet } from "@/lib/rtdb";
import { listReelHistory } from "@/lib/social-reels";
import { sendWhatsAppText } from "@/lib/whatsapp-cloud";

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v21.0";
const DEFAULT_AD_ACCOUNT_ID = "525425560308210";

export interface MetaAdsCampaignSummary {
  id: string;
  name: string;
  status: string;
  effectiveStatus: string;
  objective: string;
  dailyBudgetInr: number | null;
  spendInr: number;
  impressions: number;
  reach: number;
  frequency: number;
  cpmInr: number;
  clicks: number;
  ctr: number;
  chats: number;
  costPerChatInr: number | null;
  diagnosticVerdict: string;
}

export interface MetaAdsPlacementRow {
  platform: string;
  position: string;
  spendInr: number;
  impressions: number;
  clicks: number;
  chats: number;
  costPerChatInr: number | null;
  isWasteful: boolean;
}

export interface MetaAdsDailyRow {
  date: string;
  spendInr: number;
  impressions: number;
  clicks: number;
  chats: number;
}

export interface MetaAdsSummary {
  totalSpendInr: number;
  totalImpressions: number;
  totalReach: number;
  avgFrequency: number;
  avgCpmInr: number;
  totalClicks: number;
  avgCtr: number;
  totalChats: number;
  avgCostPerChatInr: number | null;
}

export interface MetaAdsInsightCard {
  title: string;
  metric: string;
  reason: string;
  rootCause?: string;
  action: string;
}

export interface MetaAdsDeepAnalysis {
  winners: MetaAdsInsightCard[];
  losers: MetaAdsInsightCard[];
  lowCostIdeas: Array<{ title: string; expectedImpact: string; howTo: string }>;
}

export interface MetaAdsDashboardData {
  ok: boolean;
  permissionError?: string;
  account: {
    id: string;
    name: string;
    currency: string;
    spendCapInr: number | null;
    amountSpentInr: number;
    remainingLimitInr: number | null;
  };
  summary?: MetaAdsSummary;
  dailyTrend?: MetaAdsDailyRow[];
  campaigns: MetaAdsCampaignSummary[];
  placements: MetaAdsPlacementRow[];
  guardrailAlerts: string[];
  deepAnalysis?: MetaAdsDeepAnalysis;
  weeklyReportText?: string;
}

function getAdsConfig(): { token: string; actId: string } {
  const token =
    process.env.META_ADS_TOKEN?.trim() ||
    process.env.META_SOCIAL_TOKEN?.trim() ||
    "";
  const rawAct =
    process.env.META_AD_ACCOUNT_ID?.trim() || DEFAULT_AD_ACCOUNT_ID;
  const actId = rawAct.startsWith("act_") ? rawAct : `act_${rawAct}`;
  return { token, actId };
}

function extractChatCount(
  actions?: Array<{ action_type?: string; value?: string }>
): number {
  if (!Array.isArray(actions)) return 0;
  const match = actions.find(
    (a) =>
      a.action_type === "onsite_conversion.messaging_conversation_started_7d" ||
      a.action_type === "onsite_conversion.messaging_first_reply"
  );
  return match ? Number(match.value || 0) : 0;
}

export async function getMetaAdsDashboard(): Promise<MetaAdsDashboardData> {
  const { token, actId } = getAdsConfig();
  const emptyAccount = {
    id: actId,
    name: "Yaga Traders",
    currency: "INR",
    spendCapInr: null,
    amountSpentInr: 0,
    remainingLimitInr: null,
  };

  if (!token) {
    return {
      ok: false,
      permissionError: "META_ADS_TOKEN / META_SOCIAL_TOKEN not configured",
      account: emptyAccount,
      campaigns: [],
      placements: [],
      guardrailAlerts: [],
    };
  }

  try {
    const accRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
        actId
      )}?fields=name,currency,spend_cap,amount_spent&access_token=${encodeURIComponent(
        token
      )}`,
      { cache: "no-store" }
    );
    const accJson = (await accRes.json().catch(() => ({}))) as {
      name?: string;
      currency?: string;
      spend_cap?: string;
      amount_spent?: string;
      error?: { message?: string };
    };

    if (!accRes.ok || accJson.error) {
      return {
        ok: false,
        permissionError:
          accJson.error?.message || `Meta Ads HTTP ${accRes.status}`,
        account: emptyAccount,
        campaigns: [],
        placements: [],
        guardrailAlerts: [],
      };
    }

    const spendCapInr =
      accJson.spend_cap && Number(accJson.spend_cap) > 0
        ? Number(accJson.spend_cap) / 100
        : null;
    const amountSpentInr = Number(accJson.amount_spent || 0) / 100;
    const remainingLimitInr =
      spendCapInr !== null ? Math.max(0, spendCapInr - amountSpentInr) : null;

    const [campRes, insRes, plRes, dayRes] = await Promise.all([
      fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          actId
        )}/campaigns?fields=id,name,status,effective_status,objective,daily_budget&limit=20&access_token=${encodeURIComponent(
          token
        )}`,
        { cache: "no-store" }
      ),
      fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          actId
        )}/insights?level=campaign&date_preset=last_7d&fields=campaign_id,spend,impressions,reach,frequency,clicks,ctr,actions&limit=50&access_token=${encodeURIComponent(
          token
        )}`,
        { cache: "no-store" }
      ),
      fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          actId
        )}/insights?date_preset=last_7d&breakdowns=publisher_platform,platform_position&fields=spend,impressions,clicks,actions&limit=50&access_token=${encodeURIComponent(
          token
        )}`,
        { cache: "no-store" }
      ),
      fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
          actId
        )}/insights?date_preset=last_7d&time_increment=1&fields=date_start,spend,impressions,clicks,actions&limit=14&access_token=${encodeURIComponent(
          token
        )}`,
        { cache: "no-store" }
      ),
    ]);

    const campJson = (await campRes.json().catch(() => ({}))) as {
      data?: Array<{
        id: string;
        name: string;
        status: string;
        effective_status: string;
        objective: string;
        daily_budget?: string;
      }>;
    };
    const insJson = (await insRes.json().catch(() => ({}))) as {
      data?: Array<{
        campaign_id: string;
        spend?: string;
        impressions?: string;
        reach?: string;
        frequency?: string;
        clicks?: string;
        ctr?: string;
        actions?: Array<{ action_type?: string; value?: string }>;
      }>;
    };
    const plJson = (await plRes.json().catch(() => ({}))) as {
      data?: Array<{
        publisher_platform?: string;
        platform_position?: string;
        spend?: string;
        impressions?: string;
        clicks?: string;
        actions?: Array<{ action_type?: string; value?: string }>;
      }>;
    };

    const insByCamp = new Map(
      (insJson.data || []).map((row) => [row.campaign_id, row])
    );

    const campaigns: MetaAdsCampaignSummary[] = (campJson.data || []).map((c) => {
      const ins = insByCamp.get(c.id);
      const spendInr = Number(ins?.spend || 0);
      const impressions = Number(ins?.impressions || 0);
      const reach = Number(ins?.reach || 0);
      const frequency = Number(ins?.frequency || (reach > 0 ? impressions / reach : 0));
      const cpmInr = impressions > 0 ? (spendInr / impressions) * 1000 : 0;
      const ctr = Number(ins?.ctr || 0);
      const chats = extractChatCount(ins?.actions);
      const costPerChatInr = chats > 0 ? spendInr / chats : null;

      let diagnosticVerdict = "⚡ Learning / Monitoring";
      if (spendInr <= 0) diagnosticVerdict = "⏸ No Spend (7d)";
      else if (frequency >= 2.5) diagnosticVerdict = "⚠️ Ad Fatigue (Freq ≥ 2.5)";
      else if (cpmInr > 350) diagnosticVerdict = "⚠️ High CPM (> ₹350)";
      else if (ctr < 1.0 && impressions >= 200) diagnosticVerdict = "⚠️ Weak Hook (CTR < 1%)";
      else if (spendInr >= 80 && chats === 0) diagnosticVerdict = "⚠️ 0 Leads (Check Offer)";
      else if ((costPerChatInr !== null && costPerChatInr <= 35) || ctr >= 2.0) diagnosticVerdict = "✅ Winning Ad";

      return {
        id: c.id,
        name: c.name,
        status: c.status,
        effectiveStatus: c.effective_status,
        objective: c.objective,
        dailyBudgetInr: c.daily_budget ? Number(c.daily_budget) / 100 : null,
        spendInr,
        impressions,
        reach,
        frequency,
        cpmInr,
        clicks: Number(ins?.clicks || 0),
        ctr,
        chats,
        costPerChatInr,
        diagnosticVerdict,
      };
    });

    const placements: MetaAdsPlacementRow[] = (plJson.data || [])
      .map((p) => {
        const platform = String(p.publisher_platform || "unknown");
        const position = String(p.platform_position || "unknown");
        const spendInr = Number(p.spend || 0);
        const chats = extractChatCount(p.actions);
        const cpr = chats > 0 ? spendInr / chats : null;
        const isWasteful =
          platform === "audience_network" ||
          (platform === "whatsapp" && position === "status") ||
          (spendInr >= 60 && chats === 0) ||
          (cpr !== null && cpr > 45);
        return {
          platform,
          position,
          spendInr,
          impressions: Number(p.impressions || 0),
          clicks: Number(p.clicks || 0),
          chats,
          costPerChatInr: cpr,
          isWasteful,
        };
      })
      .sort((a, b) => b.spendInr - a.spendInr);

    const guardrailAlerts: string[] = [];
    if (remainingLimitInr !== null && remainingLimitInr < 1000) {
      guardrailAlerts.push(
        `Account Spending Limit warning: only ₹${remainingLimitInr.toFixed(
          2
        )} remaining out of ₹${spendCapInr?.toFixed(2)}.`
      );
    }
    const wasteSpend = placements
      .filter(
        (p) =>
          p.platform === "audience_network" ||
          (p.platform === "whatsapp" && p.position === "status")
      )
      .reduce((s, p) => s + p.spendInr, 0);
    if (wasteSpend > 0) {
      guardrailAlerts.push(
        `₹${wasteSpend.toFixed(
          2
        )} spent on Audience Network / WhatsApp Status in the last 7 days — use Manual Placements (FB Feed + IG Feed + IG Reels ONLY).`
      );
    }
    for (const c of campaigns) {
      if (
        c.effectiveStatus === "ACTIVE" &&
        ((c.spendInr >= 80 && c.chats === 0) ||
          (c.costPerChatInr !== null && c.costPerChatInr > 45))
      ) {
        guardrailAlerts.push(
          `Active campaign "${c.name}" has high cost or 0 chats (₹${c.spendInr.toFixed(
            2
          )} spent, ${c.chats} chats) — review or pause.`
        );
      }
    }

    const total7dSpend = campaigns.reduce((s, c) => s + c.spendInr, 0);
    const total7dImpr = campaigns.reduce((s, c) => s + c.impressions, 0);
    const total7dReach = campaigns.reduce((s, c) => s + c.reach, 0);
    const total7dClicks = campaigns.reduce((s, c) => s + c.clicks, 0);
    const total7dChats = campaigns.reduce((s, c) => s + c.chats, 0);
    const summary: MetaAdsSummary = {
      totalSpendInr: total7dSpend,
      totalImpressions: total7dImpr,
      totalReach: total7dReach,
      avgFrequency: total7dReach > 0 ? total7dImpr / total7dReach : 0,
      avgCpmInr: total7dImpr > 0 ? (total7dSpend / total7dImpr) * 1000 : 0,
      totalClicks: total7dClicks,
      avgCtr: total7dImpr > 0 ? (total7dClicks / total7dImpr) * 100 : 0,
      totalChats: total7dChats,
      avgCostPerChatInr: total7dChats > 0 ? total7dSpend / total7dChats : null,
    };

    const dayJson = (await dayRes.json().catch(() => ({}))) as {
      data?: Array<{
        date_start?: string;
        spend?: string;
        impressions?: string;
        clicks?: string;
        actions?: Array<{ action_type?: string; value?: string }>;
      }>;
    };
    const dailyTrend: MetaAdsDailyRow[] = (dayJson.data || [])
      .map((r) => ({
        date: String(r.date_start || ""),
        spendInr: Number(r.spend || 0),
        impressions: Number(r.impressions || 0),
        clicks: Number(r.clicks || 0),
        chats: extractChatCount(r.actions),
      }))
      .filter((r) => r.date)
      .sort((a, b) => a.date.localeCompare(b.date));

    const winners: MetaAdsInsightCard[] = [];
    const losers: MetaAdsInsightCard[] = [];

    for (const p of placements) {
      if (p.chats > 0 && !p.isWasteful) {
        winners.push({
          title: `Winning Placement: ${p.platform} · ${p.position}`,
          metric: `₹${p.spendInr.toFixed(2)} · ${p.chats} leads (₹${(p.costPerChatInr || 0).toFixed(2)}/lead)`,
          reason: `Native ${p.platform} ${p.position} delivered high-intent clicks that converted into real WhatsApp chats at low cost.`,
          action: "Keep enabled and allocate 70%+ of daily budget here.",
        });
      } else if (p.isWasteful) {
        const isAn = p.platform === "audience_network";
        const isWa = p.platform === "whatsapp" && p.position === "status";
        losers.push({
          title: `Underperforming Placement: ${p.platform} · ${p.position}`,
          metric: `₹${p.spendInr.toFixed(2)} · ${p.impressions} impr · ${p.chats} leads`,
          reason: isAn
            ? "Users in mobile games/apps accidentally tap interstitial banners without buying intent."
            : isWa
            ? "WhatsApp Status viewers swipe quickly and rarely stop for multi-card ads."
            : "Spend exceeded threshold with zero or high-cost leads.",
          rootCause: isAn || isWa
            ? "Advantage+ Placements was left ON instead of Manual Placements."
            : "Weak offer/creative fit on this placement.",
          action: "Exclude this placement permanently (already locked OFF in Safe Launcher).",
        });
      }
    }

    for (const c of campaigns) {
      if (c.spendInr <= 0) continue;
      if (c.diagnosticVerdict.startsWith("✅")) {
        winners.push({
          title: `Winning Campaign: ${c.name}`,
          metric: `₹${c.spendInr.toFixed(2)} · CTR ${c.ctr.toFixed(2)}% · ${c.chats} leads`,
          reason: c.ctr >= 2.0
            ? `Strong ${c.ctr.toFixed(2)}% CTR shows the visual/hook stopped users from scrolling.`
            : `Healthy cost per lead (₹${(c.costPerChatInr || 0).toFixed(2)}/lead) with efficient delivery.`,
          action: "Scale daily budget slowly (+20% every 48h) while Frequency stays < 2.5.",
        });
      } else if (c.diagnosticVerdict.startsWith("⚠️")) {
        let rootCause = "Broad audience or weak creative-to-offer match.";
        let action = "Test a Tamil + Price Hook Reel on FB Feed + IG Reels only.";
        if (c.frequency >= 2.5) {
          rootCause = `Creative fatigue: the same audience saw this ad ${c.frequency.toFixed(2)}× times.`;
          action = "Upload a fresh 15s Reel or new product carousel immediately.";
        } else if (c.cpmInr > 350) {
          rootCause = `High CPM (₹${c.cpmInr.toFixed(0)}): Audience Network or narrow auction competition inflated impression cost.`;
          action = "Restrict to FB Feed + IG Feed + IG Reels only.";
        } else if (c.ctr < 1.0 && c.impressions >= 200) {
          rootCause = `Weak scroll-stop hook (CTR ${c.ctr.toFixed(2)}%): missing clear Tamil offer/price in first 3 seconds.`;
          action = "Put bold price/offer text (e.g., ₹499 / MOQ 5 Pcs) in the opening frame.";
        }
        losers.push({
          title: `Needs Fix: ${c.name}`,
          metric: `${c.diagnosticVerdict} · ₹${c.spendInr.toFixed(2)} · ${c.chats} leads`,
          reason: `Spent ₹${c.spendInr.toFixed(2)} with suboptimal efficiency (CPM ₹${c.cpmInr.toFixed(0)}, CTR ${c.ctr.toFixed(2)}%).`,
          rootCause,
          action,
        });
      }
    }

    const deepAnalysis: MetaAdsDeepAnalysis = {
      winners,
      losers,
      lowCostIdeas: [
        {
          title: "1. Native 15s Tamil Hook Reel (FB Feed + IG Reels Only)",
          expectedImpact: "30%–50% lower Cost/Lead (₹12–₹25/chat)",
          howTo: "Pick a 6AM Reel in 🎯 Meta Ads Control, show the product in action + bold Tamil price hook in the first 3 seconds.",
        },
        {
          title: "2. 3-to-5 Product Static Carousel with Price Tags",
          expectedImpact: "2× higher CTR vs plain single image",
          howTo: "Use '📦 Quick Pick Hot Deals Products' to auto-build a Carousel where every card shows Item + ₹Price + WhatsApp CTA.",
        },
        {
          title: "3. 2-Layer Funnel: 30% Views (ThruPlay) + 70% Leads",
          expectedImpact: "Builds 5,000+ cheap views (₹0.08/view) + warm retargeting",
          howTo: "Run one '👁️ Reel Views (ThruPlay)' campaign to build social proof (likes/comments), then retarget engagers with a WhatsApp Offer.",
        },
        {
          title: "4. 48-Hour 3-Creative Split Test Rule",
          expectedImpact: "Stops budget bleed early",
          howTo: "Launch 3 creatives (1 Reel + 1 Poster + 1 Carousel); after 48h, pause the bottom 2 and scale only the ✅ Winning Ad.",
        },
        {
          title: "5. Instant <5s WhatsApp Welcome + Demo Link",
          expectedImpact: "Turns 2× more chats into Demo Bookings & Orders",
          howTo: "Ensure every ad-click triggers an instant Tamil+English reply with sample video, price list, and 1-tap booking/order link.",
        },
      ],
    };

    const topCamp = [...campaigns].sort((a, b) => b.chats - a.chats || b.impressions - a.impressions)[0];
    const weeklyReportText = [
      `📊 *Weekly Meta Ads Report — ${accJson.name || "Yaga Traders"}*`,
      `• 7-Day Spend: ₹${total7dSpend.toFixed(2)}`,
      `• Views / Impressions: ${total7dImpr.toLocaleString("en-IN")} (Reach: ${total7dReach.toLocaleString("en-IN")})`,
      `• WhatsApp Leads / Chats: ${total7dChats}${total7dChats > 0 ? ` (₹${(total7dSpend / total7dChats).toFixed(2)}/lead)` : ""}`,
      ...(topCamp ? [`• Top Campaign: ${topCamp.name} (${topCamp.chats} leads, ${topCamp.impressions} impr)`] : []),
      ...(guardrailAlerts.length ? [`• Optimization Notes: ${guardrailAlerts[0]}`] : ["• Status: Safe Feed + Reels placements active"]),
    ].join("\n");

    return {
      ok: true,
      account: {
        id: actId,
        name: accJson.name || "Yaga Traders",
        currency: accJson.currency || "INR",
        spendCapInr,
        amountSpentInr,
        remainingLimitInr,
      },
      summary,
      dailyTrend,
      campaigns,
      placements,
      guardrailAlerts,
      deepAnalysis,
      weeklyReportText,
    };
  } catch (err) {
    return {
      ok: false,
      permissionError:
        err instanceof Error ? err.message : "Failed to load Meta Ads",
      account: emptyAccount,
      campaigns: [],
      placements: [],
      guardrailAlerts: [],
    };
  }
}

export async function toggleMetaCampaignStatus(input: {
  campaignId: string;
  status: "ACTIVE" | "PAUSED";
}): Promise<{ ok: boolean; error?: string }> {
  const { token } = getAdsConfig();
  if (!token) return { ok: false, error: "META_ADS_TOKEN not configured" };

  const res = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
      input.campaignId
    )}`,
    {
      method: "POST",
      body: new URLSearchParams({
        status: input.status,
        access_token: token,
      }),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    error?: { message?: string };
  };
  if (!res.ok || data.error) {
    return {
      ok: false,
      error: data.error?.message || `Meta update HTTP ${res.status}`,
    };
  }
  return { ok: true };
}

export async function launchSafeMetaAdPreset(input: {
  preset: "product_boost" | "b2b_yagadiginexus";
  objectiveMode?: "leads" | "views";
  campaignName: string;
  dailyBudgetInr: number;
  pageId: string;
  primaryText: string;
  headline: string;
  imageUrl?: string;
  imageUrls?: string[];
  videoUrl?: string;
  cardHeadlines?: string[];
  activateImmediately?: boolean;
}): Promise<{
  ok: boolean;
  campaignId?: string;
  adSetId?: string;
  adId?: string;
  format?: "carousel" | "single_image" | "video_reel";
  error?: string;
}> {
  const { token, actId } = getAdsConfig();
  if (!token) return { ok: false, error: "META_ADS_TOKEN not configured" };

  const cleanVideoUrl = input.videoUrl?.trim() && /^https?:\/\//i.test(input.videoUrl.trim())
    ? input.videoUrl.trim()
    : "";
  const urls = [
    ...(Array.isArray(input.imageUrls) ? input.imageUrls : []),
    ...(input.imageUrl ? [input.imageUrl] : []),
  ]
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 10);

  const isViewsMode = input.objectiveMode === "views";
  const isVideo = Boolean(cleanVideoUrl);
  const isCarousel = !isVideo && urls.length >= 2;
  const budgetPaise = Math.max(10000, Math.round(input.dailyBudgetInr * 100));
  const targetStatus = input.activateImmediately ? "ACTIVE" : "PAUSED";

  // 1. Create Campaign (Outcome: Engagement/Leads OR Awareness/Views)
  const campRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
      actId
    )}/campaigns`,
    {
      method: "POST",
      body: new URLSearchParams({
        name: input.campaignName.slice(0, 120),
        objective: isViewsMode ? "OUTCOME_AWARENESS" : "OUTCOME_ENGAGEMENT",
        status: targetStatus,
        special_ad_categories: "[]",
        is_adset_budget_sharing_enabled: "false",
        access_token: token,
      }),
    }
  );
  const campData = (await campRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!campRes.ok || !campData.id) {
    return {
      ok: false,
      error: campData.error?.message || `Campaign create failed (${campRes.status})`,
    };
  }

  // 2. Hard-locked Safe Targeting & Manual Placements (NO Audience Network, NO WA Status!)
  const targeting: Record<string, unknown> = {
    geo_locations: { countries: ["IN"] },
    age_min: input.preset === "b2b_yagadiginexus" ? 23 : 18,
    age_max: input.preset === "b2b_yagadiginexus" ? 48 : 55,
    publisher_platforms: ["facebook", "instagram"],
    facebook_positions: ["feed"],
    instagram_positions: isCarousel ? ["stream"] : ["stream", "reels"],
    targeting_automation: { advantage_audience: 0 },
  };
  if (input.preset === "b2b_yagadiginexus") {
    targeting.genders = [1]; // Male (100% of prior chats came from Male 23-48)
  }

  const adSetParams = new URLSearchParams({
    name: `${input.campaignName.slice(0, 72)} - ${isViewsMode ? "Views" : "Leads"}`,
    campaign_id: campData.id,
    daily_budget: String(budgetPaise),
    billing_event: "IMPRESSIONS",
    optimization_goal: isViewsMode ? (isVideo ? "THRUPLAY" : "REACH") : "CONVERSATIONS",
    bid_strategy: "LOWEST_COST_WITHOUT_CAP",
    promoted_object: JSON.stringify(
      isViewsMode
        ? { page_id: input.pageId }
        : { page_id: input.pageId, whatsapp_phone_number: "919787608569" }
    ),
    targeting: JSON.stringify(targeting),
    status: targetStatus,
    access_token: token,
  });
  if (!isViewsMode) {
    adSetParams.set("destination_type", "WHATSAPP");
  }

  const adSetRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
      actId
    )}/adsets`,
    {
      method: "POST",
      body: adSetParams,
    }
  );
  const adSetData = (await adSetRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!adSetRes.ok || !adSetData.id) {
    return {
      ok: false,
      campaignId: campData.id,
      error: adSetData.error?.message || `AdSet create failed (${adSetRes.status})`,
    };
  }

  // 3. Create Ad Creative (Video Reel, Static Photo Carousel, or Single Image)
  const cardHeadlines = Array.isArray(input.cardHeadlines) ? input.cardHeadlines : [];
  let creativeSpec: Record<string, unknown>;

  if (isVideo) {
    const vidRes = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(actId)}/advideos`,
      {
        method: "POST",
        body: new URLSearchParams({
          file_url: cleanVideoUrl,
          title: input.campaignName.slice(0, 100),
          access_token: token,
        }),
      }
    );
    const vidData = (await vidRes.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!vidRes.ok || !vidData.id) {
      return {
        ok: false,
        campaignId: campData.id,
        adSetId: adSetData.id,
        error: vidData.error?.message || `Ad video upload failed (${vidRes.status})`,
      };
    }
    let thumbUrl = urls[0] || "";
    if (!thumbUrl) {
      const picRes = await fetch(
        `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(vidData.id)}?fields=picture&access_token=${encodeURIComponent(token)}`
      ).catch(() => null);
      const picJson = picRes ? ((await picRes.json().catch(() => ({}))) as { picture?: string }) : {};
      thumbUrl = picJson.picture || "";
    }
    if (!thumbUrl && /res\.cloudinary\.com\/.+\/video\/upload\/.+\.mp4(\?.*)?$/i.test(cleanVideoUrl)) {
      thumbUrl = cleanVideoUrl.replace(/\.mp4(\?.*)?$/i, ".jpg");
    }
    creativeSpec = {
      page_id: input.pageId,
      video_data: {
        video_id: vidData.id,
        ...(thumbUrl ? { image_url: thumbUrl } : {}),
        message: input.primaryText.slice(0, 2000),
        title: input.headline.slice(0, 120),
        call_to_action: {
          type: "WHATSAPP_MESSAGE",
          value: { app_destination: "WHATSAPP" },
        },
      },
    };
  } else if (isCarousel) {
    creativeSpec = {
      page_id: input.pageId,
      link_data: {
        message: input.primaryText.slice(0, 2000),
        link: "https://wa.me/919787608569",
        multi_share_optimized: true,
        multi_share_end_card: false,
        child_attachments: urls.map((u, idx) => ({
          link: "https://wa.me/919787608569",
          picture: u,
          name: (cardHeadlines[idx] || input.headline || `Offer ${idx + 1}`).slice(0, 120),
          call_to_action: {
            type: "WHATSAPP_MESSAGE",
            value: { app_destination: "WHATSAPP" },
          },
        })),
      },
    };
  } else {
    creativeSpec = {
      page_id: input.pageId,
      link_data: {
        message: input.primaryText.slice(0, 2000),
        name: input.headline.slice(0, 120),
        link: "https://wa.me/919787608569",
        ...(urls[0] ? { picture: urls[0] } : {}),
        call_to_action: {
          type: "WHATSAPP_MESSAGE",
          value: { app_destination: "WHATSAPP" },
        },
      },
    };
  }

  const crRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(
      actId
    )}/adcreatives`,
    {
      method: "POST",
      body: new URLSearchParams({
        name: `${input.campaignName.slice(0, 60)} Creative`,
        object_story_spec: JSON.stringify(creativeSpec),
        access_token: token,
      }),
    }
  );
  const crData = (await crRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!crRes.ok || !crData.id) {
    return {
      ok: false,
      campaignId: campData.id,
      adSetId: adSetData.id,
      error: crData.error?.message || `Creative create failed (${crRes.status})`,
    };
  }

  const adRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(actId)}/ads`,
    {
      method: "POST",
      body: new URLSearchParams({
        name: `${input.campaignName.slice(0, 80)} Ad`,
        adset_id: adSetData.id,
        creative: JSON.stringify({ creative_id: crData.id }),
        status: targetStatus,
        access_token: token,
      }),
    }
  );
  const adData = (await adRes.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!adRes.ok || !adData.id) {
    return {
      ok: false,
      campaignId: campData.id,
      adSetId: adSetData.id,
      error: adData.error?.message || `Ad create failed (${adRes.status})`,
    };
  }

  return {
    ok: true,
    campaignId: campData.id,
    adSetId: adSetData.id,
    adId: adData.id,
    format: isVideo ? "video_reel" : isCarousel ? "carousel" : "single_image",
  };
}

export async function listAdsCreativeCatalog(): Promise<{
  products: Array<{ id: string; title: string; price?: number; imageUrl: string; category?: string }>;
  reels: Array<{ id: string; title: string; videoUrl: string; thumbnailUrl?: string; createdAt: string }>;
}> {
  const [rawProducts, reelHistory] = await Promise.all([
    rtdbGet<Record<string, Record<string, unknown>>>("products").catch(() => null),
    listReelHistory().catch(() => []),
  ]);

  const products = rawProducts
    ? Object.entries(rawProducts)
        .map(([id, p]) => {
          const title = String(p?.nameEn || p?.name || p?.title || "").trim();
          const imageUrl = String(p?.image || p?.imageUrl || (Array.isArray(p?.images) ? p.images[0] : "") || "").trim();
          const status = String(p?.status || "active").toLowerCase();
          return {
            id,
            title,
            price: typeof p?.price === "number" ? p.price : Number(p?.price || 0) || undefined,
            imageUrl,
            category: String(p?.category || "").trim() || undefined,
            active: status === "active",
          };
        })
        .filter((p) => p.active && p.title && /^https?:\/\//i.test(p.imageUrl))
        .slice(0, 30)
        .map(({ active: _a, ...rest }) => rest)
    : [];

  const reels = reelHistory
    .filter((r) => r.videoUrl && /^https?:\/\//i.test(r.videoUrl))
    .slice(0, 12)
    .map((r) => ({
      id: r.id,
      title: r.title || "YAGA Reel",
      videoUrl: r.videoUrl,
      thumbnailUrl: r.videoUrl.includes("/video/upload/")
        ? r.videoUrl.replace(/\.mp4(\?.*)?$/i, ".jpg")
        : undefined,
      createdAt: new Date(r.createdAt || Date.now()).toISOString(),
    }));

  return { products, reels };
}

export async function runMetaAdsGuardrailCheck(opts?: {
  autoPause?: boolean;
}): Promise<{
  ok: boolean;
  alerts: string[];
  pausedCampaignIds: string[];
  notified: boolean;
  error?: string;
}> {
  const dash = await getMetaAdsDashboard();
  if (!dash.ok) {
    return {
      ok: false,
      alerts: [],
      pausedCampaignIds: [],
      notified: false,
      error: dash.permissionError,
    };
  }

  const pausedCampaignIds: string[] = [];
  if (opts?.autoPause) {
    for (const c of dash.campaigns) {
      if (
        c.effectiveStatus === "ACTIVE" &&
        ((c.spendInr >= 100 && c.chats === 0) ||
          (c.costPerChatInr !== null && c.costPerChatInr > 50))
      ) {
        const res = await toggleMetaCampaignStatus({
          campaignId: c.id,
          status: "PAUSED",
        });
        if (res.ok) pausedCampaignIds.push(c.id);
      }
    }
  }

  let notified = false;
  if (dash.guardrailAlerts.length > 0 || pausedCampaignIds.length > 0) {
    const ownerPhone =
      process.env.OWNER_WHATSAPP_NUMBER?.replace(/\D/g, "") || "919787608569";
    const lines = [
      "🚨 *YAGA Meta Ads Guardrail Alert*",
      ...dash.guardrailAlerts.map((a) => `• ${a}`),
      ...(pausedCampaignIds.length
        ? [`⏸ Auto-Paused ${pausedCampaignIds.length} wasteful campaign(s): ${pausedCampaignIds.join(", ")}`]
        : []),
      "Open Admin → 🎯 Meta Ads Control to review.",
    ];
    const waRes = await sendWhatsAppText(ownerPhone, lines.join("\n"), false).catch(
      () => ({ ok: false })
    );
    notified = Boolean(waRes.ok);
  }

  return {
    ok: true,
    alerts: dash.guardrailAlerts,
    pausedCampaignIds,
    notified,
  };
}
