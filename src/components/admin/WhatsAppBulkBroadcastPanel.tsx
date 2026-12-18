"use client";

import { useCallback, useEffect, useState } from "react";

type BroadcastBucket = "active_24h" | "ctwa_72h_fep" | "reengage_expired";
type CampaignIntent = "hot_deals" | "wholesale" | "digital" | "jewellery" | "mobiles";

interface RecipientRow {
  waId: string;
  name: string;
  phone: string;
  lang: "ta" | "hi" | "en";
  bucket: BroadcastBucket;
  isBuyer: boolean;
  isCtwa: boolean;
  adSourceId?: string;
  adHeadline?: string;
  campaignIntent: CampaignIntent;
  leadTier: "hot" | "warm" | "cold";
  hoursSinceInbound: number;
  hoursRemaining72h?: number;
  costLabel: string;
}

interface BroadcastPreviewData {
  counts: {
    active24h: number;
    ctwa72hFep: number;
    reengageExpired: number;
    optedOutExcluded: number;
    filteredTotal: number;
  };
  adSources: Array<{ adSourceId: string; count: number; headline?: string }>;
  estimatedPaidTemplateCostInr: number;
  recipients: RecipientRow[];
}

interface CtwaTemplatesStatus {
  day2Configured: boolean;
  day3Configured: boolean;
  day2Template: string;
  day3Template: string;
  day2Lang: string;
  day3Lang: string;
}

interface ReminderSummary {
  ctwa72hNonBuyers?: number;
  dueCtwaTouch4Count?: number;
  dueCtwaTouch5Count?: number;
  dueCtwaTotalCount?: number;
}

interface BroadcastHistoryItem {
  broadcastId: string;
  timestamp: number;
  attempted: number;
  sent: number;
  failedCount: number;
  bucketStats?: {
    active24hSent?: number;
    ctwa72hFepSent?: number;
    reengageSent?: number;
  };
  estimatedPaidCostInr?: number;
}

const FREE_FORM_PRESETS = [
  {
    label: "🔥 Hot Deals Flash Drop",
    text: "வணக்கம் {{name}}! Yaga Mart-ல் இன்றைய லிமிடெட் ஸ்டாக் சலுகைகள் LIVE ஆகிவிட்டன 🎉 விலை & ஆர்டர் விவரம் பெற இங்கே ரிப்ளை செய்யுங்கள்: https://yagagroup.vercel.app/yaga-hot-deals",
    voice: "வணக்கம்! யாகா மார்ட்டில் இன்றைய சிறப்பு ஆஃபர் இப்போது லைவ் ஆகியுள்ளது. ஆர்டர் செய்ய உடனே மெசேஜ் பண்ணுங்க!",
  },
  {
    label: "🚀 YagaDigiNexus ₹499 Reel",
    text: "Hi {{name}}! Launch your business with our ₹499 AI Promo Reel + 24/7 Tamil/English WhatsApp Sales Bot 🚀 View live demo & pricing: https://yagagroup.vercel.app/digital-marketing",
    voice: "வணக்கம்! யாகா டிஜிநெக்ஸ் மூலம் நானூற்றி தொண்ணூற்று ஒன்பது ரூபாயில் உங்க பிசினஸுக்கு AI ரீல்ஸ் மற்றும் வாட்ஸ்அப் பாட் உடனே ஆரம்பிக்கலாம். டெமோ பார்க்க ரிப்ளை பண்ணுங்க!",
  },
  {
    label: "🏭 Wholesale Stock & MOQ",
    text: "Hi {{name}}! Fresh factory-rate Mobile Accessories stock arrived at Yaga Wholesale 📦 Same-day dispatch & GST billing: https://yagagroup.vercel.app/yagawholesale",
    voice: "வணக்கம் சார்! யாகா ஹோல்சேலில் புதிய மொபைல் ஆக்ஸசரீஸ் ஸ்டாக் வந்திருக்கு. ஹோல்சேல் பிரைஸ் லிஸ்ட் வேணும்னா ரிப்ளை பண்ணுங்க!",
  },
];

