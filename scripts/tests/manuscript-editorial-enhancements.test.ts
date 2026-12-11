import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Injector, runInInjectionContext } from '@angular/core';
import { auditAndFixSoraniSpellingAndGrammar } from '../../src/lib/gemini/kurdish-orthography.helper.ts';
import { ManuscriptEditorialService as BackendEditorialService } from '../../src/server/services/manuscript-editorial.service.ts';
import {
  ManuscriptEditorialService as FrontendEditorialService,
  detectHighestManuscriptFootnote
} from '../../src/app/services/manuscript-editorial.service.ts';
import { WorkspaceStoreService } from '../../src/app/services/workspace-store.service.ts';
import { WorkspaceWorkflowService } from '../../src/app/services/workspace-workflow.service.ts';
import { AcademicCitationInjectorService } from '../../src/app/services/academic-citation-injector.service.ts';
import { ChapterMemoryGuardService } from '../../src/app/services/chapter-memory-guard.service.ts';
import { ChapterRevisionHistoryService } from '../../src/app/services/chapter-revision-history.service.ts';
import { ScholarlyGroundingService } from '../../src/app/services/scholarly-grounding.service.ts';
import { SourceRagPipelineService } from '../../src/app/services/source-rag-pipeline.service.ts';
import { EditorialCritiqueLoopService } from '../../src/app/services/editorial-critique-loop.service.ts';
import { CloudWorkspaceSyncService } from '../../src/app/services/cloud-workspace-sync.service.ts';
import { AcademicPublishingExportService } from '../../src/app/services/academic-publishing-export.service.ts';
import { TerminologyGlossaryService } from '../../src/app/services/terminology-glossary.service.ts';

function createMockAi(payloadOrFn: unknown | ((prompt: string) => unknown)) {
  return () =>
    ({
      models: {
        generateContent: async (req: { contents: string }) => {
          const out = typeof payloadOrFn === 'function' ? (payloadOrFn as (p: string) => unknown)(req.contents) : payloadOrFn;
          return { text: JSON.stringify(out) };
        }
      }
    }) as never;
}

test('auditAndFixSoraniSpellingAndGrammar fixes Sorani orthography, compounds, and dialect verbs while protecting DOIs, URLs, and quotes', () => {
  const input = [
    'لە سەر بنەماي توێژینەوەكەی حكومەت و بە پێی بۆچون و زانیاریی تازە، ئەم دیاردەیە ئەکات و لە ئەنجام دا زور پیویستە.',
    'هاوتەریب «ئەبێت لەگەل حكومەت» وەک دەقی ڕەسەن دەمێنێتەوە، DOI: 10.1234/k-99 و https://example.org/test_ك_ي بپارێزە.'
  ].join('\n');

  const res = auditAndFixSoraniSpellingAndGrammar(input);
  assert.ok(res.totalFixes >= 8);
  assert.ok(res.text.includes('لەسەر بنەمای توێژینەوەکەی حکوومەت'));
  assert.ok(res.text.includes('بەپێی بۆچوون و زانیاری تازە'));
  assert.ok(res.text.includes('دەکات و لە ئەنجامدا زۆر پێویستە'));
  assert.ok(res.text.includes('10.1234/k-99'));
  assert.ok(res.text.includes('https://example.org/test_ك_ي'));
  assert.ok(res.text.includes('«ئەبێت لەگەل حكومەت»'), 'Direct guillemet quote must remain untouched for grammar/colloquial rules');
});

