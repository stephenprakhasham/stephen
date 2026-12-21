"use client";

import { useCallback, useEffect, useState } from "react";

type DemoBookingStatus = "pending_chat" | "meet_scheduled" | "completed" | "cancelled";

interface DemoBooking {
  bookingId: string;
  name: string;
  phone: string;
  email: string;
  service: string;
  preferredDate: string;
  preferredSlot: string;
  confirmedDate: string;
  confirmedSlot: string;
  meetLink: string;
  calendarUrl: string;
  meetMode: "auto_api" | "manual_1click";
  status: DemoBookingStatus;
  source: string;
  notes: string;
  createdAt: number;
}

const SLOT_OPTIONS = [
  "10:00 AM - 10:30 AM IST",
  "11:30 AM - 12:00 PM IST",
  "02:30 PM - 03:00 PM IST",
  "04:00 PM - 04:30 PM IST",
  "05:30 PM - 06:00 PM IST",
  "07:00 PM - 07:30 PM IST",
  "Flexible — Confirm on Chat",
];

const STATUS_BADGE: Record<DemoBookingStatus, { label: string; bg: string; color: string }> = {
  pending_chat: { label: "Pending Chat Confirmation", bg: "#fef3c7", color: "#92400e" },
  meet_scheduled: { label: "Google Meet Scheduled", bg: "#d1fae5", color: "#065f46" },
  completed: { label: "Completed", bg: "#dbeafe", color: "#1e40af" },
  cancelled: { label: "Cancelled", bg: "#fee2e2", color: "#991b1b" },
};

