export type ExportMarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'blockquote'; lines: string[] }
  | { kind: 'unordered-list'; items: string[] }
  | { kind: 'ordered-list'; items: Array<{ marker: string; text: string }> }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'codeblock'; lang: string; code: string }
  | { kind: 'hr' };

export type ExportInlineToken =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'bold-italic'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'sup'; text: string }
  | { kind: 'link'; label: string; url: string };

const TABLE_SEP_RX = /^\|[\s\-:|]+\|$/;
const HR_RX = /^(?:---|\*\*\*|___)\s*$/;
const UL_RX = /^[-*•]\s+(.+)$/;
const OL_RX = /^([0-9٠-٩۰-۹]+[.)])\s+(.+)$/;
const FOOTNOTE_LINE_RX = /^(?:\[[0-9٠-٩۰-۹]{1,3}\]|\([0-9٠-٩۰-۹]{1,3}\))\s+/;

export function escapeExportHtml(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function stripExportHtmlWrapperTags(value: string): string {
  return (value || '').replace(/<\/?bdi(?:\s+[^>]*)?>/gi, '');
}

function isBlockStart(lines: string[], idx: number): boolean {
  const t = lines[idx]?.trim() || '';
  if (!t) return true;
  if (/^```/.test(t) || /^#{1,4}\s+/.test(t) || HR_RX.test(t)) return true;
  if (t.startsWith('>') || UL_RX.test(t) || OL_RX.test(t) || FOOTNOTE_LINE_RX.test(t)) return true;
  if (t.startsWith('|') && t.endsWith('|') && idx + 1 < lines.length && TABLE_SEP_RX.test(lines[idx + 1].trim())) {
    return true;
  }
  return false;
}

export function parseMarkdownBlocks(raw: string): ExportMarkdownBlock[] {
  const lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: ExportMarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim().startsWith('```')) i += 1;
      blocks.push({ kind: 'codeblock', lang, code: codeLines.join('\n') });
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < lines.length && TABLE_SEP_RX.test(lines[i + 1].trim())) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      const rawRows = tableLines
        .filter((row, idx) => idx !== 1 && !TABLE_SEP_RX.test(row))
        .map((row) => row.slice(1, -1).split('|').map((cell) => cell.trim()));
      if (rawRows.length >= 2) {
        const colCount = Math.max(...rawRows.map((r) => r.length));
        const normalizedRows = rawRows.map((r) =>
          Array.from({ length: colCount }, (_, colIdx) => r[colIdx] ?? '')
        );
        blocks.push({ kind: 'table', rows: normalizedRows });
      }
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1].length)) as 1 | 2 | 3 | 4;
      blocks.push({ kind: 'heading', level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    if (HR_RX.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, '').trim());
        i += 1;
      }
      blocks.push({ kind: 'blockquote', lines: quoteLines.filter(Boolean) });
      continue;
    }

    if (UL_RX.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && UL_RX.test(lines[i].trim())) {
        const m = lines[i].trim().match(UL_RX);
        if (m) items.push(m[1].trim());
        i += 1;
      }
      blocks.push({ kind: 'unordered-list', items });
      continue;
    }

    if (OL_RX.test(trimmed)) {
      const items: Array<{ marker: string; text: string }> = [];
      while (i < lines.length && OL_RX.test(lines[i].trim())) {
        const m = lines[i].trim().match(OL_RX);
        if (m) items.push({ marker: m[1], text: m[2].trim() });
        i += 1;
      }
      blocks.push({ kind: 'ordered-list', items });
      continue;
    }

    if (FOOTNOTE_LINE_RX.test(trimmed)) {
      blocks.push({ kind: 'paragraph', text: trimmed });
      i += 1;
      continue;
    }

    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}

