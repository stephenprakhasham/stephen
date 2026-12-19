"use client";

import { useCallback, useEffect, useState } from "react";

interface YouTubeChannelItem {
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  enabled: boolean;
}

interface SocialStatus {
  cloudinaryConfigured: boolean;
  cloudName: string;
  hasAudioTrack: boolean;
  fbConfigured: boolean;
  igConfigured: boolean;
  fbPageId: string;
  igUserId: string;
  whatsappConfigured: boolean;
  githubWorkerConfigured?: boolean;
  youtubeConfigured?: boolean;
  youtubeConnected?: boolean;
  youtubeChannelTitle?: string;
  youtubeChannelHandle?: string;
  youtubeRedirectUri?: string;
  youtubeChannels?: YouTubeChannelItem[];
}

interface ReelSongClip {
  id: string;
  title: string;
  publicId: string;
  secureUrl: string;
  durationSec?: number;
  active: boolean;
}

interface ReelsSettings {
  enabled: boolean;
  sourceMode: "all" | "hot_deals" | "banners" | "wholesale";
  categoryFilter?: string;
  postToInstagram: boolean;
  postToFacebook: boolean;
  postToYouTube: boolean;
  youtubePrivacy?: "public" | "unlisted" | "private";
  whatsappMode: "owner_forward" | "active_24h" | "none";
  ownerPhone: string;
  durationSec: number;
  audioPreset?: "tamil_kuthu" | "flash_sfx" | "pop_groove" | "custom";
  customAudioPublicId?: string;
  songMode?: "auto_rotate" | "pin_song" | "built_in";
  pinnedSongId?: string;
  themePreset?: "auto_rotate" | "royal_gold" | "cyber_emerald" | "crimson_luxe" | "midnight_cyan";
  skillPreset?:
    | "auto"
    | "random"
    | "neon_hyper_cut"
    | "luxury_velvet"
    | "tech_macro_grid"
    | "mega_flash_urgency"
    | "wholesale_catalogue"
    | "imax_anamorphic_blockbuster"
    | "cyber_glitch_trailerslam"
    | "hollywood_golden_slowmo";
  logoVariant?: "auto" | "royal_crest" | "neon_crest" | "minimal_luxe";
  voiceEnabled?: boolean;
  voiceName?:
    | "attractive_mix"
    | "Zephyr"
    | "Leda"
    | "Orus"
    | "Sadachbia"
    | "Kore"
    | "Puck"
    | "Aoede"
    | "Fenrir"
    | "tamil_female"
    | "tamil_male"
    | "auto_alternate";
  updatedAt: number;
}

interface PendingInstagramReel {
  containerId: string;
  title: string;
  createdAt: number;
}

interface ReelCandidate {
  id: string;
  candidateKey: string;
  kind: "product" | "banner";
  shop: "hot_deals" | "wholesale";
  title: string;
  subtitle?: string;
  category: string;
  price?: number;
  mrp?: number;
  imageUrl: string;
  linkUrl: string;
}

interface YouTubeChannelPublishOutcome {
  channelId: string;
  channelTitle: string;
  channelHandle?: string;
  ok: boolean;
  skipped?: boolean;
  id?: string;
  permalink?: string;
  reason?: string;
}

interface ChannelResult {
  ok: boolean;
  skipped?: boolean;
  id?: string;
  permalink?: string;
  reason?: string;
  accounts?: YouTubeChannelPublishOutcome[];
}

interface ReelHistoryEntry {
  id: string;
  title: string;
  kind: "product" | "banner";
  shop: "hot_deals" | "wholesale";
  category: string;
  videoUrl: string;
  caption: string;
  keyframeSheetUrl?: string;
  dryRun: boolean;
  createdAt: number;
  instagram: ChannelResult;
  facebook: ChannelResult;
  youtube?: ChannelResult;
  whatsapp: {
    mode: string;
    sentCount: number;
  };
}

