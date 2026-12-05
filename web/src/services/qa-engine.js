/* Hybrid Client-Side RAG + Streaming Live AI Q&A Engine with Exception & Completeness Check. */

import { getLang } from '../i18n.js';
import { SAMPLE_PAPER_ID } from '../data/sample-paper.js';
import { retrieveHybridPassages, buildVerificationReport } from './rag-engine.js';

// source: max snippet length shown in local grounded answers
const SNIPPET_MAX = 220;
// 沿用 Anthropic 分支已有上限 750（原 qa-engine.js:297），限制输出长度以显著压低等待时间
const LIVE_MAX_TOKENS = 750;

export function retrievePassages(doc, query, currentPage = 1, options = {}) {
  return retrieveHybridPassages(doc, query, currentPage, options);
}

function curatedLongDocAnswer(doc, q, selection, policy) {
  const lang = getLang();
  const termKey = Object.keys(doc.terms || {}).find((t) => q.toLowerCase().includes(t.toLowerCase()));
  if (termKey) {
    const info = doc.terms[termKey];
    const text = lang === 'en'
      ? `${info.en}: ${info.textEn} ${info.exampleEn}`
      : `${info.zh}：${info.textZh} ${info.exampleZh}`;
    const target = termKey === 'percentage points' ? 'paragraph-0' : 'paragraph-1';
    return {
      text,
      refs: [{ page: 13, target }],
      engine: 'demo',
      termKey,
      limitationZh: '术语定义对应论文附录 A；实际解读需结合所在实验条件。',
      limitationEn: 'This definition corresponds to Appendix A; interpretation still depends on experimental conditions.',
    };
  }

  if (/比较|compar|conditions|条件|\bA\s*(?:and|vs[.]?|versus|&|和|与)\s*B\b/i.test(q)) {
    return {
      text: lang === 'en'
        ? 'The gains of 8.4 and 6.1 cannot directly rank the methods [p. 10]. A and B use different datasets, sample units, temperatures and retrieval rounds [p. 6][p. 9]. Only Recall@10 is shared. The paper reports no matched-condition A/B comparison [p. 11]. Expand the conditions or follow a reference to check the source.'
        : '不能直接用 8.4 和 6.1 给方法排名 [第 10 页]。A 与 B 使用了不同数据集、样本单位、温度和检索轮次 [第 6 页][第 9 页]；相同的只有 Recall@10 这个指标。论文没有提供同条件 A/B 对照 [第 11 页]。你可以展开条件，或点页码核实原文。',
      refs: [
        { page: 6, target: 'table' },
        { page: 9, target: 'table' },
        { page: 11, target: 'paragraph-0' },
      ],
      comparison: true,
      engine: 'demo',
      limitationZh: '两组实验的样本单位、数据集与检索设置不同；原文未报告同条件 A/B 比较。',
      limitationEn: 'The experiments differ in sample unit, dataset and retrieval settings. The paper reports no matched-condition A/B comparison.',
      openQuestionZh: '在相同数据集和检索设置下，两种方法的表现是否仍有差异？',
      openQuestionEn: 'Would the methods still differ on the same dataset and retrieval settings?',
    };
  }

  if (/百分点|percentage|8[.]4/i.test(q)) {
    return {
      text: lang === 'en'
        ? 'The difference between 64.0% and 72.4% is 8.4 percentage points [p. 7]; the relative increase is about 13.1%. This result applies to method A\'s experimental conditions [p. 6] and does not predict gains on other data.'
        : '从 64.0% 到 72.4%，直接相减是 8.4 个百分点 [第 7 页]；相对增长约为 13.1%。这个结果仅对应方法 A 的实验条件 [第 6 页]，不能直接当作其他数据上的预期提升。',
      refs: [
        { page: 7, target: 'paragraph-0' },
        { page: 6, target: 'table' },
      ],
      engine: 'demo',
      limitationZh: '8.4 个百分点仅适用于内部问答集 A 的 32 名参与者与 1 轮检索设置。',
      limitationEn: 'The 8.4 percentage-point gain applies only to Internal QA set A with 32 participants and 1 retrieval round.',
    };
  }

  if (/500|我的.*样本|我的.*项目|my\s+500|generaliz/i.test(q)) {
    return {
      text: lang === 'en'
        ? 'The paper does not establish the gain on your own 500 examples [p. 11]. Run a small-scale test on your target data before deciding whether to adopt the method. The reported gain is not a guarantee.'
        : '这份资料不足以判断你自己的 500 条样本会提升多少 [第 11 页]。先在目标数据上做小规模测试，再决定是否采用；不要把论文里的增益当成保证。',
      refs: [{ page: 11, target: 'paragraph-1' }],
      engine: 'demo',
      limitationZh: '原文未验证结果能否推广到自己的 500 条样本。',
      limitationEn: 'The paper does not validate generalization to your own 500 examples.',
      openQuestionZh: '在目标数据上做小规模测试时，应如何设置基线？',
      openQuestionEn: 'What baseline should I use for a small-scale test on my target data?',
    };
  }

  if (/主要|讲什么|总结|summary|summari|paper.*about|main.*finding|overview|contribution|贡献/i.test(q)) {
    return {
      text: lang === 'en'
        ? 'This example studies retrieval settings and question-answering performance [p. 1]. Two independent experiments report gains in Recall@10 (+8.4 pp on A [p. 7], +6.1 pp on B [p. 9]), but their conditions differ [p. 6][p. 11]. The gains alone cannot rank the methods. Focus on results, experimental setup and stated limitations.'
        : '这份示例研究检索设置与问答表现的关系 [第 1 页]。两组独立实验均报告了 Recall@10 的提升（A 为 +8.4 pp [第 7 页]，B 为 +6.1 pp [第 9 页]），但实验条件不同，无法凭提升幅度判定哪个方法更好 [第 6 页][第 11 页]。阅读重点是结果、实验设置和作者承认的限制。',
      refs: [
        { page: 1, target: 'paragraph-2' },
        { page: 6, target: 'table' },
        { page: 7, target: 'paragraph-0' },
        { page: 9, target: 'paragraph-0' },
        { page: 11, target: 'paragraph-0' },
      ],
      engine: 'demo',
    };
  }

  if (policy === 'direct' && selection) {
    return {
      text: lang === 'en'
        ? `Focusing on your selected passage: "${selection.slice(0, 140)}…" — In the context of LongDoc-RAG, verify which experimental setup [p. 6] vs [p. 9] governs this statement before carrying numbers into a comparison [p. 11].`
        : `围绕你选中的片段「${selection.slice(0, 100)}…」：建议结合 [第 6 页] 或 [第 9 页] 的实验条件表，确认该表述适用的数据集与检索轮次，再决定是否纳入结论 [第 11 页]。`,
      refs: [{ page: 6, target: 'table' }, { page: 11, target: 'paragraph-0' }],
      engine: 'grounded',
    };
  }

  return null;
}

