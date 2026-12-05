/* Study Companion Web — Main interactive workspace, Hybrid RAG UI & Marker Rail orchestrator. */

import { initLang, getLang, setLang, t } from './i18n.js';
import { LONGDOC_PAPER, SAMPLE_PAPER_ID } from './data/sample-paper.js';
import { lookupWord, suggestWords, normalizeDictionaryTerm } from './services/dictionary.js';
import { parsePdfFile, parseMarkdownDocument, hasLivePdfCanvas, renderPdfPageToContainer, buildOutlineFromPages, computePdfDisplayDimensions } from './services/pdf-engine.js';
import { formatAnswerHtml, stripMarkdownPreview } from './services/markdown.js';
import { answerQuestion, teachSection } from './services/qa-engine.js';
import { classifyChunkTags, extractDocumentMarkers } from './services/rag-engine.js';
import { createInitialState, loadState, saveState, getAllDocs, getActiveDoc } from './services/storage.js';
import { icon, esc } from './ui/icons.js';

// source: A2 Hi-Fi v4 selection character cap before attaching to composer
const MAX_SELECTION_CHARS = 800;
// source: A2 Hi-Fi v4 reader scroll-sync offset ratio
const SCROLL_SYNC_RATIO = 0.22;
// source: A2 Hi-Fi v4 toast display duration (ms)
const TOAST_MS = 4500;
// source: A2 Hi-Fi v4 undo toast display duration (ms)
const UNDO_TOAST_MS = 9500;
// source: expanded PDF.js canvas render width matching widened 920px sheet
const PDF_RENDER_WIDTH = 900;
// source: minimum draggable width (px) for right Companion panel
const MIN_COMPANION_W = 290;
// source: maximum draggable width (px) for right Companion panel
const MAX_COMPANION_W = 620;
const PANEL_WIDTH_STORAGE_KEY = 'study-companion-panel-width';

