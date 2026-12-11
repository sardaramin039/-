import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeCronbachAlpha,
  computeSimpleLinearRegression,
  computeBoxPlotSummaries,
  buildSvgScatterPlot,
  buildSvgBoxPlot,
} from '../../src/app/services/psychometrics-regression.helper.ts';
import { EmpiricalDataChartService } from '../../src/app/services/empirical-data-chart.service.ts';
import {
  computeSentenceChunkSimilarity,
  runRagSimilarityAudit,
} from '../../src/app/services/similarity-auditor.helper.ts';
import {
  parseBibTeXEntries,
  parseRisEntries,
  importBibOrRisText,
  mergeCustomSourcesLines,
} from '../../src/app/services/bib-ris-importer.helper.ts';
import {
  buildLiveA4PreviewPages,
  LiveA4ManuscriptPreviewComponent,
} from '../../src/app/components/live-a4-manuscript-preview.component.ts';
import {
  PROPOSAL_WRITING_TYPE,
  buildThesisProposalParts,
} from '../../src/app/services/thesis-proposal.helper.ts';
import { AcademicOutlineArchitectService } from '../../src/app/services/academic-outline-architect.service.ts';
import { ReviewNotesDrawerComponent } from '../../src/app/components/review-notes-drawer.component.ts';

test('Strategic Upgrade 1: Cronbach Alpha, Simple Linear Regression, Scatter Plot, and Box Plot', () => {
  // Respondents x 4 Likert items
  const matrix = [
    [1, 1, 2, 1],
    [2, 2, 2, 3],
    [3, 3, 3, 3],
    [4, 4, 4, 4],
    [5, 5, 5, 5],
    [4, 5, 4, 4],
    [3, 3, 3, 2],
    [5, 5, 4, 5],
  ];
  const cronbach = computeCronbachAlpha(matrix);
  assert.ok(cronbach, 'Cronbach Alpha should be computed for >= 2 items');
  assert.equal(cronbach.itemsCount, 4);
  assert.equal(cronbach.respondentsCount, 8);
  assert.ok(cronbach.alpha >= 0.85, `Expected alpha >= 0.85, got ${cronbach.alpha}`);

  // Perfect linear Y = 10 + 3X
  const reg = computeSimpleLinearRegression(
    [1, 2, 3, 4, 5],
    [13, 16, 19, 22, 25],
    'کاتژمێری خوێندن',
    'نمرە'
  );
  assert.ok(reg);
  assert.equal(reg.intercept, 10);
  assert.equal(reg.slope, 3);
  assert.equal(reg.rSquared, 1);

  const boxes = computeBoxPlotSummaries([
    { label: 'A', values: [10, 12, 14, 16, 18, 20] },
    { label: 'B', values: [20, 22, 24, 26, 28, 30] },
  ]);
  assert.equal(boxes.length, 2);
  assert.equal(boxes[0].min, 10);
  assert.equal(boxes[0].max, 20);

  const scatterSvg = buildSvgScatterPlot(
    [
      { x: 1, y: 13 },
      { x: 2, y: 16 },
      { x: 3, y: 19 },
      { x: 4, y: 22 },
    ],
    'کاتژمێر',
    'نمرە',
    reg
  );
  assert.ok(scatterSvg.includes('<svg') && scatterSvg.includes('<circle') && scatterSvg.includes('<line'));

  const boxSvg = buildSvgBoxPlot(boxes, 'دابەشبوون');
  assert.ok(boxSvg.includes('<svg') && boxSvg.includes('<rect'));

  const svc = new EmpiricalDataChartService();
  const ds = svc.parseDelimitedData('گرووپ,Q1,Q2,Q3\nA,1,1,2\nA,2,2,2\nA,3,3,3\nB,4,4,4\nB,5,5,5\nB,4,5,4');
  assert.ok(ds.cronbachAlpha);
  assert.ok(ds.regressions.length >= 1);
  assert.ok(ds.boxPlots.length >= 2);
  const md = svc.buildAcademicMarkdownBlock(ds, 'ڕاپرسیی تاقیکردنەوە');
  assert.ok(md.includes("Cronbach’s Alpha"));
  assert.ok(md.includes('پاشەکشەی هێڵی'));
});