function localGroundedAnswer(doc, q, currentPage, selection, policy, hits) {
  const lang = getLang();

  if (!hits.length) {
    if (policy === 'source') {
      return {
        text: lang === 'en'
          ? `Not found in "${doc.fileName}". Under Source-only mode, Study Companion does not invent information outside the document. Try searching shorter keywords with ⌘K or inspect the active page.`
          : `在「${doc.fileName}」中未检索到支持该问题的直接依据。当前为「仅依据资料」模式，不补齐原文之外的信息；可用 ⌘K 搜索更短的关键词。`,
        refs: [],
        engine: 'grounded',
      };
    }
    const fallbackPage = doc.pages[currentPage - 1] || doc.pages[0];
    const snippet = fallbackPage?.paragraphs[0]?.slice(0, SNIPPET_MAX) || '';
    return {
      text: lang === 'en'
        ? `No exact keyword match for that phrasing was found across ${doc.pages.length} pages. Here is the context on [p. ${currentPage}] (${fallbackPage?.section || ''}): "${snippet}"`
        : `全文共 ${doc.pages.length} 页未直接匹配到该问法的关键词。当前 [第 ${currentPage} 页]（${fallbackPage?.section || ''}）原文要点：「${snippet}」`,
      refs: fallbackPage ? [{ page: fallbackPage.number, target: 'paragraph-0' }] : [],
      engine: 'grounded',
    };
  }

  const refs = [];
  const seenPages = new Set();
  for (const hit of hits) {
    if (!seenPages.has(hit.page)) {
      seenPages.add(hit.page);
      refs.push({ page: hit.page, target: hit.target });
    }
  }

  const topFindings = hits.slice(0, 3).map((hit) => {
    const clean = hit.text.length > SNIPPET_MAX ? `${hit.text.slice(0, SNIPPET_MAX)}…` : hit.text;
    const tagBadge = hit.tags?.exception
      ? (lang === 'en' ? ' (Condition/Exception)' : '（含条件/例外）')
      : hit.tags?.conclusion
        ? (lang === 'en' ? ' (Finding)' : '（结论）')
        : '';
    return lang === 'en'
      ? `• [p. ${hit.page}]${tagBadge} ${clean}`
      : `• [第 ${hit.page} 页]${tagBadge} ${clean}`;
  });

  const exHits = hits.filter((h) => h.tags?.exception);
  const caveatLine = exHits.length
    ? (lang === 'en'
      ? `\n\nCondition / exception note: see [p. ${exHits[0].page}] (${exHits[0].section}) before generalizing this claim.`
      : `\n\n条件与例外提示：引用前请核对 [第 ${exHits[0].page} 页]（${exHits[0].section}）的适用边界。`)
    : '';

  const intro = lang === 'en'
    ? `Hybrid RAG retrieval across ${doc.fileName} (${refs.length} matched page(s)):`
    : `混合检索（BM25 + 语义重排）在「${doc.fileName}」中命中 ${refs.length} 页原文依据：`;

  const note = policy === 'source'
    ? (lang === 'en' ? '\n\n(Source-only mode: strictly grounded in retrieved chunks; click citations to verify.)' : '\n\n（仅依据资料模式：严格摘自检索原文块，点击页码即可核对上下文。）')
    : '';

  return {
    text: `${intro}\n\n${topFindings.join('\n')}${caveatLine}${note}`,
    refs,
    engine: 'grounded',
  };
}

