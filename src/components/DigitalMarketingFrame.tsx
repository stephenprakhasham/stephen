"use client";

import { useEffect, useState } from "react";

export default function DigitalMarketingFrame() {
  const [src, setSrc] = useState("/digital-marketing/index.html");

  useEffect(() => {
    const hash = window.location.hash || "";
    if (hash) {
      setSrc(`/digital-marketing/index.html${hash}`);
    }
  }, []);

  return (
    <iframe
      src={src}
      title="YagaDigiNexus"
      allow="microphone *; autoplay *; clipboard-write"
      style={{
        position: "fixed",
        inset: 0,
        width: "100%",
        height: "100%",
        border: "none",
        display: "block",
        zIndex: 9999,
        background: "#0d1221",
      }}
    />
  );
}
