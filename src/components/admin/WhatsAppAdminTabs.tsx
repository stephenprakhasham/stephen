"use client";

import { useState } from "react";
import { WhatsAppInbox } from "@/components/admin/WhatsAppInbox";
import { ReelsAutoPostPanel } from "@/components/admin/ReelsAutoPostPanel";
import { WhatsAppBulkBroadcastPanel } from "@/components/admin/WhatsAppBulkBroadcastPanel";
import { AiBrainAdminPanel } from "@/components/admin/AiBrainAdminPanel";
import { DemoBookingsPanel } from "@/components/admin/DemoBookingsPanel";

export function WhatsAppAdminTabs() {
  const [tab, setTab] = useState<"whatsapp" | "demo" | "ai" | "broadcast" | "reels">("whatsapp");

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <div
        style={{
          display: "flex",
          gap: "8px",
          borderBottom: "1px solid var(--line, #e5e7eb)",
          paddingBottom: "10px",
          flexWrap: "wrap",
        }}
      >
        <button
          type="button"
          className={tab === "whatsapp" ? "btn" : "btn outline"}
          onClick={() => setTab("whatsapp")}
        >
          💬 WhatsApp Bot &amp; Inbox
        </button>
        <button
          type="button"
          className={tab === "demo" ? "btn" : "btn outline"}
          onClick={() => setTab("demo")}
        >
          📅 Live Demo Bookings &amp; Meet
        </button>
        <button
          type="button"
          className={tab === "ai" ? "btn" : "btn outline"}
          onClick={() => setTab("ai")}
        >
          🧠 AI Brain &amp; Learning
        </button>
        <button
          type="button"
          className={tab === "broadcast" ? "btn" : "btn outline"}
          onClick={() => setTab("broadcast")}
        >
          📢 24h &amp; 72h CTWA Bulk Broadcast
        </button>
        <button
          type="button"
          className={tab === "reels" ? "btn" : "btn outline"}
          onClick={() => setTab("reels")}
        >
          🎬 6:00 AM Reels Auto-Post (IG / FB / WA)
        </button>
      </div>

      {tab === "whatsapp" ? (
        <WhatsAppInbox />
      ) : tab === "demo" ? (
        <DemoBookingsPanel />
      ) : tab === "ai" ? (
        <AiBrainAdminPanel />
      ) : tab === "broadcast" ? (
        <WhatsAppBulkBroadcastPanel />
      ) : (
        <ReelsAutoPostPanel />
      )}
    </div>
  );
}