export function WhatsAppBulkBroadcastPanel() {
  const [selectedBuckets, setSelectedBuckets] = useState<BroadcastBucket[]>([
    "active_24h",
    "ctwa_72h_fep",
  ]);
  const [onlyNonBuyers, setOnlyNonBuyers] = useState(true);
  const [onlyCtwaLeads, setOnlyCtwaLeads] = useState(false);
  const [division, setDivision] = useState<CampaignIntent | "all">("all");
  const [leadTier, setLeadTier] = useState<"all" | "hot" | "warm" | "cold">("all");
  const [adSourceId, setAdSourceId] = useState("");
  const [search, setSearch] = useState("");
  const [maxRecipients, setMaxRecipients] = useState(100);

  const [freeFormText, setFreeFormText] = useState(FREE_FORM_PRESETS[0].text);
  const [imageUrl, setImageUrl] = useState("");
  const [voiceText, setVoiceText] = useState("");

  const [templateName, setTemplateName] = useState("");
  const [templateLanguage, setTemplateLanguage] = useState("en");
  const [templateParamsInput, setTemplateParamsInput] = useState("{{name}}, Today's Special Offer");
  const [templateVideoMediaId, setTemplateVideoMediaId] = useState("");
  const [templateCategory, setTemplateCategory] = useState<"marketing" | "utility">("marketing");

  const [preview, setPreview] = useState<BroadcastPreviewData | null>(null);
  const [ctwaTemplates, setCtwaTemplates] = useState<CtwaTemplatesStatus | null>(null);
  const [reminderSummary, setReminderSummary] = useState<ReminderSummary | null>(null);
  const [history, setHistory] = useState<BroadcastHistoryItem[]>([]);
  const [showTemplateGuide, setShowTemplateGuide] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [lastRunResults, setLastRunResults] = useState<
    Array<{ waId: string; name: string; bucket: string; mode: string; ok: boolean; error?: string }>
  >([]);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "preview_bulk_broadcast",
          buckets: selectedBuckets,
          onlyNonBuyers,
          onlyCtwaLeads,
          division,
          leadTier,
          adSourceId: adSourceId || undefined,
          search: search || undefined,
          maxRecipients,
          templateCategory,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setPreview(data.preview || null);
        setCtwaTemplates(data.ctwaTemplates || null);
        setReminderSummary(data.reminderPreview || null);
        setHistory(data.history || []);
        if (data.ctwaTemplates?.day2Template && !templateName) {
          setTemplateName(data.ctwaTemplates.day2Template);
          setTemplateLanguage(data.ctwaTemplates.day2Lang || "en");
        }
      } else {
        setStatusMsg(data.error || "Failed to load broadcast audience.");
      }
    } catch {
      setStatusMsg("Network error while loading 3-bucket audience.");
    } finally {
      setLoading(false);
    }
  }, [
    selectedBuckets,
    onlyNonBuyers,
    onlyCtwaLeads,
    division,
    leadTier,
    adSourceId,
    search,
    maxRecipients,
    templateCategory,
    templateName,
  ]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  function toggleBucket(bucket: BroadcastBucket) {
    setSelectedBuckets((prev) =>
      prev.includes(bucket) ? prev.filter((b) => b !== bucket) : [...prev, bucket]
    );
  }

  async function executeBroadcast(dryRun: boolean) {
    if (!preview || preview.recipients.length === 0) {
      setStatusMsg("No recipients match the current filters.");
      return;
    }
    if (
      !dryRun &&
      !window.confirm(
        `Send Hybrid WhatsApp Broadcast to ${preview.recipients.length} recipient(s)?\n` +
          `• 24h Free-form: ${preview.recipients.filter((r) => r.bucket === "active_24h").length}\n` +
          `• 72h CTWA ₹0 Template: ${preview.recipients.filter((r) => r.bucket === "ctwa_72h_fep").length}\n` +
          `• 72h+ Paid Template: ${preview.recipients.filter((r) => r.bucket === "reengage_expired").length} (Est. ₹${preview.estimatedPaidTemplateCostInr})`
      )
    ) {
      return;
    }

    setBusy(true);
    setStatusMsg("");
    try {
      const parsedParams = templateParamsInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "run_bulk_broadcast",
          buckets: selectedBuckets,
          onlyNonBuyers,
          onlyCtwaLeads,
          division,
          leadTier,
          adSourceId: adSourceId || undefined,
          search: search || undefined,
          maxRecipients,
          freeFormText,
          imageUrl: imageUrl.trim() || undefined,
          voiceText: voiceText.trim() || undefined,
          templateName: templateName.trim() || undefined,
          templateLanguage: templateLanguage.trim() || "en",
          templateBodyParams: parsedParams,
          templateVideoMediaId: templateVideoMediaId.trim() || undefined,
          templateCategory,
          dryRun,
        }),
      });
      const data = await res.json();
      if (!data.ok || !data.report) {
        setStatusMsg(data.error || "Broadcast failed.");
        return;
      }
      const rep = data.report;
      setLastRunResults(rep.results || []);
      setStatusMsg(
        `${rep.dryRun ? "[Dry-Run] " : ""}Broadcast complete: ${rep.sent}/${rep.attempted} sent ` +
          `(24h Free-Form: ${rep.bucketStats.active24hSent} · 72h CTWA ₹0: ${rep.bucketStats.ctwa72hFepSent} · ` +
          `Paid Re-engage: ${rep.bucketStats.reengageSent})` +
          `${rep.skippedNoTemplate ? ` · ${rep.skippedNoTemplate} skipped (need approved template)` : ""}` +
          `${rep.failedCount ? ` · ${rep.failedCount} failed` : ""}.`
      );
      if (!dryRun) {
        await loadPreview();
      }
    } catch {
      setStatusMsg("Network error during broadcast run.");
    } finally {
      setBusy(false);
    }
  }

  async function runCtwa72hDrip(dryRun: boolean) {
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "run_72h_ctwa",
          dryRun,
          day2TemplateOverride: templateName.trim() || undefined,
          day3TemplateOverride: ctwaTemplates?.day3Template || templateName.trim() || undefined,
          languageCode: templateLanguage.trim() || "en",
        }),
      });
      const data = await res.json();
      if (!data.ok || !data.report) {
        setStatusMsg(data.error || "72h CTWA Drip failed.");
        return;
      }
      const rep = data.report;
      setStatusMsg(
        `${rep.dryRun ? "[Dry-Run] " : ""}72h CTWA ₹0 Drip: ${rep.sent}/${rep.attempted} sent ` +
          `(Day 2 @ 36h: ${rep.touchCounts?.[4] || 0}, Day 3 @ 60h: ${rep.touchCounts?.[5] || 0})` +
          `${rep.skippedMissingTemplate ? ` · ${rep.skippedMissingTemplate} waiting on WHATSAPP_CTWA_TEMPLATE_DAY2/3 env` : ""}.`
      );
      if (!dryRun) await loadPreview();
    } catch {
      setStatusMsg("Network error running 72h CTWA drip.");
    } finally {
      setBusy(false);
    }
  }

  const counts = preview?.counts;
  const cardStyle: React.CSSProperties = {
    padding: "14px",
    background: "var(--card, #fff)",
    border: "1px solid var(--line, #e5e7eb)",
    borderRadius: "10px",
    display: "grid",
    gap: "10px",
  };

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {/* Meta 3-Bucket Rules Banner */}
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <div>
            <strong style={{ fontSize: "15px" }}>
              📢 Smart Hybrid Bulk Broadcast (0–24h Service · 24–72h Meta Ad FEP · 72h+ Re-Engage)
            </strong>
            <div style={{ fontSize: "12.5px", color: "#4b5563", marginTop: "2px" }}>
              Meta never sees error <code>#131047</code>: 0–24h contacts get Free-Form Text/Photo/Tamil Voice (1,000/mo Free Tier, then ₹0.115/msg); 24–72h Ad Leads get Approved Template at ₹0.
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn outline"
              onClick={() => setShowTemplateGuide((v) => !v)}
            >
              {showTemplateGuide ? "Hide Template Guide" : "📋 Meta 72h Template Guide"}
            </button>
            <button type="button" className="btn outline" disabled={busy || loading} onClick={loadPreview}>
              {loading ? "Refreshing..." : "🔄 Refresh Audience"}
            </button>
          </div>
        </div>

        {/* 3 Clickable Bucket Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: "10px" }}>
          <button
            type="button"
            onClick={() => toggleBucket("active_24h")}
            style={{
              textAlign: "left",
              padding: "12px",
              borderRadius: "10px",
              border: selectedBuckets.includes("active_24h") ? "2px solid #16a34a" : "1px solid #d1d5db",
              background: selectedBuckets.includes("active_24h") ? "#f0fdf4" : "#fff",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ color: "#166534", fontSize: "13.5px" }}>🟢 Bucket 1: 0–24h Active</strong>
              <span style={{ fontWeight: 700, fontSize: "18px", color: "#15803d" }}>
                {counts?.active24h ?? "—"}
              </span>
            </div>
            <div style={{ fontSize: "12px", color: "#374151", marginTop: "4px" }}>
              Replied ≤ 23.5h ago (incl. 72h+ leads who replied!). Supports Free-Form + Image + Voice Note. <strong>1,000/mo ₹0</strong>, then ₹0.115.
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleBucket("ctwa_72h_fep")}
            style={{
              textAlign: "left",
              padding: "12px",
              borderRadius: "10px",
              border: selectedBuckets.includes("ctwa_72h_fep") ? "2px solid #2563eb" : "1px solid #d1d5db",
              background: selectedBuckets.includes("ctwa_72h_fep") ? "#eff6ff" : "#fff",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ color: "#1d4ed8", fontSize: "13.5px" }}>🔵 Bucket 2: 24–72h Ad FEP</strong>
              <span style={{ fontWeight: 700, fontSize: "18px", color: "#1d4ed8" }}>
                {counts?.ctwa72hFep ?? "—"}
              </span>
            </div>
            <div style={{ fontSize: "12px", color: "#374151", marginTop: "4px" }}>
              FB/IG Click-to-WhatsApp Ad leads inside 72h window. Sent via Approved Template at <strong>₹0 (Unlimited FEP)</strong>!
            </div>
          </button>

          <button
            type="button"
            onClick={() => toggleBucket("reengage_expired")}
            style={{
              textAlign: "left",
              padding: "12px",
              borderRadius: "10px",
              border: selectedBuckets.includes("reengage_expired") ? "2px solid #d97706" : "1px solid #d1d5db",
              background: selectedBuckets.includes("reengage_expired") ? "#fffbeb" : "#fff",
              cursor: "pointer",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ color: "#b45309", fontSize: "13.5px" }}>🟡 Bucket 3: 72h+ Expired</strong>
              <span style={{ fontWeight: 700, fontSize: "18px", color: "#b45309" }}>
                {counts?.reengageExpired ?? "—"}
              </span>
            </div>
            <div style={{ fontSize: "12px", color: "#374151", marginTop: "4px" }}>
              Past 24h &amp; 72h windows. Requires Paid Template (~₹0.863 Marketing / ₹0.115 Utility). Replies move to Bucket 1!
            </div>
          </button>
        </div>

        {/* Auto 72h CTWA Drip Quick Bar */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
            padding: "10px 12px",
            borderRadius: "8px",
            background: "#f8fafc",
            border: "1px solid #e2e8f0",
            fontSize: "12.5px",
          }}
        >
          <div>
            <strong>⚡ Auto 72h CTWA Drip (Hourly Cron):</strong>{" "}
            {reminderSummary?.ctwa72hNonBuyers ?? 0} in 24–72h Ad window · Due Now:{" "}
            <strong>{reminderSummary?.dueCtwaTotalCount ?? 0}</strong> (Day 2 @ 36h:{" "}
            {reminderSummary?.dueCtwaTouch4Count ?? 0} · Day 3 @ 60h:{" "}
            {reminderSummary?.dueCtwaTouch5Count ?? 0}) ·{" "}
            <span style={{ color: ctwaTemplates?.day2Configured ? "#15803d" : "#b45309", fontWeight: 600 }}>
              {ctwaTemplates?.day2Configured
                ? `Templates Active (${ctwaTemplates.day2Template})`
                : "Set WHATSAPP_CTWA_TEMPLATE_DAY2 / DAY3 env after Meta approval"}
            </span>
          </div>
          <div style={{ display: "flex", gap: "6px" }}>
            <button type="button" className="btn outline" disabled={busy} onClick={() => runCtwa72hDrip(true)}>
              Dry-Run 72h Drip
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => runCtwa72hDrip(false)}>
              Run Due 72h CTWA Now ({reminderSummary?.dueCtwaTotalCount ?? 0})
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Meta Template Guide */}
      {showTemplateGuide && (
        <div style={{ ...cardStyle, background: "#fefce8", borderColor: "#fde047" }}>
          <strong style={{ fontSize: "14px", color: "#854d0e" }}>
            📋 One-Time Meta Business Manager Templates (Copy-Paste Setup — ₹0 in 72h CTWA Window)
          </strong>
          <div style={{ fontSize: "12.5px", color: "#422006", display: "grid", gap: "8px" }}>
            <div>
              <strong>1. <code>yaga_ctwa_day2_showcase</code> (Header: None or Video · Category: Utility/Marketing):</strong>
              <br />
              <code>
                {"வணக்கம் {{1}}! நேற்று நீங்கள் பார்த்த {{2}} இப்போது சிறப்பு விலையில் தயாராக உள்ளது. ஆர்டர் & டெலிவரி விவரங்களுக்கு: {{3}}"}
              </code>
              <br />
              Quick Reply Buttons: <code>Order Now</code> · <code>Talk to Team</code>
            </div>
            <div>
              <strong>2. <code>yaga_ctwa_day3_final_offer</code> (Category: Marketing — ₹0 inside 72h CTWA FEP):</strong>
              <br />
              <code>
                {"Hi {{1}}! Final hours for your 72h Meta Ad special: {{2}}. Claim before offer ends: {{3}}"}
              </code>
            </div>
            <div>
              Add approved names in Vercel Env: <code>WHATSAPP_CTWA_TEMPLATE_DAY2=yaga_ctwa_day2_showcase</code> &amp;{" "}
              <code>WHATSAPP_CTWA_TEMPLATE_DAY3=yaga_ctwa_day3_final_offer</code>.
            </div>
          </div>
        </div>
      )}

      {/* Filters */}
      <div style={cardStyle}>
        <strong style={{ fontSize: "14px" }}>🎯 Audience Filters</strong>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center", fontSize: "13px" }}>
          <label style={{ display: "flex", gap: "5px", alignItems: "center" }}>
            <input type="checkbox" checked={onlyNonBuyers} onChange={(e) => setOnlyNonBuyers(e.target.checked)} />
            Only Non-Buyers
          </label>
          <label style={{ display: "flex", gap: "5px", alignItems: "center" }}>
            <input type="checkbox" checked={onlyCtwaLeads} onChange={(e) => setOnlyCtwaLeads(e.target.checked)} />
            Only Meta Ad (CTWA) Leads
          </label>
          <select
            value={division}
            onChange={(e) => setDivision(e.target.value as CampaignIntent | "all")}
            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
          >
            <option value="all">All Divisions</option>
            <option value="hot_deals">Yaga Hot Deals</option>
            <option value="digital">YagaDigiNexus (Agency)</option>
            <option value="wholesale">Yaga Wholesale</option>
            <option value="jewellery">Yaga Jewellery</option>
            <option value="mobiles">Mobiles &amp; Accessories</option>
          </select>
          <select
            value={leadTier}
            onChange={(e) => setLeadTier(e.target.value as "all" | "hot" | "warm" | "cold")}
            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
          >
            <option value="all">All Lead Tiers</option>
            <option value="hot">🔥 Hot Leads</option>
            <option value="warm">🌤️ Warm Leads</option>
            <option value="cold">❄️ Cold Leads</option>
          </select>
          {(preview?.adSources.length || 0) > 0 && (
            <select
              value={adSourceId}
              onChange={(e) => setAdSourceId(e.target.value)}
              style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
            >
              <option value="">All Meta Ads</option>
              {preview?.adSources.map((src) => (
                <option key={src.adSourceId} value={src.adSourceId}>
                  Ad {src.adSourceId.slice(-8)} ({src.count}) {src.headline ? `— ${src.headline.slice(0, 24)}` : ""}
                </option>
              ))}
            </select>
          )}
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or phone..."
            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db", minWidth: "160px" }}
          />
          <select
            value={maxRecipients}
            onChange={(e) => setMaxRecipients(Number(e.target.value))}
            style={{ padding: "6px 8px", borderRadius: "6px", border: "1px solid #d1d5db" }}
          >
            <option value={25}>Max 25</option>
            <option value={50}>Max 50</option>
            <option value={100}>Max 100</option>
            <option value={250}>Max 250</option>
          </select>
        </div>
      </div>

      {/* Dual Composer */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "14px" }}>
        {/* Left: Bucket 1 Free-form Composer */}
        <div style={cardStyle}>
          <strong style={{ fontSize: "14px", color: "#166534" }}>
            🟢 Bucket 1 Message (0–24h Active Responders — Free-Form + Voice)
          </strong>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {FREE_FORM_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className="btn outline"
                style={{ fontSize: "11.5px", padding: "4px 8px" }}
                onClick={() => {
                  setFreeFormText(p.text);
                  setVoiceText(p.voice);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <textarea
            rows={4}
            value={freeFormText}
            onChange={(e) => setFreeFormText(e.target.value)}
            placeholder="Type free-form Tamil/English message (supports {{name}}). STOP footer auto-appended."
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "13px" }}
          />
          <input
            type="url"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="Optional Image URL (https://...jpg/.png)"
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
          />
          <textarea
            rows={2}
            value={voiceText}
            onChange={(e) => setVoiceText(e.target.value)}
            placeholder="Optional Tamil Voice Note script (synthesized once as playable MP3 for Bucket 1)"
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
          />
        </div>

        {/* Right: Bucket 2 & 3 Template Composer */}
        <div style={cardStyle}>
          <strong style={{ fontSize: "14px", color: "#1d4ed8" }}>
            🔵🟡 Bucket 2 &amp; 3 Template (&gt;24h Contacts — Required to Prevent #131047)
          </strong>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "8px" }}>
            <input
              type="text"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="Meta Template Name (e.g. yaga_ctwa_day2_showcase)"
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            />
            <input
              type="text"
              value={templateLanguage}
              onChange={(e) => setTemplateLanguage(e.target.value)}
              placeholder="Lang (en / ta)"
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            />
          </div>
          <input
            type="text"
            value={templateParamsInput}
            onChange={(e) => setTemplateParamsInput(e.target.value)}
            placeholder="Comma-separated params ({{1}}, {{2}}... e.g. {{name}}, Diwali Special Combo)"
            style={{ width: "100%", padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
          />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
            <input
              type="text"
              value={templateVideoMediaId}
              onChange={(e) => setTemplateVideoMediaId(e.target.value)}
              placeholder="Optional Video Media ID (VIDEO header)"
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            />
            <select
              value={templateCategory}
              onChange={(e) => setTemplateCategory(e.target.value as "marketing" | "utility")}
              style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db", fontSize: "12.5px" }}
            >
              <option value="marketing">Marketing (~₹0.863 if 72h+)</option>
              <option value="utility">Utility (~₹0.115 if 72h+)</option>
            </select>
          </div>
          <div style={{ fontSize: "12px", color: "#4b5563" }}>
            Note: Contacts inside <strong>24h–72h CTWA FEP</strong> pay <strong>₹0</strong> even for Marketing templates. Only contacts in <strong>Bucket 3 (72h+ Expired)</strong> incur template fees.
          </div>
        </div>
      </div>

      {/* Launch Bar */}
      <div style={cardStyle}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div style={{ fontSize: "13px" }}>
            <strong>Matched Recipients: {counts?.filteredTotal ?? 0}</strong> · Opted-Out Excluded:{" "}
            {counts?.optedOutExcluded ?? 0} · Est. Paid Template Cost (Bucket 3 only):{" "}
            <strong>₹{preview?.estimatedPaidTemplateCostInr ?? 0}</strong>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn outline"
              disabled={busy || !preview?.recipients.length}
              onClick={() => executeBroadcast(true)}
            >
              🧪 Dry-Run Test ({preview?.recipients.length ?? 0})
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || !preview?.recipients.length}
              onClick={() => executeBroadcast(false)}
            >
              🚀 Send Hybrid Broadcast ({preview?.recipients.length ?? 0})
            </button>
          </div>
        </div>

        {statusMsg && (
          <div style={{ padding: "10px 12px", borderRadius: "8px", background: "#f3f4f6", fontSize: "13px", fontWeight: 500 }}>
            {statusMsg}
          </div>
        )}

        {lastRunResults.length > 0 && (
          <div style={{ maxHeight: "180px", overflowY: "auto", fontSize: "12px", borderTop: "1px solid #e5e7eb", paddingTop: "8px" }}>
            {lastRunResults.slice(0, 30).map((r, i) => (
              <div key={`${r.waId}_${i}`} style={{ display: "flex", justifyContent: "space-between", padding: "3px 0" }}>
                <span>
                  {r.ok ? "✅" : "❌"} {r.name} ({r.waId}) · <code>{r.mode}</code>
                </span>
                <span style={{ color: r.ok ? "#15803d" : "#b91c1c" }}>{r.ok ? "Sent" : r.error}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Matched Audience Table */}
      <div style={cardStyle}>
        <strong style={{ fontSize: "14px" }}>
          👥 Preview Recipients ({preview?.recipients.length ?? 0})
        </strong>
        <div style={{ overflowX: "auto", maxHeight: "280px", overflowY: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #e5e7eb", color: "#6b7280" }}>
                <th style={{ padding: "6px" }}>Contact</th>
                <th style={{ padding: "6px" }}>Window Bucket</th>
                <th style={{ padding: "6px" }}>Division / Tier</th>
                <th style={{ padding: "6px" }}>Ad Source</th>
                <th style={{ padding: "6px" }}>Meta Cost</th>
              </tr>
            </thead>
            <tbody>
              {(preview?.recipients || []).map((r) => (
                <tr key={r.waId} style={{ borderBottom: "1px solid #f3f4f6" }}>
                  <td style={{ padding: "6px" }}>
                    <strong>{r.name}</strong>
                    <div style={{ fontSize: "11px", color: "#6b7280" }}>
                      {r.waId} · {r.hoursSinceInbound}h ago {r.isBuyer ? "· 🛒 Buyer" : ""}
                    </div>
                  </td>
                  <td style={{ padding: "6px" }}>
                    <span
                      style={{
                        padding: "2px 7px",
                        borderRadius: "999px",
                        fontSize: "11px",
                        fontWeight: 600,
                        background:
                          r.bucket === "active_24h"
                            ? "#dcfce7"
                            : r.bucket === "ctwa_72h_fep"
                              ? "#dbeafe"
                              : "#fef3c7",
                        color:
                          r.bucket === "active_24h"
                            ? "#166534"
                            : r.bucket === "ctwa_72h_fep"
                              ? "#1d4ed8"
                              : "#92400e",
                      }}
                    >
                      {r.bucket === "active_24h"
                        ? "0–24h Free-form"
                        : r.bucket === "ctwa_72h_fep"
                          ? `24–72h Ad (${r.hoursRemaining72h ?? 0}h left)`
                          : "72h+ Expired"}
                    </span>
                  </td>
                  <td style={{ padding: "6px" }}>
                    {r.campaignIntent} · {r.leadTier.toUpperCase()}
                  </td>
                  <td style={{ padding: "6px", fontSize: "11.5px" }}>
                    {r.isCtwa ? r.adHeadline || r.adSourceId || "Meta CTWA Ad" : "Organic / Bot"}
                  </td>
                  <td style={{ padding: "6px", fontSize: "11.5px", color: "#374151" }}>{r.costLabel}</td>
                </tr>
              ))}
              {!loading && !(preview?.recipients.length) && (
                <tr>
                  <td colSpan={5} style={{ padding: "12px", textAlign: "center", color: "#6b7280" }}>
                    No recipients match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Broadcast Logs */}
      {history.length > 0 && (
        <div style={cardStyle}>
          <strong style={{ fontSize: "14px" }}>📊 Recent Broadcast History</strong>
          <div style={{ display: "grid", gap: "6px", fontSize: "12.5px" }}>
            {history.map((h) => (
              <div
                key={h.broadcastId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "8px",
                  padding: "6px 8px",
                  background: "#f9fafb",
                  borderRadius: "6px",
                }}
              >
                <span>
                  {new Date(h.timestamp).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} —{" "}
                  <strong>{h.sent}/{h.attempted}</strong> sent (24h: {h.bucketStats?.active24hSent ?? 0} · 72h CTWA:{" "}
                  {h.bucketStats?.ctwa72hFepSent ?? 0} · Paid: {h.bucketStats?.reengageSent ?? 0})
                </span>
                <span>Est. Paid Cost: ₹{h.estimatedPaidCostInr ?? 0}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