const INLINE_RX =
  /`([^`\n]+)`|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|<sup>(.*?)<\/sup>|\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|\^\(([0-9٠-٩۰-۹]{1,3})\)|\[([0-9٠-٩۰-۹]{1,3})\]|\)([0-9٠-٩۰-۹]{1,3})(?=[\s.,،؛:!؟«»\n]|$)/gi;

export function parseMarkdownInline(rawText: string): ExportInlineToken[] {
  const clean = stripExportHtmlWrapperTags(rawText);
  if (!clean) return [];

  const tokens: ExportInlineToken[] = [];
  let lastIndex = 0;
  INLINE_RX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = INLINE_RX.exec(clean)) !== null) {
    const start = match.index;
    const isLeadingFootnote = Boolean(match[10]) && start === 0 && FOOTNOTE_LINE_RX.test(clean);
    if (isLeadingFootnote) continue;

    if (start > lastIndex) {
      tokens.push({ kind: 'text', text: clean.slice(lastIndex, start) });
    }

    if (match[1] !== undefined) {
      tokens.push({ kind: 'code', text: match[1] });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      tokens.push({ kind: 'link', label: match[2], url: match[3] });
    } else if (match[4] !== undefined) {
      tokens.push({ kind: 'sup', text: stripExportHtmlWrapperTags(match[4]) });
    } else if (match[5] !== undefined) {
      tokens.push({ kind: 'bold-italic', text: match[5] });
    } else if (match[6] !== undefined || match[7] !== undefined) {
      tokens.push({ kind: 'bold', text: match[6] ?? match[7] });
    } else if (match[8] !== undefined) {
      tokens.push({ kind: 'italic', text: match[8] });
    } else if (match[9] !== undefined) {
      tokens.push({ kind: 'sup', text: `(${match[9]})` });
    } else if (match[10] !== undefined) {
      tokens.push({ kind: 'sup', text: `[${match[10]}]` });
    } else if (match[11] !== undefined) {
      tokens.push({ kind: 'text', text: ')' });
      tokens.push({ kind: 'sup', text: match[11] });
    }

    lastIndex = start + match[0].length;
  }

  if (lastIndex < clean.length) {
    tokens.push({ kind: 'text', text: clean.slice(lastIndex) });
  }
  return tokens;
}

export function renderInlineHtml(rawText: string): string {
  return parseMarkdownInline(rawText)
    .map((tok) => {
      switch (tok.kind) {
        case 'bold':
          return `<strong>${escapeExportHtml(tok.text)}</strong>`;
        case 'italic':
          return `<em>${escapeExportHtml(tok.text)}</em>`;
        case 'bold-italic':
          return `<strong><em>${escapeExportHtml(tok.text)}</em></strong>`;
        case 'code':
          return `<code class="inline-code">${escapeExportHtml(tok.text)}</code>`;
        case 'sup':
          return `<sup class="fn-sup">${escapeExportHtml(tok.text)}</sup>`;
        case 'link':
          return `<a href="${escapeExportHtml(tok.url)}" target="_blank" rel="noopener noreferrer">${escapeExportHtml(tok.label)}</a>`;
        default:
          return escapeExportHtml(tok.text);
      }
    })
    .join('');
}

export function renderMarkdownToPrintableHtml(raw: string): string {
  const blocks = parseMarkdownBlocks(raw);
  return blocks
    .map((block) => {
      switch (block.kind) {
        case 'heading': {
          const tag = block.level <= 2 ? 'h3' : block.level === 3 ? 'h4' : 'h5';
          return `<${tag} class="md-h md-h${block.level}">${renderInlineHtml(block.text)}</${tag}>`;
        }
        case 'hr':
          return '<hr class="md-hr" />';
        case 'codeblock':
          return `<pre class="md-pre" dir="ltr"><code>${escapeExportHtml(block.code)}</code></pre>`;
        case 'blockquote':
          return `<blockquote class="md-quote">${block.lines.map((l) => `<p>${renderInlineHtml(l)}</p>`).join('')}</blockquote>`;
        case 'unordered-list':
          return `<ul class="md-ul">${block.items.map((item) => `<li>${renderInlineHtml(item)}</li>`).join('')}</ul>`;
        case 'ordered-list':
          return `<ol class="md-ol">${block.items.map((item) => `<li><span class="ol-marker">${escapeExportHtml(item.marker)}</span> ${renderInlineHtml(item.text)}</li>`).join('')}</ol>`;
        case 'table': {
          const [header, ...bodyRows] = block.rows;
          const thead = `<thead><tr>${header.map((c) => `<th>${renderInlineHtml(c)}</th>`).join('')}</tr></thead>`;
          const tbody = `<tbody>${bodyRows.map((r) => `<tr>${r.map((c) => `<td>${renderInlineHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
          return `<table class="md-table">${thead}${tbody}</table>`;
        }
        default:
          return `<p class="md-p">${renderInlineHtml(block.text)}</p>`;
      }
    })
    .join('\n');
}
