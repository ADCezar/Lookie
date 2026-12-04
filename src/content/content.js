/**
 * Lookie — Isolated Content Script
 * Hosts calm Side Chat Drawer, Selection Bubble, and Alt+A Screen-Snip Overlay inside Shadow DOM.
 */
(function initLookieContent() {
  "use strict";

  if (window.__lookieMounted) return;
  window.__lookieMounted = true;

  const C = globalThis.LookieConfig;
  const M = globalThis.LookieMarkdown;
  const D = globalThis.LookieDomAgent;
  const STORAGE_KEY = "lookie_settings";
  const STORAGE_CHATS_KEY = "lookie_chats_v1";
  const PREVIEW_CHATS_KEY = "lookie_preview_chats_v1";
  const MAX_CHATS = 30;
  const MAX_MSGS_PER_CHAT = 40;

  let settings = C.mergeSettings(C.DEFAULT_SETTINGS);
  let messages = []; // { id, role: "user"|"assistant", text, attachments: [], modelLabel, streaming, error }
  let activeChatId = null;
  let historyOpen = false;
  let chatInitDone = false;
  let chatSaveQueue = Promise.resolve();
  let pendingAttachments = []; // { id, kind: "image"|"text", name, size, mimeType, data, text, previewUrl }
  let drawerOpen = false;
  let isStreaming = false;
  let activePort = null;
  let mockStreamAbort = null;
  let lastCommandTrigger = 0;
  let lastSelectionText = "";
  let editorState = { found: false, kind: "", readOnly: false };

  // Mount Shadow DOM host safely
  const host = document.createElement("div");
  host.id = "lookie-assistant-host";
  host.style.all = "initial";
  const shadowMode = window.__LOOKIE_TEST_OPEN_SHADOW__ ? "open" : "closed";
  const shadow = host.attachShadow({ mode: shadowMode });

  function getRootMount() {
    return document.documentElement || document.body;
  }

  function ensureHostMounted() {
    const mount = getRootMount();
    if (mount && !host.isConnected) {
      mount.appendChild(host);
    }
  }

  // Inline SVG icon helper (1.5px stroke, strictly zero sparkles or neon)
  function svgEl(markup, cls) {
    const tpl = document.createElement("template");
    tpl.innerHTML = markup.trim();
    const el = tpl.content.firstChild;
    if (cls && el) el.setAttribute("class", cls);
    return el;
  }

  const ICONS = {
    mark: `<svg width="20" height="15" viewBox="0 0 22 17" fill="none"><rect x="1" y="1" width="20" height="15" rx="7.5" stroke="currentColor" stroke-width="1.5"/><line x1="8.75" y1="6" x2="8.75" y2="11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="13.25" y1="6" x2="13.25" y2="11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
    markLarge: `<svg width="34" height="26" viewBox="0 0 22 17" fill="none"><rect x="1" y="1" width="20" height="15" rx="7.5" stroke="currentColor" stroke-width="1.35"/><line x1="8.75" y1="6" x2="8.75" y2="11" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/><line x1="13.25" y1="6" x2="13.25" y2="11" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`,
    snip: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M9 12h6M12 9v6"/></svg>`,
    exportMd: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>`,
    trash: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`,
    plus: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>`,
    history: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>`,
    moon: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
    sun: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
    close: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
    paperclip: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`,
    code: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
    arrowUp: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>`,
    stopSquare: `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>`,
    chevronDown: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
    globe: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>`,
    pointer: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m4 4 7.07 17 2.51-7.39L21 11.07z"/><path d="m13 13 6 6"/></svg>`,
    layers: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 12-8.58 3.91a2 2 0 0 1-1.66 0L3 12"/><path d="m22 17-8.58 3.91a2 2 0 0 1-1.66 0L3 17"/></svg>`,
    alignLeft: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="21" x2="3" y1="6" y2="6"/><line x1="15" x2="3" y1="12" y2="12"/><line x1="17" x2="3" y1="18" y2="18"/></svg>`,
    cpu: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="16" x="4" y="4" rx="2"/><rect width="6" height="6" x="9" y="9" rx="1"/><path d="M15 2v2M15 20v2M2 15h2M2 9h2M20 15h2M20 9h2M9 2v2M9 20v2"/></svg>`
  };

  // Shadow DOM Stylesheet matching Figma Settings aesthetic (#111113 / #18181B + crisp Light mode)
  const styleEl = document.createElement("style");
  styleEl.textContent = `
    :host {
      all: initial;
      font-family: "Inter", "Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }

    .lk-root {
      --bg: #111113;
      --surface: #18181B;
      --surface-hover: #202024;
      --surface-pill: #232328;
      --divider: rgba(255, 255, 255, 0.08);
      --focus-ring: rgba(255, 255, 255, 0.42);
      --text: #EDEDEF;
      --text-secondary: #8A8A93;
      --text-muted: #85858F;
      --cta-bg: #F4F4F5;
      --cta-hover: #FFFFFF;
      --cta-text: #111113;
      --sage: #34D399;
      --sage-text: #34D399;
      --amber: #E5A93C;
      --danger: #F87171;
      --code-bg: #161619;
      --sans: "Inter", "Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --mono: "JetBrains Mono", "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      color: var(--text);
      font-family: var(--sans);
      font-size: 13.5px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    .lk-root[data-theme="light"] {
      --bg: #FAFAFA;
      --surface: #F0F0F3;
      --surface-hover: #E7E7EC;
      --surface-pill: #FFFFFF;
      --divider: rgba(24, 24, 27, 0.09);
      --focus-ring: rgba(24, 24, 27, 0.42);
      --text: #18181B;
      --text-secondary: #52525B;
      --text-muted: #5C5C66;
      --cta-bg: #18181B;
      --cta-hover: #27272A;
      --cta-text: #FAFAFA;
      --sage: #10B981;
      --sage-text: #047857;
      --amber: #D97706;
      --danger: #DC2626;
      --code-bg: #F4F4F6;
    }

    * {
      box-sizing: border-box;
    }

    .mono {
      font-family: var(--mono);
      font-variant-numeric: tabular-nums;
    }

    .hidden {
      display: none !important;
    }

    /* Side Chat Drawer */
    .lk-drawer {
      position: fixed;
      top: 0;
      right: 0;
      width: 400px;
      max-width: 100vw;
      height: 100vh;
      z-index: 2147483645;
      background: var(--bg);
      color: var(--text);
      border-left: 1px solid var(--divider);
      box-shadow: -12px 0 36px rgba(0, 0, 0, 0.28);
      display: flex;
      flex-direction: column;
      transform: translateX(104%);
      transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1);
      pointer-events: auto;
    }

    .lk-drawer.open {
      transform: translateX(0);
    }

    /* Drawer Header */
    .lk-header {
      height: 50px;
      padding: 0 14px 0 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--divider);
      flex-shrink: 0;
    }

    .lk-brand {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .lk-brand-name {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: -0.02em;
    }

    .lk-ide-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--surface);
      font-size: 10.5px;
      color: var(--text-secondary);
    }

    .lk-ide-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--sage);
    }

    .lk-header-actions {
      display: flex;
      align-items: center;
      gap: 3px;
    }

    .lk-icon-btn {
      width: 26px;
      height: 26px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
      transition: background-color 0.14s ease, color 0.14s ease;
    }

    .lk-icon-btn:hover,
    .lk-icon-btn.active {
      background: var(--surface);
      color: var(--text);
    }

    /* Chat History Panel */
    .lk-history-panel {
      position: absolute;
      top: 50px;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 25;
      background: var(--bg);
      display: flex;
      flex-direction: column;
    }

    .lk-history-top {
      padding: 12px 14px 10px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      flex-direction: column;
      gap: 9px;
      flex-shrink: 0;
    }

    .lk-history-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .lk-history-title-wrap {
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }

    .lk-history-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
    }

    .lk-history-count {
      font-family: var(--mono);
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--surface);
      color: var(--text-secondary);
    }

    .lk-history-head-btns {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .lk-history-clear {
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      height: 24px;
      padding: 0 8px;
      cursor: pointer;
      transition: background-color 0.12s ease, color 0.12s ease;
    }

    .lk-history-clear:hover {
      background: var(--surface);
      color: var(--danger);
    }

    .lk-history-search {
      width: 100%;
      height: 32px;
      border: 1px solid transparent;
      border-radius: 8px;
      background: var(--surface);
      color: var(--text);
      font-family: inherit;
      font-size: 12px;
      padding: 0 10px;
      outline: none;
      transition: border-color 0.14s ease;
    }

    .lk-history-search::placeholder {
      color: var(--text-muted);
    }

    .lk-history-search:focus {
      border-color: var(--focus-ring);
    }

    .lk-history-list {
      flex: 1;
      overflow-y: auto;
      padding: 10px 12px 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .lk-history-group {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .lk-history-group-lbl {
      font-family: var(--mono);
      font-size: 10px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      padding: 0 6px 2px;
    }

    .lk-history-item {
      width: 100%;
      border: 1px solid transparent;
      border-radius: 8px;
      background: transparent;
      padding: 8px 9px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      text-align: left;
      transition: background-color 0.12s ease, border-color 0.12s ease;
    }

    .lk-history-item:hover {
      background: var(--surface);
    }

    .lk-history-item.active {
      background: var(--surface);
      border-color: var(--divider);
    }

    .lk-history-item-main {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .lk-history-item-top {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .lk-history-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--sage);
      flex-shrink: 0;
    }

    .lk-history-item-title {
      font-size: 12.5px;
      font-weight: 500;
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .lk-history-item-meta {
      font-family: var(--mono);
      font-size: 10.5px;
      color: var(--text-muted);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .lk-history-del {
      width: 24px;
      height: 24px;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: var(--text-muted);
      font-size: 14px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
      opacity: 0.78;
    }

    .lk-history-del:hover {
      background: var(--surface-pill);
      color: var(--danger);
      opacity: 1;
    }

    .lk-history-empty {
      margin: auto 0;
      text-align: center;
      font-size: 12px;
      color: var(--text-muted);
      padding: 24px 12px;
    }

    /* Sub-bar: Provider + Model Switcher */
    .lk-subbar {
      height: 40px;
      padding: 0 14px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
    }

    .lk-model-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      flex: 1;
    }

    .lk-select-pill {
      position: relative;
      display: inline-flex;
      align-items: center;
      max-width: 100%;
    }

    .lk-pill-trigger {
      height: 26px;
      padding: 0 8px 0 9px;
      border: none;
      border-radius: 6px;
      background: var(--surface);
      color: var(--text);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      max-width: 190px;
      transition: background-color 0.14s ease;
    }

    .lk-pill-trigger:hover {
      background: var(--surface-hover);
    }

    .lk-pill-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .lk-select-chev {
      color: var(--text-secondary);
      display: inline-flex;
      flex-shrink: 0;
    }

    .lk-pill-menu {
      position: absolute;
      top: calc(100% + 5px);
      left: 0;
      min-width: 170px;
      max-width: 240px;
      max-height: 240px;
      overflow-y: auto;
      padding: 4px;
      border-radius: 8px;
      background: var(--surface);
      border: 1px solid var(--divider);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.34);
      z-index: 20;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .lk-pill-opt {
      width: 100%;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      text-align: left;
      padding: 6px 8px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .lk-pill-opt:hover,
    .lk-pill-opt.active {
      background: var(--surface-pill);
      color: var(--text);
    }

    .lk-pill-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--sage);
      flex-shrink: 0;
      opacity: 0;
    }

    .lk-pill-opt.active .lk-pill-dot {
      opacity: 1;
    }

    .lk-mini-action {
      height: 26px;
      padding: 0 9px;
      border: none;
      border-radius: 6px;
      background: var(--surface);
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 0.14s ease, color 0.14s ease;
    }

    .lk-mini-action:hover {
      background: var(--surface-hover);
      color: var(--text);
    }

    /* Message Thread */
    .lk-thread {
      flex: 1;
      overflow-y: auto;
      padding: 16px 16px 20px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .lk-thread::-webkit-scrollbar {
      width: 6px;
    }

    .lk-thread::-webkit-scrollbar-thumb {
      background: var(--divider);
      border-radius: 3px;
    }

    /* Empty State */
    .lk-empty {
      margin: auto 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 14px 6px;
      gap: 10px;
    }

    .lk-empty-mark {
      color: var(--text-secondary);
      margin-bottom: 2px;
    }

    .lk-empty-title {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: -0.02em;
      margin: 0;
    }

    .lk-empty-sub {
      font-size: 12px;
      color: var(--text-secondary);
      margin: 0 0 8px;
      max-width: 280px;
    }

    .lk-quick-grid {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }

    .lk-quick-tile {
      border: none;
      border-radius: 9px;
      background: var(--surface);
      color: var(--text);
      padding: 10px 11px;
      text-align: left;
      cursor: pointer;
      font-family: inherit;
      display: flex;
      flex-direction: column;
      gap: 3px;
      transition: background-color 0.14s ease;
    }

    .lk-quick-tile:hover {
      background: var(--surface-hover);
    }

    .lk-quick-title {
      font-size: 12px;
      font-weight: 500;
    }

    .lk-quick-hint {
      font-size: 11px;
      color: var(--text-muted);
    }

    /* Chat Messages */
    .lk-msg-user {
      align-self: flex-end;
      max-width: 86%;
      background: var(--surface);
      color: var(--text);
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 13px;
      white-space: pre-wrap;
      word-break: break-word;
    }

    .lk-msg-thumbs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 7px;
    }

    .lk-msg-thumb {
      width: 64px;
      height: 64px;
      object-fit: cover;
      border-radius: 6px;
      border: 1px solid var(--divider);
    }

    .lk-msg-chip {
      font-size: 10.5px;
      padding: 2px 7px;
      border-radius: 5px;
      background: var(--surface-pill);
      color: var(--text-secondary);
    }

    .lk-msg-assistant {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .lk-asst-meta {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      color: var(--text-muted);
    }

    .lk-pulse-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--sage);
      animation: lk-pulse 1.1s ease-in-out infinite;
    }

    @keyframes lk-pulse {
      0%, 100% { opacity: 0.35; }
      50% { opacity: 1; }
    }

    .lk-md-body {
      font-size: 13px;
      color: var(--text);
      word-break: break-word;
    }

    .lk-md-p {
      margin: 0 0 8px;
    }

    .lk-md-p:last-child {
      margin-bottom: 0;
    }

    .lk-md-h1,
    .lk-md-h2,
    .lk-md-h3,
    .lk-md-h4 {
      margin: 10px 0 6px;
      font-weight: 600;
      letter-spacing: -0.015em;
    }

    .lk-md-h1 { font-size: 15px; }
    .lk-md-h2 { font-size: 14px; }
    .lk-md-h3 { font-size: 13px; }
    .lk-md-h4 { font-size: 12.5px; color: var(--text-secondary); }

    .lk-md-hr {
      border: none;
      border-top: 1px solid var(--divider);
      margin: 10px 0;
    }

    .lk-md-list {
      margin: 0 0 8px;
      padding-left: 18px;
    }

    .lk-md-list li {
      margin-bottom: 3px;
    }

    .lk-md-quote {
      margin: 6px 0;
      padding: 4px 10px;
      border-left: 2px solid var(--text-muted);
      color: var(--text-secondary);
    }

    .lk-inline-code {
      font-family: var(--mono);
      font-size: 11.5px;
      background: var(--surface);
      padding: 1.5px 5px;
      border-radius: 4px;
    }

    .lk-link {
      color: var(--text);
      text-decoration: underline;
      text-decoration-color: var(--text-muted);
      text-underline-offset: 2px;
    }

    .lk-code-card {
      margin: 8px 0;
      border-radius: 8px;
      background: var(--code-bg);
      border: 1px solid var(--divider);
      overflow: hidden;
    }

    .lk-code-bar {
      height: 30px;
      padding: 0 8px 0 11px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--divider);
    }

    .lk-code-lang {
      font-family: var(--mono);
      font-size: 10px;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }

    .lk-code-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .lk-code-btn {
      border: none;
      border-radius: 5px;
      background: var(--surface);
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 11px;
      font-weight: 500;
      height: 24px;
      padding: 0 8px;
      cursor: pointer;
    }

    .lk-code-btn:hover {
      background: var(--surface-pill);
      color: var(--text);
    }

    .lk-code-btn-insert {
      color: var(--sage-text);
    }

    .lk-code-pre {
      margin: 0;
      padding: 10px 12px;
      overflow-x: auto;
      font-family: var(--mono);
      font-size: 12px;
      line-height: 1.45;
      color: var(--text);
    }

    /* Native MathML & Markdown Tables */
    .lk-math-block {
      margin: 10px 0;
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--surface);
      border: 1px solid var(--divider);
      overflow-x: auto;
      overflow-y: hidden;
      text-align: center;
    }

    .lk-math-inline {
      display: inline-block;
      vertical-align: middle;
      margin: 0 2px;
    }

    .lk-math-block math,
    .lk-math-inline math {
      color: var(--text);
      font-size: 14px;
      font-family: "Cambria Math", "STIX Two Math", "Latin Modern Math", serif;
    }

    .lk-math-inline math {
      font-size: 13px;
    }

    .lk-math-fallback {
      font-family: var(--mono);
      font-size: 11.5px;
      color: var(--amber);
      background: var(--surface);
      padding: 2px 6px;
      border-radius: 4px;
    }

    .lk-table-wrap {
      margin: 9px 0;
      overflow-x: auto;
      border: 1px solid var(--divider);
      border-radius: 8px;
    }

    .lk-md-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      text-align: left;
    }

    .lk-md-table th {
      background: var(--surface);
      color: var(--text);
      font-weight: 600;
      padding: 6px 9px;
      border-bottom: 1px solid var(--divider);
      white-space: nowrap;
    }

    .lk-md-table td {
      padding: 6px 9px;
      border-bottom: 1px solid var(--divider);
      color: var(--text-secondary);
    }

    .lk-md-table tr:last-child td {
      border-bottom: none;
    }

    .lk-error-note {
      padding: 8px 10px;
      border-radius: 8px;
      background: rgba(248, 113, 113, 0.09);
      border: 1px solid rgba(248, 113, 113, 0.25);
      color: var(--danger);
      font-size: 12px;
    }

    .lk-msg-ctx-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 6px;
    }

    .lk-msg-ctx-chip {
      font-family: var(--mono);
      font-size: 10px;
      padding: 1.5px 6px;
      border-radius: 4px;
      background: var(--surface-pill);
      color: var(--text-secondary);
    }

    .lk-pending-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      padding: 5px 9px;
      border-radius: 6px;
      background: var(--surface);
      font-size: 11.5px;
      color: var(--text-secondary);
    }

    /* Action Plan Card */
    .lk-action-card {
      margin-top: 10px;
      border-radius: 9px;
      background: var(--surface);
      border: 1px solid var(--divider);
      overflow: hidden;
    }

    .lk-action-head {
      padding: 8px 11px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .lk-action-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: var(--text);
    }

    .lk-action-count {
      font-family: var(--mono);
      font-size: 10.5px;
      color: var(--text-muted);
    }

    .lk-action-list {
      display: flex;
      flex-direction: column;
    }

    .lk-action-step {
      padding: 7px 11px;
      border-bottom: 1px solid var(--divider);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      transition: background-color 0.12s ease;
    }

    .lk-action-step:last-child {
      border-bottom: none;
    }

    .lk-action-step:hover {
      background: var(--surface-hover);
    }

    .lk-step-main {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
      flex: 1;
    }

    .lk-step-verb {
      font-family: var(--mono);
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      padding: 1.5px 5px;
      border-radius: 4px;
      background: var(--surface-pill);
      color: var(--text-secondary);
      flex-shrink: 0;
    }

    .lk-step-label {
      font-size: 12px;
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .lk-step-status {
      font-family: var(--mono);
      font-size: 10.5px;
      color: var(--text-muted);
      flex-shrink: 0;
    }

    .lk-step-status.applied {
      color: var(--sage-text);
    }

    .lk-step-status.skipped {
      color: var(--amber);
    }

    .lk-action-foot {
      padding: 8px 11px;
      border-top: 1px solid var(--divider);
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
    }

    .lk-action-btn {
      height: 26px;
      padding: 0 10px;
      border: none;
      border-radius: 6px;
      background: var(--surface-pill);
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 0.12s ease, color 0.12s ease;
    }

    .lk-action-btn:hover:not(:disabled) {
      background: var(--surface-hover);
      color: var(--text);
    }

    .lk-action-btn:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .lk-action-btn-cta {
      background: var(--cta-bg);
      color: var(--cta-text);
      font-weight: 600;
    }

    .lk-action-btn-cta:hover:not(:disabled) {
      background: var(--cta-hover);
      color: var(--cta-text);
    }

    /* Composer Footer */
    .lk-composer-dock {
      position: relative;
      padding: 8px 14px 14px;
      border-top: 1px solid var(--divider);
      background: var(--bg);
      flex-shrink: 0;
    }

    .lk-context-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      row-gap: 5px;
      margin-bottom: 8px;
      flex-wrap: wrap;
    }

    .lk-ctx-left,
    .lk-tuning-pills {
      display: flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      flex-shrink: 0;
    }

    .lk-pill-menu.up-right {
      top: auto;
      bottom: calc(100% + 6px);
      left: auto;
      right: 0;
      min-width: 132px;
      box-shadow: 0 -10px 28px rgba(0, 0, 0, 0.36);
    }

    .lk-pill-trigger.tuning {
      height: 24px;
      padding: 0 6px 0 7px;
      border: 1px solid var(--divider);
      border-radius: 999px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 10.5px;
      gap: 4px;
      white-space: nowrap;
    }

    .lk-pill-trigger.tuning:hover {
      background: var(--surface);
      color: var(--text);
    }

    .lk-pill-icon {
      display: inline-flex;
      align-items: center;
      color: var(--text-muted);
      flex-shrink: 0;
    }

    .lk-pill-menu-hdr {
      font-family: var(--mono);
      font-size: 9.5px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-muted);
      padding: 4px 8px 5px;
      border-bottom: 1px solid var(--divider);
      margin-bottom: 3px;
      user-select: none;
    }

    .lk-ctx-pill {
      height: 24px;
      padding: 0 7px;
      border: 1px solid var(--divider);
      border-radius: 999px;
      background: transparent;
      color: var(--text-secondary);
      font-family: var(--sans);
      font-size: 10.5px;
      font-weight: 500;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: background-color 0.14s ease, color 0.14s ease, border-color 0.14s ease;
    }

    .lk-ctx-pill:hover {
      background: var(--surface);
      color: var(--text);
    }

    .lk-ctx-pill.active {
      background: var(--surface);
      color: var(--text);
      border-color: var(--focus-ring);
    }

    .lk-ctx-dot {
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--text-muted);
      opacity: 0.45;
      flex-shrink: 0;
    }

    .lk-ctx-pill.active .lk-ctx-dot {
      background: var(--sage);
      opacity: 1;
    }

    .lk-ctx-meta {
      font-family: var(--mono);
      font-size: 9.5px;
      white-space: nowrap;
      color: var(--text-muted);
    }

    /* Slash Command Palette */
    .lk-slash-menu {
      position: absolute;
      left: 14px;
      right: 14px;
      bottom: calc(100% + 6px);
      padding: 4px;
      border-radius: 9px;
      background: var(--surface);
      border: 1px solid var(--divider);
      box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.32);
      z-index: 30;
      display: flex;
      flex-direction: column;
      gap: 1px;
    }

    .lk-slash-item {
      width: 100%;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text);
      padding: 7px 9px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      font-family: inherit;
      text-align: left;
    }

    .lk-slash-item:hover,
    .lk-slash-item.selected {
      background: var(--surface-pill);
    }

    .lk-slash-cmd {
      font-family: var(--mono);
      font-size: 11.5px;
      font-weight: 600;
      color: var(--sage-text);
      flex-shrink: 0;
    }

    .lk-slash-desc {
      font-size: 11.5px;
      color: var(--text-secondary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .lk-att-tray {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 8px;
    }

    .lk-att-pill {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      border-radius: 7px;
      background: var(--surface);
      font-size: 11px;
      color: var(--text-secondary);
    }

    .lk-att-pill img {
      width: 28px;
      height: 28px;
      border-radius: 4px;
      object-fit: cover;
    }

    .lk-att-rm {
      border: none;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      padding: 0 2px;
      font-size: 13px;
      line-height: 1;
    }

    .lk-att-rm:hover {
      color: var(--text);
    }

    .lk-composer {
      background: var(--surface);
      border: 1px solid transparent;
      border-radius: 10px;
      padding: 9px 10px 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition: border-color 0.14s ease;
    }

    .lk-composer:focus-within {
      border-color: var(--focus-ring);
    }

    .lk-textarea {
      width: 100%;
      border: none;
      background: transparent;
      color: var(--text);
      font-family: inherit;
      font-size: 13px;
      line-height: 1.45;
      resize: none;
      outline: none;
      min-height: 36px;
      max-height: 130px;
      padding: 0;
    }

    .lk-textarea::placeholder {
      color: var(--text-muted);
    }

    .lk-composer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .lk-composer-tools {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .lk-send-btn {
      height: 28px;
      padding: 0 11px;
      border: none;
      border-radius: 7px;
      background: var(--cta-bg);
      color: var(--cta-text);
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      cursor: pointer;
      transition: background-color 0.14s ease;
    }

    .lk-send-btn:hover {
      background: var(--cta-hover);
    }

    .lk-send-btn.stop {
      background: var(--surface-pill);
      color: var(--text);
      border: 1px solid var(--divider);
    }

    /* Floating Selection Bubble */
    .lk-bubble {
      position: fixed;
      z-index: 2147483644;
      background: var(--surface);
      border: 1px solid var(--divider);
      border-radius: 9px;
      padding: 4px;
      display: flex;
      align-items: center;
      gap: 3px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
      pointer-events: auto;
    }

    .lk-bubble-mark {
      padding: 0 5px;
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
    }

    .lk-bubble-cta {
      height: 25px;
      padding: 0 9px;
      border: none;
      border-radius: 6px;
      background: var(--cta-bg);
      color: var(--cta-text);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }

    .lk-bubble-btn {
      height: 25px;
      padding: 0 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-secondary);
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 0.12s ease, color 0.12s ease;
    }

    .lk-bubble-btn:hover {
      background: var(--surface-pill);
      color: var(--text);
    }

    /* Screen Snip Overlay */
    .lk-snip-overlay {
      position: fixed;
      inset: 0;
      z-index: 2147483646;
      background: rgba(9, 9, 11, 0.48);
      cursor: crosshair;
      user-select: none;
      pointer-events: auto;
    }

    .lk-snip-hint {
      position: fixed;
      top: 18px;
      left: 50%;
      transform: translateX(-50%);
      padding: 6px 12px;
      border-radius: 8px;
      background: #111113;
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #EDEDEF;
      font-size: 12px;
      font-weight: 500;
      pointer-events: none;
    }

    .lk-snip-rect {
      position: fixed;
      border: 1.5px solid #F4F4F5;
      background: rgba(244, 244, 245, 0.08);
      pointer-events: none;
    }

    .lk-snip-dims {
      position: absolute;
      right: 0;
      bottom: -24px;
      padding: 2px 6px;
      border-radius: 4px;
      background: #111113;
      color: #EDEDEF;
      font-family: var(--mono);
      font-size: 10.5px;
      white-space: nowrap;
    }

    .lk-notice {
      padding: 7px 14px;
      border-bottom: 1px solid var(--divider);
      background: var(--surface);
      color: var(--text);
      font-size: 11.5px;
      line-height: 1.4;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-shrink: 0;
    }

    .lk-notice.warn {
      color: var(--amber);
    }

    .lk-notice.err {
      color: var(--danger);
    }

    .lk-notice-close {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      cursor: pointer;
      width: 24px;
      height: 24px;
      border-radius: 5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .lk-notice-close:hover {
      background: var(--surface-pill);
      color: var(--text);
    }

    .lk-icon-btn:focus-visible,
    .lk-history-clear:focus-visible,
    .lk-history-item:focus-visible,
    .lk-history-del:focus-visible,
    .lk-pill-trigger:focus-visible,
    .lk-pill-opt:focus-visible,
    .lk-mini-action:focus-visible,
    .lk-quick-tile:focus-visible,
    .lk-code-btn:focus-visible,
    .lk-action-btn:focus-visible,
    .lk-ctx-pill:focus-visible,
    .lk-slash-item:focus-visible,
    .lk-att-rm:focus-visible,
    .lk-send-btn:focus-visible,
    .lk-bubble-cta:focus-visible,
    .lk-bubble-btn:focus-visible,
    .lk-notice-close:focus-visible,
    .lk-link:focus-visible {
      outline: 2px solid var(--focus-ring);
      outline-offset: 2px;
    }

    @media (prefers-reduced-motion: reduce) {
      .lk-drawer,
      .lk-icon-btn,
      .lk-history-clear,
      .lk-history-item,
      .lk-pill-trigger,
      .lk-mini-action,
      .lk-quick-tile,
      .lk-action-step,
      .lk-action-btn,
      .lk-ctx-pill,
      .lk-composer,
      .lk-send-btn,
      .lk-bubble-btn {
        transition: none !important;
      }

      .lk-pulse-dot {
        animation: none !important;
      }
    }
  `;

  shadow.appendChild(styleEl);

  const root = document.createElement("div");
  root.className = "lk-root";
  root.setAttribute("data-theme", "dark");
  shadow.appendChild(root);

  // Build Drawer DOM
  const drawer = document.createElement("aside");
  drawer.className = "lk-drawer";
  drawer.setAttribute("aria-label", "Lookie Side Chat");

  // Header
  const header = document.createElement("div");
  header.className = "lk-header";

  const brand = document.createElement("div");
  brand.className = "lk-brand";
  brand.appendChild(svgEl(ICONS.mark));
  const brandTitle = document.createElement("span");
  brandTitle.className = "lk-brand-name";
  brandTitle.textContent = "Lookie";
  brand.appendChild(brandTitle);

  const idePill = document.createElement("span");
  idePill.className = "lk-ide-pill hidden";
  const ideDot = document.createElement("span");
  ideDot.className = "lk-ide-dot";
  const ideText = document.createElement("span");
  ideText.className = "mono";
  idePill.append(ideDot, ideText);
  brand.appendChild(idePill);

  const hActions = document.createElement("div");
  hActions.className = "lk-header-actions";

  function makeIconBtn(svgMarkup, title, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lk-icon-btn";
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.appendChild(svgEl(svgMarkup));
    btn.addEventListener("click", onClick);
    return btn;
  }

  const btnHdrNew = makeIconBtn(ICONS.plus, "New chat", () => startNewChat());
  const btnHdrHistory = makeIconBtn(ICONS.history, "Chat history", () => toggleHistoryPanel());
  const btnHdrSnip = makeIconBtn(ICONS.snip, "Screen Snip (Alt+A)", () => startSnipMode());
  const btnHdrExport = makeIconBtn(ICONS.exportMd, "Export Markdown", () => exportMarkdown());
  const btnHdrTheme = makeIconBtn(ICONS.moon, "Toggle theme", async () => {
    settings.theme = settings.theme === "dark" ? "light" : "dark";
    applyTheme();
    await persistSettings({ theme: settings.theme });
  });
  const btnHdrClose = makeIconBtn(ICONS.close, "Close drawer (Esc)", () => closeDrawer());
  hActions.append(btnHdrNew, btnHdrHistory, btnHdrSnip, btnHdrExport, btnHdrTheme, btnHdrClose);
  header.append(brand, hActions);

  // History Panel Overlay
  const historyPanel = document.createElement("section");
  historyPanel.id = "lookie-history-panel";
  historyPanel.className = "lk-history-panel hidden";
  historyPanel.setAttribute("aria-label", "Saved chat history");

  const historyTop = document.createElement("div");
  historyTop.className = "lk-history-top";

  const historyHead = document.createElement("div");
  historyHead.className = "lk-history-head";

  const historyTitleWrap = document.createElement("div");
  historyTitleWrap.className = "lk-history-title-wrap";
  const historyTitle = document.createElement("span");
  historyTitle.className = "lk-history-title";
  historyTitle.textContent = "Chat history";
  const historyCountBadge = document.createElement("span");
  historyCountBadge.className = "lk-history-count";
  historyCountBadge.textContent = "0";
  historyTitleWrap.append(historyTitle, historyCountBadge);

  const historyHeadBtns = document.createElement("div");
  historyHeadBtns.className = "lk-history-head-btns";
  const btnClearAllChats = document.createElement("button");
  btnClearAllChats.type = "button";
  btnClearAllChats.className = "lk-history-clear";
  btnClearAllChats.textContent = "Clear all";
  btnClearAllChats.addEventListener("click", () => clearAllChats());
  const btnCloseHistory = makeIconBtn(ICONS.close, "Back to chat", () => closeHistoryPanel());
  historyHeadBtns.append(btnClearAllChats, btnCloseHistory);
  historyHead.append(historyTitleWrap, historyHeadBtns);

  const historySearch = document.createElement("input");
  historySearch.id = "lk-history-search";
  historySearch.name = "lk-history-search";
  historySearch.type = "text";
  historySearch.className = "lk-history-search";
  historySearch.placeholder = "Filter chats...";
  historySearch.setAttribute("aria-label", "Filter saved chats");
  historySearch.addEventListener("input", () => renderHistoryList());

  historyTop.append(historyHead, historySearch);

  const historyList = document.createElement("div");
  historyList.className = "lk-history-list";
  historyPanel.append(historyTop, historyList);

  // Subbar: Provider + Model + Read IDE
  const subbar = document.createElement("div");
  subbar.className = "lk-subbar";

  const modelControls = document.createElement("div");
  modelControls.className = "lk-model-controls";

  const openMenus = [];
  function closeAllMenus(exceptMenu) {
    for (const entry of openMenus) {
      if (entry.menu !== exceptMenu) {
        entry.menu.classList.add("hidden");
        entry.btn.setAttribute("aria-expanded", "false");
      }
    }
  }

  root.addEventListener("click", (ev) => {
    if (!ev.target.closest?.(".lk-select-pill")) {
      closeAllMenus();
    }
  });

  function makeSelectPill(ariaLabel, onChange, opts) {
    const wrap = document.createElement("div");
    wrap.className = "lk-select-pill";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lk-pill-trigger" + (opts?.tuning ? " tuning" : "");
    if (opts?.id) btn.id = opts.id;
    if (opts?.tooltip) btn.title = opts.tooltip;
    btn.setAttribute("aria-label", ariaLabel);
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");

    if (opts?.icon) {
      const iconSpan = document.createElement("span");
      iconSpan.className = "lk-pill-icon";
      iconSpan.appendChild(svgEl(opts.icon));
      btn.appendChild(iconSpan);
    }

    const textSpan = document.createElement("span");
    textSpan.className = "lk-pill-text";

    const chev = document.createElement("span");
    chev.className = "lk-select-chev";
    chev.appendChild(svgEl(ICONS.chevronDown));
    btn.append(textSpan, chev);

    const menu = document.createElement("div");
    menu.className = "lk-pill-menu hidden" + (opts?.upRight ? " up-right" : "");
    menu.setAttribute("role", "listbox");
    openMenus.push({ menu, btn });

    let items = [];
    let currentValue = "";

    const syncTriggerLabel = (visibleLabel) => {
      textSpan.textContent = visibleLabel || "";
      btn.setAttribute("aria-label", visibleLabel ? `${ariaLabel}: ${visibleLabel}` : ariaLabel);
    };

    const renderMenu = () => {
      while (menu.firstChild) menu.removeChild(menu.firstChild);
      if (opts?.menuTitle) {
        const hdr = document.createElement("div");
        hdr.className = "lk-pill-menu-hdr";
        hdr.textContent = opts.menuTitle;
        menu.appendChild(hdr);
      }
      let activeLabel = currentValue;
      for (const item of items) {
        const optBtn = document.createElement("button");
        optBtn.type = "button";
        optBtn.className = "lk-pill-opt" + (item.value === currentValue ? " active" : "");
        optBtn.setAttribute("role", "option");
        optBtn.setAttribute("aria-selected", String(item.value === currentValue));
        const lbl = document.createElement("span");
        lbl.textContent = item.label;
        const dot = document.createElement("span");
        dot.className = "lk-pill-dot";
        optBtn.append(lbl, dot);
        optBtn.addEventListener("click", async () => {
          currentValue = item.value;
          const nextLabel = item.shortLabel || item.label;
          syncTriggerLabel(nextLabel);
          menu.classList.add("hidden");
          btn.setAttribute("aria-expanded", "false");
          renderMenu();
          await onChange(currentValue);
        });
        menu.appendChild(optBtn);
        if (item.value === currentValue) activeLabel = item.shortLabel || item.label;
      }
      syncTriggerLabel(activeLabel || "");
    };

    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const willOpen = menu.classList.contains("hidden");
      closeAllMenus();
      if (willOpen) {
        menu.classList.remove("hidden");
        btn.setAttribute("aria-expanded", "true");
      }
    });

    wrap.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !menu.classList.contains("hidden")) {
        ev.stopPropagation();
        menu.classList.add("hidden");
        btn.setAttribute("aria-expanded", "false");
        btn.focus();
      }
    });

    wrap.append(btn, menu);
    return {
      wrap,
      setOptions(list, selectedVal) {
        items = list.map((x) => ({ value: x.value, label: x.label, shortLabel: x.shortLabel }));
        currentValue = selectedVal || items[0]?.value || "";
        renderMenu();
      },
      setValue(val) {
        currentValue = val;
        renderMenu();
      }
    };
  }

  const providerPill = makeSelectPill("Active provider", async (val) => {
    settings.provider = val;
    syncModelControls();
    await persistSettings({ provider: val });
  }, { menuTitle: "Provider", tooltip: "Switch AI provider" });
  providerPill.setOptions(
    ["gemini", "openai", "anthropic", "custom"].map((pid) => ({
      value: pid,
      label: C.PROVIDERS[pid].shortName
    })),
    settings.provider
  );

  const modelPill = makeSelectPill("Active model", async (val) => {
    settings.models[settings.provider] = val;
    settings.customModel = "";
    syncTuningPills();
    await persistSettings({ models: { [settings.provider]: val }, customModel: "" });
  }, { menuTitle: "Model", tooltip: "Switch active model" });

  modelControls.append(providerPill.wrap, modelPill.wrap);

  const btnReadIde = document.createElement("button");
  btnReadIde.type = "button";
  btnReadIde.className = "lk-mini-action hidden";
  btnReadIde.title = "Attach code from the active Web IDE editor";
  btnReadIde.appendChild(svgEl(ICONS.code));
  const btnReadIdeLabel = document.createElement("span");
  btnReadIdeLabel.textContent = "Attach IDE";
  btnReadIde.appendChild(btnReadIdeLabel);
  btnReadIde.addEventListener("click", () => attachEditorCode());

  subbar.append(modelControls, btnReadIde);

  // Notice Banner
  const noticeBar = document.createElement("div");
  noticeBar.className = "lk-notice hidden";
  noticeBar.setAttribute("role", "status");
  noticeBar.setAttribute("aria-live", "polite");
  const noticeText = document.createElement("span");
  const noticeClose = document.createElement("button");
  noticeClose.type = "button";
  noticeClose.className = "lk-notice-close";
  noticeClose.setAttribute("aria-label", "Dismiss notice");
  noticeClose.appendChild(svgEl(ICONS.close));
  let noticeTimer = null;
  function hideDrawerNotice() {
    if (noticeTimer) {
      clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    noticeBar.classList.add("hidden");
  }
  function showDrawerNotice(text, tone) {
    if (!text) return;
    noticeText.textContent = text;
    noticeBar.className = "lk-notice" + (tone ? " " + tone : "");
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(hideDrawerNotice, 5500);
  }
  noticeClose.addEventListener("click", hideDrawerNotice);
  noticeBar.append(noticeText, noticeClose);

  // Thread Container
  const thread = document.createElement("div");
  thread.className = "lk-thread";

  // Composer Dock
  const composerDock = document.createElement("div");
  composerDock.className = "lk-composer-dock";

  // Context & DOM Actions Toggle Row
  const contextRow = document.createElement("div");
  contextRow.className = "lk-context-row";

  function makeCtxPill(id, iconMarkup, baseLabel, onToggle) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = id;
    btn.className = "lk-ctx-pill";
    const dot = document.createElement("span");
    dot.className = "lk-ctx-dot";
    const lbl = document.createElement("span");
    lbl.textContent = baseLabel;
    const meta = document.createElement("span");
    meta.className = "lk-ctx-meta";
    btn.append(dot, svgEl(iconMarkup), lbl, meta);
    btn.addEventListener("click", onToggle);
    return { btn, meta };
  }

  const pagePill = makeCtxPill("btn-toggle-page", ICONS.globe, "Page", async () => {
    settings.includePageContext = !settings.includePageContext;
    syncContextPills();
    await persistSettings({ includePageContext: settings.includePageContext });
  });

  const actionsPill = makeCtxPill("btn-toggle-actions", ICONS.pointer, "Actions", async () => {
    settings.enablePageActions = !settings.enablePageActions;
    syncContextPills();
    await persistSettings({ enablePageActions: settings.enablePageActions });
  });

  const ctxLeft = document.createElement("div");
  ctxLeft.className = "lk-ctx-left";
  ctxLeft.append(pagePill.btn, actionsPill.btn);

  const tuningPills = document.createElement("div");
  tuningPills.className = "lk-tuning-pills";

  const detailPill = makeSelectPill(
    "Verbosity — detail level",
    async (val) => {
      settings.detailLevel = val;
      await persistSettings({ detailLevel: val });
    },
    { id: "pill-detail", tuning: true, upRight: true, icon: ICONS.alignLeft, tooltip: "Verbosity — response detail level", menuTitle: "Verbosity" }
  );
  detailPill.setOptions(
    Object.values(C.DETAIL_LEVELS).map((d) => ({ value: d.id, label: d.label })),
    settings.detailLevel
  );

  const reasoningPill = makeSelectPill(
    "Reasoning effort",
    async (val) => {
      const activeModel = C.resolveActiveModel(settings);
      settings.reasoningByModel = { ...(settings.reasoningByModel || {}), [activeModel]: val };
      settings.reasoningLevel = val;
      await persistSettings({
        reasoningLevel: val,
        reasoningByModel: { [activeModel]: val }
      });
    },
    { id: "pill-reasoning", tuning: true, upRight: true, icon: ICONS.cpu, tooltip: "Reasoning — model thinking effort", menuTitle: "Reasoning" }
  );

  tuningPills.append(detailPill.wrap, reasoningPill.wrap);
  contextRow.append(ctxLeft, tuningPills);

  // Slash Command Palette
  const slashMenu = document.createElement("div");
  slashMenu.id = "lookie-slash-menu";
  slashMenu.className = "lk-slash-menu hidden";
  slashMenu.setAttribute("role", "listbox");

  const attTray = document.createElement("div");
  attTray.className = "lk-att-tray hidden";

  const composer = document.createElement("div");
  composer.className = "lk-composer";

  const textarea = document.createElement("textarea");
  textarea.id = "lk-message-input";
  textarea.name = "lk-message-input";
  textarea.className = "lk-textarea";
  textarea.rows = 1;
  textarea.placeholder = "Ask anything, type / for commands, or Ctrl+V image";
  textarea.setAttribute("aria-label", "Message input");

  const composerBar = document.createElement("div");
  composerBar.className = "lk-composer-bar";

  const composerTools = document.createElement("div");
  composerTools.className = "lk-composer-tools";

  const fileInput = document.createElement("input");
  fileInput.id = "lk-file-input";
  fileInput.name = "lk-file-input";
  fileInput.type = "file";
  fileInput.multiple = true;
  fileInput.accept = "image/*,.txt,.md,.py,.js,.ts,.tsx,.json,.c,.cpp,.h,.hpp,.java,.html,.css,.sql,.csv";
  fileInput.className = "hidden";
  fileInput.addEventListener("change", () => {
    handleFiles(fileInput.files);
    fileInput.value = "";
  });

  const btnAttachFile = makeIconBtn(ICONS.paperclip, "Attach image or code file", () => fileInput.click());
  const btnCompSnip = makeIconBtn(ICONS.snip, "Capture screen region (Alt+A)", () => startSnipMode());
  const btnCompIde = makeIconBtn(ICONS.code, "Attach code from Web IDE", () => attachEditorCode());
  btnCompIde.classList.add("hidden");
  composerTools.append(fileInput, btnAttachFile, btnCompSnip, btnCompIde);

  const btnSend = document.createElement("button");
  btnSend.type = "button";
  btnSend.className = "lk-send-btn";
  btnSend.addEventListener("click", () => {
    if (isStreaming) {
      stopStreaming();
    } else {
      submitPrompt();
    }
  });
  updateSendButton();

  composerBar.append(composerTools, btnSend);
  composer.append(textarea, composerBar);
  composerDock.append(slashMenu, contextRow, attTray, composer);

  drawer.append(header, subbar, noticeBar, thread, composerDock, historyPanel);

  // Floating Selection Bubble
  const bubble = document.createElement("div");
  bubble.className = "lk-bubble hidden";
  const bMark = document.createElement("span");
  bMark.className = "lk-bubble-mark";
  bMark.appendChild(svgEl(ICONS.mark));

  function makeBubbleAction(label, cls, promptPrefix) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = cls;
    btn.textContent = label;
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", () => {
      const text = lastSelectionText;
      hideBubble();
      if (!text) return;
      openDrawer();
      const prompt = promptPrefix ? `${promptPrefix}:\n\n> ${text}` : text;
      sendUserMessage(prompt);
    });
    return btn;
  }

  const btnBubbleAsk = makeBubbleAction("Ask", "lk-bubble-cta", "");
  const btnBubbleExplain = makeBubbleAction("Explain", "lk-bubble-btn", "Explain this concisely");
  const btnBubbleSummarize = makeBubbleAction("Summarize", "lk-bubble-btn", "Summarize the key points");
  const btnBubbleTranslate = makeBubbleAction("Translate", "lk-bubble-btn", "Translate clearly into English (or Romanian if already English)");
  bubble.append(bMark, btnBubbleAsk, btnBubbleExplain, btnBubbleSummarize, btnBubbleTranslate);

  root.append(drawer, bubble);

  function getPageKey() {
    try {
      return (window.location.origin || "") + (window.location.pathname || "/");
    } catch {
      return "/";
    }
  }

  function normalizeChatStore(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      chats: Array.isArray(src.chats) ? src.chats : [],
      activeByPage: src.activeByPage && typeof src.activeByPage === "object" ? { ...src.activeByPage } : {}
    };
  }

  async function readChatStore() {
    if (hasExtensionRuntime() && chrome.storage?.local) {
      try {
        const res = await chrome.storage.local.get(STORAGE_CHATS_KEY);
        return normalizeChatStore(res?.[STORAGE_CHATS_KEY]);
      } catch {
        return normalizeChatStore(null);
      }
    }
    if (window.__LOOKIE_TEST_OPEN_SHADOW__ && window.localStorage) {
      try {
        return normalizeChatStore(JSON.parse(window.localStorage.getItem(PREVIEW_CHATS_KEY) || "null"));
      } catch {
        return normalizeChatStore(null);
      }
    }
    return normalizeChatStore(null);
  }

  async function writeChatStore(store) {
    const clean = normalizeChatStore(store);
    clean.chats = clean.chats
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, MAX_CHATS);

    const pageKeys = Object.keys(clean.activeByPage);
    if (pageKeys.length > 40) {
      for (const k of pageKeys.slice(0, pageKeys.length - 40)) {
        delete clean.activeByPage[k];
      }
    }

    if (hasExtensionRuntime() && chrome.storage?.local) {
      try {
        await chrome.storage.local.set({ [STORAGE_CHATS_KEY]: clean });
      } catch {
        // Ignore storage quota errors cleanly
      }
    } else if (window.__LOOKIE_TEST_OPEN_SHADOW__ && window.localStorage) {
      try {
        window.localStorage.setItem(PREVIEW_CHATS_KEY, JSON.stringify(clean));
      } catch {
        // Ignore storage quota errors cleanly
      }
    }
    return clean;
  }

  function sanitizeMessagesForStorage(list) {
    return (Array.isArray(list) ? list : [])
      .slice(-MAX_MSGS_PER_CHAT)
      .map((m) => ({
        id: String(m.id || "m-" + Date.now()),
        role: m.role === "assistant" ? "assistant" : "user",
        text: String(m.text || "").slice(0, 8000),
        modelLabel: String(m.modelLabel || ""),
        error: String(m.error || ""),
        contextChips: Array.isArray(m.contextChips) ? m.contextChips.slice(0, 4).map(String) : [],
        attachments: Array.isArray(m.attachments)
          ? m.attachments.map((a) => ({ kind: a.kind === "image" ? "image" : "text", name: String(a.name || "attachment").slice(0, 80) }))
          : []
      }));
  }

  function deriveChatTitle(list) {
    const firstUser = (list || []).find((m) => m.role === "user" && String(m.text || "").trim());
    const clean = String(firstUser?.text || "New conversation").replace(/\s+/g, " ").trim();
    return clean.slice(0, 56) || "New conversation";
  }

  function formatRelativeTime(ts) {
    const diffSec = Math.max(0, Math.round((Date.now() - (ts || Date.now())) / 1000));
    if (diffSec < 60) return "just now";
    if (diffSec < 3600) return Math.floor(diffSec / 60) + "m ago";
    if (diffSec < 86400) return Math.floor(diffSec / 3600) + "h ago";
    return Math.floor(diffSec / 86400) + "d ago";
  }

  function saveCurrentChat() {
    if (!messages.length) return Promise.resolve();
    const snapshot = sanitizeMessagesForStorage(messages);
    if (!activeChatId) {
      activeChatId = "chat-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    }
    const targetId = activeChatId;
    const pageKey = getPageKey();
    const hostname = window.location.hostname || "local";
    const pageTitle = String(document.title || "").slice(0, 80);

    chatSaveQueue = chatSaveQueue.then(async () => {
      const store = await readChatStore();
      const idx = store.chats.findIndex((c) => c.id === targetId);
      const prev = idx >= 0 ? store.chats[idx] : null;
      const entry = {
        id: targetId,
        title: deriveChatTitle(snapshot),
        pageKey,
        hostname,
        pageTitle,
        createdAt: prev?.createdAt || Date.now(),
        updatedAt: Date.now(),
        messages: snapshot
      };
      if (idx >= 0) {
        store.chats[idx] = entry;
      } else {
        store.chats.unshift(entry);
      }
      store.activeByPage[pageKey] = targetId;
      await writeChatStore(store);
      if (historyOpen) await renderHistoryList();
    });
    return chatSaveQueue;
  }

  async function restoreActiveChatForPage() {
    try {
      const store = await readChatStore();
      const pageKey = getPageKey();
      const targetId = store.activeByPage?.[pageKey];
      if (targetId && !messages.length) {
        const found = store.chats.find((c) => c.id === targetId);
        if (found && Array.isArray(found.messages) && found.messages.length) {
          activeChatId = found.id;
          messages = found.messages.map((m) => ({
            ...m,
            streaming: false,
            attachments: Array.isArray(m.attachments) ? m.attachments : []
          }));
          if (drawerOpen) renderThread();
        }
      }
    } finally {
      chatInitDone = true;
    }
    return messages.length;
  }

  function closeHistoryPanel() {
    historyOpen = false;
    historyPanel.classList.add("hidden");
    btnHdrHistory.classList.remove("active");
  }

  async function toggleHistoryPanel() {
    historyOpen = !historyOpen;
    btnHdrHistory.classList.toggle("active", historyOpen);
    historyPanel.classList.toggle("hidden", !historyOpen);
    if (historyOpen) {
      await renderHistoryList();
      historySearch.focus();
    }
  }

  async function renderHistoryList() {
    const store = await readChatStore();
    const query = historySearch.value.trim().toLowerCase();
    const currentKey = getPageKey();

    historyCountBadge.textContent = String(store.chats.length);
    while (historyList.firstChild) historyList.removeChild(historyList.firstChild);

    const filtered = store.chats.filter((c) => {
      if (!query) return true;
      const hay = `${c.title || ""} ${c.hostname || ""} ${c.pageTitle || ""}`.toLowerCase();
      return hay.includes(query);
    });

    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "lk-history-empty";
      empty.textContent = store.chats.length ? "No chats match your filter." : "No saved conversations yet.";
      historyList.appendChild(empty);
      return;
    }

    const thisPage = filtered.filter((c) => c.pageKey === currentKey);
    const recent = filtered.filter((c) => c.pageKey !== currentKey);

    const appendGroup = (heading, items) => {
      if (!items.length) return;
      const grp = document.createElement("div");
      grp.className = "lk-history-group";
      const lbl = document.createElement("div");
      lbl.className = "lk-history-group-lbl";
      lbl.textContent = heading;
      grp.appendChild(lbl);

      for (const chat of items) {
        const row = document.createElement("div");
        row.className = "lk-history-item" + (chat.id === activeChatId ? " active" : "");
        row.setAttribute("role", "button");
        row.tabIndex = 0;

        const main = document.createElement("div");
        main.className = "lk-history-item-main";

        const top = document.createElement("div");
        top.className = "lk-history-item-top";
        if (chat.id === activeChatId) {
          const dot = document.createElement("span");
          dot.className = "lk-history-dot";
          top.appendChild(dot);
        }
        const titleEl = document.createElement("span");
        titleEl.className = "lk-history-item-title";
        titleEl.textContent = chat.title || "Conversation";
        top.appendChild(titleEl);

        const metaEl = document.createElement("span");
        metaEl.className = "lk-history-item-meta";
        const count = Array.isArray(chat.messages) ? chat.messages.length : 0;
        metaEl.textContent = `${chat.hostname || "local"} · ${count} msg${count === 1 ? "" : "s"} · ${formatRelativeTime(chat.updatedAt)}`;

        main.append(top, metaEl);

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "lk-history-del";
        delBtn.title = "Delete conversation";
        delBtn.setAttribute("aria-label", "Delete conversation");
        delBtn.textContent = "×";
        delBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          deleteChatById(chat.id);
        });

        row.append(main, delBtn);
        row.addEventListener("click", () => openChatById(chat.id));
        row.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") {
            ev.preventDefault();
            openChatById(chat.id);
          }
        });
        grp.appendChild(row);
      }

      historyList.appendChild(grp);
    };

    appendGroup("This page", thisPage);
    appendGroup("Recent", recent);
  }

  async function startNewChat() {
    if (isStreaming) stopStreaming();
    activeChatId = null;
    messages = [];
    closeHistoryPanel();
    renderThread();

    const pageKey = getPageKey();
    chatSaveQueue = chatSaveQueue.then(async () => {
      const store = await readChatStore();
      delete store.activeByPage[pageKey];
      await writeChatStore(store);
    });
    await chatSaveQueue;
    setTimeout(() => textarea.focus(), 40);
  }

  async function openChatById(chatId) {
    if (isStreaming) stopStreaming();
    const store = await readChatStore();
    const found = store.chats.find((c) => c.id === chatId);
    if (!found) return;
    activeChatId = found.id;
    messages = (found.messages || []).map((m) => ({
      ...m,
      streaming: false,
      attachments: Array.isArray(m.attachments) ? m.attachments : []
    }));
    const pageKey = getPageKey();
    store.activeByPage[pageKey] = found.id;
    await writeChatStore(store);
    closeHistoryPanel();
    renderThread();
  }

  async function deleteChatById(chatId) {
    chatSaveQueue = chatSaveQueue.then(async () => {
      const store = await readChatStore();
      store.chats = store.chats.filter((c) => c.id !== chatId);
      for (const k of Object.keys(store.activeByPage)) {
        if (store.activeByPage[k] === chatId) {
          delete store.activeByPage[k];
        }
      }
      await writeChatStore(store);
    });
    await chatSaveQueue;

    if (chatId === activeChatId) {
      activeChatId = null;
      messages = [];
      renderThread();
    }
    if (historyOpen) await renderHistoryList();
  }

  async function clearAllChats() {
    if (isStreaming) stopStreaming();
    activeChatId = null;
    messages = [];
    chatSaveQueue = chatSaveQueue.then(async () => {
      await writeChatStore({ chats: [], activeByPage: {} });
    });
    await chatSaveQueue;
    renderThread();
    if (historyOpen) await renderHistoryList();
  }

  const chatInitPromise = restoreActiveChatForPage();

  // Helpers
  function hasExtensionRuntime() {
    return typeof chrome !== "undefined" && Boolean(chrome?.runtime?.id);
  }

  function isAllowedHere() {
    return settings.enabled && C.computeSiteAllowed(window.location.hostname, settings.siteFilterMode, settings.siteList);
  }

  function applyTheme() {
    const mode = settings.theme === "light" ? "light" : "dark";
    root.setAttribute("data-theme", mode);
    while (btnHdrTheme.firstChild) btnHdrTheme.removeChild(btnHdrTheme.firstChild);
    btnHdrTheme.appendChild(svgEl(mode === "light" ? ICONS.sun : ICONS.moon));
  }

  async function persistSettings(partial) {
    if (!hasExtensionRuntime()) return;
    const patch = partial && typeof partial === "object" ? partial : {};
    try {
      const res = await chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", partial: patch });
      if (res?.ok && res.settings) {
        settings = C.mergeSettings(res.settings);
        return;
      }
    } catch {
      // Fallback to read-merge-write if service worker is temporarily unavailable
    }
    if (chrome.storage?.local) {
      const raw = await chrome.storage.local.get(STORAGE_KEY);
      const current = C.mergeSettings(raw?.[STORAGE_KEY]);
      const merged = C.mergeSettings({
        ...current,
        ...patch,
        apiKeys: patch.apiKeys ? { ...current.apiKeys, ...patch.apiKeys } : current.apiKeys,
        models: patch.models ? { ...current.models, ...patch.models } : current.models,
        fetchedModels: patch.fetchedModels ? { ...current.fetchedModels, ...patch.fetchedModels } : current.fetchedModels,
        reasoningByModel: patch.reasoningByModel ? { ...current.reasoningByModel, ...patch.reasoningByModel } : current.reasoningByModel
      });
      settings = merged;
      await chrome.storage.local.set({ [STORAGE_KEY]: merged });
    }
  }

  function syncTuningPills() {
    detailPill.setValue(settings.detailLevel);
    const activeModel = C.resolveActiveModel(settings);
    const support = C.getReasoningSupport(settings.provider, activeModel, settings);
    if (!support.supported || !support.levels.length) {
      reasoningPill.wrap.classList.add("hidden");
      return;
    }
    reasoningPill.wrap.classList.remove("hidden");
    const opts = support.levels.map((lvl) => {
      const meta = C.REASONING_LEVELS[lvl] || { id: lvl, label: lvl, shortLabel: lvl };
      return { value: meta.id, label: meta.label, shortLabel: meta.shortLabel };
    });
    reasoningPill.setOptions(opts, C.resolveReasoningLevel(settings, activeModel));
  }

  function syncModelControls() {
    providerPill.setValue(settings.provider);
    const list = C.getModelsForProvider(settings, settings.provider);
    const active = C.resolveActiveModel(settings);
    const opts = list.map((m) => ({ value: m.id, label: m.label || m.id }));
    if (active && !opts.some((o) => o.value === active)) {
      opts.push({ value: active, label: active });
    }
    modelPill.setOptions(opts, active);
    syncTuningPills();
  }

  function updateSendButton() {
    while (btnSend.firstChild) btnSend.removeChild(btnSend.firstChild);
    if (isStreaming) {
      btnSend.className = "lk-send-btn stop";
      btnSend.appendChild(svgEl(ICONS.stopSquare));
      const span = document.createElement("span");
      span.textContent = "Stop";
      btnSend.appendChild(span);
    } else {
      btnSend.className = "lk-send-btn";
      btnSend.appendChild(svgEl(ICONS.arrowUp));
      const span = document.createElement("span");
      span.textContent = "Send";
      btnSend.appendChild(span);
    }
  }

  function bridgeEditor(action, extra) {
    return new Promise((resolve) => {
      const reqId = "lk-" + Math.random().toString(36).slice(2);
      const timer = setTimeout(() => {
        window.removeEventListener("__lookie_ed_res", onRes);
        resolve({ ok: false, found: false });
      }, 300);

      function onRes(ev) {
        if (ev?.detail?.id !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener("__lookie_ed_res", onRes);
        resolve(ev.detail);
      }

      window.addEventListener("__lookie_ed_res", onRes);
      window.dispatchEvent(new CustomEvent("__lookie_ed_req", {
        detail: { id: reqId, action, ...(extra || {}) }
      }));
    });
  }

  async function refreshEditorDetection() {
    const res = await bridgeEditor("PING");
    editorState = {
      found: Boolean(res?.found),
      kind: res?.kind || "",
      readOnly: Boolean(res?.readOnly)
    };
    const show = editorState.found;
    idePill.classList.toggle("hidden", !show);
    ideText.textContent = editorState.kind || "IDE";
    btnReadIde.classList.toggle("hidden", !show);
    btnCompIde.classList.toggle("hidden", !show);
    if (!messages.length) renderThread();
  }

  let ideFlashTimer = null;
  function flashIdeButton(labelText) {
    btnReadIdeLabel.textContent = labelText;
    if (ideFlashTimer) clearTimeout(ideFlashTimer);
    ideFlashTimer = setTimeout(() => {
      btnReadIdeLabel.textContent = "Attach IDE";
    }, 1350);
  }

  async function attachEditorCode() {
    const res = await bridgeEditor("READ");
    if (!res?.ok || !res.code || !res.code.trim()) {
      flashIdeButton("Editor empty");
      return;
    }

    const lineCount = res.code.split(/\r?\n/).length;
    const chipName = `${res.kind || "IDE"} · ${lineCount} line${lineCount === 1 ? "" : "s"}`;
    const existing = pendingAttachments.find((a) => a.source === "ide");

    if (existing) {
      existing.name = chipName;
      existing.size = res.code.length;
      existing.text = res.code;
      flashIdeButton("Updated");
    } else {
      pendingAttachments.push({
        id: "att-ide",
        source: "ide",
        kind: "text",
        name: chipName,
        size: res.code.length,
        text: res.code
      });
      flashIdeButton("Attached");
    }

    renderAttachmentTray();
    textarea.focus();
  }

  async function insertCodeToEditor(codeText) {
    const res = await bridgeEditor("WRITE", { code: codeText });
    return Boolean(res?.ok);
  }

  function renderAttachmentTray() {
    while (attTray.firstChild) attTray.removeChild(attTray.firstChild);
    attTray.classList.toggle("hidden", pendingAttachments.length === 0);

    for (const att of pendingAttachments) {
      const pill = document.createElement("div");
      pill.className = "lk-att-pill";
      if (att.kind === "image" && att.previewUrl) {
        const img = document.createElement("img");
        img.src = att.previewUrl;
        img.alt = att.name || "Capture";
        pill.appendChild(img);
      }
      const name = document.createElement("span");
      name.className = "mono";
      name.textContent = att.name || "Attachment";
      pill.appendChild(name);

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "lk-att-rm";
      rm.textContent = "×";
      rm.setAttribute("aria-label", "Remove attachment");
      rm.addEventListener("click", () => {
        pendingAttachments = pendingAttachments.filter((a) => a.id !== att.id);
        renderAttachmentTray();
      });
      pill.appendChild(rm);
      attTray.appendChild(pill);
    }
  }

  let activeStreamMsgId = null;
  let activeStreamBox = null;
  let streamRafId = null;

  function renderAssistantMessage(msg, box) {
    while (box.firstChild) box.removeChild(box.firstChild);

    const meta = document.createElement("div");
    meta.className = "lk-asst-meta";
    if (msg.streaming) {
      const dot = document.createElement("span");
      dot.className = "lk-pulse-dot";
      meta.appendChild(dot);
    }
    const label = document.createElement("span");
    label.className = "mono";
    label.textContent = msg.modelLabel || "Lookie";
    meta.appendChild(label);
    box.appendChild(meta);

    if (msg.error) {
      const errDiv = document.createElement("div");
      errDiv.className = "lk-error-note";
      errDiv.textContent = msg.error;
      box.appendChild(errDiv);
      return;
    }

    const parsed = D
      ? D.parseActionResponse(msg.text || "", msg.streaming)
      : { cleanText: msg.text || "", actions: [], pendingBlock: false };

    const body = document.createElement("div");
    body.className = "lk-md-body";
    M.renderMarkdown(body, parsed.cleanText || (msg.streaming && !parsed.pendingBlock ? "Thinking..." : ""), {
      hasEditor: editorState.found && !editorState.readOnly,
      onInsert: (code) => insertCodeToEditor(code),
      onCopy: (code) => navigator.clipboard?.writeText?.(code)
    });
    box.appendChild(body);

    if (parsed.pendingBlock) {
      const pend = document.createElement("div");
      pend.className = "lk-pending-actions";
      pend.textContent = "Preparing page actions...";
      box.appendChild(pend);
    }

    if (parsed.actions.length > 0) {
      box.appendChild(buildActionCard(msg, parsed.actions));
    }
  }

  function isThreadNearBottom() {
    return thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
  }

  function flushStreamRender(asstMsg) {
    if (streamRafId !== null) {
      cancelAnimationFrame(streamRafId);
      streamRafId = null;
    }
    if (!asstMsg) return;
    const stick = isThreadNearBottom();
    if (activeStreamMsgId === asstMsg.id && activeStreamBox && activeStreamBox.isConnected) {
      renderAssistantMessage(asstMsg, activeStreamBox);
      if (stick) thread.scrollTop = thread.scrollHeight;
    } else {
      renderThread({ forceScroll: stick });
    }
  }

  function scheduleStreamRender(asstMsg) {
    if (typeof requestAnimationFrame !== "function") {
      flushStreamRender(asstMsg);
      return;
    }
    if (streamRafId !== null) return;
    streamRafId = requestAnimationFrame(() => {
      streamRafId = null;
      const stick = isThreadNearBottom();
      if (activeStreamMsgId === asstMsg.id && activeStreamBox && activeStreamBox.isConnected) {
        renderAssistantMessage(asstMsg, activeStreamBox);
        if (stick) thread.scrollTop = thread.scrollHeight;
      } else {
        renderThread({ forceScroll: stick });
      }
    });
  }

  function renderThread(opts) {
    const stick = opts?.forceScroll === true || isThreadNearBottom();
    while (thread.firstChild) thread.removeChild(thread.firstChild);
    activeStreamMsgId = null;
    activeStreamBox = null;

    if (!messages.length) {
      const empty = document.createElement("div");
      empty.className = "lk-empty";

      const markWrap = document.createElement("div");
      markWrap.className = "lk-empty-mark";
      markWrap.appendChild(svgEl(ICONS.markLarge));

      const title = document.createElement("h2");
      title.className = "lk-empty-title";
      title.textContent = "Ask Lookie about this page";

      const sub = document.createElement("p");
      sub.className = "lk-empty-sub";
      sub.textContent = "Paste an image, attach code, or press Alt+A to snip a region.";

      const grid = document.createElement("div");
      grid.className = "lk-quick-grid";

      const quickItems = [
        {
          title: "Summarize page",
          hint: "Key points & takeaways",
          run: () => sendPagePrompt("Summarize the visible content on this page into clear bullet points.")
        },
        {
          title: "Fill & assist page",
          hint: "Preview & apply DOM actions",
          run: async () => {
            settings.includePageContext = true;
            settings.enablePageActions = true;
            syncContextPills();
            await persistSettings({ includePageContext: true, enablePageActions: true });
            sendUserMessage("Fill the visible interactive form fields cleanly with realistic test values.", "Fill & assist page");
          }
        },
        {
          title: editorState.found ? "Review IDE code" : "Action items",
          hint: editorState.found ? `Analyze ${editorState.kind}` : "Next steps & checklist",
          run: async () => {
            if (editorState.found) {
              await attachEditorCode();
              sendUserMessage("Review the attached editor code for bugs, edge cases, and cleaner structure.", "Review IDE code");
            } else {
              sendPagePrompt("Extract concrete action items or checklist steps from this page.");
            }
          }
        },
        {
          title: "Snip screen region",
          hint: "Alt+A vision capture",
          run: () => startSnipMode()
        }
      ];

      for (const item of quickItems) {
        const tile = document.createElement("button");
        tile.type = "button";
        tile.className = "lk-quick-tile";
        const t = document.createElement("span");
        t.className = "lk-quick-title";
        t.textContent = item.title;
        const h = document.createElement("span");
        h.className = "lk-quick-hint";
        h.textContent = item.hint;
        tile.append(t, h);
        tile.addEventListener("click", item.run);
        grid.appendChild(tile);
      }

      empty.append(markWrap, title, sub, grid);
      thread.appendChild(empty);
      return;
    }

    for (const msg of messages) {
      if (msg.role === "user") {
        const u = document.createElement("div");
        u.className = "lk-msg-user";
        u.textContent = msg.text || "";

        if (Array.isArray(msg.contextChips) && msg.contextChips.length) {
          const ctxChips = document.createElement("div");
          ctxChips.className = "lk-msg-ctx-chips";
          for (const ch of msg.contextChips) {
            const badge = document.createElement("span");
            badge.className = "lk-msg-ctx-chip";
            badge.textContent = ch;
            ctxChips.appendChild(badge);
          }
          u.appendChild(ctxChips);
        }

        if (Array.isArray(msg.attachments) && msg.attachments.length) {
          const thumbs = document.createElement("div");
          thumbs.className = "lk-msg-thumbs";
          for (const att of msg.attachments) {
            if (att.kind === "image" && att.previewUrl) {
              const img = document.createElement("img");
              img.className = "lk-msg-thumb";
              img.src = att.previewUrl;
              img.alt = att.name || "Image";
              thumbs.appendChild(img);
            } else {
              const chip = document.createElement("span");
              chip.className = "lk-msg-chip mono";
              chip.textContent = att.name || "file";
              thumbs.appendChild(chip);
            }
          }
          u.appendChild(thumbs);
        }
        thread.appendChild(u);
      } else {
        const box = document.createElement("div");
        box.className = "lk-msg-assistant";
        renderAssistantMessage(msg, box);
        if (msg.streaming) {
          activeStreamMsgId = msg.id;
          activeStreamBox = box;
        }
        thread.appendChild(box);
      }
    }

    if (stick) {
      thread.scrollTop = thread.scrollHeight;
    }
  }

  function buildActionCard(msg, actions) {
    if (!msg.actionPlan || msg.actionPlan.steps.length !== actions.length) {
      msg.actionPlan = {
        steps: actions,
        statuses: actions.map(() => "pending"),
        undoLog: [],
        applying: false
      };
    } else {
      msg.actionPlan.steps = actions;
    }

    const plan = msg.actionPlan;
    const card = document.createElement("div");
    card.className = "lk-action-card";

    const head = document.createElement("div");
    head.className = "lk-action-head";
    const title = document.createElement("span");
    title.className = "lk-action-title";
    title.appendChild(svgEl(ICONS.layers));
    const titleTxt = document.createElement("span");
    titleTxt.textContent = "Proposed page actions";
    title.appendChild(titleTxt);

    const count = document.createElement("span");
    count.className = "lk-action-count";
    count.textContent = `${actions.length} step${actions.length === 1 ? "" : "s"}`;
    head.append(title, count);

    const list = document.createElement("div");
    list.className = "lk-action-list";

    const statusEls = [];
    actions.forEach((step, idx) => {
      const row = document.createElement("div");
      row.className = "lk-action-step";
      row.addEventListener("mouseenter", () => D?.highlightRefs([step.ref]));
      row.addEventListener("mouseleave", () => D?.clearHighlights());

      const main = document.createElement("div");
      main.className = "lk-step-main";

      const verb = document.createElement("span");
      verb.className = "lk-step-verb";
      verb.textContent = step.action;

      const lbl = document.createElement("span");
      lbl.className = "lk-step-label";
      const valPreview = step.value !== undefined && step.value !== "" && ["fill", "select"].includes(step.action)
        ? ` -> ${String(step.value).slice(0, 28)}`
        : "";
      lbl.textContent = `${step.label}${valPreview}`;

      main.append(verb, lbl);

      const st = document.createElement("span");
      const cur = plan.statuses[idx] || "pending";
      st.className = `lk-step-status ${cur}`;
      st.textContent = cur === "applied" ? "Applied" : cur === "skipped" ? "Skipped" : "Pending";
      statusEls.push(st);

      row.append(main, st);
      list.appendChild(row);
    });

    const foot = document.createElement("div");
    foot.className = "lk-action-foot";

    const btnPreview = document.createElement("button");
    btnPreview.type = "button";
    btnPreview.className = "lk-action-btn";
    btnPreview.textContent = "Preview";
    btnPreview.addEventListener("click", () => {
      D?.highlightRefs(actions.map((s) => s.ref), 3200);
    });

    const btnUndo = document.createElement("button");
    btnUndo.type = "button";
    btnUndo.className = "lk-action-btn";
    btnUndo.textContent = "Undo";
    btnUndo.classList.toggle("hidden", plan.undoLog.length === 0);

    const btnApply = document.createElement("button");
    btnApply.type = "button";
    btnApply.className = "lk-action-btn lk-action-btn-cta";
    btnApply.textContent = plan.applying ? "Applying..." : plan.statuses.some((s) => s === "applied") ? "Re-apply" : "Apply all";
    btnApply.disabled = plan.applying;

    btnApply.addEventListener("click", async () => {
      if (!D || plan.applying) return;
      plan.applying = true;
      btnApply.disabled = true;
      btnApply.textContent = "Applying...";

      const res = await D.executeActionPlan(actions, (idx, status) => {
        plan.statuses[idx] = status;
        const badge = statusEls[idx];
        if (badge) {
          badge.className = `lk-step-status ${status}`;
          badge.textContent = status === "applied" ? "Applied" : status === "skipped" ? "Skipped" : "Pending";
        }
      });

      plan.undoLog = res.undoLog || [];
      plan.applying = false;
      btnApply.disabled = false;
      btnApply.textContent = "Re-apply";
      btnUndo.classList.toggle("hidden", plan.undoLog.length === 0);
      syncContextPills();
    });

    btnUndo.addEventListener("click", () => {
      if (!D || !plan.undoLog.length) return;
      D.undoActionPlan(plan.undoLog);
      plan.undoLog = [];
      plan.statuses = actions.map(() => "pending");
      statusEls.forEach((badge) => {
        badge.className = "lk-step-status pending";
        badge.textContent = "Pending";
      });
      btnApply.textContent = "Apply all";
      btnUndo.classList.add("hidden");
      syncContextPills();
    });

    foot.append(btnPreview, btnUndo, btnApply);
    card.append(head, list, foot);
    return card;
  }

  let latestPageMetrics = { kbLabel: "0.0 KB", domCount: 0 };

  function syncContextPills() {
    if (D && drawerOpen) {
      if (settings.includePageContext) {
        latestPageMetrics.kbLabel = D.extractPageContext(11000).kbLabel;
      }
      if (settings.enablePageActions) {
        latestPageMetrics.domCount = D.collectInteractiveSnapshot(120).count;
      }
    }
    const pageOn = Boolean(settings.includePageContext);
    pagePill.btn.classList.toggle("active", pageOn);
    pagePill.btn.setAttribute("aria-pressed", String(pageOn));
    pagePill.meta.textContent = pageOn ? `· ${latestPageMetrics.kbLabel}` : "";

    const actionsOn = Boolean(settings.enablePageActions);
    actionsPill.btn.classList.toggle("active", actionsOn);
    actionsPill.btn.setAttribute("aria-pressed", String(actionsOn));
    actionsPill.meta.textContent = actionsOn ? `· ${latestPageMetrics.domCount}` : "";
  }

  const SLASH_COMMANDS = [
    {
      cmd: "/summarize",
      desc: "Summarize page into concise bullet points",
      run: async (extra) => {
        settings.includePageContext = true;
        syncContextPills();
        await persistSettings({ includePageContext: true });
        const q = extra ? `Summarize this page focusing on: ${extra}` : "Summarize the visible content on this page into concise bullet points.";
        sendUserMessage(q, "/summarize" + (extra ? " " + extra : ""));
      }
    },
    {
      cmd: "/explain",
      desc: "Explain concept or selection step by step",
      run: async (extra) => {
        settings.includePageContext = true;
        syncContextPills();
        await persistSettings({ includePageContext: true });
        const q = extra ? `Explain step by step: ${extra}` : "Explain the main concepts on this page clearly with intuitive examples.";
        sendUserMessage(q, "/explain" + (extra ? " " + extra : ""));
      }
    },
    {
      cmd: "/extract",
      desc: "Extract tables, links, or structured facts",
      run: async (extra) => {
        settings.includePageContext = true;
        syncContextPills();
        await persistSettings({ includePageContext: true });
        const q = extra ? `Extract structured Markdown (${extra}) from this page.` : "Extract key structured facts, entities, or table rows from this page as Markdown.";
        sendUserMessage(q, "/extract" + (extra ? " " + extra : ""));
      }
    },
    {
      cmd: "/fill",
      desc: "Propose interactive DOM actions with Preview & Apply",
      run: async (extra) => {
        settings.includePageContext = true;
        settings.enablePageActions = true;
        syncContextPills();
        await persistSettings({ includePageContext: true, enablePageActions: true });
        const q = extra || "Fill the visible interactive form fields cleanly with realistic test values.";
        sendUserMessage(q, "/fill" + (extra ? " " + extra : ""));
      }
    },
    {
      cmd: "/code",
      desc: "Attach Web IDE code & inspect edge cases",
      run: async (extra) => {
        if (editorState.found) await attachEditorCode();
        const q = extra || "Review the attached editor code for bugs, edge cases, and cleaner structure.";
        sendUserMessage(q, "/code" + (extra ? " " + extra : ""));
      }
    },
    {
      cmd: "/translate",
      desc: "Translate visible content or selection",
      run: async (extra) => {
        settings.includePageContext = true;
        syncContextPills();
        await persistSettings({ includePageContext: true });
        const q = extra ? `Translate: ${extra}` : "Translate the highlighted or primary text on this page clearly into Romanian (or English if already Romanian).";
        sendUserMessage(q, "/translate" + (extra ? " " + extra : ""));
      }
    }
  ];

  let slashOpen = false;
  let slashMatches = [];
  let slashIndex = 0;

  function closeSlashMenu() {
    slashOpen = false;
    slashMatches = [];
    slashMenu.classList.add("hidden");
  }

  function renderSlashMenu(filterQuery) {
    const q = String(filterQuery || "").toLowerCase();
    slashMatches = SLASH_COMMANDS.filter((item) => item.cmd.startsWith(q));
    if (!slashMatches.length) {
      closeSlashMenu();
      return;
    }
    slashOpen = true;
    if (slashIndex >= slashMatches.length) slashIndex = 0;
    while (slashMenu.firstChild) slashMenu.removeChild(slashMenu.firstChild);

    slashMatches.forEach((item, idx) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "lk-slash-item" + (idx === slashIndex ? " selected" : "");
      row.setAttribute("role", "option");
      const cmdSpan = document.createElement("span");
      cmdSpan.className = "lk-slash-cmd";
      cmdSpan.textContent = item.cmd;
      const descSpan = document.createElement("span");
      descSpan.className = "lk-slash-desc";
      descSpan.textContent = item.desc;
      row.append(cmdSpan, descSpan);
      row.addEventListener("mousedown", (e) => e.preventDefault());
      row.addEventListener("click", () => {
        textarea.value = "";
        textarea.style.height = "auto";
        closeSlashMenu();
        item.run("");
      });
      slashMenu.appendChild(row);
    });

    slashMenu.classList.remove("hidden");
  }

  function sendPagePrompt(instruction) {
    if (!settings.includePageContext && D) {
      const ctx = D.extractPageContext(11000);
      const prompt = `${instruction}\n\n[Active Page Context]\nTitle: ${ctx.title}\nURL: ${ctx.url}\n${ctx.markdown}`;
      sendUserMessage(prompt, instruction, { skipPageContext: true, explicitContextChip: `Page · ${ctx.kbLabel}` });
      return;
    }
    sendUserMessage(instruction, instruction);
  }

  function submitPrompt() {
    const rawText = textarea.value.trim();
    if (!rawText && !pendingAttachments.length) return;

    if (rawText.startsWith("/")) {
      const spaceIdx = rawText.indexOf(" ");
      const cmdPart = (spaceIdx === -1 ? rawText : rawText.slice(0, spaceIdx)).toLowerCase();
      const extraPart = spaceIdx === -1 ? "" : rawText.slice(spaceIdx + 1).trim();
      const matched = SLASH_COMMANDS.find((c) => c.cmd === cmdPart) || slashMatches[slashIndex];
      if (matched) {
        textarea.value = "";
        textarea.style.height = "auto";
        closeSlashMenu();
        matched.run(extraPart);
        return;
      }
    }

    closeSlashMenu();
    textarea.value = "";
    textarea.style.height = "auto";
    sendUserMessage(rawText);
  }

  function sendUserMessage(apiText, displayText, opts) {
    if (isStreaming) stopStreaming();

    const attachments = pendingAttachments.map((att) => ({ ...att }));
    pendingAttachments = [];
    renderAttachmentTray();

    let enrichedApi = apiText || "Analyze attached input";
    const contextChips = [];
    if (opts?.explicitContextChip) {
      contextChips.push(opts.explicitContextChip);
    }

    if (D && settings.includePageContext && !opts?.skipPageContext) {
      const ctx = D.extractPageContext(11000);
      enrichedApi += `\n\n[Active Page Context]\nTitle: ${ctx.title}\nURL: ${ctx.url}`
        + (ctx.selection ? `\nSelected text: ${ctx.selection}` : "")
        + `\n${ctx.markdown}`;
      contextChips.push(`Page · ${ctx.kbLabel}`);
    }

    let domCount = 0;
    if (D && settings.enablePageActions) {
      const snap = D.collectInteractiveSnapshot(120);
      domCount = snap.count;
      latestPageMetrics.domCount = domCount;
      enrichedApi += `\n\n[Interactive DOM Map (${snap.count} elements)]\n${snap.promptText || "(none visible)"}`;
      contextChips.push(`DOM · ${snap.count}`);
    }

    const userMsg = {
      id: "u-" + Date.now(),
      role: "user",
      text: displayText || apiText || "Analyze attached input",
      apiText: enrichedApi,
      contextChips,
      attachments
    };

    const providerName = C.PROVIDERS[settings.provider].shortName;
    const modelName = C.resolveActiveModel(settings);
    const asstMsg = {
      id: "a-" + Date.now(),
      role: "assistant",
      text: "",
      streaming: true,
      error: "",
      modelLabel: `${providerName} · ${modelName}`
    };

    messages.push(userMsg, asstMsg);
    isStreaming = true;
    updateSendButton();
    renderThread({ forceScroll: true });
    saveCurrentChat();

    const historyPayload = messages
      .filter((m) => m.id !== asstMsg.id && !m.error)
      .map((m) => ({
        role: m.role,
        text: m.apiText ?? m.text,
        attachments: (m.attachments || []).map((a) => ({
          kind: a.kind,
          name: a.name,
          mimeType: a.mimeType,
          data: a.data,
          text: a.text
        }))
      }));

    const pageMeta = {
      title: document.title,
      url: window.location.href,
      hasEditor: editorState.found,
      actionsEnabled: Boolean(settings.enablePageActions)
    };

    if (typeof window.__LOOKIE_MOCK_STREAM__ === "function") {
      mockStreamAbort = new AbortController();
      window.__LOOKIE_MOCK_STREAM__({
        messages: historyPayload,
        settings,
        pageMeta,
        signal: mockStreamAbort.signal,
        onChunk: (delta) => {
          asstMsg.text += delta;
          scheduleStreamRender(asstMsg);
        },
        onDone: () => {
          asstMsg.streaming = false;
          isStreaming = false;
          updateSendButton();
          flushStreamRender(asstMsg);
          saveCurrentChat();
        },
        onError: (err) => {
          asstMsg.streaming = false;
          asstMsg.error = err;
          isStreaming = false;
          updateSendButton();
          flushStreamRender(asstMsg);
          saveCurrentChat();
        }
      });
      return;
    }

    if (!hasExtensionRuntime()) {
      asstMsg.streaming = false;
      asstMsg.error = "Extension context unavailable. Reload this tab to reconnect.";
      isStreaming = false;
      updateSendButton();
      flushStreamRender(asstMsg);
      saveCurrentChat();
      return;
    }

    const port = chrome.runtime.connect({ name: "LOOKIE_CHAT_STREAM" });
    activePort = port;

    port.onMessage.addListener((msg) => {
      if (msg.type === "CHUNK") {
        asstMsg.text += msg.text;
        scheduleStreamRender(asstMsg);
      } else if (msg.type === "DONE") {
        asstMsg.streaming = false;
        isStreaming = false;
        activePort = null;
        updateSendButton();
        flushStreamRender(asstMsg);
        saveCurrentChat();
      } else if (msg.type === "ABORTED") {
        asstMsg.streaming = false;
        isStreaming = false;
        activePort = null;
        updateSendButton();
        flushStreamRender(asstMsg);
        saveCurrentChat();
      } else if (msg.type === "ERROR") {
        asstMsg.streaming = false;
        asstMsg.error = msg.error || "Request failed.";
        isStreaming = false;
        activePort = null;
        updateSendButton();
        flushStreamRender(asstMsg);
        saveCurrentChat();
      }
    });

    port.onDisconnect.addListener(() => {
      if (activePort === port) {
        asstMsg.streaming = false;
        isStreaming = false;
        activePort = null;
        updateSendButton();
        flushStreamRender(asstMsg);
        saveCurrentChat();
      }
    });

    port.postMessage({
      type: "START",
      messages: historyPayload,
      pageMeta,
      overrideProvider: settings.provider,
      overrideModel: C.resolveActiveModel(settings),
      overrideDetailLevel: settings.detailLevel,
      overrideReasoningLevel: C.resolveReasoningLevel(settings)
    });
  }

  function stopStreaming() {
    if (mockStreamAbort) {
      mockStreamAbort.abort();
      mockStreamAbort = null;
    }
    if (activePort) {
      try {
        activePort.postMessage({ type: "ABORT" });
        activePort.disconnect();
      } catch {
        // Ignore already disconnected port
      }
      activePort = null;
    }
    const last = messages[messages.length - 1];
    if (last && last.role === "assistant") {
      last.streaming = false;
    }
    isStreaming = false;
    updateSendButton();
    flushStreamRender(last);
    saveCurrentChat();
  }

  function openDrawer() {
    if (!isAllowedHere()) return;
    ensureHostMounted();
    drawerOpen = true;
    drawer.classList.add("open");
    refreshEditorDetection();
    syncModelControls();
    syncContextPills();
    renderThread();
    if (hasExtensionRuntime()) {
      chrome.runtime.sendMessage({ type: "AUTO_SYNC_MODELS", provider: settings.provider }).catch(() => {});
    }
    if (!chatInitDone) {
      chatInitPromise.then(() => {
        if (drawerOpen) renderThread();
      });
    }
    setTimeout(() => textarea.focus(), 160);
  }

  function closeDrawer() {
    drawerOpen = false;
    closeSlashMenu();
    closeHistoryPanel();
    D?.clearHighlights();
    drawer.classList.remove("open");
  }

  function toggleDrawer() {
    if (drawerOpen) {
      closeDrawer();
    } else {
      openDrawer();
    }
  }

  function exportMarkdown() {
    if (!messages.length) return;
    const lines = [`# Lookie Transcript — ${document.title || "Tab"}`, ""];
    for (const m of messages) {
      lines.push(m.role === "user" ? "## User" : `## ${m.modelLabel || "Lookie"}`);
      lines.push(m.text || m.error || "");
      lines.push("");
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lookie-chat.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Attachments: File Picker & Paste
  function handleFiles(fileList) {
    for (const file of fileList || []) {
      if (file.size > 6 * 1024 * 1024) continue;
      if (file.type.startsWith("image/")) {
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || "");
          const base64 = dataUrl.split(",")[1];
          if (!base64) return;
          pendingAttachments.push({
            id: "att-" + Math.random().toString(36).slice(2),
            kind: "image",
            name: file.name,
            mimeType: file.type,
            data: base64,
            previewUrl: dataUrl
          });
          renderAttachmentTray();
        };
        reader.readAsDataURL(file);
      } else {
        const reader = new FileReader();
        reader.onload = () => {
          const text = String(reader.result || "").slice(0, 40000);
          pendingAttachments.push({
            id: "att-" + Math.random().toString(36).slice(2),
            kind: "text",
            name: file.name,
            size: text.length,
            text
          });
          renderAttachmentTray();
        };
        reader.readAsText(file);
      }
    }
  }

  textarea.addEventListener("input", () => {
    textarea.style.height = "auto";
    textarea.style.height = Math.min(130, textarea.scrollHeight) + "px";

    const val = textarea.value;
    if (val.startsWith("/") && !val.includes("\n") && !val.includes(" ")) {
      renderSlashMenu(val);
    } else if (slashOpen) {
      closeSlashMenu();
    }
  });

  textarea.addEventListener("keydown", (ev) => {
    if (slashOpen && slashMatches.length) {
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        slashIndex = (slashIndex + 1) % slashMatches.length;
        renderSlashMenu(textarea.value.trim());
        return;
      }
      if (ev.key === "ArrowUp") {
        ev.preventDefault();
        slashIndex = (slashIndex - 1 + slashMatches.length) % slashMatches.length;
        renderSlashMenu(textarea.value.trim());
        return;
      }
      if (ev.key === "Tab") {
        ev.preventDefault();
        textarea.value = slashMatches[slashIndex].cmd + " ";
        closeSlashMenu();
        return;
      }
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        const chosen = slashMatches[slashIndex];
        textarea.value = "";
        textarea.style.height = "auto";
        closeSlashMenu();
        chosen.run("");
        return;
      }
      if (ev.key === "Escape") {
        ev.preventDefault();
        closeSlashMenu();
        return;
      }
    }

    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      submitPrompt();
    } else if (ev.key === "Escape") {
      closeDrawer();
    }
  });

  textarea.addEventListener("paste", (ev) => {
    const items = ev.clipboardData?.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      ev.preventDefault();
      handleFiles(files);
    }
  });

  // Floating Selection Bubble
  function hideBubble() {
    bubble.classList.add("hidden");
  }

  function positionBubbleForSelection() {
    if (!settings.showSelectionBubble || !isAllowedHere() || drawerOpen) {
      hideBubble();
      return;
    }
    const sel = window.getSelection();
    const txt = sel ? sel.toString().trim() : "";
    if (!txt || txt.length < 2) {
      hideBubble();
      return;
    }
    try {
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        hideBubble();
        return;
      }
      lastSelectionText = txt.slice(0, 8000);
      ensureHostMounted();
      bubble.classList.remove("hidden");
      const bw = 240;
      const left = Math.max(10, Math.min(window.innerWidth - bw - 10, rect.left + rect.width / 2 - bw / 2));
      const top = rect.top > 48 ? rect.top - 42 : rect.bottom + 8;
      bubble.style.left = Math.round(left) + "px";
      bubble.style.top = Math.round(Math.max(8, top)) + "px";
    } catch {
      hideBubble();
    }
  }

  document.addEventListener("mouseup", (ev) => {
    if (ev.composedPath?.().includes(host)) return;
    setTimeout(positionBubbleForSelection, 15);
  });

  document.addEventListener("mousedown", (ev) => {
    if (!ev.composedPath?.().includes(host)) {
      hideBubble();
    }
  });

  // Interactive Area Screen Snip (Alt+A)
  let activeSnipCleanup = null;

  async function startSnipMode() {
    if (!isAllowedHere()) return;
    if (activeSnipCleanup) activeSnipCleanup();
    ensureHostMounted();

    const wasOpen = drawerOpen;
    if (wasOpen) drawer.classList.remove("open");
    hideBubble();

    const overlay = document.createElement("div");
    overlay.className = "lk-snip-overlay";

    const hint = document.createElement("div");
    hint.className = "lk-snip-hint";
    hint.textContent = "Drag to capture region · Esc to cancel";

    const rectEl = document.createElement("div");
    rectEl.className = "lk-snip-rect hidden";
    const dims = document.createElement("span");
    dims.className = "lk-snip-dims";
    rectEl.appendChild(dims);

    overlay.append(hint, rectEl);
    root.appendChild(overlay);

    let startX = 0;
    let startY = 0;
    let dragging = false;

    const cleanup = () => {
      window.removeEventListener("keydown", onKey, true);
      overlay.remove();
      activeSnipCleanup = null;
    };
    activeSnipCleanup = cleanup;

    const onKey = (ev) => {
      if (ev.key === "Escape") {
        cleanup();
        if (wasOpen) openDrawer();
      }
    };
    window.addEventListener("keydown", onKey, true);

    overlay.addEventListener("mousedown", (ev) => {
      dragging = true;
      startX = ev.clientX;
      startY = ev.clientY;
      rectEl.classList.remove("hidden");
      rectEl.style.left = startX + "px";
      rectEl.style.top = startY + "px";
      rectEl.style.width = "0px";
      rectEl.style.height = "0px";
      dims.textContent = "0 × 0";
    });

    overlay.addEventListener("mousemove", (ev) => {
      if (!dragging) return;
      const x = Math.min(startX, ev.clientX);
      const y = Math.min(startY, ev.clientY);
      const w = Math.abs(ev.clientX - startX);
      const h = Math.abs(ev.clientY - startY);
      rectEl.style.left = x + "px";
      rectEl.style.top = y + "px";
      rectEl.style.width = w + "px";
      rectEl.style.height = h + "px";
      dims.textContent = `${Math.round(w)} × ${Math.round(h)}`;
    });

    overlay.addEventListener("mouseup", async (ev) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.min(startX, ev.clientX);
      const y = Math.min(startY, ev.clientY);
      const w = Math.abs(ev.clientX - startX);
      const h = Math.abs(ev.clientY - startY);
      cleanup();

      if (w < 12 || h < 12) {
        if (wasOpen) openDrawer();
        return;
      }

      if (!hasExtensionRuntime()) {
        openDrawer();
        return;
      }

      // Let compositor clear overlay before visible tab capture
      await new Promise((r) => setTimeout(r, 45));
      let res;
      try {
        res = await chrome.runtime.sendMessage({ type: "CAPTURE_SNIP" });
      } catch (err) {
        res = { ok: false, error: err?.message };
      }
      if (!res?.ok || !res.dataUrl) {
        openDrawer();
        showDrawerNotice("Screen capture requires a browser shortcut or popup click (activeTab). Press Alt+A or click Screen Snip in the toolbar.", "warn");
        return;
      }

      const cropped = await cropDataUrl(res.dataUrl, x, y, w, h);
      if (cropped) {
        pendingAttachments.push({
          id: "snip-" + Date.now(),
          kind: "image",
          name: `snip-${Math.round(w)}x${Math.round(h)}.png`,
          mimeType: "image/png",
          data: cropped.base64,
          previewUrl: cropped.dataUrl
        });
        renderAttachmentTray();
      }
      openDrawer();
    });
  }

  function cropDataUrl(fullDataUrl, cssX, cssY, cssW, cssH) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const scaleX = img.naturalWidth / Math.max(1, window.innerWidth);
        const scaleY = img.naturalHeight / Math.max(1, window.innerHeight);
        const sx = Math.max(0, Math.round(cssX * scaleX));
        const sy = Math.max(0, Math.round(cssY * scaleY));
        const sw = Math.max(1, Math.round(cssW * scaleX));
        const sh = Math.max(1, Math.round(cssH * scaleY));

        const canvas = document.createElement("canvas");
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        const outUrl = canvas.toDataURL("image/png");
        resolve({ dataUrl: outUrl, base64: outUrl.split(",")[1] });
      };
      img.onerror = () => resolve(null);
      img.src = fullDataUrl;
    });
  }

  // Keyboard shortcuts fallback (Alt+X, Alt+A) with debounce against Chrome commands
  window.addEventListener("keydown", (ev) => {
    if (!ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const key = ev.key.toLowerCase();
    if (key !== "x" && key !== "a") return;
    if (!isAllowedHere()) return;
    if (Date.now() - lastCommandTrigger < 180) return;

    ev.preventDefault();
    lastCommandTrigger = Date.now();
    if (key === "x") toggleDrawer();
    if (key === "a") startSnipMode();
  });

  function applyIncomingSettings(rawSettings) {
    settings = C.mergeSettings(rawSettings);
    applyTheme();
    syncModelControls();
    syncContextPills();
    if (!isAllowedHere()) {
      closeDrawer();
      hideBubble();
    }
  }

  // Chrome Runtime Messages & Storage Sync
  if (hasExtensionRuntime()) {
    chrome.storage?.local?.get(STORAGE_KEY).then((data) => {
      applyIncomingSettings(data?.[STORAGE_KEY]);
    }).catch(() => {});

    chrome.storage?.onChanged?.addListener((changes, areaName) => {
      if (areaName === "local" && changes?.[STORAGE_KEY]?.newValue) {
        applyIncomingSettings(changes[STORAGE_KEY].newValue);
      }
    });

    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "SETTINGS_UPDATED" && msg.settings) {
        applyIncomingSettings(msg.settings);
      } else if (msg.type === "TOGGLE_DRAWER") {
        lastCommandTrigger = Date.now();
        toggleDrawer();
      } else if (msg.type === "START_SNIP") {
        lastCommandTrigger = Date.now();
        startSnipMode();
      } else if (msg.type === "ASK_SELECTION" && msg.text) {
        openDrawer();
        sendUserMessage(`Explain or help with this selected text:\n\n> ${msg.text}`, msg.text);
      } else if (msg.type === "ASK_IMAGE" && msg.image) {
        pendingAttachments.push({
          id: "img-" + Date.now(),
          kind: "image",
          name: "image.png",
          mimeType: msg.image.mimeType,
          data: msg.image.data,
          previewUrl: `data:${msg.image.mimeType};base64,${msg.image.data}`
        });
        renderAttachmentTray();
        openDrawer();
      } else if (msg.type === "NOTICE" && msg.text) {
        if (isAllowedHere()) {
          openDrawer();
          showDrawerNotice(msg.text, msg.tone || "warn");
        }
      }
    });
  }

  // Expose preview control strictly for offline test harness when flagged
  if (window.__LOOKIE_TEST_OPEN_SHADOW__) {
    window.__LOOKIE_DEBUG__ = {
      openDrawer,
      closeDrawer,
      toggleDrawer,
      startSnipMode,
      applySettings: (nextCfg) => {
        settings = C.mergeSettings(nextCfg);
        applyTheme();
        syncModelControls();
        syncContextPills();
      },
      sendUserMessage,
      startNewChat,
      openChatById,
      ready: () => chatInitPromise,
      getMessageCount: () => messages.length,
      getShadowRoot: () => shadow
    };
  }
})();