test('Backend ManuscriptEditorialService checkManuscriptSpellingAndGrammar audits all chapters and rejects unsafe AI mutations', async () => {
  const service = new BackendEditorialService();
  const chapters = [
    {
      id: 1,
      title: 'بەشی يەکەم: په‌یوه‌ندی حكومەت',
      content: 'لە سەر ئەم بابەتە [١] ڕێژەی 45% و DOI 10.1000/abc-1 تۆمار کراوە و ئەم پرۆسەیە ئەکات بە شێوەیەکی ورد.'
    },
    {
      id: 2,
      title: 'بەشی دووەم',
      content: 'ئەم بەشە خاوێنە بەڵام بۆچون و نیە تێیدایە لەگەل ئەبێ و ئەکرێت بە تەواوی.'
    }
  ];

  // Mock AI tries to delete [١] in chapter 1 (must fall back to deterministic fixes) while refining chapter 2 safely
  let callCount = 0;
  const audit = await service.checkManuscriptSpellingAndGrammar(
    chapters,
    true,
    createMockAi(() => {
      callCount += 1;
      if (callCount === 1) {
        return {
          correctedText: 'لەسەر ئەم بابەتە ڕێژەی 45% و DOI 10.1000/abc-1 تۆمار کراوە و ئەم پرۆسەیە دەکات بە شێوەیەکی ورد.',
          grammarCorrectionsCount: 1
        };
      }
      return {
        correctedText: 'ئەم بەشە خاوێنە، بەڵام بۆچوون و نییە لەگەڵ دەبێت و دەکرێت بە تەواوی تێیدا هەن.',
        grammarCorrectionsCount: 2,
        highlights: ['ڕێکخستنی پێکهاتەی بکەر و کردار']
      };
    })
  );

  assert.equal(audit.checkedChaptersCount, 2);
  assert.equal(audit.affectedChaptersCount, 2);
  assert.equal(audit.chapters[0].aiRefined, false, 'Must reject AI rewrite that dropped [١]');
  assert.ok(audit.chapters[0].updatedContent.includes('[١]'));
  assert.ok(audit.chapters[0].updatedContent.includes('لەسەر'));
  assert.ok(audit.chapters[0].updatedContent.includes('دەکات'));
  assert.equal(audit.chapters[1].aiRefined, true);
  assert.ok(audit.chapters[1].updatedContent.includes('بۆچوون'));
});

test('Backend restructureChapterHarvardSorani accepts Harvard-structured prose and fails closed if citations or DOIs are altered', async () => {
  const service = new BackendEditorialService();
  const original = 'بە پێی توێژینەوەكەی (Smith, 2022) لە بوار دا ڕێژەی 62% سەركەوتنی تۆمار كردووە و DOI 10.5555/edu-2022 پشتڕاستی دەكاتەوە [1].';

  const rejected = await service.restructureChapterHarvardSorani(
    { title: 'میتۆدۆلۆژیا', content: original },
    createMockAi({
      restructuredText: 'بەپێی خوێندنەوە زانستییەکان ڕێژەی 62% سەرکەوتنی تۆمار کردووە و دەرئەنجامەکان ئەم ئاراستەیە دەسەلمێنن.',
      structuralChanges: ['گۆڕینی پێکهاتە'],
      academicSummary: 'پوختە'
    })
  );
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.restructuredContent, original);

  const accepted = await service.restructureChapterHarvardSorani(
    { title: 'میتۆدۆلۆژیا', content: original },
    createMockAi({
      restructuredText:
        'لە سۆنگەی بەڵگە مەیدانییەکانەوە (Smith, 2022)، پڕۆسەکە لە بواردا ڕێژەی 62% سەرکەوتنی بەدەست هێناوە و بەڵگەنامەی DOI 10.5555/edu-2022 ئەم دەرئەنجامە پشتڕاست دەکاتەوە [1].',
      structuralChanges: ['دەستپێکردنی پەرەگراف بە تەوەرەی ئەکادیمیی هارڤارد'],
      academicSummary: 'پێکهاتەی هارڤارد جێبەجێ کرا.'
    })
  );
  assert.equal(accepted.accepted, true);
  assert.ok(accepted.restructuredContent.includes('(Smith, 2022)'));
  assert.ok(accepted.restructuredContent.includes('10.5555/edu-2022'));
  assert.ok(accepted.restructuredContent.includes('[1]'));
});

