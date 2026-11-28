/**
 * Lookie — MV3 Background Service Worker
 * Coordinates storage settings, streaming chat ports, screenshot capture, and context menus.
 */
importScripts("../shared/config.js", "./providers.js");

const STORAGE_KEY = "lookie_settings";

async function loadSettings() {
  const raw = await chrome.storage.local.get(STORAGE_KEY);
  return globalThis.LookieConfig.mergeSettings(raw[STORAGE_KEY]);
}

async function saveSettings(partial) {
  const current = await loadSettings();
  const next = globalThis.LookieConfig.mergeSettings({ ...current, ...partial });
  await chrome.storage.local.set({ [STORAGE_KEY]: next });
  await syncBadge(next.enabled);
  return next;
}

async function syncBadge(enabled) {
  try {
    await chrome.action.setBadgeText({ text: enabled ? "" : "OFF" });
    await chrome.action.setBadgeBackgroundColor({ color: "#27272A" });
  } catch {
    // Ignore badge updates if action unavailable
  }
}

async function dispatchToActiveTab(message) {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs?.[0];
  if (!tab?.id) return false;
  try {
    await chrome.tabs.sendMessage(tab.id, message);
    return true;
  } catch {
    return false;
  }
}

function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "lookie-ask-selection",
      title: "Ask Lookie about selection",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "lookie-ask-image",
      title: "Ask Lookie about image",
      contexts: ["image"]
    });
  });
}

chrome.runtime.onInstalled.addListener(async () => {
  const cfg = await loadSettings();
  await chrome.storage.local.set({ [STORAGE_KEY]: cfg });
  await syncBadge(cfg.enabled);
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(async () => {
  const cfg = await loadSettings();
  await syncBadge(cfg.enabled);
});

chrome.commands.onCommand.addListener(async (command) => {
  const cfg = await loadSettings();
  if (!cfg.enabled) return;
  if (command === "toggle-chat") {
    await dispatchToActiveTab({ type: "TOGGLE_DRAWER" });
  } else if (command === "screen-snip") {
    await dispatchToActiveTab({ type: "START_SNIP" });
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  const cfg = await loadSettings();
  if (!cfg.enabled) return;

  if (info.menuItemId === "lookie-ask-selection" && info.selectionText) {
    chrome.tabs.sendMessage(tab.id, {
      type: "ASK_SELECTION",
      text: info.selectionText
    }).catch(() => {});
  } else if (info.menuItemId === "lookie-ask-image" && info.srcUrl) {
    const img = await globalThis.LookieProviders.fetchImageAsBase64(info.srcUrl);
    if (img) {
      chrome.tabs.sendMessage(tab.id, {
        type: "ASK_IMAGE",
        image: img
      }).catch(() => {});
    }
  }
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "LOOKIE_CHAT_STREAM") return;

  let activeAbort = null;
  let disconnected = false;

  const safePost = (msg) => {
    if (disconnected) return;
    try {
      port.postMessage(msg);
    } catch {
      disconnected = true;
    }
  };

  port.onDisconnect.addListener(() => {
    disconnected = true;
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
  });

  port.onMessage.addListener(async (msg) => {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "ABORT") {
      if (activeAbort) {
        activeAbort.abort();
        activeAbort = null;
      }
      return;
    }

    if (msg.type !== "START") return;
    if (activeAbort) activeAbort.abort();
    activeAbort = new AbortController();

    try {
      const storedCfg = await loadSettings();
      const targetProvider = msg.overrideProvider || storedCfg.provider;
      const targetModel = msg.overrideModel || storedCfg.models[targetProvider];
      const nextReasoningByModel = { ...(storedCfg.reasoningByModel || {}) };
      if (msg.overrideReasoningLevel && targetModel) {
        nextReasoningByModel[targetModel] = msg.overrideReasoningLevel;
      }

      const effectiveCfg = globalThis.LookieConfig.mergeSettings({
        ...storedCfg,
        provider: targetProvider,
        models: msg.overrideModel
          ? { ...storedCfg.models, [targetProvider]: msg.overrideModel }
          : storedCfg.models,
        customModel: msg.overrideModel !== undefined ? "" : storedCfg.customModel,
        detailLevel: msg.overrideDetailLevel || storedCfg.detailLevel,
        reasoningLevel: msg.overrideReasoningLevel || storedCfg.reasoningLevel,
        reasoningByModel: nextReasoningByModel
      });

      let chunkCount = 0;
      await globalThis.LookieProviders.streamCompletion({
        cfg: effectiveCfg,
        messages: msg.messages || [],
        pageMeta: msg.pageMeta || {},
        signal: activeAbort.signal,
        onChunk: (delta) => {
          chunkCount++;
          safePost({ type: "CHUNK", text: delta });
        }
      });

      if (chunkCount === 0 && !activeAbort.signal.aborted) {
        safePost({ type: "ERROR", error: "The model returned an empty response." });
        return;
      }
      safePost({ type: "DONE" });
    } catch (err) {
      if (activeAbort?.signal?.aborted || err?.name === "AbortError") {
        safePost({ type: "ABORTED" });
      } else {
        safePost({ type: "ERROR", error: err?.message || "Streaming request failed." });
      }
    } finally {
      activeAbort = null;
    }
  });
});

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (!req || typeof req !== "object") return false;

  if (req.type === "GET_SETTINGS") {
    loadSettings().then((cfg) => sendResponse({ ok: true, settings: cfg }));
    return true;
  }

  if (req.type === "SET_ENABLED") {
    saveSettings({ enabled: Boolean(req.enabled) }).then(async (cfg) => {
      const tabs = await chrome.tabs.query({});
      for (const t of tabs) {
        if (t.id) {
          chrome.tabs.sendMessage(t.id, { type: "SETTINGS_UPDATED", settings: cfg }).catch(() => {});
        }
      }
      sendResponse({ ok: true, settings: cfg });
    });
    return true;
  }

  if (req.type === "CAPTURE_SNIP") {
    const windowId = sender?.tab?.windowId ?? chrome.windows.WINDOW_ID_CURRENT;
    chrome.tabs.captureVisibleTab(windowId, { format: "png" })
      .then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Capture failed" }));
    return true;
  }

  if (req.type === "FETCH_IMAGE_B64") {
    globalThis.LookieProviders.fetchImageAsBase64(req.url)
      .then((image) => sendResponse({ ok: Boolean(image), image }))
      .catch(() => sendResponse({ ok: false, image: null }));
    return true;
  }

  if (req.type === "TEST_CONNECTION") {
    globalThis.LookieProviders.testProviderConnection(req.settings || {})
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, error: err?.message || "Connection test failed." }));
    return true;
  }

  if (req.type === "LIST_MODELS") {
    globalThis.LookieProviders.listProviderModels(req.settings || {})
      .then((result) => sendResponse(result))
      .catch((err) => sendResponse({ ok: false, models: [], error: err?.message || "Model list failed." }));
    return true;
  }

  return false;
});
