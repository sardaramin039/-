import { Injectable } from '@angular/core';
import {
  extractChapterFootnoteDefinitions,
  normalizeDigitsToAscii,
  parseFootnoteMarkerNumber,
} from './export-footnotes-extractor.helper';
import type { IndexedSourceChunk } from './source-rag-pipeline.service';

export type EvidenceVerificationTier = 'verified-page' | 'source-linked' | 'needs-citation';

export interface FootnoteEvidenceItem {
  id: string;
  footnoteNumber: number;
  markerLabel: string;
  quotedPassage?: string;
  footnoteDefinition?: string;
  ragFileName?: string;
  ragPageNumber?: number;
  ragSectionLabel?: string;
  ragExcerpt?: string;
  matchScore: number;
  tier: EvidenceVerificationTier;
  statusLabel: string;
}

export interface ChapterEvidenceReport {
  partId: number;
  items: FootnoteEvidenceItem[];
  verifiedPageCount: number;
  sourceLinkedCount: number;
  missingDefinitionCount: number;
}

export interface ManuscriptCitationIntegritySummary {
  totalCitations: number;
  orphanedMarkers: string[];
  placeholderLeaksCount: number;
  hasSequentialGap: boolean;
  detail: string;
  status: 'pass' | 'warn' | 'fail';
}

const PAREN_QUOTE_FN_RX = /\(([^()\n]{4,320})\)([0-9٠-٩۰-۹]{1,3})(?=[\s.,،؛:!؟«»\n]|$)/g;
const BRACKET_FN_RX = /\[([0-9٠-٩۰-۹]{1,4})\]/g;
const SRC_PLACEHOLDER_RX = /\[SRC_\d+\]/gi;

