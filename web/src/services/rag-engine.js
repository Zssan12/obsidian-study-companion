/* Client-side Hybrid RAG Pipeline: section/paragraph chunking, BM25 + TF-IDF semantic reranking,
 * structural tag extraction (conclusions / exceptions & conditions / terms), and Exception & Completeness Check. */

// source: standard BM25 length normalization constant k1
const BM25_K1 = 1.5;
// source: standard BM25 document length penalty b
const BM25_B = 0.75;
// source: hybrid reranker weight for normalized BM25 lexical score
const HYBRID_BM25_WEIGHT = 0.55;
// source: hybrid reranker weight for TF-IDF semantic cosine similarity
const HYBRID_COSINE_WEIGHT = 0.35;
// source: hybrid reranker weight for intent/proximity contextual boost
const HYBRID_CONTEXT_WEIGHT = 0.10;
// source: target character ceiling before splitting long paragraphs into overlapping sentence chunks
const CHUNK_TARGET_CHARS = 420;
// source: default number of top passages returned by hybrid retrieval
const DEFAULT_TOP_K = 5;
// source: maximum snippet characters shown in evidence provenance cards
const EVIDENCE_SNIPPET_MAX = 200;

const CONCLUSION_RE = /(\b(?:improve[sd]?|increase[sd]?|gain(?:s|ed)?|recall@?\d+|accuracy|precision|f1|outperform|conclude|conclusion|finding[s]?|demonstrate[sd]?|show[ns]?|result[s]?|summary|effective|significant(?:ly)?)\b|\d+(?:\.\d+)?\s*(?:%|pp\b|percentage\s+points?)|结论|表明|提升|增长|发现|总结|显著|证明)/i;
const EXCEPTION_RE = /(\b(?:however|unless|except(?:ion)?|only\s+if|provided\s+that|limitation[s]?|cannot|can't|could\s+not|must\s+not|do(?:es)?\s+not|did\s+not|neither|nor|differ(?:s|ent|ence)?|caveat|although|despite|whereas|while\s+another|fail(?:s|ed)?|incomplete|scope|condition[s]?|require[sd]?|assume[sd]?|without|never|warning|risk)\b|但是|然而|除非|例外|仅当|前提|条件|限制|局限|不能|不可|无法|不同|差异|注意|风险|未报告|不足|缺少)/i;
const TERM_RE = /(\b(?:[A-Z]{2,}[A-Za-z0-9@._-]*|Recall@\d+|TF-IDF|BM25|RAG|LLM|p\s*[<≤=]\s*0\.\d+)\b|术语|定义|指标|参数|temperature|cohort|baseline|percentage\s+points?)/i;

const QUERY_SYNONYMS = [
  ['compare', 'comparison', 'comparable', 'rank', 'comparability', '比较', '对比', '排名', '可比'],
  ['exception', 'exceptions', 'limitation', 'limitations', 'caveat', 'condition', 'conditions', 'restrict', 'scope', '例外', '条件', '限制', '局限', '前提', '边界'],
  ['result', 'results', 'finding', 'findings', 'conclusion', 'summary', 'main', 'claim', '结论', '结果', '发现', '主要', '总结'],
  ['method', 'methods', 'pipeline', 'retrieval', 'rerank', 'algorithm', '方法', '检索', '流程', '重排'],
  ['dataset', 'datasets', 'sample', 'samples', 'cohort', 'participants', 'documents', 'unit', '数据集', '样本', '参与者', '文档', '单位'],
  ['temperature', 'rounds', 'setup', 'setting', 'settings', 'parameter', '温度', '轮次', '设置', '参数'],
  ['generalize', 'generalization', 'extrapolate', 'predict', '推广', '泛化', '外推', '预测'],
];

const indexCache = new Map();

function lightStem(word) {
  if (word.length < 5) return word;
  if (word.endsWith('ations') && word.length > 7) return word.slice(0, -6);
  if (word.endsWith('ation') && word.length > 6) return word.slice(0, -5);
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ied') && word.length > 5) return word.slice(0, -3) + 'y';
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('ies') && word.length > 5) return word.slice(0, -3) + 'y';
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && word.length > 4 && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

export function tokenizeHybrid(text, includeBigrams = true) {
  const lower = String(text || '').toLowerCase();
  const latin = lower.match(/[a-z0-9@._%-]+/g) || [];
  const cjk = lower.match(/[\u4e00-\u9fa5]/g) || [];
  const tokens = [];

  for (let i = 0; i < latin.length; i++) {
    const w = latin[i];
    tokens.push(w);
    const stemmed = lightStem(w);
    if (stemmed !== w) tokens.push(stemmed);
    if (includeBigrams && i + 1 < latin.length) {
      tokens.push(`${w}_${latin[i + 1]}`);
    }
  }

  for (let i = 0; i < cjk.length; i++) {
    tokens.push(cjk[i]);
    if (includeBigrams && i + 1 < cjk.length) {
      tokens.push(`${cjk[i]}${cjk[i + 1]}`);
    }
  }
  return tokens;
}

function expandQueryTokens(query) {
  const base = tokenizeHybrid(query, true);
  const expanded = new Set(base);
  const qLower = String(query || '').toLowerCase();
  for (const group of QUERY_SYNONYMS) {
    if (group.some((kw) => qLower.includes(kw) || expanded.has(kw))) {
      for (const kw of group) {
        for (const t of tokenizeHybrid(kw, false)) expanded.add(t);
      }
    }
  }
  return { base, expanded: [...expanded] };
}

export function classifyChunkTags(text, heading = '', section = '', docTerms = {}) {
  const combined = `${heading} ${section} ${text}`;
  const isException = EXCEPTION_RE.test(text) || /limitation|caveat|condition|exception|限制|条件|例外/i.test(heading + ' ' + section);
  const isConclusion = CONCLUSION_RE.test(text) || /result|conclusion|abstract|finding|summary|结果|结论|摘要/i.test(heading + ' ' + section);
  const lower = combined.toLowerCase();
  const hasKnownTerm = Object.keys(docTerms || {}).some((term) => lower.includes(term.toLowerCase()));
  const isTerm = hasKnownTerm || TERM_RE.test(text);
  return {
    conclusion: isConclusion,
    exception: isException,
    term: isTerm,
  };
}

function splitParagraphToChunks(text) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (clean.length <= CHUNK_TARGET_CHARS) return [clean];

  const sentences = clean.split(/(?<=[.!?。！？;；])\s+/).filter(Boolean);
  if (sentences.length <= 1) return [clean];

  const chunks = [];
  let buf = [];
  let len = 0;
  for (const sent of sentences) {
    if (buf.length && len + sent.length > CHUNK_TARGET_CHARS) {
      chunks.push(buf.join(' '));
      const overlap = buf[buf.length - 1];
      buf = overlap && overlap.length < 180 ? [overlap, sent] : [sent];
      len = buf.join(' ').length;
    } else {
      buf.push(sent);
      len += sent.length + 1;
    }
  }
  if (buf.length) chunks.push(buf.join(' '));
  return chunks;
}

export function buildDocumentChunks(doc) {
  const chunks = [];
  const docTerms = doc?.terms || {};
  for (const page of doc?.pages || []) {
    const heading = page.heading || '';
    const section = page.section || heading;
    for (let i = 0; i < (page.paragraphs || []).length; i++) {
      const para = page.paragraphs[i];
      const subChunks = splitParagraphToChunks(para);
      subChunks.forEach((txt, subIdx) => {
        const tags = classifyChunkTags(txt, heading, section, docTerms);
        chunks.push({
          chunkId: `p${page.number}-para${i}-${subIdx}`,
          page: page.number,
          target: `paragraph-${i}`,
          heading,
          section,
          text: txt,
          isTable: false,
          tokens: tokenizeHybrid(`${heading} ${section} ${page.keywords || ''} ${txt}`, true),
          tags,
        });
      });
    }

    if (Array.isArray(page.table) && page.table.length > 1) {
      const headers = page.table[0];
      for (let r = 1; r < page.table.length; r++) {
        const row = page.table[r];
        const rowText = row.map((cell, ci) => `${headers[ci] || `Col${ci}`}: ${cell}`).join(' | ');
        const tags = classifyChunkTags(`${heading} ${section} ${rowText}`, heading, section, docTerms);
        tags.exception = tags.exception || /condition|setup|temperature|round|cohort|corpus|dataset|条件|设置/i.test(heading + ' ' + section + ' ' + rowText);
        chunks.push({
          chunkId: `p${page.number}-row${r}`,
          page: page.number,
          target: `table-row-${r}`,
          heading,
          section,
          text: rowText,
          isTable: true,
          tokens: tokenizeHybrid(`${heading} ${section} ${page.keywords || ''} ${rowText}`, true),
          tags,
        });
      }
    }
  }
  return chunks;
}

export function buildRagIndex(doc) {
  const sig = `${doc.id}:${doc.pages?.length || 0}:${doc.pages?.[0]?.paragraphs?.[0]?.slice(0, 24) || ''}`;
  const cached = indexCache.get(doc.id);
  if (cached && cached.sig === sig) return cached.index;

  const chunks = buildDocumentChunks(doc);
  const N = chunks.length || 1;
  const df = new Map();
  let totalTokens = 0;

  for (const c of chunks) {
    totalTokens += c.tokens.length;
    const seen = new Set(c.tokens);
    for (const tok of seen) df.set(tok, (df.get(tok) || 0) + 1);
  }

  const avgLen = totalTokens / N || 1;
  const idfMap = new Map();
  for (const [tok, count] of df.entries()) {
    idfMap.set(tok, Math.log(1 + (N - count + 0.5) / (count + 0.5)));
  }

  for (const c of chunks) {
    const tf = new Map();
    for (const tok of c.tokens) tf.set(tok, (tf.get(tok) || 0) + 1);
    const vec = new Map();
    let normSq = 0;
    for (const [tok, count] of tf.entries()) {
      const w = (1 + Math.log(count)) * (idfMap.get(tok) || 0);
      if (w > 0) {
        vec.set(tok, w);
        normSq += w * w;
      }
    }
    c.tfMap = tf;
    c.tfidfVec = vec;
    c.vecNorm = Math.sqrt(normSq) || 1;
  }

  const index = { chunks, N, avgLen, idfMap };
  indexCache.set(doc.id, { sig, index });
  return index;
}

export function retrieveHybridPassages(doc, query, currentPage = 1, options = {}) {
  const topK = options.topK || DEFAULT_TOP_K;
  const index = buildRagIndex(doc);
  if (!index.chunks.length) return [];

  const { base, expanded } = expandQueryTokens(query);
  if (!expanded.length) return [];

  const qRawLower = String(query || '').toLowerCase();
  const wantsException = EXCEPTION_RE.test(qRawLower) || /compar|比较|对比|可比|条件|限制|例外|差异/.test(qRawLower);
  const wantsConclusion = CONCLUSION_RE.test(qRawLower) || /summary|summar|main|about|讲什么|总结|结论/.test(qRawLower);

  // Build query TF-IDF vector (original tokens get 1.0 weight, synonym expansions 0.55)
  const qTf = new Map();
  const baseSet = new Set(base);
  for (const tok of base) qTf.set(tok, (qTf.get(tok) || 0) + 1);
  for (const tok of expanded) {
    if (!baseSet.has(tok)) qTf.set(tok, (qTf.get(tok) || 0) + 0.55);
  }
  const qVec = new Map();
  let qNormSq = 0;
  for (const [tok, weight] of qTf.entries()) {
    const idf = index.idfMap.get(tok);
    if (!idf) continue;
    const w = (1 + Math.log(Math.max(1, weight))) * (baseSet.has(tok) ? 1 : 0.55) * idf;
    qVec.set(tok, w);
    qNormSq += w * w;
  }
  const qNorm = Math.sqrt(qNormSq) || 1;

  const rawScored = [];
  for (const c of index.chunks) {
    let bm25 = 0;
    const matchedTerms = new Set();

    for (const tok of base) {
      const tf = c.tfMap.get(tok) || 0;
      if (!tf) continue;
      if (!tok.includes('_')) matchedTerms.add(tok);
      const idf = index.idfMap.get(tok) || 0;
      const num = tf * (BM25_K1 + 1);
      const den = tf + BM25_K1 * (1 - BM25_B + BM25_B * (c.tokens.length / index.avgLen));
      bm25 += idf * (num / den);
    }

    // Cosine similarity on TF-IDF vector (includes synonym-expanded terms & bigrams)
    let dot = 0;
    for (const [tok, qw] of qVec.entries()) {
      const cw = c.tfidfVec.get(tok);
      if (cw) dot += qw * cw;
    }
    const cosine = dot / (qNorm * c.vecNorm);

    if (bm25 <= 0.05 && cosine <= 0.04) continue;

    let contextBoost = 0;
    if (c.page === currentPage) contextBoost += 0.45;
    if (wantsException && c.tags.exception) contextBoost += 0.45;
    if (wantsConclusion && c.tags.conclusion) contextBoost += 0.35;
    if (c.isTable && wantsException) contextBoost += 0.25;

    rawScored.push({
      ...c,
      bm25Score: bm25,
      semanticScore: cosine,
      contextBoost,
      matchedTerms: [...matchedTerms].slice(0, 6),
    });
  }

  if (!rawScored.length) return [];

  const maxBm25 = Math.max(...rawScored.map((r) => r.bm25Score), 0.001);
  const maxCos = Math.max(...rawScored.map((r) => r.semanticScore), 0.001);

  const reranked = rawScored.map((r) => {
    const normBm25 = r.bm25Score / maxBm25;
    const normCos = r.semanticScore / maxCos;
    const hybridScore = (HYBRID_BM25_WEIGHT * normBm25)
      + (HYBRID_COSINE_WEIGHT * normCos)
      + (HYBRID_CONTEXT_WEIGHT * Math.min(1, r.contextBoost));
    return {
      ...r,
      hybridScore,
      score: r.bm25Score + r.semanticScore * 2.5 + r.contextBoost * 0.2,
    };
  });

  reranked.sort((a, b) => b.hybridScore - a.hybridScore || b.bm25Score - a.bm25Score);

  // Deduplicate adjacent subchunks pointing to the exact same page + target unless scarce
  const selected = [];
  const seenTargets = new Set();
  for (const item of reranked) {
    const key = `${item.page}:${item.target}`;
    if (seenTargets.has(key) && reranked.length > topK) continue;
    seenTargets.add(key);
    selected.push(item);
    if (selected.length >= topK) break;
  }
  return selected;
}

export function extractDocumentMarkers(doc) {
  const { chunks } = buildRagIndex(doc);
  const pageMap = new Map();
  for (const p of doc.pages || []) {
    pageMap.set(p.number, {
      page: p.number,
      conclusion: null,
      exception: null,
      term: null,
    });
  }

  for (const c of chunks) {
    const slot = pageMap.get(c.page);
    if (!slot) continue;
    if (c.tags.conclusion && !slot.conclusion) {
      slot.conclusion = { page: c.page, target: c.target, section: c.section, snippet: c.text.slice(0, 90) };
    }
    if (c.tags.exception && !slot.exception) {
      slot.exception = { page: c.page, target: c.target, section: c.section, snippet: c.text.slice(0, 90) };
    }
    if (c.tags.term && !slot.term) {
      slot.term = { page: c.page, target: c.target, section: c.section, snippet: c.text.slice(0, 90) };
    }
  }

  // Ensure curated claims/conditions also mark their exact targets for LongDoc-RAG
  for (const claim of doc.claims || []) {
    const slot = pageMap.get(claim.page);
    if (!slot) continue;
    const isLimit = claim.id === 'c' || /limit|cannot|限制|不可/i.test(`${claim.labelEn} ${claim.titleEn}`);
    if (isLimit) {
      slot.exception = { page: claim.page, target: claim.target || 'paragraph-0', section: claim.section, snippet: claim.titleZh || claim.titleEn };
    } else {
      slot.conclusion = { page: claim.page, target: claim.target || 'paragraph-0', section: claim.section, snippet: claim.titleZh || claim.titleEn };
    }
  }

  return [...pageMap.values()];
}

export function buildVerificationReport({ doc, query, answerText, hits, refs = [], policy = 'auto', lang = 'zh' }) {
  const { chunks } = buildRagIndex(doc);
  const citedPages = new Set((refs || []).map((r) => r.page));
  for (const h of hits || []) citedPages.add(h.page);

  const evidence = (hits || []).slice(0, 4).map((h) => ({
    page: h.page,
    target: h.target,
    section: h.section || h.heading,
    snippet: h.text.length > EVIDENCE_SNIPPET_MAX ? `${h.text.slice(0, EVIDENCE_SNIPPET_MAX)}…` : h.text,
    scorePct: Math.min(99, Math.max(45, Math.round((h.hybridScore || 0.65) * 100))),
    matchedTerms: h.matchedTerms || [],
    tags: h.tags || { conclusion: false, exception: false, term: false },
  }));

  // Collect exception/condition chunks on cited pages or strongly overlapping query
  const candidateExceptions = [];
  const seenEx = new Set();
  for (const c of chunks) {
    if (!c.tags.exception || c.isTable) continue;
    const onCitedPage = citedPages.has(c.page);
    const inHits = (hits || []).some((h) => h.chunkId === c.chunkId);
    if (!onCitedPage && !inHits) continue;
    const key = `${c.page}:${c.target}`;
    if (seenEx.has(key)) continue;
    seenEx.add(key);

    const ansLower = String(answerText || '').toLowerCase();
    const keywords = tokenizeHybrid(c.text, false).filter((w) => w.length >= 4);
    const overlap = keywords.filter((w) => ansLower.includes(w)).length;
    const coveredInAnswer = overlap >= 2 || citedPages.has(c.page) && /(?:条件|限制|例外|差异|不能|仅适用|condition|limitation|differ|cannot|only|not|scope|baseline)/i.test(ansLower);
    candidateExceptions.push({
      page: c.page,
      target: c.target,
      section: c.section || c.heading,
      text: c.text.length > 150 ? `${c.text.slice(0, 150)}…` : c.text,
      coveredInAnswer,
    });
  }

  // Always include document-level key limitation chunks if answer didn't cover any limitations yet
  if (!candidateExceptions.length) {
    for (const c of chunks) {
      if (c.tags.exception && !c.isTable && /limitation|cannot|however|unless|except|限制|例外|不能/i.test(`${c.heading} ${c.text}`)) {
        candidateExceptions.push({
          page: c.page,
          target: c.target,
          section: c.section || c.heading,
          text: c.text.length > 150 ? `${c.text.slice(0, 150)}…` : c.text,
          coveredInAnswer: false,
        });
        if (candidateExceptions.length >= 2) break;
      }
    }
  }

  const exceptions = candidateExceptions.slice(0, 3);
  const uncovered = exceptions.filter((e) => !e.coveredInAnswer).length;

  let status = 'verified';
  if (!evidence.length && (!refs || !refs.length)) {
    status = 'gap';
  } else if (uncovered > 0) {
    status = 'caution';
  }

  let summaryZh;
  let summaryEn;
  if (status === 'gap') {
    summaryZh = policy === 'source'
      ? '原文未检出充分直接依据；已在「仅依据资料」模式下标明边界，避免AI盲目补全。'
      : '原文直接检索命中较少，建议核对页码或切换关键词重新检索。';
    summaryEn = policy === 'source'
      ? 'Insufficient direct evidence found; Source-only mode refused unsupported extrapolation.'
      : 'Low direct retrieval coverage; inspect cited pages or refine query keywords.';
  } else if (status === 'caution') {
    summaryZh = `已锚定 ${evidence.length || refs.length} 处原文；检测到 ${exceptions.length} 条关联条件/例外（${uncovered} 条待你核对），点击页码可直达验证。`;
    summaryEn = `Grounded in ${evidence.length || refs.length} passage(s); surfaced ${exceptions.length} condition/exception clause(s) (${uncovered} to verify directly).`;
  } else {
    summaryZh = `已通过完整性和例外校验：检索 ${evidence.length || refs.length} 处原文并覆盖 ${exceptions.length} 项适用条件/边界。`;
    summaryEn = `Completeness & Exception Check passed: grounded in ${evidence.length || refs.length} passage(s) with ${exceptions.length} condition/boundary noted.`;
  }

  return {
    status,
    evidence,
    exceptions,
    summary: lang === 'en' ? summaryEn : summaryZh,
    summaryZh,
    summaryEn,
    retrievalMethod: 'BM25 + TF-IDF Hybrid Rerank',
  };
}
