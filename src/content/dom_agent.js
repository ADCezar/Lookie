/**
 * Lookie — Page Context Extractor, Interactive DOM Snapshot, & Safe Action Runner
 * Classic content script module (`globalThis.LookieDomAgent`).
 * Strictly filters password/payment fields and respects disabled/readOnly controls.
 */
(function initLookieDomAgent(root) {
  "use strict";

  const LAYER_ID = "lookie-highlight-layer";
  const ALLOWED_VERBS = new Set(["fill", "select", "check", "click", "scroll", "highlight"]);
  const IGNORE_SELECTOR = "#lookie-assistant-host, #lookie-highlight-layer, script, style, noscript, svg, template";
  const INTERACTIVE_SELECTOR = [
    "input",
    "textarea",
    "select",
    "button",
    "a[href]",
    "[role='button']",
    "[role='checkbox']",
    "[role='radio']",
    "[role='tab']",
    "[contenteditable='true']"
  ].join(", ");

  let snapshotSeq = 0;
  let refMap = new Map(); // number -> Element
  let metaMap = new Map(); // number -> snapshot item metadata
  let highlightTimer = null;

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest("#lookie-assistant-host, #lookie-highlight-layer")) return false;
    if (el.hasAttribute("hidden") || el.getAttribute("aria-hidden") === "true") return false;
    let style;
    try {
      style = window.getComputedStyle(el);
    } catch {
      return false;
    }
    if (!style || style.display === "none" || style.visibility === "hidden" || parseFloat(style.opacity || "1") === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function isSensitiveField(el) {
    if (!el) return true;
    const tag = el.tagName?.toLowerCase();
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (tag === "input" && (type === "password" || type === "hidden" || type === "file")) {
      return true;
    }
    const ac = (el.getAttribute("autocomplete") || "").toLowerCase();
    if (ac.startsWith("cc-") || ac.includes("password") || ac === "one-time-code") {
      return true;
    }
    const ident = `${el.getAttribute("name") || ""} ${el.getAttribute("id") || ""} ${el.getAttribute("aria-label") || ""}`.toLowerCase();
    if (/(card[-_]?num|cvv|cvc|security[-_]?code|ssn|passw)/i.test(ident)) {
      return true;
    }
    return false;
  }

  function resolveElementLabel(el) {
    const aria = (el.getAttribute("aria-label") || "").trim();
    if (aria) return aria;

    const labelledBy = (el.getAttribute("aria-labelledby") || "").trim();
    if (labelledBy) {
      const joined = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() || "")
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (joined) return joined;
    }

    if (el.id) {
      try {
        const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl?.textContent?.trim()) return lbl.textContent.trim().replace(/\s+/g, " ");
      } catch {
        // Ignore invalid CSS.escape edge cases
      }
    }

    const parentLbl = el.closest("label");
    if (parentLbl) {
      const cloned = parentLbl.cloneNode(true);
      cloned.querySelectorAll("input, select, textarea").forEach((n) => n.remove());
      const txt = cloned.textContent?.trim().replace(/\s+/g, " ");
      if (txt) return txt;
    }

    const placeholder = (el.getAttribute("placeholder") || "").trim();
    if (placeholder) return placeholder;

    const title = (el.getAttribute("title") || "").trim();
    if (title) return title;

    const inner = (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ");
    if (inner) return inner.slice(0, 80);

    return (el.getAttribute("name") || el.id || el.tagName?.toLowerCase() || "element").trim();
  }

  function resolveGroupContext(el) {
    const fs = el.closest?.("fieldset");
    if (!fs) return "";
    const parts = [];
    const legendEl = fs.querySelector(":scope > legend") || fs.querySelector("legend");
    const legendTxt = (legendEl?.innerText || legendEl?.textContent || "").trim().replace(/\s+/g, " ");
    if (legendTxt) parts.push(legendTxt);

    const descAttr = (fs.getAttribute("aria-describedby") || "").trim();
    if (descAttr) {
      const descTxt = descAttr
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.innerText?.trim() || document.getElementById(id)?.textContent?.trim() || "")
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (descTxt && descTxt !== legendTxt) parts.push(descTxt);
    }

    return parts.join(" · ").slice(0, 70).trim();
  }

  function serializeTable(tableEl) {
    const rows = Array.from(tableEl.querySelectorAll("tr")).slice(0, 14);
    if (!rows.length) return "";
    const out = [];
    rows.forEach((tr, rowIdx) => {
      const cells = Array.from(tr.querySelectorAll("th, td")).slice(0, 8).map((td) =>
        (td.innerText || td.textContent || "").trim().replace(/\s+/g, " ").replace(/\|/g, "\\|")
      );
      if (!cells.length) return;
      out.push("| " + cells.join(" | ") + " |");
      if (rowIdx === 0) {
        out.push("| " + cells.map(() => "---").join(" | ") + " |");
      }
    });
    return out.join("\n");
  }

  function extractPageContext(maxChars) {
    const limit = typeof maxChars === "number" && maxChars > 200 ? maxChars : 11000;
    const candidates = Array.from(document.querySelectorAll("main, article, [role='main']"));
    const primary = candidates.find((el) => isElementVisible(el) && (el.innerText || "").trim().length > 120)
      || document.body
      || document.documentElement;

    const chunks = [];
    const seenTexts = new Set();

    function pushChunk(str) {
      const clean = String(str || "").trim();
      if (!clean || seenTexts.has(clean)) return;
      seenTexts.add(clean);
      chunks.push(clean);
    }

    function walk(node) {
      if (!node || node.nodeType !== 1) return;
      if (node.matches && node.matches(IGNORE_SELECTOR)) return;
      if (node.matches && node.matches("nav, footer")) return;
      if (!isElementVisible(node)) return;

      const tag = node.tagName.toLowerCase();
      if (/^h[1-4]$/.test(tag)) {
        const lvl = Number(tag[1]);
        const txt = (node.innerText || "").trim().replace(/\s+/g, " ");
        if (txt) pushChunk("#".repeat(lvl) + " " + txt);
        return;
      }
      if (tag === "pre") {
        const code = (node.innerText || node.textContent || "").trimEnd();
        if (code) pushChunk("```\n" + code.slice(0, 2200) + "\n```");
        return;
      }
      if (tag === "table") {
        const md = serializeTable(node);
        if (md) pushChunk(md);
        return;
      }
      if (tag === "blockquote") {
        const txt = (node.innerText || "").trim().replace(/\s+/g, " ");
        if (txt) pushChunk("> " + txt);
        return;
      }
      if (tag === "li") {
        const txt = (node.innerText || "").trim().replace(/\s+/g, " ");
        if (txt) pushChunk("- " + txt);
        return;
      }
      if (tag === "p") {
        const txt = (node.innerText || "").trim().replace(/\s+/g, " ");
        if (txt) pushChunk(txt);
        return;
      }

      for (const child of node.children) {
        walk(child);
      }
    }

    if (primary) {
      walk(primary);
    }

    let markdown = chunks.join("\n\n");
    if (!markdown && primary) {
      markdown = (primary.innerText || "").replace(/\s+\n/g, "\n").trim();
    }
    if (markdown.length > limit) {
      markdown = markdown.slice(0, limit) + "\n\n...(truncated)";
    }

    const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute("content")?.trim() || "";
    const selection = (window.getSelection?.()?.toString() || "").trim().slice(0, 1200);
    const charCount = markdown.length;
    const kbLabel = charCount === 0
      ? "0.0 KB"
      : Math.max(0.1, charCount / 1024).toFixed(1) + " KB";

    return {
      title: document.title || "",
      url: window.location.href || "",
      description: metaDesc,
      markdown,
      charCount,
      kbLabel,
      selection
    };
  }

  function collectInteractiveSnapshot(maxItems) {
    const limit = typeof maxItems === "number" && maxItems > 0 ? maxItems : 120;
    snapshotSeq += 1;
    refMap = new Map();
    metaMap = new Map();

    const hasStructuredContainer = Boolean(document.querySelector("main, form, article, [role='main']"));
    const rawEls = Array.from(document.querySelectorAll(INTERACTIVE_SELECTOR));
    const tier1 = [];
    const tier2 = [];

    for (const el of rawEls) {
      if (!isElementVisible(el)) continue;
      if (isSensitiveField(el)) continue;
      if (hasStructuredContainer && el.closest("nav, header, footer") && !el.closest("form")) continue;

      const tag = el.tagName.toLowerCase();
      const role = (el.getAttribute("role") || "").toLowerCase();
      const inFormMain = Boolean(el.closest("main, form, article, [role='main']"));
      const isTier1 =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        el.getAttribute("contenteditable") === "true" ||
        role === "checkbox" ||
        role === "radio" ||
        ((tag === "button" || role === "button") && inFormMain);

      if (isTier1) tier1.push(el);
      else tier2.push(el);
    }

    const orderedEls = [...tier1, ...tier2].slice(0, limit);
    const items = [];
    const lines = [];

    for (const el of orderedEls) {
      const ref = items.length + 1;
      const tag = el.tagName.toLowerCase();
      const inputType = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : tag;
      const label = resolveElementLabel(el).slice(0, 90);
      const group = resolveGroupContext(el);
      const readOnly = Boolean(el.readOnly || el.getAttribute("aria-readonly") === "true");
      const disabled = Boolean(el.disabled || el.getAttribute("aria-disabled") === "true");

      let kind = tag;
      if (tag === "input") kind = `input:${inputType}`;
      else if (el.getAttribute("role")) kind = `role:${el.getAttribute("role")}`;

      const item = {
        ref,
        tag,
        kind,
        inputType,
        label,
        readOnly,
        disabled
      };
      if (group) item.group = group;

      let stateDesc = "";
      if (group) stateDesc += ` group=${JSON.stringify(group)}`;
      if (tag === "input" && (inputType === "checkbox" || inputType === "radio")) {
        item.checked = Boolean(el.checked);
        stateDesc += ` checked=${item.checked}`;
      } else if (tag === "select") {
        const opts = Array.from(el.options || []).slice(0, 12).map((o) => o.textContent.trim());
        item.options = opts;
        item.value = el.options?.[el.selectedIndex]?.textContent?.trim() || el.value || "";
        stateDesc += ` value=${JSON.stringify(item.value)} options=${JSON.stringify(opts)}`;
      } else if (tag === "input" || tag === "textarea") {
        item.value = String(el.value || "").slice(0, 80);
        if (item.value) stateDesc += ` value=${JSON.stringify(item.value)}`;
      } else if (el.getAttribute("contenteditable") === "true") {
        item.value = (el.textContent || "").trim().slice(0, 80);
        if (item.value) stateDesc += ` value=${JSON.stringify(item.value)}`;
      }

      if (readOnly) stateDesc += " [readonly]";
      if (disabled) stateDesc += " [disabled]";

      refMap.set(ref, el);
      metaMap.set(ref, item);
      items.push(item);
      lines.push(`[${ref}] ${kind} "${label}"${stateDesc}`);
    }

    return {
      snapshotId: snapshotSeq,
      count: items.length,
      items,
      promptText: lines.join("\n")
    };
  }

  function parseActionResponse(rawText, isStreaming) {
    const src = String(rawText || "");
    const fenceRe = /```lookie-actions\s*\n([\s\S]*?)```/g;
    const actions = [];
    let match;

    while ((match = fenceRe.exec(src)) !== null) {
      const jsonStr = match[1].trim();
      if (!jsonStr) continue;
      try {
        const parsed = JSON.parse(jsonStr);
        const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.actions) ? parsed.actions : [];
        for (const step of arr) {
          const verb = String(step?.action || "").toLowerCase().trim();
          const refNum = Number(step?.ref);
          if (!ALLOWED_VERBS.has(verb)) continue;
          if (!Number.isInteger(refNum) || refNum <= 0) continue;
          const knownMeta = metaMap.get(refNum);
          actions.push({
            action: verb,
            ref: refNum,
            value: step?.value,
            label: String(step?.label || knownMeta?.label || `Element #${refNum}`).slice(0, 80)
          });
        }
      } catch {
        // Ignore invalid action JSON cleanly
      }
    }

    let cleanText = src.replace(/```lookie-actions\s*\n[\s\S]*?```/g, "").trim();
    let pendingBlock = false;
    const partialIdx = cleanText.indexOf("```lookie-actions");
    if (partialIdx !== -1) {
      pendingBlock = Boolean(isStreaming);
      cleanText = cleanText.slice(0, partialIdx).trim();
    }

    return { cleanText, actions, pendingBlock };
  }

  function clearHighlights() {
    if (highlightTimer) {
      clearTimeout(highlightTimer);
      highlightTimer = null;
    }
    const existing = document.getElementById(LAYER_ID);
    if (existing) existing.remove();
  }

  function highlightRefs(refs, autoClearMs) {
    clearHighlights();
    const refList = (Array.isArray(refs) ? refs : [refs]).map(Number).filter((n) => Number.isInteger(n) && refMap.has(n));
    if (!refList.length) return;

    const layer = document.createElement("div");
    layer.id = LAYER_ID;
    layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483643;";

    for (const ref of refList) {
      const el = refMap.get(ref);
      if (!el || !el.isConnected) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      const box = document.createElement("div");
      box.style.cssText = [
        "position:fixed",
        `left:${Math.round(rect.left - 2)}px`,
        `top:${Math.round(rect.top - 2)}px`,
        `width:${Math.round(rect.width + 4)}px`,
        `height:${Math.round(rect.height + 4)}px`,
        "border:1.5px solid #34D399",
        "background:rgba(52,211,153,0.08)",
        "border-radius:6px",
        "box-sizing:border-box"
      ].join(";");

      const badge = document.createElement("span");
      badge.textContent = "#" + ref;
      badge.style.cssText = [
        "position:absolute",
        "top:-8px",
        "right:6px",
        "padding:1px 5px",
        "border-radius:4px",
        "background:#111113",
        "border:1px solid #34D399",
        "color:#34D399",
        "font-family:ui-monospace,SFMono-Regular,Menlo,monospace",
        "font-size:10px",
        "line-height:1.2"
      ].join(";");

      box.appendChild(badge);
      layer.appendChild(box);
    }

    (document.documentElement || document.body).appendChild(layer);

    if (typeof autoClearMs === "number" && autoClearMs > 0) {
      highlightTimer = setTimeout(clearHighlights, autoClearMs);
    }
  }

  function setNativeValue(el, nextValue) {
    const tag = el.tagName?.toLowerCase();
    let proto = HTMLInputElement.prototype;
    if (tag === "textarea") proto = HTMLTextAreaElement.prototype;
    else if (tag === "select") proto = HTMLSelectElement.prototype;

    const desc = Object.getOwnPropertyDescriptor(proto, "value");
    if (desc?.set) {
      desc.set.call(el, nextValue);
    } else {
      el.value = nextValue;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function setNativeChecked(el, nextChecked) {
    const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked");
    if (desc?.set) {
      desc.set.call(el, Boolean(nextChecked));
    } else {
      el.checked = Boolean(nextChecked);
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function applySingleStep(step) {
    const el = refMap.get(Number(step.ref));
    if (!el || !el.isConnected) {
      return { status: "skipped", detail: "Element missing" };
    }
    if (isSensitiveField(el)) {
      return { status: "skipped", detail: "Sensitive field protected" };
    }

    const verb = step.action;
    if (verb === "scroll" || verb === "highlight") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      highlightRefs([step.ref], 2200);
      return { status: "applied", detail: "Scrolled & highlighted" };
    }

    if (el.disabled || el.getAttribute("aria-disabled") === "true") {
      return { status: "skipped", detail: "Element disabled" };
    }

    const isReadOnly = Boolean(el.readOnly || el.getAttribute("aria-readonly") === "true");
    if ((verb === "fill" || verb === "select" || verb === "check") && isReadOnly) {
      return { status: "skipped", detail: "Read-only respected" };
    }

    el.scrollIntoView({ behavior: "smooth", block: "center" });
    highlightRefs([step.ref], 900);

    const tag = el.tagName.toLowerCase();
    if (verb === "fill") {
      const nextStr = step.value === undefined || step.value === null ? "" : String(step.value);
      if (tag === "input" || tag === "textarea") {
        if (tag === "input") {
          const inputType = (el.getAttribute("type") || "text").toLowerCase();
          if (["checkbox", "radio", "button", "submit", "reset", "image", "file", "range", "color"].includes(inputType)) {
            return { status: "skipped", detail: "Not a text input" };
          }
        }
        const prevValue = el.value;
        el.focus?.();
        setNativeValue(el, nextStr);
        return { status: "applied", detail: "Filled", undo: { ref: step.ref, kind: "fill", el, prevValue } };
      }
      if (el.getAttribute("contenteditable") === "true") {
        const prevText = el.textContent;
        el.focus?.();
        el.textContent = nextStr;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        return { status: "applied", detail: "Filled", undo: { ref: step.ref, kind: "contenteditable", el, prevText } };
      }
      return { status: "skipped", detail: "Not text editable" };
    }

    if (verb === "select") {
      if (tag !== "select") {
        return { status: "skipped", detail: "Not a select element" };
      }
      const target = String(step.value || "").trim();
      const targetLower = target.toLowerCase();
      const opts = Array.from(el.options || []);
      const matchOpt = opts.find((o) => o.value === target)
        || opts.find((o) => o.value.toLowerCase() === targetLower)
        || opts.find((o) => o.textContent.trim().toLowerCase() === targetLower)
        || opts.find((o) => o.textContent.trim().toLowerCase().includes(targetLower));
      if (!matchOpt) {
        return { status: "skipped", detail: "Option not found" };
      }
      const prevIndex = el.selectedIndex;
      const prevValue = el.value;
      setNativeValue(el, matchOpt.value);
      return { status: "applied", detail: "Selected", undo: { ref: step.ref, kind: "select", el, prevIndex, prevValue } };
    }

    if (verb === "check") {
      if (tag === "input" && el.type === "radio") {
        const scope = el.form || document;
        let prevRadio = null;
        if (el.name) {
          try {
            const groupRadios = Array.from(scope.querySelectorAll(`input[type="radio"][name="${CSS.escape(el.name)}"]`));
            prevRadio = groupRadios.find((r) => r.checked) || null;
          } catch {
            prevRadio = null;
          }
        }
        const prevChecked = Boolean(el.checked);
        setNativeChecked(el, true);
        return {
          status: "applied",
          detail: "Selected",
          undo: { ref: step.ref, kind: "radio", el, prevChecked, prevRadio }
        };
      }
      if (tag === "input" && el.type === "checkbox") {
        const prevChecked = Boolean(el.checked);
        const want = typeof step.value === "boolean" ? step.value : !prevChecked;
        setNativeChecked(el, want);
        return { status: "applied", detail: want ? "Checked" : "Unchecked", undo: { ref: step.ref, kind: "check", el, prevChecked } };
      }
      el.click();
      return { status: "applied", detail: "Toggled" };
    }

    if (verb === "click") {
      el.click();
      return { status: "applied", detail: "Clicked" };
    }

    return { status: "skipped", detail: "Unsupported action" };
  }

  async function executeActionPlan(actions, onStepUpdate) {
    const list = Array.isArray(actions) ? actions : [];
    const undoLog = [];
    const results = [];

    for (let i = 0; i < list.length; i++) {
      const outcome = applySingleStep(list[i]);
      results.push(outcome);
      if (outcome.undo) undoLog.push(outcome.undo);
      if (typeof onStepUpdate === "function") {
        onStepUpdate(i, outcome.status, outcome.detail);
      }
      if (i < list.length - 1) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    return { results, undoLog };
  }

  function undoActionPlan(undoLog) {
    const entries = Array.isArray(undoLog) ? [...undoLog].reverse() : [];
    let reverted = 0;
    for (const item of entries) {
      const el = item?.el;
      if (!el || !el.isConnected) continue;
      if (item.kind === "fill") {
        setNativeValue(el, item.prevValue ?? "");
        reverted++;
      } else if (item.kind === "select") {
        if (typeof item.prevIndex === "number" && el.options?.[item.prevIndex]) {
          setNativeValue(el, el.options[item.prevIndex].value);
        } else {
          setNativeValue(el, item.prevValue ?? "");
        }
        reverted++;
      } else if (item.kind === "check") {
        setNativeChecked(el, Boolean(item.prevChecked));
        reverted++;
      } else if (item.kind === "radio") {
        if (item.prevRadio && item.prevRadio.isConnected && item.prevRadio !== el) {
          setNativeChecked(item.prevRadio, true);
        } else if (!item.prevChecked) {
          setNativeChecked(el, false);
        }
        reverted++;
      } else if (item.kind === "contenteditable") {
        el.textContent = item.prevText ?? "";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        reverted++;
      }
    }
    clearHighlights();
    return reverted;
  }

  root.LookieDomAgent = {
    extractPageContext,
    collectInteractiveSnapshot,
    parseActionResponse,
    highlightRefs,
    clearHighlights,
    executeActionPlan,
    undoActionPlan
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
