"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface SocialCommentItem {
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
  text: string;
  createdAt: string;
  replied: boolean;
  replyText?: string;
  repliedAt?: string;
  isLead: boolean;
  source: "webhook" | "graph_sync";
}

interface CommentsStats {
  total: number;
  instagram: number;
  facebook: number;
  unreplied: number;
  leads: number;
}

export function SocialCommentsPanel() {
  const [comments, setComments] = useState<SocialCommentItem[]>([]);
  const [stats, setStats] = useState<CommentsStats>({
    total: 0,
    instagram: 0,
    facebook: 0,
    unreplied: 0,
    leads: 0,
  });
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<"all" | "instagram" | "facebook" | "unreplied" | "leads">(
    "all"
  );
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);

  const loadComments = useCallback(async (forceSync = false) => {
    if (forceSync) setSyncing(true);
    else setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/admin/social/comments${forceSync ? "?sync=1" : ""}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Failed to fetch comments");
      }
      setComments(data.comments || []);
      if (data.stats) setStats(data.stats);
      setSyncErrors(Array.isArray(data.syncErrors) ? data.syncErrors : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load comments");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    loadComments(false);
  }, [loadComments]);

  const filtered = useMemo(() => {
    return comments.filter((c) => {
      if (filter === "instagram") return c.platform === "instagram";
      if (filter === "facebook") return c.platform === "facebook";
      if (filter === "unreplied") return !c.replied;
      if (filter === "leads") return c.isLead;
      return true;
    });
  }, [comments, filter]);

  async function handleSendReply(c: SocialCommentItem) {
    const msg = (replyDrafts[c.id] || "").trim();
    if (!msg) return;
    setSendingId(c.id);
    setError("");
    try {
      const res = await fetch("/api/admin/social/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: c.platform,
          commentId: c.commentId,
          accountId: c.accountId,
          message: msg,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Reply failed");
      }
      setComments((prev) =>
        prev.map((item) =>
          item.id === c.id
            ? {
                ...item,
                replied: true,
                replyText: msg,
                repliedAt: new Date().toISOString(),
              }
            : item
        )
      );
      setReplyDrafts((prev) => ({ ...prev, [c.id]: "" }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reply failed");
    } finally {
      setSendingId(null);
    }
  }

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        className="card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          padding: "16px",
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: "18px" }}>
            💬 Instagram &amp; Facebook Comments Inbox
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", opacity: 0.78 }}>
            Total: <strong>{stats.total}</strong> · Instagram:{" "}
            <strong>{stats.instagram}</strong> · Facebook:{" "}
            <strong>{stats.facebook}</strong> · Unreplied:{" "}
            <strong>{stats.unreplied}</strong> · 🔥 Hot Leads:{" "}
            <strong>{stats.leads}</strong>
          </p>
        </div>
        <button
          type="button"
          className="btn"
          disabled={syncing}
          onClick={() => loadComments(true)}
        >
          {syncing ? "Syncing..." : "🔄 Sync Live Comments"}
        </button>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {(
          [
            ["all", `All (${stats.total})`],
            ["instagram", `Instagram (${stats.instagram})`],
            ["facebook", `Facebook (${stats.facebook})`],
            ["unreplied", `Unreplied (${stats.unreplied})`],
            ["leads", `🔥 Hot Leads (${stats.leads})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={filter === key ? "btn" : "btn outline"}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {error ? (
        <div
          className="card"
          style={{
            padding: "12px 16px",
            borderColor: "#ef4444",
            color: "#b91c1c",
            fontSize: "13px",
          }}
        >
          {error}
        </div>
      ) : null}

      {syncErrors.length > 0 ? (
        <div
          className="card"
          style={{
            padding: "10px 14px",
            borderColor: "#f59e0b",
            fontSize: "12px",
          }}
        >
          <strong>Partial Sync Notes:</strong> {syncErrors.join(" | ")}
        </div>
      ) : null}

      {loading ? (
        <div className="card" style={{ padding: "24px", textAlign: "center" }}>
          Loading Instagram &amp; Facebook comments...
        </div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ padding: "24px", textAlign: "center" }}>
          No comments found for this filter. Click{" "}
          <strong>Sync Live Comments</strong> to pull the latest posts and comments.
        </div>
      ) : (
        <div style={{ display: "grid", gap: "12px" }}>
          {filtered.map((c) => (
            <div
              key={c.id}
              className="card"
              style={{ padding: "14px 16px", display: "grid", gap: "10px" }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span
                    style={{
                      padding: "2px 8px",
                      borderRadius: "999px",
                      fontSize: "11px",
                      fontWeight: 700,
                      background:
                        c.platform === "instagram" ? "#fdf2f8" : "#eff6ff",
                      color: c.platform === "instagram" ? "#be185d" : "#1d4ed8",
                      border: "1px solid currentColor",
                    }}
                  >
                    {c.platform === "instagram" ? "INSTAGRAM" : "FACEBOOK"}
                  </span>
                  <strong>{c.authorName}</strong>
                  <span style={{ fontSize: "12px", opacity: 0.7 }}>
                    on {c.accountName || c.accountId}
                  </span>
                  {c.isLead ? (
                    <span
                      style={{
                        padding: "2px 8px",
                        borderRadius: "999px",
                        fontSize: "11px",
                        fontWeight: 700,
                        background: "#fef3c7",
                        color: "#b45309",
                      }}
                    >
                      🔥 Buying Lead
                    </span>
                  ) : null}
                  {c.replied ? (
                    <span
                      style={{
                        padding: "2px 8px",
                        borderRadius: "999px",
                        fontSize: "11px",
                        fontWeight: 700,
                        background: "#dcfce7",
                        color: "#15803d",
                      }}
                    >
                      ✓ Replied
                    </span>
                  ) : null}
                </div>
                <span style={{ fontSize: "12px", opacity: 0.65 }}>
                  {new Date(c.createdAt).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </span>
              </div>

              <div
                style={{
                  fontSize: "15px",
                  fontWeight: 500,
                  padding: "8px 12px",
                  background: "rgba(0,0,0,0.03)",
                  borderRadius: "8px",
                }}
              >
                {c.text}
              </div>

              {c.postCaption || c.postPermalink ? (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    fontSize: "12px",
                    opacity: 0.8,
                  }}
                >
                  {c.postCaption ? (
                    <span style={{ flex: 1 }}>
                      Post: {c.postCaption}
                      {c.postCaption.length >= 180 ? "..." : ""}
                    </span>
                  ) : null}
                  {c.postPermalink ? (
                    <a
                      href={c.postPermalink}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontWeight: 600, whiteSpace: "nowrap" }}
                    >
                      View Post ↗
                    </a>
                  ) : null}
                </div>
              ) : null}

              {c.replied && c.replyText ? (
                <div
                  style={{
                    fontSize: "13px",
                    padding: "8px 12px",
                    borderLeft: "3px solid #16a34a",
                    background: "#f0fdf4",
                    borderRadius: "4px",
                  }}
                >
                  <strong>Your Reply:</strong> {c.replyText}
                </div>
              ) : null}

              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <input
                  type="text"
                  placeholder={
                    c.replied
                      ? "Send another reply..."
                      : "Write a reply (e.g. Sent details to DM / WhatsApp +91 97876 08569)..."
                  }
                  value={replyDrafts[c.id] || ""}
                  onChange={(e) =>
                    setReplyDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                  }
                  style={{
                    flex: "1 1 260px",
                    padding: "8px 12px",
                    borderRadius: "8px",
                    border: "1px solid var(--line, #d1d5db)",
                  }}
                />
                <button
                  type="button"
                  className="btn"
                  disabled={sendingId === c.id || !(replyDrafts[c.id] || "").trim()}
                  onClick={() => handleSendReply(c)}
                >
                  {sendingId === c.id ? "Sending..." : "Send Reply"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
