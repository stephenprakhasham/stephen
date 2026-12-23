"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface AnalyticsItem {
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

interface AnalyticsSummary {
  totalPosts: number;
  totalViews: number;
  totalReach: number;
  totalLikes: number;
  totalComments: number;
  totalShares: number;
  totalSaves: number;
  byPlatform: { instagram: number; facebook: number; youtube: number };
}

export function SocialAnalyticsPanel() {
  const [items, setItems] = useState<AnalyticsItem[]>([]);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [platform, setPlatform] = useState<"all" | "instagram" | "facebook" | "youtube">("all");
  const [sortBy, setSortBy] = useState<"recent" | "top">("top");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/social/analytics", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to load analytics");
      setItems(data.items || []);
      setSummary(data.summary || null);
      setNotes(Array.isArray(data.notes) ? data.notes : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load analytics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const filtered = items.filter((x) => (platform === "all" ? true : x.platform === platform));
    if (sortBy === "top") {
      return [...filtered].sort((a, b) => b.engagementScore - a.engagementScore);
    }
    return filtered;
  }, [items, platform, sortBy]);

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
            📊 Reel &amp; Post Performance Analytics
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", opacity: 0.78 }}>
            Live Views, Reach, Likes, Comments, Saves &amp; Shares across Instagram, Facebook &amp; YouTube Shorts.
          </p>
        </div>
        <button type="button" className="btn" disabled={loading} onClick={load}>
          {loading ? "Refreshing..." : "🔄 Refresh Analytics"}
        </button>
      </div>

      {summary ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: "10px",
          }}
        >
          {[
            ["Total Posts", summary.totalPosts],
            ["Total Views", summary.totalViews.toLocaleString("en-IN")],
            ["Total Likes", summary.totalLikes.toLocaleString("en-IN")],
            ["Comments", summary.totalComments.toLocaleString("en-IN")],
            ["Shares", summary.totalShares.toLocaleString("en-IN")],
            ["Saves", summary.totalSaves.toLocaleString("en-IN")],
          ].map(([label, val]) => (
            <div key={String(label)} className="card" style={{ padding: "12px 14px" }}>
              <div style={{ fontSize: "11px", opacity: 0.7 }}>{label}</div>
              <div style={{ fontSize: "20px", fontWeight: 800, marginTop: "2px" }}>{val}</div>
            </div>
          ))}
        </div>
      ) : null}

      <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          {(["all", "instagram", "facebook", "youtube"] as const).map((p) => (
            <button
              key={p}
              type="button"
              className={platform === p ? "btn" : "btn outline"}
              onClick={() => setPlatform(p)}
            >
              {p === "all"
                ? `All (${items.length})`
                : p === "instagram"
                ? `Instagram (${summary?.byPlatform.instagram || 0})`
                : p === "facebook"
                ? `Facebook (${summary?.byPlatform.facebook || 0})`
                : `YouTube (${summary?.byPlatform.youtube || 0})`}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: "8px" }}>
          <button
            type="button"
            className={sortBy === "top" ? "btn" : "btn outline"}
            onClick={() => setSortBy("top")}
          >
            🏆 Top Performing
          </button>
          <button
            type="button"
            className={sortBy === "recent" ? "btn" : "btn outline"}
            onClick={() => setSortBy("recent")}
          >
            🕒 Most Recent
          </button>
        </div>
      </div>

      {error ? (
        <div className="card" style={{ padding: "12px 16px", color: "#b91c1c", fontSize: "13px" }}>
          {error}
        </div>
      ) : null}

      {notes.length > 0 ? (
        <div className="card" style={{ padding: "10px 14px", background: "#fffbeb", borderColor: "#f59e0b", fontSize: "12px" }}>
          <strong>Notes:</strong> {notes.join(" | ")}
        </div>
      ) : null}

      {loading ? (
        <div className="card" style={{ padding: "24px", textAlign: "center" }}>
          Loading Instagram, Facebook &amp; YouTube metrics...
        </div>
      ) : visible.length === 0 ? (
        <div className="card" style={{ padding: "24px", textAlign: "center" }}>
          No posts found for this platform.
        </div>
      ) : (
        <div style={{ display: "grid", gap: "10px" }}>
          {visible.map((x) => (
            <div
              key={x.id}
              className="card"
              style={{
                padding: "12px 14px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <div style={{ flex: "1 1 320px", display: "grid", gap: "4px" }}>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", fontSize: "11px" }}>
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: "999px",
                      fontWeight: 700,
                      background:
                        x.platform === "instagram"
                          ? "#fdf2f8"
                          : x.platform === "facebook"
                          ? "#eff6ff"
                          : "#fef2f2",
                      color:
                        x.platform === "instagram"
                          ? "#be185d"
                          : x.platform === "facebook"
                          ? "#1d4ed8"
                          : "#dc2626",
                    }}
                  >
                    {x.platform.toUpperCase()} · {x.mediaType}
                  </span>
                  <strong>{x.accountName}</strong>
                  <span style={{ opacity: 0.65 }}>
                    {new Date(x.publishedAt).toLocaleDateString("en-IN")}
                  </span>
                </div>
                <div style={{ fontSize: "13px", fontWeight: 500 }}>{x.title}</div>
                {x.permalink ? (
                  <div>
                    <a href={x.permalink} target="_blank" rel="noreferrer" style={{ fontSize: "12px", fontWeight: 600 }}>
                      View Post / Reel ↗
                    </a>
                  </div>
                ) : null}
              </div>

              <div style={{ display: "flex", gap: "14px", fontSize: "12px", flexWrap: "wrap" }}>
                <div>👁️ <strong>{x.views !== null ? x.views.toLocaleString("en-IN") : "—"}</strong></div>
                <div>📢 <strong>{x.reach !== null ? x.reach.toLocaleString("en-IN") : "—"}</strong></div>
                <div>❤️ <strong>{x.likes.toLocaleString("en-IN")}</strong></div>
                <div>💬 <strong>{x.comments.toLocaleString("en-IN")}</strong></div>
                <div>🔁 <strong>{x.shares !== null ? x.shares.toLocaleString("en-IN") : "—"}</strong></div>
                <div>🔖 <strong>{x.saves !== null ? x.saves.toLocaleString("en-IN") : "—"}</strong></div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
