"use client";

import { useCallback, useEffect, useState } from "react";

interface QuickPostResult {
  target: string;
  accountId: string;
  ok: boolean;
  id?: string;
  permalink?: string;
  reason?: string;
}

interface QuickPostHistory {
  id: string;
  caption: string;
  imageUrls: string[];
  targets: string[];
  createdAt: string;
  results: QuickPostResult[];
}

const CAPTION_TEMPLATES = [
  {
    label: "🔥 Wholesale Deal",
    text: "🔥 YAGA WHOLESALE MEGA OFFER!\n📱 Mobile Accessories & Gadgets — Direct Wholesale Price!\n✅ MOQ: 5 Pcs | Free Delivery All Over Tamil Nadu\n📲 WhatsApp Order: +91 97876 08569\n🌐 https://yagagroup.vercel.app/yagawholesale",
  },
  {
    label: "✨ Festival Special",
    text: "✨ YAGA'S MART சிறப்பு சலுகை! 🎉\n🎁 Best Quality · Best Price · 100% Cash on Delivery\n📲 Order on WhatsApp: +91 97876 08569\n🌐 https://yagagroup.vercel.app/yaga-hot-deals",
  },
  {
    label: "🆕 New Arrival",
    text: "🆕 JUST LANDED AT YAGA'S MART!\n💥 Limited Stock — Book Yours Today!\n📲 DM or WhatsApp: +91 97876 08569",
  },
];

export function QuickPostComposerPanel() {
  const [files, setFiles] = useState<File[]>([]);
  const [imageUrlsText, setImageUrlsText] = useState("");
  const [caption, setCaption] = useState("");
  const [postToIgFeed, setPostToIgFeed] = useState(true);
  const [postToIgStory, setPostToIgStory] = useState(false);
  const [postToFbFeed, setPostToFbFeed] = useState(true);
  const [postToFbStory, setPostToFbStory] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");
  const [lastResults, setLastResults] = useState<QuickPostResult[]>([]);
  const [history, setHistory] = useState<QuickPostHistory[]>([]);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/social/quick-post", { cache: "no-store" });
      const data = await res.json();
      if (res.ok && data.ok) setHistory(data.history || []);
    } catch {
      // ignore initial history fetch error
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!files.length && !imageUrlsText.trim()) {
      setError("Please select 1–10 images or paste at least 1 image URL.");
      return;
    }
    if (!postToIgFeed && !postToIgStory && !postToFbFeed && !postToFbStory) {
      setError("Please select at least 1 target (IG Feed, IG Story, FB Feed, or FB Story).");
      return;
    }
    setPublishing(true);
    setError("");
    setLastResults([]);
    try {
      const form = new FormData();
      form.append("caption", caption);
      form.append("imageUrls", imageUrlsText);
      form.append("postToIgFeed", String(postToIgFeed));
      form.append("postToIgStory", String(postToIgStory));
      form.append("postToFbFeed", String(postToFbFeed));
      form.append("postToFbStory", String(postToFbStory));
      for (const f of files.slice(0, 10)) {
        form.append("files", f);
      }
      const res = await fetch("/api/admin/social/quick-post", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Publish failed");
      setLastResults(data.results || []);
      setFiles([]);
      setImageUrlsText("");
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to publish");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: "16px" }}>
      <form onSubmit={handlePublish} className="card" style={{ padding: "16px", display: "grid", gap: "14px" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "18px" }}>
            📸 One-Click Image / Carousel / Story Post Composer
          </h2>
          <p style={{ margin: "4px 0 0", fontSize: "13px", opacity: 0.78 }}>
            Upload 1 image for a single post/story, or 2–10 images for an Instagram Carousel &amp; Facebook Multi-Photo post across all connected accounts.
          </p>
        </div>

        <div style={{ display: "grid", gap: "6px" }}>
          <label style={{ fontSize: "13px", fontWeight: 600 }}>
            Upload Images (1–10 JPG/PNG files)
          </label>
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 10))}
          />
          {files.length > 0 ? (
            <div style={{ fontSize: "12px", opacity: 0.8 }}>
              Selected {files.length} file(s): {files.map((f) => f.name).join(", ")}
            </div>
          ) : null}
        </div>

        <div style={{ display: "grid", gap: "6px" }}>
          <label style={{ fontSize: "13px", fontWeight: 600 }}>
            Or Paste Image URLs (optional, one per line)
          </label>
          <textarea
            rows={2}
            value={imageUrlsText}
            onChange={(e) => setImageUrlsText(e.target.value)}
            placeholder="https://res.cloudinary.com/.../offer.jpg"
            style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
          />
        </div>

        <div style={{ display: "grid", gap: "6px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <label style={{ fontSize: "13px", fontWeight: 600 }}>
              Tamil / English Caption
            </label>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {CAPTION_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  className="btn outline"
                  style={{ padding: "4px 10px", fontSize: "11px" }}
                  onClick={() => setCaption(tpl.text)}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            rows={4}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Write your Tamil / English offer caption with WhatsApp link..."
            style={{ padding: "10px 12px", borderRadius: "8px", border: "1px solid var(--line, #d1d5db)" }}
          />
        </div>

        <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", fontSize: "13px" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <input type="checkbox" checked={postToIgFeed} onChange={(e) => setPostToIgFeed(e.target.checked)} />
            Instagram Feed / Carousel
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <input type="checkbox" checked={postToIgStory} onChange={(e) => setPostToIgStory(e.target.checked)} />
            Instagram Story (1st image)
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <input type="checkbox" checked={postToFbFeed} onChange={(e) => setPostToFbFeed(e.target.checked)} />
            Facebook Page Post / Multi-Photo
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <input type="checkbox" checked={postToFbStory} onChange={(e) => setPostToFbStory(e.target.checked)} />
            Facebook Page Story (1st image)
          </label>
        </div>

        {error ? (
          <div style={{ color: "#b91c1c", fontSize: "13px", fontWeight: 600 }}>{error}</div>
        ) : null}

        <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
          <button type="submit" className="btn" disabled={publishing}>
            {publishing ? "Publishing to Meta..." : "🚀 Publish Now to Selected Channels"}
          </button>
        </div>

        {lastResults.length > 0 ? (
          <div style={{ display: "grid", gap: "6px", fontSize: "12px", marginTop: "6px" }}>
            {lastResults.map((r, i) => (
              <div
                key={i}
                style={{
                  padding: "6px 10px",
                  borderRadius: "6px",
                  background: r.ok ? "#f0fdf4" : "#fef2f2",
                  color: r.ok ? "#166534" : "#991b1b",
                }}
              >
                {r.ok ? "✅" : "❌"} <strong>{r.target}</strong> ({r.accountId}):{" "}
                {r.ok ? (r.permalink ? <a href={r.permalink} target="_blank" rel="noreferrer">View Post ↗</a> : `Published (${r.id})`) : r.reason}
              </div>
            ))}
          </div>
        ) : null}
      </form>

      {history.length > 0 ? (
        <div className="card" style={{ padding: "16px", display: "grid", gap: "10px" }}>
          <h3 style={{ margin: 0, fontSize: "15px" }}>Recent Quick Posts</h3>
          {history.slice(0, 5).map((h) => (
            <div key={h.id} style={{ fontSize: "12px", borderTop: "1px solid #e5e7eb", paddingTop: "8px" }}>
              <div>
                <strong>{h.targets.join(", ")}</strong> ·{" "}
                {new Date(h.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
              </div>
              <div style={{ opacity: 0.78 }}>{h.caption.slice(0, 120)}</div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
