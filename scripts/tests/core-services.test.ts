import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';

import { RagStorageHybridService } from '../../src/app/services/rag-storage-hybrid.service.ts';
import {
  protectVerbatimSegments,
  restoreVerbatimSegments,
  validateAndApplyReviewedTitles,
  assembleChapterMarkdown
} from '../../src/app/services/branch-writing-helpers.ts';
import { SourceVerificationService } from '../../src/app/services/source-verification.service.ts';
import { buildAcademicThesisOutline, toKurdishDigits } from '../../src/app/helpers/outline-structure.ts';
import { AcademicSuiteBridgeService } from '../../src/app/services/academic-suite-bridge.service.ts';

test('RagStorageHybridService normalizes Arabic/Persian Yeh, Alef Maksura, Kaf, and digits for Kurdish search', () => {
  const svc = new RagStorageHybridService();
  const normalized = svc.normalizeForSearch('كوردى و عربي ١٢٣٤ و ۵۶۷۸');
  assert.equal(normalized, 'کوردی و عربی 1234 و 5678');
});

test('RagStorageHybridService rankHybrid ranks semantically and lexically relevant Kurdish chunks first', () => {
  const svc = new RagStorageHybridService();
  const chunks = [
    {
      id: 'c1',
      fileName: 'doc1.txt',
      chunkIndex: 0,
      text: 'مێژووی کشتوکاڵ لە دەشتی هەولێر و ئاودێری',
      embedding: [0.1, 0.9, 0.0]
    },
    {
      id: 'c2',
      fileName: 'doc2.txt',
      chunkIndex: 1,
      text: 'پەرەسەندنی ڕێزمانی سۆرانی و شیکاریی وشەسازی لە کوردستاندا',
      embedding: [0.95, 0.05, 0.0]
    }
  ];

  const ranked = svc.rankHybrid('ڕێزمانی سۆرانی', [0.98, 0.02, 0.0], chunks, 2);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].chunk.id, 'c2');
  assert.ok(ranked[0].hybridScore > ranked[1].hybridScore);
});

test('protectVerbatimSegments and restoreVerbatimSegments preserve quotes, citations, and numbers without false errors', () => {
  const original = 'دەقی «زمان و شوناس» لە ساڵی ٢٠٢٤دا [12] و بە نمرەی 98.5 پشتڕاستکرا.';
  const { text: locked, tokens } = protectVerbatimSegments(original);
  assert.ok(tokens.length >= 4);
  assert.ok(locked.includes('[[MAM_LOCK_000]]'));

  const restored = restoreVerbatimSegments(locked, tokens);
  assert.equal(restored, original);
});

test('restoreVerbatimSegments rejects stray or fabricated lock placeholders', () => {
  const original = 'ئەنجامی «تاقیکردنەوە» لە ساڵی 2025دا.';
  const { text: locked, tokens } = protectVerbatimSegments(original);
  assert.throws(
    () => restoreVerbatimSegments(`${locked} [[MAM_LOCK_999]]`, tokens),
    /نەناسراو/
  );
});

test('validateAndApplyReviewedTitles enforces strict structural preservation of chapters, axes, and branches', () => {
  const chapters = [
    {
      id: 1,
      title: 'بەشی یەکەم',
      wordCount: 0,
      status: 'pending' as const,
      content: '',
      axes: [
        {
          id: '1.1',
          code: 'تەوەری یەکەم',
          title: 'تەوەری کۆن',
          targetWords: 1000,
          wordCount: 0,
          branches: [
            { id: '1.1.1', code: '1.1.1', title: 'لقی کۆن', targetWords: 500, wordCount: 0, content: '', status: 'pending' as const }
          ]
        }
      ]
    }
  ];

  const validJson = JSON.stringify({
    title: 'ناونیشانی نوێی تێز',
    chapters: [
      {
        id: 1,
        title: 'بەشی یەکەم: چوارچێوەی تیۆری',
        axes: [
          {
            id: '1.1',
            title: 'تەوەری نوێی شیکاری',
            branches: [{ id: '1.1.1', title: 'لقی نوێی مەنهەجی' }]
          }
        ]
      }
    ]
  });

  const applied = validateAndApplyReviewedTitles(chapters, validJson);
  assert.equal(applied.title, 'ناونیشانی نوێی تێز');
  assert.equal(applied.chapters[0].axes?.[0].branches[0].title, 'لقی نوێی مەنهەجی');

  assert.throws(
    () => validateAndApplyReviewedTitles(chapters, JSON.stringify({ title: 'X', chapters: [] })),
    /ژمارەی بەشەکانی/
  );
});

