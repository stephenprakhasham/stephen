"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface CampaignSummary {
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

interface PlacementRow {
  platform: string;
  position: string;
  spendInr: number;
  impressions: number;
  clicks: number;
  chats: number;
  costPerChatInr: number | null;
  isWasteful: boolean;
}

interface DailyRow {
  date: string;
  spendInr: number;
  impressions: number;
  clicks: number;
  chats: number;
}

interface AdsSummary {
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

interface CatalogProduct {
  id: string;
  title: string;
  price?: number;
  imageUrl: string;
  category?: string;
}

interface CatalogReel {
  id: string;
  title: string;
  videoUrl: string;
  thumbnailUrl?: string;
  createdAt: string;
}

interface InsightCard {
  title: string;
  metric: string;
  reason: string;
  rootCause?: string;
  action: string;
}

interface DeepAnalysis {
  winners: InsightCard[];
  losers: InsightCard[];
  lowCostIdeas: Array<{ title: string; expectedImpact: string; howTo: string }>;
}

interface AdsDashboardData {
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
  summary?: AdsSummary;
  dailyTrend?: DailyRow[];
  campaigns: CampaignSummary[];
  placements: PlacementRow[];
  guardrailAlerts: string[];
  deepAnalysis?: DeepAnalysis;
  weeklyReportText?: string;
  catalog?: {
    products: CatalogProduct[];
    reels: CatalogReel[];
  };
}

export function MetaAdsControlPanel() {
  const [data, setData] = useState<AdsDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preset, setPreset] = useState<"product_boost" | "b2b_yagadiginexus">("product_boost");
  const [objectiveMode, setObjectiveMode] = useState<"leads" | "views">("leads");
  const [campaignName, setCampaignName] = useState("YAGA Safe Feed+Reels Offer");
  const [dailyBudgetInr, setDailyBudgetInr] = useState(250);
  const [headline, setHeadline] = useState("Order on WhatsApp +91 97876 08569");
  const [primaryText, setPrimaryText] = useState(
    "🔥 YAGA'S MART சிறப்பு சலுகை! 🎉\nBest Price · Direct Wholesale & Retail · 100% Cash on Delivery!\n📲 WhatsApp-ல் ஆர்டர் செய்யுங்கள்: +91 97876 08569"
  );
  const [imageUrl, setImageUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [adFiles, setAdFiles] = useState<File[]>([]);
  const [cardHeadlines, setCardHeadlines] = useState("");
  const [selectedProdIds, setSelectedProdIds] = useState<string[]>([]);
  const [activateImmediately, setActivateImmediately] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchMsg, setLaunchMsg] = useState("");
  const [guardrailMsg, setGuardrailMsg] = useState("");
  const [insightTab, setInsightTab] = useState<"all" | "winners" | "losers" | "ideas">("all");
  const [adsSection, setAdsSection] = useState<"overview" | "campaigns" | "analysis" | "launcher">("overview");
  const [simDailyBudget, setSimDailyBudget] = useState(300);
  const [simTargetCpr, setSimTargetCpr] = useState(20);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/social/ads", { cache: "no-store" });
      const json = (await res.json()) as AdsDashboardData & { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to load Meta Ads");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load Meta Ads");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function downloadCsvReport() {
    if (!data?.campaigns?.length) return;
    const headers = [
      "Campaign",
      "Status",
      "Objective",
      "Spend_INR",
      "Impressions",
      "Reach",
      "Frequency",
      "CPM_INR",
      "Clicks",
      "CTR_Pct",
      "Leads_Chats",
      "Cost_Per_Lead_INR",
      "Verdict",
    ];
    const rows = data.campaigns.map((c) => [
      `"${c.name.replace(/"/g, '""')}"`,
      c.effectiveStatus,
      c.objective,
      c.spendInr.toFixed(2),
      c.impressions,
      c.reach,
      c.frequency.toFixed(2),
      c.cpmInr.toFixed(2),
      c.clicks,
      c.ctr.toFixed(2),
      c.chats,
      c.costPerChatInr !== null ? c.costPerChatInr.toFixed(2) : "",
      `"${c.diagnosticVerdict.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `yaga-meta-ads-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function printExecutiveReport() {
    if (!data?.ok) return;
    const win = window.open("", "_blank", "width=980,height=780");
    if (!win) return;
    const s = data.summary;
    const rowsHtml = data.campaigns
      .filter((c) => c.spendInr > 0 || c.effectiveStatus === "ACTIVE")
      .map(
        (c) => `<tr>
          <td>${c.name}</td>
          <td>${c.effectiveStatus}</td>
          <td>₹${c.spendInr.toFixed(2)}</td>
          <td>${c.impressions.toLocaleString("en-IN")}</td>
          <td>${c.reach.toLocaleString("en-IN")}</td>
          <td>₹${c.cpmInr.toFixed(0)}</td>
          <td>${c.ctr.toFixed(2)}%</td>
          <td><strong>${c.chats}</strong></td>
          <td>${c.costPerChatInr !== null ? `₹${c.costPerChatInr.toFixed(2)}` : "—"}</td>
          <td>${c.diagnosticVerdict}</td>
        </tr>`
      )
      .join("");
    const plHtml = data.placements
      .map(
        (p) => `<tr>
          <td>${p.platform} · ${p.position}</td>
          <td>₹${p.spendInr.toFixed(2)}</td>
          <td>${p.impressions.toLocaleString("en-IN")}</td>
          <td>${p.clicks}</td>
          <td>${p.chats}</td>
          <td>${p.costPerChatInr !== null ? `₹${p.costPerChatInr.toFixed(2)}` : "—"}</td>
        </tr>`
      )
      .join("");
    const da = data.deepAnalysis;
    const winHtml = (da?.winners || []).map((w) => `<li><b>${w.title}</b> (${w.metric})<br/>Why Winning: ${w.reason}<br/><i>Action: ${w.action}</i></li>`).join("");
    const loseHtml = (da?.losers || []).map((l) => `<li><b>${l.title}</b> (${l.metric})<br/>Why Not Winning: ${l.reason}<br/><b>Root Cause:</b> ${l.rootCause || "—"}<br/><i>Fix: ${l.action}</i></li>`).join("");
    const ideaHtml = (da?.lowCostIdeas || []).map((id) => `<li><b>${id.title}</b> — <i>${id.expectedImpact}</i><br/>${id.howTo}</li>`).join("");
    win.document.write(`<!doctype html><html><head><title>YAGA Meta Ads Executive Report</title>
      <style>body{font-family:Arial,sans-serif;padding:28px;color:#0f172a}h1{margin:0 0 4px;font-size:22px}
      .sub{color:#64748b;font-size:13px;margin-bottom:18px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:20px}
      .kpi{border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px}.kpi small{color:#64748b;display:block;font-size:11px}
      .kpi b{font-size:18px}table{width:100%;border-collapse:collapse;margin:12px 0 22px;font-size:12px}
      th,td{border:1px solid #e2e8f0;padding:7px 8px;text-align:left}th{background:#f8fafc}li{margin-bottom:8px;font-size:12px}</style></head><body>
      <h1>YAGA Meta Ads — 7-Day Executive &amp; Root-Cause Report</h1>
      <div class="sub">Account: ${data.account.name} (${data.account.id}) · Generated ${new Date().toLocaleString("en-IN")}</div>
      <div class="grid">
        <div class="kpi"><small>7-Day Spend</small><b>₹${(s?.totalSpendInr || 0).toFixed(2)}</b></div>
        <div class="kpi"><small>Impressions / Reach</small><b>${(s?.totalImpressions || 0).toLocaleString("en-IN")} / ${(s?.totalReach || 0).toLocaleString("en-IN")}</b></div>
        <div class="kpi"><small>WhatsApp Leads (Chats)</small><b>${s?.totalChats || 0}</b></div>
        <div class="kpi"><small>Avg Cost / Lead</small><b>${s?.avgCostPerChatInr !== null && s?.avgCostPerChatInr !== undefined ? `₹${s.avgCostPerChatInr.toFixed(2)}` : "—"}</b></div>
      </div>
      <h3>Campaign Performance</h3>
      <table><thead><tr><th>Campaign</th><th>Status</th><th>Spend</th><th>Impr</th><th>Reach</th><th>CPM</th><th>CTR</th><th>Leads</th><th>Cost/Lead</th><th>Verdict</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <h3>Placement Breakdown</h3>
      <table><thead><tr><th>Placement</th><th>Spend</th><th>Impr</th><th>Clicks</th><th>Leads</th><th>Cost/Lead</th></tr></thead><tbody>${plHtml}</tbody></table>
      ${winHtml ? `<h3>Why It Is Winning (Good Performance Reasons)</h3><ul>${winHtml}</ul>` : ""}
      ${loseHtml ? `<h3>Why Not Winning &amp; Root Cause</h3><ul>${loseHtml}</ul>` : ""}
      ${ideaHtml ? `<h3>Low-Cost Ad Ideas &amp; Next Steps</h3><ul>${ideaHtml}</ul>` : ""}
      </body></html>`);
    win.document.close();
    win.print();
  }

  function applyPreset(next: "product_boost" | "b2b_yagadiginexus") {
    setPreset(next);
    if (next === "product_boost") {
      setCampaignName("YAGA Product Safe Feed+Reels");
      setHeadline("Order on WhatsApp +91 97876 08569");
      setPrimaryText(
        "🔥 YAGA'S MART சிறப்பு சலுகை! 🎉\nBest Price · Direct Wholesale & Retail · 100% Cash on Delivery!\n📲 WhatsApp-ல் ஆர்டர் செய்யுங்கள்: +91 97876 08569"
      );
    } else {
      setCampaignName("YagaDigiNexus B2B Safe Feed+Reels");
      setHeadline("Free 10-Min AI & WhatsApp Demo");
      setPrimaryText(
        "🚀 உங்க கடைக்கு 24/7 WhatsApp Sales Bot + Daily 6AM AI Reels — ₹499/மாதம் முதல்!\nஇலவச 10-Min Live Demo Book பண்ணுங்க 👇\n📲 WhatsApp: +91 97876 08569"
      );
    }
  }

  function toggleProductPick(prod: CatalogProduct) {
    const exists = selectedProdIds.includes(prod.id);
    const nextIds = exists
      ? selectedProdIds.filter((x) => x !== prod.id)
      : [...selectedProdIds, prod.id].slice(0, 10);
    setSelectedProdIds(nextIds);
    const allProds = data?.catalog?.products || [];
    const chosen = nextIds
      .map((id) => allProds.find((p) => p.id === id))
      .filter((p): p is CatalogProduct => Boolean(p));
    setImageUrl(chosen.map((p) => p.imageUrl).join("\n"));
    setCardHeadlines(
      chosen.map((p) => (p.price ? `${p.title} - ₹${p.price}` : p.title)).join("\n")
    );
    if (chosen.length) setVideoUrl("");
  }

  function pickReel(reel: CatalogReel) {
    setVideoUrl(reel.videoUrl);
    if (reel.thumbnailUrl) setImageUrl(reel.thumbnailUrl);
    setCampaignName(`YAGA Reel: ${reel.title.slice(0, 45)}`);
    setSelectedProdIds([]);
  }

  async function handleRunGuardrail(autoPause: boolean) {
    setGuardrailMsg("");
    setError("");
    try {
      const res = await fetch("/api/admin/social/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_guardrail", autoPause }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Guardrail check failed");
      setGuardrailMsg(
        `✅ Guardrail checked: ${json.alerts?.length || 0} alert(s), ${json.pausedCampaignIds?.length || 0} auto-paused, WhatsApp notified: ${json.notified ? "Yes" : "No alerts"}`
      );
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Guardrail check failed");
    }
  }

  async function handleToggle(campaignId: string, nextStatus: "ACTIVE" | "PAUSED") {
    setError("");
    try {
      const res = await fetch("/api/admin/social/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", campaignId, status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Status update failed");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Status update failed");
    }
  }

  async function handleLaunch(e: React.FormEvent) {
    e.preventDefault();
    setLaunching(true);
    setLaunchMsg("");
    setError("");
    try {
      const form = new FormData();
      form.append("action", "launch_preset");
      form.append("preset", preset);
      form.append("objectiveMode", objectiveMode);
      form.append("campaignName", campaignName);
      form.append("dailyBudgetInr", String(dailyBudgetInr));
      form.append("headline", headline);
      form.append("primaryText", primaryText);
      form.append("imageUrls", imageUrl);
      form.append("videoUrl", videoUrl);
      form.append("cardHeadlines", cardHeadlines);
      form.append("activateImmediately", String(activateImmediately));
      for (const f of adFiles.slice(0, 10)) {
        form.append("files", f);
      }
      const res = await fetch("/api/admin/social/ads", {
        method: "POST",
        body: form,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Launch failed");
      setLaunchMsg(
        `✅ Safe ${
          json.format === "video_reel"
            ? "Video Reel"
            : json.format === "carousel"
            ? "Static Photo Carousel"
            : "Single Image"
        } Campaign Created (${activateImmediately ? "ACTIVE" : "PAUSED"}): ${json.campaignId}`
      );
      setAdFiles([]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Launch failed");
    } finally {
      setLaunching(false);
    }
  }

  const previewUrls = useMemo(() => {
    return imageUrl
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((s) => /^https?:\/\//i.test(s));
  }, [imageUrl]);

  const previewFormat = videoUrl.trim()
    ? "Video Reel Ad"
    : previewUrls.length >= 2 || adFiles.length >= 2
    ? `Carousel (${Math.max(previewUrls.length, adFiles.length)} cards)`
    : "Single Image Ad";

  const maxDailySpend = Math.max(1, ...(data?.dailyTrend || []).map((d) => d.spendInr));
  const maxPlacementSpend = Math.max(1, ...(data?.placements || []).map((p) => p.spendInr));

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        className="card"
        style={{
          padding: "20px 22px",
          borderRadius: "18px",
          background: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 58%, #0f766e 100%)",
          color: "#fff",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "14px",
          flexWrap: "wrap",
          boxShadow: "0 14px 36px rgba(15,23,42,0.18)",
        }}
      >
        <div>
          <div style={{ fontSize: "11px", letterSpacing: "1.4px", textTransform: "uppercase", color: "#5eead4", fontWeight: 700, marginBottom: "4px" }}>
            YAGA AGENCY COMMAND CENTER
          </div>
          <h2 style={{ margin: 0, fontSize: "20px", color: "#fff" }}>
            🎯 Meta Ads Executive Control &amp; Safe Launcher
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", color: "rgba(255,255,255,0.8)" }}>
            7-Day Performance Dashboard, Root-Cause Diagnostics, PDF/CSV Reports &amp; Feed+Reels Safe Launcher.
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="btn outline" style={{ color: "#fff", borderColor: "rgba(255,255,255,0.3)" }} onClick={printExecutiveReport} disabled={!data?.ok}>
            🖨️ PDF Report
          </button>
          <button type="button" className="btn outline" style={{ color: "#fff", borderColor: "rgba(255,255,255,0.3)" }} onClick={downloadCsvReport} disabled={!data?.campaigns?.length}>
            📥 CSV
          </button>
          <button
            type="button"
            className="btn outline"
            style={{ color: "#fff", borderColor: "rgba(255,255,255,0.3)" }}
            onClick={() => {
              if (data?.weeklyReportText && navigator.clipboard) {
                navigator.clipboard.writeText(data.weeklyReportText);
                setGuardrailMsg("📋 Weekly Client Report copied to clipboard!");
              }
            }}
          >
            📋 Copy
          </button>
          <button type="button" className="btn outline" style={{ color: "#fff", borderColor: "rgba(255,255,255,0.3)" }} onClick={() => handleRunGuardrail(false)}>
            📲 WA Alert
          </button>
          <button type="button" className="btn" style={{ background: "#10b981", color: "#06281e", fontWeight: 800 }} disabled={loading} onClick={load}>
            {loading ? "Refreshing..." : "🔄 Refresh"}
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", padding: "6px", background: "#f1f5f9", borderRadius: "12px" }}>
        {(
          [
            ["overview", "📊 Overview & Charts"],
            ["campaigns", "📋 Campaign Report"],
            ["analysis", "🧠 Deep Analysis & ROI"],
            ["launcher", "🚀 Safe 1-Click Launcher"],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            className={adsSection === k ? "btn" : "btn outline"}
            style={{ borderRadius: "8px", fontSize: "12px", padding: "7px 14px" }}
            onClick={() => setAdsSection(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {guardrailMsg ? (
        <div className="card" style={{ padding: "10px 14px", background: "#ecfdf5", color: "#065f46", fontSize: "13px" }}>
          {guardrailMsg}
        </div>
      ) : null}

      {error ? (
        <div className="card" style={{ padding: "12px 16px", color: "#b91c1c", fontSize: "13px" }}>
          {error}
        </div>
      ) : null}

      {data?.permissionError ? (
        <div className="card" style={{ padding: "12px 16px", borderColor: "#f59e0b", background: "#fffbeb", fontSize: "13px" }}>
          <strong>Meta Ads Permission Notice:</strong> {data.permissionError}
        </div>
      ) : null}

      {data?.guardrailAlerts?.length ? (
        <div className="card" style={{ padding: "12px 16px", borderColor: "#ef4444", background: "#fef2f2", display: "grid", gap: "6px", fontSize: "13px", color: "#991b1b" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <strong>🚨 Auto-Guardrail Alerts</strong>
            <button type="button" className="btn outline" style={{ padding: "4px 10px", fontSize: "11px" }} onClick={() => handleRunGuardrail(true)}>
              ⏸ Auto-Pause Wasteful Ads
            </button>
          </div>
          {data.guardrailAlerts.map((a, i) => (
            <div key={i}>• {a}</div>
          ))}
        </div>
      ) : null}

      {adsSection === "overview" && data?.ok && data.summary ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: "10px" }}>
          {[
            ["7-Day Spend", `₹${data.summary.totalSpendInr.toFixed(2)}`],
            ["Impressions", data.summary.totalImpressions.toLocaleString("en-IN")],
            ["Reach", data.summary.totalReach.toLocaleString("en-IN")],
            ["Avg CPM", `₹${data.summary.avgCpmInr.toFixed(0)}`],
            ["Link Clicks / CTR", `${data.summary.totalClicks} (${data.summary.avgCtr.toFixed(2)}%)`],
            ["WhatsApp Leads", String(data.summary.totalChats)],
            [
              "Avg Cost / Lead",
              data.summary.avgCostPerChatInr !== null
                ? `₹${data.summary.avgCostPerChatInr.toFixed(2)}`
                : "—",
            ],
            [
              "Limit Remaining",
              data.account.remainingLimitInr !== null
                ? `₹${data.account.remainingLimitInr.toFixed(2)}`
                : "No Cap",
            ],
          ].map(([label, val]) => (
            <div key={label} className="card" style={{ padding: "10px 12px" }}>
              <div style={{ fontSize: "11px", opacity: 0.7 }}>{label}</div>
              <div style={{ fontSize: "17px", fontWeight: 800, marginTop: "2px" }}>{val}</div>
            </div>
          ))}
        </div>
      ) : null}

      {adsSection === "overview" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(290px, 1fr))", gap: "12px" }}>
        {data?.dailyTrend?.length ? (
          <div className="card" style={{ padding: "14px 16px", display: "grid", gap: "10px" }}>
            <h3 style={{ margin: 0, fontSize: "14px" }}>📈 7-Day Daily Spend &amp; Leads Trend</h3>
            <div style={{ display: "flex", alignItems: "flex-end", gap: "8px", height: "130px", paddingTop: "10px", borderBottom: "1px solid #e5e7eb" }}>
              {data.dailyTrend.map((d) => {
                const h = Math.max(8, Math.round((d.spendInr / maxDailySpend) * 95));
                return (
                  <div key={d.date} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "4px" }}>
                    <span style={{ fontSize: "10px", fontWeight: 700, color: "#15803d" }}>{d.chats > 0 ? `${d.chats}L` : ""}</span>
                    <div
                      title={`${d.date}: ₹${d.spendInr.toFixed(2)} | ${d.chats} leads`}
                      style={{
                        width: "100%",
                        maxWidth: "32px",
                        height: `${h}px`,
                        borderRadius: "6px 6px 0 0",
                        background: d.chats > 0 ? "#2563eb" : "#94a3b8",
                      }}
                    />
                    <span style={{ fontSize: "10px", opacity: 0.7 }}>{d.date.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {data?.placements?.length ? (
          <div className="card" style={{ padding: "14px 16px", display: "grid", gap: "8px" }}>
            <h3 style={{ margin: 0, fontSize: "14px" }}>📍 Placement Spend &amp; Efficiency (7 Days)</h3>
            {data.placements.map((p, i) => {
              const w = Math.max(6, Math.round((p.spendInr / maxPlacementSpend) * 100));
              return (
                <div key={i} style={{ display: "grid", gap: "3px", fontSize: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>
                      <strong>{p.platform}</strong> · {p.position} {p.isWasteful ? "⚠️" : ""}
                    </span>
                    <span>
                      ₹{p.spendInr.toFixed(2)} · <strong>{p.chats} leads</strong>{" "}
                      {p.costPerChatInr !== null ? `(₹${p.costPerChatInr.toFixed(0)})` : ""}
                    </span>
                  </div>
                  <div style={{ height: "7px", background: "#f1f5f9", borderRadius: "999px", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${w}%`,
                        height: "100%",
                        background: p.isWasteful ? "#ef4444" : "#16a34a",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
      ) : null}

      {adsSection === "campaigns" && data?.campaigns?.length ? (
        <div className="card" style={{ padding: "14px 16px", display: "grid", gap: "8px", overflowX: "auto" }}>
          <h3 style={{ margin: 0, fontSize: "15px" }}>📋 Detailed Campaign Performance Report (Last 7 Days)</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px", minWidth: "780px" }}>
            <thead>
              <tr style={{ background: "#f8fafc", textAlign: "left" }}>
                {["Campaign", "Status", "Spend", "Impr", "Reach", "Freq", "CPM", "CTR", "Leads", "Cost/Lead", "Diagnostic", "Action"].map((h) => (
                  <th key={h} style={{ padding: "8px 6px", borderBottom: "1px solid #e2e8f0" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.campaigns.slice(0, 12).map((c) => (
                <tr key={c.id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                  <td style={{ padding: "7px 6px", fontWeight: 600 }}>{c.name}</td>
                  <td style={{ padding: "7px 6px" }}>{c.effectiveStatus}</td>
                  <td style={{ padding: "7px 6px" }}>₹{c.spendInr.toFixed(2)}</td>
                  <td style={{ padding: "7px 6px" }}>{c.impressions.toLocaleString("en-IN")}</td>
                  <td style={{ padding: "7px 6px" }}>{c.reach.toLocaleString("en-IN")}</td>
                  <td style={{ padding: "7px 6px" }}>{c.frequency.toFixed(2)}</td>
                  <td style={{ padding: "7px 6px" }}>₹{c.cpmInr.toFixed(0)}</td>
                  <td style={{ padding: "7px 6px" }}>{c.ctr.toFixed(2)}%</td>
                  <td style={{ padding: "7px 6px", fontWeight: 700 }}>{c.chats}</td>
                  <td style={{ padding: "7px 6px" }}>{c.costPerChatInr !== null ? `₹${c.costPerChatInr.toFixed(2)}` : "—"}</td>
                  <td style={{ padding: "7px 6px" }}>{c.diagnosticVerdict}</td>
                  <td style={{ padding: "7px 6px" }}>
                    <button
                      type="button"
                      className="btn outline"
                      style={{ padding: "3px 8px", fontSize: "11px" }}
                      onClick={() => handleToggle(c.id, c.status === "ACTIVE" ? "PAUSED" : "ACTIVE")}
                    >
                      {c.status === "ACTIVE" ? "Pause" : "Resume"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {adsSection === "analysis" && data?.deepAnalysis ? (
        <div className="card" style={{ padding: "16px", display: "grid", gap: "14px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <h3 style={{ margin: 0, fontSize: "16px" }}>🧠 Interactive Deep Analysis: Why Winning / Root Cause / Low-Cost Ideas</h3>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {(
                [
                  ["all", "All Insights"],
                  ["winners", `✅ Why Winning (${data.deepAnalysis.winners.length})`],
                  ["losers", `🚨 Root Cause (${data.deepAnalysis.losers.length})`],
                  ["ideas", `💡 Low-Cost Ideas (${data.deepAnalysis.lowCostIdeas.length})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  className={insightTab === k ? "btn" : "btn outline"}
                  style={{ padding: "5px 10px", fontSize: "12px" }}
                  onClick={() => setInsightTab(k)}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div style={{ padding: "12px 14px", borderRadius: "10px", background: "#f8fafc", border: "1px solid #e2e8f0", display: "grid", gap: "8px" }}>
            <strong style={{ fontSize: "13px" }}>🎛️ Interactive ROI &amp; Low-Cost Simulator</strong>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px", fontSize: "12px" }}>
              <label style={{ display: "grid", gap: "4px" }}>
                Daily Budget: <strong>₹{simDailyBudget}/day</strong>
                <input type="range" min={150} max={2000} step={50} value={simDailyBudget} onChange={(e) => setSimDailyBudget(Number(e.target.value))} />
              </label>
              <label style={{ display: "grid", gap: "4px" }}>
                Target Cost / Lead (Safe Feed+Reels): <strong>₹{simTargetCpr}/lead</strong>
                <input type="range" min={10} max={60} step={2} value={simTargetCpr} onChange={(e) => setSimTargetCpr(Number(e.target.value))} />
              </label>
            </div>
            <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", fontSize: "13px" }}>
              <span>📅 Weekly Spend: <strong>₹{(simDailyBudget * 7).toLocaleString("en-IN")}</strong></span>
              <span>💬 Projected Weekly Leads: <strong>{Math.round((simDailyBudget * 7) / simTargetCpr)}</strong></span>
              <span>👁️ Est. Weekly Views (at ₹160 CPM): <strong>{Math.round(((simDailyBudget * 7) / 160) * 1000).toLocaleString("en-IN")}</strong></span>
            </div>
          </div>

          {(insightTab === "all" || insightTab === "winners") && data.deepAnalysis.winners.length > 0 ? (
            <div style={{ display: "grid", gap: "8px" }}>
              <strong style={{ fontSize: "13px", color: "#166534" }}>✅ Why It Is Winning (Good Performance Drivers)</strong>
              {data.deepAnalysis.winners.map((w, i) => (
                <div key={i} style={{ padding: "10px 12px", borderRadius: "8px", background: "#f0fdf4", borderLeft: "4px solid #16a34a", fontSize: "12px", display: "grid", gap: "4px" }}>
                  <div><strong>{w.title}</strong> · <span style={{ color: "#166534", fontWeight: 700 }}>{w.metric}</span></div>
                  <div><strong>Reason:</strong> {w.reason}</div>
                  <div><strong>Next Action:</strong> {w.action}</div>
                </div>
              ))}
            </div>
          ) : null}

          {(insightTab === "all" || insightTab === "losers") && data.deepAnalysis.losers.length > 0 ? (
            <div style={{ display: "grid", gap: "8px" }}>
              <strong style={{ fontSize: "13px", color: "#991b1b" }}>🚨 Why Not Winning &amp; Root Cause</strong>
              {data.deepAnalysis.losers.map((l, i) => (
                <div key={i} style={{ padding: "10px 12px", borderRadius: "8px", background: "#fef2f2", borderLeft: "4px solid #ef4444", fontSize: "12px", display: "grid", gap: "4px" }}>
                  <div><strong>{l.title}</strong> · <span style={{ color: "#991b1b", fontWeight: 700 }}>{l.metric}</span></div>
                  <div><strong>Issue:</strong> {l.reason}</div>
                  <div><strong>Root Cause:</strong> {l.rootCause}</div>
                  <div><strong>Fix:</strong> {l.action}</div>
                </div>
              ))}
            </div>
          ) : null}

          {(insightTab === "all" || insightTab === "ideas") ? (
            <div style={{ display: "grid", gap: "8px" }}>
              <strong style={{ fontSize: "13px", color: "#1d4ed8" }}>💡 Proven Low-Cost Ad Ideas</strong>
              {data.deepAnalysis.lowCostIdeas.map((id, i) => (
                <div key={i} style={{ padding: "10px 12px", borderRadius: "8px", background: "#eff6ff", borderLeft: "4px solid #2563eb", fontSize: "12px", display: "grid", gap: "3px" }}>
                  <div><strong>{id.title}</strong> · <span style={{ color: "#1d4ed8", fontWeight: 700 }}>{id.expectedImpact}</span></div>
                  <div>{id.howTo}</div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {adsSection === "launcher" ? (
      <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 1.4fr) minmax(260px, 340px)", gap: "16px", alignItems: "start" }}>
        <form onSubmit={handleLaunch} className="card" style={{ padding: "16px", display: "grid", gap: "12px" }}>
          <h3 style={{ margin: 0, fontSize: "16px" }}>🚀 Launch Safe Feed + Reels WhatsApp Campaign</h3>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" className={objectiveMode === "leads" ? "btn" : "btn outline"} onClick={() => setObjectiveMode("leads")}>
              💬 Objective: WhatsApp Leads
            </button>
            <button type="button" className={objectiveMode === "views" ? "btn" : "btn outline"} onClick={() => setObjectiveMode("views")}>
              👁️ Objective: Reel Views (ThruPlay)
            </button>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" className={preset === "product_boost" ? "btn" : "btn outline"} onClick={() => applyPreset("product_boost")}>
              🛍️ Product / Wholesale Boost
            </button>
            <button type="button" className={preset === "b2b_yagadiginexus" ? "btn" : "btn outline"} onClick={() => applyPreset("b2b_yagadiginexus")}>
              🤖 YagaDigiNexus B2B (Men 23–48)
            </button>
          </div>

          {data?.catalog?.products?.length ? (
            <div style={{ display: "grid", gap: "6px" }}>
              <label style={{ fontSize: "12px", fontWeight: 700 }}>
                📦 Quick Pick Hot Deals Products (tap 2–5 for instant Carousel):
              </label>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", maxHeight: "110px", overflowY: "auto" }}>
                {data.catalog.products.slice(0, 15).map((p) => {
                  const active = selectedProdIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={active ? "btn" : "btn outline"}
                      style={{ padding: "4px 9px", fontSize: "11px" }}
                      onClick={() => toggleProductPick(p)}
                    >
                      {active ? "✓ " : ""}{p.title.slice(0, 24)}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {data?.catalog?.reels?.length ? (
            <div style={{ display: "grid", gap: "6px" }}>
              <label style={{ fontSize: "12px", fontWeight: 700 }}>
                🎬 Or Pick a Rendered 6AM Reel (Video Ad):
              </label>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {data.catalog.reels.slice(0, 6).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={videoUrl === r.videoUrl ? "btn" : "btn outline"}
                    style={{ padding: "4px 9px", fontSize: "11px" }}
                    onClick={() => pickReel(r)}
                  >
                    🎬 {r.title.slice(0, 22)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "10px" }}>
            <input
              type="text"
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder="Campaign Name"
              style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
            />
            <input
              type="number"
              min={100}
              value={dailyBudgetInr}
              onChange={(e) => setDailyBudgetInr(Number(e.target.value || 200))}
              placeholder="Daily Budget (INR)"
              style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
            />
          </div>
          <input
            type="text"
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            placeholder="Headline"
            style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
          />
          <textarea
            rows={3}
            value={primaryText}
            onChange={(e) => setPrimaryText(e.target.value)}
            placeholder="Tamil + English Primary Text"
            style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
          />
          <div style={{ display: "grid", gap: "6px" }}>
            <label style={{ fontSize: "12px", fontWeight: 600 }}>
              Upload 1 Image (Single Ad) or 2–10 Images (Auto Static Photo Carousel)
            </label>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setAdFiles(Array.from(e.target.files || []).slice(0, 10))}
            />
          </div>
          <input
            type="url"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="Optional Video Reel MP4 URL (overrides images for Video Reel Ad)"
            style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
          />
          <textarea
            rows={2}
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
            placeholder="Image URLs (one per line)"
            style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
          />
          <textarea
            rows={2}
            value={cardHeadlines}
            onChange={(e) => setCardHeadlines(e.target.value)}
            placeholder="Optional Carousel Card Headlines (one per line)"
            style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
          />
          <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
            <input
              type="checkbox"
              checked={activateImmediately}
              onChange={(e) => setActivateImmediately(e.target.checked)}
            />
            Activate immediately (unchecked = create as PAUSED)
          </label>
          {launchMsg ? <div style={{ color: "#15803d", fontSize: "13px", fontWeight: 600 }}>{launchMsg}</div> : null}
          <button type="submit" className="btn" disabled={launching}>
            {launching ? "Creating Safe Campaign..." : `🛡️ Create ${previewFormat}`}
          </button>
        </form>

        <div className="card" style={{ padding: "14px", display: "grid", gap: "10px", background: "#0f172a", color: "#fff", borderRadius: "18px" }}>
          <div style={{ fontSize: "11px", opacity: 0.75, display: "flex", justifyContent: "space-between" }}>
            <span>📱 LIVE MOBILE AD PREVIEW</span>
            <span>{previewFormat}</span>
          </div>
          <div style={{ background: "#fff", color: "#0f172a", borderRadius: "12px", overflow: "hidden", display: "grid" }}>
            <div style={{ padding: "10px 12px", display: "flex", alignItems: "center", gap: "8px", borderBottom: "1px solid #f1f5f9" }}>
              <div style={{ width: "28px", height: "28px", borderRadius: "50%", background: "#f59e0b", display: "grid", placeItems: "center", fontWeight: 800, color: "#fff", fontSize: "12px" }}>Y</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: "12px" }}>Yaga Traders</div>
                <div style={{ fontSize: "10px", color: "#64748b" }}>Sponsored · Feed &amp; Reels</div>
              </div>
            </div>
            <div style={{ padding: "8px 12px", fontSize: "12px", whiteSpace: "pre-line", maxHeight: "88px", overflow: "hidden" }}>
              {primaryText}
            </div>
            <div style={{ background: "#e2e8f0", minHeight: "190px", display: "grid", placeItems: "center", position: "relative" }}>
              {previewUrls[0] ? (
                <img src={previewUrls[0]} alt="Ad preview" style={{ width: "100%", height: "210px", objectFit: "cover" }} />
              ) : (
                <span style={{ fontSize: "12px", color: "#475569", padding: "20px", textAlign: "center" }}>
                  {videoUrl ? "🎬 Video Reel Selected" : "Select products, Reel, or upload images"}
                </span>
              )}
              {videoUrl ? (
                <span style={{ position: "absolute", bottom: "8px", right: "8px", background: "rgba(0,0,0,0.75)", color: "#fff", padding: "3px 8px", borderRadius: "999px", fontSize: "10px" }}>
                  ▶ REEL VIDEO
                </span>
              ) : previewUrls.length >= 2 ? (
                <span style={{ position: "absolute", bottom: "8px", right: "8px", background: "rgba(0,0,0,0.75)", color: "#fff", padding: "3px 8px", borderRadius: "999px", fontSize: "10px" }}>
                  1 / {previewUrls.length} Carousel
                </span>
              ) : null}
            </div>
            <div style={{ padding: "10px 12px", background: "#f8fafc", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <div style={{ fontWeight: 700, fontSize: "12px", flex: 1 }}>{headline}</div>
              <span style={{ background: "#16a34a", color: "#fff", padding: "6px 10px", borderRadius: "6px", fontSize: "11px", fontWeight: 700, whiteSpace: "nowrap" }}>
                WhatsApp
              </span>
            </div>
          </div>
        </div>
      </div>
      ) : null}
    </div>
  );
}