test('Strategic Upgrade 2: Visual RAG Similarity Auditor flags high overlap while distinguishing cited quotes', () => {
  const chunkText =
    'گەشەپێدانی ژێرخانی پەروەردە لە هەرێمی کوردستاندا پێویستی بە ڕێفۆرمی ستراتیژیی پرۆگرامەکانی خوێندن و ڕاهێنانی بەردەوامی مامۆستایان هەیە بەپێی پێوەرە نێودەوڵەتییەکان.';
  const uncitedSentence =
    'گەشەپێدانی ژێرخانی پەروەردە لە هەرێمی کوردستاندا پێویستی بە ڕێفۆرمی ستراتیژیی پرۆگرامەکانی خوێندن و ڕاهێنانی مامۆستایان هەیە';
  const citedSentence =
    'وەک توێژەر ئاماژەی پێکردووە: «گەشەپێدانی ژێرخانی پەروەردە لە هەرێمی کوردستاندا پێویستی بە ڕێفۆرمی ستراتیژیی پرۆگرامەکانی خوێندن هەیە» [1].';
  const originalSentence = 'ئەم بەشە شیکردنەوەیەکی نوێ و سەربەخۆ پێشکەش دەکات سەبارەت بە مێژووی ئەدەبی کوردی لە سەدەی نۆزدەدا.';

  const simPct = computeSentenceChunkSimilarity(
    uncitedSentence.split(/\s+/),
    chunkText.split(/\s+/)
  );
  assert.ok(simPct >= 65, `Expected high similarity >= 65, got ${simPct}`);

  const audit = runRagSimilarityAudit(
    [
      {
        id: 1,
        title: 'بەشی یەکەم',
        content: `${uncitedSentence}. ${citedSentence} ${originalSentence}`
      }
    ],
    [{ id: 'chunk_1', fileName: 'education-reform.pdf', pageNumber: 14, text: chunkText }]
  );

  assert.equal(audit.flaggedSentences.length, 2);
  const uncitedFlag = audit.flaggedSentences.find((m) => !m.citedInSentence);
  const citedFlag = audit.flaggedSentences.find((m) => m.citedInSentence);
  assert.ok(uncitedFlag && uncitedFlag.severity === 'high');
  assert.equal(uncitedFlag.matchedFileName, 'education-reform.pdf');
  assert.equal(uncitedFlag.matchedPageNumber, 14);
  assert.ok(citedFlag);
});

test('Strategic Upgrade 3: BibTeX & RIS Importer parses Zotero/EndNote exports cleanly and merges without duplicates', () => {
  const bibRaw = `
@article{Barzani2024,
  author = {Barzani, Azad and Karim, Shirin},
  title = {{Kurdish} Academic Discourse in Higher Education},
  journal = {Journal of Kurdistan Studies},
  year = {2024},
  volume = {12},
  pages = {45--68},
  doi = {10.1234/jks.2024.12}
}`;
  const bibEntries = parseBibTeXEntries(bibRaw);
  assert.equal(bibEntries.length, 1);
  assert.equal(bibEntries[0].key, 'Barzani2024');
  assert.equal(bibEntries[0].year, '2024');
  assert.ok(bibEntries[0].formattedAcademicLine.includes('Kurdish Academic Discourse'));
  assert.ok(bibEntries[0].formattedAcademicLine.includes('DOI: 10.1234/jks.2024.12'));

  const risRaw = [
    'TY  - BOOK',
    'AU  - سەڵاحەدین، دلێر',
    'TI  - ڕێبازەکانی توێژینەوەی زانستی',
    'PY  - 2023',
    'PB  - دەزگای چاپ و پەخشی ئەکادیمی',
    'ER  - '
  ].join('\n');
  const risEntries = parseRisEntries(risRaw);
  assert.equal(risEntries.length, 1);
  assert.equal(risEntries[0].year, '2023');
  assert.ok(risEntries[0].formattedAcademicLine.includes('ڕێبازەکانی توێژینەوەی زانستی'));

  const imported = importBibOrRisText(risRaw, 'refs.ris');
  assert.equal(imported.format, 'ris');
  const merged = mergeCustomSourcesLines(imported.mergedCustomSourcesBlock, imported.mergedCustomSourcesBlock);
  assert.equal(merged.split('\n').length, 1, 'Duplicate reference lines must be deduplicated');
});

