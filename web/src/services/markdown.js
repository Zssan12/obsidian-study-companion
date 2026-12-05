/* XSS-safe Markdown renderer preserving clickable [p. X] / [第 X 页] citations. */

import { esc } from '../ui/icons.js';

const CITE_RE = /(?:\[\s*p\.?\s*(\d{1,3})\s*\]|\[第\s*(\d{1,3})\s*页\])/gi;
const TABLE_SEP_CELL_RE = /^:?-{2,}:?$/;

function resolveMaxPages(docOrMaxPages) {
  if (typeof docOrMaxPages === 'number' && Number.isFinite(docOrMaxPages)) {
    return Math.max(0, Math.floor(docOrMaxPages));
  }
  return Math.max(0, docOrMaxPages?.pages?.length || 0);
}

function renderInline(rawText, maxPages) {
  const placeholders = [];
  const hold = (html) => {
    const idx = placeholders.length;
    placeholders.push(html);
    return `\u0000PH${idx}\u0000`;
  };

  // 1. Protect inline code spans first so citations/markdown inside `...` stay literal
  let text = String(rawText || '').replace(/`([^`\n]+)`/g, (_, code) => (
    hold(`<code class="md-code">${esc(code)}</code>`)
  ));

  // 2. Allow only http(s) links; unsafe schemes (javascript:, data:, etc.) stay escaped plain text
  text = text.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/gi, (_, label, url) => (
    hold(`<a class="md-link" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`)
  ));

  // 3. Protect inline page citations so bold/italic wrappers around [p. X] still work
  text = text.replace(CITE_RE, (full, p1, p2) => {
    const num = Number(p1 || p2);
    if (num >= 1 && (maxPages === 0 || num <= maxPages)) {
      return hold(`<button type="button" class="inline-cite" data-action="jump-page" data-page="${num}" data-target="paragraph-0">${esc(full)}</button>`);
    }
    return full;
  });

  // 4. Escape all remaining raw HTML characters before inserting inline formatting tags
  let html = esc(text);

  // 5. Apply inline emphasis (strong, strikethrough, em) on escaped text
  html = html.replace(/\*\*([^\s*](?:[^\n]*?[^\s*])?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/__([^\s_](?:[^\n]*?[^\s_])?)__/g, '<strong>$1</strong>');
  html = html.replace(/~~([^\s~](?:[^\n]*?[^\s~])?)~~/g, '<del>$1</del>');
  html = html.replace(/(?<!\*)\*([^\s*](?:[^\n]*?[^\s*])?)\*(?!\*)/g, '<em>$1</em>');
  html = html.replace(/(?<![\w])_([^\s_](?:[^\n]*?[^\s_])?)_(?![\w])/g, '<em>$1</em>');

  // 6. Restore protected tokens
  // eslint-disable-next-line no-control-regex
  return html.replace(/\u0000PH(\d+)\u0000/g, (_, idx) => placeholders[Number(idx)] ?? '');
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableSeparator(line) {
  if (!line || !line.includes('|')) return null;
  const cells = splitTableRow(line);
  if (!cells.length || !cells.every((c) => TABLE_SEP_CELL_RE.test(c))) return null;
  return cells.map((c) => {
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function isTableStart(lines, index) {
  if (index + 1 >= lines.length) return false;
  const headerLine = lines[index];
  const sepLine = lines[index + 1];
  if (!headerLine.includes('|')) return false;
  const aligns = parseTableSeparator(sepLine);
  if (!aligns) return false;
  const headerCells = splitTableRow(headerLine);
  return headerCells.length > 0;
}

function renderListItems(lines, startIndex, maxPages) {
  const firstMatch = /^(\s*)([-*+•]|\d+\.)\s+(.*)$/.exec(lines[startIndex]);
  const ordered = /\d+\./.test(firstMatch[2]);
  const baseIndent = firstMatch[1].length;
  const tag = ordered ? 'ol' : 'ul';
  const items = [];
  let i = startIndex;

  while (i < lines.length) {
    const m = /^(\s*)([-*+•]|\d+\.)\s+(.*)$/.exec(lines[i]);
    if (!m) break;
    const indent = m[1].length;
    const itemOrdered = /\d+\./.test(m[2]);
    if (indent < baseIndent || (indent === baseIndent && itemOrdered !== ordered)) break;

    if (indent > baseIndent) {
      if (items.length) {
        const sub = renderListItems(lines, i, maxPages);
        items[items.length - 1] += sub.html;
        i = sub.nextIndex;
        continue;
      }
      break;
    }

    const parts = [renderInline(m[3], maxPages)];
    i += 1;
    // Collect continuation lines belonging to the same list item
    while (i < lines.length) {
      const next = lines[i];
      if (!next.trim()) break;
      if (/^(\s*)([-*+•]|\d+\.)\s+/.test(next)) break;
      if (/^(#{1,6})\s+/.test(next) || /^>\s?/.test(next) || /^```/.test(next.trim())) break;
      if (isTableStart(lines, i)) break;
      parts.push(`<br>${renderInline(next.trim(), maxPages)}`);
      i += 1;
    }
    items.push(parts.join(''));
  }

  const html = `<${tag}>${items.map((item) => `<li>${item}</li>`).join('')}</${tag}>`;
  return { html, nextIndex: i };
}

