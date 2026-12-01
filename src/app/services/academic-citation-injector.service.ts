import { Injectable } from '@angular/core';
import type { RagCitationCandidate } from './source-rag-pipeline.service';

export type InlineCitationFormat = 'bracket_en' | 'kurdish_paren';

export interface CitationInjectionResult {
  updatedContent: string;
  nextCursorPos: number;
  activeParagraphIndex: number;
  formattedCitation: string;
}

export interface TerminologyUpgradeResult {
  updatedText: string;
  replacementsCount: number;
  appliedRules: Array<{ from: string; to: string }>;
}

const kuWord = (phrase: string): RegExp => new RegExp(`(?<![\\u0600-\\u06FF])${phrase}(?![\\u0600-\\u06FF])`, 'g');

const COLLOQUIAL_TO_ACADEMIC_MAP: ReadonlyArray<{ pattern: RegExp; fromLabel: string; replacement: string }> = [
  { pattern: kuWord('ئەبێت'), fromLabel: 'ئەبێت', replacement: 'دەبێت' },
  { pattern: kuWord('ئەکات'), fromLabel: 'ئەکات', replacement: 'دەکات' },
  { pattern: kuWord('ئەکرێت'), fromLabel: 'ئەکرێت', replacement: 'دەکرێت' },
  { pattern: kuWord('ئەڵێت'), fromLabel: 'ئەڵێت', replacement: 'ئاماژە بەوە دەکات' },
  { pattern: kuWord('ئەڵێن'), fromLabel: 'ئەڵێن', replacement: 'بۆچوونیان وایە' },
  { pattern: kuWord('زۆر گرنگە'), fromLabel: 'زۆر گرنگە', replacement: 'بایەخێکی بنەڕەتی و ستراتیژیی هەیە' },
  { pattern: kuWord('زۆر باشە'), fromLabel: 'زۆر باشە', replacement: 'ئاستێکی کارای بەرزی هەیە' },
  { pattern: kuWord('زۆر خراپە'), fromLabel: 'زۆر خراپە', replacement: 'لێکەوتەی نەرێنیی بەرچاوی هەیە' },
  { pattern: kuWord('شتێکی تر'), fromLabel: 'شتێکی تر', replacement: 'ڕەهەندێکی دیکە' },
  { pattern: kuWord('شتەکان'), fromLabel: 'شتەکان', replacement: 'دیاردە و توخمەکان' },
  { pattern: kuWord('بە ڕاستی'), fromLabel: 'بە ڕاستی', replacement: 'لە ڕووی بابەتییەوە' },
  { pattern: kuWord('لەبەر ئەوەی'), fromLabel: 'لەبەر ئەوەی', replacement: 'بەو پێیەی کە' },
  { pattern: kuWord('بەس'), fromLabel: 'بەس', replacement: 'تەنها' },
  { pattern: kuWord('بەڵام لەگەڵ ئەوەش'), fromLabel: 'بەڵام لەگەڵ ئەوەش', replacement: 'سەرەڕای ئەوەش' },
  { pattern: kuWord('ئیش کردن'), fromLabel: 'ئیش کردن', replacement: 'کارکردن و ئەنجامدان' },
  { pattern: kuWord('کێشەی گەورە'), fromLabel: 'کێشەی گەورە', replacement: 'ئاستەنگی بونیادی' },
  { pattern: kuWord('چارەسەر کردن'), fromLabel: 'چارەسەر کردن', replacement: 'چارەسەرکردنی میتۆدی' },
  { pattern: kuWord('پێویستە بزانین'), fromLabel: 'پێویستە بزانین', replacement: 'شایانی ئاماژەپێکردنە' }
];

@Injectable({ providedIn: 'root' })
export class AcademicCitationInjectorService {
  formatInlineCitation(
    surname: string,
    year: string,
    pageNumber: string,
    format: InlineCitationFormat = 'bracket_en'
  ): string {
    const cleanSurname = (surname || 'Author').trim();
    const cleanYear = (year || 'n.d.').trim();
    const cleanPage = (pageNumber || '').trim();
    if (format === 'kurdish_paren') {
      return cleanPage ? `(${cleanSurname}، ${cleanYear}، ل. ${cleanPage})` : `(${cleanSurname}، ${cleanYear})`;
    }
    return cleanPage ? `[${cleanSurname}, ${cleanYear}, p. ${cleanPage}]` : `[${cleanSurname}, ${cleanYear}]`;
  }

