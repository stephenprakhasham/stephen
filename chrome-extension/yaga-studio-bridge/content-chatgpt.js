// Content script injected into https://chatgpt.com/*
(function () {
  if (window.__yagaChatGptBridge) return;
  window.__yagaChatGptBridge = true;

  function safeSend(payload, cb) {
    try {
      if (!chrome?.runtime?.id) return cb?.({ ok: false, error: "Extension reloaded — refresh this page (F5)." });
      chrome.runtime.sendMessage(payload, (res) => cb?.(res));
    } catch {
      cb?.({ ok: false, error: "Extension reloaded — refresh this page (F5)." });
    }
  }

  async function urlToDataUrl(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) return url;
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const fr = new FileReader();
        fr.onloadend = () => resolve(typeof fr.result === "string" ? fr.result : url);
        fr.onerror = () => resolve(url);
        fr.readAsDataURL(blob);
      });
    } catch {
      return url;
    }
  }

  function collectGeneratedImages() {
    const imgs = Array.from(
      document.querySelectorAll(
        'article img[src*="oaiusercontent"], article img[src^="blob:"], article img[alt*="Generated"], main img[src*="files.oaiusercontent"]'
      )
    );
    const seen = new Set();
    const out = [];
    for (const im of imgs) {
      const src = im.currentSrc || im.src || "";
      if (!src || seen.has(src)) continue;
      if ((im.naturalWidth || 0) >= 200 || src.startsWith("blob:") || src.includes("oaiusercontent")) {
        seen.add(src);
        out.push(src);
      }
    }
    return out.slice(-10);
  }

  function collectLatestAssistantText() {
    const msgs = Array.from(document.querySelectorAll('[data-message-author-role="assistant"]'));
    const last = msgs[msgs.length - 1];
    return last ? (last.innerText || "").trim() : "";
  }

  function mountBar() {
    if (document.getElementById("yaga-chatgpt-bridge-bar")) return;
    const bar = document.createElement("div");
    bar.id = "yaga-chatgpt-bridge-bar";
    bar.style.cssText =
      "position:fixed;right:18px;bottom:86px;z-index:2147483647;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:16px;background:linear-gradient(145deg,#0f172a,#1e1b4b);border:1.5px solid rgba(94,234,212,.45);box-shadow:0 16px 40px rgba(0,0,0,.45);font-family:system-ui,sans-serif;color:#fff;max-width:255px";
    bar.innerHTML = `
      <div style="font-size:11px;font-weight:800;letter-spacing:.08em;color:#5eead4;display:flex;justify-content:space-between;align-items:center">
        <span>⚡ YAGA STUDIO BRIDGE</span>
        <button id="yagaCgClose" style="border:0;background:transparent;color:#94a3b8;cursor:pointer;font-size:14px">×</button>
      </div>
      <div id="yagaCgStatus" style="font-size:11px;color:#cbd5e1;line-height:1.35">Speak with Mic or drop raw photos, then send generated outputs back to YAGA Admin.</div>
      <button id="yagaCgSendCarousel" style="border:0;border-radius:10px;padding:9px 11px;background:linear-gradient(135deg,#10b981,#059669);color:#fff;font-weight:800;font-size:12px;cursor:pointer">📥 Send Images + Copy to YAGA</button>
      <button id="yagaCgSendFlow" style="border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:8px 11px;background:rgba(255,255,255,.08);color:#fff;font-weight:700;font-size:11.5px;cursor:pointer">🎬 Send Best Image to Google Flow</button>
    `;
    document.body.appendChild(bar);

    document.getElementById("yagaCgClose").onclick = () => bar.remove();
    const st = document.getElementById("yagaCgStatus");

    document.getElementById("yagaCgSendCarousel").onclick = async () => {
      st.textContent = "Collecting generated images & ad copy…";
      const urls = collectGeneratedImages();
      const adText = collectLatestAssistantText();
      if (!urls.length && !adText) {
        st.textContent = "⚠️ No generated images or text found yet.";
        return;
      }
      const dataUrls = await Promise.all(urls.map(urlToDataUrl));
      safeSend(
        { type: "CHATGPT_SEND_TO_YAGA", images: dataUrls, adText },
        (res) => {
          st.textContent = res?.ok
            ? `✅ Sent ${dataUrls.length} image(s) + copy to YAGA Admin!`
            : `❌ ${res?.error || "Could not reach YAGA Admin"}`;
        }
      );
    };

    document.getElementById("yagaCgSendFlow").onclick = async () => {
      const urls = collectGeneratedImages();
      if (!urls.length) {
        st.textContent = "⚠️ Generate an image in ChatGPT first.";
        return;
      }
      const best = await urlToDataUrl(urls[urls.length - 1]);
      safeSend(
        {
          type: "CHATGPT_SEND_TO_FLOW",
          referenceImage: best,
          videoPrompt:
            "9:16 vertical luxury commercial product video reveal, slow 360-degree studio camera orbit around the centered product, warm golden rim lighting, crisp focus, 8 seconds smooth motion, no text",
        },
        () => {
          st.textContent = "✅ Opened Google Flow with reference image!";
        }
      );
    };
  }

  setInterval(mountBar, 2500);
  mountBar();
})();
