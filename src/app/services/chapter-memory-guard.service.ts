import { Injectable } from '@angular/core';

export interface ChapterMemoryPartInput {
  id: number;
  title: string;
  summary?: string;
  content?: string;
  lastFootnoteNum?: number;
  sourcesLedger?: string;
}

export interface ChapterMemorySnapshot {
  summary: string;
  keyClaims: string[];
  stabilizedTerms: string[];
  lastFootnoteNum: number;
  sourcesLedger: string;
}

export interface InterChapterContext {
  memoryLines: string[];
  lastFootnoteNum: number;
  cumulativeSourcesLedger: string;
  lockedTerminology: string[];
}

export interface RewriteGuardResult {
  accepted: boolean;
  finalText: string;
  warning?: string;
  mismatches: string[];
}

const KURDISH_STOPWORDS = new Set([
  'لەسەر', 'دەبێت', 'هەروەها', 'بەڵام', 'لەبەر', 'ئەوەی', 'تەنها', 'بەپێی', 'لەناو', 'دەکرێت',
  'بەشێوەیەکی', 'ئەنجام', 'پێویستە', 'دەتوانرێت', 'لەگەڵ', 'بەکارهێنان', 'شێواز', 'تایبەت', 'هەموو', 'ئەمانە',
  'ئەمە', 'ئەوە', 'ئەوانە', 'هەروەک', 'بۆیە', 'چونکە', 'کاتێک', 'هەندێک', 'زیاتر', 'کەمتر',
  'دەربارەی', 'لەلایەن', 'بەهۆی', 'بەشێکی', 'نموونە', 'پەیوەندی', 'پێشوو', 'داهاتوو', 'سەرەکی', 'گرنگە',
  'لەوانەیە', 'دەردەکەوێت', 'بەرامبەر', 'سەبارەت', 'بەردەوام', 'شێوەیەک', 'تێیدا', 'لێیەوە', 'پێیەوە'
]);

const DIGIT_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9'
};

@Injectable({ providedIn: 'root' })
export class ChapterMemoryGuardService {
  extractChapterMemory(
    chapterText: string,
    previousFootnoteNum = 0,
    previousSourcesLedger = '',
    incomingBibliography = ''
  ): ChapterMemorySnapshot {
    const clean = (chapterText || '').trim();
    const keyClaims = this.extractKeyClaims(clean);
    const stabilizedTerms = this.extractStabilizedTerms(clean);
    const lastFootnoteNum = this.detectMaxFootnoteNumber(clean, previousFootnoteNum);
    const sourcesLedger = this.mergeSourcesLedger(previousSourcesLedger, incomingBibliography, clean);

    const summaryParts: string[] = [];
    if (keyClaims.length) summaryParts.push(`خاڵە سەرەکییەکان: ${keyClaims.slice(0, 3).join(' | ')}`);
    if (stabilizedTerms.length) summaryParts.push(`زاراوە جێگیرەکان: ${stabilizedTerms.slice(0, 8).join('، ')}`);
    if (lastFootnoteNum > 0) summaryParts.push(`دوایین پەراوێز: [${lastFootnoteNum}]`);

    const summary = summaryParts.join('\n') || clean.slice(0, 300).replace(/\n+/g, ' ');
    return { summary, keyClaims, stabilizedTerms, lastFootnoteNum, sourcesLedger };
  }

  buildInterChapterContext(partsBefore: ChapterMemoryPartInput[]): InterChapterContext {
    let lastFootnoteNum = 0;
    let cumulativeSourcesLedger = '';
    const terms = new Set<string>();
    const memoryLines: string[] = [];

    for (const part of partsBefore) {
      if (typeof part.lastFootnoteNum === 'number' && part.lastFootnoteNum > lastFootnoteNum) {
        lastFootnoteNum = part.lastFootnoteNum;
      } else if (part.content) {
        lastFootnoteNum = this.detectMaxFootnoteNumber(part.content, lastFootnoteNum);
      }

      if (part.sourcesLedger) {
        cumulativeSourcesLedger = this.mergeSourcesLedger(cumulativeSourcesLedger, part.sourcesLedger, '');
      } else if (part.content) {
        cumulativeSourcesLedger = this.mergeSourcesLedger(cumulativeSourcesLedger, '', part.content);
      }

      if (part.content) {
        for (const t of this.extractStabilizedTerms(part.content)) {
          if (terms.size < 24) terms.add(t);
        }
      }

      const memo = (part.summary || '').trim() || (part.content ? this.extractKeyClaims(part.content).slice(0, 2).join(' | ') : '');
      if (memo) memoryLines.push(`بەشی ${part.id} (${part.title}): ${memo}`);
    }

    return { memoryLines: memoryLines.slice(-6), lastFootnoteNum, cumulativeSourcesLedger, lockedTerminology: Array.from(terms) };
  }

