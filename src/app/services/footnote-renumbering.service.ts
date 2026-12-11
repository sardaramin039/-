import { Injectable } from '@angular/core';

export interface RenumberablePart {
  id: number;
  title: string;
  content: string;
  lastFootnoteNum?: number;
  wordCount: number;
}

export interface FootnoteRenumberReport<T extends RenumberablePart> {
  updatedParts: T[];
  totalFootnotes: number;
  changedChaptersCount: number;
}

const KURDISH_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const FOOTNOTE_SECTION_SPLIT_RX = /(\n\s*(?:---\s*\n\s*)?(?:#{1,4}\s*|\*\*)?(?:پەراوێزەکانی ئەم بەشە|پەراوێز و سەرچاوەکان|پەراوێزەکان)[^\n]*\n)/i;
const NEXT_MAJOR_SECTION_RX = /\n\s*(?:#{1,4}\s*|\*\*)?(?:لیستی سەرچاوە|سەرچاوە بەکارهاتووەکان|References|Bibliography)/i;

@Injectable({ providedIn: 'root' })
export class FootnoteRenumberingService {
  toKurdishDigits(num: number): string {
    return String(num).replace(/\d/g, (d) => KURDISH_DIGITS[Number(d)] || d);
  }

  toWesternNumber(raw: string): number {
    const normalized = (raw || '')
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    const parsed = parseInt(normalized, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  renumberManuscript<T extends RenumberablePart>(parts: T[]): FootnoteRenumberReport<T> {
    let runningCounter = 0;
    let changedChaptersCount = 0;

    const updatedParts = parts.map((part) => {
      if (!part.content?.trim()) {
        return { ...part, lastFootnoteNum: runningCounter };
      }

      const { body, fnHeader, fnSection, trailingSection } = this.splitChapterFootnotes(part.content);
      const oldToNew = new Map<number, number>();
      const remappedBody = body.replace(
        /(\[([٠-٩۰-۹\d]{1,3})\])|(<sup>\(([٠-٩۰-۹\d]{1,3})\)<\/sup>)|\)([٠-٩۰-۹\d]{1,3})(?=[\s.,،؛:!؟«»\n]|$)/g,
        (fullMatch, bracketFull, bracketNum, supFull, supNum, bareAfterParenNum) => {
          const oldNum = this.toWesternNumber(bracketNum || supNum || bareAfterParenNum || '');
          if (oldNum <= 0) return fullMatch;
          runningCounter += 1;
          const newNum = runningCounter;
          if (!oldToNew.has(oldNum)) oldToNew.set(oldNum, newNum);
          const kuNum = this.toKurdishDigits(newNum);
          if (supFull) return `<sup>(${kuNum})</sup>`;
          if (bareAfterParenNum) return `)${kuNum}`;
          return `[${kuNum}]`;
        }
      );

      let remappedFnSection = fnSection;
      if (fnSection.trim()) {
        const lines = fnSection.split('\n');
        let fallbackIdx = 0;
        const assignedNewNums = Array.from(oldToNew.values());
        remappedFnSection = lines
          .map((line) => {
            const m = line.match(/^(\s*)(\[([٠-٩۰-۹\d]{1,3})\]|\(([٠-٩۰-۹\d]{1,3})\))(.*)$/);
            if (!m) return line;
            const indent = m[1] || '';
            const isParen = m[2].startsWith('(');
            const oldNum = this.toWesternNumber(m[3] || m[4] || '');
            const mappedNum = oldToNew.get(oldNum) ?? assignedNewNums[fallbackIdx] ?? (oldNum > 0 ? oldNum : 0);
            fallbackIdx += 1;
            if (mappedNum <= 0) return line;
            const kuNum = this.toKurdishDigits(mappedNum);
            return `${indent}${isParen ? `(${kuNum})` : `[${kuNum}]`}${m[5]}`;
          })
          .join('\n');
      }

      const rebuilt = `${remappedBody}${fnHeader}${remappedFnSection}${trailingSection}`;
      if (rebuilt !== part.content || part.lastFootnoteNum !== runningCounter) {
        changedChaptersCount += 1;
      }

      return {
        ...part,
        content: rebuilt,
        lastFootnoteNum: runningCounter,
        wordCount: rebuilt.trim() ? rebuilt.trim().split(/\s+/).length : 0
      };
    });

    return { updatedParts, totalFootnotes: runningCounter, changedChaptersCount };
  }

  private splitChapterFootnotes(content: string): {
    body: string;
    fnHeader: string;
    fnSection: string;
    trailingSection: string;
  } {
    const match = content.match(FOOTNOTE_SECTION_SPLIT_RX);
    if (!match || typeof match.index !== 'number') {
      return { body: content, fnHeader: '', fnSection: '', trailingSection: '' };
    }
    const body = content.slice(0, match.index);
    const fnHeader = match[1];
    const rest = content.slice(match.index + fnHeader.length);
    const nextMatch = rest.match(NEXT_MAJOR_SECTION_RX);
    if (!nextMatch || typeof nextMatch.index !== 'number') {
      return { body, fnHeader, fnSection: rest, trailingSection: '' };
    }
    return {
      body,
      fnHeader,
      fnSection: rest.slice(0, nextMatch.index),
      trailingSection: rest.slice(nextMatch.index)
    };
  }
}
