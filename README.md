# Lookie

Minimalist, high-craft Chrome Manifest V3 AI side-panel assistant for streaming multi-provider chat, region screen snipping, and safe Web IDE assistance — with Dark and Light modes and zero external servers.

<p align="center">
  <img src="assets/screenshots/popup_settings.png" alt="Lookie Popup Settings UI" width="265" />
  &nbsp;&nbsp;
  <img src="assets/screenshots/side_chat_drawer.png" alt="Lookie Side Chat Drawer and Web IDE Integration" width="445" />
</p>

<p align="center">
  <img src="assets/screenshots/page_actions.png" alt="Lookie Live Page Context and Interactive DOM Actions" width="725" />
</p>

## Highlights

- **Calm Daylight & Dark Aesthetics** — Designed with neutral charcoal (`#111113`), tonal surface layering (`#18181B`), crisp Light Mode (`#FAFAFA`), subtle hairline dividers, tabular monospace telemetry, and sage status indicators without neon gradients or visual clutter.
- **Live Page Context (`Page`)** — Toggleable structured page extraction (`dom_agent.js`) that cleans headings, code blocks, Markdown tables, and text selections with live KB size telemetry attached directly in the Side Chat composer.
- **Interactive DOM Actions with Preview, Apply & Undo (`Actions`)** — Opt-in DOM inspection maps visible controls to deterministic `#ref` IDs (strictly excluding `password` / payment inputs and respecting `readOnly` / `disabled` fields). Proposed steps render as an interactive Linear-style card with viewport **`Preview`** highlights, staggered **`Apply all`**, and one-click **`Undo`** rollback.
- **Slash Commands (`/`)** — Type `/` in the composer for instant command autocomplete (`/summarize`, `/explain`, `/extract`, `/fill`, `/code`, `/translate`) with keyboard navigation (`ArrowUp`/`ArrowDown`/`Tab`/`Enter`).
- **Multi-Provider BYOK Routing** — Bring your own API keys (stored exclusively in local `chrome.storage.local`) or connect local/custom endpoints across **Google Gemini**, **OpenAI**, **Anthropic Claude**, **Ollama**, **OpenRouter**, **Groq**, or any OpenAI-compatible URL.
- **Live Model Catalog Sync (`↻`) & Pre-Flight Test** — Curated model presets with one-click live `/models` discovery from each provider's API, custom model ID override, and latency-timed connection verification.
- **Streaming Side Chat Drawer (`Alt+X`)** — Isolated inside a closed Shadow DOM so webpage CSS never interferes; supports mid-chat provider/model switching, assistant personas (`Balanced`, `Code`, `Tutor`, `Brief`), inline **Detail level** (`Concise` / `Balanced` / `Detailed`), per-model **Reasoning effort** (`Auto` / `Low` / `Medium` / `High` / `Extra High` wired to Gemini 3/4 `thinkingConfig`, OpenAI GPT-6 `reasoning_effort`, and Claude 5.5 `output_config.effort`), clipboard image paste (`Ctrl+V`), file attachments, and one-click `.md` export.
- **Native MathML LaTeX & Markdown Tables** — Renders block (`$$...$$`, `\[...\]`) and inline (`\(...\)`, guarded `$...$`) math via zero-`innerHTML` DOM MathML (fractions, roots, sub/superscripts, matrices, symbols) alongside structured Markdown tables with zero external dependencies.
- **Persistent Chat History & Multi-Thread Resume** — Automatically saves and restores each page's active conversation across refreshes (`chrome.storage.local`), with an in-drawer **Chat history** panel (`This page` & `Recent` groups, instant search filter, `+ New chat`, and per-thread delete) while omitting heavy raw base64 payloads.
- **Interactive Screen Snip (`Alt+A`)** — Native viewport drag-and-crop overlay built on `chrome.tabs.captureVisibleTab` and `HTMLCanvasElement`, automatically scaling by device pixel ratio and attaching snapshots straight to the chat composer.
- **Floating Selection Bubble & Context Menus** — Highlight text on any page for quick `Ask`, `Explain`, `Summarize`, or `Translate` actions, or right-click images/selections directly.
- **Safe Web IDE Bridge** — Detects Ace, CodeMirror 5/6, and Monaco editors in an isolated MAIN-world bridge via `CustomEvent` messages to read code or insert fenced Markdown snippets while strictly respecting editor read-only state.
- **Privacy-First Controls** — Master extension toggle (`OFF` badge indicator), per-domain allowlist/blocklist filtering, customizable system instructions, and direct browser-to-provider requests with zero analytics or proxy backends.

