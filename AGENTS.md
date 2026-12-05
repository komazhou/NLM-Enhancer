# NLM Enhancer Agent Rules (AGENTS.md)

This project strictly enforces **SRP (Single Responsibility Principle)** and **DRY (Don't Repeat Yourself)** across all features, refactorings, and bug fixes.

See [GEMINI.md](file:///d:/Dev_Git/NLM-Enhancer/GEMINI.md) for the complete Chinese specifications.

## 1. SRP (Single Responsibility Principle)
- **File Limit**: Source modules must stay under 500 lines. Any file reaching 800 lines MUST be decomposed into focused sub-modules.
- **Function Limit**: Functions must stay under 60 lines. Extract pure helpers or private methods for long blocks.
- **Decoupling**:
  - Obfuscated DOM selectors/heuristics MUST live in dedicated DOM sub-modules (e.g., `src/features/sources/sourceDom.js`).
  - Complex modals/editors MUST be decoupled from core rendering/export engines (e.g., `mermaidEditorModal.js` vs `svgExport.js`).
  - Feature entry points MUST act purely as lightweight Coordinators (e.g., `batchDeleteSources.js`, `mermaidRender.js`).

## 2. DRY (Don't Repeat Yourself)
- **Zero Copy-Paste**: Never duplicate identical or similar logic across different features.
- **Use Common Foundations**:
  - DOM helpers: `src/utils/dom.js` (`NLM.DOM.*`)
  - Storage & Settings: `src/utils/storage.js` (`NLM.Storage.*`)
  - Multi-language: `src/utils/i18n.js` (`NLM.i18n.*`)
  - Chat Autocomplete: `src/components/chatAutocomplete.js` (`NLM.ChatAutocomplete.*`)
  - Source card queries: `src/features/sources/sourceDom.js` (`NLM.SourceDOM.*`)

## 3. Performance & Stability Rules
- Enforce `window.top === window.self` guard in content scripts to prevent iframe explosion.
- Never use unthrottled `setInterval` polling or unrestricted `characterData: true` observers.
- Implement symmetrical `destroy()` for every `init()` to prevent memory leaks.

## 4. Automated 4-Digit Versioning (X.Y.Z.D)
- **Structure**:
  - `X` (Major): Architectural overhaul or major core workflow addition.
  - `Y` (Minor): Sub-feature addition or module expansion.
  - `Z` (Release): Official stable release version.
  - `D` (Debug): Development/debug iteration version.
- **Pre-Check Current Version**: Across ALL sessions and conversations, the agent MUST first read `manifest.json` to inspect the CURRENT active version before making changes. Never guess the version from memory or revert to an older version.
- **Automated Increment**: Automatically increment the 4th digit (D - Debug version, e.g. `1.9.5.13` -> `1.9.5.14`) in `manifest.json` on every delivery. Print `本次更新版本：vX.Y.Z.D` as the very first line of your response.

## 5. Google Native RPC Architecture
- Prefer Google NotebookLM's native `batchexecute` RPCs via Background Service Worker (`src/utils/nlmRpcCore.js` + `src/utils/nlmRpc.js` + `src/utils/nlmRpcCollections.js` + `src/utils/nlmRpcStudio.js`) over brittle DOM simulation.
- Key RPCs: `wXbhsf` (Notebooks), `rLM1Ne` (Sources), `hizoJc` (Source content), `tGMBJ` (Delete sources), `b7Wfje` (Rename source), `izAoDd` (Add text/URL sources), `hPTbtc` + `khqZz` (Chat history export), `ZwVcOc` (Limits), `CCqFvf` (Create notebook), `te3DCe` (Clone notebook), `WWINqb` (Delete notebook), `FLmJqe` (Sync drive), `s0tc2d` (Rename notebook), `J7Gthc` (Delete chat history), `yR9Yof` (Check Drive staleness), `hT54vc` (Change output language), `I3xc3c`/`agX4Bc`/`le8sX`/`GyzE7e` (Cloud collections), `gArtLc`/`v9rmvd`/`rc3d8d`/`V5N4be` (Studio artifacts), `Ljjv0c`/`QA9ei`/`e3bVqc`/`LBwxtb` (Fast/Deep research).

## 6. Strict Token Conservation Rules
- **No Conversational Fluff**: Never use polite fillers or pleasantries; jump straight to the core conclusion or deliverable.
- **No Circular Thinking Loops**: Keep reasoning concise and bounded; terminate reflection loops promptly once the next step is clear.

## 7. Math Formula Normalization & MathType Compatibility
- Single source of truth: `FormulaNormalizer` & `cleanExtractedText` in `src/features/formulaCopy.js`.
- Downscale unsupported macros for MathType: `\mathtt` -> `\mathrm`, `\impliedby` -> `\Longleftarrow`, `\implies` -> `\Longrightarrow`, `\iff` -> `\Longleftrightarrow`, AMS envs (`align`, `gather`, `cases`) -> `matrix` & `cases`.
- Three Red Lines against cross-paragraph Mojibake:
  1. Extract and protect backtick code blocks/spans first; auto-escape illustrative `$` to `\$` inside code spans.
  2. Block Chinese text (`[\u4e00-\u9fa5]`) from inline math regex.
  3. Ensure clipboard HTML always includes `<meta charset="utf-8">`.
- Dual-Track Benchmark Diffing: Never rely on Word conversion screenshots to debug formulas. Always diff raw unenhanced text against plugin-enhanced text directly to ensure 100% LaTeX fidelity and compatibility.

## 8. Notebook Clipper Ingestion Architecture
- **Dual-Star Topology**: Workbench (`NLM Enhancer`) for in-app reading, export, and studio tools + Ingestion client (`GN Clipper` in `clipper/`) for web/social/AI content capture.
- **Extractor Matrix**: Readability article parsing (`pageExtractor.js`), YouTube transcript capture (`youtubeExtractor.js`), social media threads (`xExtractor.js`, `redditExtractor.js`), AI chat flows (`aiChatExtractor.js`).
- **Zero-Friction Ingestion**: Direct background streaming via native RPC `izAoDd` and bridge protocol (`clipper/utils/bridge.js`) without manual clipboard pasting or UI automation.

## 9. NotebookLM + Gemini Dual-Platform Architecture & Manifest Protection Rule
- **Dual-Platform Positioning**: This extension simultaneously enhances both NotebookLM (`notebooklm.google.com`) and Gemini (`gemini.google.com`).
- **Strict Manifest Protection**: In ANY conversation, when updating `manifest.json`, the agent MUST NEVER omit or overwrite the Gemini registration blocks:
  1. `host_permissions`: `"https://gemini.google.com/*"`
  2. `content_scripts`: dedicated isolated entry (`src/utils/i18n.js`, `src/utils/storage.js`, `src/utils/dom.js`, `src/features/gemini/geminiChatTitle.js`, `src/geminiContent.js`, and `src/features/gemini/geminiChatTitle.css`)
  3. `web_accessible_resources`: matching `"https://gemini.google.com/*"`.




