/* Local PDF.js ingestion + Markdown parser. Zero network calls or server required. */

let pdfjsPromise = null;
const livePdfDocs = new Map();

// source: local interactive reader pagination chunk ceiling for Markdown sections
const MD_SECTION_SPLIT_CHARS = 1800;
// source: UI preview limit for extracted claim card summaries
const CLAIM_SUMMARY_MAX = 170;
// source: heuristic minimum length for an extracted PDF heading line
const MIN_HEADING_LEN = 4;
// source: heuristic maximum length for an extracted PDF heading line
const MAX_HEADING_LEN = 88;
// source: measured PDF.js intra-paragraph line gap (~20pt) vs inter-paragraph gap (~39pt)
const LINE_PARAGRAPH_GAP = 22;
// source: measured PDF.js line-height multiplier (2.0x) to avoid splitting wrapped lines mid-sentence
const LINE_HEIGHT_PARAGRAPH_MULT = 2.0;
// source: maximum dynamic findings cards extracted per uploaded document
const MAX_EXTRACTED_CLAIMS = 6;

async function getPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../../vendor/pdfjs/pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = './vendor/pdfjs/pdf.worker.min.mjs';
      return lib;
    });
  }
  return pdfjsPromise;
}

function groupTextItemsIntoLines(items) {
  const rows = [];
  for (const item of items) {
    const str = String(item.str || '');
    if (!str.trim()) continue;
    const y = Math.round(item.transform?.[5] ?? 0);
    const x = item.transform?.[4] ?? 0;
    const height = Math.abs(item.height || item.transform?.[0] || 10);
    let row = rows.find((r) => Math.abs(r.y - y) <= Math.max(3, height * 0.45));
    if (!row) {
      row = { y, height, parts: [] };
      rows.push(row);
    }
    row.parts.push({ x, str });
    row.height = Math.max(row.height, height);
  }
  rows.sort((a, b) => b.y - a.y);
  return rows.map((row) => {
    row.parts.sort((a, b) => a.x - b.x);
    return {
      y: row.y,
      height: row.height,
      text: row.parts.map((p) => p.str).join(' ').replace(/\s+/g, ' ').trim(),
    };
  }).filter((r) => r.text);
}

function splitLinesIntoParagraphs(lines) {
  if (!lines.length) return [];
  const paras = [];
  let buf = [];
  let prevY = lines[0].y;
  for (const line of lines) {
    const gap = prevY - line.y;
    if (buf.length && gap > Math.max(LINE_PARAGRAPH_GAP, line.height * LINE_HEIGHT_PARAGRAPH_MULT)) {
      paras.push(buf.join(' '));
      buf = [];
    }
    buf.push(line.text);
    prevY = line.y;
  }
  if (buf.length) paras.push(buf.join(' '));
  return paras;
}

function detectPageHeading(lines, pageNum) {
  const candidates = lines.slice(0, 6);
  const numbered = candidates.find((l) => /^(\d+(?:\.\d+)*\.?\s+[A-Z\u4e00-\u9fa5]|Abstract|Introduction|Method|Experiment|Result|Discussion|Limitation|Conclusion|Appendix|Reference)/i.test(l.text)
    && l.text.length >= MIN_HEADING_LEN && l.text.length <= MAX_HEADING_LEN);
  if (numbered) return numbered.text;
  const maxHeight = Math.max(...candidates.map((l) => l.height), 0);
  const prominent = candidates.find((l) => l.height >= maxHeight * 0.95 && l.text.length >= MIN_HEADING_LEN && l.text.length <= MAX_HEADING_LEN);
  return prominent ? prominent.text : `Page ${pageNum}`;
}

function extractDynamicClaims(pages) {
  const claims = [];
  const quantPattern = /(\d+(?:\.\d+)?%|\b\d+\s+(?:participants|documents|samples|examples|rounds|pages)\b|p\s*[<≤=]\s*0\.\d+|significant|limitation|compare|baseline|however|cannot)/i;
  for (const page of pages) {
    for (let i = 0; i < page.paragraphs.length; i++) {
      const p = page.paragraphs[i];
      if (p.length < 40) continue;
      if (quantPattern.test(p) || (claims.length < 2 && i === 0)) {
        const firstSentence = p.split(/(?<=[.!?。！？])\s+/)[0] || p;
        claims.push({
          id: `claim-p${page.number}-${i}`,
          labelZh: page.section || `第 ${page.number} 页`,
          labelEn: page.section || `Page ${page.number}`,
          titleZh: firstSentence.slice(0, 95) + (firstSentence.length > 95 ? '…' : ''),
          titleEn: firstSentence.slice(0, 95) + (firstSentence.length > 95 ? '…' : ''),
          summaryZh: p.slice(0, CLAIM_SUMMARY_MAX) + (p.length > CLAIM_SUMMARY_MAX ? '…' : ''),
          summaryEn: p.slice(0, CLAIM_SUMMARY_MAX) + (p.length > CLAIM_SUMMARY_MAX ? '…' : ''),
          page: page.number,
          target: `paragraph-${i}`,
          section: page.section || page.heading,
          metric: `p.${String(page.number).padStart(2, '0')}`,
          unitZh: '',
          unitEn: '',
        });
        break;
      }
    }
    if (claims.length >= MAX_EXTRACTED_CLAIMS) break;
  }
  return claims;
}