export function ReelsAutoPostPanel() {
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [settings, setSettings] = useState<ReelsSettings | null>(null);
  const [eligibleCount, setEligibleCount] = useState(0);
  const [catalogCandidates, setCatalogCandidates] = useState<Array<{ category?: string }>>([]);
  const [nextCandidate, setNextCandidate] = useState<ReelCandidate | null>(null);
  const [nextCaption, setNextCaption] = useState("");
  const [history, setHistory] = useState<ReelHistoryEntry[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [lastPreviewUrl, setLastPreviewUrl] = useState("");
  const [lastVoiceScript, setLastVoiceScript] = useState("");
  const [voicePreviewAudio, setVoicePreviewAudio] = useState("");
  const [songs, setSongs] = useState<ReelSongClip[]>([]);
  const [songPage, setSongPage] = useState(1);
  const [predictedSkillName, setPredictedSkillName] = useState("");
  const [prepared, setPrepared] = useState<{
    candidate?: { title?: string };
    renderEngine?: string;
    stitched?: boolean;
  } | null>(null);
  const [pendingIg, setPendingIg] = useState<PendingInstagramReel | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/social/reels", { cache: "no-store" });
      const data = await res.json();
      if (data.ok) {
        setStatus(data.status || null);
        setSettings(data.settings || null);
        setEligibleCount(data.eligibleCount || 0);
        setCatalogCandidates(Array.isArray(data.candidates) ? data.candidates : []);
        setNextCandidate(data.nextCandidate || null);
        setNextCaption(data.nextCaptionPreview || "");
        setSongs(Array.isArray(data.songs) ? data.songs : []);
        setPredictedSkillName(data.predictedSkill?.name || "");
        setPrepared(data.prepared || null);
        setPendingIg(data.pendingIg || null);
        setHistory(data.history || []);
      } else {
        setNotice(data.error || "Failed to load Reels Auto-Post settings.");
      }
    } catch {
      setNotice("Network error while loading Reels Auto-Post settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setBusy(true);
    setNotice("");
    try {
      const res = await fetch("/api/admin/social/reels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_settings", settings }),
      });
      const data = await res.json();
      if (data.ok) {
        setSettings(data.settings);
        setNextCandidate(data.nextCandidate || null);
        setNextCaption(data.nextCaptionPreview || "");
        setNotice("6:00 AM Reels settings saved.");
      } else {
        setNotice(data.error || "Could not save settings.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleMultiSongUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setBusy(true);
    let count = 0;
    try {
      for (let i = 0; i < fileList.length; i++) {
        const file = fileList[i];
        setNotice(`Uploading song ${i + 1}/${fileList.length} ("${file.name}") to Cloudinary...`);
        const signRes = await fetch("/api/admin/social/reels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "sign_audio_upload", name: file.name }),
        });
        const sig = await signRes.json();
        if (!signRes.ok || !sig.ok) {
          setNotice(sig.error || "Could not sign Cloudinary upload.");
          return;
        }
        const fd = new FormData();
        fd.append("file", file);
        fd.append("api_key", sig.apiKey);
        fd.append("timestamp", String(sig.timestamp));
        fd.append("public_id", sig.publicId);
        fd.append("folder", sig.folder);
        fd.append("overwrite", "true");
        fd.append("signature", sig.signature);
        const upRes = await fetch(
          `https://api.cloudinary.com/v1_1/${encodeURIComponent(sig.cloudName)}/video/upload`,
          { method: "POST", body: fd }
        );
        const upData = await upRes.json();
        if (!upRes.ok || !upData.public_id) {
          setNotice(upData.error?.message || `Failed to upload ${file.name}`);
          return;
        }
        await fetch("/api/admin/social/reels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "register_song",
            song: {
              title: file.name.replace(/\.[a-z0-9]+$/i, ""),
              publicId: upData.public_id,
              secureUrl: upData.secure_url,
              durationSec: upData.duration || undefined,
            },
          }),
        });
        count += 1;
      }
      await loadData();
      setNotice(`Uploaded ${count} song(s) to Cloudinary playlist!`);
    } finally {
      setBusy(false);
    }
  }

  async function previewVoice() {
    if (!settings) return;
    const voiceName = settings.voiceName || "Kore";
    setBusy(true);
    setNotice(`Generating AI voice sample (${voiceName})...`);
    try {
      const res = await fetch("/api/admin/social/reels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview_voice", voiceName }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.audioDataUri) {
        setVoicePreviewAudio(data.audioDataUri);
        if (data.script) setLastVoiceScript(data.script);
        setNotice(`AI Voice sample ready (${voiceName})! Press play below.`);
      } else {
        setNotice(data.error || "Could not preview AI voice.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function triggerRun(dryRun: boolean) {
    setBusy(true);
    try {
      if (settings) {
        setNotice(`Syncing AI Speaker (${settings.voiceName || "Kore"}) & settings...`);
        await fetch("/api/admin/social/reels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "save_settings", settings }),
        });
      }

      if (dryRun) {
        setNotice("Step 1/2: Generating AI Voiceover + 3×10.5s segments on Cloudinary...");
        const prepRes = await fetch("/api/admin/social/reels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "prepare_only", dryRun: true, renderVideo: true }),
        });
        const prepData = await prepRes.json();
        if (!prepRes.ok || !prepData.ok || !prepData.prepared) {
          setNotice(prepData.reason || prepData.error || "Dry-run prepare failed.");
          return;
        }
        setNotice("Step 2/2: Stitching static 30s+ master MP4...");
        const stitchRes = await fetch("/api/admin/social/reels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "stitch_only",
            prepared: prepData.prepared,
            dryRun: true,
            renderVideo: true,
          }),
        });
        const stitchData = await stitchRes.json().catch(() => ({}));
        if (!stitchRes.ok || !stitchData.ok || !stitchData.prepared) {
          setNotice(stitchData.reason || stitchData.error || "Dry-run stitch failed.");
          return;
        }
        const p = stitchData.prepared;
        setLastPreviewUrl(p.videoUrl || "");
        setLastVoiceScript(p.voiceScript || "");
        setNotice(
          `30s+ Dry-Run ready (${p.durationSec || 31}s · ${p.themeId || "royal_gold"}${
            p.voiceEnabled ? ` · Voice: ${settings?.voiceName || "Kore"}` : ""
          }). Watch below with sound!`
        );
        return;
      }

      setNotice("Step 1/3: Generating AI Voiceover + 3×10.5s segments...");
      const s1 = await fetch("/api/admin/social/reels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "prepare_only", dryRun: false, renderVideo: true }),
      });
      const d1 = await s1.json().catch(() => ({}));
      if (!s1.ok || !d1.ok) {
        setNotice(d1.reason || d1.error || "Step 1 (Prepare) failed.");
        return;
      }

      setNotice("Step 2/3: Stitching static 30s+ Master MP4...");
      const s2 = await fetch("/api/admin/social/reels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stitch_only", dryRun: false, renderVideo: true }),
      });
      const d2 = await s2.json().catch(() => ({}));
      if (!s2.ok || !d2.ok) {
        setNotice(d2.reason || d2.error || "Step 2 (Stitch) failed.");
        return;
      }

      await publishPreparedWithAutoFinalize("Step 3/3: Publishing 30s+ Reel to Instagram, Facebook & WhatsApp...");
    } catch {
      setNotice("Network error while running daily Reel.");
    } finally {
      setBusy(false);
    }
  }

  async function publishPreparedWithAutoFinalize(initialMessage: string) {
    setNotice(initialMessage);
    const res = await fetch("/api/admin/social/reels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "publish_prepared", dryRun: false, renderVideo: true }),
    });
    const data = await res.json();
    if (data.ok && data.entry) {
      setPrepared(null);
      setLastPreviewUrl(data.entry.videoUrl || "");
      let latestPending = data.pendingIg || null;
      let latestIg = data.entry.instagram;
      let latestHistory = Array.isArray(data.history) ? data.history : null;

      if (!latestIg?.ok && latestPending?.containerId) {
        for (let retry = 1; retry <= 3; retry += 1) {
          setNotice(
            `Instagram is finishing video processing — auto-publishing (${retry}/3)...`
          );
          await new Promise((r) => setTimeout(r, 6000));
          const finRes = await fetch("/api/admin/social/reels", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "finalize_ig" }),
          });
          const finData = await finRes.json().catch(() => ({}));
          if (Array.isArray(finData.history)) latestHistory = finData.history;
          latestPending = finData.pendingIg || null;
          if (finRes.ok && finData.ok && finData.instagram?.ok) {
            latestIg = finData.instagram;
            latestPending = null;
            break;
          }
          if (finData.instagram?.statusCode === "ERROR" || !latestPending) {
            if (finData.instagram) latestIg = finData.instagram;
            break;
          }
        }
      }

      setPendingIg(latestPending);
      if (latestHistory) {
        setHistory(latestHistory);
        setPage(1);
      }
      setNotice(
        `30s+ Reel triggered for "${data.entry.title}"! IG: ${
          latestIg?.ok ? "OK" : latestIg?.reason || "Pending"
        } · FB: ${
          data.entry.facebook?.ok ? "OK" : data.entry.facebook?.reason || "Failed"
        } · YT: ${
          !data.entry.youtube
            ? "Off"
            : data.entry.youtube.ok
              ? data.entry.youtube.skipped
                ? "Skipped"
                : "OK"
              : data.entry.youtube.reason || "Failed"
        } · WA sent: ${data.entry.whatsapp?.sentCount ?? 0}`
      );
    } else {
      setNotice(data.reason || data.error || "Reel publish failed.");
    }
  }

  async function triggerPublishPreparedOnly() {
    setBusy(true);
    try {
      await publishPreparedWithAutoFinalize(
        `Publishing staged ${prepared?.renderEngine === "path_a_worker" ? "Cinema V3 Pro" : "30s"} Reel to Instagram, Facebook & WhatsApp...`
      );
    } catch {
      setNotice("Network error while publishing prepared Reel.");
    } finally {
      setBusy(false);
    }
  }

  async function triggerFinalizeIg() {
    setBusy(true);
    setNotice("Finalizing pending Instagram Reel...");
    try {
      const res = await fetch("/api/admin/social/reels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "finalize_ig" }),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.instagram?.ok) {
        setPendingIg(null);
        if (Array.isArray(data.history)) setHistory(data.history);
        setNotice(`Pending IG Reel published! ${data.instagram.permalink || ""}`);
      } else {
        setNotice(data.reason || data.instagram?.reason || "Instagram container still processing.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <p style={{ padding: "16px", color: "#6b7280" }}>Loading 6:00 AM Reels Auto-Post...</p>;
  }

  const pageSize = 5;
  const totalPages = Math.max(1, Math.ceil(history.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pagedHistory = history.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div style={{ display: "grid", gap: "18px" }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "8px",
          padding: "12px 16px",
          background: "var(--card, #fff)",
          border: "1px solid var(--line, #e5e7eb)",
          borderRadius: "10px",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", fontSize: "12px" }}>
          <Pill ok={Boolean(status?.cloudinaryConfigured)} label={`Cloudinary${status?.cloudName ? ` (${status.cloudName})` : ""}`} />
          <Pill ok={Boolean(status?.igConfigured)} label="Instagram Reels" />
          <Pill ok={Boolean(status?.fbConfigured)} label="Facebook Reels" />
          <Pill
            ok={Boolean(status?.youtubeConnected)}
            label={
              status?.youtubeChannels && status.youtubeChannels.length > 1
                ? `YouTube Shorts (${status.youtubeChannels.filter((c) => c.enabled).length}/${status.youtubeChannels.length})`
                : `YouTube Shorts${status?.youtubeChannelTitle ? ` (${status.youtubeChannelTitle})` : ""}`
            }
          />
          <Pill ok={Boolean(status?.whatsappConfigured)} label="WhatsApp Video" />
        </div>
        <span style={{ fontSize: "12px", color: "#6b7280" }}>
          Eligible Posters &amp; Products: <strong>{eligibleCount}</strong>
        </span>
      </div>

      {notice && (
        <div
          style={{
            padding: "10px 14px",
            borderRadius: "8px",
            background: "#fff7ed",
            border: "1px solid #fdba74",
            color: "#9a3412",
            fontSize: "13px",
          }}
        >
          {notice}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "16px" }}>
        {settings && (
          <form
            onSubmit={saveSettings}
            style={{
              padding: "16px",
              background: "var(--card, #fff)",
              border: "1px solid var(--line, #e5e7eb)",
              borderRadius: "10px",
              display: "grid",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: "15px" }}>🎬 6:00 AM Auto-Post Schedule</strong>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                />
                Enabled Daily 6:00 AM
              </label>
            </div>

            <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
              <span>Poster &amp; Product Source</span>
              <select
                value={settings.sourceMode}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    sourceMode: e.target.value as ReelsSettings["sourceMode"],
                  })
                }
                style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
              >
                <option value="all">All (Banners + Hot Deals + Wholesale)</option>
                <option value="hot_deals">Hot Deals Products Only</option>
                <option value="banners">Promotional Banners Only</option>
                <option value="wholesale">Wholesale Products Only</option>
              </select>
            </label>

            <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
              <span>Category Focus (Strict Lock — Only Selected Category Appears in Video)</span>
              <select
                value={settings.categoryFilter || ""}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    categoryFilter: e.target.value,
                  })
                }
                style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
              >
                <option value="">All Categories (Strict Same-Category Slides Per Video)</option>
                {Array.from(
                  new Set(
                    catalogCandidates
                      .map((c) => String(c.category || "").trim())
                      .filter(Boolean)
                  )
                )
                  .sort((a, b) => a.localeCompare(b))
                  .map((cat) => (
                    <option key={cat} value={cat}>
                      Only: {cat}
                    </option>
                  ))}
              </select>
            </label>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "16px", fontSize: "13px" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <input
                  type="checkbox"
                  checked={settings.postToInstagram}
                  onChange={(e) => setSettings({ ...settings, postToInstagram: e.target.checked })}
                />
                Instagram Reels
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <input
                  type="checkbox"
                  checked={settings.postToFacebook}
                  onChange={(e) => setSettings({ ...settings, postToFacebook: e.target.checked })}
                />
                Facebook Page Reels
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <input
                  type="checkbox"
                  checked={settings.postToYouTube !== false}
                  onChange={(e) => setSettings({ ...settings, postToYouTube: e.target.checked })}
                />
                YouTube Shorts
              </label>
              <select
                value={settings.youtubePrivacy || "public"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    youtubePrivacy: e.target.value as ReelsSettings["youtubePrivacy"],
                  })
                }
                style={{ padding: "4px 8px", borderRadius: "6px", border: "1px solid #d1d5db", fontSize: "12px" }}
              >
                <option value="public">YouTube: Public</option>
                <option value="unlisted">YouTube: Unlisted (Test)</option>
                <option value="private">YouTube: Private</option>
              </select>
              <button
                type="button"
                className="btn outline"
                disabled={busy || !status?.youtubeConfigured}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const res = await fetch("/api/admin/social/reels", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "youtube_auth_url", returnTo: "/admin" }),
                    });
                    const d = await res.json().catch(() => ({}));
                    if (res.ok && d.ok && d.authUrl) {
                      window.open(d.authUrl, "yaga_yt_oauth", "width=540,height=680") || (window.location.href = d.authUrl);
                    } else {
                      setNotice(d.reason || d.error || "Configure YOUTUBE_CLIENT_ID & YOUTUBE_CLIENT_SECRET first.");
                    }
                  } finally {
                    setBusy(false);
                  }
                }}
                style={{ fontSize: "12px", padding: "4px 10px" }}
              >
                {status?.youtubeConnected ? "▶ + Add Another YouTube" : "▶ Connect YouTube"}
              </button>
            </div>
            {status?.youtubeChannels && status.youtubeChannels.length > 0 && (
              <div style={{ display: "grid", gap: "6px" }}>
                {status.youtubeChannels.map((ch) => (
                  <div
                    key={ch.channelId}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                      padding: "6px 10px",
                      borderRadius: "8px",
                      border: "1px solid #fecaca",
                      background: "#fff5f5",
                      fontSize: "12px",
                    }}
                  >
                    <label style={{ display: "flex", alignItems: "center", gap: "6px", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={ch.enabled !== false}
                        disabled={busy}
                        onChange={async (e) => {
                          setBusy(true);
                          try {
                            const res = await fetch("/api/admin/social/reels", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                action: "toggle_youtube_channel",
                                channelId: ch.channelId,
                                enabled: e.target.checked,
                              }),
                            });
                            if (res.ok) await loadData();
                          } finally {
                            setBusy(false);
                          }
                        }}
                      />
                      <span>
                        {ch.channelTitle}
                        {ch.channelHandle ? ` (${ch.channelHandle})` : ""}
                      </span>
                    </label>
                    <button
                      type="button"
                      className="btn outline"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const res = await fetch("/api/admin/social/reels", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "disconnect_youtube", channelId: ch.channelId }),
                          });
                          if (res.ok) await loadData();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      style={{ fontSize: "11px", padding: "2px 8px" }}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
              <span>WhatsApp 6:00 AM Delivery</span>
              <select
                value={settings.whatsappMode}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    whatsappMode: e.target.value as ReelsSettings["whatsappMode"],
                  })
                }
                style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
              >
                <option value="owner_forward">Send MP4 to Owner WhatsApp (Tap Forward → Status)</option>
                <option value="active_24h">Owner + Active 24h Window Customers (₹0)</option>
                <option value="none">Do Not Send on WhatsApp</option>
              </select>
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "10px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <span>Owner WhatsApp Number</span>
                <input
                  type="text"
                  value={settings.ownerPhone}
                  onChange={(e) => setSettings({ ...settings, ownerPhone: e.target.value })}
                  placeholder="917406624874"
                  style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
                />
              </label>
              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <span>Reel Duration (sec · Min 30s)</span>
                <input
                  type="number"
                  min={30}
                  max={45}
                  value={Math.max(30, settings.durationSec || 31)}
                  onChange={(e) =>
                    setSettings({ ...settings, durationSec: Math.max(30, Number(e.target.value) || 31) })
                  }
                  style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
                />
              </label>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <span>Daily Color Theme</span>
                <select
                  value={settings.themePreset || "auto_rotate"}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      themePreset: e.target.value as ReelsSettings["themePreset"],
                    })
                  }
                  style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
                >
                  <option value="auto_rotate">Auto Rotate Daily (4 Luxury Themes)</option>
                  <option value="royal_gold">Royal Gold</option>
                  <option value="cyber_emerald">Cyber Emerald</option>
                  <option value="crimson_luxe">Crimson Luxe</option>
                  <option value="midnight_cyan">Midnight Cyan</option>
                </select>
              </label>
              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <span>AI Voiceover Speaker</span>
                <div style={{ display: "flex", gap: "6px" }}>
                  <select
                    value={settings.voiceName || "Kore"}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        voiceName: e.target.value as ReelsSettings["voiceName"],
                      })
                    }
                    style={{ flex: 1, padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
                  >
                    <option value="attractive_mix">✨ Smart Attractive Mix (6 Expressive Chirp 3 HD Voices)</option>
                    <option value="Zephyr">Zephyr (Bright Energetic Female · Chirp 3 HD)</option>
                    <option value="Puck">Puck (Youthful Upbeat Male · Chirp 3 HD)</option>
                    <option value="Leda">Leda (Charming Expressive Female · Chirp 3 HD)</option>
                    <option value="Orus">Orus (Crisp Commercial Male · Chirp 3 HD)</option>
                    <option value="Sadachbia">Sadachbia (Lively Storyteller Male · Chirp 3 HD)</option>
                    <option value="Kore">Kore (Confident Studio Female · Chirp 3 HD)</option>
                    <option value="auto_alternate">Auto Alternate (Aoede ↔ Fenrir Chirp 3 HD)</option>
                    <option value="Aoede">Aoede (Warm Melodic Female · Chirp 3 HD)</option>
                    <option value="Fenrir">Fenrir (Deep Bold Male · Chirp 3 HD)</option>
                  </select>
                  <button
                    type="button"
                    className="btn outline"
                    disabled={busy}
                    onClick={previewVoice}
                    style={{ whiteSpace: "nowrap" }}
                  >
                    🔊 Test Voice
                  </button>
                </div>
              </label>
            </div>

            {voicePreviewAudio && (
              <div
                style={{
                  padding: "10px",
                  borderRadius: "8px",
                  background: "#f0fdf4",
                  border: "1px solid #86efac",
                  fontSize: "12px",
                  display: "grid",
                  gap: "6px",
                }}
              >
                <strong style={{ color: "#166534" }}>🔊 AI Voice Sample ({settings.voiceName || "Kore"})</strong>
                <audio controls src={voicePreviewAudio} style={{ width: "100%", height: "36px" }} />
                {lastVoiceScript && <div style={{ color: "#374151" }}>{lastVoiceScript}</div>}
              </div>
            )}

            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={settings.voiceEnabled !== false}
                onChange={(e) => setSettings({ ...settings, voiceEnabled: e.target.checked })}
              />
              <span>Include Gemini AI Tanglish Voiceover (Auto-Ducked Over Music)</span>
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <span>Video Editing Skill Profile</span>
                  <select
                    value={settings.skillPreset || "random"}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        skillPreset: e.target.value as ReelsSettings["skillPreset"],
                      })
                    }
                    style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
                  >
                    <option value="random">Random Hollywood Mix (Rotate All Skills)</option>
                    <option value="auto">Auto-Match Product Category (AI Director)</option>
                    <option value="imax_anamorphic_blockbuster">IMAX Anamorphic Blockbuster (2.39:1 Flare)</option>
                    <option value="cyber_glitch_trailerslam">Cyber Glitch Trailer Slam (RGB · Speed Ramp)</option>
                    <option value="hollywood_golden_slowmo">Hollywood Golden Slow-Mo (Rack Focus · Gold)</option>
                    <option value="neon_hyper_cut">Neon Hyper-Cut (Fast Beats · Shake)</option>
                    <option value="luxury_velvet">Luxury Velvet Showcase (Drone · Gold)</option>
                    <option value="tech_macro_grid">Tech Macro Grid (Split Screen · Cyan)</option>
                    <option value="mega_flash_urgency">Mega Flash Urgency (Discount Slam)</option>
                    <option value="wholesale_catalogue">Wholesale Trade Reel (B2B Grid)</option>
                  </select>
              </label>
              <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
                <span>YAGA Brand Logo Style</span>
                <select
                  value={settings.logoVariant || "auto"}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      logoVariant: e.target.value as ReelsSettings["logoVariant"],
                    })
                  }
                  style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
                >
                  <option value="auto">Auto Match Skill</option>
                  <option value="royal_crest">Royal Gold Crest</option>
                  <option value="neon_crest">Neon Electric Crest</option>
                  <option value="minimal_luxe">Minimalist Luxe Crest</option>
                </select>
              </label>
            </div>

            <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
              <span>Song Rotation Mode</span>
              <select
                value={settings.songMode || "built_in"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    songMode: e.target.value as ReelsSettings["songMode"],
                  })
                }
                style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
              >
                <option value="built_in">Built-In Studio Beat + SFX</option>
                <option value="auto_rotate">Auto-Rotate Uploaded Song Playlist</option>
                <option value="pin_song">Pin One Uploaded Song</option>
              </select>
            </label>

            <label style={{ display: "grid", gap: "4px", fontSize: "13px" }}>
              <span>Built-In Music / Beat Preset</span>
              <select
                value={settings.audioPreset || "tamil_kuthu"}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    audioPreset: e.target.value as ReelsSettings["audioPreset"],
                  })
                }
                style={{ padding: "8px", borderRadius: "8px", border: "1px solid #d1d5db" }}
              >
                <option value="tamil_kuthu">Tamil Folk-Bass Kuthu + Cut SFX (Copyright-Safe)</option>
                <option value="flash_sfx">128 BPM Flash Drop + Whoosh SFX</option>
                <option value="pop_groove">Upbeat Commercial Pop Groove</option>
                <option value="custom">Use Uploaded Cloudinary Playlist</option>
              </select>
            </label>

            <div
              style={{
                padding: "10px",
                borderRadius: "8px",
                background: "#f9fafb",
                border: "1px dashed #d1d5db",
                fontSize: "12px",
                display: "grid",
                gap: "6px",
              }}
            >
              <strong>🎵 Multi-Song Cloudinary Playlist ({songs.length} / 100)</strong>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  style={{ fontSize: "11.5px", padding: "4px 9px", borderColor: "#ec4899", color: "#9d174d" }}
                  onClick={async () => {
                    setBusy(true);
                    setNotice("Batch-importing 25 trending 30s Tamil songs into playlist…");
                    try {
                      const res = await fetch("/api/admin/social/reels", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "batch_fetch_trending_songs", count: 25 }),
                      });
                      const d = await res.json().catch(() => ({}));
                      if (res.ok && d.ok) {
                        setNotice(`Imported ${d.addedCount || 0} active Tamil songs for Auto-Rotation.`);
                        await loadData();
                      } else {
                        setNotice(d.reason || d.error || "Batch import failed.");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  🚀 Batch Fill 25 Songs
                </button>
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  style={{ fontSize: "11.5px", padding: "4px 9px" }}
                  onClick={async () => {
                    setBusy(true);
                    setNotice("Fetching trending 30s Tamil song & auto-pinning for 3 days…");
                    try {
                      const res = await fetch("/api/admin/social/reels", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "fetch_trending_song_now" }),
                      });
                      const d = await res.json().catch(() => ({}));
                      if (res.ok && d.ok) {
                        setNotice(d.addedSong ? `Pinned for 3 days: ${d.addedSong.title}` : d.reason || "Updated.");
                        await loadData();
                      } else {
                        setNotice(d.reason || d.error || "Could not fetch trending audio.");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  ⚡ Fetch Trending 30s Tamil Song
                </button>
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  style={{ fontSize: "11.5px", padding: "4px 9px", borderColor: "#ec4899", color: "#9d174d" }}
                  onClick={async () => {
                    setBusy(true);
                    setNotice("Batch-importing 25 trending 30s Tamil songs into playlist…");
                    try {
                      const res = await fetch("/api/admin/social/reels", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "batch_fetch_trending_songs", count: 25 }),
                      });
                      const d = await res.json().catch(() => ({}));
                      if (res.ok && d.ok) {
                        setNotice(`Imported ${d.addedCount || 0} active Tamil songs for Auto-Rotation.`);
                        await loadData();
                      } else {
                        setNotice(d.reason || d.error || "Batch import failed.");
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  🚀 Batch Fill 25 Songs
                </button>
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  style={{ fontSize: "11.5px", padding: "4px 9px" }}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const res = await fetch("/api/admin/social/reels", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "activate_song_rotation" }),
                      });
                      const d = await res.json().catch(() => ({}));
                      if (res.ok && d.ok) {
                        setNotice(`Activated ${d.activatedCount || 0} songs into Auto-Rotation.`);
                        await loadData();
                      }
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  ♻️ Activate 100-Song Rotation
                </button>
              </div>
              <input
                type="file"
                accept="audio/*"
                multiple
                disabled={busy}
                onChange={(e) => handleMultiSongUpload(e.target.files)}
              />
              {(() => {
                const songPageSize = 10;
                const totalSongPages = Math.max(1, Math.ceil(songs.length / songPageSize));
                const safeSongPage = Math.min(Math.max(1, songPage), totalSongPages);
                const startIdx = (safeSongPage - 1) * songPageSize;
                const pagedSongs = songs.slice(startIdx, startIdx + songPageSize);
                return (
                  <>
                    {pagedSongs.map((song, idx) => (
                      <div
                        key={song.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "6px",
                          padding: "6px 8px",
                          background: "#fff",
                          borderRadius: "6px",
                          border: "1px solid #e5e7eb",
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>
                          #{startIdx + idx + 1} {song.title}
                          {song.durationSec ? ` (${song.durationSec}s)` : ""}
                        </span>
                        <div style={{ display: "flex", gap: "4px" }}>
                          <button
                            type="button"
                            className="btn outline"
                            style={{ padding: "3px 8px", fontSize: "11px" }}
                            onClick={async () => {
                              await fetch("/api/admin/social/reels", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  action: "save_settings",
                                  settings: { ...settings, songMode: "pin_song", pinnedSongId: song.id },
                                }),
                              });
                              loadData();
                            }}
                          >
                            {settings.pinnedSongId === song.id ? "Pinned" : "Pin"}
                          </button>
                          <button
                            type="button"
                            className="btn outline"
                            style={{ padding: "3px 8px", fontSize: "11px", color: "#dc2626" }}
                            onClick={async () => {
                              await fetch("/api/admin/social/reels", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ action: "delete_song", song: { id: song.id } }),
                              });
                              loadData();
                            }}
                          >
                            Del
                          </button>
                        </div>
                      </div>
                    ))}
                    {totalSongPages > 1 && (
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "4px" }}>
                        <span style={{ fontSize: "11.5px", color: "#4b5563" }}>
                          Showing {startIdx + 1}–{startIdx + pagedSongs.length} of {songs.length} (Page {safeSongPage}/{totalSongPages})
                        </span>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            className="btn outline"
                            disabled={safeSongPage <= 1}
                            style={{ padding: "3px 8px", fontSize: "11px" }}
                            onClick={() => setSongPage(Math.max(1, safeSongPage - 1))}
                          >
                            Prev
                          </button>
                          <button
                            type="button"
                            className="btn outline"
                            disabled={safeSongPage >= totalSongPages}
                            style={{ padding: "3px 8px", fontSize: "11px" }}
                            onClick={() => setSongPage(Math.min(totalSongPages, safeSongPage + 1))}
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
              {predictedSkillName && (
                <span style={{ color: "#3730a3", fontWeight: 600 }}>
                  🎬 Next Reel Skill: {predictedSkillName}
                </span>
              )}
              {status?.githubWorkerConfigured && (
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    const r = await fetch("/api/admin/social/reels", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ action: "dispatch_worker", workerMode: "prepare" }),
                    });
                    const d = await r.json().catch(() => ({}));
                    setNotice(d.ok ? "Path-A Motion Studio Worker triggered!" : d.reason || "Dispatch failed");
                    setBusy(false);
                  }}
                >
                  ⚡ Run Motion Studio Worker
                </button>
              )}
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button type="submit" className="btn" disabled={busy}>
                Save Reels Settings
              </button>
              <button
                type="button"
                className="btn outline"
                disabled={busy || !nextCandidate}
                onClick={() => triggerRun(true)}
              >
                Test 30s Dry-Run
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy || !nextCandidate}
                onClick={() => triggerRun(false)}
                style={{ background: "#16a34a", borderColor: "#16a34a" }}
              >
                Generate &amp; Post 30s Reel Now
              </button>
              {prepared?.stitched && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={triggerPublishPreparedOnly}
                  style={{ background: "#2563eb", borderColor: "#2563eb" }}
                >
                  Post Ready {prepared.renderEngine === "path_a_worker" ? "Cinema V3" : "Prepared"} Reel
                </button>
              )}
              {pendingIg && (
                <button
                  type="button"
                  className="btn outline"
                  disabled={busy}
                  onClick={triggerFinalizeIg}
                >
                  Finalize Pending IG
                </button>
              )}
            </div>
          </form>
        )}

        <div
          style={{
            padding: "16px",
            background: "var(--card, #fff)",
            border: "1px solid var(--line, #e5e7eb)",
            borderRadius: "10px",
            display: "grid",
            gap: "10px",
            alignContent: "start",
          }}
        >
          <strong style={{ fontSize: "15px" }}>👀 Next 6:00 AM Reel Preview</strong>
          {nextCandidate ? (
            <>
              <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
                <img
                  src={nextCandidate.imageUrl}
                  alt={nextCandidate.title}
                  style={{
                    width: "84px",
                    height: "84px",
                    objectFit: "cover",
                    borderRadius: "8px",
                    border: "1px solid #e5e7eb",
                  }}
                />
                <div style={{ fontSize: "13px" }}>
                  <div style={{ fontWeight: 700 }}>{nextCandidate.title}</div>
                  <div style={{ color: "#6b7280", fontSize: "12px" }}>
                    {nextCandidate.shop === "wholesale" ? "Wholesale" : "Hot Deals"} · {nextCandidate.kind} · {nextCandidate.category}
                  </div>
                  {nextCandidate.price && (
                    <div style={{ marginTop: "4px", fontWeight: 700, color: "#e66c35" }}>
                      ₹{nextCandidate.price}
                      {nextCandidate.mrp && nextCandidate.mrp > nextCandidate.price ? ` (MRP ₹${nextCandidate.mrp})` : ""}
                    </div>
                  )}
                </div>
              </div>
              <pre
                style={{
                  margin: 0,
                  padding: "10px",
                  borderRadius: "8px",
                  background: "#f9fafb",
                  border: "1px solid #e5e7eb",
                  fontSize: "12px",
                  whiteSpace: "pre-wrap",
                  fontFamily: "inherit",
                }}
              >
                {nextCaption}
              </pre>
              {lastVoiceScript && (
                <div
                  style={{
                    padding: "8px 10px",
                    borderRadius: "8px",
                    background: "#f0fdf4",
                    border: "1px solid #bbf7d0",
                    fontSize: "12px",
                    color: "#166534",
                  }}
                >
                  <strong>🎙️ AI Voiceover Script:</strong> {lastVoiceScript}
                </div>
              )}
              {lastPreviewUrl && (
                <div style={{ display: "grid", gap: "6px" }}>
                  <video
                    src={lastPreviewUrl}
                    controls
                    playsInline
                    style={{ width: "100%", maxHeight: "320px", borderRadius: "8px", background: "#000" }}
                  />
                  <a
                    href={lastPreviewUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: "12.5px", color: "#2563eb", fontWeight: 600 }}
                  >
                    ▶ Open Last Generated 30s+ MP4
                  </a>
                </div>
              )}
            </>
          ) : (
            <div style={{ fontSize: "13px", color: "#6b7280" }}>
              No active products or banners with images matched this filter.
            </div>
          )}

          <div
            style={{
              marginTop: "6px",
              padding: "10px",
              borderRadius: "8px",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              fontSize: "12px",
              color: "#334155",
            }}
          >
            <strong>cron-job.org Schedule (6:00 AM IST):</strong>
            <div>URL: <code>https://yagagroup.vercel.app/api/social/cron/daily-reels</code></div>
            <div>Schedule: <code>30 0 * * *</code> UTC (= 6:00 AM IST) · Header: <code>Authorization: Bearer &lt;CRON_SECRET&gt;</code></div>
          </div>
        </div>
      </div>

      <div
        style={{
          padding: "16px",
          background: "var(--card, #fff)",
          border: "1px solid var(--line, #e5e7eb)",
          borderRadius: "10px",
          display: "grid",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: "15px" }}>📜 Reels Auto-Post History ({history.length})</strong>
          {totalPages > 1 && (
            <div style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px" }}>
              <button type="button" className="btn outline" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                Prev
              </button>
              <span>
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                className="btn outline"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          )}
        </div>

        {pagedHistory.length === 0 ? (
          <div style={{ fontSize: "13px", color: "#6b7280" }}>No Reels posted yet.</div>
        ) : (
          <div style={{ display: "grid", gap: "8px" }}>
            {pagedHistory.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #e5e7eb",
                  display: "flex",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: "8px",
                  fontSize: "12.5px",
                }}
              >
                <div>
                  <strong>{item.title}</strong> ({item.category}) ·{" "}
                  <span style={{ color: "#6b7280" }}>{new Date(item.createdAt).toLocaleString()}</span>
                  <div style={{ marginTop: "4px", display: "flex", gap: "10px", flexWrap: "wrap" }}>
                    <span>IG: {item.instagram?.ok ? (item.instagram.skipped ? "Skipped" : "✓ Live") : `✕ ${item.instagram?.reason || "Failed"}`}</span>
                    <span>FB: {item.facebook?.ok ? (item.facebook.skipped ? "Skipped" : "✓ Live") : `✕ ${item.facebook?.reason || "Failed"}`}</span>
                    <span>
                      YT:{" "}
                      {!item.youtube
                        ? "Not run"
                        : item.youtube.accounts && item.youtube.accounts.length > 0
                          ? (() => {
                              const live = item.youtube.accounts.filter((a) => a.ok && !a.skipped && a.id).length;
                              return live > 0
                                ? `✓ ${live}/${item.youtube.accounts.length} Live`
                                : item.youtube.skipped
                                  ? `Skipped (${item.youtube.reason || "Off"})`
                                  : `✕ ${item.youtube.reason || "Failed"}`;
                            })()
                          : item.youtube.ok
                            ? item.youtube.skipped
                              ? `Skipped (${item.youtube.reason || "Off"})`
                              : "✓ Live"
                            : `✕ ${item.youtube.reason || "Failed"}`}
                    </span>
                    <span>WA Sent: {item.whatsapp?.sentCount ?? 0}</span>
                  </div>
                </div>
                <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
                  {item.videoUrl && (
                    <a href={item.videoUrl} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>
                      MP4
                    </a>
                  )}
                  {item.keyframeSheetUrl && (
                    <a href={item.keyframeSheetUrl} target="_blank" rel="noreferrer" style={{ color: "#7c3aed" }}>
                      Frames
                    </a>
                  )}
                  {item.instagram?.permalink && (
                    <a href={item.instagram.permalink} target="_blank" rel="noreferrer" style={{ color: "#db2777" }}>
                      IG Reel
                    </a>
                  )}
                  {item.facebook?.permalink && (
                    <a href={item.facebook.permalink} target="_blank" rel="noreferrer" style={{ color: "#1d4ed8" }}>
                      FB Reel
                    </a>
                  )}
                  {item.youtube?.accounts && item.youtube.accounts.length > 0
                    ? item.youtube.accounts
                        .filter((a) => a.ok && !a.skipped && a.permalink)
                        .map((a) => (
                          <a key={a.channelId} href={a.permalink} target="_blank" rel="noreferrer" style={{ color: "#dc2626" }}>
                            YT ({a.channelHandle || a.channelTitle})
                          </a>
                        ))
                    : item.youtube?.permalink && (
                        <a href={item.youtube.permalink} target="_blank" rel="noreferrer" style={{ color: "#dc2626" }}>
                          YT Short
                        </a>
                      )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Pill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      style={{
        padding: "3px 9px",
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
