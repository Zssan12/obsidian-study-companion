import test from 'node:test';
import assert from 'node:assert/strict';
import { LONGDOC_PAPER, SAMPLE_MARKDOWN_CONTENT, SAMPLE_PAPER_ID } from '../src/data/sample-paper.js';
import { parseMarkdownDocument, computePdfDisplayDimensions } from '../src/services/pdf-engine.js';
import { retrievePassages, answerQuestion, teachSection, buildProviderEndpoint } from '../src/services/qa-engine.js';
import { formatAnswerHtml } from '../src/services/markdown.js';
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

test('computePdfDisplayDimensions produces deterministic page box dimensions', () => {
  const d1 = computePdfDisplayDimensions(612, 792, 900);
  const d2 = computePdfDisplayDimensions(612, 792, 900);
  assert.deepEqual(d1, d2);
  assert.equal(d1.width, 900);
  assert.ok(d1.height > 1100);
  const clampedLow = computePdfDisplayDimensions(1000, 1000, 400);
  assert.equal(clampedLow.scale, 0.75);
});

test('formatAnswerHtml renders Markdown safely, prevents XSS, and keeps [p. X] jump buttons', () => {
  const md = [
    '## Core Architecture [p. 2]',
    '',
    'The **single master** stores metadata for `chunk_size` [p. 3].',
    '',
    '- Supports **append** operations [第 4 页]',
    '- Avoids `snake_case_leak` italicizing',
    '',
    '> Important caveat [p. 5] with <script>alert(1)</script> and [bad](javascript:alert(2))',
    '',
    '| Metric | Value | Source |',
    '| --- | ---: | --- |',
    '| Chunk Size | **64 MB** | [p. 3] |',
    '| XSS Cell | <img src=x onerror=alert(1)> | [p. 6] |',
  ].join('\n');

  const html = formatAnswerHtml(md, 15);
  assert.match(html, /<h3 class="md-heading md-h2">Core Architecture <button[^>]*data-page="2"[^>]*>\[p\. 2\]<\/button><\/h3>/);
  assert.match(html, /<strong>single master<\/strong>/);
  assert.match(html, /<code class="md-code">chunk_size<\/code>/);
  assert.match(html, /<ul><li>Supports <strong>append<\/strong> operations <button[^>]*data-page="4"/);
  assert.ok(!html.includes('<em>case</em>'), 'snake_case must not become italic');
  assert.match(html, /<blockquote><p>Important caveat <button[^>]*data-page="5"/);
  assert.match(html, /<table class="md-table">/);
  assert.match(html, /<td style="text-align:right"><strong>64 MB<\/strong><\/td>/);
  assert.match(html, /data-page="6"/);
  assert.ok(!html.includes('<script>'), 'raw script tag must be escaped');
  assert.ok(!html.includes('<img'), 'raw img tag must be escaped');
  assert.ok(!html.includes('href="javascript:'), 'javascript: URLs must not become anchors');
});

test('buildProviderEndpoint normalizes baseUrl with or without /v1', () => {
  assert.equal(buildProviderEndpoint('openai', ''), 'https://api.openai.com/v1/chat/completions');
  assert.equal(buildProviderEndpoint('openai', 'https://api.example.com'), 'https://api.example.com/v1/chat/completions');
  assert.equal(buildProviderEndpoint('openai', 'https://api.example.com/'), 'https://api.example.com/v1/chat/completions');
  assert.equal(buildProviderEndpoint('openai', 'https://api.example.com/v1'), 'https://api.example.com/v1/chat/completions');
  assert.equal(buildProviderEndpoint('openai', 'https://api.example.com/v1/chat/completions'), 'https://api.example.com/v1/chat/completions');
  assert.equal(buildProviderEndpoint('anthropic', 'https://api.anthropic.com'), 'https://api.anthropic.com/v1/messages');
  assert.equal(buildProviderEndpoint('anthropic', 'https://api.anthropic.com/v1'), 'https://api.anthropic.com/v1/messages');
});

test('streaming live AI disables thinking in OpenAI payload, keeps concise prompt/max_tokens, and suppresses reasoning output', async () => {
  setLang('zh');
  const origFetch = globalThis.fetch;
  let requestedUrl = '';
  let sentBody = null;
  const partials = [];
  const ssePayload = [
    'data: {"choices":[{"delta":{"reasoning_content":"First checking GFS master role..."}}]}\n\n',
    'data: {"choices":[{"delta":{"reasoning_content":" now drafting summary."}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"## 总结\\n"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"- **GFS** 采用单 Master 架构 [p. 3]。"}}]}\n\n',
    'data: [DONE]\n\n',
  ].join('');
  globalThis.fetch = async (url, init) => {
    requestedUrl = url;
    sentBody = JSON.parse(init.body);
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(ssePayload));
          controller.close();
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    );
  };
  try {
    const doc = parseMarkdownDocument('gfs-notes.md', SAMPLE_MARKDOWN_CONTENT, 'gfs-md');
    const res = await answerQuestion({
      doc,
      question: '总结架构',
      currentPage: 1,
      policy: 'auto',
      aiSettings: { provider: 'openai', baseUrl: 'https://mock.local', model: 'deepseek-v4.1-flash', apiKey: 'sk-test' },
      onChunk: (txt) => partials.push(txt),
    });
    assert.equal(requestedUrl, 'https://mock.local/v1/chat/completions');
    assert.equal(sentBody.enable_thinking, false);
    assert.deepEqual(sentBody.thinking, { type: 'disabled' });
    assert.equal(sentBody.reasoning_effort, 'low');
    assert.equal(sentBody.max_tokens, 750);
    assert.match(sentBody.messages[0].content, /3-5 条要点/);
    assert.equal(res.engine, 'live');
    assert.equal(res.reasoning, undefined);
    assert.ok(partials.every((txt) => !txt.includes('First checking GFS master role')), 'reasoning_content must not leak into streamed text');
    assert.match(res.text, /\*\*GFS\*\*/);
    assert.ok(!res.text.includes('First checking GFS master role'), 'reasoning_content must not leak into final answer text');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('OpenAI compatible request falls back to standard body on HTTP 400 from unsupported thinking fields', async () => {
  setLang('en');
  const origFetch = globalThis.fetch;
  const sentBodies = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    sentBodies.push(body);
    if (sentBodies.length === 1) {
      return new Response(JSON.stringify({ error: { message: 'Unknown parameter: enable_thinking' } }), {
        status: 400,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: '- **GFS** splits data and control flow [p. 3].' } }],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const doc = parseMarkdownDocument('gfs-notes.md', SAMPLE_MARKDOWN_CONTENT, 'gfs-md');
    const res = await answerQuestion({
      doc,
      question: 'Summarize architecture',
      currentPage: 1,
      policy: 'auto',
      aiSettings: { provider: 'openai', baseUrl: 'https://strict.mock.local/v1', model: 'gpt-4o-mini', apiKey: 'sk-test' },
    });
    assert.equal(sentBodies.length, 2);
    assert.equal(sentBodies[0].enable_thinking, false);
    assert.equal('enable_thinking' in sentBodies[1], false);
    assert.equal('thinking' in sentBodies[1], false);
    assert.equal('reasoning_effort' in sentBodies[1], false);
    assert.equal(sentBodies[1].max_tokens, 750);
    assert.equal(res.engine, 'live');
    assert.match(res.text, /\*\*GFS\*\*/);
  } finally {
    globalThis.fetch = origFetch;
  }
});
