"use client";

import { useState } from "react";
import { WhatsAppInbox } from "@/components/admin/WhatsAppInbox";
import { ReelsAutoPostPanel } from "@/components/admin/ReelsAutoPostPanel";

export function WhatsAppAdminTabs() {
  const [tab, setTab] = useState<"whatsapp" | "reels">("whatsapp");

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
          className={tab === "reels" ? "btn" : "btn outline"}
          onClick={() => setTab("reels")}
        >
          🎬 6:00 AM Reels Auto-Post (IG / FB / WA)
        </button>
      </div>

      {tab === "whatsapp" ? <WhatsAppInbox /> : <ReelsAutoPostPanel />}
    </div>
  );
}