initLang();
let { state, ok: storageOK } = loadState();
let view = 'reader';
let readTab = 'ask';
let currentPage = 7;
let readerFocus = false;
let focusLens = 'all'; // 'all' | 'conclusion' | 'exception' | 'term'
let companionWidthPx = null;
try {
  const savedW = Number(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
  if (savedW >= MIN_COMPANION_W && savedW <= MAX_COMPANION_W) companionWidthPx = savedW;
} catch {
  companionWidthPx = null;
}
let selectedClaimId = 'a';
let evidenceTarget = null;
let noteReturn = null;
let activeNoteId = null;
let noteFilter = '';
let paperQuestion = '';
let paperSelection = '';
let answerPolicy = 'auto';
let showTemplates = false;
let readerJump = false;
let isAsking = false;
let streamingTurn = null;
let quickAskOpen = false;
let quickAskExpanded = false;
let quickAskSelection = '';
let quickAskInput = '';
let openEvidenceIndices = new Set();
let openVerificationIndices = new Set();
let toastTimer = null;
let toastAction = null;
let dialogReturn = null;
let pendingDeleteId = null;
let scrollRaf = 0;
let resizeController = null;

const $ = (sel, root = document) => root.querySelector(sel);
const app = $('#app');
const dialog = $('#dialog');
const quickLayer = $('#quick-ask-layer');
const selToolbar = $('#selection-toolbar');

function persist() {
  storageOK = saveState(state);
  if (!storageOK) {
    toast(t('notPersistedChip'));
  }
  return storageOK;
}

function toast(msg, action = null) {
  clearTimeout(toastTimer);
  toastAction = action?.run || null;
  const el = $('#toast');
  el.innerHTML = `${icon('check')}<span>${esc(msg)}</span>${action ? `<button data-action="toast-action">${esc(action.label)}</button>` : ''}`;
  el.classList.add('visible');
  toastTimer = setTimeout(() => el.classList.remove('visible'), action ? UNDO_TOAST_MS : TOAST_MS);
}

function activeDoc() {
  return getActiveDoc(state);
}

function docMessages(docId = activeDoc().id) {
  return state.threads[docId] || [];
}

function pushDocMessage(docId, msg) {
  if (!state.threads[docId]) state.threads[docId] = [];
  state.threads[docId].push(msg);
  persist();
}

function docQuickMessages(docId = activeDoc().id) {
  return state.quickThreads[docId] || [];
}

function pushQuickMessage(docId, msg) {
  if (!state.quickThreads[docId]) state.quickThreads[docId] = [];
  state.quickThreads[docId].push(msg);
  persist();
}

function activeRagHits(doc = activeDoc()) {
  const msgs = docMessages(doc.id);
  const latest = msgs.at(-1);
  return latest?.hits || [];
}

function docGoal(doc) {
  const saved = state.goals[doc.id];
  if (saved) {
    if (doc.id === SAMPLE_PAPER_ID && (saved === LONGDOC_PAPER.defaultGoalZh || saved === LONGDOC_PAPER.defaultGoalEn)) {
      return getLang() === 'en' ? LONGDOC_PAPER.defaultGoalEn : LONGDOC_PAPER.defaultGoalZh;
    }
    return saved;
  }
  return getLang() === 'en' ? doc.defaultGoalEn : doc.defaultGoalZh;
}

function docSubtitle(doc) {
  if (doc.id === SAMPLE_PAPER_ID) return t('sampleTeachingMeta');
  if (doc.kind === 'markdown' && doc.id.startsWith('builtin-')) return t('sampleMdMeta');
  if (doc.kind === 'uploaded-pdf') return t('uploadedPdfMeta', { pages: doc.pages.length });
  return t('uploadedMdMeta', { pages: doc.pages.length });
}

function pageLink(pageNum, label = '', target = 'paragraph-0') {
  const text = label || `p. ${String(pageNum).padStart(2, '0')}`;
  return `<button type="button" class="source-link" data-action="jump-page" data-page="${pageNum}" data-target="${esc(target)}">${icon('link')}${esc(text)}</button>`;
}

function blockLabel(k) {
  return t(`block_${k}`);
}

function blockRefs(docId, d, k) {
  if (d.blockSources && d.blockSources[k]) return d.blockSources[k];
  return (d.sources || []).map((p) => ({ page: p, target: 'paragraph-0' }));
}

function blockProvenanceHtml(d, k) {
  const refs = blockRefs(d.docId || activeDoc().id, d, k);
  const label = k === 'question' ? t('provQuestion') : refs.length ? t('provEditable') : t('provNone');
  return `<div class="block-provenance"><span>${esc(label)}</span>${refs.map((r) => pageLink(r.page, '', r.target || 'paragraph-0')).join('')}</div>`;
}

function render(focusMain = false) {
  const doc = activeDoc();
  currentPage = Math.max(1, Math.min(doc.pages.length, currentPage));
  const prevPos = readerPosition();
  const prevChatScroll = $('.insights-body')?.scrollTop || 0;
  const activeEl = document.activeElement;
  const focusData = activeEl?.closest('[data-action]')?.dataset;

  const isLiveAi = state.aiSettings.provider !== 'grounded' && Boolean(state.aiSettings.apiKey?.trim());
  const goalText = docGoal(doc);
  const customWidthStyle = companionWidthPx ? `style="--companion-width:${companionWidthPx}px"` : '';

  app.innerHTML = `
    <div class="shell ${view === 'reader' ? 'reader-shell' : 'notes-shell'} ${readerFocus ? 'focus-reading' : ''}" ${customWidthStyle}>
      <header class="topbar">
        <div class="topbar-left">
          <a class="brand-compact" href="#reader" data-action="nav" data-view="reader" title="Study Companion">
            <img src="./assets/mark.svg" alt="" width="24" height="24">
          </a>
          <div class="view-tabs" role="navigation" aria-label="${esc(t('workspaceNav'))}">
            <button type="button" class="view-tab ${view === 'reader' ? 'active' : ''}" data-action="nav" data-view="reader" ${view === 'reader' ? 'aria-current="page"' : ''}>
              ${esc(t('navReadShort'))}
            </button>
            <button type="button" class="view-tab ${view === 'notes' ? 'active' : ''}" data-action="nav" data-view="notes" ${view === 'notes' ? 'aria-current="page"' : ''}>
              ${esc(t('navNotesShort'))}${state.notes.length ? `<span class="tab-badge">${state.notes.length}</span>` : ''}
            </button>
          </div>
          <button type="button" class="doc-switcher-chip" data-action="open-library" title="${esc(t('libraryTitle'))}">
            ${icon('library')}
            <span>${esc(doc.fileName)}</span>
            <small>${doc.pages.length}p</small>
          </button>
          <button type="button" class="goal-capsule" data-action="edit-goal" title="${esc(t('myReadingGoal'))}: ${esc(goalText)}">
            ${icon('spark')}
            <span class="goal-capsule-label">${esc(t('goalChipLabel'))}</span>
            <span class="goal-capsule-text">${esc(goalText)}</span>
            <span class="goal-edit-icon">${icon('note')}</span>
          </button>
          ${noteReturn ? `<button type="button" class="top-pill-btn" data-action="return-note">${icon('back')}<span>${esc(noteReturn.editing ? t('backToEditor') : t('backToNote'))}</span></button>` : ''}
        </div>

        <div class="top-actions">
          <button type="button" class="search-trigger" data-action="open-search" title="${esc(t('searchDoc'))}">
            ${icon('search')}<span>${esc(t('searchDoc'))}</span><kbd>⌘K</kbd>
          </button>
          <button type="button" class="top-icon-btn" data-action="open-library" title="${esc(t('importDoc'))}" aria-label="${esc(t('importDoc'))}">
            ${icon('upload')}
          </button>
          <button type="button" class="top-icon-btn" data-action="open-history" title="${esc(t('history'))}" aria-label="${esc(t('history'))}">
            ${icon('history')}
          </button>
          <button type="button" class="top-icon-btn" data-action="open-help" title="${esc(t('help'))}" aria-label="${esc(t('help'))}">
            ${icon('help')}
          </button>
          <button type="button" class="local-status-btn ${isLiveAi ? 'live' : ''}" data-action="open-settings" title="${esc(t('settingsTitle'))}">
            <i></i><span>${esc(isLiveAi ? t('modeLiveAi') : t('modeDemoGrounded'))}</span>
          </button>
          <button type="button" class="top-pill-btn" data-action="toggle-lang" aria-label="${esc(t('switchLangAria'))}">
            ${esc(t('switchLangLabel'))}
          </button>
          <button type="button" class="top-pill-btn primary-pill" data-action="compose-note">
            ${icon('note')}<span>${esc(t('createNote'))}</span>
          </button>
          ${view === 'reader' ? `
            <button type="button" class="top-pill-btn ${readerFocus ? 'active' : ''}" data-action="toggle-focus" aria-pressed="${readerFocus}" title="${esc(readerFocus ? t('expandPanel') : t('collapsePanel'))}">
              ${icon(readerFocus ? 'panelRightOpen' : 'panelRightClose')}
              <span>${esc(readerFocus ? t('expandPanel') : t('collapsePanel'))}</span>
            </button>
          ` : ''}
        </div>
      </header>

      <main id="main" tabindex="-1">
        ${view === 'reader' ? readerView(doc) : notesView(doc)}
      </main>
    </div>
  `;

  bindWorkspaceEvents(doc);
  if (view === 'reader') {
    initContinuousReader(doc, prevPos);
    const body = $('.insights-body');
    if (body) body.scrollTop = prevChatScroll;
  }
  renderQuickAskPopover();

  if (focusMain) {
    $('#main')?.focus({ preventScroll: true });
  } else if (focusData) {
    const sel = Object.entries(focusData)
      .map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${CSS.escape(v)}"]`)
      .join('');
    if (sel) $(sel, app)?.focus({ preventScroll: true });
  }
}

function renderMarkerRail(doc) {
  const markers = extractDocumentMarkers(doc);
  const hits = activeRagHits(doc);
  const hitPages = new Map();
  for (const h of hits) {
    if (!hitPages.has(h.page)) hitPages.set(h.page, h);
  }
  const total = Math.max(1, doc.pages.length);
  const pctForPage = (p) => total === 1 ? 50 : ((p - 1) / (total - 1)) * 92 + 4;
  const thumbHeight = Math.max(6, Math.min(28, 100 / total));
  const thumbTop = Math.max(0, Math.min(100 - thumbHeight, ((currentPage - 1) / total) * 100));

  const ticks = [];
  for (const m of markers) {
    const top = pctForPage(m.page);
    const hit = hitPages.get(m.page);
    if (hit) {
      ticks.push(`<button type="button" class="marker-tick kind-rag ${m.page === currentPage ? 'is-active' : ''}" style="top:${top.toFixed(1)}%" data-action="jump-page" data-page="${m.page}" data-target="${esc(hit.target)}" title="p.${String(m.page).padStart(2, '0')} · ${esc(t('markerRagHit'))} (${hit.scorePct}%)"></button>`);
    } else if (m.exception && (focusLens === 'all' || focusLens === 'exception')) {
      ticks.push(`<button type="button" class="marker-tick kind-exception ${m.page === currentPage ? 'is-active' : ''}" style="top:${top.toFixed(1)}%" data-action="jump-page" data-page="${m.page}" data-target="${esc(m.exception.target)}" title="p.${String(m.page).padStart(2, '0')} · ${esc(t('markerException'))}: ${esc(m.exception.snippet)}"></button>`);
    } else if (m.conclusion && (focusLens === 'all' || focusLens === 'conclusion')) {
      ticks.push(`<button type="button" class="marker-tick kind-conclusion ${m.page === currentPage ? 'is-active' : ''}" style="top:${top.toFixed(1)}%" data-action="jump-page" data-page="${m.page}" data-target="${esc(m.conclusion.target)}" title="p.${String(m.page).padStart(2, '0')} · ${esc(t('markerConclusion'))}: ${esc(m.conclusion.snippet)}"></button>`);
    } else if (m.term && focusLens === 'term') {
      ticks.push(`<button type="button" class="marker-tick kind-term ${m.page === currentPage ? 'is-active' : ''}" style="top:${top.toFixed(1)}%" data-action="jump-page" data-page="${m.page}" data-target="${esc(m.term.target)}" title="p.${String(m.page).padStart(2, '0')} · ${esc(t('markerTerm'))}"></button>`);
    }
  }

  return `
    <aside class="marker-rail" aria-label="${esc(t('markerRailLabel'))}" title="${esc(t('markerRailLabel'))}">
      <div class="marker-rail-track">
        <div class="marker-viewport-thumb" id="marker-viewport-thumb" style="top:${thumbTop.toFixed(1)}%;height:${thumbHeight.toFixed(1)}%"></div>
        ${ticks.join('')}
      </div>
    </aside>
  `;
}

function readerView(doc) {
  const isLiveAi = state.aiSettings.provider !== 'grounded' && Boolean(state.aiSettings.apiKey?.trim());
  const ragHits = activeRagHits(doc);

  return `
    <div class="reading-layout">
      <section class="source-panel" aria-label="${esc(t('sourceDoc'))}">
        <div class="paper-stage continuous-reader" data-focus-lens="${esc(focusLens)}" tabindex="0">
          ${doc.pages.map((p) => renderPaperPage(doc, p, ragHits)).join('')}
        </div>

        ${renderMarkerRail(doc)}

        <div class="reader-dock" role="toolbar" aria-label="${esc(t('sourceDoc'))}">
          <div class="pagination">
            <button type="button" class="icon-button" data-action="page-step" data-step="-1" ${currentPage <= 1 ? 'disabled' : ''} aria-label="${esc(t('prevPage'))}">${icon('back')}</button>
            <label for="page-select" class="sr-only">${esc(t('goToPage'))}</label>
            <select id="page-select">
              ${doc.pages.map((p) => `<option value="${p.number}" ${p.number === currentPage ? 'selected' : ''}>${String(p.number).padStart(2, '0')} / ${String(doc.pages.length).padStart(2, '0')}</option>`).join('')}
            </select>
            <button type="button" class="icon-button" data-action="page-step" data-step="1" ${currentPage >= doc.pages.length ? 'disabled' : ''} aria-label="${esc(t('nextPage'))}">${icon('arrow')}</button>
          </div>

          <span class="dock-sep" aria-hidden="true"></span>

          <div class="focus-lens-pills" role="group" aria-label="${esc(t('focusLensLabel'))}">
            <button type="button" class="focus-lens-btn ${focusLens === 'all' ? 'active' : ''}" data-action="set-focus-lens" data-lens="all">${esc(t('lensAll'))}</button>
            <button type="button" class="focus-lens-btn ${focusLens === 'conclusion' ? 'active' : ''}" data-action="set-focus-lens" data-lens="conclusion"><i class="dot dot-conclusion"></i>${esc(t('lensConclusion'))}</button>
            <button type="button" class="focus-lens-btn ${focusLens === 'exception' ? 'active' : ''}" data-action="set-focus-lens" data-lens="exception"><i class="dot dot-exception"></i>${esc(t('lensException'))}</button>
            <button type="button" class="focus-lens-btn ${focusLens === 'term' ? 'active' : ''}" data-action="set-focus-lens" data-lens="term"><i class="dot dot-term"></i>${esc(t('lensTerm'))}</button>
          </div>

          <span class="dock-sep" aria-hidden="true"></span>

          <button type="button" class="dock-action-btn" data-action="open-quick-ask" title="${esc(t('quickAskBtn'))}">${icon('message')}<span>${esc(t('quickAskBtn'))}</span></button>
          <button type="button" class="dock-action-btn" data-action="ask-this-page" title="${esc(t('askAboutPage'))}">${icon('spark')}<span>${esc(t('askAboutPage'))}</span></button>
          ${doc.pdfUrl ? `<a class="icon-button" href="${esc(doc.pdfUrl)}#page=${currentPage}" target="_blank" rel="noopener" aria-label="${esc(t('openSamplePdf'))}" title="${esc(t('openSamplePdf'))}">${icon('download')}</a>` : ''}
        </div>
      </section>

      <div class="split-resizer" id="split-resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-label="${esc(t('resizeHandleAria'))}" title="${esc(t('resizeHandleAria'))}"></div>

      <section class="insights-panel" aria-label="Companion">
        <div class="panel-heading">
          <div class="file-tile">${icon('spark')}</div>
          <div>
            <h2>Companion</h2>
            <span class="muted">${esc(t('companionSubtitle'))}</span>
          </div>
          <button type="button" class="badge ${isLiveAi ? 'purple' : 'neutral'}" data-action="open-settings">
            ${esc(isLiveAi ? t('modeLiveAi') : t('modeDemoGrounded'))}
          </button>
          <button type="button" class="icon-button" data-action="toggle-focus" title="${esc(t('collapsePanel'))}" aria-label="${esc(t('collapsePanel'))}">
            ${icon('panelRightClose')}
          </button>
        </div>

        <div class="segmented" role="tablist">
          ${[
            ['ask', t('tabAsk')],
            ['contents', t('tabContents')],
            ['findings', t('tabFindings')],
            ['saved', t('tabSaved')],
          ].map(([id, label]) => `<button type="button" role="tab" aria-selected="${readTab === id}" class="${readTab === id ? 'selected' : ''}" data-action="read-tab" data-tab="${id}">${esc(label)}</button>`).join('')}
        </div>

        <div class="insights-body">
          ${renderCompanionBody(doc)}
        </div>

        ${readTab === 'ask' ? renderComposer(doc) : ''}
      </section>
    </div>
  `;
}

function markTerms(text, doc) {
  let html = esc(text);
  for (const term of Object.keys(doc.terms || {})) {
    html = html.replaceAll(term, `<button type="button" class="term" data-action="explain-term" data-term="${esc(term)}">${esc(term)}</button>`);
  }
  if (focusLens === 'term') {
    html = html.replace(/\b(Recall@\d+|BM25|TF-IDF|RAG|LLM|[A-Z]{3,})\b/g, (m, word, offset, whole) => {
      const before = whole.slice(Math.max(0, offset - 20), offset);
      if (before.includes('data-term="') || before.includes('class="term"')) return m;
      return `<span class="auto-term-pill">${m}</span>`;
    });
  }
  return html;
}

function renderPaperPage(doc, p, ragHits = []) {
  const pageRagHits = ragHits.filter((h) => h.page === p.number);
  if (hasLivePdfCanvas(doc.id)) {
    const match = evidenceTarget?.page === p.number;
    const markers = extractDocumentMarkers(doc).find((m) => m.page === p.number);
    const lensCls = focusLens === 'conclusion' && markers?.conclusion
      ? 'lens-sheet-conclusion'
      : focusLens === 'exception' && markers?.exception
        ? 'lens-sheet-exception'
        : '';
    return `
      <article class="pdf-sheet ${match ? 'evidence-highlight' : ''} ${lensCls}" data-paper-page="${p.number}">
        <div class="pdf-canvas-wrap">
          <canvas data-pdf-canvas="${p.number}"></canvas>
          <div class="textLayer" data-pdf-text="${p.number}"></div>
        </div>
        <div class="pdf-sheet-footer">
          <span>${esc(doc.fileName)} · ${esc(p.section || '')}</span>
          <span class="pdf-sheet-badges">
            ${pageRagHits.length ? `<span class="badge green">${esc(t('markerRagHit'))}</span>` : ''}
            ${markers?.exception ? `<span class="badge amber">${esc(t('markerException'))}</span>` : ''}
            <span>${String(p.number).padStart(2, '0')} / ${String(doc.pages.length).padStart(2, '0')}</span>
          </span>
        </div>
      </article>
    `;
  }

  const match = evidenceTarget?.page === p.number;
  return `
    <article class="paper" data-paper-page="${p.number}" aria-label="Page ${p.number}">
      <div class="paper-running"><span>${esc(doc.title.toUpperCase())}</span><span>${esc(doc.id === SAMPLE_PAPER_ID ? 'RESEARCH EXAMPLE / 2026' : 'STUDY COMPANION READER')}</span></div>
      <div class="paper-rule"></div>
      <div class="paper-section-number">${String(p.number).padStart(2, '0')} / SOURCE DOCUMENT</div>
      <h2>${esc(p.heading)}</h2>
      <h3>${esc(p.section)}</h3>
      ${p.paragraphs.map((txt, idx) => {
        const targetId = `paragraph-${idx}`;
        const isHit = match && evidenceTarget.target === targetId;
        const isRagHit = pageRagHits.some((h) => h.target === targetId);
        const tags = classifyChunkTags(txt, p.heading, p.section, doc.terms);
        const lensCls = [
          tags.conclusion ? 'lens-match-conclusion' : '',
          tags.exception ? 'lens-match-exception' : '',
          tags.term ? 'lens-match-term' : '',
          isRagHit ? 'rag-hit-highlight' : '',
        ].filter(Boolean).join(' ');
        const focusBadge = focusLens === 'conclusion' && tags.conclusion
          ? `<span class="lens-inline-badge conclusion">${esc(t('markerConclusion'))}</span>`
          : focusLens === 'exception' && tags.exception
            ? `<span class="lens-inline-badge exception">${esc(t('markerException'))}</span>`
            : isRagHit
              ? `<span class="lens-inline-badge rag">${esc(t('markerRagHit'))}</span>`
              : '';
        return `
          <div data-source-target="${targetId}" class="paper-paragraph ${isHit ? 'highlighted' : ''} ${lensCls}">
            ${isHit ? `<span class="highlight-label">${icon('link')} ${esc(t('selectedRefBadge'))}</span>` : focusBadge}
            <p>${markTerms(txt, doc)}</p>
          </div>
        `;
      }).join('')}
      ${p.table ? `
        <div data-source-target="table" class="paper-table-wrap ${match && evidenceTarget.target === 'table' ? 'evidence-highlight' : ''} ${focusLens === 'exception' ? 'lens-match-exception' : ''}">
          <span class="paper-table-caption">TABLE ${p.number === 7 ? '1' : 'S' + p.number} · ${p.number === 7 ? 'RESULTS UNDER EXPERIMENT A' : 'EXPERIMENTAL CONDITIONS'}</span>
          <table class="paper-table">
            <thead><tr>${p.table[0].map((v) => `<th>${esc(v)}</th>`).join('')}</tr></thead>
            <tbody>
              ${p.table.slice(1).map((row, idx) => `
                <tr data-source-target="table-row-${idx + 1}" class="${match && evidenceTarget.target === `table-row-${idx + 1}` ? 'evidence-highlight' : ''}">
                  ${row.map((v) => `<td>${esc(v)}</td>`).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      ` : ''}
      ${doc.id === SAMPLE_PAPER_ID && p.number === 7 ? `<div class="paper-footnote">† Conditions: internal QA set A, 32 participants, temperature 0.2, one retrieval round. ${pageLink(6, 'See p. 06', 'table')}</div>` : ''}
      ${doc.id === SAMPLE_PAPER_ID && p.number === 9 ? `<div class="paper-footnote">† A different dataset and baseline were used. ${pageLink(11, 'Limitations · p. 11', 'paragraph-0')}</div>` : ''}
      ${p.callout ? `<p class="paper-disclosure">${esc(p.callout)}</p>` : ''}
      <div class="paper-page-number">${String(p.number).padStart(2, '0')}</div>
    </article>
  `;
}

function starterQuestions(doc) {
  const lang = getLang();
  if (doc.id === SAMPLE_PAPER_ID) {
    return lang === 'en'
      ? ['What is this paper about?', 'What does 8.4 percentage points mean?', 'Can we directly compare results A and B?']
      : ['这篇论文主要讲什么？', '8.4 个百分点是什么意思？', 'A 和 B 的结果能直接比较吗？'];
  }
  const sec1 = doc.sections?.[0];
  const secTitle = sec1 ? (lang === 'en' ? sec1.titleEn : sec1.titleZh) : doc.title;
  return lang === 'en'
    ? [`Summarize the main claims in ${doc.title}`, `What conditions or limitations are noted?`, `Explain "${secTitle}" with page references`]
    : [`总结《${doc.title}》的核心结论`, `这篇资料提到了哪些前提条件或限制？`, `结合原文页码梳理「${secTitle}」`];
}

function renderCompanionBody(doc) {
  const lang = getLang();
  if (readTab === 'ask') {
    const msgs = docMessages(doc.id);
    if (!msgs.length && !streamingTurn) {
      return `
        <div class="chat-intro">
          <span class="assistant-orbit">${icon('spark')}</span>
          <h3>${esc(t('emptyChatTitle'))}</h3>
          <p>${esc(t('emptyChatDesc'))}</p>
          <div class="chat-presets">
            ${starterQuestions(doc).map((q) => `<button type="button" data-action="paper-preset" data-query="${esc(q)}">${esc(q)} ${icon('arrow')}</button>`).join('')}
          </div>
        </div>
      `;
    }
    const isLiveAi = state.aiSettings.provider !== 'grounded' && Boolean(state.aiSettings.apiKey?.trim());
    const turnsHtml = msgs.map((m, idx) => renderChatTurn(doc, m, idx)).join('');
    const streamStatus = streamingTurn
      ? (streamingTurn.text
        ? t('streamingLabel')
        : streamingTurn.reasoning
          ? t('streamingThinking', { n: streamingTurn.reasoning.length })
          : isLiveAi
            ? t('streamingConnecting')
            : t('streamingLabel'))
      : '';
    const showThinkingBox = Boolean(streamingTurn?.reasoning && !streamingTurn?.text);
    const pendingHtml = streamingTurn ? `
      <article class="chat-turn" id="streaming-turn">
        <div class="user-question">${esc(streamingTurn.question)}</div>
        ${streamingTurn.selection ? `<blockquote class="quoted-context">${esc(streamingTurn.selection)}</blockquote>` : ''}
        <div class="assistant-answer">
          <span class="answer-label">${icon('spark')} COMPANION <small id="streaming-status-label">${esc(streamStatus)}</small></span>
          <div class="streaming-thinking-box" id="streaming-thinking-box" ${showThinkingBox ? '' : 'hidden'}>
            <div class="thinking-head"><span class="thinking-dot"></span><span>${esc(t('thinkingLabel'))}</span><small id="streaming-thinking-count">${streamingTurn.reasoning ? `${streamingTurn.reasoning.length}` : ''}</small></div>
            <div class="thinking-preview" id="streaming-thinking-preview">${esc(streamingTurn.reasoning || '')}</div>
          </div>
          <div class="assistant-answer-text md-body" id="streaming-answer-text">${formatAnswerHtml(streamingTurn.text || '', doc)}<span class="streaming-caret"></span></div>
        </div>
      </article>
    ` : '';
    return turnsHtml + pendingHtml;
  }

  if (readTab === 'contents') {
    const studied = new Set(state.studiedKeys[doc.id] || []);
    const total = doc.sections.length || 1;
    const doneCount = doc.sections.filter((s) => studied.has(s.key)).length;
    const pct = Math.round((doneCount / total) * 100);
    return `
      <p class="section-intro">${esc(t('contentsIntro'))}</p>
      <div class="outline-progress-box">
        <div class="outline-progress-head">
          <span>${esc(t('progressLabel', { done: doneCount, total }))}</span>
          <button type="button" class="text-button" data-action="rebuild-outline">${icon('refresh')} ${esc(t('rebuildOutline'))}</button>
        </div>
        <div class="progress-track"><i style="width:${pct}%"></i></div>
      </div>
      <div>
        ${doc.sections.map((s, i) => {
          const isDone = studied.has(s.key);
          const title = lang === 'en' ? s.titleEn : s.titleZh;
          return `
            <div class="topic-row">
              <button type="button" class="topic-check ${isDone ? 'done' : ''}" data-action="toggle-studied" data-key="${esc(s.key)}" aria-label="${esc(t('markStudied'))}" aria-pressed="${isDone}">
                ${icon('check')}
              </button>
              <button type="button" class="topic-jump" data-action="jump-page" data-page="${s.page}" data-target="paragraph-0">
                <span>${String(i + 1).padStart(2, '0')} · ${esc(title)}</span>
                <small>p.${String(s.page).padStart(2, '0')}</small>
              </button>
              <button type="button" class="topic-teach-btn" data-action="teach-section" data-key="${esc(s.key)}">${esc(t('teachTopic'))}</button>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  const allClaims = doc.claims || [];
  if (readTab === 'findings') {
    return `
      <div class="section-label"><span>${esc(t('findingsIntro'))}</span>${icon('link')}</div>
      ${allClaims.length ? allClaims.map((c, i) => renderClaimCard(doc, c, i)).join('') : `<p class="context-note">${esc(t('noSavedYet'))}</p>`}
    `;
  }

  const favClaims = allClaims.filter((c) => state.starredFindings.includes(`${doc.id}:${c.id}`));
  const favAnswers = (state.starredAnswers || []).filter((a) => a.docId === doc.id);
  if (!favClaims.length && !favAnswers.length) {
    return `<div class="section-label"><span>${esc(t('savedIntro'))}</span>${icon('star')}</div><p class="context-note">${esc(t('noSavedYet'))}</p>`;
  }
  return `
    <div class="section-label"><span>${esc(t('savedIntro'))}</span>${icon('star')}</div>
    ${favClaims.map((c, i) => renderClaimCard(doc, c, i)).join('')}
    ${favAnswers.map((a) => `
      <article class="claim-card">
        <div class="claim-meta">
          <span>${esc(t('tabAsk'))}</span>
          <button type="button" class="icon-button favorite is-saved" data-action="toggle-star-answer" data-answer-id="${esc(a.id)}" aria-label="${esc(t('unsaveAria'))}">${icon('star')}</button>
        </div>
        <button type="button" class="claim-open" data-action="jump-page" data-page="${a.refs?.[0]?.page || 1}" data-target="${esc(a.refs?.[0]?.target || 'paragraph-0')}">
          <h3>${esc(a.question)}</h3>
          <p>${esc(a.text.slice(0, 150))}${a.text.length > 150 ? '…' : ''}</p>
        </button>
      </article>
    `).join('')}
  `;
}

function renderClaimCard(doc, c, index) {
  const lang = getLang();
  const key = `${doc.id}:${c.id}`;
  const isFav = state.starredFindings.includes(key);
  const label = lang === 'en' ? c.labelEn : c.labelZh;
  const title = lang === 'en' ? c.titleEn : c.titleZh;
  const summary = lang === 'en' ? c.summaryEn : c.summaryZh;
  return `
    <article class="claim-card ${selectedClaimId === c.id ? 'is-selected' : ''}">
      <div class="claim-meta">
        <span><span class="mono">${String(index + 1).padStart(2, '0')}</span> ${esc(label)}</span>
        <button type="button" class="icon-button favorite ${isFav ? 'is-saved' : ''}" data-action="toggle-star-finding" data-id="${esc(c.id)}" aria-label="${esc(isFav ? t('unsaveAria') : t('saveAria'))}" aria-pressed="${isFav}">${icon('star')}</button>
      </div>
      <button type="button" class="claim-open" data-action="open-claim" data-id="${esc(c.id)}">
        <h3>${esc(title)}</h3>
        <p>${esc(summary)}</p>
        <div class="claim-bottom">
          <span class="citation-chip">${icon('link')} p. ${String(c.page).padStart(2, '0')}</span>
          <span class="claim-status ${isFav ? 'checked' : ''}">${isFav ? `${icon('star')} ${esc(t('savedBadge'))}` : esc(t('viewSource'))} ${icon('arrow')}</span>
        </div>
      </button>
    </article>
  `;
}

function renderVerificationCard(m, idx) {
  const v = m.verification;
  if (!v) return '';
  const lang = getLang();
  const statusCls = v.status === 'caution' ? 'status-caution' : v.status === 'verified' ? 'status-verified' : 'status-gap';
  const badgeCls = v.status === 'caution' ? 'amber' : v.status === 'verified' ? 'green' : 'neutral';
  const badgeLabel = v.status === 'caution' ? t('statusCaution') : v.status === 'verified' ? t('statusVerified') : t('statusGap');
  const summaryText = lang === 'en' ? (v.summaryEn || v.summary) : (v.summaryZh || v.summary);
  const isOpen = openVerificationIndices.has(idx);

  return `
    <div class="verification-card ${statusCls}">
      <div class="verification-head">
        <span class="badge ${badgeCls}">${esc(badgeLabel)}</span>
        <strong>${esc(t('verificationTitle'))}</strong>
      </div>
      <div class="verification-summary">${esc(summaryText)}</div>
      ${(v.evidence?.length || v.exceptions?.length) ? `
        <details class="verification-details" data-ver-index="${idx}" ${isOpen ? 'open' : ''}>
          <summary>${esc(t('evidenceSourcesLabel', { n: v.evidence?.length || 0 }))} · ${esc(t('exceptionsLabel', { n: v.exceptions?.length || 0 }))}</summary>
          <div class="verification-body">
            ${v.exceptions?.length ? `
              <div class="ver-section-title">${esc(t('exceptionsLabel', { n: v.exceptions.length }))}</div>
              ${v.exceptions.map((ex) => `
                <div class="ver-item is-exception">
                  <div class="ver-item-head">
                    <span>${pageLink(ex.page, `p.${String(ex.page).padStart(2, '0')} · ${ex.section}`, ex.target)}</span>
                    <span class="badge ${ex.coveredInAnswer ? 'green' : 'amber'}">${esc(ex.coveredInAnswer ? t('statusVerified') : t('statusCaution'))}</span>
                  </div>
                  <p>${esc(ex.text)}</p>
                </div>
              `).join('')}
            ` : ''}
            ${v.evidence?.length ? `
              <div class="ver-section-title">${esc(t('evidenceSourcesLabel', { n: v.evidence.length }))}</div>
              ${v.evidence.map((ev) => `
                <div class="ver-item">
                  <div class="ver-item-head">
                    <span>${pageLink(ev.page, `p.${String(ev.page).padStart(2, '0')} · ${ev.section}`, ev.target)}</span>
                    <span class="badge purple">${esc(t('ragScoreLabel', { n: ev.scorePct }))}</span>
                  </div>
                  <p>${esc(ev.snippet)}</p>
                </div>
              `).join('')}
            ` : ''}
          </div>
        </details>
      ` : ''}
    </div>
  `;
}

function renderChatTurn(doc, m, idx) {
  const lang = getLang();
  const engineLabel = m.engine === 'live' ? t('answerLabelLive') : m.engine === 'demo' ? t('answerLabelDemo') : t('answerLabelGrounded');
  const isStarred = (state.starredAnswers || []).some((a) => a.id === m.id);
  return `
    <article class="chat-turn">
      <div class="user-question">${esc(m.question)}</div>
      ${m.selection ? `<blockquote class="quoted-context">${esc(m.selection)}</blockquote>` : ''}
      <div class="assistant-answer">
        <span class="answer-label">${icon('spark')} COMPANION <small>${esc(engineLabel)}</small></span>
        ${m.reasoning ? `
          <details class="thinking-collapse">
            <summary>${esc(t('thinkingDoneSummary', { n: m.reasoning.length }))}</summary>
            <div class="thinking-preview">${esc(m.reasoning)}</div>
          </details>
        ` : ''}
        <div class="assistant-answer-text md-body">${formatAnswerHtml(m.text, doc)}</div>
        ${m.comparison && doc.conditions?.length ? `
          <details class="answer-evidence" data-answer-index="${idx}" ${openEvidenceIndices.has(idx) ? 'open' : ''}>
            <summary>${esc(t('showConditions'))} <span>${esc(t('diffCount', { n: doc.conditions.filter((r) => !r.same).length }))}</span></summary>
            <table>
              <thead>
                <tr>
                  <th>${esc(t('condCol'))}</th>
                  <th>A ${pageLink(6, t('setupLink', { p: '06' }), 'table')}</th>
                  <th>B ${pageLink(9, t('setupLink', { p: '09' }), 'table')}</th>
                </tr>
              </thead>
              <tbody>
                ${doc.conditions.map((r) => `
                  <tr class="${r.same ? '' : 'different'}">
                    <th>${esc(lang === 'en' ? r.nameEn : r.nameZh)}</th>
                    <td>${esc(lang === 'en' ? r.aEn : r.aZh)} ${pageLink(r.pageA, t('sourceLinkShort'), r.targetRow)}</td>
                    <td>${esc(lang === 'en' ? r.bEn : r.bZh)} ${pageLink(r.pageB, t('sourceLinkShort'), r.targetRow)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </details>
        ` : ''}
        ${renderVerificationCard(m, idx)}
        ${m.refs?.length ? `<div class="answer-sources">${m.refs.map((r) => pageLink(r.page, '', r.target || 'paragraph-0')).join('')}</div>` : ''}
        <div class="answer-actions">
          ${m.refs?.length ? `<button type="button" class="text-button" data-action="collect-answer" data-index="${idx}">${icon('note')} ${esc(t('collectAnswer'))}</button>` : ''}
          <button type="button" class="text-button" data-action="quick-from-answer" data-index="${idx}">${icon('message')} ${esc(t('quickAskFollowup'))}</button>
          <button type="button" class="icon-button ${isStarred ? 'is-saved' : ''}" data-action="star-chat-answer" data-index="${idx}" title="${esc(t('starAnswer'))}" aria-label="${esc(t('starAnswer'))}">${icon('star')}</button>
          <button type="button" class="icon-button" data-action="copy-answer" data-index="${idx}" title="${esc(t('copyAnswer'))}" aria-label="${esc(t('copyAnswer'))}">${icon('copy')}</button>
        </div>
      </div>
    </article>
  `;
}

function renderComposer(doc) {
  const msgs = docMessages(doc.id);
  const lang = getLang();
  const templates = lang === 'en'
    ? [
        ['/explain', 'Explain the core claim and evidence on this page'],
        ['/compare', 'Can we directly compare the reported experiments?'],
        ['/limitations', 'What limitations and scope boundaries apply here?'],
        ['/example', 'Give a concrete example based on this passage'],
      ]
    : [
        ['/explain', '解释这一页的核心结论与原文依据'],
        ['/compare', '两组实验结果能直接比较吗？列出条件差异'],
        ['/limitations', '有哪些适用边界和局限？'],
        ['/example', '结合这段内容举一个具体例子'],
      ];

  return `
    <form id="paper-ask-form" class="paper-composer">
      <div class="composer-context">
        <span>${icon('file')} <span id="composer-page-context">${esc(t('pageContextLine', { p: currentPage, total: doc.pages.length }))}</span></span>
        <div class="policy-pills" role="group">
          ${[
            ['auto', t('policyAuto'), t('policyAutoTip')],
            ['source', t('policySource'), t('policySourceTip')],
            ['direct', t('policyDirect'), t('policyDirectTip')],
          ].map(([id, label, tip]) => `<button type="button" class="${answerPolicy === id ? 'active' : ''}" data-action="set-policy" data-policy="${id}" title="${esc(tip)}">${esc(label)}</button>`).join('')}
        </div>
        <button type="button" class="text-button" data-action="clear-paper-chat" ${msgs.length ? '' : 'hidden'}>${esc(t('clearChat'))}</button>
      </div>

      ${paperSelection ? `
        <div class="selection-context">
          <span>${esc(paperSelection)}</span>
          <button type="button" class="icon-button" data-action="clear-selection" aria-label="${esc(t('removeSelection'))}">${icon('close')}</button>
        </div>
      ` : ''}

      ${showTemplates ? `
        <div class="template-popover" role="menu">
          ${templates.map(([cmd, prompt]) => `<button type="button" data-action="apply-template" data-prompt="${esc(prompt)}"><strong>${esc(cmd)}</strong><small>${esc(prompt)}</small></button>`).join('')}
        </div>
      ` : ''}

      <label class="sr-only" for="paper-question">${esc(t('askPlaceholder'))}</label>
      <textarea id="paper-question" rows="2" placeholder="${esc(t('askPlaceholder'))}" required maxlength="1500">${esc(paperQuestion)}</textarea>

      <div class="composer-send">
        <button type="button" class="text-button" data-action="toggle-templates" title="/ templates">/ ${esc(lang === 'en' ? 'Templates' : '模板')}</button>
        <button class="btn primary" type="submit" ${isAsking ? 'disabled' : ''}>${esc(t('sendQuestion'))} ${icon('arrow')}</button>
      </div>
    </form>
  `;
}

/* ---------------- Notes View ---------------- */

function notesView(doc) {
  if (activeNoteId) {
    const n = state.notes.find((x) => x.id === activeNoteId);
    if (n) return noteDetailView(n);
    activeNoteId = null;
  }
  const filtered = state.notes.filter((n) => `${n.title} ${Object.values(n.blocks || {}).join(' ')}`.toLowerCase().includes(noteFilter.toLowerCase()));
  return `
    <section class="page-heading">
      <div>
        <div class="eyebrow">${esc(t('notesEyebrow'))}</div>
        <h1>${esc(t('notesHeading'))}<span class="heading-dot">.</span></h1>
        <p>${esc(t('notesSubheading'))}</p>
      </div>
      <button type="button" class="btn primary" data-action="compose-note">${icon('plus')}${esc(t('newNoteBtn'))}</button>
    </section>

    <section class="notes-board">
      <div class="notes-toolbar">
        <h2>${esc(t('readingNotesTitle'))} <span class="count-pill">${state.notes.length}</span></h2>
        <label class="notes-search">
          ${icon('search')}
          <span class="sr-only">${esc(t('searchNotesPlaceholder'))}</span>
          <input id="note-search" placeholder="${esc(t('searchNotesPlaceholder'))}" value="${esc(noteFilter)}">
        </label>
      </div>

      ${state.draft ? `
        <div class="draft-banner">
          ${icon('note')}
          <div>
            <strong>${esc(t('draftBannerTitle'))}</strong>
            <span>${esc(state.draft.title || t('untitledNote'))}</span>
          </div>
          <button type="button" class="btn secondary" data-action="resume-draft">${esc(t('resumeEdit'))}</button>
        </div>
      ` : ''}

      <div id="note-list">${renderNotesList(filtered)}</div>
    </section>

    <div class="privacy-note">${icon('shield')}${esc(t('notesFooterNote'))}</div>
  `;
}

function renderNotesList(notes) {
  if (!notes.length) {
    return `
      <div class="empty-state">
        <div class="empty-illustration">${icon(noteFilter ? 'search' : 'note')}</div>
        <h2>${esc(noteFilter ? t('noMatchingNotes') : t('emptyNotesTitle'))}</h2>
        <p>${esc(noteFilter ? t('noMatchingNotesDesc') : t('emptyNotesDesc'))}</p>
        <button type="button" class="btn primary" data-action="${noteFilter ? 'clear-note-search' : 'compose-note'}">
          ${esc(noteFilter ? t('clearSearch') : t('createFirstNote'))}
        </button>
      </div>
    `;
  }
  const locale = getLang() === 'en' ? 'en-US' : 'zh-CN';
  return `
    <div class="notes-grid">
      ${notes.map((n) => `
        <article class="note-card">
          <div class="note-card-top">
            <span class="badge purple">${esc(n.docFileName || 'LongDoc-RAG.pdf')}</span>
            <span>${esc(new Date(n.updated).toLocaleDateString(locale))}</span>
          </div>
          <button type="button" class="note-open" data-action="open-note" data-id="${esc(n.id)}">
            <h3>${esc(n.title)}</h3>
            <p>${esc(stripMarkdownPreview(Object.values(n.blocks || {}).filter(Boolean)[0]) || t('noContentYet'))}</p>
            <div class="note-tags">
              ${Object.keys(n.blocks || {}).filter((k) => n.blocks[k]).map((k) => `<span class="badge neutral">${esc(blockLabel(k))}</span>`).join('')}
            </div>
          </button>
          <div class="note-card-bottom">
            <span>${icon('link')} ${esc(t('sourceRefCount', { n: (n.sources || []).length }))}</span>
            <button type="button" class="icon-button" data-action="export-note" data-id="${esc(n.id)}" title="${esc(t('exportMd'))}">${icon('download')}</button>
            <button type="button" class="icon-button" data-action="delete-note" data-id="${esc(n.id)}" title="${esc(t('deleteNoteBtn'))}">${icon('trash')}</button>
          </div>
        </article>
      `).join('')}
    </div>
  `;
}

function noteDetailView(n) {
  const locale = getLang() === 'en' ? 'en-US' : 'zh-CN';
  const doc = getAllDocs(state).find((d) => d.id === n.docId) || activeDoc();
  const maxNotePages = Math.max(doc.pages.length, ...(n.sources || [0]));
  return `
    <section class="page-heading">
      <div>
        <button type="button" class="text-button" data-action="back-notes">${icon('back')} ${esc(t('backToNotes'))}</button>
        <h1>${esc(n.title)}</h1>
        <p>${esc(t('updatedAt', { date: new Date(n.updated).toLocaleString(locale) }))} · ${esc(storageOK ? t('savedDeviceChip') : t('notPersistedChip'))}</p>
      </div>
      <div class="button-row">
        <button type="button" class="btn secondary" data-action="edit-note" data-id="${esc(n.id)}">${icon('note')}${esc(t('edit'))}</button>
        <button type="button" class="btn secondary" data-action="copy-obsidian-note" data-id="${esc(n.id)}">${icon('copy')}${esc(t('copyObsidian'))}</button>
        <button type="button" class="btn primary" data-action="export-note" data-id="${esc(n.id)}">${icon('download')}${esc(t('exportMd'))}</button>
      </div>
    </section>

    <div class="note-detail-layout">
      <article class="note-document">
        <div class="eyebrow">MY RESEARCH NOTE</div>
        ${Object.entries(n.blocks || {}).filter(([, v]) => v).map(([k, v]) => `
          <section>
            <h2>${esc(blockLabel(k))}</h2>
            <div class="note-rich-body md-body">${formatAnswerHtml(v, maxNotePages)}</div>
            ${blockProvenanceHtml(n, k)}
          </section>
        `).join('')}
      </article>

      <aside class="note-provenance">
        <h2>${icon('link')} ${esc(t('traceableSources'))}</h2>
        <p>${esc(doc.fileName)}</p>
        ${(n.sources || []).map((p) => {
          const pageMeta = doc.pages[p - 1];
          const refTarget = Object.keys(n.blocks || {}).flatMap((k) => blockRefs(doc.id, n, k)).find((r) => r.page === p)?.target || 'paragraph-0';
          return pageLink(p, t('pageSectionRef', { p, section: pageMeta?.section || `Page ${p}` }), refTarget);
        }).join('')}
        <div class="context-note">${icon('info')}${esc(t('noteDisclaimer'))}</div>
      </aside>
    </div>
  `;
}

/* ---------------- Note Composer & Export ---------------- */

function buildDraftFromAnswer(doc, m) {
  const lang = getLang();
  const refs = m.refs || [];
  const autoLimitation = m.limitationZh
    ? (lang === 'en' ? m.limitationEn : m.limitationZh)
    : m.verification?.exceptions?.[0]?.text || '';
  return {
    id: null,
    docId: doc.id,
    docFileName: doc.fileName,
    title: m.question,
    selected: { finding: !m.termKey, limitation: false, question: false, terms: Boolean(m.termKey) },
    blocks: {
      finding: m.termKey ? '' : m.text,
      limitation: autoLimitation,
      question: m.openQuestionZh ? (lang === 'en' ? m.openQuestionEn : m.openQuestionZh) : '',
      terms: m.termKey ? m.text : '',
    },
    blockSources: {
      finding: m.termKey ? [] : refs,
      limitation: autoLimitation ? [{ page: m.verification?.exceptions?.[0]?.page || refs[refs.length - 1]?.page || currentPage, target: m.verification?.exceptions?.[0]?.target || 'paragraph-0' }] : [],
      question: m.openQuestionZh ? [{ page: refs[refs.length - 1]?.page || currentPage, target: 'paragraph-0' }] : [],
      terms: m.termKey ? refs : [],
    },
    step: 1,
    context: `${t('fromAnswerCtx')}${m.question}`,
  };
}

function defaultDraft(doc) {
  const latest = docMessages(doc.id).filter((m) => m.refs?.length).at(-1);
  if (latest) return buildDraftFromAnswer(doc, latest);
  const c = doc.claims?.find((x) => x.id === selectedClaimId) || doc.claims?.[0];
  if (c) {
    return buildDraftFromAnswer(doc, {
      question: getLang() === 'en' ? c.titleEn : c.titleZh,
      text: getLang() === 'en' ? c.summaryEn : c.summaryZh,
      refs: [{ page: c.page, target: c.target || 'paragraph-0' }],
    });
  }
  const pageObj = doc.pages[currentPage - 1] || doc.pages[0];
  return buildDraftFromAnswer(doc, {
    question: `${doc.title} · p.${currentPage}`,
    text: pageObj?.paragraphs[0] || '',
    refs: [{ page: currentPage, target: 'paragraph-0' }],
  });
}

function openCompose(resume = false, noteId = null) {
  const doc = activeDoc();
  if (noteId) {
    if (state.draft && state.draft.id !== noteId) {
      toast(t('errSelectOne'));
      openCompose(true);
      return;
    }
    const existing = state.notes.find((n) => n.id === noteId);
    if (!existing) return;
    state.draft = {
      ...structuredClone(existing),
      selected: Object.fromEntries(['finding', 'limitation', 'question', 'terms'].map((k) => [k, Boolean(existing.blocks?.[k])])),
      step: 2,
    };
  } else if (!resume || !state.draft) {
    state.draft = defaultDraft(doc);
  }
  persist();
  renderComposerDialog();
}

function draftSources(d) {
  const pages = new Set();
  for (const k of Object.keys(d.selected || {})) {
    if (!d.selected[k]) continue;
    for (const r of blockRefs(d.docId, d, k)) pages.add(r.page);
  }
  return [...pages].sort((a, b) => a - b);
}

function renderComposerDialog() {
  const d = state.draft;
  const step = d.step || 1;
  const title = d.id ? t('editNoteTitle') : t('createNoteTitle');
  const docName = d.docFileName || activeDoc().fileName;
  const body = `
    <div class="composer-steps">
      <span class="${step === 1 ? 'active' : 'done'}">${esc(t('step1'))}</span><i></i>
      <span class="${step === 2 ? 'active' : ''}">${esc(t('step2'))}</span>
    </div>
    <div class="composer-body">
      ${step === 1 ? `
        <p class="muted">${esc(d.context || t('continueNoteCtx'))}. ${esc(t('step1Hint'))}</p>
        <div class="collection-list">
          ${['finding', 'limitation', 'question', 'terms'].map((k) => `
            <label class="collection-option">
              <input type="checkbox" data-block-check="${k}" ${d.selected[k] ? 'checked' : ''}>
              <span>
                <strong>${esc(blockLabel(k))}${k === 'terms' ? `<small>${esc(t('optionalTag'))}</small>` : ''}</strong>
                <p>${esc(d.blocks[k] || t('customBlockHint'))}</p>
              </span>
            </label>
            ${blockProvenanceHtml(d, k)}
          `).join('')}
        </div>
        <p id="composer-error" class="form-error" role="status"></p>
      ` : `
        <label class="field-label" for="note-title">${esc(t('noteTitleLabel'))} <span>${esc(t('requiredTag'))}</span></label>
        <input id="note-title" class="text-input" maxlength="120" value="${esc(d.title)}" placeholder="${esc(t('noteTitlePlaceholder'))}">
        ${Object.keys(d.selected).filter((k) => d.selected[k]).map((k) => `
          <label class="field-label" for="block-${k}">${esc(blockLabel(k))}</label>
          <textarea id="block-${k}" class="note-field" data-edit-block="${k}" rows="${k === 'finding' ? 4 : 3}">${esc(d.blocks[k] || '')}</textarea>
          ${blockProvenanceHtml(d, k)}
        `).join('')}
        <div class="composer-sources">${icon('link')} ${esc(t('sourcesSummary', { pages: draftSources(d).map((p) => `p.${p}`).join(', ') || '—', doc: docName }))}</div>
        <p id="composer-error" class="form-error" role="status"></p>
      `}
    </div>
    <div class="dialog-footer">
      <button type="button" class="text-button muted" data-action="discard-draft">${esc(t('discardDraft'))}</button>
      <div class="button-row">
        <button type="button" class="btn secondary" data-action="${step === 1 ? 'close-dialog' : 'compose-back'}">${esc(step === 1 ? t('continueLater') : t('backStep'))}</button>
        <button type="button" class="btn primary" data-action="${step === 1 ? 'compose-next' : 'save-note'}">
          ${esc(step === 1 ? t('previewAndEdit') : t('saveNoteBtn'))} ${icon(step === 1 ? 'arrow' : 'check')}
        </button>
      </div>
    </div>
  `;
  openDialog(title, body, 'composer-dialog');
}

function saveCurrentNote() {
  const d = state.draft;
  if (!d.title.trim()) {
    $('#composer-error').textContent = t('errNeedTitle');
    $('#note-title')?.focus();
    return;
  }
  const blocks = Object.fromEntries(Object.entries(d.blocks).filter(([k]) => d.selected[k]));
  if (Object.values(blocks).some((v) => !String(v || '').trim())) {
    $('#composer-error').textContent = t('errEmptyBlock');
    return;
  }
  const note = {
    id: d.id || `note-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    docId: d.docId || activeDoc().id,
    docFileName: d.docFileName || activeDoc().fileName,
    title: d.title.trim(),
    blocks,
    sources: draftSources(d),
    blockSources: Object.fromEntries(Object.keys(blocks).map((k) => [k, blockRefs(d.docId, d, k)])),
    context: d.context,
    updated: Date.now(),
  };
  const idx = state.notes.findIndex((x) => x.id === note.id);
  if (idx < 0) state.notes.unshift(note);
  else state.notes[idx] = note;
  state.draft = null;
  noteReturn = null;
  persist();
  closeDialog();
  view = 'notes';
  activeNoteId = note.id;
  render(true);
  toast(t('noteSavedToast'));
}

function noteToMarkdown(n, obsidianFrontmatter = false) {
  const doc = getAllDocs(state).find((d) => d.id === n.docId) || activeDoc();
  const docName = n.docFileName || doc.fileName;
  const lines = [];
  if (obsidianFrontmatter) {
    lines.push('---', `source: "[[${docName}]]"`, `updated: ${new Date(n.updated).toISOString()}`, 'tags: [study-companion, traceable-note]', '---', '');
  }
  lines.push(`# ${n.title}`, '');
  for (const [k, v] of Object.entries(n.blocks || {})) {
    lines.push(`## ${blockLabel(k)}`, '', v, '');
    const refs = blockRefs(doc.id, n, k);
    if (refs.length) {
      const refLabel = k === 'question' ? t('provQuestion') : t('provEditable');
      lines.push(`> ${refLabel}: ${refs.map((r) => `${docName} p.${r.page} (${r.target || 'page'})`).join('; ')}`, '');
    }
  }
  lines.push(getLang() === 'en' ? '## Sources' : '## 来源', '');
  for (const p of n.sources || []) {
    const sec = doc.pages[p - 1]?.section || `Page ${p}`;
    lines.push(`- ${docName} · p.${p}: ${sec}`);
  }
  lines.push('', `> ${t('noteDisclaimer')}`, '');
  return lines.join('\n');
}

function exportNoteFile(id) {
  const n = state.notes.find((x) => x.id === id);
  if (!n) return;
  const md = noteToMarkdown(n, true);
  const url = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${n.title.replace(/[/:*?"<>|]/g, '-')}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(t('mdExportedToast'));
}

/* ---------------- Modals: Dialog, Search, History, Settings, Library, Help ---------------- */

function openDialog(title, html, cls = '') {
  if (!dialog.open) dialogReturn = document.activeElement;
  dialog.className = cls;
  dialog.innerHTML = `
    <div class="dialog-header">
      <div><span class="eyebrow">STUDY COMPANION</span><h2 id="dialog-title">${esc(title)}</h2></div>
      <button type="button" class="icon-button" data-action="close-dialog" aria-label="${esc(t('closeDialog'))}">${icon('close')}</button>
    </div>
    ${html}
  `;
  if (!dialog.open) dialog.showModal();
  bindDialogForms();
}

function closeDialog() {
  if (dialog.open) dialog.close();
  if (dialogReturn?.isConnected) dialogReturn.focus();
  else $('#main')?.focus({ preventScroll: true });
}

function openSearchDialog() {
  const doc = activeDoc();
  const presets = doc.id === SAMPLE_PAPER_ID ? ['8.4', 'temperature', '500', 'limitations'] : [doc.sections?.[0]?.titleEn?.split(' ')[0] || '1', 'Recall', 'result'];
  openDialog(t('findInDocTitle'), `
    <div class="search-dialog-input">
      ${icon('search')}
      <label class="sr-only" for="global-search">${esc(t('searchInputPlaceholder'))}</label>
      <input id="global-search" placeholder="${esc(t('searchInputPlaceholder'))}" autofocus autocomplete="off">
    </div>
    <div id="search-results">
      <p class="search-hint">${esc(t('searchInitialHint', { n: doc.pages.length, doc: doc.fileName }))}</p>
      <div class="suggestions">
        ${presets.map((q) => `<button type="button" data-action="search-preset" data-query="${esc(q)}">${esc(q)}</button>`).join('')}
      </div>
    </div>
  `, 'search-dialog');
  setTimeout(() => $('#global-search')?.focus(), 20);
}

function runSearch(q) {
  const doc = activeDoc();
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const el = $('#search-results');
  if (!el) return;
  if (!terms.length) {
    el.innerHTML = `<p class="search-hint">${esc(t('searchEmptyQuery'))}</p>`;
    return;
  }
  const hits = doc.pages.filter((p) => {
    const blob = [p.heading, p.section, p.keywords || '', ...p.paragraphs].join(' ').toLowerCase();
    return terms.every((term) => blob.includes(term));
  });
  if (!hits.length) {
    el.innerHTML = `<div class="empty-state compact"><h3>${esc(t('searchNoHitsTitle'))}</h3><p>${esc(t('searchNoHitsDesc'))}</p></div>`;
    return;
  }
  el.innerHTML = `
    <p class="search-hint">${esc(t('searchHitsCount', { n: hits.length }))}</p>
    <div class="search-result-list">
      ${hits.map((p) => {
        const snippet = p.paragraphs.find((para) => terms.some((term) => para.toLowerCase().includes(term))) || p.paragraphs[0] || '';
        return `
          <button type="button" data-action="jump-page" data-page="${p.number}" data-target="paragraph-0">
            <span class="search-page">${String(p.number).padStart(2, '0')}</span>
            <span><strong>${esc(p.heading)}</strong><small>${esc(snippet.slice(0, 140))}</small></span>
            ${icon('arrow')}
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function openLibraryDialog() {
  const docs = getAllDocs(state);
  const cur = activeDoc();
  openDialog(t('libraryTitle'), `
    <div class="composer-body">
      <p class="muted" style="margin-bottom:14px">${esc(t('libraryDesc'))}</p>
      <div class="dropzone" id="upload-dropzone" tabindex="0" role="button">
        ${icon('upload')}
        <p>${esc(t('uploadDropText'))}</p>
        <input id="file-upload-input" type="file" accept=".pdf,.md,.markdown,.txt" hidden>
      </div>
      <p id="upload-status" class="form-error" style="color:var(--purple-dark)"></p>

      <div class="field-label">${esc(t('builtInDocs'))}</div>
      <div class="lib-list">
        ${docs.filter((d) => !d.id.startsWith('pdf-') && !d.id.startsWith('md-')).map((d) => renderLibItem(d, cur.id === d.id, false)).join('')}
      </div>

      ${(state.importedDocs || []).length ? `
        <div class="field-label" style="margin-top:16px">${esc(t('importedDocs'))}</div>
        <div class="lib-list">
          ${state.importedDocs.map((d) => renderLibItem(d, cur.id === d.id, true)).join('')}
        </div>
      ` : ''}
    </div>
    <div class="dialog-footer">
      <span></span>
      <button type="button" class="btn primary" data-action="close-dialog">${esc(t('gotIt'))}</button>
    </div>
  `, 'composer-dialog');
}

function renderLibItem(d, isActive, removable) {
  return `
    <div class="lib-item ${isActive ? 'active' : ''}">
      <div>
        <strong>${esc(d.fileName)}</strong>
        <small>${esc(docSubtitle(d))}</small>
      </div>
      <div class="button-row">
        ${isActive ? `<span class="badge purple">${esc(t('activeBadge'))}</span>` : `<button type="button" class="btn secondary sm" data-action="switch-doc" data-doc-id="${esc(d.id)}">${esc(t('openDocBtn'))}</button>`}
        ${removable ? `<button type="button" class="icon-button" data-action="remove-doc" data-doc-id="${esc(d.id)}" title="${esc(t('removeDocBtn'))}">${icon('trash')}</button>` : ''}
      </div>
    </div>
  `;
}

async function handleFileImport(file) {
  if (!file) return;
  const statusEl = $('#upload-status');
  try {
    if (statusEl) statusEl.textContent = t('parsingPdf');
    let parsed;
    if (/\.pdf$/i.test(file.name)) {
      parsed = await parsePdfFile(file);
    } else {
      const text = await file.text();
      parsed = parseMarkdownDocument(file.name, text);
    }
    state.importedDocs.unshift(parsed);
    state.activeDocId = parsed.id;
    currentPage = 1;
    readerJump = true;
    evidenceTarget = null;
    paperSelection = '';
    persist();
    if (dialog.open) closeDialog();
    view = 'reader';
    readTab = 'ask';
    render(true);
    toast(t('pdfParsedToast', { name: parsed.fileName, pages: parsed.pages.length }));
  } catch (err) {
    if (statusEl) statusEl.textContent = t('pdfErrorToast', { msg: err.message });
    toast(t('pdfErrorToast', { msg: err.message }));
  }
}

function openHistoryDialog() {
  const docs = getAllDocs(state);
  const entries = [];
  for (const doc of docs) {
    const main = state.threads[doc.id] || [];
    if (main.length) {
      entries.push({ kind: 'main', doc, count: main.length, lastQ: main[main.length - 1].question, time: main[main.length - 1].at || Date.now() });
    }
    const quick = state.quickThreads[doc.id] || [];
    if (quick.length) {
      entries.push({ kind: 'quick', doc, count: quick.length, lastQ: quick[quick.length - 1].question, time: quick[quick.length - 1].at || Date.now() });
    }
  }
  openDialog(t('historyTitle'), `
    <div class="composer-body">
      ${entries.length ? `
        <div class="lib-list">
          ${entries.map((e) => `
            <div class="lib-item">
              <div style="min-width:0">
                <strong>${esc(e.doc.fileName)} · <span class="badge ${e.kind === 'main' ? 'purple' : 'neutral'}">${esc(e.kind === 'main' ? t('historyMain') : t('historyQuick'))}</span></strong>
                <small style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(e.lastQ)} (${e.count})</small>
              </div>
              <button type="button" class="btn secondary sm" data-action="restore-history" data-doc-id="${esc(e.doc.id)}" data-kind="${e.kind}">${esc(t('restoreThread'))}</button>
            </div>
          `).join('')}
        </div>
      ` : `<div class="empty-state compact"><p>${esc(t('historyEmpty'))}</p></div>`}
    </div>
    <div class="dialog-footer">
      <span></span>
      <button type="button" class="btn primary" data-action="close-dialog">${esc(t('gotIt'))}</button>
    </div>
  `);
}

function openSettingsDialog() {
  const ai = state.aiSettings;
  openDialog(t('settingsTitle'), `
    <form id="settings-form" class="composer-body">
      <p class="muted" style="margin-bottom:14px">${esc(t('settingsDesc'))}</p>
      <label class="field-label" for="ai-provider">${esc(t('providerLabel'))}</label>
      <select id="ai-provider" class="select-input">
        <option value="grounded" ${ai.provider === 'grounded' ? 'selected' : ''}>${esc(t('providerGrounded'))}</option>
        <option value="openai" ${ai.provider === 'openai' ? 'selected' : ''}>${esc(t('providerOpenAI'))}</option>
        <option value="anthropic" ${ai.provider === 'anthropic' ? 'selected' : ''}>${esc(t('providerAnthropic'))}</option>
      </select>
      <label class="field-label" for="ai-base">${esc(t('apiBaseLabel'))}</label>
      <input id="ai-base" class="text-input" value="${esc(ai.baseUrl)}" placeholder="https://api.openai.com/v1">
      <label class="field-label" for="ai-model">${esc(t('apiModelLabel'))}</label>
      <input id="ai-model" class="text-input" value="${esc(ai.model)}" placeholder="gpt-4o-mini / claude-3-5-sonnet-latest">
      <label class="field-label" for="ai-key">${esc(t('apiKeyLabel'))}</label>
      <input id="ai-key" type="password" class="text-input" value="${esc(ai.apiKey)}" placeholder="sk-...">
    </form>
    <div class="dialog-footer">
      <button type="button" class="text-button muted" data-action="reset-demo">${esc(t('resetDemoBtn'))}</button>
      <div class="button-row">
        <button type="button" class="btn secondary" data-action="close-dialog">${esc(t('cancel'))}</button>
        <button type="button" class="btn primary" data-action="save-settings">${esc(t('saveSettingsBtn'))}</button>
      </div>
    </div>
  `);
}

function openHelpDialog() {
  openDialog(t('helpTitle'), `
    <div class="help-steps">
      <div><span>01</span><section><h3>${esc(t('helpStep1T'))}</h3><p>${esc(t('helpStep1D'))}</p></section></div>
      <div><span>02</span><section><h3>${esc(t('helpStep2T'))}</h3><p>${esc(t('helpStep2D'))}</p></section></div>
      <div><span>03</span><section><h3>${esc(t('helpStep3T'))}</h3><p>${esc(t('helpStep3D'))}</p></section></div>
    </div>
    <div class="demo-route-box">
      <h4>${esc(t('demoScriptTitle'))}</h4>
      <ol style="margin:0;padding-left:18px">
        <li>${esc(t('demoStep1'))}</li>
        <li>${esc(t('demoStep2'))}</li>
        <li>${esc(t('demoStep3'))}</li>
        <li>${esc(t('demoStep4'))}</li>
      </ol>
    </div>
    <div class="dialog-footer">
      <button type="button" class="text-button muted" data-action="reset-demo">${esc(t('resetDemoBtn'))}</button>
      <button type="button" class="btn primary" data-action="close-dialog">${esc(t('startReading'))}</button>
    </div>
  `, 'composer-dialog');
}

/* ---------------- Selection Toolbar & Quick Ask ---------------- */

async function handleSelectionChange(e) {
  const stage = $('.continuous-reader');
  if (!stage) return;
  if (e?.target && selToolbar.contains(e.target)) return;
  const sel = window.getSelection();
  const text = sel?.toString().trim();
  if (!text || !sel.rangeCount || !stage.contains(sel.anchorNode) || !stage.contains(sel.focusNode)) {
    selToolbar.hidden = true;
    return;
  }

  paperSelection = text.slice(0, MAX_SELECTION_CHARS);
  const rect = sel.getRangeAt(0).getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    selToolbar.hidden = true;
    return;
  }

  const term = normalizeDictionaryTerm(text);
  const isWordLookup = term && term.split(' ').length <= 2;

  selToolbar.innerHTML = `
    ${isWordLookup ? `<div class="dict-box" id="dict-box"><span class="muted">${esc(t('dictLookingUp'))}</span></div>` : ''}
    <div class="selection-toolbar-actions">
      <button type="button" class="selection-toolbar-btn primary-action" data-action="toolbar-ask">${icon('spark')} ${esc(t('askSelection'))}</button>
      <button type="button" class="selection-toolbar-btn" data-action="toolbar-quick">${icon('message')} ${esc(t('quickAskBtn'))}</button>
    </div>
  `;
  selToolbar.hidden = false;
  const top = Math.max(8, rect.top > 180 ? rect.top - selToolbar.offsetHeight - 8 : rect.bottom + 8);
  const left = Math.max(8, Math.min(window.innerWidth - selToolbar.offsetWidth - 12, rect.left));
  selToolbar.style.top = `${top}px`;
  selToolbar.style.left = `${left}px`;

  if (isWordLookup) {
    const entry = await lookupWord(term);
    const box = $('#dict-box');
    if (!box || selToolbar.hidden) return;
    if (entry) {
      box.innerHTML = `
        <div class="dict-head">
          <strong>${esc(entry.word)}</strong>
          ${entry.phonetic ? `<span>/${esc(entry.phonetic)}/</span>` : ''}
        </div>
        <div class="dict-meaning">${esc(entry.translation)}</div>
        <div class="dict-meta">${esc(t('dictSourceNote'))}</div>
      `;
    } else {
      const suggestions = await suggestWords(term);
      if (!box || selToolbar.hidden) return;
      if (suggestions.length) {
        box.innerHTML = `
          <div class="dict-meta">${esc(t('dictNotFound', { word: term }))}</div>
          <div class="dict-suggestions">
            <span style="font-size:11px;color:var(--muted)">${esc(t('dictMaybe'))}</span>
            ${suggestions.map((s) => `<button type="button" data-action="pick-dict-word" data-word="${esc(s.word)}">${esc(s.word)}</button>`).join('')}
          </div>
        `;
      } else {
        box.remove();
      }
    }
    const updatedTop = Math.max(8, rect.top > selToolbar.offsetHeight + 16 ? rect.top - selToolbar.offsetHeight - 8 : rect.bottom + 8);
    selToolbar.style.top = `${updatedTop}px`;
  }
}

function renderQuickAskPopover() {
  if (!quickAskOpen) {
    quickLayer.innerHTML = '';
    return;
  }
  const doc = activeDoc();
  const msgs = docQuickMessages(doc.id);
  quickLayer.innerHTML = `
    <aside class="quick-ask-popover ${quickAskExpanded ? 'expanded' : ''}" role="dialog" aria-label="${esc(t('quickAskTitle'))}">
      <div class="quick-ask-header">
        <h3>${icon('message')} ${esc(t('quickAskTitle'))}</h3>
        <div class="button-row">
          <button type="button" class="icon-button" data-action="toggle-quick-expand" title="Expand">⤢</button>
          <button type="button" class="icon-button" data-action="close-quick-ask" aria-label="${esc(t('closeDialog'))}">${icon('close')}</button>
        </div>
      </div>
      <div class="quick-ask-context">
        ${icon('link')}
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
          ${esc(quickAskSelection ? `"${quickAskSelection.slice(0, 75)}"` : `p.${currentPage} · ${doc.pages[currentPage - 1]?.section || ''}`)}
        </span>
      </div>
      <div class="quick-ask-body">
        ${msgs.length ? msgs.map((m, i) => `
          <div class="chat-turn">
            <div class="user-question">${esc(m.question)}</div>
            <div class="assistant-answer">
              <span class="answer-label">${icon('spark')} QUICK ASK</span>
              <div class="assistant-answer-text md-body">${formatAnswerHtml(m.text, doc)}</div>
              ${renderVerificationCard(m, 1000 + i)}
              ${m.refs?.length ? `<div class="answer-sources">${m.refs.map((r) => pageLink(r.page, '', r.target || 'paragraph-0')).join('')}</div>` : ''}
              <div class="answer-actions">
                <button type="button" class="text-button" data-action="promote-quick-note" data-index="${i}">${icon('note')} ${esc(t('promoteToNote'))}</button>
              </div>
            </div>
          </div>
        `).join('') : `<p class="muted" style="font-size:12px">${esc(t('quickAskHint'))}</p>`}
      </div>
      <form id="quick-ask-form" class="quick-ask-form">
        <input id="quick-ask-input" placeholder="${esc(t('quickAskInputPlaceholder'))}" value="${esc(quickAskInput)}" required>
        <button class="btn primary sm" type="submit">${esc(t('askBtn'))}</button>
      </form>
    </aside>
  `;
  const body = $('.quick-ask-body', quickLayer);
  if (body) body.scrollTop = body.scrollHeight;
  $('#quick-ask-form', quickLayer)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = $('#quick-ask-input', quickLayer)?.value.trim();
    if (!val) return;
    quickAskInput = '';
    const res = await answerQuestion({
      doc,
      question: val,
      selection: quickAskSelection,
      currentPage,
      policy: answerPolicy,
      aiSettings: state.aiSettings,
    });
    pushQuickMessage(doc.id, { id: `qa-${Date.now()}`, question: val, selection: quickAskSelection, at: Date.now(), ...res });
    renderQuickAskPopover();
  });
  $('#quick-ask-input', quickLayer)?.addEventListener('input', (e) => { quickAskInput = e.target.value; });
}

/* ---------------- PDF.js Focus Highlighting + Continuous Reader Scroll Sync ---------------- */

function applyPdfTextLayerFocus(sheet, doc, pNum, lens, ragHits) {
  const textLayer = sheet.querySelector(`[data-pdf-text="${pNum}"]`);
  if (!textLayer) return;
  const pageObj = doc.pages[pNum - 1];
  if (!pageObj) return;
  const isRagPage = ragHits.some((h) => h.page === pNum);
  const spans = [...textLayer.querySelectorAll('span')];
  for (const sp of spans) {
    sp.classList.remove('pdf-lens-conclusion', 'pdf-lens-exception', 'pdf-lens-term', 'pdf-rag-hit');
    const txt = sp.textContent || '';
    if (!txt.trim()) continue;
    const tags = classifyChunkTags(txt, pageObj.heading, pageObj.section, doc.terms);
    if (lens === 'conclusion' && tags.conclusion) sp.classList.add('pdf-lens-conclusion');
    else if (lens === 'exception' && tags.exception) sp.classList.add('pdf-lens-exception');
    else if (lens === 'term' && tags.term) sp.classList.add('pdf-lens-term');
    else if (isRagPage && ragHits.some((h) => h.page === pNum && (h.matchedTerms || []).some((mt) => txt.toLowerCase().includes(mt)))) {
      sp.classList.add('pdf-rag-hit');
    }
  }
}

function readerPosition() {
  const stage = $('.continuous-reader');
  if (!stage) return null;
  const cur = stage.querySelector(`[data-paper-page="${stage.dataset.currentPage}"]`);
  return { page: Number(stage.dataset.currentPage || currentPage), offset: cur ? stage.scrollTop - cur.offsetTop : 0 };
}

function updateMarkerRailThumb(stage, doc) {
  const thumb = $('#marker-viewport-thumb');
  if (!thumb || !stage) return;
  const total = Math.max(1, doc.pages.length);
  const thumbHeight = Math.max(6, Math.min(28, 100 / total));
  const maxScroll = Math.max(1, stage.scrollHeight - stage.clientHeight);
  const ratio = Math.max(0, Math.min(1, stage.scrollTop / maxScroll));
  const top = ratio * (100 - thumbHeight);
  thumb.style.top = `${top.toFixed(1)}%`;
  thumb.style.height = `${thumbHeight.toFixed(1)}%`;
}

function initContinuousReader(doc, prevPos) {
  resizeController?.abort();
  resizeController = new AbortController();
  const stage = $('.continuous-reader');
  if (!stage) return;

  const targetW = Math.min(PDF_RENDER_WIDTH, Math.max(460, stage.clientWidth - 40));
  if (hasLivePdfCanvas(doc.id)) {
    const sheets = [...stage.querySelectorAll('.pdf-sheet')];
    for (const sheet of sheets) {
      const pNum = Number(sheet.dataset.paperPage);
      const pageMeta = doc.pages[pNum - 1];
      const dim = computePdfDisplayDimensions(pageMeta?.pdfWidth, pageMeta?.pdfHeight, targetW);
      const wrap = sheet.querySelector('.pdf-canvas-wrap');
      const canvas = sheet.querySelector(`[data-pdf-canvas="${pNum}"]`);
      const textLayer = sheet.querySelector(`[data-pdf-text="${pNum}"]`);
      if (wrap) {
        wrap.style.width = `${dim.width}px`;
        wrap.style.height = `${dim.height}px`;
      }
      if (canvas && canvas.dataset.rendered !== '1') {
        canvas.style.width = `${dim.width}px`;
        canvas.style.height = `${dim.height}px`;
      }
      if (textLayer) {
        textLayer.style.width = `${dim.width}px`;
        textLayer.style.height = `${dim.height}px`;
      }
    }
  }

  const target = stage.querySelector(`[data-paper-page="${currentPage}"]`);
  stage.dataset.currentPage = String(currentPage);
  if (target) {
    if (currentPage === 1 && !evidenceTarget && (!prevPos || prevPos.page !== 1)) {
      stage.scrollTop = 0;
    } else {
      stage.scrollTop = target.offsetTop + (prevPos?.page === currentPage && !readerJump ? prevPos.offset : -12);
    }
  }
  if (readerJump && evidenceTarget?.page === currentPage) {
    const ev = target?.querySelector(`[data-source-target="${evidenceTarget.target}"]`);
    if (ev) {
      stage.scrollTop += ev.getBoundingClientRect().top - stage.getBoundingClientRect().top - 28;
    }
  }
  const initScrollTop = stage.scrollTop;
  let suppressJumpSync = readerJump;
  readerJump = false;
  updateMarkerRailThumb(stage, doc);

  let anchor = { page: currentPage, offset: target ? stage.scrollTop - target.offsetTop : 0 };
  window.addEventListener('resize', () => {
    const a = stage.querySelector(`[data-paper-page="${anchor.page}"]`);
    if (a) stage.scrollTop = a.offsetTop + anchor.offset;
  }, { signal: resizeController.signal });

  const ragHits = activeRagHits(doc);
  const renderVisiblePdfPages = () => {
    if (!hasLivePdfCanvas(doc.id)) return;
    const sheets = [...stage.querySelectorAll('.pdf-sheet')];
    for (const sheet of sheets) {
      const pNum = Number(sheet.dataset.paperPage);
      if (Math.abs(pNum - currentPage) <= 2) {
        const canvas = sheet.querySelector(`[data-pdf-canvas="${pNum}"]`);
        const textLayer = sheet.querySelector(`[data-pdf-text="${pNum}"]`);
        if (canvas && canvas.dataset.rendered !== '1') {
          canvas.dataset.rendered = '1';
          void renderPdfPageToContainer(doc.id, pNum, canvas, textLayer, targetW).then(() => {
            applyPdfTextLayerFocus(sheet, doc, pNum, focusLens, ragHits);
          });
        } else {
          applyPdfTextLayerFocus(sheet, doc, pNum, focusLens, ragHits);
        }
      }
    }
  };
  renderVisiblePdfPages();

  const sync = () => {
    if (!stage.isConnected) return;
    const refY = stage.scrollTop + Math.min(150, stage.clientHeight * SCROLL_SYNC_RATIO);
    const papers = [...stage.querySelectorAll('[data-paper-page]')];
    let cur = papers[0];
    for (const p of papers) {
      if (p.offsetTop <= refY) cur = p;
      else break;
    }
    if (stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 2) cur = papers[papers.length - 1];
    if (!cur) return;
    currentPage = Number(cur.dataset.paperPage);
    stage.dataset.currentPage = String(currentPage);
    anchor = { page: currentPage, offset: stage.scrollTop - cur.offsetTop };
    const sel = $('#page-select');
    if (sel) sel.value = String(currentPage);
    const prevBtn = $('[data-action="page-step"][data-step="-1"]');
    const nextBtn = $('[data-action="page-step"][data-step="1"]');
    if (prevBtn) prevBtn.disabled = currentPage <= 1;
    if (nextBtn) nextBtn.disabled = currentPage >= doc.pages.length;
    const ctxLine = $('#composer-page-context');
    if (ctxLine) ctxLine.textContent = t('pageContextLine', { p: currentPage, total: doc.pages.length });
    updateMarkerRailThumb(stage, doc);
    renderVisiblePdfPages();
  };

  stage.addEventListener('scroll', () => {
    if (suppressJumpSync) {
      if (Math.abs(stage.scrollTop - initScrollTop) < 2) {
        suppressJumpSync = false;
        return;
      }
      suppressJumpSync = false;
    }
    cancelAnimationFrame(scrollRaf);
    scrollRaf = requestAnimationFrame(sync);
  }, { passive: true });
  stage.addEventListener('mouseup', (e) => { void handleSelectionChange(e); });
}

/* ---------------- Actions, Resizable Splitter & Streaming Submission ---------------- */

async function submitMainQuestion(text) {
  const q = String(text || '').trim();
  if (!q || isAsking) return;
  const doc = activeDoc();
  const sel = paperSelection;
  paperQuestion = '';
  paperSelection = '';
  showTemplates = false;
  isAsking = true;
  view = 'reader';
  readerFocus = false;
  readTab = 'ask';
  streamingTurn = { question: q, selection: sel, text: '', reasoning: '', isThinking: false };
  render();

  const bodyEl = $('.insights-body');
  if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;

  const res = await answerQuestion({
    doc,
    question: q,
    selection: sel,
    currentPage,
    policy: answerPolicy,
    aiSettings: state.aiSettings,
    onChunk: (partial, meta = {}) => {
      if (!streamingTurn) return;
      streamingTurn.text = partial;
      streamingTurn.reasoning = meta.reasoningText || '';
      streamingTurn.isThinking = Boolean(meta.isThinking && !partial);

      const statusEl = $('#streaming-status-label');
      if (statusEl) {
        statusEl.textContent = partial
          ? t('streamingLabel')
          : streamingTurn.reasoning
            ? t('streamingThinking', { n: streamingTurn.reasoning.length })
            : t('streamingConnecting');
      }

      const thinkBox = $('#streaming-thinking-box');
      if (thinkBox) {
        const showThink = Boolean(streamingTurn.reasoning && !partial);
        thinkBox.hidden = !showThink;
        if (showThink) {
          const countEl = $('#streaming-thinking-count');
          const previewEl = $('#streaming-thinking-preview');
          if (countEl) countEl.textContent = String(streamingTurn.reasoning.length);
          if (previewEl) {
            previewEl.textContent = streamingTurn.reasoning;
            previewEl.scrollTop = previewEl.scrollHeight;
          }
        }
      }

      const streamNode = $('#streaming-answer-text');
      if (streamNode) {
        streamNode.innerHTML = `${formatAnswerHtml(partial, doc)}<span class="streaming-caret"></span>`;
        const b = $('.insights-body');
        if (b) b.scrollTop = b.scrollHeight;
      }
    },
  });

  streamingTurn = null;
  isAsking = false;
  pushDocMessage(doc.id, {
    id: `msg-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    question: q,
    selection: sel,
    at: Date.now(),
    ...res,
  });
  // Auto-open verification details if an exception alert was surfaced on the newest turn
  if (res.verification?.status === 'caution') {
    openVerificationIndices.add(docMessages(doc.id).length - 1);
  }
  render();
  const body = $('.insights-body');
  if (body) body.scrollTop = body.scrollHeight;
  $('#paper-question')?.focus({ preventScroll: true });
}

function bindSplitResizer() {
  const resizer = $('#split-resizer');
  const shell = $('.shell');
  if (!resizer || !shell) return;

  const setWidth = (px) => {
    const clamped = Math.max(MIN_COMPANION_W, Math.min(Math.min(MAX_COMPANION_W, window.innerWidth * 0.48), Math.round(px)));
    companionWidthPx = clamped;
    shell.style.setProperty('--companion-width', `${clamped}px`);
    try { localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(clamped)); } catch { /* ignore */ }
  };

  resizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    resizer.classList.add('dragging');
    resizer.setPointerCapture(e.pointerId);
    const onMove = (mv) => {
      setWidth(window.innerWidth - mv.clientX);
    };
    const onUp = () => {
      resizer.classList.remove('dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });

  resizer.addEventListener('dblclick', () => {
    companionWidthPx = null;
    shell.style.removeProperty('--companion-width');
    try { localStorage.removeItem(PANEL_WIDTH_STORAGE_KEY); } catch { /* ignore */ }
  });

  resizer.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const currentW = $('.insights-panel')?.getBoundingClientRect().width || 410;
    setWidth(e.key === 'ArrowLeft' ? currentW + 24 : currentW - 24);
  });
}

function bindWorkspaceEvents(doc) {
  bindSplitResizer();

  $('#page-select')?.addEventListener('change', (e) => {
    readerJump = true;
    evidenceTarget = null;
    currentPage = Number(e.target.value);
    render();
    $('#page-select')?.focus();
  });

  $('#note-search')?.addEventListener('input', (e) => {
    noteFilter = e.target.value;
    const filtered = state.notes.filter((n) => `${n.title} ${Object.values(n.blocks || {}).join(' ')}`.toLowerCase().includes(noteFilter.toLowerCase()));
    $('#note-list').innerHTML = renderNotesList(filtered);
  });

  document.querySelectorAll('.answer-evidence').forEach((el) => {
    el.addEventListener('toggle', () => {
      const idx = Number(el.dataset.answerIndex);
      if (el.open) openEvidenceIndices.add(idx);
      else openEvidenceIndices.delete(idx);
    });
  });

  document.querySelectorAll('.verification-details').forEach((el) => {
    el.addEventListener('toggle', () => {
      const idx = Number(el.dataset.verIndex);
      if (el.open) openVerificationIndices.add(idx);
      else openVerificationIndices.delete(idx);
    });
  });

  const qInput = $('#paper-question');
  qInput?.addEventListener('input', (e) => {
    paperQuestion = e.target.value;
    if (paperQuestion === '/') {
      showTemplates = true;
      render();
      const el = $('#paper-question');
      if (el) { el.focus(); el.setSelectionRange(1, 1); }
    } else if (showTemplates && !paperQuestion.startsWith('/')) {
      showTemplates = false;
      render();
      $('#paper-question')?.focus();
    }
  });
  qInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (paperQuestion.trim()) void submitMainQuestion(paperQuestion);
    }
  });
  $('#paper-ask-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    void submitMainQuestion($('#paper-question')?.value || paperQuestion);
  });
}

function bindDialogForms() {
  $('#global-search')?.addEventListener('input', (e) => runSearch(e.target.value));
  $('#note-title')?.addEventListener('input', (e) => {
    state.draft.title = e.target.value;
    if (e.target.value.trim() && $('#composer-error')) $('#composer-error').textContent = '';
    persist();
  });
  dialog.querySelectorAll('[data-edit-block]').forEach((el) => {
    el.addEventListener('input', (e) => {
      state.draft.blocks[el.dataset.editBlock] = e.target.value;
      persist();
    });
  });
  dialog.querySelectorAll('[data-block-check]').forEach((el) => {
    el.addEventListener('change', (e) => {
      state.draft.selected[el.dataset.blockCheck] = e.target.checked;
      persist();
    });
  });
  const drop = $('#upload-dropzone');
  const fileIn = $('#file-upload-input');
  if (drop && fileIn) {
    drop.addEventListener('click', () => fileIn.click());
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
    fileIn.addEventListener('change', (e) => { void handleFileImport(e.target.files?.[0]); });
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('dragover'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('dragover');
      void handleFileImport(e.dataTransfer?.files?.[0]);
    });
  }
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action;
  e.preventDefault();
  const doc = activeDoc();

  if (a === 'nav') {
    view = el.dataset.view;
    activeNoteId = null;
    render(true);
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  if (a === 'toggle-lang') {
    setLang(getLang() === 'en' ? 'zh' : 'en');
    render();
    return;
  }
  if (a === 'toggle-focus') { readerFocus = !readerFocus; render(); return; }
  if (a === 'set-focus-lens') {
    focusLens = el.dataset.lens || 'all';
    render();
    return;
  }
  if (a === 'close-dialog') { closeDialog(); return; }
  if (a === 'toast-action') { toastAction?.(); $('#toast').classList.remove('visible'); return; }
  if (a === 'open-search') { openSearchDialog(); return; }
  if (a === 'search-preset') { $('#global-search').value = el.dataset.query; runSearch(el.dataset.query); return; }
  if (a === 'open-library') { openLibraryDialog(); return; }
  if (a === 'open-history') { openHistoryDialog(); return; }
  if (a === 'open-settings') { openSettingsDialog(); return; }
  if (a === 'open-help') { openHelpDialog(); return; }

  if (a === 'switch-doc') {
    state.activeDocId = el.dataset.docId;
    currentPage = 1;
    readerJump = true;
    evidenceTarget = null;
    paperSelection = '';
    openEvidenceIndices.clear();
    openVerificationIndices.clear();
    persist();
    closeDialog();
    view = 'reader';
    render(true);
    return;
  }
  if (a === 'remove-doc') {
    state.importedDocs = state.importedDocs.filter((d) => d.id !== el.dataset.docId);
    if (state.activeDocId === el.dataset.docId) state.activeDocId = SAMPLE_PAPER_ID;
    persist();
    openLibraryDialog();
    return;
  }
  if (a === 'restore-history') {
    state.activeDocId = el.dataset.docId;
    closeDialog();
    view = 'reader';
    if (el.dataset.kind === 'quick') quickAskOpen = true;
    else readTab = 'ask';
    render(true);
    return;
  }

  if (a === 'jump-page') {
    if (dialog.open && dialog.classList.contains('composer-dialog')) {
      noteReturn = { id: activeNoteId, editing: true, scroll: $('.composer-body')?.scrollTop || 0 };
      closeDialog();
    } else if (view === 'notes' && activeNoteId) {
      noteReturn = { id: activeNoteId, editing: false, scroll: window.scrollY };
    } else if (dialog.open) {
      closeDialog();
    }
    readerJump = true;
    currentPage = Number(el.dataset.page);
    evidenceTarget = el.dataset.target ? { page: currentPage, target: el.dataset.target } : null;
    view = 'reader';
    const matchClaim = (doc.claims || []).find((c) => c.page === currentPage);
    if (matchClaim) selectedClaimId = matchClaim.id;
    render();
    return;
  }

  if (a === 'return-note') {
    const ctx = noteReturn;
    if (!ctx) return;
    noteReturn = null;
    view = 'notes';
    activeNoteId = ctx.id;
    render();
    if (ctx.editing && state.draft) {
      openCompose(true);
      const body = $('.composer-body');
      if (body) body.scrollTop = ctx.scroll;
    } else {
      window.scrollTo({ top: ctx.scroll, behavior: 'instant' });
    }
    return;
  }

  if (a === 'page-step') {
    readerJump = true;
    evidenceTarget = null;
    currentPage = Math.max(1, Math.min(doc.pages.length, currentPage + Number(el.dataset.step)));
    render();
    return;
  }
  if (a === 'read-tab') { readTab = el.dataset.tab; render(); return; }
  if (a === 'set-policy') { answerPolicy = el.dataset.policy; render(); return; }
  if (a === 'toggle-templates') { showTemplates = !showTemplates; render(); return; }
  if (a === 'apply-template') {
    paperQuestion = el.dataset.prompt;
    showTemplates = false;
    render();
    $('#paper-question')?.focus();
    return;
  }
  if (a === 'paper-preset') { void submitMainQuestion(el.dataset.query); return; }
  if (a === 'clear-paper-chat') {
    state.threads[doc.id] = [];
    openEvidenceIndices.clear();
    openVerificationIndices.clear();
    persist();
    render();
    return;
  }
  if (a === 'clear-selection') { paperSelection = ''; render(); return; }
  if (a === 'ask-selection' || a === 'toolbar-ask') {
    selToolbar.hidden = true;
    readerFocus = false;
    readTab = 'ask';
    view = 'reader';
    render();
    $('#paper-question')?.focus();
    return;
  }
  if (a === 'ask-this-page') {
    readerFocus = false;
    readTab = 'ask';
    view = 'reader';
    render();
    $('#paper-question')?.focus();
    return;
  }
  if (a === 'explain-term') {
    const term = el.dataset.term;
    const prefix = getLang() === 'en' ? 'Explain the term: ' : '解释术语：';
    void submitMainQuestion(`${prefix}${term}`);
    return;
  }

  if (a === 'open-quick-ask' || a === 'toolbar-quick') {
    selToolbar.hidden = true;
    quickAskSelection = paperSelection;
    quickAskOpen = true;
    renderQuickAskPopover();
    $('#quick-ask-input')?.focus();
    return;
  }
  if (a === 'quick-from-answer') {
    const m = docMessages(doc.id)[Number(el.dataset.index)];
    quickAskSelection = m ? m.text.slice(0, 260) : '';
    quickAskOpen = true;
    renderQuickAskPopover();
    $('#quick-ask-input')?.focus();
    return;
  }
  if (a === 'close-quick-ask') { quickAskOpen = false; renderQuickAskPopover(); return; }
  if (a === 'toggle-quick-expand') { quickAskExpanded = !quickAskExpanded; renderQuickAskPopover(); return; }
  if (a === 'promote-quick-note') {
    const m = docQuickMessages(doc.id)[Number(el.dataset.index)];
    if (!m) return;
    state.draft = buildDraftFromAnswer(doc, m);
    persist();
    openCompose(true);
    return;
  }

  if (a === 'pick-dict-word') {
    const entry = await lookupWord(el.dataset.word);
    const box = $('#dict-box');
    if (entry && box) {
      box.innerHTML = `<div class="dict-head"><strong>${esc(entry.word)}</strong>${entry.phonetic ? `<span>/${esc(entry.phonetic)}/</span>` : ''}</div><div class="dict-meaning">${esc(entry.translation)}</div><div class="dict-meta">${esc(t('dictSourceNote'))}</div>`;
    }
    return;
  }

  if (a === 'toggle-studied') {
    const set = new Set(state.studiedKeys[doc.id] || []);
    const k = el.dataset.key;
    if (set.has(k)) set.delete(k); else set.add(k);
    state.studiedKeys[doc.id] = [...set];
    persist();
    render();
    return;
  }
  if (a === 'rebuild-outline') {
    doc.sections = buildOutlineFromPages(doc.pages);
    persist();
    render();
    toast(t('outlineRebuilt'));
    return;
  }
  if (a === 'teach-section') {
    const sec = doc.sections.find((s) => s.key === el.dataset.key);
    if (!sec) return;
    const set = new Set(state.studiedKeys[doc.id] || []);
    set.add(sec.key);
    state.studiedKeys[doc.id] = [...set];
    const res = await teachSection({ doc, section: sec, aiSettings: state.aiSettings });
    pushDocMessage(doc.id, { id: `teach-${Date.now()}`, at: Date.now(), ...res });
    readTab = 'ask';
    currentPage = sec.page;
    readerJump = true;
    evidenceTarget = { page: sec.page, target: 'paragraph-0' };
    render();
    const body = $('.insights-body');
    if (body) body.scrollTop = body.scrollHeight;
    return;
  }

  if (a === 'open-claim') {
    const c = (doc.claims || []).find((x) => x.id === el.dataset.id);
    if (!c) return;
    selectedClaimId = c.id;
    currentPage = c.page;
    readerJump = true;
    evidenceTarget = { page: c.page, target: c.target || 'paragraph-0' };
    render();
    return;
  }
  if (a === 'toggle-star-finding') {
    const key = `${doc.id}:${el.dataset.id}`;
    state.starredFindings = state.starredFindings.includes(key)
      ? state.starredFindings.filter((k) => k !== key)
      : [...state.starredFindings, key];
    persist();
    render();
    return;
  }
  if (a === 'star-chat-answer') {
    const m = docMessages(doc.id)[Number(el.dataset.index)];
    if (!m) return;
    const exists = state.starredAnswers.some((x) => x.id === m.id);
    state.starredAnswers = exists
      ? state.starredAnswers.filter((x) => x.id !== m.id)
      : [{ id: m.id, docId: doc.id, question: m.question, text: m.text, refs: m.refs }, ...state.starredAnswers];
    persist();
    render();
    return;
  }
  if (a === 'toggle-star-answer') {
    state.starredAnswers = state.starredAnswers.filter((x) => x.id !== el.dataset.answerId);
    persist();
    render();
    return;
  }
  if (a === 'copy-answer') {
    const m = docMessages(doc.id)[Number(el.dataset.index)];
    if (!m) return;
    const cites = (m.refs || []).map((r) => `p.${r.page}`).join(', ');
    await navigator.clipboard?.writeText(`${m.text}\n\nSources: ${doc.fileName} (${cites})`).catch(() => {});
    toast(t('copiedToast'));
    return;
  }

  if (a === 'collect-answer') {
    const m = docMessages(doc.id)[Number(el.dataset.index)];
    if (!m) return;
    if (state.draft) { openCompose(true); return; }
    state.draft = buildDraftFromAnswer(doc, m);
    openCompose(true);
    return;
  }
  if (a === 'compose-note') { openCompose(); return; }
  if (a === 'resume-draft') { openCompose(true); return; }
  if (a === 'edit-note') { openCompose(false, el.dataset.id); return; }
  if (a === 'compose-next') {
    if (!Object.values(state.draft.selected).some(Boolean)) {
      $('#composer-error').textContent = t('errSelectOne');
      return;
    }
    state.draft.step = 2;
    persist();
    renderComposerDialog();
    return;
  }
  if (a === 'compose-back') { state.draft.step = 1; persist(); renderComposerDialog(); return; }
  if (a === 'save-note') { saveCurrentNote(); return; }
  if (a === 'discard-draft') {
    openDialog(t('discardConfirmTitle'), `<p class="dialog-copy">${esc(t('discardConfirmBody'))}</p><div class="dialog-footer"><button type="button" class="btn secondary" data-action="resume-draft">${esc(t('continueEditingBtn'))}</button><button type="button" class="btn danger" data-action="confirm-discard">${esc(t('confirmDiscardBtn'))}</button></div>`);
    return;
  }
  if (a === 'confirm-discard') { state.draft = null; persist(); closeDialog(); render(); toast(t('draftDiscardedToast')); return; }

  if (a === 'open-note') { activeNoteId = el.dataset.id; view = 'notes'; render(true); return; }
  if (a === 'back-notes') { activeNoteId = null; render(); return; }
  if (a === 'export-note') { exportNoteFile(el.dataset.id); return; }
  if (a === 'copy-obsidian-note') {
    const n = state.notes.find((x) => x.id === el.dataset.id);
    if (!n) return;
    await navigator.clipboard?.writeText(noteToMarkdown(n, true)).catch(() => {});
    toast(t('obsidianCopiedToast'));
    return;
  }
  if (a === 'delete-note') {
    pendingDeleteId = el.dataset.id;
    const n = state.notes.find((x) => x.id === pendingDeleteId);
    if (!n) return;
    openDialog(t('deleteConfirmTitle'), `<p class="dialog-copy">${esc(t('deleteConfirmBody', { title: n.title }))}</p><div class="dialog-footer"><button type="button" class="btn secondary" data-action="close-dialog">${esc(t('cancel'))}</button><button type="button" class="btn danger" data-action="confirm-delete">${esc(t('deleteNoteBtn'))}</button></div>`);
    return;
  }
  if (a === 'confirm-delete') {
    const idx = state.notes.findIndex((x) => x.id === pendingDeleteId);
    if (idx < 0) return;
    const removed = state.notes[idx];
    state.notes.splice(idx, 1);
    persist();
    closeDialog();
    render();
    toast(t('noteDeletedToast'), {
      label: t('undo'),
      run: () => {
        state.notes.splice(idx, 0, removed);
        persist();
        render();
        toast(t('noteRestoredToast'));
      },
    });
    return;
  }
  if (a === 'clear-note-search') { noteFilter = ''; render(); return; }

  if (a === 'edit-goal') {
    openDialog(t('goalDialogTitle'), `
      <div class="dialog-copy">
        <label class="field-label" for="reading-goal">${esc(t('goalFieldLabel'))}</label>
        <input class="text-input" id="reading-goal" maxlength="120" value="${esc(docGoal(doc))}">
        <p class="muted" style="margin-top:8px">${esc(t('goalHelpText'))}</p>
        <p id="goal-error" class="form-error"></p>
      </div>
      <div class="dialog-footer">
        <button type="button" class="btn secondary" data-action="close-dialog">${esc(t('cancel'))}</button>
        <button type="button" class="btn primary" data-action="save-goal">${esc(t('saveGoalBtn'))}</button>
      </div>
    `);
    return;
  }
  if (a === 'save-goal') {
    const val = $('#reading-goal')?.value.trim();
    if (!val) { $('#goal-error').textContent = t('errNeedGoal'); return; }
    state.goals[doc.id] = val;
    persist();
    closeDialog();
    render();
    return;
  }

  if (a === 'save-settings') {
    state.aiSettings = {
      provider: $('#ai-provider')?.value || 'grounded',
      baseUrl: $('#ai-base')?.value.trim() || '',
      model: $('#ai-model')?.value.trim() || '',
      apiKey: $('#ai-key')?.value.trim() || '',
    };
    persist();
    closeDialog();
    render();
    toast(t('settingsSavedToast'));
    return;
  }
  if (a === 'reset-demo') {
    state = createInitialState();
    currentPage = 7;
    view = 'reader';
    readTab = 'ask';
    readerFocus = false;
    focusLens = 'all';
    companionWidthPx = null;
    try {
      localStorage.removeItem(PANEL_WIDTH_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    selectedClaimId = 'a';
    evidenceTarget = null;
    noteReturn = null;
    activeNoteId = null;
    noteFilter = '';
    paperSelection = '';
    paperQuestion = '';
    answerPolicy = 'auto';
    showTemplates = false;
    quickAskOpen = false;
    quickAskExpanded = false;
    quickAskSelection = '';
    quickAskInput = '';
    dialogReturn = null;
    pendingDeleteId = null;
    openEvidenceIndices.clear();
    openVerificationIndices.clear();
    persist();
    if (dialog.open) closeDialog();
    render(true);
    toast(t('resetDemoDone'));
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (!dialog.open) openSearchDialog();
  }
  if (e.key === 'Escape' && !selToolbar.hidden) {
    selToolbar.hidden = true;
  }
  if (e.target.matches('[role="tab"]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
    e.preventDefault();
    const tabs = ['ask', 'contents', 'findings', 'saved'];
    let i = tabs.indexOf(readTab);
    i = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    readTab = tabs[i];
    render();
    $(`[data-tab="${readTab}"]`)?.focus({ preventScroll: true });
  }
});

document.addEventListener('selectionchange', () => {
  if (window.getSelection()?.isCollapsed) {
    selToolbar.hidden = true;
  }
});

dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  closeDialog();
});

render();