  verifyHumanizedRewrite(originalText: string, rewrittenText: string): RewriteGuardResult {
    const original = (originalText || '').trim();
    const rewritten = (rewrittenText || '').trim();
    if (!rewritten || rewritten.length < Math.floor(original.length * 0.6)) {
      return {
        accepted: false,
        finalText: original,
        mismatches: ['قەبارەی دەقی داڕێژراو زۆر کەمترە لە دەقە ڕەسەنەکە'],
        warning: '⚠️ پاسەوانی ئەکادیمی: هیومانایز ڕەتکرایەوە و دەقە ڕەسەنەکە پارێزرا چونکە بەشێکی زۆری ناوەڕۆک کەم کرایەوە.'
      };
    }

    const categories: Array<{ label: string; extract: (t: string) => string[] }> = [
      { label: 'هێمای پەراوێز', extract: (t) => (this.toAsciiDigits(t).match(/\[\d+(?:\s*[,،\-–]\s*\d+)*\]|\^\d+|<sup>\(?[0-9]+\)?<\/sup>|\)\d{1,3}(?=[\s.,،؛:!؟«»\n]|$)/g) || []).map((s) => s.replace(/\s+/g, '')) },
      { label: 'سەرچاوەی ناو-دەق', extract: (t) => (this.toAsciiDigits(t).match(/\([^()\n]{2,80}?(?:1[89]\d{2}|20\d{2})[^()\n]{0,30}\)/g) || []).map((s) => s.replace(/\s+/g, ' ').trim()) },
      { label: 'کۆدی DOI/ISBN', extract: (t) => (this.toAsciiDigits(t).match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+|ISBN[-:\s]*[0-9Xx\-]{10,17}/gi) || []).map((s) => s.toLowerCase().replace(/\s+/g, '')) },
      { label: 'ڕێژەی سەدی', extract: (t) => (this.toAsciiDigits(t).replace(/٪/g, '%').replace(/٫/g, '.').match(/\d+(?:[.,]\d+)?\s*%/g) || []).map((s) => s.replace(/\s+/g, '')) },
      { label: 'بەروار و ساڵ', extract: (t) => this.toAsciiDigits(t).match(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:1[5-9]\d{2}|20\d{2}))\b/g) || [] },
      { label: 'ژمارەی ئاماری و داتایی', extract: (t) => this.extractSignificantNumbers(t) },
      { label: 'وتەی ناو کەوانە', extract: (t) => (this.toAsciiDigits(t).match(/«[^»\n]{4,300}»|“[^”\n]{4,300}”|"[^"\n]{4,300}"|\([^()\n]{4,350}\)(?=\d{1,3}(?:[\s.,،؛:!؟«»\n]|$))/g) || []).map((s) => s.replace(/\s+/g, ' ').trim()) }
    ];

    const mismatches: string[] = [];
    for (const cat of categories) {
      const origCounts = this.countTokens(cat.extract(original));
      const newCounts = this.countTokens(cat.extract(rewritten));
      for (const [token, count] of origCounts.entries()) {
        if ((newCounts.get(token) || 0) !== count) mismatches.push(`${cat.label}: "${token}"`);
      }
      for (const [token] of newCounts.entries()) {
        if (!origCounts.has(token)) mismatches.push(`${cat.label} (گۆڕاو): "${token}"`);
      }
    }

    if (mismatches.length > 0) {
      return {
        accepted: false,
        finalText: original,
        mismatches,
        warning: `⚠️ پاسەوانی ئەکادیمی: هیومانایز ڕەتکرایەوە و دەقە ڕەسەنەکە پارێزرا بەهۆی گۆڕان یان لابردنی نیشانە پارێزراوەکان (${mismatches.slice(0, 4).join(' ، ')}).`
      };
    }

    return { accepted: true, finalText: rewritten, mismatches: [] };
  }

  private extractKeyClaims(text: string): string[] {
    const body = text.split(/(?:^|\n)\s*(?:#+\s*)?(?:پەراوێزەکان|لیستی سەرچاوەکان|سەرچاوەکان|المصادر|References)\b/i)[0] || text;
    const sentences = body
      .replace(/^#+\s+.*$/gm, '')
      .split(/(?<=[.؟!])\s+|\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 45 && s.length <= 240 && !/^[\[\(]?\d+[\]\)\-\.]/.test(s));

    if (sentences.length <= 4) return sentences;
    const n = sentences.length;
    return Array.from(new Set([sentences[0], sentences[Math.floor(n / 3)], sentences[Math.floor((n * 2) / 3)], sentences[n - 1]])).slice(0, 4);
  }

  private extractStabilizedTerms(text: string): string[] {
    const results: string[] = [];
    for (const pair of text.match(/[\u0600-\u06FF][\u0600-\u06FF\s]{2,28}\([A-Za-z][A-Za-z\s\-]{2,32}\)/g) || []) {
      const norm = pair.replace(/\s+/g, ' ').trim();
      if (!results.includes(norm)) results.push(norm);
    }
    const freq = new Map<string, number>();
    for (const w of text.match(/[\u0600-\u06FF]{5,24}/g) || []) {
      if (!KURDISH_STOPWORDS.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
    }
    const topWords = Array.from(freq.entries()).filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1]).map(([w]) => w);
    return Array.from(new Set([...results, ...topWords])).slice(0, 12);
  }

  private detectMaxFootnoteNumber(text: string, previousMax: number): number {
    let maxNum = Math.max(0, previousMax);
    const ascii = this.toAsciiDigits(text);
    for (const rx of [/\[(\d{1,4})\]/g, /\^(\d{1,4})\b/g, /\)(\d{1,3})(?=[\s.,،؛:!؟«»\n]|$)/g, /(?:^|\n)\s*(\d{1,4})\s*[-–.)]\s+[^\n]{15,}/g]) {
      for (const m of ascii.matchAll(rx)) {
        const val = Number(m[1]);
        if (Number.isFinite(val) && val > maxNum && val <= 999) maxNum = val;
      }
    }
    return maxNum;
  }

  private mergeSourcesLedger(existing: string, incomingBib: string, chapterText: string): string {
    const entries = new Map<string, string>();
    const addLine = (raw: string) => {
      const cleaned = raw.replace(/^[-•*\d٠-٩]+\s*[\.\)\-–]?\s*/, '').replace(/\s+/g, ' ').trim();
      if (cleaned.length < 12) return;
      const key = this.toAsciiDigits(cleaned).toLowerCase().slice(0, 120);
      if (!entries.has(key)) entries.set(key, cleaned);
    };

    for (const block of [existing, incomingBib]) {
      for (const line of (block || '').split('\n')) addLine(line);
    }
    const refMatch = chapterText.match(/(?:^|\n)\s*(?:#+\s*)?(?:پەراوێزەکان|لیستی سەرچاوەکان|سەرچاوەکان|المصادر|References)[^\n]*\n([\s\S]+)$/i);
    if (refMatch?.[1]) {
      for (const line of refMatch[1].split('\n')) addLine(line);
    }
    for (const line of chapterText.split('\n')) {
      const trimmed = line.trim();
      if (/(?:DOI:|ISBN|ل\.|لاپەڕە|pp?\.\s*\d|\(\s*(?:19|20|١٩|٢٠)[0-9٠-٩]{2}\s*\))/i.test(trimmed) && trimmed.length <= 280 && /^[\[\(]?[\d٠-٩]+[\]\)\-–\.]/.test(trimmed)) {
        addLine(trimmed);
      }
    }
    return Array.from(entries.values()).join('\n');
  }

  private extractSignificantNumbers(text: string): string[] {
    const cleaned = this.toAsciiDigits(text)
      .replace(/٫/g, '.')
      .replace(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+|ISBN[-:\s]*[0-9Xx\-]{10,17}/gi, ' ')
      .replace(/\)\d{1,3}(?=[\s.,،؛:!؟«»\n]|$)/g, ') ')
      .replace(/\[\d+(?:\s*[,،\-–]\s*\d+)*\]|\^\d+|<sup>\(?[0-9]+\)?<\/sup>/g, ' ')
      .replace(/\d+(?:[.,]\d+)?\s*[%٪]/g, ' ')
      .replace(/\b(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:1[5-9]\d{2}|20\d{2}))\b/g, ' ')
      .replace(/^#{1,6}\s+[^\n]*/gm, ' ')
      .replace(/^\s*\d+(?:\.\d+)*[.)]\s+/gm, ' ');
    return (cleaned.match(/\b\d+(?:[.,]\d+)?\b/g) || []).filter((n) => n.includes('.') || n.includes(',') || Number(n) >= 10);
  }

  private toAsciiDigits(text: string): string {
    return text.replace(/[٠-٩۰-۹]/g, (ch) => DIGIT_MAP[ch] || ch);
  }

  private countTokens(tokens: string[]): Map<string, number> {
    const map = new Map<string, number>();
    for (const t of tokens) map.set(t, (map.get(t) || 0) + 1);
    return map;
  }
}
