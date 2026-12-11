export interface ImportedReferenceEntry {
  key: string;
  rawType: string;
  title: string;
  authors: string;
  year: string;
  venue: string;
  doi?: string;
  url?: string;
  formattedAcademicLine: string;
}

export interface BibRisImportResult {
  format: 'bibtex' | 'ris' | 'unknown';
  entries: ImportedReferenceEntry[];
  mergedCustomSourcesBlock: string;
}

function cleanBibValue(raw: string): string {
  return raw
    .replace(/\r\n/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[{}]/g, '')
    .trim();
}

function formatAuthorsList(authorsList: string[]): string {
  const cleaned = authorsList
    .map((a) => a.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (cleaned.length === 0) return 'نووسەری نادیار';
  if (cleaned.length <= 3) return cleaned.join('؛ ');
  return `${cleaned.slice(0, 3).join('؛ ')} و ئەوانی تر`;
}

function formatAcademicLine(entry: Omit<ImportedReferenceEntry, 'formattedAcademicLine'>): string {
  const parts: string[] = [];
  const authorPart = entry.authors || 'نووسەری نادیار';
  const yearPart = entry.year ? `(${entry.year})` : '(ب.س)';
  parts.push(`${authorPart} ${yearPart}.`);
  if (entry.title) parts.push(`${entry.title}.`);
  if (entry.venue) parts.push(`${entry.venue}.`);
  if (entry.doi) parts.push(`DOI: ${entry.doi}`);
  else if (entry.url) parts.push(entry.url);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function parseBibFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let i = 0;
  const len = body.length;

  while (i < len) {
    while (i < len && /[\s,]/.test(body[i])) i++;
    if (i >= len) break;

    const eqIdx = body.indexOf('=', i);
    if (eqIdx === -1) break;
    const fieldName = body.slice(i, eqIdx).trim().toLowerCase();
    i = eqIdx + 1;
    while (i < len && /\s/.test(body[i])) i++;
    if (i >= len) break;

    let rawVal = '';
    const ch = body[i];
    if (ch === '{') {
      let depth = 0;
      const start = i + 1;
      while (i < len) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}') {
          depth--;
          if (depth === 0) {
            rawVal = body.slice(start, i);
            i++;
            break;
          }
        }
        i++;
      }
      if (depth > 0) rawVal = body.slice(start);
    } else if (ch === '"') {
      i++;
      const start = i;
      while (i < len && !(body[i] === '"' && body[i - 1] !== '\\')) i++;
      rawVal = body.slice(start, i);
      if (body[i] === '"') i++;
    } else {
      const start = i;
      while (i < len && body[i] !== ',' && body[i] !== '\n') i++;
      rawVal = body.slice(start, i);
    }

    if (fieldName) {
      fields[fieldName] = cleanBibValue(rawVal);
    }
  }

  return fields;
}

export function parseBibTeXEntries(raw: string): ImportedReferenceEntry[] {
  const text = (raw || '').trim();
  if (!text) return [];
  const entries: ImportedReferenceEntry[] = [];
  let idx = 0;

  while (idx < text.length) {
    const atIdx = text.indexOf('@', idx);
    if (atIdx === -1) break;

    const openBrace = text.indexOf('{', atIdx);
    const openParen = text.indexOf('(', atIdx);
    let openIdx = -1;
    let closeChar = '}';
    if (openBrace !== -1 && (openParen === -1 || openBrace < openParen)) {
      openIdx = openBrace;
      closeChar = '}';
    } else if (openParen !== -1) {
      openIdx = openParen;
      closeChar = ')';
    }
    if (openIdx === -1) break;

    const rawType = text.slice(atIdx + 1, openIdx).trim().toLowerCase();
    if (!rawType || rawType === 'comment' || rawType === 'preamble' || rawType === 'string') {
      idx = openIdx + 1;
      continue;
    }

    const openChar = text[openIdx];
    let depth = 0;
    let cursor = openIdx;
    while (cursor < text.length) {
      if (text[cursor] === openChar) depth++;
      else if (text[cursor] === closeChar) {
        depth--;
        if (depth === 0) break;
      }
      cursor++;
    }

    const block = text.slice(openIdx + 1, cursor);
    idx = cursor + 1;

    const firstComma = block.indexOf(',');
    if (firstComma === -1) continue;
    const key = block.slice(0, firstComma).trim();
    const fields = parseBibFields(block.slice(firstComma + 1));

    const authorsRaw = fields['author'] || fields['editor'] || '';
    const authors = formatAuthorsList(authorsRaw.split(/\s+and\s+/i));
    const title = fields['title'] || fields['booktitle'] || '';
    const yearMatch = (fields['year'] || fields['date'] || '').match(/\d{4}/);
    const year = yearMatch ? yearMatch[0] : '';
    const venueParts = [
      fields['journal'] || fields['booktitle'] || fields['publisher'] || fields['school'] || fields['institution'] || '',
      fields['volume'] ? `Vol. ${fields['volume']}` : '',
      fields['pages'] ? `pp. ${fields['pages']}` : ''
    ].filter(Boolean);
    const venue = venueParts.join('، ');
    const doi = fields['doi'] || undefined;
    const url = fields['url'] || undefined;

    if (!title && !authorsRaw) continue;
    const base = { key: key || `bib_${entries.length + 1}`, rawType, title, authors, year, venue, doi, url };
    entries.push({ ...base, formattedAcademicLine: formatAcademicLine(base) });
  }

  return entries;
}