test('Backend enrichChapterWithResearchAndSources refuses empty sources, strips fabricated tags, and keeps existing tokens', async () => {
  const service = new BackendEditorialService();
  const baseText = 'شیکردنەوەی گوتاری فێرکردنی باڵا لە زانکۆکاندا پێویستی بە بەڵگەی پراکتیکی هەیە [1] و ڕێژەی 35% لە خوێندکاران پێشوازییان لێکردووە.';

  const noSources = await service.enrichChapterWithResearchAndSources(
    { title: 'فێرکردنی باڵا', content: baseText, sources: [] },
    createMockAi({})
  );
  assert.equal(noSources.accepted, false);
  assert.equal(noSources.status, 'no_sources');

  const enriched = await service.enrichChapterWithResearchAndSources(
    {
      title: 'فێرکردنی باڵا',
      content: baseText,
      sources: [
        {
          id: 'SRC_1',
          title: 'Higher Education Discourse in Practice',
          authors: ['A. Kareem'],
          year: '2024',
          venue: 'Journal of Kurdish Studies',
          doi: '10.1111/jks.2024',
          abstractSnippet: 'Empirical classroom analysis across 4 universities.'
        }
      ]
    },
    createMockAi({
      enrichedText:
        `${baseText}\n\nلە نموونەیەکی لێکۆڵینەوەی مەیدانیدا، توێژینەوەی (Empirical classroom analysis across 4 universities.)[SRC_1] نیشانی داوە کە ئەم میتۆدە کاریگەرە [SRC_99].`,
      addedExamplesSummary: ['نموونەی مەیدانیی چوار زانکۆ']
    })
  );

  assert.equal(enriched.accepted, true);
  assert.equal(enriched.status, 'enriched');
  assert.deepEqual(enriched.usedSourceIds, ['SRC_1']);
  assert.ok(!enriched.enrichedContent.includes('[SRC_99]'), 'Unverified source tags must be stripped');
  assert.ok(enriched.enrichedContent.includes('[SRC_1]'));
  assert.ok(enriched.enrichedContent.includes('[1]'));
  assert.ok(enriched.enrichedContent.includes('35%'));
});