function normalizeMatchText(raw: string): string {
  return normalizeDigitsToAscii(raw)
    .toLowerCase()
    .replace(/ك/g, 'ک')
    .replace(/[يى]/g, 'ی')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeWords(raw: string): string[] {
  return normalizeMatchText(raw)
    .split(' ')
    .filter((w) => w.length >= 3);
}

function findBestRagChunkMatch(
  quotedPassage: string,
  defText: string,
  ragChunks: IndexedSourceChunk[]
): { chunk: IndexedSourceChunk; score: number } | null {
  if (ragChunks.length === 0) return null;
  const normQuote = normalizeMatchText(quotedPassage);
  const quoteTokens = tokenizeWords(quotedPassage);
  const defTokens = tokenizeWords(defText);
  const searchTokens = Array.from(new Set([...quoteTokens, ...defTokens.slice(0, 6)]));
  if (searchTokens.length === 0 && normQuote.length < 8) return null;

  let best: { chunk: IndexedSourceChunk; score: number } | null = null;
  for (const chunk of ragChunks) {
    const normChunk = normalizeMatchText(chunk.text);
    const normFile = normalizeMatchText(chunk.fileName);
    if (normQuote.length >= 12 && normChunk.includes(normQuote.slice(0, Math.min(normQuote.length, 48)))) {
      return { chunk, score: 0.96 };
    }
    let hits = 0;
    for (const tok of searchTokens) {
      if (normChunk.includes(tok) || normFile.includes(tok)) hits += 1;
    }
    const score = searchTokens.length > 0 ? hits / searchTokens.length : 0;
    if (!best || score > best.score) {
      best = { chunk, score };
    }
  }
  return best && best.score >= 0.25 ? best : null;
}

export function inspectChapterEvidence(
  part: { id: number; title: string; content: string; sourcesLedger?: string },
  ragChunks: IndexedSourceChunk[] = []
): ChapterEvidenceReport {
  const extracted = extractChapterFootnoteDefinitions(part.content || '', part.sourcesLedger);
  const body = extracted.cleanedContent || '';
  const collected = new Map<number, { markerLabel: string; quotedPassage?: string }>();

  for (const m of body.matchAll(PAREN_QUOTE_FN_RX)) {
    const fnNum = parseFootnoteMarkerNumber(m[2] || '');
    if (!fnNum) continue;
    if (!collected.has(fnNum)) {
      collected.set(fnNum, {
        markerLabel: `(...)${m[2]}`,
        quotedPassage: (m[1] || '').trim(),
      });
    }
  }

  for (const m of body.matchAll(BRACKET_FN_RX)) {
    const fnNum = parseFootnoteMarkerNumber(m[1] || '');
    if (!fnNum) continue;
    if (!collected.has(fnNum)) {
      collected.set(fnNum, {
        markerLabel: `[${m[1]}]`,
      });
    }
  }

  const sortedNums = Array.from(collected.keys()).sort((a, b) => a - b);
  const items: FootnoteEvidenceItem[] = sortedNums.map((fnNum) => {
    const entry = collected.get(fnNum)!;
    const defText = extracted.definitions.get(fnNum);
    const ragMatch = findBestRagChunkMatch(
      entry.quotedPassage || '',
      defText || '',
      ragChunks
    );

    let tier: EvidenceVerificationTier = 'needs-citation';
    let statusLabel = 'بێ پەراوێزی تۆمارکراو';
    if (ragMatch && ragMatch.score >= 0.34 && defText) {
      tier = 'verified-page';
      statusLabel = ragMatch.chunk.pageNumber
        ? `پشتڕاستکراوە (لاپەڕە ${ragMatch.chunk.pageNumber})`
        : 'پشتڕاستکراوە لە کتێبخانە';
    } else if (defText) {
      tier = 'source-linked';
      statusLabel = 'بەستراوەتەوە بە سەرچاوە';
    }

    return {
      id: `ev_${part.id}_${fnNum}`,
      footnoteNumber: fnNum,
      markerLabel: entry.markerLabel,
      quotedPassage: entry.quotedPassage,
      footnoteDefinition: defText,
      ragFileName: ragMatch?.chunk.fileName,
      ragPageNumber: ragMatch?.chunk.pageNumber,
      ragSectionLabel: ragMatch?.chunk.sectionLabel,
      ragExcerpt: ragMatch ? ragMatch.chunk.text.slice(0, 220).trim() : undefined,
      matchScore: ragMatch ? Math.round(ragMatch.score * 100) : 0,
      tier,
      statusLabel,
    };
  });

  return {
    partId: part.id,
    items,
    verifiedPageCount: items.filter((i) => i.tier === 'verified-page').length,
    sourceLinkedCount: items.filter((i) => i.tier === 'source-linked').length,
    missingDefinitionCount: items.filter((i) => i.tier === 'needs-citation').length,
  };
}

export function auditManuscriptCitationIntegrity(
  parts: Array<{ id: number; title: string; content: string; sourcesLedger?: string }>
): ManuscriptCitationIntegritySummary {
  const written = (parts || []).filter((p) => (p.content || '').trim().length > 0);
  if (written.length === 0) {
    return {
      totalCitations: 0,
      orphanedMarkers: [],
      placeholderLeaksCount: 0,
      hasSequentialGap: false,
      status: 'fail',
      detail: 'هیچ بەشێک نەنووسراوە بۆ پشکنینی پەراوێزەکان.',
    };
  }

  let totalCitations = 0;
  let placeholderLeaksCount = 0;
  const orphanedMarkers: string[] = [];
  const seenNumbers: number[] = [];

  for (const part of written) {
    placeholderLeaksCount += (part.content.match(SRC_PLACEHOLDER_RX) || []).length;
    const report = inspectChapterEvidence(part, []);
    for (const item of report.items) {
      totalCitations += 1;
      seenNumbers.push(item.footnoteNumber);
      if (!item.footnoteDefinition) {
        orphanedMarkers.push(`بەشی ${part.id}: ${item.markerLabel}`);
      }
    }
  }

  const sorted = Array.from(new Set(seenNumbers)).sort((a, b) => a - b);
  let hasSequentialGap = false;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] > 1) {
      hasSequentialGap = true;
      break;
    }
  }

  if (placeholderLeaksCount > 0) {
    return {
      totalCitations,
      orphanedMarkers,
      placeholderLeaksCount,
      hasSequentialGap,
      status: 'fail',
      detail: `${placeholderLeaksCount} هێمای نەگۆڕاوی [SRC_#] لە دەقدا ماوەتەوە؛ پێویستە چاک بکرێن.`,
    };
  }

  if (orphanedMarkers.length > 0 || hasSequentialGap) {
    return {
      totalCitations,
      orphanedMarkers,
      placeholderLeaksCount,
      hasSequentialGap,
      status: 'warn',
      detail: orphanedMarkers.length > 0
        ? `${orphanedMarkers.length} پەراوێز بێ پێناسەی تۆمارکراوە (${orphanedMarkers.slice(0, 2).join('، ')}).`
        : 'پچڕان لە زنجیرەی ژمارەدانانی پەراوێزەکاندا هەیە؛ دوگمەی ڕێکخستنەوەی پەراوێز بەکاربهێنە.',
    };
  }

  return {
    totalCitations,
    orphanedMarkers,
    placeholderLeaksCount,
    hasSequentialGap,
    status: totalCitations > 0 ? 'pass' : 'warn',
    detail: totalCitations > 0
      ? `هەموو ${totalCitations} پەراوێزەکان بە زنجیرەی دروست و سەرچاوەی تۆمارکراوەوە بەستراونەتەوە.`
      : 'هیچ پەراوێزێکی ژمارەیی لە بەشە نووسراوەکاندا نەدۆزرایەوە.',
  };
}

@Injectable({ providedIn: 'root' })
export class EvidenceInspectorService {
  inspectChapterEvidence(
    part: { id: number; title: string; content: string; sourcesLedger?: string },
    ragChunks: IndexedSourceChunk[] = []
  ): ChapterEvidenceReport {
    return inspectChapterEvidence(part, ragChunks);
  }

  auditManuscriptCitationIntegrity(
    parts: Array<{ id: number; title: string; content: string; sourcesLedger?: string }>
  ): ManuscriptCitationIntegritySummary {
    return auditManuscriptCitationIntegrity(parts);
  }
}
