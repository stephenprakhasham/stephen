// Content script injected into https://labs.google/* (Google Flow)
(function () {
  if (window.__yagaFlowBridge) return;
  window.__yagaFlowBridge = true;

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

  function collectGeneratedVideo() {
    const vids = Array.from(document.querySelectorAll("video"));
    for (let i = vids.length - 1; i >= 0; i--) {
      const v = vids[i];
      const src = v.currentSrc || v.src || v.querySelector("source")?.src || "";
      if (src) return src;
    }
    return "";
  }

  function mountBar() {
    if (document.getElementById("yaga-flow-bridge-bar")) return;
    const bar = document.createElement("div");
    bar.id = "yaga-flow-bridge-bar";
    bar.style.cssText =
      "position:fixed;right:18px;bottom:24px;z-index:2147483647;display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:16px;background:linear-gradient(145deg,#0f172a,#064e3b);border:1.5px solid rgba(94,234,212,.45);box-shadow:0 16px 40px rgba(0,0,0,.45);font-family:system-ui,sans-serif;color:#fff;max-width:260px";
    bar.innerHTML = `
      <div style="font-size:11px;font-weight:800;letter-spacing:.08em;color:#5eead4;display:flex;justify-content:space-between;align-items:center">
        <span>🎬 YAGA FLOW BRIDGE</span>
        <button id="yagaFlClose" style="border:0;background:transparent;color:#94a3b8;cursor:pointer;font-size:14px">×</button>
      </div>
      <div id="yagaFlStatus" style="font-size:11px;color:#cbd5e1;line-height:1.35">Generate your 9:16 video in Google Flow, then click below to send it straight to YAGA Ad Launcher.</div>
      <button id="yagaFlCopyPrompt" style="border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:8px 11px;background:rgba(255,255,255,.08);color:#fff;font-weight:700;font-size:11.5px;cursor:pointer">📋 Copy Video Prompt &amp; Ref Info</button>
      <button id="yagaFlSendVideo" style="border:0;border-radius:10px;padding:9px 11px;background:linear-gradient(135deg,#f59e0b,#ea580c);color:#fff;font-weight:800;font-size:12px;cursor:pointer">📥 Send Video (.mp4) to YAGA</button>
    `;
    document.body.appendChild(bar);

    document.getElementById("yagaFlClose").onclick = () => bar.remove();
    const st = document.getElementById("yagaFlStatus");

    document.getElementById("yagaFlCopyPrompt").onclick = async () => {
      const { pendingFlowPayload } = await chrome.storage.local.get("pendingFlowPayload");
      const prompt =
        pendingFlowPayload?.videoPrompt ||
        "9:16 vertical luxury commercial product video reveal, slow 360-degree studio camera orbit around the centered product, warm golden rim lighting, crisp focus, 8 seconds smooth motion, no text";
      await navigator.clipboard.writeText(prompt).catch(() => null);
      const ta = document.querySelector("textarea, [contenteditable='true']");
      if (ta) {
        if ("value" in ta) {
          ta.value = prompt;
          ta.dispatchEvent(new Event("input", { bubbles: true }));
        } else {
          ta.textContent = prompt;
        }
      }
      st.textContent = "✅ Video prompt pasted/copied! Upload your ChatGPT image as frame & click Generate.";
    };

    document.getElementById("yagaFlSendVideo").onclick = async () => {
      const vSrc = collectGeneratedVideo();
      if (!vSrc) {
        st.textContent = "⚠️ No generated <video> found on this page yet.";
        return;
      }
      st.textContent = "Packaging video for YAGA Admin…";
      const dataUrl = vSrc.startsWith("blob:") ? await urlToDataUrl(vSrc) : "";
      safeSend(
        {
          type: "FLOW_SEND_TO_YAGA",
          videoUrl: vSrc.startsWith("http") ? vSrc : "",
          videoDataUrl: dataUrl,
        },
        (res) => {
          st.textContent = res?.ok
            ? "✅ Sent Video to YAGA Admin Meta Ad Launcher!"
            : `❌ ${res?.error || "Could not reach YAGA Admin"}`;
        }
      );
    };
  }

  setInterval(mountBar, 2500);
  mountBar();
})();
