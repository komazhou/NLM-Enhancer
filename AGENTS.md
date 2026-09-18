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
