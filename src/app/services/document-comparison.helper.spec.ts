import { describe, it, expect } from 'vitest';
import {
  computeStylisticMetrics,
  computeJaccardSimilarityPercent,
  computeSideBySideComparison
} from './document-comparison.helper';

describe('document-comparison.helper', () => {
  it('computes accurate deterministic stylistic metrics and citation/quote counts', () => {
    const sample =
      'توێژینەوەکە میتۆدی شیکاری بەکاردەهێنێت [١]. هەروەها دەڵێت «زانست بنەمای پێشکەوتنە» (Smith, 2024).';
    const metrics = computeStylisticMetrics(sample);

    expect(metrics.sentenceCount).toBe(2);
    expect(metrics.wordCount).toBe(12);
    expect(metrics.citationMarkerCount).toBe(2);
    expect(metrics.quoteCount).toBe(1);
    expect(metrics.lexicalDiversityPercent).toBeGreaterThan(0);
  });

  it('aligns equal, modified, added, and removed sentences with word-level diff tokens', () => {
    const doc1 =
      'دەستپێکی توێژینەوەکە میتۆدی مێژوویی دەگرێتە بەر.\nئەم بڕگەیە جەخت لە هۆکارە ئابوورییەکان دەکاتەوە.\nبڕگەی لابراو لێرەدایە.';
    const doc2 =
      'دەستپێکی توێژینەوەکە میتۆدی مێژوویی دەگرێتە بەر.\nئەم بڕگەیە جەخت لە هۆکارە کۆمەڵایەتییەکان دەکاتەوە.\nبڕگەی زیادکراوی نوێ.';

    const res = computeSideBySideComparison(doc1, doc2);

    expect(res.equalCount).toBe(1);
    expect(res.modifiedCount).toBe(2);
    expect(res.rows[0].status).toBe('equal');
    expect(res.rows[1].status).toBe('modified');
    expect(res.rows[1].leftTokens.some((t) => t.kind === 'removed')).toBe(true);
    expect(res.rows[1].rightTokens.some((t) => t.kind === 'added')).toBe(true);
  });

  it('detects pure additions and removals when lengths differ', () => {
    const res = computeSideBySideComparison('ڕستەی یەکەم.', 'ڕستەی یەکەم.\nڕستەی زیادکراوی دووەم.');
    expect(res.equalCount).toBe(1);
    expect(res.addedCount).toBe(1);
    expect(res.removedCount).toBe(0);
  });

  it('computes symmetric Jaccard similarity percentage', () => {
    expect(computeJaccardSimilarityPercent('alpha beta gamma', 'alpha beta delta')).toBe(50);
    expect(computeJaccardSimilarityPercent('', '')).toBe(0);
  });
});