test('Strategic Upgrade 4: Live A4 Manuscript Preview generates cover, TOC, parsed chapters, footnotes, and bibliography', () => {
  assert.equal(typeof LiveA4ManuscriptPreviewComponent, 'function');
  const pages = buildLiveA4PreviewPages({
    projectTitle: 'فەلسەفەی زمان لە ئەدەبی هاوچەرخدا',
    subject: 'فەلسەفە و هزر',
    writingType: 'ماستەرنامە',
    academicLevel: 'ماستەر',
    coverPageMode: true,
    universityTemplateId: 'sulaimani',
    universityName: 'زانکۆی سلێمانی',
    researcherName: 'ئارام محەمەد',
    supervisorName: 'پ.د. ڕێبوار',
    publishYear: '٢٠٢٦',
    parts: [
      {
        id: 1,
        title: 'بەشی یەکەم: چوارچێوەی تیۆری',
        content: '## ١.١ پێناسەی زمان\n\nزمان بنەمای هزرینە [1].\n\n### پەراوێزەکانی ئەم بەشە\n[1] ئەحمەد، کەمال (٢٠٢٢). فەلسەفەی زمان، ل. ٤٤.',
        wordCount: 15,
        sourcesLedger: '1. ئەحمەد، کەمال (٢٠٢٢). فەلسەفەی زمان.'
      }
    ]
  });

  assert.equal(pages.length, 4);
  assert.deepEqual(pages.map((p) => p.kind), ['cover', 'toc', 'chapter', 'bibliography']);
  assert.equal(pages[2].footnotes?.length, 1);
  assert.equal(pages[2].footnotes?.[0].num, 1);
});

test('Strategic Upgrade 5: Thesis Proposal preset and Supervisor Review Notes work seamlessly', () => {
  assert.equal(typeof ReviewNotesDrawerComponent, 'function');
  const architect = new AcademicOutlineArchitectService();
  const proposalParts = architect.buildStructuredInitialParts({
    projectTitle: 'کاریگەریی ژیریی دەستکرد لەسەر فێربوونی زمان',
    subject: 'پەروەردە و فێرکردن',
    writingType: PROPOSAL_WRITING_TYPE,
    academicLevel: 'ماستەر',
    researchMethod: 'میتۆدی وەسفی + میتۆدی شیکاری',
    totalPages: 18,
    count: 6,
    customOutlineMode: false,
    customOutlineText: ''
  });

  assert.equal(proposalParts.length, 6);
  assert.ok(proposalParts.some((p) => p.title.includes('پێشینەی توێژینەوەکان')));
  assert.ok(proposalParts.some((p) => p.subBranches?.some((b) => b.includes('Gantt Chart'))));

  const prompt = architect.buildAiOutlinePrompt({
    projectTitle: 'کاریگەریی ژیریی دەستکرد',
    subject: 'پەروەردە و فێرکردن',
    writingType: PROPOSAL_WRITING_TYPE,
    academicLevel: 'ماستەر',
    researchMethod: 'میتۆدی وەسفی',
    count: 6
  });
  assert.ok(prompt.includes('Proposal'));

  const direct = buildThesisProposalParts({
    projectTitle: 'تێزی تاقیکردنەوە',
    subject: 'زانستە پەتییەکان',
    academicLevel: 'دکتۆرا',
    researchMethod: 'تاقیکاری',
    totalPages: 20
  });
  assert.equal(direct.length, 6);
});