function isBlockStarter(lines, i) {
  const line = lines[i];
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (/^```/.test(trimmed)) return true;
  if (/^(#{1,6})\s+/.test(line)) return true;
  if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) return true;
  if (/^>\s?/.test(line)) return true;
  if (/^(\s*)([-*+•]|\d+\.)\s+/.test(line)) return true;
  if (isTableStart(lines, i)) return true;
  return false;
}

export function formatAnswerHtml(text, docOrMaxPages = 0) {
  const raw = String(text || '').replace(/\r\n?/g, '\n');
  if (!raw.trim()) return '';
  const maxPages = resolveMaxPages(docOrMaxPages);
  const lines = raw.split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const lang = trimmed.slice(3).trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      const langAttr = lang ? ` data-lang="${esc(lang)}"` : '';
      out.push(`<pre class="md-pre"${langAttr}><code>${esc(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // Headings (# .. ######)
    const hMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (hMatch) {
      const level = Math.min(4, hMatch[1].length);
      const tag = `h${level + 1 <= 5 ? level + 1 : 5}`;
      out.push(`<${tag} class="md-heading md-h${hMatch[1].length}">${renderInline(hMatch[2].trim(), maxPages)}</${tag}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push('<hr class="md-hr">');
      i += 1;
      continue;
    }

    // GFM table
    if (isTableStart(lines, i)) {
      const headers = splitTableRow(lines[i]);
      const aligns = parseTableSeparator(lines[i + 1]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !/^(#{1,6})\s+|^```|^>\s?/.test(lines[i].trim())) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const colCount = Math.max(headers.length, aligns.length);
      const thHtml = Array.from({ length: colCount }, (_, cIdx) => {
        const align = aligns[cIdx] || 'left';
        return `<th style="text-align:${align}">${renderInline(headers[cIdx] || '', maxPages)}</th>`;
      }).join('');
      const bodyHtml = rows.map((row) => (
        `<tr>${Array.from({ length: colCount }, (_, cIdx) => {
          const align = aligns[cIdx] || 'left';
          return `<td style="text-align:${align}">${renderInline(row[cIdx] || '', maxPages)}</td>`;
        }).join('')}</tr>`
      )).join('');
      out.push(`<div class="md-table-wrap"><table class="md-table"><thead><tr>${thHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`);
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      const inner = formatAnswerHtml(quoteLines.join('\n'), maxPages);
      out.push(`<blockquote>${inner}</blockquote>`);
      continue;
    }

    // List (ordered or unordered)
    if (/^(\s*)([-*+•]|\d+\.)\s+/.test(line)) {
      const listRes = renderListItems(lines, i, maxPages);
      out.push(listRes.html);
      i = listRes.nextIndex;
      continue;
    }

    // Paragraph (coalesce consecutive non-block lines)
    const paraLines = [];
    while (i < lines.length && lines[i].trim() && !isBlockStarter(lines, i)) {
      paraLines.push(lines[i]);
      i += 1;
    }
    if (paraLines.length) {
      out.push(`<p>${paraLines.map((l) => renderInline(l, maxPages)).join('<br>')}</p>`);
    }
  }

  return out.join('');
}

export function stripMarkdownPreview(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/\|/g, ' ')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
