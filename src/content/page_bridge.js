/**
 * Lookie — Safe MAIN-World Web IDE Bridge
 * Communicates strictly via CustomEvents (`__lookie_ed_req` / `__lookie_ed_res`).
 * Respects editor read-only state and leaves page clipboard behavior untouched.
 */
(function initLookiePageBridge() {
  "use strict";

  const REQ_EVENT = "__lookie_ed_req";
  const RES_EVENT = "__lookie_ed_res";

  function detectEditor() {
    // 1. Monaco Editor
    try {
      const editors = window.monaco?.editor?.getEditors?.();
      if (Array.isArray(editors) && editors.length > 0) {
        const active = editors.find((ed) => ed.hasTextFocus?.()) || editors[0];
        if (active) {
          const optEnum = window.monaco?.editor?.EditorOption?.readOnly;
          const readOnly = typeof optEnum !== "undefined" ? Boolean(active.getOption?.(optEnum)) : false;
          return { kind: "Monaco", instance: active, readOnly };
        }
      }
    } catch {
      // Ignore unavailable Monaco API
    }

    // 2. Ace Editor
    try {
      const aceEl = document.querySelector(".ace_editor");
      const aceInst = aceEl && (window.ace?.edit ? aceEl.env?.editor || window.ace.edit(aceEl) : aceEl.env?.editor);
      if (aceInst && typeof aceInst.getValue === "function") {
        const readOnly = Boolean(aceInst.getReadOnly?.());
        return { kind: "Ace", instance: aceInst, readOnly };
      }
    } catch {
      // Ignore unavailable Ace instance
    }

    // 3. CodeMirror 5
    try {
      const cmEl = document.querySelector(".CodeMirror");
      const cm5 = cmEl?.CodeMirror;
      if (cm5 && typeof cm5.getValue === "function") {
        const readOnly = Boolean(cm5.getOption?.("readOnly"));
        return { kind: "CodeMirror 5", instance: cm5, readOnly };
      }
    } catch {
      // Ignore unavailable CM5
    }

    // 4. CodeMirror 6
    try {
      const cm6El = document.querySelector(".cm-editor");
      const view = cm6El?.cmView?.view || cm6El?.querySelector(".cm-content")?.cmView?.view;
      if (view && view.state?.doc) {
        const contentDom = cm6El.querySelector(".cm-content");
        const readOnly = Boolean(view.state?.readOnly || contentDom?.getAttribute("contenteditable") === "false");
        return { kind: "CodeMirror 6", instance: view, readOnly };
      }
    } catch {
      // Ignore unavailable CM6
    }

    return null;
  }

  function readEditorCode(ed) {
    if (!ed) return "";
    if (ed.kind === "Monaco") {
      const model = ed.instance.getModel?.();
      return model ? model.getValue() : "";
    }
    if (ed.kind === "Ace" || ed.kind === "CodeMirror 5") {
      return ed.instance.getValue();
    }
    if (ed.kind === "CodeMirror 6") {
      return ed.instance.state.doc.toString();
    }
    return "";
  }

  function insertIntoEditor(ed, code) {
    if (!ed || ed.readOnly) {
      return { ok: false, reason: "read-only" };
    }

    try {
      if (ed.kind === "Monaco") {
        const selection = ed.instance.getSelection?.();
        if (selection) {
          ed.instance.executeEdits("lookie-insert", [{
            range: selection,
            text: code,
            forceMoveMarkers: true
          }]);
          return { ok: true };
        }
      }

      if (ed.kind === "Ace") {
        const pos = ed.instance.getCursorPosition?.();
        if (pos && ed.instance.session?.insert) {
          ed.instance.session.insert(pos, code);
          return { ok: true };
        }
      }

      if (ed.kind === "CodeMirror 5") {
        ed.instance.replaceSelection(code, "around");
        return { ok: true };
      }

      if (ed.kind === "CodeMirror 6") {
        const sel = ed.instance.state.selection.main;
        ed.instance.dispatch({
          changes: { from: sel.from, to: sel.to, insert: code }
        });
        return { ok: true };
      }
    } catch {
      return { ok: false, reason: "insert-error" };
    }

    return { ok: false, reason: "unsupported" };
  }

  window.addEventListener(REQ_EVENT, (ev) => {
    const detail = ev?.detail || {};
    const reqId = detail.id;
    const action = detail.action;
    const ed = detectEditor();

    let payload = { id: reqId, ok: false, found: Boolean(ed), kind: ed?.kind || "", readOnly: Boolean(ed?.readOnly) };

    if (action === "PING") {
      payload.ok = true;
    } else if (action === "READ") {
      if (ed) {
        payload.ok = true;
        payload.code = readEditorCode(ed);
      }
    } else if (action === "WRITE") {
      const res = insertIntoEditor(ed, String(detail.code || ""));
      payload.ok = res.ok;
      payload.reason = res.reason || "";
    }

    window.dispatchEvent(new CustomEvent(RES_EVENT, { detail: payload }));
  });
})();
