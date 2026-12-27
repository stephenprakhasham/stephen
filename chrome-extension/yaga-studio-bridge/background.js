// Background service worker coordinating Split-Screen Studio & 2-way messaging
const STORAGE_KEYS = {
  yagaTabId: "yagaTabId",
  pendingChatGptPrompt: "pendingChatGptPrompt",
  pendingFlowPayload: "pendingFlowPayload",
};

async function openOrFocusStudioUrl(url, senderTab) {
  const targetPrefix = url.startsWith("https://chatgpt.com")
    ? "https://chatgpt.com"
    : "https://labs.google";

  const existing = await chrome.tabs.query({ url: `${targetPrefix}/*` });
  if (existing && existing.length > 0) {
    const t = existing[0];
    await chrome.tabs.update(t.id, { active: true, url });
    if (t.windowId) await chrome.windows.update(t.windowId, { focused: true });
    return t;
  }

  // Open as a side-by-side split window if sender window dimensions are available
  if (senderTab?.windowId) {
    try {
      const win = await chrome.windows.get(senderTab.windowId);
      const totalW = win.width || 1440;
      const totalH = win.height || 900;
      const halfW = Math.max(520, Math.floor(totalW * 0.48));
      const leftW = Math.max(600, totalW - halfW);
      await chrome.windows.update(win.id, {
        left: win.left || 0,
        top: win.top || 0,
        width: leftW,
        height: totalH,
        state: "normal",
      });
      const createdWin = await chrome.windows.create({
        url,
        left: (win.left || 0) + leftW,
        top: win.top || 0,
        width: halfW,
        height: totalH,
        focused: true,
      });
      return createdWin.tabs?.[0] || null;
    } catch {
      // fallback to new tab
    }
  }
  return chrome.tabs.create({ url, active: true });
}

async function sendToYagaTab(payload) {
  const { yagaTabId } = await chrome.storage.local.get(STORAGE_KEYS.yagaTabId);
  let targetTab = null;
  if (yagaTabId) {
    targetTab = await chrome.tabs.get(yagaTabId).catch(() => null);
  }
  if (!targetTab) {
    const tabs = await chrome.tabs.query({ url: ["https://yagagroup.vercel.app/*", "http://localhost:3000/*"] });
    targetTab = tabs?.[0] || null;
  }
  if (!targetTab?.id) return { ok: false, error: "YAGA Admin tab not found. Open /yaga-hot-deals first." };
  await chrome.tabs.sendMessage(targetTab.id, payload);
  await chrome.tabs.update(targetTab.id, { active: true });
  if (targetTab.windowId) await chrome.windows.update(targetTab.windowId, { focused: true });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg?.type === "YAGA_REGISTER_TAB" && sender.tab?.id) {
      await chrome.storage.local.set({ [STORAGE_KEYS.yagaTabId]: sender.tab.id });
      sendResponse({ ok: true, tabId: sender.tab.id });
      return;
    }

    if (msg?.type === "YAGA_OPEN_CHATGPT") {
      if (sender.tab?.id) {
        await chrome.storage.local.set({ [STORAGE_KEYS.yagaTabId]: sender.tab.id });
      }
      await chrome.storage.local.set({
        [STORAGE_KEYS.pendingChatGptPrompt]: {
          prompt: msg.prompt || "",
          rawImageUrls: msg.rawImageUrls || [],
          ts: Date.now(),
        },
      });
      const q = msg.prompt ? `?q=${encodeURIComponent(msg.prompt)}` : "";
      const tab = await openOrFocusStudioUrl(`https://chatgpt.com/${q}`, sender.tab);
      sendResponse({ ok: true, tabId: tab?.id });
      return;
    }

    if (msg?.type === "YAGA_OPEN_FLOW") {
      if (sender.tab?.id) {
        await chrome.storage.local.set({ [STORAGE_KEYS.yagaTabId]: sender.tab.id });
      }
      await chrome.storage.local.set({
        [STORAGE_KEYS.pendingFlowPayload]: {
          videoPrompt: msg.videoPrompt || "",
          referenceImage: msg.referenceImage || "",
          ts: Date.now(),
        },
      });
      const tab = await openOrFocusStudioUrl("https://labs.google/fx/tools/flow", sender.tab);
      sendResponse({ ok: true, tabId: tab?.id });
      return;
    }

    if (msg?.type === "CHATGPT_SEND_TO_YAGA") {
      const res = await sendToYagaTab({
        type: "EXT_TO_YAGA_CAROUSEL",
        images: msg.images || [],
        adText: msg.adText || "",
      });
      sendResponse(res);
      return;
    }

    if (msg?.type === "CHATGPT_SEND_TO_FLOW") {
      await chrome.storage.local.set({
        [STORAGE_KEYS.pendingFlowPayload]: {
          videoPrompt: msg.videoPrompt || "",
          referenceImage: msg.referenceImage || "",
          ts: Date.now(),
        },
      });
      await openOrFocusStudioUrl("https://labs.google/fx/tools/flow", sender.tab);
      sendResponse({ ok: true });
      return;
    }

    if (msg?.type === "FLOW_SEND_TO_YAGA") {
      const res = await sendToYagaTab({
        type: "EXT_TO_YAGA_VIDEO",
        videoUrl: msg.videoUrl || "",
        videoDataUrl: msg.videoDataUrl || "",
      });
      sendResponse(res);
      return;
    }
  })().catch((err) => sendResponse({ ok: false, error: err?.message || "Bridge error" }));
  return true;
});
