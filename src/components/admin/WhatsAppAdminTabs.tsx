"use client";

import { useState } from "react";
import { WhatsAppInbox } from "@/components/admin/WhatsAppInbox";
import { ReelsAutoPostPanel } from "@/components/admin/ReelsAutoPostPanel";
import { WhatsAppBulkBroadcastPanel } from "@/components/admin/WhatsAppBulkBroadcastPanel";
import { AiBrainAdminPanel } from "@/components/admin/AiBrainAdminPanel";
import { SocialCommentsPanel } from "@/components/admin/SocialCommentsPanel";
import { QuickPostComposerPanel } from "@/components/admin/QuickPostComposerPanel";
import { SocialDmsPanel } from "@/components/admin/SocialDmsPanel";
import { SocialAnalyticsPanel } from "@/components/admin/SocialAnalyticsPanel";
import { MetaAdsControlPanel } from "@/components/admin/MetaAdsControlPanel";

export function WhatsAppAdminTabs() {
  const [tab, setTab] = useState<"whatsapp" | "ai" | "broadcast" | "reels" | "comments" | "dms" | "quickpost" | "analytics" | "ads">("whatsapp");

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
        <button
          type="button"
          className={tab === "comments" ? "btn" : "btn outline"}
          onClick={() => setTab("comments")}
        >
          💬 IG &amp; FB Comments
        </button>
        <button
          type="button"
          className={tab === "dms" ? "btn" : "btn outline"}
          onClick={() => setTab("dms")}
        >
          📩 IG &amp; FB DMs
        </button>
        <button
          type="button"
          className={tab === "quickpost" ? "btn" : "btn outline"}
          onClick={() => setTab("quickpost")}
        >
          📸 Quick Post / Story
        </button>
        <button
          type="button"
          className={tab === "analytics" ? "btn" : "btn outline"}
          onClick={() => setTab("analytics")}
        >
          📊 Analytics
        </button>
        <button
          type="button"
          className={tab === "ads" ? "btn" : "btn outline"}
          onClick={() => setTab("ads")}
        >
          🎯 Meta Ads Control
        </button>
      </div>

      {tab === "whatsapp" ? (
        <WhatsAppInbox />
      ) : tab === "ai" ? (
        <AiBrainAdminPanel />
      ) : tab === "broadcast" ? (
        <WhatsAppBulkBroadcastPanel />
      ) : tab === "reels" ? (
        <ReelsAutoPostPanel />
      ) : tab === "comments" ? (
        <SocialCommentsPanel />
      ) : tab === "dms" ? (
        <SocialDmsPanel />
      ) : tab === "quickpost" ? (
        <QuickPostComposerPanel />
      ) : tab === "analytics" ? (
        <SocialAnalyticsPanel />
      ) : (
        <MetaAdsControlPanel />
      )}
    </div>
  );
}
