// Content script injected into YAGA Admin (/yaga-hot-deals, /admin/whatsapp)
(function () {
  if (window.__yagaBridgeLoaded) return;
  window.__yagaBridgeLoaded = true;

  function announceReady() {
    window.postMessage({ source: "YAGA_STUDIO_BRIDGE", type: "YAGA_BRIDGE_READY", version: "1.0.0" }, "*");
    chrome.runtime.sendMessage({ type: "YAGA_REGISTER_TAB" }).catch(() => null);
  }

  announceReady();
  setInterval(announceReady, 5000);

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data || event.data.source !== "YAGA_ADMIN_UI") return;
    if (event.data.type === "YAGA_OPEN_CHATGPT") {
      chrome.runtime.sendMessage({
        type: "YAGA_OPEN_CHATGPT",
        prompt: event.data.prompt || "",
        rawImageUrls: event.data.rawImageUrls || [],
      });
    } else if (event.data.type === "YAGA_OPEN_FLOW") {
      chrome.runtime.sendMessage({
        type: "YAGA_OPEN_FLOW",
        videoPrompt: event.data.videoPrompt || "",
        referenceImage: event.data.referenceImage || "",
      });
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg?.type) return;
    if (msg.type === "EXT_TO_YAGA_CAROUSEL" || msg.type === "EXT_TO_YAGA_VIDEO") {
      window.postMessage({ source: "YAGA_STUDIO_BRIDGE", ...msg }, "*");
    }
  });
})();