## Supported Providers & Model Catalog

| Provider | Curated Models | Live Sync Endpoint | Code Sandbox |
| :--- | :--- | :--- | :--- |
| **Google Gemini** | `gemini-4-hydrogen` (default), `gemini-4-neon`, `gemini-4-carbon`, `gemini-4-argon`, `gemini-3.8-flash`, `gemini-3.5-flash-lite` | `GET /v1beta/models` | Python Code Execution |
| **OpenAI** | `gpt-6.2-sol` (default), `gpt-6.1-sol`, `gpt-6.2-astra`, `gpt-6.1-terra`, `gpt-6-luna` | `GET /v1/models` | — |
| **Anthropic Claude** | `claude-sonnet-5-5` (default), `claude-opus-5-5`, `claude-haiku-5-5`, `claude-fable-5-2` | `GET /v1/models` | — |
| **Custom / Local** | `qwen3-coder:8b` (Ollama), OpenRouter (`google/gemini-4-hydrogen`), Groq (`llama-4-scout-17b-16e-instruct`), any OpenAI-compatible endpoint | `GET <baseUrl>/models` | — |

## Architecture

```text
Lookie/
├── manifest.json                 # Chrome Manifest V3 configuration, shortcuts & permissions
├── assets/
│   ├── icons/                    # Crisp capsule-eyes PNG icons (16/32/48/128)
│   └── screenshots/              # UI screenshots used in documentation
├── src/
│   ├── shared/
│   │   ├── config.js             # Provider catalogs, defaults, domain filtering & system prompt builder
│   │   └── markdown.js           # Zero-innerHTML DOM Markdown renderer (Copy / IDE Insert)
│   ├── background/
│   │   ├── providers.js          # SSE streaming, live /models sync & connection check per provider
│   │   └── service_worker.js     # LOOKIE_CHAT_STREAM port, commands & context menus
│   ├── popup/
│   │   ├── popup.html            # 380px extension configuration popup
│   │   ├── popup.css             # Dark & Light matte token styling
│   │   └── popup.js              # Local settings persistence, live model sync & diagnostics
│   └── content/
│       ├── dom_agent.js          # Structured page extractor, safe DOM snapshot & Preview/Apply/Undo runner
│       ├── page_bridge.js        # Safe MAIN-world Ace / CodeMirror / Monaco CustomEvent bridge
│       └── content.js            # Closed Shadow DOM Side Chat Drawer, Slash Commands, Selection Bubble & Snip overlay
└── tests/
    ├── preview_harness.html      # Offline interactive harness for popup & drawer verification
    └── test_extension.py         # Manifest, ES-module safety, EXIF & secret hygiene test suite
```

## Installation (Chrome / Edge / Brave Unpacked)

1. Clone or download this repository:
   ```bash
   git clone https://github.com/ADCezar/Lookie.git
   ```
2. Open `chrome://extensions` in Chromium/Chrome and toggle **Developer mode** ON.
3. Click **Load unpacked** and select the `Lookie` folder (containing `manifest.json`).
4. Pin **Lookie** to your toolbar, add an API key for Gemini / OpenAI / Claude (or choose **Custom → Ollama** locally), click **Test connection**, then click **Save settings**.
5. Open any webpage and press `Alt+X` to toggle the **Side Chat Drawer** or `Alt+A` to snip a screen region.

## Local Verification & Testing

Run the automated hygiene and manifest test suite:

```bash
python -m unittest discover -s tests -v
```

To inspect UI components offline in a regular browser tab without loading the extension, serve the repository root locally and open:
- `tests/preview_harness.html?view=popup`
- `tests/preview_harness.html?view=drawer`

## License

Released under the [MIT License](LICENSE).
