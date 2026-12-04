/**
 * Lookie — Shared Configuration, Provider Catalogs, and Prompt Assembly
 * Zero-bundler classic global (`globalThis.LookieConfig`) shared across MV3 contexts.
 */
(function initLookieConfig(root) {
  "use strict";

  const PROVIDERS = {
    gemini: {
      id: "gemini",
      label: "Gemini",
      shortName: "Gemini",
      defaultModel: "gemini-4-hydrogen",
      supportsCodeExec: true,
      supportsLiveSync: true,
      keyPlaceholder: "Gemini API key (AIza...)",
      models: [
        { id: "gemini-4-hydrogen", label: "4 Hydrogen", note: "Fast, multimodal" },
        { id: "gemini-4-neon", label: "4 Neon", note: "Complex reasoning" },
        { id: "gemini-4-carbon", label: "4 Carbon", note: "Deep code & research" },
        { id: "gemini-4-argon", label: "4 Argon", note: "High-throughput" },
        { id: "gemini-3.8-flash", label: "3.8 Flash", note: "Previous gen fast" },
        { id: "gemini-3.5-flash-lite", label: "3.5 Flash Lite", note: "Ultra-low latency" }
      ]
    },
    openai: {
      id: "openai",
      label: "OpenAI",
      shortName: "OpenAI",
      defaultModel: "gpt-6.2-sol",
      supportsCodeExec: false,
      supportsLiveSync: true,
      keyPlaceholder: "OpenAI API key (sk-...)",
      models: [
        { id: "gpt-6.2-sol", label: "GPT-6.2 Sol", note: "Flagship multimodal" },
        { id: "gpt-6.1-sol", label: "GPT-6.1 Sol", note: "Stable flagship" },
        { id: "gpt-6.2-astra", label: "GPT-6.2 Astra", note: "Reasoning & code" },
        { id: "gpt-6.1-terra", label: "GPT-6.1 Terra", note: "Balanced agentic" },
        { id: "gpt-6-luna", label: "GPT-6 Luna", note: "Fast & efficient" }
      ]
    },
    anthropic: {
      id: "anthropic",
      label: "Claude",
      shortName: "Claude",
      defaultModel: "claude-sonnet-5-5",
      supportsCodeExec: false,
      supportsLiveSync: true,
      keyPlaceholder: "Anthropic key (sk-ant-...)",
      models: [
        { id: "claude-sonnet-5-5", label: "Sonnet 5.5", note: "Balanced engineering" },
        { id: "claude-opus-5-5", label: "Opus 5.5", note: "Deepest analysis" },
        { id: "claude-haiku-5-5", label: "Haiku 5.5", note: "Near-instant replies" },
        { id: "claude-fable-5-2", label: "Fable 5.2", note: "Extended writing" }
      ]
    },
    custom: {
      id: "custom",
      label: "Custom",
      shortName: "Custom",
      defaultModel: "qwen3-coder:8b",
      supportsCodeExec: false,
      supportsLiveSync: true,
      keyPlaceholder: "Bearer token (optional for Ollama)",
      presets: [
        {
          id: "ollama",
          label: "Ollama (Local)",
          baseUrl: "http://localhost:11434/v1",
          defaultModel: "qwen3-coder:8b",
          requiresKey: false
        },
        {
          id: "openrouter",
          label: "OpenRouter",
          baseUrl: "https://openrouter.ai/api/v1",
          defaultModel: "google/gemini-4-hydrogen",
          requiresKey: true
        },
        {
          id: "groq",
          label: "Groq",
          baseUrl: "https://api.groq.com/openai/v1",
          defaultModel: "llama-4-scout-17b-16e-instruct",
          requiresKey: true
        }
      ],
      models: [
        { id: "qwen3-coder:8b", label: "qwen3-coder:8b (Ollama)" },
        { id: "llama3.3:8b", label: "llama3.3:8b (Ollama)" },
        { id: "google/gemini-4-hydrogen", label: "Gemini 4 Hydrogen (OpenRouter)" },
        { id: "anthropic/claude-sonnet-5-5", label: "Claude Sonnet 5.5 (OpenRouter)" },
        { id: "llama-4-scout-17b-16e-instruct", label: "Llama 4 Scout (Groq)" }
      ]
    }
  };

  const PERSONAS = {
    balanced: {
      id: "balanced",
      label: "Balanced",
      prompt: "Provide clear, accurate, direct answers tailored to the page or snippet provided."
    },
    coder: {
      id: "coder",
      label: "Code",
      prompt: "Think like a senior software engineer. Focus on clean, runnable code, edge cases, complexity, and concise technical fixes."
    },
    tutor: {
      id: "tutor",
      label: "Tutor",
      prompt: "Teach step by step with strong intuition and clear reasoning before summarizing the takeaway."
    },
    brief: {
      id: "brief",
      label: "Brief",
      prompt: "Answer directly with maximum signal and minimal words. Skip preambles, recaps, and unnecessary commentary."
    }
  };

  const DETAIL_LEVELS = {
    concise: {
      id: "concise",
      label: "Concise",
      prompt: "STRICT CONCISE MODE: Output ONLY the final direct answer or single best runnable code block. No greetings, no intros, no requirement summaries, no alternative options, no step-by-step breakdowns, and no trailing explanations or pitfall notes unless explicitly requested."
    },
    balanced: {
      id: "balanced",
      label: "Balanced",
      prompt: "Balance brevity with essential context and examples."
    },
    detailed: {
      id: "detailed",
      label: "Detailed",
      prompt: "Provide thorough depth, trade-offs, and explicit reasoning."
    }
  };

  const REASONING_LEVELS = {
    auto: { id: "auto", label: "Auto", shortLabel: "Auto" },
    minimal: { id: "minimal", label: "Minimal", shortLabel: "Min" },
    low: { id: "low", label: "Low", shortLabel: "Low" },
    medium: { id: "medium", label: "Medium", shortLabel: "Med" },
    high: { id: "high", label: "High", shortLabel: "High" },
    xhigh: { id: "xhigh", label: "Extra High", shortLabel: "XHigh" }
  };

  const DEFAULT_SETTINGS = {
    enabled: true,
    theme: "dark",
    provider: "gemini",
    apiKeys: {
      gemini: "",
      openai: "",
      anthropic: "",
      custom: ""
    },
    models: {
      gemini: PROVIDERS.gemini.defaultModel,
      openai: PROVIDERS.openai.defaultModel,
      anthropic: PROVIDERS.anthropic.defaultModel,
      custom: PROVIDERS.custom.defaultModel
    },
    fetchedModels: {
      gemini: [],
      openai: [],
      anthropic: [],
      custom: []
    },
    modelSyncAt: {
      gemini: 0,
      openai: 0,
      anthropic: 0,
      custom: 0
    },
    customModel: "",
    customBaseUrl: "http://localhost:11434/v1",
    useCodeExec: true,
    persona: "coder",
    detailLevel: "balanced",
    reasoningLevel: "medium",
    reasoningByModel: {},
    showSelectionBubble: true,
    includePageContext: true,
    enablePageActions: false,
    customContext: "",
    siteFilterMode: "all",
    siteList: ""
  };

  function resolveProvider(cfg) {
    const id = cfg && typeof cfg.provider === "string" ? cfg.provider.toLowerCase() : "gemini";
    return PROVIDERS[id] ? id : "gemini";
  }

  function mergeSettings(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    const provider = resolveProvider(src);

    const apiKeys = {
      gemini: typeof src.apiKeys?.gemini === "string" ? src.apiKeys.gemini : "",
      openai: typeof src.apiKeys?.openai === "string" ? src.apiKeys.openai : "",
      anthropic: typeof src.apiKeys?.anthropic === "string" ? src.apiKeys.anthropic : "",
      custom: typeof src.apiKeys?.custom === "string" ? src.apiKeys.custom : ""
    };

    const models = {
      gemini: typeof src.models?.gemini === "string" && src.models.gemini.trim()
        ? src.models.gemini.trim()
        : PROVIDERS.gemini.defaultModel,
      openai: typeof src.models?.openai === "string" && src.models.openai.trim()
        ? src.models.openai.trim()
        : PROVIDERS.openai.defaultModel,
      anthropic: typeof src.models?.anthropic === "string" && src.models.anthropic.trim()
        ? src.models.anthropic.trim()
        : PROVIDERS.anthropic.defaultModel,
      custom: typeof src.models?.custom === "string" && src.models.custom.trim()
        ? src.models.custom.trim()
        : PROVIDERS.custom.defaultModel
    };

    const normalizeList = (arr) => {
      if (!Array.isArray(arr)) return [];
      const seen = new Set();
      const out = [];
      for (const item of arr) {
        const id = typeof item === "string" ? item.trim() : String(item?.id || "").trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const entry = {
          id,
          label: typeof item === "object" && item?.label ? String(item.label).trim() : id
        };
        if (typeof item === "object" && typeof item?.thinking === "boolean") {
          entry.thinking = item.thinking;
        }
        out.push(entry);
      }
      return out.slice(0, 60);
    };

    const fetchedModels = {
      gemini: normalizeList(src.fetchedModels?.gemini),
      openai: normalizeList(src.fetchedModels?.openai),
      anthropic: normalizeList(src.fetchedModels?.anthropic),
      custom: normalizeList(src.fetchedModels?.custom)
    };

    const modelSyncAt = {
      gemini: Number(src.modelSyncAt?.gemini) || 0,
      openai: Number(src.modelSyncAt?.openai) || 0,
      anthropic: Number(src.modelSyncAt?.anthropic) || 0,
      custom: Number(src.modelSyncAt?.custom) || 0
    };

    const customBaseUrl = typeof src.customBaseUrl === "string" && src.customBaseUrl.trim()
      ? src.customBaseUrl.trim().replace(/\/+$/, "")
      : DEFAULT_SETTINGS.customBaseUrl;

    const reasoningByModel = {};
    if (src.reasoningByModel && typeof src.reasoningByModel === "object") {
      for (const [mId, lvl] of Object.entries(src.reasoningByModel)) {
        const cleanId = String(mId || "").trim();
        if (cleanId && REASONING_LEVELS[lvl]) {
          reasoningByModel[cleanId] = lvl;
        }
      }
    }

    return {
      enabled: src.enabled !== false,
      theme: src.theme === "light" ? "light" : "dark",
      provider,
      apiKeys,
      models,
      fetchedModels,
      modelSyncAt,
      customModel: typeof src.customModel === "string" ? src.customModel.trim() : "",
      customBaseUrl,
      useCodeExec: src.useCodeExec !== false,
      persona: PERSONAS[src.persona] ? src.persona : DEFAULT_SETTINGS.persona,
      detailLevel: DETAIL_LEVELS[src.detailLevel] ? src.detailLevel : DEFAULT_SETTINGS.detailLevel,
      reasoningLevel: REASONING_LEVELS[src.reasoningLevel] ? src.reasoningLevel : DEFAULT_SETTINGS.reasoningLevel,
      reasoningByModel,
      showSelectionBubble: src.showSelectionBubble !== false,
      includePageContext: src.includePageContext !== false,
      enablePageActions: src.enablePageActions === true,
      customContext: typeof src.customContext === "string" ? src.customContext : "",
      siteFilterMode: ["all", "allow", "block"].includes(src.siteFilterMode) ? src.siteFilterMode : "all",
      siteList: typeof src.siteList === "string" ? src.siteList : ""
    };
  }

  function parseModelVersion(modelId) {
    const s = String(modelId || "").toLowerCase();
    let m = s.match(/gemini-(\d+)(?:\.(\d+))?/);
    if (m) return [Number(m[1]), Number(m[2] || 0)];
    m = s.match(/gpt-(\d+)(?:\.(\d+))?/);
    if (m) return [Number(m[1]), Number(m[2] || 0)];
    m = s.match(/(?:^|\/)o(\d+)(?:\.(\d+))?/);
    if (m) return [Number(m[1]), Number(m[2] || 0)];
    m = s.match(/claude-(?:[a-z]+-)?(\d+)(?:[.-](\d+))?/);
    if (m) return [Number(m[1]), Number(m[2] || 0)];
    return [0, 0];
  }

  function compareVersionsDesc(aId, bId) {
    const [aMaj, aMin] = parseModelVersion(aId);
    const [bMaj, bMin] = parseModelVersion(bId);
    if (bMaj !== aMaj) return bMaj - aMaj;
    if (bMin !== aMin) return bMin - aMin;
    return String(aId).localeCompare(String(bId));
  }

  function getModelsForProvider(cfg, providerId) {
    const pid = providerId || resolveProvider(cfg);
    const meta = PROVIDERS[pid] || PROVIDERS.gemini;
    const seen = new Set();
    const presetItems = [];
    let maxMajor = 0;
    let maxMinor = 0;

    for (const m of meta.models) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      presetItems.push({ id: m.id, label: m.label, source: "preset" });
      if (pid !== "custom") {
        const [maj, min] = parseModelVersion(m.id);
        if (maj > maxMajor || (maj === maxMajor && min > maxMinor)) {
          maxMajor = maj;
          maxMinor = min;
        }
      }
    }

    const fetched = Array.isArray(cfg?.fetchedModels?.[pid]) ? cfg.fetchedModels[pid] : [];
    const newerLive = [];
    const otherLive = [];
    for (const f of fetched) {
      const id = String(f?.id || "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const item = {
        id,
        label: f.label || id,
        source: "live",
        ...(typeof f.thinking === "boolean" ? { thinking: f.thinking } : {})
      };
      if (pid !== "custom") {
        const [maj, min] = parseModelVersion(id);
        if (maj > maxMajor || (maj === maxMajor && min > maxMinor)) {
          newerLive.push(item);
          continue;
        }
      }
      otherLive.push(item);
    }

    if (pid !== "custom") {
      newerLive.sort((a, b) => compareVersionsDesc(a.id, b.id));
      otherLive.sort((a, b) => compareVersionsDesc(a.id, b.id));
    }

    return [...newerLive, ...presetItems, ...otherLive];
  }

  function resolveActiveModel(cfg) {
    const p = resolveProvider(cfg);
    const override = typeof cfg?.customModel === "string" ? cfg.customModel.trim() : "";
    if (override) return override;
    const selected = cfg?.models?.[p];
    if (typeof selected === "string" && selected.trim()) return selected.trim();
    return PROVIDERS[p].defaultModel;
  }

  function resolveApiKey(cfg) {
    const p = resolveProvider(cfg);
    return typeof cfg?.apiKeys?.[p] === "string" ? cfg.apiKeys[p].trim() : "";
  }

  function getReasoningSupport(provider, modelId, cfg) {
    const p = String(provider || "").toLowerCase();
    const m = String(modelId || "").trim();
    const fetchedEntry = Array.isArray(cfg?.fetchedModels?.[p])
      ? cfg.fetchedModels[p].find((item) => item?.id === m)
      : null;

    if (p === "gemini") {
      const [major, minor] = parseModelVersion(m);
      if (major >= 5) {
        return { supported: true, levels: ["auto", "low", "medium", "high", "xhigh"] };
      }
      if (major === 4) {
        if (minor > 0 || /(neon|hydrogen)/i.test(m)) {
          return { supported: true, levels: ["auto", "low", "medium", "high", "xhigh"] };
        }
        return { supported: true, levels: ["auto", "low", "medium", "high"] };
      }
      if (/^(gemini-3\.5-flash-lite|gemini-3\.6-flash|gemini-3-flash-preview|gemini-3\.1-flash-lite)/i.test(m)) {
        return { supported: true, levels: ["auto", "minimal", "low", "medium", "high"] };
      }
      if (major === 3 || (major === 2 && minor >= 5)) {
        return { supported: true, levels: ["auto", "low", "medium", "high"] };
      }
      if (fetchedEntry?.thinking === true) {
        return { supported: true, levels: ["auto", "low", "medium", "high"] };
      }
      return { supported: false, levels: [] };
    }
    if (p === "openai") {
      const [major] = parseModelVersion(m);
      if ((/^gpt-/i.test(m) && major >= 6) || /^o[1-9]/i.test(m)) {
        return { supported: true, levels: ["auto", "low", "medium", "high", "xhigh"] };
      }
      return { supported: false, levels: [] };
    }
    if (p === "anthropic") {
      const [major, minor] = parseModelVersion(m);
      if (major > 5 || (major === 5 && minor >= 5)) {
        return { supported: true, levels: ["auto", "low", "medium", "high", "xhigh"] };
      }
      return { supported: false, levels: [] };
    }
    return { supported: false, levels: [] };
  }

  function resolveReasoningLevel(cfg, modelId) {
    const p = resolveProvider(cfg);
    const activeModel = modelId || resolveActiveModel(cfg);
    const support = getReasoningSupport(p, activeModel, cfg);
    if (!support.supported || !support.levels.length) return "auto";

    const raw = cfg?.reasoningByModel?.[activeModel] || cfg?.reasoningLevel || "medium";
    if (support.levels.includes(raw)) return raw;
    if (raw === "xhigh" && support.levels.includes("high")) return "high";
    return support.levels.includes("medium") ? "medium" : support.levels[0];
  }

  function resolveBaseUrl(cfg) {
    const raw = typeof cfg?.customBaseUrl === "string" ? cfg.customBaseUrl.trim() : DEFAULT_SETTINGS.customBaseUrl;
    return raw.replace(/\/+$/, "");
  }

  function isLocalhostUrl(urlStr) {
    try {
      const parsed = new URL(urlStr);
      return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  function computeSiteAllowed(hostname, mode, listStr) {
    const cleanHost = String(hostname || "").toLowerCase().trim();
    const activeMode = mode || "all";
    if (activeMode === "all" || !cleanHost) return true;

    const entries = String(listStr || "")
      .split(/[\n,;]+/)
      .map((s) => s.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0])
      .filter(Boolean);

    const matched = entries.some((pattern) => {
      if (pattern.startsWith("*.")) {
        const domain = pattern.slice(2);
        return cleanHost === domain || cleanHost.endsWith("." + domain);
      }
      return cleanHost === pattern || cleanHost.endsWith("." + pattern);
    });

    if (activeMode === "allow") return matched;
    if (activeMode === "block") return !matched;
    return true;
  }

  function buildSystemInstruction(cfg, pageMeta) {
    const merged = mergeSettings(cfg);
    const personaMeta = PERSONAS[merged.persona] || PERSONAS.balanced;
    const detailMeta = DETAIL_LEVELS[merged.detailLevel] || DETAIL_LEVELS.balanced;
    const isConcise = merged.detailLevel === "concise";

    const parts = [
      "You are Lookie, a calm, high-precision AI assistant integrated into the user's browser.",
      personaMeta.prompt,
      isConcise
        ? "Length & format rule (overrides verbose persona defaults): " + detailMeta.prompt
        : detailMeta.prompt,
      "Format code using fenced Markdown blocks with explicit language identifiers when relevant."
    ];

    if (merged.customContext.trim()) {
      parts.push("User preferences:\n" + merged.customContext.trim());
    }

    if (pageMeta && (pageMeta.title || pageMeta.url)) {
      const info = [
        pageMeta.title ? "Page title: " + pageMeta.title : "",
        pageMeta.url ? "URL: " + pageMeta.url : "",
        pageMeta.hasEditor ? "A Web IDE / code editor is active on this tab." : ""
      ].filter(Boolean);
      if (info.length) parts.push("Active tab context:\n" + info.join("\n"));
    }

    if (pageMeta?.actionsEnabled) {
      parts.push([
        "Interactive Page Actions mode is enabled.",
        isConcise
          ? "When the user wants to fill, select, toggle, click, scroll to, or highlight interactive elements listed in [Interactive DOM Map], reply directly with the fenced block tagged ```lookie-actions containing a JSON array of actions (no prose unless essential)."
          : "When the user wants to fill, select, toggle, click, scroll to, or highlight interactive elements listed in [Interactive DOM Map], reply with a brief explanation followed by a fenced block tagged ```lookie-actions containing a JSON array of actions.",
        'Each item must use only numeric [ref] IDs from [Interactive DOM Map] and allowed verbs: {"action":"fill"|"select"|"check"|"click"|"scroll"|"highlight","ref":1,"value":"...","label":"Short human label"}.',
        "Strict safety rules: never target password or payment fields, never bypass read-only or disabled controls, and never interact with CAPTCHAs."
      ].join("\n"));
    }

    return parts.join("\n\n");
  }

  root.LookieConfig = {
    PROVIDERS,
    PERSONAS,
    DETAIL_LEVELS,
    REASONING_LEVELS,
    DEFAULT_SETTINGS,
    resolveProvider,
    mergeSettings,
    getModelsForProvider,
    resolveActiveModel,
    resolveApiKey,
    parseModelVersion,
    getReasoningSupport,
    resolveReasoningLevel,
    resolveBaseUrl,
    isLocalhostUrl,
    computeSiteAllowed,
    buildSystemInstruction
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