export function parsePageCitations(text, maxPage) {
  const matches = [...String(text || '').matchAll(/(?:\[?\s*p\.?\s*(\d{1,3})\s*\]?|第\s*(\d{1,3})\s*页)/gi)];
  const refs = [];
  const seen = new Set();
  for (const m of matches) {
    const n = Number(m[1] || m[2]);
    if (n >= 1 && n <= maxPage && !seen.has(n)) {
      seen.add(n);
      refs.push({ page: n, target: 'paragraph-0' });
    }
  }
  return refs;
}

export function buildProviderEndpoint(provider, baseUrl) {
  const raw = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (provider === 'anthropic') {
    if (!raw) return 'https://api.anthropic.com/v1/messages';
    if (/\/v\d+\/messages$/i.test(raw)) return raw;
    if (/\/v\d+$/i.test(raw)) return `${raw}/messages`;
    return `${raw}/v1/messages`;
  }
  if (!raw) return 'https://api.openai.com/v1/chat/completions';
  if (/\/chat\/completions$/i.test(raw)) return raw;
  if (/\/(?:v\d+(?:beta)?(?:\/openai)?|openai)$/i.test(raw)) return `${raw}/chat/completions`;
  return `${raw}/v1/chat/completions`;
}

async function consumeSseStream(res, extractParts, onChunk) {
  const reader = res.body?.getReader();
  if (!reader) return { text: '', reasoning: '' };
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let reasoningText = '';

  const processLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') return;
    try {
      const obj = JSON.parse(payload);
      const extracted = extractParts(obj);
      const content = typeof extracted === 'string' ? extracted : (extracted?.content || '');
      const reasoning = typeof extracted === 'string' ? '' : (extracted?.reasoning || '');
      if (reasoning) reasoningText += reasoning;
      if (content) fullText += content;
      if (content || reasoning) {
        onChunk?.(fullText, {
          reasoningText,
          isThinking: !fullText && Boolean(reasoningText),
        });
      }
    } catch {
      // ignore partial or non-JSON keepalive lines
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      processLine(rawLine);
    }
  }
  if (buffer.trim()) {
    processLine(buffer);
  }
  return { text: fullText, reasoning: reasoningText };
}

