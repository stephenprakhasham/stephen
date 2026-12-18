"use client";

import { useCallback, useEffect, useState } from "react";

interface ChatMessage {
  id: string;
  direction: "in" | "out";
  text: string;
  timestamp: number;
  by: "customer" | "bot" | "human" | "simulator";
  action?: string;
}

interface ChatProfile {
  waId: string;
  name: string;
  phone: string;
  botPaused: boolean;
  updatedAt: number;
  assignedTo?: string;
  leadId?: string;
  lastMessage?: string;
}

interface ChatRecord {
  profile: ChatProfile;
  messages: ChatMessage[];
}

interface ConfigStatus {
  hasToken: boolean;
  hasPhoneNumberId: boolean;
  phoneNumberId: string;
  hasAppSecret: boolean;
  hasVerifyToken: boolean;
  hasGeminiKey: boolean;
  hasFirebaseSecret: boolean;
  hasCronSecret?: boolean;
}

interface ReminderPreviewData {
  active24hNonBuyers: number;
  dueTouch1Count: number;
  dueTouch2Count: number;
  dueTouch3Count: number;
  dueTotalCount: number;
  completed3Count: number;
  ctwa72hNonBuyers?: number;
  dueCtwaTotalCount?: number;
}

interface BotRuleItem {
  id: string;
  text: string;
  active: boolean;
  source: "admin_panel" | "whatsapp" | "whatsapp_voice";
  createdAt: number;
  updatedAt: number;
  transcript?: string;
}

const SIM_PRESETS = [
  { label: "👋 Hi / Menu", text: "Hi" },
  { label: "🎄 Christmas Special", text: "christmas" },
  { label: "⭐ Search Star", text: "Christmas star" },
  { label: "📦 Track Order", text: "track order" },
  { label: "📍 Shop & COD", text: "shop address cod" },
  { label: "👤 Talk to Staff", text: "talk to agent" },
];