  injectIntoActiveParagraph(
    content: string,
    selectionStart: number | null,
    selectionEnd: number | null,
    formattedCitation: string
  ): CitationInjectionResult {
    const text = content || '';
    const hasExplicitCursor =
      typeof selectionStart === 'number' &&
      Number.isFinite(selectionStart) &&
      selectionStart >= 0 &&
      selectionStart <= text.length;

    let insertAt = hasExplicitCursor ? Math.max(selectionStart, selectionEnd ?? selectionStart) : text.length;
    if (!hasExplicitCursor && text.trim().length > 0) {
      const firstParaBreak = text.indexOf('\n\n');
      const paraEnd = firstParaBreak > 0 ? firstParaBreak : text.length;
      const beforeEnd = text.slice(0, paraEnd);
      const punctMatch = beforeEnd.match(/([.؟!])\s*$/);
      insertAt = punctMatch && typeof punctMatch.index === 'number' ? punctMatch.index : paraEnd;
    }

    const prefix = text.slice(0, insertAt);
    const suffix = text.slice(insertAt);
    const needsLeadingSpace = prefix.length > 0 && !/[\s(\[«]$/.test(prefix);
    const needsTrailingSpace = suffix.length > 0 && !/^[\s.,،؛:!؟)\]\n]/.test(suffix);
    const inserted = `${needsLeadingSpace ? ' ' : ''}${formattedCitation}${needsTrailingSpace ? ' ' : ''}`;
    const updatedContent = `${prefix}${inserted}${suffix}`;
    const nextCursorPos = prefix.length + inserted.length;
    const activeParagraphIndex = prefix.split(/\n\s*\n/).length;

    return { updatedContent, nextCursorPos, activeParagraphIndex, formattedCitation };
  }

  parseLedgerSourcesToCandidates(sourcesLedger?: string): RagCitationCandidate[] {
    if (!sourcesLedger?.trim()) return [];
    const lines = sourcesLedger
      .split('\n')
      .map((l) => l.replace(/^[-•*\d٠-٩]+[\.\)\-–]?\s*/, '').trim())
      .filter((l) => l.length >= 12);

    return lines.slice(0, 12).map((line, idx) => {
      const yearMatch = line.match(/\b(1[89]\d{2}|20\d{2})\b/);
      const year = yearMatch?.[1] || '2024';
      const authorChunk = yearMatch ? line.slice(0, yearMatch.index).replace(/[(\[,،:\-–]+$/, '').trim() : line.split(/[،,.]/)[0]?.trim() || 'Author';
      const primaryAuthor = authorChunk.split(/[،,&]/)[0]?.trim() || 'Author';
      const surname = primaryAuthor.split(/\s+/).pop() || primaryAuthor;
      return {
        id: `ledger::${idx}`,
        fileName: line.slice(0, 72),
        surname,
        year,
        pageNumber: '1',
        excerpt: line.slice(0, 180),
        sourceOrigin: 'chapter_ledger' as const
      };
    });
  }

  refineColloquialToAcademicKurdish(rawText: string): TerminologyUpgradeResult {
    const protectedQuotes: string[] = [];
    let working = (rawText || '').replace(/«[^»\n]+»/g, (m) => {
      protectedQuotes.push(m);
      return `__MAM_QUOTE_${protectedQuotes.length - 1}__`;
    });

    let replacementsCount = 0;
    const appliedRules: Array<{ from: string; to: string }> = [];

    for (const rule of COLLOQUIAL_TO_ACADEMIC_MAP) {
      const matches = working.match(rule.pattern);
      if (matches && matches.length > 0) {
        replacementsCount += matches.length;
        appliedRules.push({ from: rule.fromLabel, to: rule.replacement });
        working = working.replace(rule.pattern, rule.replacement);
      }
    }

    working = working.replace(/__MAM_QUOTE_(\d+)__/g, (_m, idx) => protectedQuotes[Number(idx)] || '');
    return { updatedText: working, replacementsCount, appliedRules };
  }
}
