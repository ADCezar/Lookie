/**
 * Lookie Popup Settings Controller
 * Synchronizes local settings, live provider catalogs, theme switching, and quick tab actions.
 */
(function initLookiePopup() {
  "use strict";

  const C = window.LookieConfig;
  const STORAGE_KEY = "lookie_settings";

  const els = {
    html: document.documentElement,
    btnTheme: document.getElementById("btn-theme"),
    moonIcon: document.getElementById("icon-theme-moon"),
    sunIcon: document.getElementById("icon-theme-sun"),
    toggleEnabled: document.getElementById("toggle-enabled"),
    btnSideChat: document.getElementById("btn-side-chat"),
    btnScreenSnip: document.getElementById("btn-screen-snip"),
    providerBar: document.getElementById("provider-bar"),
    lblApiKey: document.getElementById("lbl-api-key"),
    helperStorage: document.getElementById("helper-storage"),
    inputApiKey: document.getElementById("input-api-key"),
    btnToggleKey: document.getElementById("btn-toggle-key"),
    eyeOpen: document.getElementById("icon-eye-open"),
    eyeOff: document.getElementById("icon-eye-off"),
    btnClearKey: document.getElementById("btn-clear-key"),
    customEndpointBox: document.getElementById("custom-endpoint-box"),
    endpointPresets: document.getElementById("endpoint-presets"),
    inputBaseUrl: document.getElementById("input-base-url"),
    selectModel: document.getElementById("select-model"),
    btnSyncModels: document.getElementById("btn-sync-models"),
    inputCustomModel: document.getElementById("input-custom-model"),
    rowCodeExec: document.getElementById("row-code-exec"),
    codeExecNote: document.getElementById("code-exec-note"),
    toggleCodeExec: document.getElementById("toggle-code-exec"),
    btnTestConn: document.getElementById("btn-test-conn"),
    connStatus: document.getElementById("conn-status"),
    personaBar: document.getElementById("persona-bar"),
    selectDetail: document.getElementById("select-detail"),
    rowReasoning: document.getElementById("row-reasoning"),
    reasoningNote: document.getElementById("reasoning-note"),
    selectReasoning: document.getElementById("select-reasoning"),
    toggleBubble: document.getElementById("toggle-bubble"),
    inputCustomContext: document.getElementById("input-custom-context"),
    selectSiteMode: document.getElementById("select-site-mode"),
    inputSiteList: document.getElementById("input-site-list"),
    btnSave: document.getElementById("btn-save")
  };

  let state = C.mergeSettings(C.DEFAULT_SETTINGS);
  let keyVisible = false;
  let statusResetTimer = null;

  function getMockBridge() {
    try {
      return window.__LOOKIE_MOCK_BRIDGE__ || (window.parent && window.parent !== window ? window.parent.__LOOKIE_MOCK_BRIDGE__ : null);
    } catch {
      return null;
    }
  }

  function hasChromeExt() {
    return typeof chrome !== "undefined" && Boolean(chrome?.runtime?.id);
  }

  async function storageGet() {
    const mock = getMockBridge();
    if (mock?.loadSettings) {
      return C.mergeSettings(await mock.loadSettings());
    }
    if (hasChromeExt() && chrome.storage?.local) {
      const data = await chrome.storage.local.get(STORAGE_KEY);
      return C.mergeSettings(data[STORAGE_KEY]);
    }
    return C.mergeSettings(C.DEFAULT_SETTINGS);
  }

  async function storageSet(nextCfg) {
    const clean = C.mergeSettings(nextCfg);
    const mock = getMockBridge();
    if (mock?.saveSettings) {
      await mock.saveSettings(clean);
      return clean;
    }
    if (hasChromeExt()) {
      try {
        const res = await chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", settings: clean });
        if (res?.ok && res.settings) {
          return C.mergeSettings(res.settings);
        }
      } catch {
        // Fallback to direct local storage write if worker is waking up
      }
      if (chrome.storage?.local) {
        await chrome.storage.local.set({ [STORAGE_KEY]: clean });
      }
    }
    return clean;
  }

  async function sendRuntime(msg) {
    const mock = getMockBridge();
    if (mock?.handleRuntime) {
      return mock.handleRuntime(msg, state);
    }
    if (hasChromeExt()) {
      return chrome.runtime.sendMessage(msg);
    }
    return { ok: false, error: "Extension runtime unavailable" };
  }

  async function sendToCurrentTab(msg) {
    const mock = getMockBridge();
    if (mock?.sendToTab) {
      mock.sendToTab(msg);
      return true;
    }
    if (!hasChromeExt() || !chrome.tabs) return false;
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs?.[0];
    if (!tab?.id) return false;
    try {
      await chrome.tabs.sendMessage(tab.id, msg);
      window.close();
      return true;
    } catch {
      setConnStatus("Reload webpage tab to activate", "warn");
      return false;
    }
  }

  function applyTheme(theme) {
    const mode = theme === "light" ? "light" : "dark";
    els.html.setAttribute("data-theme", mode);
    if (mode === "light") {
      els.moonIcon.classList.add("hidden");
      els.sunIcon.classList.remove("hidden");
    } else {
      els.moonIcon.classList.remove("hidden");
      els.sunIcon.classList.add("hidden");
    }
  }

  function setConnStatus(text, tone) {
    els.connStatus.textContent = text;
    els.connStatus.className = "conn-status mono" + (tone ? " " + tone : "");
  }

  function refreshProviderDots() {
    els.providerBar.querySelectorAll(".status-dot").forEach((dot) => {
      const pid = dot.getAttribute("data-dot");
      const hasKey = Boolean(state.apiKeys[pid]?.trim());
      const customLocal = pid === "custom" && C.isLocalhostUrl(state.customBaseUrl);
      dot.classList.remove("ready", "warn");
      if (hasKey || customLocal) {
        dot.classList.add("ready");
      } else if (pid === state.provider) {
        dot.classList.add("warn");
      }
    });
  }

  function populateModelsDropdown() {
    const pid = state.provider;
    const options = C.getModelsForProvider(state, pid);
    const activeValue = state.models[pid] || C.PROVIDERS[pid].defaultModel;

    while (els.selectModel.firstChild) {
      els.selectModel.removeChild(els.selectModel.firstChild);
    }

    let found = false;
    for (const item of options) {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.label || item.id;
      if (item.id === activeValue) found = true;
      els.selectModel.appendChild(opt);
    }

    if (!found && activeValue) {
      const customOpt = document.createElement("option");
      customOpt.value = activeValue;
      customOpt.textContent = activeValue;
      els.selectModel.appendChild(customOpt);
    }

    els.selectModel.value = activeValue;
    populateReasoningDropdown();
  }

  function populateReasoningDropdown() {
    const activeModel = C.resolveActiveModel(state);
    const support = C.getReasoningSupport(state.provider, activeModel, state);

    while (els.selectReasoning.firstChild) {
      els.selectReasoning.removeChild(els.selectReasoning.firstChild);
    }

    if (!support.supported || !support.levels.length) {
      const opt = document.createElement("option");
      opt.value = "auto";
      opt.textContent = "Default";
      els.selectReasoning.appendChild(opt);
      els.selectReasoning.value = "auto";
      els.selectReasoning.disabled = true;
      els.rowReasoning.classList.add("muted");
      els.reasoningNote.classList.remove("hidden");
      return;
    }

    els.selectReasoning.disabled = false;
    els.rowReasoning.classList.remove("muted");
    els.reasoningNote.classList.add("hidden");

    for (const lvl of support.levels) {
      const meta = C.REASONING_LEVELS[lvl] || { id: lvl, label: lvl };
      const opt = document.createElement("option");
      opt.value = meta.id;
      opt.textContent = meta.label;
      els.selectReasoning.appendChild(opt);
    }
    els.selectReasoning.value = C.resolveReasoningLevel(state, activeModel);
  }

  function refreshEndpointPills() {
    const cleanUrl = (els.inputBaseUrl.value || state.customBaseUrl || "").trim().replace(/\/+$/, "");
    els.endpointPresets.querySelectorAll(".mini-pill").forEach((pill) => {
      const pid = pill.getAttribute("data-endpoint");
      const meta = C.PROVIDERS.custom.presets.find((p) => p.id === pid);
      pill.classList.toggle("active", Boolean(meta && meta.baseUrl === cleanUrl));
    });
  }

  function renderUI() {
    applyTheme(state.theme);
    els.toggleEnabled.checked = state.enabled;

    // Providers
    els.providerBar.querySelectorAll(".seg-btn").forEach((btn) => {
      const isSelected = btn.getAttribute("data-provider") === state.provider;
      btn.classList.toggle("active", isSelected);
      btn.setAttribute("aria-pressed", String(isSelected));
    });
    refreshProviderDots();

    const pMeta = C.PROVIDERS[state.provider];
    els.lblApiKey.textContent = state.provider === "custom" ? "Bearer key" : "API key";
    els.inputApiKey.placeholder = pMeta.keyPlaceholder;
    els.inputApiKey.value = state.apiKeys[state.provider] || "";
    els.inputApiKey.type = keyVisible ? "text" : "password";
    els.eyeOpen.classList.toggle("hidden", keyVisible);
    els.eyeOff.classList.toggle("hidden", !keyVisible);

    // Custom provider endpoint controls
    if (state.provider === "custom") {
      els.customEndpointBox.classList.remove("hidden");
      els.inputBaseUrl.value = state.customBaseUrl;
      refreshEndpointPills();
    } else {
      els.customEndpointBox.classList.add("hidden");
    }

    // Models & override
    populateModelsDropdown();
    els.inputCustomModel.value = state.customModel || "";

    // Python code execution sandbox (active on Gemini)
    const supportsExec = Boolean(pMeta.supportsCodeExec);
    els.toggleCodeExec.checked = state.useCodeExec;
    els.toggleCodeExec.disabled = !supportsExec;
    els.rowCodeExec.classList.toggle("muted", !supportsExec);
    els.codeExecNote.classList.toggle("hidden", supportsExec);

    // Behavior
    els.personaBar.querySelectorAll(".seg-btn").forEach((btn) => {
      const isSelected = btn.getAttribute("data-persona") === state.persona;
      btn.classList.toggle("active", isSelected);
      btn.setAttribute("aria-checked", String(isSelected));
    });
    els.selectDetail.value = state.detailLevel;
    els.toggleBubble.checked = state.showSelectionBubble;
    els.inputCustomContext.value = state.customContext;
    els.selectSiteMode.value = state.siteFilterMode;
    els.inputSiteList.value = state.siteList;
  }

  function captureCurrentInputs() {
    state.enabled = els.toggleEnabled.checked;
    state.apiKeys[state.provider] = els.inputApiKey.value.trim();
    if (state.provider === "custom") {
      state.customBaseUrl = (els.inputBaseUrl.value || C.DEFAULT_SETTINGS.customBaseUrl).trim().replace(/\/+$/, "");
    }
    state.models[state.provider] = els.selectModel.value || C.PROVIDERS[state.provider].defaultModel;
    state.customModel = els.inputCustomModel.value.trim();
    state.useCodeExec = els.toggleCodeExec.checked;
    state.detailLevel = els.selectDetail.value;
    if (!els.selectReasoning.disabled && els.selectReasoning.value) {
      const activeModel = C.resolveActiveModel(state);
      state.reasoningLevel = els.selectReasoning.value;
      state.reasoningByModel = { ...(state.reasoningByModel || {}), [activeModel]: els.selectReasoning.value };
    }
    state.showSelectionBubble = els.toggleBubble.checked;
    state.customContext = els.inputCustomContext.value;
    state.siteFilterMode = els.selectSiteMode.value;
    state.siteList = els.inputSiteList.value;
  }

  async function ensureCustomOriginPermission() {
    if (state.provider !== "custom") return { ok: true };
    const base = C.resolveBaseUrl(state);
    let parsed;
    try {
      parsed = new URL(base);
    } catch {
      return { ok: false, invalidUrl: true, error: "Invalid Base URL (use http:// or https://)" };
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, invalidUrl: true, error: "Invalid Base URL (use http:// or https://)" };
    }
    if (!hasChromeExt() || !chrome.permissions) return { ok: true };
    try {
      const origin = parsed.origin + "/*";
      const already = await chrome.permissions.contains({ origins: [origin] });
      if (already) return { ok: true };
      const granted = await chrome.permissions.request({ origins: [origin] });
      return granted
        ? { ok: true }
        : { ok: false, invalidUrl: false, error: "Host permission required for custom URL" };
    } catch {
      return { ok: false, invalidUrl: false, error: "Host permission required for custom URL" };
    }
  }

  // Event Listeners
  els.btnTheme.addEventListener("click", async () => {
    captureCurrentInputs();
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme(state.theme);
    await storageSet(state);
  });

  els.toggleEnabled.addEventListener("change", async () => {
    captureCurrentInputs();
    await storageSet(state);
  });

  els.btnSideChat.addEventListener("click", () => {
    sendToCurrentTab({ type: "TOGGLE_DRAWER" });
  });

  els.btnScreenSnip.addEventListener("click", () => {
    sendToCurrentTab({ type: "START_SNIP" });
  });

  async function maybeAutoSyncActiveProvider() {
    if (!hasChromeExt()) return;
    const requestedProvider = state.provider;
    try {
      const res = await sendRuntime({ type: "AUTO_SYNC_MODELS", provider: requestedProvider });
      if (res?.synced && res.settings) {
        state.fetchedModels = {
          ...(state.fetchedModels || {}),
          [requestedProvider]: res.settings.fetchedModels?.[requestedProvider] || []
        };
        state.modelSyncAt = {
          ...(state.modelSyncAt || {}),
          [requestedProvider]: res.settings.modelSyncAt?.[requestedProvider] || Date.now()
        };
        if (state.provider === requestedProvider) {
          populateModelsDropdown();
          if (els.connStatus.textContent === "Not tested yet") {
            setConnStatus(`Auto-synced ${res.count} models`, "ok");
          }
        }
      }
    } catch {
      // Ignore silent auto-sync errors
    }
  }

  els.providerBar.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-provider]");
    if (!btn) return;
    captureCurrentInputs();
    state.provider = btn.getAttribute("data-provider");
    setConnStatus("Not tested yet", "");
    renderUI();
    maybeAutoSyncActiveProvider();
  });

  els.btnToggleKey.addEventListener("click", () => {
    keyVisible = !keyVisible;
    els.inputApiKey.type = keyVisible ? "text" : "password";
    els.eyeOpen.classList.toggle("hidden", keyVisible);
    els.eyeOff.classList.toggle("hidden", !keyVisible);
  });

  els.btnClearKey.addEventListener("click", () => {
    els.inputApiKey.value = "";
    state.apiKeys[state.provider] = "";
    refreshProviderDots();
    els.inputApiKey.focus();
  });

  els.inputApiKey.addEventListener("input", () => {
    state.apiKeys[state.provider] = els.inputApiKey.value.trim();
    refreshProviderDots();
  });

  els.endpointPresets.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-endpoint]");
    if (!btn) return;
    const pid = btn.getAttribute("data-endpoint");
    const preset = C.PROVIDERS.custom.presets.find((p) => p.id === pid);
    if (!preset) return;
    state.customBaseUrl = preset.baseUrl;
    state.models.custom = preset.defaultModel;
    els.inputBaseUrl.value = preset.baseUrl;
    refreshEndpointPills();
    populateModelsDropdown();
    refreshProviderDots();
  });

  els.inputBaseUrl.addEventListener("input", () => {
    state.customBaseUrl = els.inputBaseUrl.value.trim();
    refreshEndpointPills();
    refreshProviderDots();
  });

  els.selectModel.addEventListener("change", () => {
    state.models[state.provider] = els.selectModel.value;
    populateReasoningDropdown();
  });

  els.inputCustomModel.addEventListener("input", () => {
    state.customModel = els.inputCustomModel.value.trim();
    populateReasoningDropdown();
  });

  els.selectReasoning.addEventListener("change", () => {
    const activeModel = C.resolveActiveModel(state);
    state.reasoningLevel = els.selectReasoning.value;
    state.reasoningByModel = { ...(state.reasoningByModel || {}), [activeModel]: els.selectReasoning.value };
  });

  els.btnSyncModels.addEventListener("click", async () => {
    captureCurrentInputs();
    const perm = await ensureCustomOriginPermission();
    if (!perm.ok) {
      setConnStatus(perm.error, "err");
      return;
    }
    els.btnSyncModels.classList.add("spinning");
    setConnStatus("Syncing models...", "");
    try {
      const res = await sendRuntime({ type: "LIST_MODELS", settings: state });
      if (res?.ok && Array.isArray(res.models) && res.models.length) {
        state.fetchedModels[state.provider] = res.models;
        state.modelSyncAt = { ...(state.modelSyncAt || {}), [state.provider]: Date.now() };
        populateModelsDropdown();
        await storageSet(state);
        setConnStatus(`Synced ${res.models.length} models`, "ok");
      } else {
        setConnStatus(res?.error || "Sync unavailable", "warn");
      }
    } finally {
      els.btnSyncModels.classList.remove("spinning");
    }
  });

  els.btnTestConn.addEventListener("click", async () => {
    captureCurrentInputs();
    const perm = await ensureCustomOriginPermission();
    if (!perm.ok) {
      setConnStatus(perm.error, "err");
      return;
    }
    els.btnTestConn.disabled = true;
    setConnStatus("Testing...", "");
    try {
      const res = await sendRuntime({ type: "TEST_CONNECTION", settings: state });
      if (res?.ok) {
        setConnStatus(`200 OK · ${res.latencyMs ?? 0}ms`, "ok");
      } else {
        setConnStatus(res?.error || "Connection failed", "err");
      }
    } finally {
      els.btnTestConn.disabled = false;
    }
  });

  els.personaBar.addEventListener("click", (ev) => {
    const btn = ev.target.closest("[data-persona]");
    if (!btn) return;
    state.persona = btn.getAttribute("data-persona");
    els.personaBar.querySelectorAll(".seg-btn").forEach((item) => {
      const isSelected = item === btn;
      item.classList.toggle("active", isSelected);
      item.setAttribute("aria-checked", String(isSelected));
    });
  });

  els.btnSave.addEventListener("click", async () => {
    captureCurrentInputs();
    const perm = await ensureCustomOriginPermission();
    if (!perm.ok && perm.invalidUrl) {
      setConnStatus(perm.error, "err");
      return;
    }
    state = await storageSet(state);
    refreshProviderDots();
    if (!perm.ok) {
      setConnStatus(perm.error, "warn");
    }
    els.btnSave.textContent = "Settings saved";
    if (statusResetTimer) clearTimeout(statusResetTimer);
    statusResetTimer = setTimeout(() => {
      els.btnSave.textContent = "Save settings";
    }, 1500);
  });

  async function init() {
    state = await storageGet();
    renderUI();
    maybeAutoSyncActiveProvider();
  }

  init();
})();