export function WhatsAppInbox() {
  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [rules, setRules] = useState<BotRuleItem[]>([]);
  const [rulesPage, setRulesPage] = useState(1);
  const [rulesPageSize, setRulesPageSize] = useState(5);
  const [newRuleText, setNewRuleText] = useState("");
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleText, setEditingRuleText] = useState("");
  const [config, setConfig] = useState<ConfigStatus | null>(null);
  const [selectedWaId, setSelectedWaId] = useState<string>("");
  const [replyText, setReplyText] = useState("");
  const [simPhone, setSimPhone] = useState("919000000001");
  const [simText, setSimText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [reminderPreview, setReminderPreview] = useState<ReminderPreviewData | null>(null);

  const loadInbox = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/whatsapp", { cache: "no-store" });
      const data = await res.json();
      if (data.ok) {
        setChats(data.chats || []);
        setRules(data.rules || []);
        setConfig(data.config || null);
        setReminderPreview(data.reminderPreview || null);
        setSelectedWaId((prev) => prev || data.chats?.[0]?.profile?.waId || "");
      } else {
        setStatusMsg(data.error || "Failed to load inbox.");
      }
    } catch {
      setStatusMsg("Network error while loading inbox.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  const activeChat = chats.find((c) => c.profile.waId === selectedWaId) || null;
  const totalRulesPages = Math.max(1, Math.ceil(rules.length / rulesPageSize));
  const safeRulesPage = Math.min(Math.max(1, rulesPage), totalRulesPages);
  const rulesStart = (safeRulesPage - 1) * rulesPageSize;
  const rulesEnd = Math.min(rules.length, rulesStart + rulesPageSize);
  const pagedRules = rules.slice(rulesStart, rulesEnd);

  async function addRule(e: React.FormEvent) {
    e.preventDefault();
    const clean = newRuleText.trim();
    if (!clean) return;
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add_rule", text: clean }),
      });
      const data = await res.json();
      if (data.ok) {
        const nextRules = data.rules || [];
        setRules(nextRules);
        setRulesPage(Math.max(1, Math.ceil(nextRules.length / rulesPageSize)));
        setNewRuleText("");
        setStatusMsg("Bot rule saved.");
      } else {
        setStatusMsg(data.error || "Failed to save rule.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveEditedRule(id: string) {
    const clean = editingRuleText.trim();
    if (!clean) return;
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_rule", id, text: clean }),
      });
      const data = await res.json();
      if (data.ok) {
        setRules(data.rules || []);
        setEditingRuleId(null);
        setEditingRuleText("");
        setStatusMsg("Bot rule updated.");
      } else {
        setStatusMsg(data.error || "Failed to update rule.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function toggleRule(rule: BotRuleItem) {
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_rule", id: rule.id, active: !rule.active }),
      });
      const data = await res.json();
      if (data.ok) {
        setRules(data.rules || []);
        setStatusMsg(!rule.active ? "Rule enabled." : "Rule paused.");
      } else {
        setStatusMsg(data.error || "Failed to toggle rule.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function deleteRule(id: string) {
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete_rule", id }),
      });
      const data = await res.json();
      if (data.ok) {
        setRules(data.rules || []);
        setStatusMsg("Rule deleted.");
      } else {
        setStatusMsg(data.error || "Failed to delete rule.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function runReminderAction(action: "preview_24h_reminders" | "run_24h_reminders", dryRun = false) {
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, dryRun }),
      });
      const data = await res.json();
      if (!data.ok) {
        setStatusMsg(data.error || "24h reminder action failed.");
        return;
      }
      if (data.preview) {
        setReminderPreview(data.preview);
        setStatusMsg("24h auto-reminder counts refreshed.");
      } else if (data.report) {
        const rep = data.report;
        await loadInbox();
        setStatusMsg(
          `${rep.dryRun ? "[Dry-Run] " : ""}Sent ${rep.sent}/${rep.attempted} reminders (8h: ${rep.touchCounts?.[1] || 0}, 16h: ${rep.touchCounts?.[2] || 0}, 22.5h: ${rep.touchCounts?.[3] || 0})${rep.failedCount ? `, ${rep.failedCount} failed` : ""}.`
        );
      }
    } catch {
      setStatusMsg("Network error while running 24h reminder action.");
    } finally {
      setBusy(false);
    }
  }

  async function togglePause(waId: string, paused: boolean) {
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle_pause", waId, paused }),
      });
      const data = await res.json();
      if (data.ok) {
        await loadInbox();
        setStatusMsg(paused ? "Auto-bot paused for human reply." : "Auto-bot resumed.");
      } else {
        setStatusMsg(data.error || "Failed to update bot status.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function sendManualReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChat || !replyText.trim()) return;
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_reply",
          waId: activeChat.profile.waId,
          text: replyText.trim(),
          pauseBot: true,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setReplyText("");
        await loadInbox();
        const apiOk = data.sendResult?.ok;
        setStatusMsg(
          apiOk
            ? "Reply logged & sent via WhatsApp Cloud API."
            : "Reply logged locally (Meta send skipped/blocked until business verification & billing are active)."
        );
      } else {
        setStatusMsg(data.error || "Failed to send reply.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function runSimulation(textToRun: string) {
    const clean = textToRun.trim();
    if (!clean) return;
    setBusy(true);
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "simulate",
          waId: simPhone,
          senderName: "Simulator Customer",
          text: clean,
          dryRun: true,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setSimText("");
        const waId = data.chat?.profile?.waId || simPhone.replace(/\D/g, "");
        setSelectedWaId(waId);
        await loadInbox();
        setStatusMsg(`Simulated intent: ${data.result?.action || "ok"}`);
      } else {
        setStatusMsg(data.error || "Simulation failed.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      {config && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px",
            padding: "12px 14px",
            background: "var(--card, #fff)",
            border: "1px solid var(--line, #e5e7eb)",
            borderRadius: "10px",
            fontSize: "12px",
          }}
        >
          <StatusPill ok={config.hasToken} label="WHATSAPP_TOKEN" />
          <StatusPill
            ok={config.hasPhoneNumberId}
            label={`Phone ID: ${config.phoneNumberId || "unset"}`}
          />
          <StatusPill ok={config.hasAppSecret} label="META_APP_SECRET" />
          <StatusPill ok={config.hasVerifyToken} label="VERIFY_TOKEN" />
          <StatusPill
            ok={config.hasGeminiKey}
            label={config.hasGeminiKey ? "Gemini AI Fallback: ON" : "Gemini AI Fallback: Optional"}
          />
          <StatusPill
            ok={config.hasFirebaseSecret}
            label={
              config.hasFirebaseSecret
                ? "Firebase Sync: Auth"
                : "Local Inbox Active (No FB Secret)"
            }
          />
          <StatusPill
            ok={Boolean(config.hasCronSecret)}
            label={config.hasCronSecret ? "Hourly Cron Secret: ON" : "Cron: Admin Auth Only"}
          />
        </div>
      )}

      {reminderPreview && (
        <div
          style={{
            padding: "14px",
            background: "var(--card, #fff)",
            border: "1px solid var(--line, #e5e7eb)",
            borderRadius: "10px",
            display: "grid",
            gap: "10px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
            <strong style={{ fontSize: "14px" }}>
              ⏰ 24h Auto-Reminder (3 Touches · 8h / 16h / 22.5h Free Window)
            </strong>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", fontSize: "12px" }}>
              <span style={{ padding: "3px 8px", borderRadius: "999px", background: "#eff6ff", color: "#1d4ed8", fontWeight: 600 }}>
                24h Non-Buyers: {reminderPreview.active24hNonBuyers}
              </span>
              <span style={{ padding: "3px 8px", borderRadius: "999px", background: "#dcfce7", color: "#166534", fontWeight: 600 }}>
                Due Now: {reminderPreview.dueTotalCount} (8h: {reminderPreview.dueTouch1Count} · 16h: {reminderPreview.dueTouch2Count} · 22.5h: {reminderPreview.dueTouch3Count})
              </span>
              <span style={{ padding: "3px 8px", borderRadius: "999px", background: "#f3f4f6", color: "#374151", fontWeight: 600 }}>
                Completed 3/3: {reminderPreview.completed3Count}
              </span>
              <span style={{ padding: "3px 8px", borderRadius: "999px", background: "#dbeafe", color: "#1d4ed8", fontWeight: 600 }}>
                72h CTWA FEP: {reminderPreview.ctwa72hNonBuyers ?? 0} (36h/60h Due: {reminderPreview.dueCtwaTotalCount ?? 0})
              </span>
            </div>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
            <button
              type="button"
              className="btn outline"
              disabled={busy}
              onClick={() => runReminderAction("preview_24h_reminders", false)}
            >
              Refresh 24h Counts
            </button>
            <button
              type="button"
              className="btn outline"
              disabled={busy}
              onClick={() => runReminderAction("run_24h_reminders", true)}
            >
              Test Dry-Run ({reminderPreview.dueTotalCount})
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => runReminderAction("run_24h_reminders", false)}
            >
              Run Due Reminders Now ({reminderPreview.dueTotalCount})
            </button>
            <span style={{ fontSize: "12px", color: "#6b7280" }}>
              Auto-stops if customer orders in Firebase, replies STOP, or after 23.5h.
            </span>
          </div>
        </div>
      )}

      <div
        style={{
          padding: "14px",
          background: "var(--card, #fff)",
          border: "1px solid var(--line, #e5e7eb)",
          borderRadius: "10px",
          display: "grid",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <strong style={{ fontSize: "14px" }}>
            📋 Bot Rules &amp; Special Instructions ({rules.length})
          </strong>
          <span style={{ fontSize: "12px", color: "#6b7280" }}>
            WhatsApp admin (+91 7406624874): 🎙️ Voice note or <code>#rule</code> · <code>#list</code> · <code>#edit</code> · <code>#delete</code>
          </span>
        </div>

        <form onSubmit={addRule} style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <input
            type="text"
            value={newRuleText}
            onChange={(e) => setNewRuleText(e.target.value)}
            maxLength={300}
            placeholder="e.g., Official support email is support@yagagroup.in | Sunday shop closed"
            style={{ flex: 1, minWidth: "240px", padding: "8px 10px", borderRadius: "8px", border: "1px solid #d1d5db" }}
          />
          <button type="submit" className="btn" disabled={busy || !newRuleText.trim()}>
            + Add Rule
          </button>
        </form>

        {rules.length === 0 ? (
          <div style={{ fontSize: "12.5px", color: "#6b7280" }}>
            No custom instructions yet. Add one above or send <code>#rule ...</code> from +91 7406624874.
          </div>
        ) : (
          <>
            <div style={{ display: "grid", gap: "6px" }}>
              {pagedRules.map((rule, idx) => (
                <div
                  key={rule.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                    padding: "8px 10px",
                    borderRadius: "8px",
                    border: "1px solid #e5e7eb",
                    background: rule.active ? "#faf8f4" : "#f3f4f6",
                    opacity: rule.active ? 1 : 0.72,
                  }}
                >
                  <strong style={{ fontSize: "12px", minWidth: "24px" }}>#{rulesStart + idx + 1}</strong>
                  {editingRuleId === rule.id ? (
                    <div style={{ display: "grid", gap: "8px", width: "100%" }}>
                      <textarea
                        rows={4}
                        value={editingRuleText}
                        onChange={(e) => setEditingRuleText(e.target.value)}
                        maxLength={300}
                        style={{
                          width: "100%",
                          minHeight: "110px",
                          padding: "10px 12px",
                          borderRadius: "8px",
                          border: "1.5px solid #e66c35",
                          fontSize: "13.5px",
                          lineHeight: 1.5,
                          resize: "vertical",
                        }}
                      />
                      <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn outline"
                          disabled={busy}
                          onClick={() => {
                            setEditingRuleId(null);
                            setEditingRuleText("");
                          }}
                        >
                          Cancel
                        </button>
                        <button type="button" className="btn" disabled={busy} onClick={() => saveEditedRule(rule.id)}>
                          Save Changes
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div style={{ flex: 1, minWidth: "200px", fontSize: "13px" }}>
                        {rule.text}
                        <span style={{ marginLeft: "8px", fontSize: "11px", color: "#6b7280" }}>
                          ({rule.source === "whatsapp_voice" ? "🎙️ Voice 7406624874" : rule.source === "whatsapp" ? "WhatsApp 7406624874" : "Admin"} · {rule.active ? "Active" : "Paused"})
                        </span>
                        {rule.transcript && rule.transcript !== rule.text && (
                          <div style={{ fontSize: "11px", color: "#6b7280", marginTop: "2px" }}>
                            🗣️ &ldquo;{rule.transcript}&rdquo;
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn outline"
                        disabled={busy}
                        onClick={() => {
                          setEditingRuleId(rule.id);
                          setEditingRuleText(rule.text);
                        }}
                      >
                        Edit
                      </button>
                      <button type="button" className="btn outline" disabled={busy} onClick={() => toggleRule(rule)}>
                        {rule.active ? "Pause" : "Enable"}
                      </button>
                      <button type="button" className="btn outline" disabled={busy} onClick={() => deleteRule(rule.id)}>
                        Delete
                      </button>
                    </>
                  )}
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px", paddingTop: "6px", borderTop: "1px solid #ece8df", fontSize: "12px" }}>
              <span style={{ color: "#6b7280", fontWeight: 600 }}>
                Showing {rulesStart + 1}–{rulesEnd} of {rules.length} rules
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <button type="button" className="btn outline" disabled={safeRulesPage <= 1} onClick={() => setRulesPage(safeRulesPage - 1)}>
                  ‹ Prev
                </button>
                {Array.from({ length: totalRulesPages }, (_, i) => i + 1).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={p === safeRulesPage ? "btn" : "btn outline"}
                    onClick={() => setRulesPage(p)}
                  >
                    {p}
                  </button>
                ))}
                <button type="button" className="btn outline" disabled={safeRulesPage >= totalRulesPages} onClick={() => setRulesPage(safeRulesPage + 1)}>
                  Next ›
                </button>
                <select
                  aria-label="Rules per page"
                  value={rulesPageSize}
                  onChange={(e) => {
                    setRulesPageSize(Number(e.target.value));
                    setRulesPage(1);
                  }}
                  style={{ padding: "5px 8px", borderRadius: "6px", border: "1px solid #d1d5db", fontSize: "12px" }}
                >
                  {[5, 10, 20].map((s) => (
                    <option key={s} value={s}>
                      {s} / page
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}
      </div>

      <div
        style={{
          padding: "14px",
          background: "var(--card, #fff)",
          border: "1px solid var(--line, #e5e7eb)",
          borderRadius: "10px",
          display: "grid",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <strong style={{ fontSize: "14px" }}>Bot Test Simulator (Live Firebase Catalog · Dry-Run Send)</strong>
          <button
            type="button"
            className="btn outline"
            onClick={loadInbox}
            disabled={busy}
          >
            Refresh Inbox
          </button>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          {SIM_PRESETS.map((p) => (
            <button
              key={p.text}
              type="button"
              className="btn outline"
              disabled={busy}
              onClick={() => runSimulation(p.text)}
              style={{ fontSize: "12px", padding: "6px 10px" }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSimulation(simText);
          }}
          style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}
        >
          <input
            type="text"
            value={simPhone}
            onChange={(e) => setSimPhone(e.target.value)}
            placeholder="Test phone (91...)"
            style={{ width: "160px", padding: "8px 10px", borderRadius: "8px", border: "1px solid #d1d5db" }}
          />
          <input
            type="text"
            value={simText}
            onChange={(e) => setSimText(e.target.value)}
            placeholder='Try "Tree under 400", "Bangles", or a Tamil query...'
            style={{ flex: 1, minWidth: "220px", padding: "8px 10px", borderRadius: "8px", border: "1px solid #d1d5db" }}
          />
          <button type="submit" className="btn" disabled={busy || !simText.trim()}>
            Simulate Reply
          </button>
        </form>
        {statusMsg && (
          <div style={{ fontSize: "12px", color: "#4b5563" }}>{statusMsg}</div>
        )}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(240px, 300px) 1fr",
          gap: "16px",
          minHeight: "420px",
        }}
      >
        <div
          style={{
            background: "var(--card, #fff)",
            border: "1px solid var(--line, #e5e7eb)",
            borderRadius: "10px",
            overflow: "hidden",
          }}
        >
          <div style={{ padding: "12px 14px", borderBottom: "1px solid #e5e7eb", fontWeight: 700, fontSize: "13px" }}>
            Conversations ({chats.length})
          </div>
          {loading ? (
            <div style={{ padding: "16px", fontSize: "13px", color: "#6b7280" }}>Loading chats...</div>
          ) : chats.length === 0 ? (
            <div style={{ padding: "16px", fontSize: "13px", color: "#6b7280" }}>
              No chats logged yet. Click a Simulator button above or send a test webhook to populate this inbox.
            </div>
          ) : (
            <div>
              {chats.map((c) => {
                const selected = c.profile.waId === selectedWaId;
                return (
                  <button
                    key={c.profile.waId}
                    type="button"
                    onClick={() => setSelectedWaId(c.profile.waId)}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "12px 14px",
                      border: 0,
                      borderBottom: "1px solid #f3f4f6",
                      background: selected ? "#f3f4f6" : "transparent",
                      cursor: "pointer",
                      display: "grid",
                      gap: "4px",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                      <strong style={{ fontSize: "13px" }}>{c.profile.name}</strong>
                      <span
                        style={{
                          fontSize: "11px",
                          padding: "2px 6px",
                          borderRadius: "999px",
                          background: c.profile.botPaused ? "#fef3c7" : "#dcfce7",
                          color: c.profile.botPaused ? "#92400e" : "#166534",
                        }}
                      >
                        {c.profile.botPaused ? "Human" : "Bot"}
                      </span>
                    </div>
                    <div style={{ fontSize: "11px", color: "#6b7280" }}>{c.profile.phone}</div>
                    {c.profile.lastMessage && (
                      <div
                        style={{
                          fontSize: "12px",
                          color: "#374151",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {c.profile.lastMessage}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          style={{
            background: "var(--card, #fff)",
            border: "1px solid var(--line, #e5e7eb)",
            borderRadius: "10px",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          {activeChat ? (
            <>
              <div
                style={{
                  padding: "12px 16px",
                  borderBottom: "1px solid #e5e7eb",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong style={{ fontSize: "14px" }}>{activeChat.profile.name}</strong>
                  <div style={{ fontSize: "12px", color: "#6b7280" }}>
                    +{activeChat.profile.phone}
                    {activeChat.profile.assignedTo ? ` · Assigned: ${activeChat.profile.assignedTo}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  onClick={() =>
                    togglePause(activeChat.profile.waId, !activeChat.profile.botPaused)
                  }
                >
                  {activeChat.profile.botPaused ? "Resume Auto-Bot" : "Pause Bot (Take Over)"}
                </button>
              </div>

              <div
                style={{
                  flex: 1,
                  padding: "14px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  overflowY: "auto",
                  maxHeight: "420px",
                  background: "#f9fafb",
                }}
              >
                {activeChat.messages.map((m) => {
                  const outbound = m.direction === "out";
                  return (
                    <div
                      key={m.id}
                      style={{
                        alignSelf: outbound ? "flex-end" : "flex-start",
                        maxWidth: "82%",
                        padding: "10px 12px",
                        borderRadius: "10px",
                        background: outbound
                          ? m.by === "human"
                            ? "#dbeafe"
                            : "#dcfce7"
                          : "#ffffff",
                        border: "1px solid #e5e7eb",
                        whiteSpace: "pre-wrap",
                        fontSize: "13px",
                      }}
                    >
                      <div style={{ fontSize: "10px", color: "#6b7280", marginBottom: "4px" }}>
                        {m.by.toUpperCase()}
                        {m.action ? ` · ${m.action}` : ""} ·{" "}
                        {new Date(m.timestamp).toLocaleTimeString()}
                      </div>
                      {m.text}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={sendManualReply}
                style={{
                  padding: "12px",
                  borderTop: "1px solid #e5e7eb",
                  display: "flex",
                  gap: "8px",
                }}
              >
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Type a manual staff reply (pauses auto-bot automatically)..."
                  style={{ flex: 1, padding: "8px 10px", borderRadius: "8px", border: "1px solid #d1d5db" }}
                />
                <button
                  type="submit"
                  className="btn"
                  disabled={busy || !replyText.trim()}
                >
                  Send Staff Reply
                </button>
              </form>
            </>
          ) : (
            <div style={{ padding: "24px", fontSize: "13px", color: "#6b7280" }}>
              Select a conversation on the left or run a Simulator prompt to inspect messages.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatusPill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      style={{
        padding: "3px 8px",
        borderRadius: "999px",
        background: ok ? "#dcfce7" : "#f3f4f6",
        color: ok ? "#166534" : "#4b5563",
        fontWeight: 600,
      }}
    >
      {ok ? "✓ " : "○ "}
      {label}
    </span>
  );
}
