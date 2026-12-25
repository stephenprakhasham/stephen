"use client";

import { useCallback, useEffect, useState } from "react";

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
  clicks: number;
  ctr: number;
  chats: number;
  costPerChatInr: number | null;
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
  campaigns: CampaignSummary[];
  placements: PlacementRow[];
  guardrailAlerts: string[];
}

export function MetaAdsControlPanel() {
  const [data, setData] = useState<AdsDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preset, setPreset] = useState<"product_boost" | "b2b_yagadiginexus">("product_boost");
  const [campaignName, setCampaignName] = useState("YAGA Safe Feed+Reels Offer");
  const [dailyBudgetInr, setDailyBudgetInr] = useState(250);
  const [headline, setHeadline] = useState("Order on WhatsApp +91 97876 08569");
  const [primaryText, setPrimaryText] = useState(
    "🔥 YAGA'S MART சிறப்பு சலுகை! 🎉\nBest Price · Direct Wholesale & Retail · 100% Cash on Delivery!\n📲 WhatsApp-ல் ஆர்டர் செய்யுங்கள்: +91 97876 08569"
  );
  const [imageUrl, setImageUrl] = useState("");
  const [adFiles, setAdFiles] = useState<File[]>([]);
  const [cardHeadlines, setCardHeadlines] = useState("");
  const [activateImmediately, setActivateImmediately] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchMsg, setLaunchMsg] = useState("");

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
      form.append("campaignName", campaignName);
      form.append("dailyBudgetInr", String(dailyBudgetInr));
      form.append("headline", headline);
      form.append("primaryText", primaryText);
      form.append("imageUrls", imageUrl);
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
        `✅ Safe ${json.format === "carousel" ? "Static Photo Carousel" : "Single Image"} Campaign Created (${activateImmediately ? "ACTIVE" : "PAUSED"}): ${json.campaignId}`
      );
      setAdFiles([]);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Launch failed");
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        className="card"
        style={{
          padding: "16px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "18px" }}>
            🎯 Meta Ads Control &amp; Safe 1-Click Launcher
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", opacity: 0.78 }}>
            Monitors spend, placement waste, and launches safe Feed + Reels WhatsApp campaigns with Audience Network permanently locked OFF.
          </p>
        </div>
        <button type="button" className="btn" disabled={loading} onClick={load}>
          {loading ? "Refreshing..." : "🔄 Refresh Live Ads"}
        </button>
      </div>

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
          <strong>🚨 Auto-Guardrail Alerts</strong>
          {data.guardrailAlerts.map((a, i) => (
            <div key={i}>• {a}</div>
          ))}
        </div>
      ) : null}

      {data?.ok ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px" }}>
          <div className="card" style={{ padding: "12px 14px" }}>
            <div style={{ fontSize: "11px", opacity: 0.7 }}>Ad Account</div>
            <div style={{ fontSize: "15px", fontWeight: 800 }}>{data.account.name}</div>
          </div>
          <div className="card" style={{ padding: "12px 14px" }}>
            <div style={{ fontSize: "11px", opacity: 0.7 }}>Total Account Spent</div>
            <div style={{ fontSize: "18px", fontWeight: 800 }}>₹{data.account.amountSpentInr.toFixed(2)}</div>
          </div>
          <div className="card" style={{ padding: "12px 14px" }}>
            <div style={{ fontSize: "11px", opacity: 0.7 }}>Spending Limit Remaining</div>
            <div style={{ fontSize: "18px", fontWeight: 800, color: (data.account.remainingLimitInr ?? 9999) < 1000 ? "#dc2626" : "#15803d" }}>
              {data.account.remainingLimitInr !== null ? `₹${data.account.remainingLimitInr.toFixed(2)}` : "No Cap"}
            </div>
          </div>
        </div>
      ) : null}

      {data?.placements?.length ? (
        <div className="card" style={{ padding: "14px 16px", display: "grid", gap: "8px" }}>
          <h3 style={{ margin: 0, fontSize: "15px" }}>Last 7 Days — Placement Breakdown</h3>
          {data.placements.map((p, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "10px",
                fontSize: "12px",
                padding: "6px 10px",
                borderRadius: "6px",
                background: p.isWasteful ? "#fef2f2" : "#f8fafc",
                color: p.isWasteful ? "#991b1b" : "inherit",
              }}
            >
              <span>
                <strong>{p.platform}</strong> · {p.position} {p.isWasteful ? "⚠️ Wasteful" : ""}
              </span>
              <span>
                ₹{p.spendInr.toFixed(2)} · {p.impressions} impr · {p.clicks} clicks ·{" "}
                <strong>{p.chats} chats</strong>{" "}
                {p.costPerChatInr !== null ? `(₹${p.costPerChatInr.toFixed(2)}/chat)` : ""}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {data?.campaigns?.length ? (
        <div className="card" style={{ padding: "14px 16px", display: "grid", gap: "8px" }}>
          <h3 style={{ margin: 0, fontSize: "15px" }}>Campaigns (Last 7 Days)</h3>
          {data.campaigns.slice(0, 10).map((c) => (
            <div
              key={c.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "10px",
                flexWrap: "wrap",
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid #e5e7eb",
                fontSize: "12px",
              }}
            >
              <div>
                <strong>{c.name}</strong>{" "}
                <span style={{ opacity: 0.7 }}>({c.effectiveStatus})</span>
                <div style={{ opacity: 0.78 }}>
                  Spend: ₹{c.spendInr.toFixed(2)} · Impr: {c.impressions} · Clicks: {c.clicks} · Chats: {c.chats}
                </div>
              </div>
              <button
                type="button"
                className="btn outline"
                style={{ padding: "5px 12px", fontSize: "12px" }}
                onClick={() => handleToggle(c.id, c.status === "ACTIVE" ? "PAUSED" : "ACTIVE")}
              >
                {c.status === "ACTIVE" ? "⏸ Pause" : "▶ Resume"}
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <form onSubmit={handleLaunch} className="card" style={{ padding: "16px", display: "grid", gap: "12px" }}>
        <h3 style={{ margin: 0, fontSize: "16px" }}>🚀 Launch Safe Feed + Reels WhatsApp Campaign</h3>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className={preset === "product_boost" ? "btn" : "btn outline"} onClick={() => applyPreset("product_boost")}>
            🛍️ Product / Wholesale Boost
          </button>
          <button type="button" className={preset === "b2b_yagadiginexus" ? "btn" : "btn outline"} onClick={() => applyPreset("b2b_yagadiginexus")}>
            🤖 YagaDigiNexus B2B (Men 23–48)
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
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
          {adFiles.length > 0 ? (
            <div style={{ fontSize: "12px", opacity: 0.8 }}>
              Selected {adFiles.length} image(s) → {adFiles.length >= 2 ? "Static Photo Carousel" : "Single Image"}
            </div>
          ) : null}
        </div>
        <textarea
          rows={2}
          value={imageUrl}
          onChange={(e) => setImageUrl(e.target.value)}
          placeholder="Or paste 1–10 Image URLs (one per line)"
          style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
        />
        <textarea
          rows={2}
          value={cardHeadlines}
          onChange={(e) => setCardHeadlines(e.target.value)}
          placeholder="Optional Carousel Card Headlines (one per line, e.g. RC Car Offer / Helicopter Offer)"
          style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
        />
        <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
          <input
            type="checkbox"
            checked={activateImmediately}
            onChange={(e) => setActivateImmediately(e.target.checked)}
          />
          Activate immediately (unchecked = create as PAUSED so you can review first)
        </label>
        {launchMsg ? <div style={{ color: "#15803d", fontSize: "13px", fontWeight: 600 }}>{launchMsg}</div> : null}
        <button type="submit" className="btn" disabled={launching}>
          {launching ? "Creating Safe Campaign..." : "🛡️ Create Safe Campaign (FB Feed + IG Feed + IG Reels Only)"}
        </button>
      </form>
    </div>
  );
}
