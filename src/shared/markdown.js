/**
 * Lookie — Safe Zero-innerHTML Markdown, MathML LaTeX, and Table DOM Renderer
 * Classic script namespace (`globalThis.LookieMarkdown`).
 */
(function initLookieMarkdown(root) {
  "use strict";

  const MATH_NS = "http://www.w3.org/1998/Math/MathML";

  const GREEK_MAP = {
    alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε",
    zeta: "ζ", eta: "η", theta: "θ", vartheta: "ϑ", iota: "ι", kappa: "κ",
    lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", varpi: "ϖ",
    rho: "ρ", sigma: "σ", varsigma: "ς", tau: "τ", upsilon: "υ", phi: "φ",
    varphi: "ϕ", chi: "χ", psi: "ψ", omega: "ω",
    Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π",
    Sigma: "Σ", Upsilon: "Υ", Phi: "Φ", Psi: "Ψ", Omega: "Ω"
  };

  const SYMBOL_OPS = {
    times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", ast: "∗", star: "⋆",
    leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈",
    equiv: "≡", sim: "∼", simeq: "≃", cong: "≅", propto: "∝",
    to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔",
    Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", iff: "⇔", mapsto: "↦",
    forall: "∀", exists: "∃", nexists: "∄", in: "∈", notin: "∉", ni: "∋",
    subset: "⊂", subseteq: "⊆", supset: "⊃", supseteq: "⊇",
    cup: "∪", cap: "∩", setminus: "∖", empty: "∅", varnothing: "∅",
    land: "∧", wedge: "∧", lor: "∨", vee: "∨", neg: "¬", lnot: "¬",
    oplus: "⊕", otimes: "⊗", odot: "⊙", perp: "⊥", parallel: "∥", angle: "∠",
    dots: "…", ldots: "…", cdots: "⋯", vdots: "⋮", ddots: "⋱",
    partial: "∂", nabla: "∇", quad: "\u2003", qquad: "\u2003\u2003",
    ",": "\u2009", ";": "\u2005", ":": "\u2005", "!": "", " ": " ",
    "{": "{", "}": "}", "%": "%", "&": "&", "#": "#", "_": "_"
  };

  const BIG_OPS = {
    sum: "∑", prod: "∏", coprod: "∐", int: "∫", iint: "∬", oint: "∮",
    bigcup: "⋃", bigcap: "⋂", bigvee: "⋁", bigwedge: "⋀", bigoplus: "⊕"
  };

  const FUNC_NAMES = new Set([
    "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan",
    "sinh", "cosh", "tanh", "log", "ln", "exp", "lim", "limsup", "liminf",
    "max", "min", "sup", "inf", "arg", "det", "dim", "gcd", "ker", "mod", "bmod", "pmod"
  ]);

  const ACCENT_MAP = {
    bar: "¯", overline: "¯", hat: "^", widehat: "^", vec: "→", tilde: "~", widetilde: "~", dot: "˙", ddot: "¨"
  };

  function mEl(tag, attrs, children) {
    const el = document.createElementNS(MATH_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) el.setAttribute(k, String(v));
      }
    }
    if (Array.isArray(children)) {
      for (const c of children) {
        if (c) el.appendChild(c);
      }
    } else if (typeof children === "string") {
      el.textContent = children;
    } else if (children) {
      el.appendChild(children);
    }
    return el;
  }

  function tokenizeLatex(src) {
    const tokens = [];
    let i = 0;
    const s = String(src || "");

    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === "\\") {
        if (i + 1 < s.length) {
          const next = s[i + 1];
          if (next === "\\") {
            tokens.push({ type: "newline", value: "\\\\", start: i, end: i + 2 });
            i += 2;
            continue;
          }
          if (/[a-zA-Z]/.test(next)) {
            let j = i + 1;
            while (j < s.length && /[a-zA-Z]/.test(s[j])) j++;
            tokens.push({ type: "cmd", name: s.slice(i + 1, j), start: i, end: j });
            i = j;
            continue;
          }
          tokens.push({ type: "cmd", name: next, start: i, end: i + 2 });
          i += 2;
          continue;
        }
        i++;
        continue;
      }
      if (ch === "{" || ch === "}" || ch === "[" || ch === "]" || ch === "^" || ch === "_" || ch === "&") {
        tokens.push({ type: ch, value: ch, start: i, end: i + 1 });
        i++;
        continue;
      }
      if (/\d/.test(ch)) {
        let j = i;
        while (j < s.length && /\d/.test(s[j])) j++;
        if (s[j] === "." && j + 1 < s.length && /\d/.test(s[j + 1])) {
          j++;
          while (j < s.length && /\d/.test(s[j])) j++;
        }
        tokens.push({ type: "num", value: s.slice(i, j), start: i, end: j });
        i = j;
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        tokens.push({ type: "ident", value: ch, start: i, end: i + 1 });
        i++;
        continue;
      }
      tokens.push({ type: "op", value: ch, start: i, end: i + 1 });
      i++;
    }
    return tokens;
  }

  function extractRawBraced(src, tokAfterCmd) {
    if (!tokAfterCmd || tokAfterCmd.type !== "{") return null;
    let depth = 1;
    let i = tokAfterCmd.end;
    while (i < src.length && depth > 0) {
      if (src[i] === "\\" && i + 1 < src.length) {
        i += 2;
        continue;
      }
      if (src[i] === "{") depth++;
      else if (src[i] === "}") depth--;
      i++;
    }
    return {
      text: src.slice(tokAfterCmd.end, Math.max(tokAfterCmd.end, i - 1)),
      endPos: i
    };
  }

  function renderLatexToMathML(tex, displayMode) {
    const cleanTex = String(tex || "").trim();
    const mathEl = mEl("math", displayMode ? { display: "block" } : {});

    try {
      const tokens = tokenizeLatex(cleanTex);
      let pos = 0;

      const peek = () => tokens[pos] || null;
      const next = () => tokens[pos++] || null;

      function parseSequence(stopFn) {
        const nodes = [];
        while (pos < tokens.length) {
          const t = peek();
          if (stopFn && stopFn(t)) break;
          if (t.type === "}" || t.type === "newline" || t.type === "&") break;
          const node = parseAtomWithScripts();
          if (node) nodes.push(node);
        }
        if (nodes.length === 0) return mEl("mrow");
        if (nodes.length === 1) return nodes[0];
        return mEl("mrow", null, nodes);
      }

      function parseDelimitedGroup() {
        const t = peek();
        if (!t) return mEl("mrow");
        if (t.type === "{") {
          next();
          const inner = parseSequence((tok) => tok.type === "}");
          if (peek()?.type === "}") next();
          return inner;
        }
        return parsePrimaryAtom().node;
      }

      function parseOptionalBracket() {
        if (peek()?.type !== "[") return null;
        next();
        const inner = parseSequence((tok) => tok.type === "]" || tok.type === "}");
        if (peek()?.type === "]") next();
        return inner;
      }

      function parseDelimiterChar() {
        const t = next();
        if (!t) return "";
        if (t.type === "cmd") {
          if (t.name === ".") return "";
          if (t.name === "{" || t.name === "lbrace") return "{";
          if (t.name === "}" || t.name === "rbrace") return "}";
          if (t.name === "lvert" || t.name === "rvert" || t.name === "|") return "|";
          if (t.name === "langle") return "⟨";
          if (t.name === "rangle") return "⟩";
          return SYMBOL_OPS[t.name] || t.name;
        }
        return t.value || "";
      }

      function parseEnvironment(envName) {
        const rows = [];
        let curRow = [];
        let curCells = [];
        while (pos < tokens.length) {
          const t = peek();
          if (t.type === "cmd" && t.name === "end") {
            next();
            const raw = extractRawBraced(cleanTex, peek());
            if (raw) {
              while (pos < tokens.length && tokens[pos].start < raw.endPos) pos++;
            }
            break;
          }
          if (t.type === "newline") {
            next();
            curRow.push(mEl("mtd", null, curCells.length <= 1 ? (curCells[0] || mEl("mrow")) : mEl("mrow", null, curCells)));
            rows.push(mEl("mtr", null, curRow));
            curRow = [];
            curCells = [];
            continue;
          }
          if (t.type === "&") {
            next();
            curRow.push(mEl("mtd", null, curCells.length <= 1 ? (curCells[0] || mEl("mrow")) : mEl("mrow", null, curCells)));
            curCells = [];
            continue;
          }
          const cellItem = parseAtomWithScripts();
          if (cellItem) curCells.push(cellItem);
        }
        if (curCells.length || curRow.length) {
          curRow.push(mEl("mtd", null, curCells.length <= 1 ? (curCells[0] || mEl("mrow")) : mEl("mrow", null, curCells)));
          rows.push(mEl("mtr", null, curRow));
        }

        const table = mEl("mtable", null, rows);
        if (envName === "pmatrix") return mEl("mrow", null, [mEl("mo", { stretchy: "true" }, "("), table, mEl("mo", { stretchy: "true" }, ")")]);
        if (envName === "bmatrix") return mEl("mrow", null, [mEl("mo", { stretchy: "true" }, "["), table, mEl("mo", { stretchy: "true" }, "]")]);
        if (envName === "vmatrix") return mEl("mrow", null, [mEl("mo", { stretchy: "true" }, "|"), table, mEl("mo", { stretchy: "true" }, "|")]);
        if (envName === "cases") return mEl("mrow", null, [mEl("mo", { stretchy: "true" }, "{"), table]);
        return table;
      }

      function parsePrimaryAtom() {
        const t = next();
        if (!t) return { node: mEl("mrow"), isBigOp: false };

        if (t.type === "{") {
          const inner = parseSequence((tok) => tok.type === "}");
          if (peek()?.type === "}") next();
          return { node: inner, isBigOp: false };
        }

        if (t.type === "num") {
          return { node: mEl("mn", null, t.value), isBigOp: false };
        }

        if (t.type === "ident") {
          return { node: mEl("mi", null, t.value), isBigOp: false };
        }

        if (t.type === "op" || t.type === "[" || t.type === "]") {
          return { node: mEl("mo", null, t.value), isBigOp: false };
        }

        if (t.type === "cmd") {
          const name = t.name;

          if (name === "frac" || name === "dfrac" || name === "tfrac") {
            const num = parseDelimitedGroup();
            const den = parseDelimitedGroup();
            return { node: mEl("mfrac", null, [num, den]), isBigOp: false };
          }

          if (name === "sqrt") {
            const idxNode = parseOptionalBracket();
            const bodyNode = parseDelimitedGroup();
            if (idxNode) {
              return { node: mEl("mroot", null, [bodyNode, idxNode]), isBigOp: false };
            }
            return { node: mEl("msqrt", null, [bodyNode]), isBigOp: false };
          }

          if (name === "text" || name === "textrm" || name === "mathrm" || name === "textbf" || name === "mathbf" || name === "operatorname") {
            const raw = extractRawBraced(cleanTex, peek());
            if (raw) {
              while (pos < tokens.length && tokens[pos].start < raw.endPos) pos++;
              if (name === "mathbf" || name === "textbf") {
                return { node: mEl("mi", { mathvariant: "bold" }, raw.text), isBigOp: false };
              }
              if (name === "mathrm" || name === "operatorname") {
                return { node: mEl("mi", { mathvariant: "normal" }, raw.text), isBigOp: name === "operatorname" && raw.text === "lim" };
              }
              return { node: mEl("mtext", null, raw.text), isBigOp: false };
            }
            const arg = parseDelimitedGroup();
            return { node: arg, isBigOp: false };
          }

          if (ACCENT_MAP[name]) {
            const inner = parseDelimitedGroup();
            return { node: mEl("mover", { accent: "true" }, [inner, mEl("mo", null, ACCENT_MAP[name])]), isBigOp: false };
          }

          if (name === "underline") {
            const inner = parseDelimitedGroup();
            return { node: mEl("munder", { accentunder: "true" }, [inner, mEl("mo", null, "_")]), isBigOp: false };
          }

          if (name === "left") {
            const leftSym = parseDelimiterChar();
            const inner = parseSequence((tok) => tok.type === "cmd" && tok.name === "right");
            let rightSym = "";
            if (peek()?.type === "cmd" && peek()?.name === "right") {
              next();
              rightSym = parseDelimiterChar();
            }
            const children = [];
            if (leftSym) children.push(mEl("mo", { stretchy: "true" }, leftSym));
            children.push(inner);
            if (rightSym) children.push(mEl("mo", { stretchy: "true" }, rightSym));
            return { node: mEl("mrow", null, children), isBigOp: false };
          }

          if (name === "begin") {
            const raw = extractRawBraced(cleanTex, peek());
            const envName = raw ? raw.text.trim() : "";
            if (raw) {
              while (pos < tokens.length && tokens[pos].start < raw.endPos) pos++;
            }
            return { node: parseEnvironment(envName), isBigOp: false };
          }

          if (name === "infty") {
            return { node: mEl("mn", null, "∞"), isBigOp: false };
          }

          if (BIG_OPS[name]) {
            return { node: mEl("mo", { largeop: "true" }, BIG_OPS[name]), isBigOp: true };
          }

          if (GREEK_MAP[name]) {
            return { node: mEl("mi", null, GREEK_MAP[name]), isBigOp: false };
          }

          if (FUNC_NAMES.has(name)) {
            return { node: mEl("mi", { mathvariant: "normal" }, name), isBigOp: name === "lim" || name === "max" || name === "min" || name === "sup" || name === "inf" };
          }

          if (Object.prototype.hasOwnProperty.call(SYMBOL_OPS, name)) {
            const sym = SYMBOL_OPS[name];
            if (!sym) return { node: mEl("mrow"), isBigOp: false };
            return { node: mEl("mo", null, sym), isBigOp: false };
          }

          if (name === "not") {
            return { node: mEl("mo", null, "¬"), isBigOp: false };
          }

          return { node: mEl("mi", { mathvariant: "normal" }, name), isBigOp: false };
        }

        return { node: mEl("mrow"), isBigOp: false };
      }

      function parseAtomWithScripts() {
        const atom = parsePrimaryAtom();
        let sub = null;
        let sup = null;

        while (peek() && (peek().type === "_" || peek().type === "^")) {
          const scriptTok = next();
          const arg = parseDelimitedGroup();
          if (scriptTok.type === "_") sub = arg;
          else sup = arg;
        }

        if (!sub && !sup) return atom.node;

        if (atom.isBigOp) {
          if (sub && sup) return mEl("munderover", null, [atom.node, sub, sup]);
          if (sub) return mEl("munder", null, [atom.node, sub]);
          return mEl("mover", null, [atom.node, sup]);
        }

        if (sub && sup) return mEl("msubsup", null, [atom.node, sub, sup]);
        if (sub) return mEl("msub", null, [atom.node, sub]);
        return mEl("msup", null, [atom.node, sup]);
      }

      const rootSeq = parseSequence(null);
      if (rootSeq.tagName === "mrow" && rootSeq.childNodes.length > 0) {
        while (rootSeq.firstChild) mathEl.appendChild(rootSeq.firstChild);
      } else if (rootSeq.childNodes.length > 0 || rootSeq.textContent) {
        mathEl.appendChild(rootSeq);
      }
      return mathEl;
    } catch {
      const fallback = document.createElement("code");
      fallback.className = "lk-math-fallback";
      fallback.textContent = cleanTex;
      return fallback;
    }
  }

  function isLikelyCurrency(body) {
    const b = String(body || "").trim();
    if (!b) return true;
    if (/^\d[\d,.\s]*(and|or|to)?$/i.test(b)) return true;
    if (/^\d[\d,.\s]+\b[a-zA-Z]{2,}\b/.test(b) && !/[\\^_{}=<>+*/-]/.test(b)) return true;
    return false;
  }

  function isSafeHref(rawUrl) {
    try {
      const url = new URL(String(rawUrl || "").trim());
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }

  function appendInline(parent, text) {
    const src = String(text || "");
    const pattern = /(`[^`\n]+`|\$\$[^$\n]+?\$\$|\\\[[^\]\n]+?\\\]|\\\((?:[^\\]|\\.)+?\\\)|(?<!\\)\$(?!\s)(?:[^$\n\\]|\\.)+?(?<!\s)\$(?!\d)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\n]+\))/g;
    let cursor = 0;
    let match;

    while ((match = pattern.exec(src)) !== null) {
      if (match.index > cursor) {
        parent.appendChild(document.createTextNode(src.slice(cursor, match.index)));
      }
      const token = match[0];

      if (token.startsWith("`") && token.endsWith("`")) {
        const code = document.createElement("code");
        code.className = "lk-inline-code";
        code.textContent = token.slice(1, -1);
        parent.appendChild(code);
      } else if (token.startsWith("$$") && token.endsWith("$$")) {
        const wrap = document.createElement("span");
        wrap.className = "lk-math-inline";
        wrap.appendChild(renderLatexToMathML(token.slice(2, -2), false));
        parent.appendChild(wrap);
      } else if (token.startsWith("\\[") && token.endsWith("\\]")) {
        const wrap = document.createElement("span");
        wrap.className = "lk-math-inline";
        wrap.appendChild(renderLatexToMathML(token.slice(2, -2), false));
        parent.appendChild(wrap);
      } else if (token.startsWith("\\(") && token.endsWith("\\)")) {
        const wrap = document.createElement("span");
        wrap.className = "lk-math-inline";
        wrap.appendChild(renderLatexToMathML(token.slice(2, -2), false));
        parent.appendChild(wrap);
      } else if (token.startsWith("$") && token.endsWith("$")) {
        const body = token.slice(1, -1);
        if (isLikelyCurrency(body)) {
          parent.appendChild(document.createTextNode(token));
        } else {
          const wrap = document.createElement("span");
          wrap.className = "lk-math-inline";
          wrap.appendChild(renderLatexToMathML(body, false));
          parent.appendChild(wrap);
        }
      } else if (token.startsWith("**") && token.endsWith("**")) {
        const strong = document.createElement("strong");
        appendInline(strong, token.slice(2, -2));
        parent.appendChild(strong);
      } else if (token.startsWith("*") && token.endsWith("*")) {
        const em = document.createElement("em");
        appendInline(em, token.slice(1, -1));
        parent.appendChild(em);
      } else if (token.startsWith("[")) {
        const closeBracket = token.indexOf("](");
        const label = token.slice(1, closeBracket);
        const href = token.slice(closeBracket + 2, -1);
        if (isSafeHref(href)) {
          const a = document.createElement("a");
          a.className = "lk-link";
          a.href = href;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = label;
          parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(token));
        }
      }
      cursor = pattern.lastIndex;
    }

    if (cursor < src.length) {
      parent.appendChild(document.createTextNode(src.slice(cursor)));
    }
  }

  function buildCodeBlock(lang, codeText, options) {
    const wrap = document.createElement("div");
    wrap.className = "lk-code-card";

    const bar = document.createElement("div");
    bar.className = "lk-code-bar";

    const langBadge = document.createElement("span");
    langBadge.className = "lk-code-lang";
    langBadge.textContent = (lang || "code").toUpperCase();
    bar.appendChild(langBadge);

    const actions = document.createElement("div");
    actions.className = "lk-code-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "lk-code-btn";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", async () => {
      try {
        if (typeof options?.onCopy === "function") {
          await options.onCopy(codeText);
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(codeText);
        }
        copyBtn.textContent = "Copied";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 1400);
      } catch {
        copyBtn.textContent = "Failed";
        setTimeout(() => { copyBtn.textContent = "Copy"; }, 1400);
      }
    });
    actions.appendChild(copyBtn);

    if (options?.hasEditor && typeof options?.onInsert === "function") {
      const insertBtn = document.createElement("button");
      insertBtn.type = "button";
      insertBtn.className = "lk-code-btn lk-code-btn-insert";
      insertBtn.textContent = "Insert";
      insertBtn.addEventListener("click", async () => {
        const ok = await options.onInsert(codeText);
        insertBtn.textContent = ok ? "Inserted" : "Read-only";
        setTimeout(() => { insertBtn.textContent = "Insert"; }, 1600);
      });
      actions.appendChild(insertBtn);
    }

    bar.appendChild(actions);
    wrap.appendChild(bar);

    const pre = document.createElement("pre");
    pre.className = "lk-code-pre";
    const code = document.createElement("code");
    code.textContent = codeText;
    pre.appendChild(code);
    wrap.appendChild(pre);

    return wrap;
  }

  function splitPipeCells(line) {
    const trimmed = String(line || "").trim();
    const core = trimmed.replace(/^\|/, "").replace(/\|$/, "");
    return core.split("|").map((c) => c.trim());
  }

  function isTableSeparatorLine(line) {
    const trimmed = String(line || "").trim();
    if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
    const cells = splitPipeCells(trimmed);
    return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  }

  function isBlockMathStart(trimmed) {
    return trimmed.startsWith("$$") || trimmed.startsWith("\\[");
  }

  function renderMathBlock(tex) {
    const block = document.createElement("div");
    block.className = "lk-math-block";
    block.appendChild(renderLatexToMathML(tex, true));
    return block;
  }

  function renderMarkdown(container, markdownText, options) {
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    const lines = String(markdownText || "").replace(/\r\n/g, "\n").split("\n");
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      // Fenced code block (```lang)
      const fenceMatch = line.match(/^```([\w.+-]*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || "text";
        const buf = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          buf.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        container.appendChild(buildCodeBlock(lang, buf.join("\n"), options));
        continue;
      }

      if (!trimmed) {
        i++;
        continue;
      }

      // Single-line display math: $$...$$ or \[...\]
      if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 4) {
        container.appendChild(renderMathBlock(trimmed.slice(2, -2)));
        i++;
        continue;
      }
      if (trimmed.startsWith("\\[") && trimmed.endsWith("\\]") && trimmed.length > 4) {
        container.appendChild(renderMathBlock(trimmed.slice(2, -2)));
        i++;
        continue;
      }

      // Multi-line display math: $$ ... $$ or \[ ... \]
      if (trimmed.startsWith("$$") || trimmed.startsWith("\\[")) {
        const isBracket = trimmed.startsWith("\\[");
        const endDelim = isBracket ? "\\]" : "$$";
        const firstInner = trimmed.slice(2);
        const buf = firstInner ? [firstInner] : [];
        i++;
        let closed = false;
        while (i < lines.length) {
          const curTrim = lines[i].trim();
          const endIdx = lines[i].indexOf(endDelim);
          if (endIdx !== -1) {
            const beforeEnd = lines[i].slice(0, endIdx);
            if (beforeEnd.trim()) buf.push(beforeEnd);
            i++;
            closed = true;
            break;
          }
          if (curTrim || buf.length) buf.push(lines[i]);
          i++;
        }
        const tex = buf.join(" ").trim();
        if (tex || closed) {
          container.appendChild(renderMathBlock(tex));
        }
        continue;
      }

      // Markdown pipe table
      if (line.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
        const headers = splitPipeCells(line);
        i += 2;
        const wrap = document.createElement("div");
        wrap.className = "lk-table-wrap";
        const table = document.createElement("table");
        table.className = "lk-md-table";

        const thead = document.createElement("thead");
        const headTr = document.createElement("tr");
        for (const hText of headers) {
          const th = document.createElement("th");
          appendInline(th, hText);
          headTr.appendChild(th);
        }
        thead.appendChild(headTr);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");
        while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
          const rowCells = splitPipeCells(lines[i]);
          const tr = document.createElement("tr");
          for (let c = 0; c < headers.length; c++) {
            const td = document.createElement("td");
            appendInline(td, rowCells[c] || "");
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
          i++;
        }
        table.appendChild(tbody);
        wrap.appendChild(table);
        container.appendChild(wrap);
        continue;
      }

      // Horizontal rule (---, ***, ___)
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
        const hr = document.createElement("hr");
        hr.className = "lk-md-hr";
        container.appendChild(hr);
        i++;
        continue;
      }

      // Headings (# through ######)
      const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (headingMatch) {
        const level = Math.min(4, headingMatch[1].length);
        const h = document.createElement("h" + level);
        h.className = "lk-md-h" + level;
        appendInline(h, headingMatch[2]);
        container.appendChild(h);
        i++;
        continue;
      }

      // Blockquote (> ...)
      if (/^>\s?/.test(line)) {
        const quote = document.createElement("blockquote");
        quote.className = "lk-md-quote";
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^>\s?/, ""));
          i++;
        }
        appendInline(quote, quoteLines.join(" "));
        container.appendChild(quote);
        continue;
      }

      // Unordered list (- item / * item)
      if (/^\s*[-*]\s+/.test(line)) {
        const ul = document.createElement("ul");
        ul.className = "lk-md-list";
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInline(li, lines[i].replace(/^\s*[-*]\s+/, ""));
          ul.appendChild(li);
          i++;
        }
        container.appendChild(ul);
        continue;
      }

      // Ordered list (1. item)
      if (/^\s*\d+\.\s+/.test(line)) {
        const ol = document.createElement("ol");
        ol.className = "lk-md-list lk-md-ol";
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const li = document.createElement("li");
          appendInline(li, lines[i].replace(/^\s*\d+\.\s+/, ""));
          ol.appendChild(li);
          i++;
        }
        container.appendChild(ol);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^```/.test(lines[i]) &&
        !isBlockMathStart(lines[i].trim()) &&
        !(lines[i].includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) &&
        !/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i]) &&
        !/^#{1,6}\s+/.test(lines[i]) &&
        !/^>\s?/.test(lines[i]) &&
        !/^\s*[-*]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i])
      ) {
        pLines.push(lines[i]);
        i++;
      }
      const p = document.createElement("p");
      p.className = "lk-md-p";
      pLines.forEach((pLine, idx) => {
        if (idx > 0) p.appendChild(document.createElement("br"));
        appendInline(p, pLine);
      });
      container.appendChild(p);
    }
  }

  root.LookieMarkdown = {
    renderMarkdown,
    renderLatexToMathML,
    isSafeHref
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
