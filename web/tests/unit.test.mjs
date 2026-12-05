import test from 'node:test';
import assert from 'node:assert/strict';
import { LONGDOC_PAPER, SAMPLE_MARKDOWN_CONTENT, SAMPLE_PAPER_ID } from '../src/data/sample-paper.js';
import { parseMarkdownDocument } from '../src/services/pdf-engine.js';
import { retrievePassages, answerQuestion, teachSection } from '../src/services/qa-engine.js';
import {
  buildDocumentChunks,
  retrieveHybridPassages,
  extractDocumentMarkers,
  buildVerificationReport,
} from '../src/services/rag-engine.js';
import { normalizeDictionaryTerm } from '../src/services/dictionary.js';
import { setLang, getLang, t } from '../src/i18n.js';

test('normalizeDictionaryTerm cleans punctuation and rejects non-English noise', () => {
  assert.equal(normalizeDictionaryTerm(' "cohort," '), 'cohort');
  assert.equal(normalizeDictionaryTerm('percentage points.'), 'percentage points');
  assert.equal(normalizeDictionaryTerm('12345'), '');
  assert.equal(normalizeDictionaryTerm('中文测试'), '');
});

test('parseMarkdownDocument extracts headings, sections, and dynamic claims', () => {
  const doc = parseMarkdownDocument('RAG-Evaluation-Notes.md', SAMPLE_MARKDOWN_CONTENT, 'test-md');
  assert.equal(doc.kind, 'markdown');
  assert.ok(doc.pages.length >= 4);
  assert.ok(doc.sections.length >= 4);
  assert.ok(doc.claims.length >= 1);
  assert.match(doc.pages[0].heading, /RAG Evaluation|Why Retrieval Metrics/i);
});

test('buildDocumentChunks splits long paragraphs and indexes table rows with tags', () => {
  const longText = [
    'Method X improved Recall@10 by 12.5% on dataset alpha.',
    'This gain was measured under controlled laboratory hardware.',
    'However, unless the index is rebuilt weekly, latency degrades by 40%.',
    'Participants cannot extrapolate these numbers to clinical text without re-annotation.',
    'Additional ablation experiments confirm the sensitivity to chunk overlap size across multi-hop queries.',
  ].join(' ');
  const doc = {
    id: 'chunk-test',
    fileName: 'ChunkTest.pdf',
    pages: [{
      number: 1,
      heading: '4. Results & Limitations',
      section: '4.1 Findings',
      paragraphs: [longText],
      table: [['Setting', 'Value'], ['Temperature', '0.2']],
    }],
    terms: {},
  };
  const chunks = buildDocumentChunks(doc);
  assert.ok(chunks.length >= 2, 'Expected paragraph split + table row chunk');
  assert.ok(chunks.some((c) => c.isTable && c.target === 'table-row-1'));
  assert.ok(chunks.some((c) => c.tags.conclusion));
  assert.ok(chunks.some((c) => c.tags.exception));
});

test('retrievePassages & retrieveHybridPassages locate relevant LongDoc-RAG pages via BM25 + TF-IDF', () => {
  const hits = retrievePassages(LONGDOC_PAPER, '500 examples generalization test', 1);
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].page, 11);

  const hybridHits = retrieveHybridPassages(LONGDOC_PAPER, '差异 例外 条件 temperature', 1);
  assert.ok(hybridHits.length >= 1);
  assert.ok(hybridHits.some((h) => h.page === 6 || h.page === 9 || h.page === 11));
  assert.ok(typeof hybridHits[0].hybridScore === 'number');
});

test('answerQuestion returns comparability table and verification report in both EN and ZH', async () => {
  setLang('en');
  const en = await answerQuestion({
    doc: LONGDOC_PAPER,
    question: 'Can we directly compare results A and B?',
    currentPage: 7,
    policy: 'auto',
    aiSettings: { provider: 'grounded' },
  });
  assert.equal(en.comparison, true);
  assert.ok(en.refs.some((r) => r.page === 6));
  assert.match(en.text, /8\.4 and 6\.1/);
  assert.ok(en.verification);
  assert.ok(en.verification.evidence.length >= 1);
  assert.ok(en.verification.exceptions.length >= 1);

  setLang('zh');
  assert.equal(getLang(), 'zh');
  const zh = await answerQuestion({
    doc: LONGDOC_PAPER,
    question: 'A 和 B 的结果能直接比较吗？',
    currentPage: 7,
    policy: 'auto',
    aiSettings: { provider: 'grounded' },
  });
  assert.equal(zh.comparison, true);
  assert.match(zh.text, /不能直接用 8\.4 和 6\.1/);
  assert.ok(zh.verification.summaryZh.length > 0);
});

test('source-only policy refuses unsupported claims and marks gap status', async () => {
  setLang('en');
  const doc = parseMarkdownDocument('notes.md', SAMPLE_MARKDOWN_CONTENT, 'md-2');
  const res = await answerQuestion({
    doc,
    question: 'quantum entanglement superfluidity superconductor',
    currentPage: 1,
    policy: 'source',
    aiSettings: { provider: 'grounded' },
  });
  assert.equal(res.refs.length, 0);
  assert.match(res.text, /Not found/i);
  assert.equal(res.verification.status, 'gap');
});

test('streaming live AI parses SSE chunks and runs Exception & Completeness Check', async () => {
  setLang('en');
  const origFetch = globalThis.fetch;
  const chunksSeen = [];
  const ssePayload = [
    'data: {"choices":[{"delta":{"content":"Method A improved Recall@10 "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"by 8.4 percentage points [p. 7]."}}]}\n\n',
    'data: [DONE]\n\n',
  ].join('');
  globalThis.fetch = async () => new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(ssePayload));
        controller.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );
  try {
    const doc = parseMarkdownDocument('stream-test.md', SAMPLE_MARKDOWN_CONTENT, 'stream-md');
    const res = await answerQuestion({
      doc,
      question: 'What did Method A improve?',
      currentPage: 1,
      policy: 'auto',
      aiSettings: { provider: 'openai', baseUrl: 'https://mock.local/v1', model: 'gpt-test', apiKey: 'sk-test' },
      onChunk: (txt) => chunksSeen.push(txt),
    });
    assert.equal(res.engine, 'live');
    assert.ok(chunksSeen.length >= 2);
    assert.match(res.text, /\[p\. 7\]/);
    assert.ok(res.verification);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('extractDocumentMarkers and buildVerificationReport surface exceptions across documents', () => {
  const markers = extractDocumentMarkers(LONGDOC_PAPER);
  assert.equal(markers.length, LONGDOC_PAPER.pages.length);
  assert.ok(markers.some((m) => m.exception));
  assert.ok(markers.some((m) => m.conclusion));

  const report = buildVerificationReport({
    doc: LONGDOC_PAPER,
    query: 'method A gain',
    answerText: 'Method A got +8.4 percentage points.',
    hits: retrieveHybridPassages(LONGDOC_PAPER, 'method A 8.4', 7),
    refs: [{ page: 7, target: 'paragraph-0' }],
    lang: 'en',
  });
  assert.ok(report.exceptions.length >= 1);
});

test('teachSection generates section walkthrough with page reference', async () => {
  setLang('zh');
  const sec = LONGDOC_PAPER.sections[2];
  const res = await teachSection({ doc: LONGDOC_PAPER, section: sec, aiSettings: { provider: 'grounded' } });
  assert.equal(res.refs[0].page, 6);
  assert.match(res.text, /实验设置|Experiment/);
  assert.ok(t('createNote').length > 0);
});
