const KURDISH_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export interface ExtractedChapterFootnotes {
  definitions: Map<number, string>;
  cleanedContent: string;
  extractedCount: number;
}

export function normalizeDigitsToAscii(raw: string): string {
  return (raw || '')
    .replace(/[٠-٩]/g, (ch) => String(KURDISH_DIGITS.indexOf(ch)))
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGITS.indexOf(ch)));
}

export function parseFootnoteMarkerNumber(markerText: string): number | null {
  const digits = normalizeDigitsToAscii(markerText).replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isInteger(n) && n > 0 && n <= 9999 ? n : null;
}

function parseLedgerDefinitions(sourcesLedger?: string): Map<number, string> {
  const map = new Map<number, string>();
  if (!sourcesLedger?.trim()) return map;
  let seq = 1;
  for (const rawLine of sourcesLedger.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.length < 8) continue;
    const m = line.match(/^\[?([0-9٠-٩۰-۹]{1,4})\]?[.)\-–:\s]+(.+)$/);
    if (m) {
      const num = parseFootnoteMarkerNumber(m[1]);
      const body = m[2].trim();
      if (num && body.length >= 6 && !map.has(num)) {
        map.set(num, body);
      }
      continue;
    }
    const clean = line.replace(/^[-•*]\s*/, '').trim();
    if (clean.length >= 8 && !map.has(seq)) {
      map.set(seq, clean);
      seq += 1;
    }
  }
  return map;
}

const FOOTNOTE_HEADING_RX =
  /^\s*(?:#{1,4}\s*)?(?:پەراوێزەکانی\s+ئەم\s+بەشە|پەراوێزەکان|پەراوێز و سەرچاوەکان|سەرچاوە\s+بەکارهاتووەکان|لیستی\s+سەرچاوەکان|المصادر\s+والهوامش|Footnotes|References)\s*:?\s*$/i;

const FOOTNOTE_LINE_RX =
  /^\s*(?:\[([0-9٠-٩۰-۹]{1,4})\]|\(([0-9٠-٩۰-۹]{1,4})\)|([0-9٠-٩۰-۹]{1,4})[.)\-–])\s+(.+)$/;

export function extractChapterFootnoteDefinitions(
  content: string,
  sourcesLedger?: string
): ExtractedChapterFootnotes {
  const raw = content || '';
  const lines = raw.split('\n');
  const definitions = new Map<number, string>();
  const keptLines: string[] = [];

  let inFootnoteSection = false;
  let extractedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (FOOTNOTE_HEADING_RX.test(trimmed)) {
      inFootnoteSection = true;
      continue;
    }

    const fnMatch = trimmed.match(FOOTNOTE_LINE_RX);
    if (fnMatch) {
      const num = parseFootnoteMarkerNumber(fnMatch[1] || fnMatch[2] || fnMatch[3] || '');
      const body = (fnMatch[4] || '').trim();
      const isBracketedDef = Boolean(fnMatch[1]);
      const isTailLine = i >= Math.floor(lines.length * 0.55);

      if (num && body.length >= 6 && (inFootnoteSection || (isBracketedDef && isTailLine))) {
        definitions.set(num, body);
        extractedCount += 1;
        continue;
      }
    }

    if (inFootnoteSection && trimmed === '---') {
      continue;
    }
    if (inFootnoteSection && trimmed.startsWith('#')) {
      inFootnoteSection = false;
    }
    if (!inFootnoteSection) {
      keptLines.push(line);
    } else if (trimmed.length > 0 && !fnMatch) {
      // Continuation line of last extracted footnote or unexpected prose; attach if possible
      const lastKey = Array.from(definitions.keys()).pop();
      if (lastKey !== undefined && trimmed.length < 220) {
        definitions.set(lastKey, `${definitions.get(lastKey)} ${trimmed}`.trim());
      } else {
        inFootnoteSection = false;
        keptLines.push(line);
      }
    }
  }

  // Fill any missing numbers from sourcesLedger if applicable
  const ledgerMap = parseLedgerDefinitions(sourcesLedger);
  for (const [k, v] of ledgerMap.entries()) {
    if (!definitions.has(k)) definitions.set(k, v);
  }

  const cleanedContent =
    extractedCount > 0 ? keptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim() : raw;

  return {
    definitions,
    cleanedContent,
    extractedCount,
  };
}
