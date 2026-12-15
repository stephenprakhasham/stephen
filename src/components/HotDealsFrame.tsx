"use client";

import { useEffect } from "react";

export default function HotDealsFrame({ src }: { src: string }) {
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === "ym-nav" && e.data.path) {
        window.location.href = e.data.path;
        return;
      }
      if (e.data?.type === "ym-category") {
        const cat = e.data.category;
        const u = new URL(window.location.href);
        if (!cat || cat === "All") u.searchParams.delete("category");
        else u.searchParams.set("category", cat);
        window.history.replaceState(null, "", u);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  return (
    <iframe
      src={src}
      title="YAGA'S MART — Special Offers"
      allow="microphone *; autoplay *; clipboard-write *"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        border: "none",
        display: "block",
        zIndex: 9999,
        background: "#07080d",
      }}
    />
  );
}