test('Frontend ManuscriptEditorialService audits all chapters and enriches a chapter with grounded footnotes sequentially', async () => {
  const snapshots: Array<{ partId: number; reason: string }> = [];
  let savedCalls = 0;

  const injector = Injector.create({
    providers: [
      { provide: TerminologyGlossaryService, useValue: { entries: () => [], formatLockedForPrompt: () => [], auditTextConsistency: () => [] } },
      { provide: AcademicPublishingExportService, useClass: AcademicPublishingExportService },
      { provide: WorkspaceStoreService, useClass: WorkspaceStoreService },
      { provide: AcademicCitationInjectorService, useClass: AcademicCitationInjectorService },
      { provide: ChapterMemoryGuardService, useClass: ChapterMemoryGuardService },
      { provide: ScholarlyGroundingService, useClass: ScholarlyGroundingService },
      {
        provide: SourceRagPipelineService,
        useValue: { getCitationCandidates: () => [], retrieveRelevantContext: async () => '' }
      },
      {
        provide: ChapterRevisionHistoryService,
        useValue: {
          saveSnapshot: (_pid: string, partId: number, _c: string, reason: string) => {
            snapshots.push({ partId, reason });
          }
        }
      },
      {
        provide: EditorialCritiqueLoopService,
        useValue: { runDeterministicAudit: () => ({ partId: 1, analyzedAt: '', integrityBadge: 'strong', terminologyIssues: [], ungroundedClaims: [], repetitionFindings: [], overlapPercent: 0 }) }
      },
      { provide: CloudWorkspaceSyncService, useValue: { getRequestHeaders: async () => ({ 'Content-Type': 'application/json' }) } },
      { provide: WorkspaceWorkflowService, useValue: { saveBookToIdb: async () => { savedCalls += 1; } } },
      { provide: FrontendEditorialService, useClass: FrontendEditorialService }
    ]
  });

  const store = injector.get(WorkspaceStoreService);
  const editorial = runInInjectionContext(injector, () => injector.get(FrontendEditorialService));
  const grounding = injector.get(ScholarlyGroundingService);

  store.projectTitle.set('تاقیکردنەوەی ئەکادیمی');
  store.parts.set([
    {
      id: 1,
      title: 'بەشی یەكەم: بنەماكان',
      targetPages: 5,
      targetWords: 1500,
      content: 'لە سەر ئەم بابەتە حكومەت ئەکات و لە ئەنجام دا بۆچون و نیە تێیدایە [٢].',
      summary: '',
      wordCount: 15,
      lastFootnoteNum: 2,
      sourcesLedger: 'Sardar (2023)، «توێژینەوەی سەرەتایی»، گۆڤار.',
      status: 'completed'
    }
  ]);

  assert.equal(detectHighestManuscriptFootnote(store.parts()), 2);

  const audit = await editorial.auditAndFixAllManuscriptChapters(false);
  assert.ok(audit);
  assert.equal(audit.affectedChaptersCount, 1);
  assert.ok(store.parts()[0].content.includes('حکوومەت'));
  assert.ok(store.parts()[0].content.includes('لە ئەنجامدا'));
  assert.ok(store.parts()[0].content.includes('بۆچوون'));
  assert.equal(snapshots.length, 1);
  assert.equal(savedCalls, 1);

  // Stub fetch + grounding for enrichment test
  const origFetch = globalThis.fetch;
  grounding.fetchCredibleSources = async () => ({
    sources: [
      {
        id: 'SRC_1',
        title: 'Kurdish Academic Corpus Design',
        authors: ['R. Hasan'],
        year: '2025',
        venue: 'Kurdish Linguistics Review',
        doi: '10.9999/klr.2025',
        abstractSnippet: 'Corpus findings show 78% consistency gains.'
      }
    ],
    promptBlock: ''
  });
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        accepted: true,
        enrichedContent: `${store.parts()[0].content}\n\nبۆ نموونە، لە خوێندنەوەی مەیدانیدا (Corpus findings show 78% consistency gains.)[SRC_1] ئەم ڕێکارە پشتڕاست کراوەتەوە.`,
        addedExamplesSummary: ['نموونەی کۆرپەسی زمانی']
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const enrichRes = await editorial.enrichPartWithResearchAndSources(store.parts()[0]);
    assert.equal(enrichRes.accepted, true);
    assert.equal(enrichRes.updatedPart.lastFootnoteNum, 3, 'New footnote must continue sequentially after [٢]');
    assert.ok(enrichRes.updatedPart.content.includes('(Corpus findings show 78% consistency gains.)٣'));
    assert.ok(enrichRes.updatedPart.content.includes('[٣] R. Hasan'));
    assert.ok((enrichRes.updatedPart.sourcesLedger || '').includes('10.9999/klr.2025'));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('AcademicPublishingExportService detects Sorani spelling/grammar defects and clears after normalization', () => {
  const exporter = new AcademicPublishingExportService();
  const dirtyText = 'لە سەر ئەم بابەتە حكومەت ئەکات و نیە لەگەل بۆچون.';
  const dirtyReport = exporter.runPublicationReadinessAudit(
    {
      projectTitle: 'تاقیکردنەوە',
      subject: 'زمانەوانی',
      writingType: 'ماستەرنامە',
      academicLevel: 'ماستەر',
      coverPageMode: true,
      universityName: 'زانکۆ',
      researcherName: 'توێژەر',
      supervisorName: 'سەرپەرشتیار',
      publishYear: '٢٠٢٦',
      parts: [{ id: 1, title: 'بەشی ١', content: dirtyText, sourcesLedger: 'Author (2025). Title. Venue.' }]
    },
    300
  );
  const orthoBefore = dirtyReport.checks.find((c) => c.id === 'orthography');
  assert.ok(orthoBefore && orthoBefore.status !== 'pass');

  const cleaned = auditAndFixSoraniSpellingAndGrammar(dirtyText).text;
  const cleanReport = exporter.runPublicationReadinessAudit(
    {
      projectTitle: 'تاقیکردنەوە',
      subject: 'زمانەوانی',
      writingType: 'ماستەرنامە',
      academicLevel: 'ماستەر',
      coverPageMode: true,
      universityName: 'زانکۆ',
      researcherName: 'توێژەر',
      supervisorName: 'سەرپەرشتیار',
      publishYear: '٢٠٢٦',
      parts: [{ id: 1, title: 'بەشی ١', content: cleaned, sourcesLedger: 'Author (2025). Title. Venue.' }]
    },
    300
  );
  const orthoAfter = cleanReport.checks.find((c) => c.id === 'orthography');
  assert.equal(orthoAfter?.status, 'pass');
});

test('Books/theses ranking, inline HTML superscript parsing, memory guard, and footnote detection support (دارا دوو داری دیت)١', async () => {
  const { mergeAndRankAcademicPapers, classifyAcademicWorkType } = await import('../../src/services/academic-books-theses.helper.ts');
  const { renderInlineHtml } = await import('../../src/app/services/export-markdown-parser.helper.ts');

  assert.equal(classifyAcademicWorkType({ type: 'dissertation', title: 'PhD Dissertation on Linguistics' }), 'dissertation');
  assert.equal(classifyAcademicWorkType({ title: 'Master Thesis on Kurdish Morphology' }), 'thesis');
  assert.equal(classifyAcademicWorkType({ isbn: '9780190000001', title: 'Kurdish Literature' }), 'book');

  const ranked = mergeAndRankAcademicPapers(
    [
      {
        id: 'j1',
        title: 'Kurdish Discourse Study',
        authors: ['A. Writer'],
        publicationYear: 2021,
        sourceType: 'journal',
        source: 'openalex'
      },
      {
        id: 'd1',
        title: 'Kurdish Discourse Study Doctoral Dissertation',
        authors: ['B. Researcher'],
        publicationYear: 2023,
        abstract: 'Comprehensive PhD dissertation examining Kurdish academic discourse.',
        doi: '10.1000/phd.2023',
        university: 'Salahaddin University',
        sourceType: 'dissertation',
        source: 'openalex'
      },
      {
        id: 'b1',
        title: 'Kurdish Discourse Monograph',
        authors: ['C. Author'],
        publicationYear: 2022,
        isbn: '9781234567890',
        sourceType: 'book',
        source: 'googlebooks'
      }
    ],
    'Kurdish Discourse Study',
    5
  );
  assert.equal(ranked[0].id, 'd1', 'PhD dissertation with rich metadata must rank first');

  const html = renderInlineHtml('لە دەقەکەدا هاتووە (دارا دوو داری دیت)١.');
  assert.ok(html.includes('(دارا دوو داری دیت)<sup class="fn-sup">١</sup>.'), `Rendered HTML was: ${html}`);

  const guard = new ChapterMemoryGuardService();
  const orig = 'بەپێی سەرچاوە (دارا دوو داری دیت)١٢ و لە ئەنجامدا ڕێژەی 40% تۆمار کراوە.';
  const okRewrite = 'بەگوێرەی بەڵگە زانستییەکان (دارا دوو داری دیت)١٢ و لە کۆدا ڕێژەی 40% بەدی هاتووە.';
  const droppedFn = 'بەگوێرەی بەڵگە زانستییەکان (دارا دوو داری دیت) و لە کۆدا ڕێژەی 40% بەدی هاتووە.';
  assert.equal(guard.verifyHumanizedRewrite(orig, okRewrite).accepted, true);
  assert.equal(guard.verifyHumanizedRewrite(orig, droppedFn).accepted, false);
  assert.equal(detectHighestManuscriptFootnote([{ content: 'لێرەدا (دارا دوو داری دیت)١٢ هاتووە.' }]), 12);
});
