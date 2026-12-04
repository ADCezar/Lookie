"""Automated repository hygiene, schema, and behavior checks for Lookie."""

import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path
from PIL import Image

REPO = Path(__file__).resolve().parents[1]


class LookieHygieneAndContractTests(unittest.TestCase):
    def test_manifest_is_minimal_mv3(self):
        manifest = json.loads((REPO / "manifest.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["manifest_version"], 3)
        self.assertEqual(manifest["name"], "Lookie")
        self.assertEqual(manifest["permissions"], ["storage", "activeTab", "contextMenus"])

        hosts = manifest["host_permissions"]
        self.assertIn("https://generativelanguage.googleapis.com/*", hosts)
        self.assertIn("https://api.openai.com/*", hosts)
        self.assertIn("https://api.anthropic.com/*", hosts)
        self.assertIn("http://localhost/*", hosts)

        isolated_scripts = manifest["content_scripts"][1]["js"]
        self.assertIn("src/content/dom_agent.js", isolated_scripts)
        self.assertLess(
            isolated_scripts.index("src/content/dom_agent.js"),
            isolated_scripts.index("src/content/content.js"),
        )

        dom_agent_src = (REPO / "src" / "content" / "dom_agent.js").read_text(encoding="utf-8")
        self.assertIn('type === "password"', dom_agent_src)
        self.assertIn("isReadOnly", dom_agent_src)
        self.assertIn("fieldset", dom_agent_src)
        self.assertIn("legend", dom_agent_src)

        providers_src = (REPO / "src" / "background" / "providers.js").read_text(encoding="utf-8")
        self.assertIn("thinkingConfig", providers_src)
        self.assertIn("thinkingLevel", providers_src)
        self.assertIn("guard.touch()", providers_src)

        content_src = (REPO / "src" / "content" / "content.js").read_text(encoding="utf-8")
        self.assertIn("lookie_chats_v1", content_src)
        self.assertIn("sanitizeMessagesForStorage", content_src)
        self.assertIn("lookie-history-panel", content_src)
        self.assertIn("pill-detail", content_src)
        self.assertIn("pill-reasoning", content_src)

        config_src = (REPO / "src" / "shared" / "config.js").read_text(encoding="utf-8")
        self.assertIn("REASONING_LEVELS", config_src)
        self.assertIn("getReasoningSupport", config_src)
        self.assertIn("STRICT CONCISE MODE", config_src)

        self.assertIn("reasoning_effort", providers_src)
        self.assertIn("output_config", providers_src)

        md_src = (REPO / "src" / "shared" / "markdown.js").read_text(encoding="utf-8")
        self.assertIn("http://www.w3.org/1998/Math/MathML", md_src)
        self.assertIn("renderLatexToMathML", md_src)
        self.assertIn("lk-md-hr", md_src)

        for rel_icon in manifest["icons"].values():
            icon_path = REPO / rel_icon
            self.assertTrue(icon_path.exists(), f"Missing icon: {rel_icon}")
            with Image.open(icon_path) as img:
                self.assertEqual(len(img.getexif()), 0, f"EXIF metadata present in {rel_icon}")

    def test_no_legacy_artifacts_secrets_or_sparkles(self):
        banned_patterns = [
            re.compile(r"Quiz[A]I", re.IGNORECASE),
            re.compile(r"moo[d]le", re.IGNORECASE),
            re.compile(r"sneak[y]", re.IGNORECASE),
            re.compile(r"setReadOnly\s*\(\s*false", re.IGNORECASE),
            re.compile(r"AIza[S]y[0-9A-Za-z_-]{12,}"),
            re.compile(r"sk-[p]roj-[0-9A-Za-z_-]{12,}"),
            re.compile(r"sk-[a]nt-[0-9A-Za-z_-]{12,}"),
        ]

        text_exts = {".json", ".js", ".html", ".css", ".md"}
        for path in REPO.rglob("*"):
            if not path.is_file() or ".git" in path.parts or "__pycache__" in path.parts:
                continue
            if path.suffix.lower() in text_exts:
                content = path.read_text(encoding="utf-8", errors="replace")
                for pat in banned_patterns:
                    self.assertIsNone(
                        pat.search(content),
                        f"Disallowed pattern {pat.pattern} found in {path.relative_to(REPO)}"
                    )

        # Strictly zero sparkle glyphs anywhere in extension UI source
        for src_file in (REPO / "src").rglob("*"):
            if src_file.is_file():
                body = src_file.read_text(encoding="utf-8")
                self.assertNotIn("\u2726", body, f"Sparkle icon forbidden in {src_file.name}")
                self.assertNotIn("\u2728", body, f"Sparkles emoji forbidden in {src_file.name}")

    def test_classic_mv3_scripts_have_no_es_module_syntax(self):
        es_mod_re = re.compile(r"^\s*(import\s+|export\s+(default|const|function|class|\{))", re.MULTILINE)
        for js_file in (REPO / "src").rglob("*.js"):
            src = js_file.read_text(encoding="utf-8")
            self.assertIsNone(
                es_mod_re.search(src),
                f"ES module syntax found in classic MV3 script {js_file.relative_to(REPO)}"
            )

    def test_node_unit_checks_if_available(self):
        node_bin = shutil.which("node")
        if not node_bin:
            self.skipTest("Node.js not available on PATH")

        script = r"""
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const ctx = {
  globalThis: null,
  URL,
  Date,
  setTimeout,
  clearTimeout
};
ctx.globalThis = ctx;
vm.runInNewContext(fs.readFileSync("src/shared/config.js", "utf8"), ctx);

const C = ctx.LookieConfig;
assert.strictEqual(C.DEFAULT_SETTINGS.models.gemini, "gemini-4-hydrogen");
assert.strictEqual(C.DEFAULT_SETTINGS.models.openai, "gpt-6.2-sol");
assert.strictEqual(C.DEFAULT_SETTINGS.models.anthropic, "claude-sonnet-5-5");

const customCfg = C.mergeSettings({ provider: "openai", customModel: "gpt-6.2-astra" });
assert.strictEqual(C.resolveActiveModel(customCfg), "gpt-6.2-astra");

assert.strictEqual(C.computeSiteAllowed("github.com", "allow", "github.com, docs.python.org"), true);
assert.strictEqual(C.computeSiteAllowed("example.org", "allow", "github.com"), false);
assert.strictEqual(C.computeSiteAllowed("mail.google.com", "block", "mail.google.com"), false);
assert.strictEqual(C.isLocalhostUrl("http://localhost:11434/v1"), true);
assert.strictEqual(C.isLocalhostUrl("https://api.openai.com/v1"), false);

const neonSupport = C.getReasoningSupport("gemini", "gemini-4-neon");
assert.strictEqual(neonSupport.supported, true);
assert.ok(neonSupport.levels.includes("xhigh"));

const carbonSupport = C.getReasoningSupport("gemini", "gemini-4-carbon");
assert.strictEqual(carbonSupport.supported, true);
assert.strictEqual(carbonSupport.levels.includes("xhigh"), false);

const argonSupport = C.getReasoningSupport("gemini", "gemini-4-argon");
assert.strictEqual(argonSupport.supported, true);
assert.strictEqual(argonSupport.levels.includes("xhigh"), false);

const g25Support = C.getReasoningSupport("gemini", "gemini-2.5-pro");
assert.strictEqual(g25Support.supported, true);

const downgraded = C.resolveReasoningLevel({
  provider: "gemini",
  models: { gemini: "gemini-4-carbon" },
  reasoningLevel: "xhigh",
  reasoningByModel: { "gemini-4-carbon": "xhigh" }
});
assert.strictEqual(downgraded, "high");

assert.deepStrictEqual(Array.from(C.parseModelVersion("gemini-4.5-hydrogen")), [4, 5]);
assert.deepStrictEqual(Array.from(C.parseModelVersion("gemini-5-neon")), [5, 0]);
assert.deepStrictEqual(Array.from(C.parseModelVersion("gpt-7.1-sol")), [7, 1]);
assert.deepStrictEqual(Array.from(C.parseModelVersion("claude-sonnet-6-0")), [6, 0]);

const futureCfg = C.mergeSettings({
  fetchedModels: {
    gemini: [
      { id: "gemini-4.5-hydrogen", label: "4.5 Hydrogen" },
      { id: "gemini-5-neon", label: "5 Neon" },
      { id: "gemini-future-experimental", label: "Future Exp", thinking: true }
    ]
  }
});
const mergedGemini = C.getModelsForProvider(futureCfg, "gemini");
assert.strictEqual(mergedGemini[0].id, "gemini-5-neon");
assert.strictEqual(mergedGemini[1].id, "gemini-4.5-hydrogen");

assert.ok(C.getReasoningSupport("gemini", "gemini-4.5-hydrogen", futureCfg).levels.includes("xhigh"));
assert.ok(C.getReasoningSupport("gemini", "gemini-5-neon", futureCfg).levels.includes("xhigh"));
assert.ok(C.getReasoningSupport("openai", "gpt-7-sol").levels.includes("xhigh"));
assert.ok(C.getReasoningSupport("anthropic", "claude-sonnet-6-0").levels.includes("xhigh"));
assert.strictEqual(C.getReasoningSupport("gemini", "gemini-future-experimental", futureCfg).supported, true);

console.log("NODE_CONFIG_OK");
"""
        proc = subprocess.run([node_bin, "-e", script], cwd=REPO, capture_output=True, text=True, check=True)
        self.assertIn("NODE_CONFIG_OK", proc.stdout)

    def test_screenshots_exist_and_have_no_exif(self):
        shot_dir = REPO / "assets" / "screenshots"
        if not shot_dir.exists():
            self.skipTest("Screenshots generated during visual verification phase")
        for png in shot_dir.glob("*.png"):
            with Image.open(png) as img:
                self.assertEqual(len(img.getexif()), 0, f"EXIF metadata present in {png.name}")


if __name__ == "__main__":
    unittest.main()