test('assembleChapterMarkdown formats written axes and sub-branches cleanly', () => {
  const md = assembleChapterMarkdown([
    {
      id: '1.1',
      code: 'تەوەری یەکەم',
      title: 'بنەما تیۆرییەکان',
      targetWords: 500,
      wordCount: 12,
      branches: [
        { id: '1.1.1', code: '1.1.1', title: 'چەمکناسی', targetWords: 250, wordCount: 6, content: 'دەقی زانستیی ئەکادیمی.', status: 'completed' },
        { id: '1.1.2', code: '1.1.2', title: 'بۆشایی', targetWords: 250, wordCount: 0, content: '', status: 'pending' }
      ]
    }
  ]);

  assert.ok(md.includes('## تەوەری یەکەم: بنەما تیۆرییەکان'));
  assert.ok(md.includes('### 1.1.1 چەمکناسی'));
  assert.ok(!md.includes('1.1.2'));
});

test('SourceVerificationService requires DOI syntax, identity match, user approval, and full-text evidence for citations', () => {
  const svc = new SourceVerificationService();
  assert.equal(svc.cleanDoi('https://doi.org/10.1016/j.lingua.2021.103098'), '10.1016/j.lingua.2021.103098');
  assert.equal(svc.isValidDoiFormat('10.1016/j.lingua.2021.103098'), true);
  assert.equal(svc.isValidDoiFormat('not-a-doi'), false);

  const unapproved = {
    id: 'src-1',
    title: 'Kurdish Syntax',
    authors: ['Dr. Soran'],
    year: 2024,
    venue: 'Journal of Linguistics',
    url: 'https://example.org',
    provider: 'crossref' as const,
    retrievalTime: new Date().toISOString(),
    status: 'VERIFIED' as const,
    userApproved: false
  };

  assert.equal(svc.isEligibleForCitation(unapproved).eligible, false);
  const metadataOnly = {
    ...unapproved,
    identityMatchScore: 1,
    userApproved: true
  };
  assert.equal(svc.isEligibleForCitation(metadataOnly).eligible, false);
  const evidenceVerified = {
    ...metadataOnly,
    evidenceStatus: 'verified' as const,
    evidenceType: 'full-text' as const,
    evidenceProvenance: 'server-verified-fulltext' as const,
    evidenceVerificationMethod: 'exact-normalized-claim-match' as const,
    evidenceReceiptId: 'server-evidence-receipt-core-services',
    evidenceQuote: 'Exact full-text quotation supporting this claim.'
  };
  assert.equal(svc.isEligibleForCitation(evidenceVerified).eligible, true);
  assert.equal(svc.isEligibleForCitation({
    ...evidenceVerified,
    status: 'NEEDS_REVIEW' as const
  }).eligible, false);
});

test('buildAcademicThesisOutline generates structured chapters and Kurdish digits', () => {
  assert.equal(toKurdishDigits(2026), '٢٠٢٦');
  const outline = buildAcademicThesisOutline({
    title: 'شیکاریی گوتاری ئەکادیمیی کوردی',
    targetPages: 40,
    thesisStructureType: 'humanities'
  });

  assert.ok(outline.length >= 5);
  assert.ok(outline.some(ch => ch.title.includes('پێڕستی بابەتەکان')));
  assert.ok(outline.some(ch => ch.title.includes('Abstracts')));
});

test('AcademicSuiteBridgeService validates DOI, ISBN-10/13, and ISSN checksums accurately', () => {
  const proto = AcademicSuiteBridgeService.prototype;
  assert.equal(proto.validateDoiSyntax('10.1038/s41586-020-2649-2'), true);
  assert.equal(proto.validateDoiSyntax('11.1234/invalid'), false);
  assert.equal(proto.validateIsbnSyntax('978-0-306-40615-7'), true);
  assert.equal(proto.validateIsbnSyntax('978-0-306-40615-8'), false);
  assert.equal(proto.validateIsbnSyntax('0-306-40615-2'), true);
  assert.equal(proto.validateIssnSyntax('0378-5955'), true);
  assert.equal(proto.validateIssnSyntax('0378-5956'), false);
});
