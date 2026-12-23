"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

interface DmMessage {
  id: string;
  senderId: string;
  senderName: string;
  direction: "in" | "out";
  text: string;
  createdAt: string;
}

interface DmThread {
  id: string;
  platform: "instagram" | "facebook";
  accountId: string;
  accountName?: string;
  participantId: string;
  participantName: string;
  lastMessage: string;
  updatedAt: string;
  unread: boolean;
  messages: DmMessage[];
}

export function SocialDmsPanel() {
  const [threads, setThreads] = useState<DmThread[]>([]);
  const [syncErrors, setSyncErrors] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [platformFilter, setPlatformFilter] = useState<"all" | "instagram" | "facebook">("all");
  const [selectedId, setSelectedId] = useState<string>("");
  const [replyText, setReplyText] = useState("");
  const [sending, setSending] = useState(false);

  const loadDms = useCallback(async (forceSync = false) => {
    if (forceSync) setSyncing(true);
    else setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/admin/social/dms${forceSync ? "?sync=1" : ""}`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to load DMs");
      const list = Array.isArray(data.threads) ? (data.threads as DmThread[]) : [];
      setThreads(list);
      setSyncErrors(Array.isArray(data.syncErrors) ? data.syncErrors : []);
      if (list.length && !selectedId) setSelectedId(list[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load DMs");
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadDms(false);
  }, [loadDms]);

  const filtered = useMemo(() => {
    return threads.filter((t) =>
      platformFilter === "all" ? true : t.platform === platformFilter
    );
  }, [threads, platformFilter]);

  const activeThread = useMemo(
    () => filtered.find((t) => t.id === selectedId) || filtered[0] || null,
    [filtered, selectedId]
  );

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/admin/social/dms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: activeThread.platform,
          accountId: activeThread.accountId,
          recipientId: activeThread.participantId,
          message: replyText.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Failed to send DM");
      const outMsg: DmMessage = {
        id: data.messageId || `out_${Date.now()}`,
        senderId: activeThread.accountId,
        senderName: "YAGA Admin",
        direction: "out",
        text: replyText.trim(),
        createdAt: new Date().toISOString(),
      };
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? {
                ...t,
                lastMessage: outMsg.text,
                updatedAt: outMsg.createdAt,
                unread: false,
                messages: [...(t.messages || []), outMsg],
              }
            : t
        )
      );
      setReplyText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send DM");
    } finally {
      setSending(false);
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
            📩 Instagram &amp; Facebook DM Inbox
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", opacity: 0.78 }}>
            Private Instagram Direct Messages, Story Replies &amp; Facebook Messenger chats in one place.
          </p>
        </div>
        <button
          type="button"
          className="btn"
          disabled={syncing}
          onClick={() => loadDms(true)}
        >
          {syncing ? "Syncing..." : "🔄 Sync Live DMs"}
        </button>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {(["all", "instagram", "facebook"] as const).map((p) => (
          <button
            key={p}
            type="button"
            className={platformFilter === p ? "btn" : "btn outline"}
            onClick={() => setPlatformFilter(p)}
          >
            {p === "all"
              ? `All (${threads.length})`
              : p === "instagram"
              ? `Instagram (${threads.filter((t) => t.platform === "instagram").length})`
              : `Facebook (${threads.filter((t) => t.platform === "facebook").length})`}
          </button>
        ))}
      </div>

      {error ? (
        <div className="card" style={{ padding: "12px 16px", color: "#b91c1c", fontSize: "13px" }}>
          {error}
        </div>
      ) : null}

      {syncErrors.length > 0 ? (
        <div
          className="card"
          style={{
            padding: "12px 16px",
            borderColor: "#f59e0b",
            background: "#fffbeb",
            fontSize: "12px",
          }}
        >
          <strong>Meta Permissions Note:</strong> {syncErrors.slice(0, 2).join(" | ")}
          <div style={{ marginTop: "4px", opacity: 0.85 }}>
            To pull historical DM threads via Graph API, grant{" "}
            <code>instagram_manage_messages</code> &amp; <code>pages_messaging</code> to{" "}
            <code>META_SOCIAL_TOKEN</code>. Real-time incoming DMs via webhook are saved automatically.
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="card" style={{ padding: "24px", textAlign: "center" }}>
          Loading Instagram &amp; Facebook DMs...
        </div>
      ) : filtered.length === 0 ? (
        <div className="card" style={{ padding: "24px", textAlign: "center" }}>
          No DM conversations found yet.
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(240px, 320px) 1fr",
            gap: "12px",
          }}
        >
          <div className="card" style={{ padding: "8px", display: "grid", gap: "6px", maxHeight: "520px", overflowY: "auto" }}>
            {filtered.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                style={{
                  textAlign: "left",
                  padding: "10px",
                  borderRadius: "8px",
                  border: "1px solid #e5e7eb",
                  background: activeThread?.id === t.id ? "#eff6ff" : "#fff",
                  cursor: "pointer",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px" }}>
                  <strong style={{ color: t.platform === "instagram" ? "#be185d" : "#1d4ed8" }}>
                    {t.platform.toUpperCase()}
                  </strong>
                  <span>{new Date(t.updatedAt).toLocaleDateString("en-IN")}</span>
                </div>
                <div style={{ fontWeight: 700, fontSize: "13px", marginTop: "2px" }}>
                  {t.participantName}
                </div>
                <div style={{ fontSize: "12px", opacity: 0.72, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {t.lastMessage}
                </div>
              </button>
            ))}
          </div>

          {activeThread ? (
            <div className="card" style={{ padding: "14px", display: "grid", gap: "12px" }}>
              <div style={{ borderBottom: "1px solid #e5e7eb", paddingBottom: "8px" }}>
                <strong>{activeThread.participantName}</strong> ·{" "}
                <span style={{ fontSize: "12px", opacity: 0.7 }}>
                  {activeThread.platform.toUpperCase()} ({activeThread.accountId})
                </span>
              </div>
              <div style={{ display: "grid", gap: "8px", maxHeight: "360px", overflowY: "auto" }}>
                {(activeThread.messages || []).map((m) => (
                  <div
                    key={m.id}
                    style={{
                      justifySelf: m.direction === "out" ? "end" : "start",
                      maxWidth: "78%",
                      padding: "8px 12px",
                      borderRadius: "10px",
                      background: m.direction === "out" ? "#dcfce7" : "#f3f4f6",
                      fontSize: "13px",
                    }}
                  >
                    <div>{m.text}</div>
                    <div style={{ fontSize: "10px", opacity: 0.6, marginTop: "4px" }}>
                      {new Date(m.createdAt).toLocaleTimeString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={handleSend} style={{ display: "flex", gap: "8px" }}>
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write a private DM reply..."
                  style={{
                    flex: 1,
                    padding: "8px 12px",
                    borderRadius: "8px",
                    border: "1px solid var(--line, #d1d5db)",
                  }}
                />
                <button type="submit" className="btn" disabled={sending || !replyText.trim()}>
                  {sending ? "Sending..." : "Send DM"}
                </button>
              </form>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