export function parseRisEntries(raw: string): ImportedReferenceEntry[] {
  const lines = (raw || '').replace(/\r\n/g, '\n').split('\n');
  const entries: ImportedReferenceEntry[] = [];

  let current: {
    rawType: string;
    authors: string[];
    title: string;
    venue: string;
    year: string;
    doi?: string;
    url?: string;
    key?: string;
  } | null = null;
  let lastTag = '';

  const flushCurrent = () => {
    if (!current) return;
    if (!current.title && current.authors.length === 0) {
      current = null;
      return;
    }
    const base = {
      key: current.key || `ris_${entries.length + 1}`,
      rawType: current.rawType || 'JOUR',
      title: current.title.trim(),
      authors: formatAuthorsList(current.authors),
      year: current.year,
      venue: current.venue.trim(),
      doi: current.doi,
      url: current.url
    };
    entries.push({ ...base, formattedAcademicLine: formatAcademicLine(base) });
    current = null;
    lastTag = '';
  };

  for (const line of lines) {
    const tagMatch = line.match(/^([A-Z0-9]{2})\s*-\s*(.*)$/);
    if (tagMatch) {
      const tag = tagMatch[1];
      const val = tagMatch[2].trim();
      lastTag = tag;

      if (tag === 'TY') {
        flushCurrent();
        current = { rawType: val || 'JOUR', authors: [], title: '', venue: '', year: '' };
        continue;
      }
      if (tag === 'ER') {
        flushCurrent();
        continue;
      }
      if (!current) {
        current = { rawType: 'JOUR', authors: [], title: '', venue: '', year: '' };
      }

      if (tag === 'AU' || tag === 'A1' || tag === 'A2') {
        if (val) current.authors.push(val);
      } else if (tag === 'TI' || tag === 'T1' || tag === 'CT') {
        if (!current.title) current.title = val;
      } else if (tag === 'JO' || tag === 'JF' || tag === 'T2' || tag === 'JA' || tag === 'PB') {
        if (!current.venue && val) current.venue = val;
      } else if (tag === 'PY' || tag === 'Y1' || tag === 'DA') {
        const y = val.match(/\d{4}/);
        if (y && !current.year) current.year = y[0];
      } else if (tag === 'DO') {
        if (val && !current.doi) current.doi = val;
      } else if (tag === 'UR' || tag === 'L1') {
        if (val && !current.url) current.url = val;
      } else if (tag === 'ID' || tag === 'AN') {
        if (val && !current.key) current.key = val;
      }
    } else if (current && line.trim() && (lastTag === 'TI' || lastTag === 'T1')) {
      current.title = `${current.title} ${line.trim()}`.trim();
    }
  }

  flushCurrent();
  return entries;
}

export function mergeCustomSourcesLines(existing: string, incomingBlock: string): string {
  const existingLines = (existing || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const incomingLines = (incomingBlock || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const seen = new Set(existingLines.map((l) => l.toLowerCase()));
  const merged = [...existingLines];
  for (const line of incomingLines) {
    const key = line.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(line);
    }
  }
  return merged.join('\n');
}

export function importBibOrRisText(raw: string, fileName = ''): BibRisImportResult {
  const lower = fileName.toLowerCase();
  const trimmed = (raw || '').trim();
  if (!trimmed) return { format: 'unknown', entries: [], mergedCustomSourcesBlock: '' };

  const looksRis = lower.endsWith('.ris') || /^TY\s*-\s*/m.test(trimmed);
  const looksBib = lower.endsWith('.bib') || /@[a-zA-Z]+\s*[{(]/.test(trimmed);

  let format: 'bibtex' | 'ris' | 'unknown' = 'unknown';
  let entries: ImportedReferenceEntry[] = [];

  if (looksRis && !looksBib) {
    format = 'ris';
    entries = parseRisEntries(trimmed);
  } else if (looksBib) {
    format = 'bibtex';
    entries = parseBibTeXEntries(trimmed);
  } else {
    const bib = parseBibTeXEntries(trimmed);
    const ris = bib.length === 0 ? parseRisEntries(trimmed) : [];
    if (bib.length > 0) {
      format = 'bibtex';
      entries = bib;
    } else if (ris.length > 0) {
      format = 'ris';
      entries = ris;
    }
  }

  const mergedCustomSourcesBlock = entries.map((e) => e.formattedAcademicLine).join('\n');
  return { format, entries, mergedCustomSourcesBlock };
}