async function callLiveAi(aiSettings, doc, q, selection, currentPage, policy, hits, onChunk) {
  const current = doc.pages[currentPage - 1];
  const contextBlocks = [];
  if (current) {
    contextBlocks.push(`[Page ${current.number} · ${current.heading}]\n${current.paragraphs.join('\n')}`);
  }
  for (const h of hits) {
    if (h.page !== currentPage) {
      contextBlocks.push(`[Page ${h.page} · ${h.section}${h.tags?.exception ? ' · CONDITION/EXCEPTION' : ''}]\n${h.text}`);
    }
  }
  const policyRule = policy === 'source'
    ? 'Answer ONLY from the provided excerpts. If evidence is missing, explicitly state that the document does not cover it.'
    : policy === 'direct'
      ? 'Use the provided excerpts as anchor and clarify any extra domain background explicitly.'
      : 'Prioritize the provided excerpts with exact [p. X] citations; clearly distinguish document evidence from general background.';

  const langHint = getLang() === 'en'
    ? 'Reply directly in English with 3-5 concise bullet points (under 220 words), each citing [p. X]; skip preamble.'
    : '请直接用简洁中文输出 3-5 条要点（总字数控制在 250 字以内，专有名词保留英文），每条附 [p. X] 页码引用，避免铺垫。';
  const systemPrompt = [
    'You are Study Companion, an evidence-grounded reading assistant designed to prevent confident-sounding omissions in long documents.',
    policyRule,
    'Every claim MUST include an inline source anchor like [p. 6].',
    'Explicitly surface any conditions, exceptions, or missing evidence from the excerpts rather than hiding them in a smooth summary.',
    langHint,
  ].join(' ');

  const userContent = [
    `Document: ${doc.fileName} (${doc.pages.length} pages)`,
    selection ? `Selected passage (page ${currentPage}):\n"""${selection}"""` : '',
    `Hybrid RAG retrieved excerpts:\n${contextBlocks.join('\n\n')}`,
    `User question: ${q}`,
  ].filter(Boolean).join('\n\n');

  if (aiSettings.provider === 'anthropic') {
    const url = buildProviderEndpoint('anthropic', aiSettings.baseUrl);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': aiSettings.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: aiSettings.model || 'claude-3-5-sonnet-latest',
        max_tokens: LIVE_MAX_TOKENS,
        stream: true,
        system: systemPrompt,
        messages: [{ role: 'user', content: userContent }],
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    let answerText = '';
    if (contentType.includes('text/event-stream')) {
      const streamed = await consumeSseStream(
        res,
        (obj) => {
          if (obj?.type !== 'content_block_delta') return null;
          if (obj?.delta?.type === 'thinking_delta') return { reasoning: obj?.delta?.thinking || '' };
          return { content: obj?.delta?.text || '' };
        },
        onChunk,
      );
      answerText = streamed.text;
    } else {
      const data = await res.json();
      answerText = data?.content?.filter((c) => c.type !== 'thinking').map((c) => c.text).filter(Boolean).join('\n') || '';
    }
    if (!answerText.trim()) throw new Error('Empty AI response');
    const parsedRefs = parsePageCitations(answerText, doc.pages.length);
    const refs = parsedRefs.length ? parsedRefs : hits.slice(0, 3).map((h) => ({ page: h.page, target: h.target }));
    return { text: answerText.trim(), refs, engine: 'live' };
  }

  const url = buildProviderEndpoint('openai', aiSettings.baseUrl);
  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${aiSettings.apiKey}`,
  };
  const baseBody = {
    model: aiSettings.model || 'gpt-4o-mini',
    temperature: 0.2,
    max_tokens: LIVE_MAX_TOKENS,
    stream: true,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ],
  };
  const noThinkingBody = {
    ...baseBody,
    enable_thinking: false,
    thinking: { type: 'disabled' },
    reasoning_effort: 'low',
  };
  let res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(noThinkingBody),
  });
  if (res.status === 400 || res.status === 422) {
    await res.body?.cancel?.().catch(() => {});
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(baseBody),
    });
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const contentType = res.headers.get('content-type') || '';
  let answerText = '';
  if (contentType.includes('text/event-stream')) {
    const streamed = await consumeSseStream(
      res,
      (obj) => {
        const delta = obj?.choices?.[0]?.delta;
        if (!delta) return null;
        return {
          content: delta.content || '',
          reasoning: delta.reasoning_content || delta.reasoning || '',
        };
      },
      onChunk,
    );
    answerText = streamed.text;
  } else {
    const data = await res.json();
    answerText = data?.choices?.[0]?.message?.content || '';
  }
  if (!answerText.trim()) throw new Error('Empty AI response');
  const parsedRefs = parsePageCitations(answerText, doc.pages.length);
  const refs = parsedRefs.length ? parsedRefs : hits.slice(0, 3).map((h) => ({ page: h.page, target: h.target }));
  return { text: answerText.trim(), refs, engine: 'live' };
}

export async function answerQuestion({ doc, question, selection = '', currentPage = 1, policy = 'auto', aiSettings, onChunk = null }) {
  const q = String(question || '').trim();
  const lang = getLang();
  const hits = retrieveHybridPassages(doc, `${q} ${selection || ''}`, currentPage);

  const finalize = (result) => {
    const verification = buildVerificationReport({
      doc,
      query: q,
      answerText: result.text,
      hits,
      refs: result.refs,
      policy,
      lang,
    });
    return {
      ...result,
      hits: hits.map((h) => ({ page: h.page, target: h.target, section: h.section, scorePct: Math.round((h.hybridScore || 0.6) * 100), tags: h.tags })),
      verification,
    };
  };

  if (doc.id === SAMPLE_PAPER_ID) {
    const curated = curatedLongDocAnswer(doc, q, selection, policy);
    if (curated) return finalize(curated);
  }

  if (aiSettings && aiSettings.provider !== 'grounded' && aiSettings.apiKey?.trim()) {
    try {
      const liveRes = await callLiveAi(aiSettings, doc, q, selection, currentPage, policy, hits, onChunk);
      return finalize(liveRes);
    } catch (err) {
      const fallback = localGroundedAnswer(doc, q, currentPage, selection, policy, hits);
      const notice = lang === 'en'
        ? `[Live AI unavailable (${err.message}) — fell back to local hybrid RAG]\n\n`
        : `[实时 AI 请求失败（${err.message}），已自动平滑切换至本地混合 RAG 检索]\n\n`;
      return finalize({ ...fallback, text: notice + fallback.text });
    }
  }

  return finalize(localGroundedAnswer(doc, q, currentPage, selection, policy, hits));
}

export async function teachSection({ doc, section, aiSettings, onChunk = null }) {
  const lang = getLang();
  const pageObj = doc.pages[section.page - 1] || doc.pages[0];
  const nextObj = doc.pages[section.page] || null;
  const title = lang === 'en' ? section.titleEn : section.titleZh;
  const q = lang === 'en'
    ? `Teach me the section "${title}" (starting on page ${section.page}). Highlight key claims, settings, and what to verify.`
    : `请讲解章节「${title}」（从第 ${section.page} 页开始），列出核心观点、条件限制和需要核对的原文依据。`;

  const hits = retrieveHybridPassages(doc, `${title} ${section.objectiveZh || ''}`, section.page);

  if (aiSettings && aiSettings.provider !== 'grounded' && aiSettings.apiKey?.trim()) {
    try {
      const live = await callLiveAi(aiSettings, doc, q, '', section.page, 'auto', hits, onChunk);
      const verification = buildVerificationReport({ doc, query: q, answerText: live.text, hits, refs: live.refs, policy: 'auto', lang });
      return { question: q, ...live, verification };
    } catch {
      // fall through to grounded synthesis
    }
  }

  const excerpts = [pageObj, nextObj]
    .filter(Boolean)
    .flatMap((p) => p.paragraphs.slice(0, 2).map((txt) => ({ page: p.number, txt })));
  const summaryLines = excerpts.map((e) => (lang === 'en'
    ? `• [p. ${e.page}] ${e.txt}`
    : `• [第 ${e.page} 页] ${e.txt}`));
  const goalTip = section.objectiveZh && lang !== 'en' ? `\n\n本节学习目标：${section.objectiveZh}。` : '';

  const text = lang === 'en'
    ? `Section walkthrough — ${title} (p.${section.page}):\n\n${summaryLines.join('\n')}\n\nNext check: click the source chip below to verify the passage in context or ask a follow-up.`
    : `章节导读 — ${title}（第 ${section.page} 页）：\n\n${summaryLines.join('\n')}${goalTip}\n\n下一步：点击下方页码直接定位原文，或选中难点文字继续追问。`;

  const refs = [{ page: section.page, target: 'paragraph-0' }];
  const verification = buildVerificationReport({ doc, query: q, answerText: text, hits, refs, policy: 'auto', lang });

  return {
    question: q,
    text,
    refs,
    engine: doc.id === SAMPLE_PAPER_ID ? 'demo' : 'grounded',
    hits: hits.map((h) => ({ page: h.page, target: h.target, section: h.section, scorePct: Math.round((h.hybridScore || 0.6) * 100), tags: h.tags })),
    verification,
  };
}
