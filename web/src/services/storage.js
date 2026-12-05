/* Persistent browser storage for Study Companion Web. */

import { LONGDOC_PAPER, SAMPLE_MARKDOWN_CONTENT, SAMPLE_MD_ID, SAMPLE_PAPER_ID } from '../data/sample-paper.js';
import { parseMarkdownDocument } from './pdf-engine.js';

const STATE_KEY = 'study-companion-web-state-v1';

const BUILTIN_MD = parseMarkdownDocument('RAG-Evaluation-Notes.md', SAMPLE_MARKDOWN_CONTENT, SAMPLE_MD_ID);

export function createInitialState() {
  return {
    activeDocId: SAMPLE_PAPER_ID,
    importedDocs: [],
    goals: {
      [SAMPLE_PAPER_ID]: LONGDOC_PAPER.defaultGoalZh,
      [SAMPLE_MD_ID]: BUILTIN_MD.defaultGoalZh,
    },
    threads: {},
    quickThreads: {},
    studiedKeys: {},
    starredFindings: [],
    starredAnswers: [],
    notes: [],
    draft: null,
    aiSettings: {
      provider: 'grounded',
      baseUrl: '',
      model: '',
      apiKey: '',
    },
  };
}

export function loadState() {
  const base = createInitialState();
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return { state: base, ok: true };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { state: base, ok: true };
    return {
      state: {
        ...base,
        ...parsed,
        goals: { ...base.goals, ...(parsed.goals || {}) },
        threads: parsed.threads && typeof parsed.threads === 'object' ? parsed.threads : {},
        quickThreads: parsed.quickThreads && typeof parsed.quickThreads === 'object' ? parsed.quickThreads : {},
        studiedKeys: parsed.studiedKeys && typeof parsed.studiedKeys === 'object' ? parsed.studiedKeys : {},
        starredFindings: Array.isArray(parsed.starredFindings) ? parsed.starredFindings : [],
        starredAnswers: Array.isArray(parsed.starredAnswers) ? parsed.starredAnswers : [],
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        importedDocs: Array.isArray(parsed.importedDocs) ? parsed.importedDocs : [],
        aiSettings: { ...base.aiSettings, ...(parsed.aiSettings || {}) },
      },
      ok: true,
    };
  } catch {
    return { state: base, ok: false };
  }
}

export function saveState(state) {
  try {
    // Strip non-serializable fields from importedDocs before persisting
    const serializable = {
      ...state,
      importedDocs: (state.importedDocs || []).map((d) => ({ ...d, hasLivePdf: false })),
    };
    localStorage.setItem(STATE_KEY, JSON.stringify(serializable));
    return true;
  } catch {
    return false;
  }
}

export function getBuiltinDocs() {
  return [LONGDOC_PAPER, BUILTIN_MD];
}

export function getAllDocs(state) {
  return [...getBuiltinDocs(), ...(state.importedDocs || [])];
}

export function getActiveDoc(state) {
  const all = getAllDocs(state);
  return all.find((d) => d.id === state.activeDocId) || LONGDOC_PAPER;
}