export function buildOutlineFromPages(pages, existingOutline = []) {
  if (existingOutline.length) return existingOutline;
  const seen = new Set();
  const sections = [];
  for (const p of pages) {
    const title = (p.heading || p.section || `Page ${p.number}`).trim();
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    sections.push({
      key: `sec-${p.number}`,
      titleZh: title,
      titleEn: title,
      page: p.number,
      objectiveZh: p.paragraphs[0]?.slice(0, 80) || '',
    });
  }
  if (!sections.length && pages.length) {
    sections.push({ key: 'sec-1', titleZh: pages[0].heading || 'Page 1', titleEn: pages[0].heading || 'Page 1', page: 1, objectiveZh: '' });
  }
  return sections;
}

export async function parsePdfFile(file) {
  const buffer = await file.arrayBuffer();
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  const pdfDoc = await loadingTask.promise;
  const pages = [];
  for (let n = 1; n <= pdfDoc.numPages; n++) {
    const page = await pdfDoc.getPage(n);
    const baseViewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const lines = groupTextItemsIntoLines(textContent.items || []);
    const paragraphs = splitLinesIntoParagraphs(lines);
    const heading = detectPageHeading(lines, n);
    const section = lines[1] && lines[1].text.length <= MAX_HEADING_LEN && lines[1].text !== heading
      ? lines[1].text
      : `Page ${n}`;
    pages.push({
      number: n,
      heading,
      section,
      paragraphs: paragraphs.length ? paragraphs : ['[This page contains no extractable text layer — visual PDF canvas is shown above.]'],
      keywords: '',
      emptyText: paragraphs.length === 0,
      pdfWidth: baseViewport.width,
      pdfHeight: baseViewport.height,
    });
  }

  let outlineSections = [];
  try {
    const outline = await pdfDoc.getOutline();
    if (Array.isArray(outline) && outline.length) {
      for (let i = 0; i < outline.length; i++) {
        const item = outline[i];
        let pageNum = 1;
        try {
          if (item.dest) {
            const dest = typeof item.dest === 'string' ? await pdfDoc.getDestination(item.dest) : item.dest;
            if (Array.isArray(dest) && dest[0]) {
              const idx = await pdfDoc.getPageIndex(dest[0]);
              pageNum = idx + 1;
            }
          }
        } catch {
          pageNum = 1;
        }
        outlineSections.push({
          key: `outline-${i}`,
          titleZh: item.title || `Section ${i + 1}`,
          titleEn: item.title || `Section ${i + 1}`,
          page: pageNum,
          objectiveZh: '',
        });
      }
    }
  } catch {
    // fallback to heading extraction
  }

  const id = `pdf-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  livePdfDocs.set(id, pdfDoc);
  const title = file.name.replace(/\.pdf$/i, '');
  const sections = buildOutlineFromPages(pages, outlineSections);
  const claims = extractDynamicClaims(pages);

  return {
    id,
    kind: 'uploaded-pdf',
    fileName: file.name,
    title,
    ext: '.pdf',
    pageCount: pdfDoc.numPages,
    subtitleZh: `真实 PDF · ${pdfDoc.numPages} 页 · 本地 PDF.js 解析`,
    subtitleEn: `Uploaded PDF · ${pdfDoc.numPages} pages · Real PDF.js text`,
    defaultGoalZh: `理清「${title}」的核心方法、实验依据与局限`,
    defaultGoalEn: `Understand key claims, evidence, and limits in ${title}`,
    pages,
    sections,
    claims,
    conditions: [],
    terms: {},
    hasLivePdf: true,
  };
}

export function hasLivePdfCanvas(docId) {
  return livePdfDocs.has(docId);
}

// source: 沿用 renderPdfPageToContainer 默认渲染宽度与缩放上下限
export function computePdfDisplayDimensions(baseWidth, baseHeight, targetWidth = 760) {
  const safeBaseW = Math.max(1, Number(baseWidth) || 612);
  const safeBaseH = Math.max(1, Number(baseHeight) || 792);
  const scale = Math.max(0.75, Math.min(2.2, targetWidth / safeBaseW));
  return {
    scale,
    width: Math.floor(safeBaseW * scale),
    height: Math.floor(safeBaseH * scale),
  };
}

export async function renderPdfPageToContainer(docId, pageNum, canvasEl, textLayerEl, targetWidth = 760) {
  const pdfDoc = livePdfDocs.get(docId);
  if (!pdfDoc || !canvasEl || !textLayerEl) return false;
  const page = await pdfDoc.getPage(pageNum);
  const baseViewport = page.getViewport({ scale: 1 });
  const { scale } = computePdfDisplayDimensions(baseViewport.width, baseViewport.height, targetWidth);
  const viewport = page.getViewport({ scale });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvasEl.width = Math.floor(viewport.width * dpr);
  canvasEl.height = Math.floor(viewport.height * dpr);
  canvasEl.style.width = `${Math.floor(viewport.width)}px`;
  canvasEl.style.height = `${Math.floor(viewport.height)}px`;

  const ctx = canvasEl.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  await page.render({ canvasContext: ctx, viewport }).promise;

  textLayerEl.replaceChildren();
  textLayerEl.style.width = `${Math.floor(viewport.width)}px`;
  textLayerEl.style.height = `${Math.floor(viewport.height)}px`;
  textLayerEl.style.setProperty('--scale-factor', String(scale));
  const pdfjs = await getPdfJs();
  const textContent = await page.getTextContent();
  const layer = new pdfjs.TextLayer({
    textContentSource: textContent,
    container: textLayerEl,
    viewport,
  });
  await layer.render();
  return true;
}

export function parseMarkdownDocument(fileName, rawContent, customId = null) {
  const lines = String(rawContent || '').replace(/\r\n/g, '\n').split('\n');
  const titleMatch = lines.find((l) => /^#\s+/.test(l));
  const docTitle = titleMatch ? titleMatch.replace(/^#\s+/, '').trim() : fileName.replace(/\.(md|markdown|txt)$/i, '');

  const chunks = [];
  let current = { heading: docTitle, section: 'Overview', paragraphs: [] };
  let paraBuf = [];
  const flushPara = () => {
    const text = paraBuf.join(' ').trim();
    if (text) current.paragraphs.push(text);
    paraBuf = [];
  };

  for (const line of lines) {
    const hMatch = /^(#{1,3})\s+(.+)/.exec(line);
    if (hMatch) {
      flushPara();
      const level = hMatch[1].length;
      const headingText = hMatch[2].trim();
      if (level === 1 && !current.paragraphs.length && chunks.length === 0) {
        current.heading = headingText;
      } else {
        if (current.paragraphs.length) chunks.push(current);
        current = { heading: headingText, section: `Section ${chunks.length + 1}`, paragraphs: [] };
      }
      continue;
    }
    if (!line.trim()) {
      flushPara();
      if (current.paragraphs.join(' ').length > MD_SECTION_SPLIT_CHARS) {
        chunks.push(current);
        current = { heading: current.heading, section: `${current.section} (cont.)`, paragraphs: [] };
      }
      continue;
    }
    paraBuf.push(line.replace(/^[-*]\s+/, '• ').trim());
  }
  flushPara();
  if (current.paragraphs.length || !chunks.length) chunks.push(current);

  const pages = chunks.map((c, idx) => ({
    number: idx + 1,
    heading: c.heading,
    section: c.section,
    paragraphs: c.paragraphs.length ? c.paragraphs : ['(Empty section)'],
    keywords: '',
  }));

  const id = customId || `md-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
  const extMatch = /\.[a-z0-9]+$/i.exec(fileName);
  const ext = extMatch ? extMatch[0] : '.md';
  return {
    id,
    kind: 'markdown',
    fileName,
    title: docTitle,
    ext,
    pageCount: pages.length,
    subtitleZh: `Markdown 文档 · ${pages.length} 节 · 可溯源阅读`,
    subtitleEn: `Markdown document · ${pages.length} sections · Traceable reader`,
    defaultGoalZh: `梳理「${docTitle}」的关键要点与边界条件`,
    defaultGoalEn: `Extract key takeaways and conditions from ${docTitle}`,
    pages,
    sections: buildOutlineFromPages(pages),
    claims: extractDynamicClaims(pages),
    conditions: [],
    terms: {},
    rawMarkdown: rawContent,
  };
}
