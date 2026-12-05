> **CSC5056 Final Deliverables (Online via GitHub Pages):** [Live Application](https://zssan12.github.io/obsidian-study-companion/) · [Final Presentation Deck](https://zssan12.github.io/obsidian-study-companion/docs/Study-Companion-Final-Presentation.html) · [Project Document](https://zssan12.github.io/obsidian-study-companion/docs/Study-Companion-Project-Document.html)

# Study Companion Web · 阅读有据

An independent, offline-capable, browser-based reading workspace for dense academic papers and technical documents — built for the CSC5056 **"Too Long to Read"** project (evolved from the Assignment 2 bilingual prototype and [`obsidian-study-companion`](https://github.com/Zssan12/obsidian-study-companion)).

---

## 1. Access and Setup (Online GitHub Pages, Portable Package & CLI)

No build step, Obsidian vault, Node.js installation, or external API key is required. All runtime dependencies (`PDF.js 4.10.38` and the sharded offline `ECDICT` English–Chinese dictionary) are bundled locally so the app works both online via GitHub Pages and completely offline via the portable launchers.

### Option A — Live Online Web App (GitHub Pages, Recommended for Classroom & Report Link)
- Open **`https://zssan12.github.io/obsidian-study-companion/`** directly in Chrome, Edge, Firefox, or Safari on any classroom computer.
- Runs 100% client-side in your browser; uploaded PDFs, notes, and optional API keys never leave the device.

### Option B — Portable Classroom Package (Windows, Zero Dependencies & Offline Fallback)
1. Unzip `StudyCompanion-Portable.zip` into any folder (for example, Desktop or a USB drive).
2. Double-click **`Start-Windows.bat`**.
   - Runs a built-in PowerShell `System.Net.HttpListener` static server on `http://127.0.0.1:8842/` (automatically probes the next free port if `8842` is busy) and opens your default browser.
   - No Python, Node.js, or administrator privileges required, and avoids unsigned `.exe` SmartScreen blocks (automatically falls back to `python` / `py -3` / `node` if PowerShell is restricted).
   - Keep the console window open while presenting; press `Ctrl+C` or close the window to stop.
   - *Troubleshooting:* If Windows Defender prompts on a downloaded `.bat` script, click **More info → Run anyway** (or right-click `Start-Windows.bat` → **Properties** → check **Unblock**).

### Option C — Portable Classroom Package (macOS, Apple Silicon & Intel)
1. Unzip `StudyCompanion-Portable.zip` into any folder.
2. Double-click **`Start-Mac.command`**.
   - Clears `com.apple.quarantine` inside the extracted folder, automatically selects an available runtime (**Python 3 `launch.py` → Node.js `scripts/serve.mjs` → bundled universal macOS Go binary `bin/study-server-darwin`**), auto-selects a free port starting at `8842`, and opens your browser.
   - Avoids Apple's `/usr/bin/python3` stub popup on clean Macs without Xcode Command Line Tools.
   - Keep the Terminal window open while presenting; press `Ctrl+C` to stop.
   - *Troubleshooting:* If macOS Gatekeeper blocks the first double-click from Finder, **Right-click (or Control-click) `Start-Mac.command` → Open → Open**, or run `xattr -dr com.apple.quarantine .` inside the extracted folder.

### Option D — Command-Line Launch (macOS / Windows / Linux)
```bash
python3 launch.py
# Optional flags: --port 8842 --no-open --strict-port
```

> **Optional Live AI Configuration:** Click the **Demo + Grounded** (`示例 + 本地检索`) pill in the top bar to connect an OpenAI-compatible or Anthropic API endpoint. Keys remain strictly in your browser's `localStorage`. When offline or unconfigured, the app runs client-side Hybrid RAG (**BM25 + TF-IDF** reranking) and curated demo responses seamlessly.

---

## 2. Target Device & Browser Support

- **Primary Target:** Desktop / laptop browsers (**Chrome, Edge, Firefox, Safari**) at `1280×720` to `1440×900+` (standard classroom projector and academic workstation resolutions), running on **macOS (Apple Silicon / Intel)** or **Windows 10 / 11**.
- **Responsive Support:** Adapts cleanly to tablet (`1024px` / `768px`) and mobile (`390px`) viewports without horizontal overflow.
- **Accessibility:** Full keyboard navigation (`⌘/Ctrl + K` global search, visible `Tab` focus rings, `ArrowLeft`/`ArrowRight`/`Home`/`End` across Companion tabs, `Esc` to dismiss dialogs and selection toolbar), skip-to-main link, ARIA live regions, and `prefers-reduced-motion` support.

---

## 3. Context of Use

- **Target Users:** Graduate and undergraduate students preparing for lab meetings, reading unfamiliar multi-page English papers, or checking whether reported metrics across different experiments can be validly compared.
- **Problem Addressed ("Too Long to Read"):** Long documents scatter assumptions, experimental setups, and boundary conditions across non-adjacent pages. Standard AI summaries tend to sound confident while omitting critical exceptions.
- **Core Value:**
  - **Source-First Canvas:** A compact `<=48px` single-row top bar and zero permanent sidebars give the PDF reading area **~66–72% of viewport width** and full vertical height, with a draggable splitter and 1-click **Collapse AI / Show AI**.
  - **Verifiable Answers:** Every answer pairs **Hybrid RAG retrieval** with an **Evidence & Exception Check** card (`Transparent sources` + `Conditions & exceptions`) and clickable **page/paragraph/table-row provenance**.
  - **Purpose-Driven Navigation:** A slim **Marker Rail** along the reader edge and **Reading Purpose Focus** pills (`All`, `Conclusions`, `Exceptions & Conditions`, `Terms`) let readers locate claims and caveats without reading cover to cover.

---

## 4. Operating Instructions

### Single-Row Workspace Top Bar (`<=48px`)
- **Left:** Workspace mode switcher (`Read` / `Notes`), active document switcher (`LongDoc-RAG.pdf · 14p` — opens Library/Import), clickable **`Goal:`** capsule (click to edit your reading goal inline), and contextual **`Back to your note`** return button when verifying note provenance.
- **Right:** Global search (`⌘/Ctrl + K`), **Import** icon, **History** icon, **Help & Demo Guide** (`?`) icon, **Demo + Grounded / Live AI** status pill, **`English / 中文`** UI toggle, **`Create note`**, and **`Collapse AI / Show AI`**.

### Core Task Flows
1. **Slim Reading, Bilingual Switch, Marker Rail & Focus Lens**
   - Scroll the document continuously; the bottom page selector (`07 / 14`) stays in sync.
   - Click **English / 中文** to switch UI chrome and prepared explanations while keeping source text and user-written notes intact.
   - Drag the vertical splitter between the paper and AI Companion to resize, double-click to reset, or click **Collapse AI** for full-width reading.
   - Use **Focus** (`All` / `Conclusions` / `Exceptions & Conditions` / `Terms`) and the right-edge **Marker Rail** ticks to jump straight to key findings, exceptions, or RAG hits.
2. **Offline Word Lookup, Selection Ask & Isolated Quick Ask**
   - Select any English word (e.g., `cohort` on p.07) in either the sample paper or an uploaded PDF/Markdown to pop up the **Selection Toolbar** with instant **offline ECDICT phonetics & Chinese definitions** (plus completion/typo suggestions).
   - Click **Ask about selection** to send it to the main thread, or **Quick Ask** to open an isolated side-thread popover that never clutters your main conversation.
3. **Hybrid RAG, Evidence & Exception Check & Row-Level Provenance**
   - In the **Ask** tab, click *"Can we directly compare results A and B?"* (or type your own query; type `/` for prompt templates, or switch `Auto / Source-only / Direct` policies).
   - Inspect the **Evidence & Exception Check** card (`Transparent sources` + `Conditions & exceptions`), expand **Show experimental conditions (4 differences)**, and click **Source** on Temperature (`0.2`) to scroll directly to and highlight that exact row in Table S6 (p.06).
4. **Contents Progress & Section Teaching (`Contents` & `Saved`)**
   - Switch to **Contents** to track section completion (`Studied X / Y`), mark sections read, or click **Teach** for a page-anchored walkthrough.
   - Switch to **Saved** to revisit starred answers and extracted key claims.
5. **Traceable Note Composer, Bidirectional Return & Markdown Export**
   - Click **Create note from answer** (or **Create note**), choose structured blocks (*Finding*, *Limitation*, *Open question*, *Term explanation*), edit title/content, and save.
   - In **Notes**, click any provenance link to jump back to the exact paragraph in the paper, then click **Back to your note** to return, or click **Export Markdown** / **Copy for Obsidian** for a `.md` file with YAML frontmatter.
6. **Real PDF / Markdown Import & Hybrid Chunking (`Import`)**
   - Click the document chip or **Import** icon to drop any local `.pdf`, `.md`, or `.txt` file. Real PDFs are rendered locally via `PDF.js` with selectable text layers, automatic chunking, Marker Rail extraction, `⌘K` full-text search, and client-side BM25 + TF-IDF Q&A.

---

## 5. CSC5056 Presentation & 2-Minute Live Demo Route

*(Before stepping on stage, click **?** (**Help & Demo Guide**) or **Demo + Grounded** in the top bar and press **Reset demo state** / **一键重置演示状态** for a clean slate. Full presenter script and fallback plans are in [`DEMO-SCRIPT.md`](../web/DEMO-SCRIPT.md).)*

- **0:00–0:25 · Slim Reader, Bilingual Switch & Offline Lookup:** Show `<=48px` single-row topbar and high-ratio PDF stage (drag splitter / **Collapse AI**), toggle **English / 中文**, and select `"cohort"` on p.07 for instant offline ECDICT + **Quick Ask**.
- **0:25–1:00 · Hybrid RAG, Exception Check & Marker Rail:** Click *"Can we directly compare results A and B?"*, inspect **Evidence & Exception Check**, expand **4 differences**, click **Source** on Temperature (`0.2`) to highlight Table S6, and switch **Exceptions & Conditions** focus + **Marker Rail**.
- **1:00–1:35 · Traceable Note & Bidirectional Return:** Click **Create note from answer** → preview provenance → save → click a source link to verify in the paper → click **Back to your note** → **Export Markdown**.
- **1:35–2:00 · Real PDF Chunking & Study Progress:** Import a local PDF/MD via **Library / Import** to demonstrate `PDF.js` rendering + BM25/TF-IDF chunked RAG + **Contents** progress, highlighting offline reliability and optional Live AI.

---

## 6. Capability Boundaries & Architecture

- **Sample Material Disclosure:** The built-in `LongDoc-RAG.pdf` is a fictional 14-page teaching paper (Method A `+8.4 pp` vs Method B `+6.1 pp`) created specifically to illustrate condition verification and caveat detection.
- **Client-Side Privacy:** Uploaded files, notes, drafts, and optional API keys stay strictly inside browser `localStorage` / memory unless explicitly exported.
- **Module Layout:**
  - `Start-Windows.bat` & `scripts/win-server.ps1` — Zero-install Windows PowerShell `HttpListener` portable launcher (with Python/Node fallback)
  - `Start-Mac.command`, `bin/study-server-darwin`, & `scripts/serve.mjs` — Portable macOS launcher (Python 3 → Node.js → universal arm64/x86_64 Go static server)
  - `launch.py` — Cross-platform Python 3 local server with automatic free-port selection
  - `src/app.js` — Workspace state, slim topbar, continuous reader sync, Marker Rail, Focus Lens, and bidirectional note navigation
  - `src/services/pdf-engine.js` — Local `PDF.js` page/textLayer renderer, outline & claim extractor, Markdown parser
  - `src/services/rag-engine.js` — Paragraph/table chunking, BM25 + TF-IDF hybrid reranking, marker extraction, and Evidence & Exception verification builder
  - `src/services/qa-engine.js` — Curated demo engine + Hybrid RAG grounded retrieval + optional OpenAI/Anthropic streaming client with graceful fallback
  - `src/services/dictionary.js` — Sharded offline ECDICT lookup & completion/typo matcher
  - `src/i18n.js` — Bilingual UI dictionary preserving source text and user-authored edits

---

## 7. Team Collaboration & GitHub Pages Auto-Deploy（组员协作优化指南）

The web app lives under `web/` in `Zssan12/obsidian-study-companion` and requires **zero bundler or build step**:

1. **Edit Directly:** Teammates can modify `web/index.html`, `web/styles.css`, `web/src/app.js`, `web/src/i18n.js`, or `web/src/services/*.js` in any editor.
   - Keep all asset references relative (`./assets/...`, `./vendor/...`, `./src/...`) so the app continues to work seamlessly both on local servers and on the GitHub Pages subpath (`/obsidian-study-companion/`).
2. **Local Preview:** Double-click `web/Start-Windows.bat` (Windows), double-click `web/Start-Mac.command` (macOS), or run `python3 web/launch.py`.
3. **Quick Verification:**
   ```bash
   node --test web/tests/unit.test.mjs
   ```
4. **Auto-Deploy on Push:** Committing and pushing changes under `web/` to `main` automatically triggers `.github/workflows/deploy-web.yml`, which runs `web/tests/unit.test.mjs` and publishes the updated static site to **`https://zssan12.github.io/obsidian-study-companion/`** within ~30–60 seconds.

