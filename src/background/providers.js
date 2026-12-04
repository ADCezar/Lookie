/**
 * Lookie — Multi-Provider Streaming Client, Live Model Sync & Connection Check
 * Classic MV3 service worker module (`globalThis.LookieProviders`).
 */
(function initLookieProviders(root) {
  "use strict";

  function cfgHelper() {
    if (!root.LookieConfig) {
      throw new Error("LookieConfig must be loaded before LookieProviders.");
    }
    return root.LookieConfig;
  }

  function linkAbortSignal(externalSignal, initialTimeoutMs, idleTimeoutMs) {
    const controller = new AbortController();
    let timer = null;
    const armTimer = (ms) => {
      if (timer) clearTimeout(timer);
      timer = ms > 0
        ? setTimeout(() => controller.abort(new Error("Request timed out.")), ms)
        : null;
    };
    armTimer(initialTimeoutMs);

    const onAbort = () => controller.abort(externalSignal?.reason || new Error("Aborted"));
    if (externalSignal) {
      if (externalSignal.aborted) {
        onAbort();
      } else {
        externalSignal.addEventListener("abort", onAbort, { once: true });
      }
    }

    return {
      signal: controller.signal,
      touch() {
        const nextMs = typeof idleTimeoutMs === "number" ? idleTimeoutMs : initialTimeoutMs;
        armTimer(nextMs);
      },
      cleanup() {
        if (timer) clearTimeout(timer);
        if (externalSignal) externalSignal.removeEventListener("abort", onAbort);
      }
    };
  }

  async function readErrorMessage(response) {
    const fallback = `HTTP ${response.status} ${response.statusText || ""}`.trim();
    try {
      const text = await response.text();
      if (!text) return fallback;
      try {
        const json = JSON.parse(text);
        const msg = json?.error?.message || json?.message || json?.error;
        if (typeof msg === "string" && msg.trim()) {
          return `HTTP ${response.status}: ${msg.trim()}`;
        }
      } catch {
        // Plain text fallback
      }
      return `HTTP ${response.status}: ${text.slice(0, 220)}`;
    } catch {
      return fallback;
    }
  }

  async function iterateSseEvents(response, onEvent, onActivity) {
    if (!response.body) {
      throw new Error("Streaming response body unavailable.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (onActivity) onActivity();
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let sepIndex;
      while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
        const rawBlock = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);

        const dataLines = [];
        for (const rawLine of rawBlock.split("\n")) {
          if (rawLine.startsWith("data:")) {
            dataLines.push(rawLine.slice(5).trimStart());
          }
        }
        if (dataLines.length) {
          onEvent(dataLines.join("\n"));
        }
      }
    }

    if (buffer.trim()) {
      const tailLines = buffer
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart());
      if (tailLines.length) onEvent(tailLines.join("\n"));
    }
  }

  function normalizeTextFromAttachments(msg) {
    const textParts = [];
    if (typeof msg?.text === "string" && msg.text.trim()) {
      textParts.push(msg.text.trim());
    }
    if (Array.isArray(msg?.attachments)) {
      for (const att of msg.attachments) {
        if (att?.kind === "text" && typeof att.text === "string" && att.text.trim()) {
          textParts.push(`[File: ${att.name || "attachment"}]\n\`\`\`\n${att.text}\n\`\`\``);
        }
      }
    }
    return textParts.join("\n\n");
  }

  function extractImages(msg) {
    const images = [];
    if (Array.isArray(msg?.images)) {
      for (const img of msg.images) {
        if (img?.data && img?.mimeType) {
          images.push({ mimeType: img.mimeType, data: img.data });
        }
      }
    }
    if (Array.isArray(msg?.attachments)) {
      for (const att of msg.attachments) {
        if (att?.kind === "image" && att?.data && att?.mimeType) {
          images.push({ mimeType: att.mimeType, data: att.data });
        }
      }
    }
    return images;
  }

  function buildGeminiPayload(cfg, model, messages, pageMeta, options) {
    const C = cfgHelper();
    const contents = [];

    for (const msg of messages || []) {
      const role = msg?.role === "assistant" || msg?.role === "model" ? "model" : "user";
      const parts = [];
      const text = normalizeTextFromAttachments(msg);
      if (text) parts.push({ text });
      for (const img of extractImages(msg)) {
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }
      if (!parts.length) continue;

      if (contents.length && contents[contents.length - 1].role === role) {
        contents[contents.length - 1].parts.push(...parts);
      } else {
        contents.push({ role, parts });
      }
    }

    const support = C.getReasoningSupport("gemini", model, cfg);
    const level = C.resolveReasoningLevel(cfg, model);
    let generationConfig;
    if (options?.omitThinking) {
      generationConfig = {};
    } else if (support.supported) {
      generationConfig = level !== "auto"
        ? { thinkingConfig: { thinkingLevel: level } }
        : {};
    } else {
      generationConfig = { temperature: 0.4 };
    }

    const body = {
      systemInstruction: {
        parts: [{ text: C.buildSystemInstruction(cfg, pageMeta) }]
      },
      contents,
      generationConfig
    };

    if (cfg.useCodeExec) {
      body.tools = [{ codeExecution: {} }];
    }
    return body;
  }

  async function streamGemini({ cfg, model, apiKey, messages, pageMeta, signal, onChunk }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
    const payload = buildGeminiPayload(cfg, model, messages, pageMeta);
    const guard = linkAbortSignal(signal, 180000, 90000);
    try {
      let response = await fetch(url, {
        method: "POST",
        signal: guard.signal,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errMsg = await readErrorMessage(response);
        if (response.status === 400 && payload.generationConfig?.thinkingConfig && /thinking/i.test(errMsg)) {
          const fallbackPayload = buildGeminiPayload(cfg, model, messages, pageMeta, { omitThinking: true });
          response = await fetch(url, {
            method: "POST",
            signal: guard.signal,
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey
            },
            body: JSON.stringify(fallbackPayload)
          });
          if (!response.ok) {
            throw new Error(await readErrorMessage(response));
          }
        } else {
          throw new Error(errMsg);
        }
      }

      await iterateSseEvents(response, (raw) => {
        if (!raw || raw === "[DONE]") return;
        let payload;
        try {
          payload = JSON.parse(raw);
        } catch {
          // Skip partial keep-alive chunk
          return;
        }
        if (payload?.error?.message) {
          throw new Error(payload.error.message);
        }
        if (payload?.promptFeedback?.blockReason) {
          throw new Error(`Response blocked (${payload.promptFeedback.blockReason})`);
        }
        const parts = payload?.candidates?.[0]?.content?.parts || [];
        for (const part of parts) {
          if (part.thought) continue;
          if (typeof part.text === "string" && part.text) {
            onChunk(part.text);
          } else if (part.executableCode?.code) {
            const lang = (part.executableCode.language || "python").toLowerCase();
            onChunk(`\n\`\`\`${lang}\n${part.executableCode.code.trimEnd()}\n\`\`\`\n`);
          } else if (part.codeExecutionResult?.output) {
            onChunk(`\n**Execution output:**\n\`\`\`text\n${part.codeExecutionResult.output.trimEnd()}\n\`\`\`\n`);
          }
        }
      }, () => guard.touch());
    } finally {
      guard.cleanup();
    }
  }

  function buildOpenAIMessages(cfg, messages, pageMeta) {
    const C = cfgHelper();
    const out = [
      { role: "system", content: C.buildSystemInstruction(cfg, pageMeta) }
    ];

    for (const msg of messages || []) {
      const role = msg?.role === "assistant" || msg?.role === "model" ? "assistant" : "user";
      const text = normalizeTextFromAttachments(msg);
      const images = role === "user" ? extractImages(msg) : [];

      if (images.length) {
        const contentParts = [];
        if (text) contentParts.push({ type: "text", text });
        for (const img of images) {
          contentParts.push({
            type: "image_url",
            image_url: { url: `data:${img.mimeType};base64,${img.data}` }
          });
        }
        out.push({ role, content: contentParts });
      } else if (text) {
        out.push({ role, content: text });
      }
    }
    return out;
  }

  async function streamOpenAICompat({ cfg, provider, model, apiKey, messages, pageMeta, signal, onChunk }) {
    const C = cfgHelper();
    const baseUrl = provider === "openai" ? "https://api.openai.com/v1" : C.resolveBaseUrl(cfg);
    if (!baseUrl) {
      throw new Error("Missing custom endpoint Base URL.");
    }

    const headers = {
      "Content-Type": "application/json"
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    if (baseUrl.includes("openrouter.ai")) {
      headers["X-Title"] = "Lookie";
    }

    const reqBody = {
      model,
      stream: true,
      messages: buildOpenAIMessages(cfg, messages, pageMeta)
    };
    if (provider === "openai") {
      const support = C.getReasoningSupport("openai", model);
      const level = C.resolveReasoningLevel(cfg, model);
      if (support.supported && level !== "auto") {
        reqBody.reasoning_effort = level;
      }
    }

    const guard = linkAbortSignal(signal, 180000, 90000);
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        signal: guard.signal,
        headers,
        body: JSON.stringify(reqBody)
      });

      if (!response.ok) {
        throw new Error(await readErrorMessage(response));
      }

      await iterateSseEvents(response, (raw) => {
        if (!raw || raw === "[DONE]") return;
        let payload;
        try {
          payload = JSON.parse(raw);
        } catch {
          // Ignore keepalive frames
          return;
        }
        if (payload?.error?.message) {
          throw new Error(payload.error.message);
        }
        const delta = payload?.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta) {
          onChunk(delta);
        } else if (Array.isArray(delta)) {
          const textChunk = delta.map((d) => d?.text || "").join("");
          if (textChunk) onChunk(textChunk);
        }
      }, () => guard.touch());
    } finally {
      guard.cleanup();
    }
  }

  function buildAnthropicMessages(messages) {
    const out = [];
    for (const msg of messages || []) {
      const role = msg?.role === "assistant" || msg?.role === "model" ? "assistant" : "user";
      const content = [];
      if (role === "user") {
        for (const img of extractImages(msg)) {
          content.push({
            type: "image",
            source: {
              type: "base64",
              media_type: img.mimeType,
              data: img.data
            }
          });
        }
      }
      const text = normalizeTextFromAttachments(msg);
      if (text) {
        content.push({ type: "text", text });
      }
      if (!content.length) continue;

      if (out.length && out[out.length - 1].role === role) {
        out[out.length - 1].content.push(...content);
      } else {
        out.push({ role, content });
      }
    }
    return out;
  }

  async function streamAnthropic({ cfg, model, apiKey, messages, pageMeta, signal, onChunk }) {
    const C = cfgHelper();
    const reqBody = {
      model,
      max_tokens: 4096,
      stream: true,
      system: C.buildSystemInstruction(cfg, pageMeta),
      messages: buildAnthropicMessages(messages)
    };
    const support = C.getReasoningSupport("anthropic", model);
    const level = C.resolveReasoningLevel(cfg, model);
    if (support.supported && level !== "auto") {
      reqBody.thinking = { type: "adaptive" };
      reqBody.output_config = { effort: level };
    }

    const guard = linkAbortSignal(signal, 180000, 90000);
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: guard.signal,
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify(reqBody)
      });

      if (!response.ok) {
        throw new Error(await readErrorMessage(response));
      }

      await iterateSseEvents(response, (raw) => {
        if (!raw || raw === "[DONE]") return;
        let payload;
        try {
          payload = JSON.parse(raw);
        } catch {
          // Ignore non-JSON frames
          return;
        }
        if (payload?.type === "error") {
          throw new Error(payload?.error?.message || "Anthropic streaming error.");
        }
        if (payload?.type === "content_block_delta" && payload?.delta?.type === "text_delta") {
          const text = payload.delta.text;
          if (typeof text === "string" && text) {
            onChunk(text);
          }
        }
      }, () => guard.touch());
    } finally {
      guard.cleanup();
    }
  }

  async function streamCompletion({ cfg, messages, pageMeta, signal, onChunk }) {
    const C = cfgHelper();
    const merged = C.mergeSettings(cfg);
    const provider = C.resolveProvider(merged);
    const model = C.resolveActiveModel(merged);
    const apiKey = C.resolveApiKey(merged);

    if (provider !== "custom" && !apiKey) {
      throw new Error(`No API key set for ${C.PROVIDERS[provider].label}. Open Lookie settings to add one.`);
    }
    if (provider === "custom") {
      const baseUrl = C.resolveBaseUrl(merged);
      if (!apiKey && !C.isLocalhostUrl(baseUrl)) {
        throw new Error("Add a bearer token for non-local custom endpoints.");
      }
    }

    if (provider === "gemini") {
      return streamGemini({ cfg: merged, model, apiKey, messages, pageMeta, signal, onChunk });
    }
    if (provider === "anthropic") {
      return streamAnthropic({ cfg: merged, model, apiKey, messages, pageMeta, signal, onChunk });
    }
    return streamOpenAICompat({ cfg: merged, provider, model, apiKey, messages, pageMeta, signal, onChunk });
  }

  async function listProviderModels(rawCfg) {
    const C = cfgHelper();
    const cfg = C.mergeSettings(rawCfg);
    const provider = C.resolveProvider(cfg);
    const apiKey = C.resolveApiKey(cfg);

    if (provider !== "custom" && !apiKey) {
      return { ok: false, models: [], error: "Enter an API key first to sync live models." };
    }

    const sortByVersionDesc = (list) => {
      return list.sort((a, b) => {
        const [aMaj, aMin] = C.parseModelVersion(a.id);
        const [bMaj, bMin] = C.parseModelVersion(b.id);
        if (bMaj !== aMaj) return bMaj - aMaj;
        if (bMin !== aMin) return bMin - aMin;
        return a.id.localeCompare(b.id);
      });
    };

    const guard = linkAbortSignal(null, 15000);
    try {
      if (provider === "gemini") {
        const excludedRe = /(embedding|imagen|veo|tts|audio|robotics|aqa|-live-|vision-001|gecko|bison)/i;
        const collected = [];
        const seen = new Set();
        let pageToken = "";

        for (let page = 0; page < 3; page++) {
          const qs = pageToken
            ? `pageSize=100&pageToken=${encodeURIComponent(pageToken)}`
            : "pageSize=100";
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?${qs}`, {
            signal: guard.signal,
            headers: { "x-goog-api-key": apiKey }
          });
          if (!res.ok) return { ok: false, models: [], error: await readErrorMessage(res) };
          const data = await res.json();
          for (const m of data?.models || []) {
            if (!Array.isArray(m.supportedGenerationMethods) || !m.supportedGenerationMethods.includes("generateContent")) {
              continue;
            }
            const id = String(m.name || "").replace(/^models\//, "").trim();
            if (!id || seen.has(id) || excludedRe.test(id)) continue;
            seen.add(id);
            const item = {
              id,
              label: m.displayName ? `${m.displayName} (${id})` : id
            };
            if (typeof m.thinking === "boolean") {
              item.thinking = m.thinking;
            }
            collected.push(item);
          }
          pageToken = data?.nextPageToken || "";
          if (!pageToken) break;
        }

        return { ok: true, models: sortByVersionDesc(collected).slice(0, 60) };
      }

      if (provider === "anthropic") {
        const res = await fetch("https://api.anthropic.com/v1/models", {
          signal: guard.signal,
          headers: {
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true"
          }
        });
        if (!res.ok) return { ok: false, models: [], error: await readErrorMessage(res) };
        const data = await res.json();
        const models = (data?.data || [])
          .map((m) => ({ id: m.id, label: m.display_name || m.id }))
          .filter((m) => m.id);
        return { ok: true, models: sortByVersionDesc(models).slice(0, 60) };
      }

      const baseUrl = provider === "openai" ? "https://api.openai.com/v1" : C.resolveBaseUrl(cfg);
      if (!baseUrl) return { ok: false, models: [], error: "Missing Base URL." };
      const headers = {};
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const res = await fetch(`${baseUrl}/models`, {
        signal: guard.signal,
        headers
      });
      if (!res.ok) return { ok: false, models: [], error: await readErrorMessage(res) };
      const data = await res.json();
      const rawList = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      const openaiNoiseRe = /(realtime|audio|transcribe|tts|search|image|instruct|embedding|moderation)/i;
      let models = rawList
        .map((m) => {
          const id = String(m.id || m.name || "").trim();
          const label = String(m.name && m.name !== id ? `${m.name}` : id);
          return { id, label };
        })
        .filter((m) => m.id)
        .filter((m) => provider !== "openai" || (/^(gpt-|o[1-9]|chatgpt-)/.test(m.id) && !openaiNoiseRe.test(m.id)));
      if (provider === "openai") {
        models = sortByVersionDesc(models);
      }
      return { ok: true, models: models.slice(0, 60) };
    } catch (err) {
      return { ok: false, models: [], error: err?.message || "Failed to fetch model list." };
    } finally {
      guard.cleanup();
    }
  }

  async function testProviderConnection(rawCfg) {
    const C = cfgHelper();
    const cfg = C.mergeSettings(rawCfg);
    const provider = C.resolveProvider(cfg);
    const model = C.resolveActiveModel(cfg);
    const apiKey = C.resolveApiKey(cfg);
    const started = Date.now();

    if (provider !== "custom" && !apiKey) {
      return { ok: false, latencyMs: 0, provider, model, error: "API key missing" };
    }

    const guard = linkAbortSignal(null, 12000);
    try {
      let res;
      if (provider === "gemini") {
        res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}`,
          { signal: guard.signal, headers: { "x-goog-api-key": apiKey } }
        );
      } else if (provider === "anthropic") {
        res = await fetch(
          `https://api.anthropic.com/v1/models/${encodeURIComponent(model)}`,
          {
            signal: guard.signal,
            headers: {
              "x-api-key": apiKey,
              "anthropic-version": "2023-06-01",
              "anthropic-dangerous-direct-browser-access": "true"
            }
          }
        );
      } else {
        const baseUrl = provider === "openai" ? "https://api.openai.com/v1" : C.resolveBaseUrl(cfg);
        if (!baseUrl) {
          return { ok: false, latencyMs: 0, provider, model, error: "Base URL missing" };
        }
        const headers = {};
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        res = await fetch(`${baseUrl}/models`, { signal: guard.signal, headers });
      }

      const latencyMs = Date.now() - started;
      if (!res.ok) {
        return { ok: false, latencyMs, provider, model, error: await readErrorMessage(res) };
      }
      return { ok: true, latencyMs, provider, model };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        provider,
        model,
        error: err?.message || "Connection failed"
      };
    } finally {
      guard.cleanup();
    }
  }

  async function fetchImageAsBase64(imageUrl) {
    if (!imageUrl || typeof imageUrl !== "string") return null;
    if (imageUrl.startsWith("data:image/")) {
      const m = imageUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      return m ? { mimeType: m[1], data: m[2] } : null;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(imageUrl);
    } catch {
      return null;
    }
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return null;
    }

    const guard = linkAbortSignal(null, 15000);
    try {
      const res = await fetch(parsedUrl.href, { signal: guard.signal });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (blob.size > 8 * 1024 * 1024) return null;
      const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/png";
      const buf = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      const chunk = 0x4000;
      for (let i = 0; i < buf.length; i += chunk) {
        bin += String.fromCharCode(...buf.subarray(i, i + chunk));
      }
      return { mimeType, data: btoa(bin) };
    } catch {
      return null;
    } finally {
      guard.cleanup();
    }
  }

  root.LookieProviders = {
    streamCompletion,
    listProviderModels,
    testProviderConnection,
    fetchImageAsBase64
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
