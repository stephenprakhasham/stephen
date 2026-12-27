// Content script injected into YAGA Admin (/yaga-hot-deals, /admin/whatsapp)
(function () {
  if (window.__yagaBridgeLoaded) return;
  window.__yagaBridgeLoaded = true;

  let timer = null;
  function announceReady() {
    try {
      if (!chrome?.runtime?.id) {
        if (timer) clearInterval(timer);
        return;
      }
      document.documentElement.dataset.yagaBridge = "1";
      window.postMessage({ source: "YAGA_STUDIO_BRIDGE", type: "YAGA_BRIDGE_READY", version: "1.0.0" }, "*");
      Promise.resolve(chrome.runtime.sendMessage({ type: "YAGA_REGISTER_TAB" })).catch(() => null);
    } catch {
      if (timer) clearInterval(timer);
    }
  }

  announceReady();
  timer = setInterval(announceReady, 2500);

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.source !== "YAGA_ADMIN_UI") return;
    try {
      if (!chrome?.runtime?.id) return;
      if (event.data.type === "YAGA_PING_BRIDGE") {
        announceReady();
      } else if (event.data.type === "YAGA_OPEN_CHATGPT") {
        Promise.resolve(chrome.runtime.sendMessage({
          type: "YAGA_OPEN_CHATGPT",
          prompt: event.data.prompt || "",
          rawImageUrls: event.data.rawImageUrls || [],
        })).catch(() => null);
      } else if (event.data.type === "YAGA_OPEN_FLOW") {
        Promise.resolve(chrome.runtime.sendMessage({
          type: "YAGA_OPEN_FLOW",
          videoPrompt: event.data.videoPrompt || "",
          referenceImage: event.data.referenceImage || "",
        })).catch(() => null);
      }
    } catch {
      // ignore invalidated context
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg?.type) return;
    if (msg.type === "EXT_TO_YAGA_CAROUSEL" || msg.type === "EXT_TO_YAGA_VIDEO") {
      window.postMessage({ source: "YAGA_STUDIO_BRIDGE", ...msg }, "*");
    }
  });
})();