export function DemoBookingsPanel() {
  const [bookings, setBookings] = useState<DemoBooking[]>([]);
  const [autoMeetConfigured, setAutoMeetConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"all" | DemoBookingStatus>("all");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<string>("");

  const loadBookings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/digital-marketing/demo-booking", { cache: "no-store" });
      const data = (await res.json()) as {
        ok?: boolean;
        autoMeetConfigured?: boolean;
        bookings?: DemoBooking[];
      };
      if (data.ok) {
        setBookings(data.bookings || []);
        setAutoMeetConfigured(Boolean(data.autoMeetConfigured));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBookings();
  }, [loadBookings]);

  const updateLocalField = (bookingId: string, field: keyof DemoBooking, value: string) => {
    setBookings((prev) =>
      prev.map((b) => (b.bookingId === bookingId ? { ...b, [field]: value } : b))
    );
  };

  const saveBooking = async (
    b: DemoBooking,
    opts?: { notifyCustomer?: boolean; action?: "create_meet" }
  ) => {
    setSavingId(b.bookingId);
    setToast("");
    try {
      const res = await fetch("/api/digital-marketing/demo-booking", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: b.bookingId,
          confirmedDate: b.confirmedDate,
          confirmedSlot: b.confirmedSlot,
          meetLink: b.meetLink,
          status: b.status,
          notes: b.notes,
          notifyCustomer: opts?.notifyCustomer,
          action: opts?.action,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        booking?: DemoBooking;
        whatsappNotified?: boolean;
        error?: string;
      };
      if (data.ok && data.booking) {
        setBookings((prev) =>
          prev.map((item) => (item.bookingId === b.bookingId ? data.booking! : item))
        );
        setToast(
          opts?.notifyCustomer
            ? data.whatsappNotified
              ? `Saved & sent Google Meet confirmation to ${b.name} on WhatsApp.`
              : `Saved booking, but WhatsApp send failed (check 24h window or chat directly).`
            : `Saved booking for ${b.name}.`
        );
      } else {
        setToast(data.error || "Failed to update booking.");
      }
    } finally {
      setSavingId(null);
    }
  };

  const deleteBooking = async (bookingId: string) => {
    setSavingId(bookingId);
    try {
      const res = await fetch(
        `/api/digital-marketing/demo-booking?bookingId=${encodeURIComponent(bookingId)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        setBookings((prev) => prev.filter((b) => b.bookingId !== bookingId));
        setToast("Booking removed.");
      }
    } finally {
      setSavingId(null);
    }
  };

  const visible = filter === "all" ? bookings : bookings.filter((b) => b.status === filter);
  const counts = {
    total: bookings.length,
    pending: bookings.filter((b) => b.status === "pending_chat").length,
    scheduled: bookings.filter((b) => b.status === "meet_scheduled").length,
    completed: bookings.filter((b) => b.status === "completed").length,
  };

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>📅 YagaDigiNexus Live Demo Bookings &amp; Google Meet</h2>
          <p className="admin-muted" style={{ margin: "4px 0 0" }}>
            {autoMeetConfigured
              ? "Auto Google Meet API is ACTIVE — Meet links and email invites generate automatically."
              : "1-Click Google Meet Mode active — chat with client on WhatsApp, confirm time, and click 'Open Google Calendar + Meet' to send invite to their Email ID."}
          </p>
        </div>
        <button type="button" className="btn outline" onClick={() => void loadBookings()}>
          ↻ Refresh
        </button>
      </div>

      <div className="admin-kpis">
        <div className="admin-kpi">
          <span>Total Bookings</span>
          <strong>{counts.total}</strong>
        </div>
        <div className="admin-kpi">
          <span>Pending Chat Confirm</span>
          <strong>{counts.pending}</strong>
        </div>
        <div className="admin-kpi">
          <span>Meet Scheduled</span>
          <strong>{counts.scheduled}</strong>
        </div>
        <div className="admin-kpi">
          <span>Completed</span>
          <strong>{counts.completed}</strong>
        </div>
      </div>

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {(["all", "pending_chat", "meet_scheduled", "completed", "cancelled"] as const).map((f) => (
          <button
            key={f}
            type="button"
            className={filter === f ? "btn" : "btn outline"}
            onClick={() => setFilter(f)}
          >
            {f === "all" ? "All" : STATUS_BADGE[f].label}
          </button>
        ))}
      </div>

      {toast && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "10px",
            background: "#ecfdf5",
            border: "1px solid #10b981",
            color: "#065f46",
            fontWeight: 600,
          }}
        >
          {toast}
        </div>
      )}

      {loading ? (
        <p className="admin-muted">Loading demo bookings…</p>
      ) : visible.length === 0 ? (
        <p className="admin-muted">No demo bookings found in this view yet.</p>
      ) : (
        <div style={{ display: "grid", gap: "14px" }}>
          {visible.map((b) => {
            const badge = STATUS_BADGE[b.status] || STATUS_BADGE.pending_chat;
            const waChatText = encodeURIComponent(
              `வணக்கம் ${b.name}! YagaDigiNexus Live Demo (${b.service}) குறித்துப் பேசுகிறோம். உங்கள் ${b.confirmedDate || b.preferredDate} (${b.confirmedSlot || b.preferredSlot}) நேரம் உங்களுக்கு வசதியாக உள்ளதா? உறுதி செய்ததும் Google Meet invite (${b.email}) அனுப்புகிறோம்.`
            );
            return (
              <div
                key={b.bookingId}
                style={{
                  border: "1px solid var(--line, #e5e7eb)",
                  borderRadius: "14px",
                  padding: "16px",
                  background: "#fff",
                  display: "grid",
                  gap: "12px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    gap: "10px",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <strong style={{ fontSize: "16px" }}>{b.name}</strong>
                      <span
                        style={{
                          padding: "3px 9px",
                          borderRadius: "999px",
                          fontSize: "12px",
                          fontWeight: 700,
                          background: badge.bg,
                          color: badge.color,
                        }}
                      >
                        {badge.label}
                      </span>
                      <span style={{ fontSize: "12px", color: "#64748b" }}>
                        via {b.source} · {new Date(b.createdAt).toLocaleString("en-IN")}
                      </span>
                    </div>
                    <div style={{ marginTop: "6px", fontSize: "13px", color: "#334155" }}>
                      <b>Service:</b> {b.service} · <b>Email:</b> {b.email} · <b>Phone:</b> +{b.phone}
                    </div>
                    <div style={{ marginTop: "2px", fontSize: "13px", color: "#475569" }}>
                      <b>Requested:</b> {b.preferredDate} ({b.preferredSlot})
                      {b.notes ? ` · Notes: ${b.notes}` : ""}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <a
                      href={`https://wa.me/${b.phone}?text=${waChatText}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn outline"
                    >
                      💬 Chat on WhatsApp
                    </a>
                    <a
                      href={b.calendarUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn"
                    >
                      📅 Open Google Calendar + Meet
                    </a>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                    gap: "10px",
                  }}
                >
                  <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                    Confirmed Date
                    <input
                      type="date"
                      value={b.confirmedDate || b.preferredDate}
                      onChange={(e) => updateLocalField(b.bookingId, "confirmedDate", e.target.value)}
                    />
                  </label>
                  <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                    Confirmed Time Slot
                    <select
                      value={b.confirmedSlot || b.preferredSlot}
                      onChange={(e) => updateLocalField(b.bookingId, "confirmedSlot", e.target.value)}
                    >
                      {SLOT_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                    Status
                    <select
                      value={b.status}
                      onChange={(e) =>
                        updateLocalField(b.bookingId, "status", e.target.value as DemoBookingStatus)
                      }
                    >
                      <option value="pending_chat">Pending Chat</option>
                      <option value="meet_scheduled">Meet Scheduled</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </label>
                  <label style={{ display: "grid", gap: "4px", fontSize: "12px", fontWeight: 600 }}>
                    Google Meet Link
                    <input
                      type="url"
                      placeholder="https://meet.google.com/xxx-xxxx-xxx"
                      value={b.meetLink || ""}
                      onChange={(e) => updateLocalField(b.bookingId, "meetLink", e.target.value)}
                    />
                  </label>
                </div>

                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <button
                    type="button"
                    className="btn outline"
                    disabled={savingId === b.bookingId}
                    onClick={() => void saveBooking(b)}
                  >
                    💾 Save Changes
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={savingId === b.bookingId}
                    onClick={() => void saveBooking(b, { notifyCustomer: true })}
                  >
                    📲 Save &amp; Send Meet Details on WhatsApp
                  </button>
                  <button
                    type="button"
                    className="btn outline"
                    style={{ color: "#b91c1c", borderColor: "#fecaca" }}
                    disabled={savingId === b.bookingId}
                    onClick={() => void deleteBooking(b.bookingId)}
                  >
                    🗑 Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
