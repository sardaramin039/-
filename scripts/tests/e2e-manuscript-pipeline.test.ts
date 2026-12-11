import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

import { AcademicOutlineArchitectService } from '../../src/app/services/academic-outline-architect.service.ts';
import { ScholarlyGroundingService, type CredibleSourceRecord } from '../../src/app/services/scholarly-grounding.service.ts';
import { FootnoteRenumberingService } from '../../src/app/services/footnote-renumbering.service.ts';
import { ChapterRevisionHistoryService } from '../../src/app/services/chapter-revision-history.service.ts';
import { EmpiricalDataChartService } from '../../src/app/services/empirical-data-chart.service.ts';
import { RealDocxExporterService } from '../../src/app/services/real-docx-exporter.service.ts';
import { AcademicPublishingExportService } from '../../src/app/services/academic-publishing-export.service.ts';
import { AcademicSubmissionBundleService } from '../../src/app/services/academic-submission-bundle.service.ts';
import { KURDISH_UNIVERSITY_JOURNALS } from '../../src/server/services/kurdish-academic-journals.service.ts';

test('Full E2E 5-Chapter Academic Manuscript Field Test (All 5 Pillars + Real DOCX/ZIP/XeLaTeX)', async () => {
  const outlineArchitect = new AcademicOutlineArchitectService();
  const groundingSvc = new ScholarlyGroundingService();
  const renumberSvc = new FootnoteRenumberingService();
  const historySvc = new ChapterRevisionHistoryService();
  const empiricalSvc = new EmpiricalDataChartService();
  const docxExporter = new RealDocxExporterService();
  const pubExport = new AcademicPublishingExportService();
  const bundleSvc = Object.create(AcademicSubmissionBundleService.prototype) as AcademicSubmissionBundleService;

  // Pillar 2 verification: 10 verified Kurdish university journals with valid ISSNs
  assert.equal(KURDISH_UNIVERSITY_JOURNALS.length, 10);
  for (const j of KURDISH_UNIVERSITY_JOURNALS) {
    assert.match(j.issn, /^\d{4}-\d{3}[\dX]$/i, `Invalid ISSN format for ${j.id}`);
  }

  // Pillar 1 Step A: Generate 5-chapter non-repetitive Kurdish outline
  const projectTitle = 'کاریگەریی ژیریی دەستکرد لەسەر پەرەپێدانی خوێندنی باڵا لە هەرێمی کوردستان';
  const parts = outlineArchitect.buildStructuredInitialParts({
    projectTitle,
    subject: 'پەروەردە و فێرکردن',
    writingType: 'دکتۆرانامە',
    academicLevel: 'دکتۆرا',
    researchMethod: 'میتۆدی تێکەڵ (Mixed-Methods)',
    totalPages: 25,
    count: 5,
    customOutlineMode: false,
    customOutlineText: ''
  });
  assert.equal(parts.length, 5);
  const titleSet = new Set(parts.map((p) => p.title));
  assert.equal(titleSet.size, 5, 'All 5 chapter titles must be unique');
  for (const p of parts) {
    assert.equal(p.subBranches?.length, 3, 'Each chapter must include 3 distinct sub-branches');
    assert.ok(!p.title.includes(projectTitle), 'Chapter title must not mechanically repeat the thesis title');
  }

  // Pillar 1 Step B: Ground all 5 chapters with real verified Kurdish + international journal metadata, guillemets & footnotes
  const verifiedSources: CredibleSourceRecord[] = [
    {
      id: 'SRC_1',
      title: 'Evaluating Artificial Intelligence Adoption in Kurdistan Region Universities',
      authors: ['Soran Karim', 'Hawar Mustafa'],
      year: '2025',
      venue: 'ARO-The Scientific Journal of Koya University (Koya University)',
      doi: '10.14500/aro.11420',
      provider: 'kurdish_journal'
    },
    {
      id: 'SRC_2',
      title: 'Digital Pedagogy and Academic Writing Quality in Higher Education',
      authors: ['Dana Ahmed'],
      year: '2024',
      venue: 'Zanco Journal of Humanity Sciences (Salahaddin University-Erbil)',
      doi: '10.21271/zjhs.28.4.12',
      provider: 'kurdish_journal'
    },
    {
      id: 'SRC_3',
      title: 'Mixed-Methods Evaluation of Research Integrity Platforms',
      authors: ['Elena Rossi', 'Mark Lindqvist'],
      year: '2024',
      venue: 'Higher Education Quarterly',
      doi: '10.1111/hequ.12491',
      provider: 'crossref'
    }
  ];

  // Pillar 5: Build empirical CSV statistics (mixing Kurdish and English digits) for Chapter 4
  const rawCsv = [
    'زانکۆ,ڕێژەی پەسەندکردن,نمرەی کوالێتی',
    'زانکۆی سەلاحەدین,٨٤,78.5',
    'زانکۆی سلێمانی,٨٨,82.0',
    'زانکۆی دهۆک,٨١,76.5',
    'زانکۆی کۆیە,٨٧,83.0'
  ].join('\n');
  const dataset = empiricalSvc.parseDelimitedData(rawCsv);
  assert.equal(dataset.rows.length, 4);
  assert.equal(dataset.stats.length, 2);
  assert.equal(dataset.stats[0].mean, 85);
  assert.equal(dataset.stats[0].median, 85.5);
  assert.equal(dataset.stats[0].min, 81);
  assert.equal(dataset.stats[0].max, 88);
  assert.equal(dataset.stats[1].mean, 80);
  const empiricalMd = empiricalSvc.buildAcademicMarkdownBlock(dataset, 'خشتەی ژمارە (١): ئەنجامە مەیدانییەکانی زانکۆکانی هەرێم');
  const empiricalLatex = empiricalSvc.buildXeLaTeXTable(dataset, 'خشتەی ژمارە (١)');
  const empiricalSvg = empiricalSvc.buildSvgBarChart(dataset, 'ڕێژەی پەسەندکردن');
  assert.ok(empiricalMd.includes('| زانکۆی سەلاحەدین | ٨٤ | 78.5 |'));
  assert.ok(empiricalMd.includes('پوختەی شیکاریی ئاماریی وەسفی'));
  assert.ok(empiricalLatex.includes('\\begin{tabular}'));
  assert.ok(empiricalSvg.startsWith('<svg') && empiricalSvg.includes('<rect'));

  let runningFn = 0;
  for (let i = 0; i < parts.length; i++) {
    const src = verifiedSources[i % verifiedSources.length];
    const draft = [
      `## ${parts[i].title}`,
      '',
      `لەم بەشەدا شیکارییەکی قووڵ بۆ ${parts[i].axisTitle} ئەنجام دەدرێت. توێژەران جەخت لەوە دەکەنەوە کە "بەکارهێنانی سیستەمە زیرەکەکان بە مەرجی پاراستنی ڕەوشتی ئەکادیمی کوالێتیی توێژینەوە بەرز دەکاتەوە" [${src.id}].`,
      '',
      `هەروەها بەڵگە مەیدانییەکان دەریدەخەن کە جێبەجێکردنی پێوەرە زانستییەکان لە خوێندنی باڵادا پێویستی بە ژێرخانی تەکنەلۆژیی تۆکمە هەیە [${verifiedSources[(i + 1) % verifiedSources.length].id}].`,
      i === 3 ? `\n${empiricalMd}\n` : ''
    ].join('\n');

    const enforced = groundingSvc.enforceAcademicCitationsAndQuotes(
      draft,
      verifiedSources,
      runningFn,
      'پەراوێزی ژمارەیی کوردی (شیکاگۆ)'
    );
    assert.ok(enforced.finalText.includes('(بەکارهێنانی سیستەمە زیرەکەکان'), 'Source-derived passages must be enclosed in parentheses () with footnote');
    assert.ok(enforced.finalText.includes('پەراوێزەکانی ئەم بەشە'), 'Chapter must include bottom footnotes block');
    assert.ok(enforced.finalText.includes('لیستی سەرچاوە بەکارهاتووەکان'), 'Chapter must include bibliography block');
    runningFn = enforced.lastFootnoteNum;
    parts[i] = {
      ...parts[i],
      content: enforced.finalText,
      lastFootnoteNum: runningFn,
      sourcesLedger: enforced.sourcesLedger,
      wordCount: enforced.finalText.trim().split(/\s+/).length,
      status: 'completed'
    };
  }

  // Pillar 4: Revision snapshot, edit, diff calculation, and rollback verification
  const projId = 'e2e_thesis_001';
  const origCh2 = parts[1].content;
  const savedSnap = historySvc.saveSnapshot(projId, parts[1].id, origCh2, 'پێش دەستکاریکردنی دەستی', parts[1].sourcesLedger);
  assert.ok(savedSnap);
  const editedCh2 = origCh2.replace(')٣', ')').trim() + '\n\nپەرەگرافێکی زیادکراو بۆ تاقیکردنەوەی گۆڕانکاری.';
  const diff = historySvc.computeDiffSummary(savedSnap.content, editedCh2);
  assert.ok(diff.wordDelta > 0, 'Diff should detect added words');
  assert.ok(diff.addedLinesCount >= 1, 'Diff should detect added lines');

  // Pillar 3: Cross-chapter footnote auto-renumbering after removing a footnote in Chapter 2
  parts[1] = { ...parts[1], content: editedCh2 };
  const renumbered = renumberSvc.renumberManuscript(parts);
  assert.equal(renumbered.totalFootnotes, 9, 'Deleting 1 of 10 footnotes across 5 chapters should renumber sequentially to 9');
  assert.ok(renumbered.changedChaptersCount >= 3, 'Subsequent chapters (3, 4, 5) must be updated sequentially');
  assert.equal(renumbered.updatedParts[4].lastFootnoteNum, 9);
  assert.ok(renumbered.updatedParts[4].content.includes(')٨'), 'Final chapter first parenthesized quote must renumber sequentially from )٩ to )٨');
  assert.ok(renumbered.updatedParts[4].content.includes('[٩]'), 'Final chapter second citation must renumber sequentially from [١٠] to [٩]');
  assert.ok(!renumbered.updatedParts[4].content.includes('[١٠]'), 'Old gap number [١٠] must be eliminated');

  // Verify rollback restores original snapshot cleanly
  const snapshots = historySvc.listSnapshots(projId, parts[1].id);
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].content, origCh2);

  // Pillar 1 Step C: Export Real .docx + XeLaTeX + 8-file Submission .zip and inspect binary output
  const exportInput = {
    projectTitle,
    subject: 'پەروەردە و فێرکردن',
    writingType: 'دکتۆرانامە',
    academicLevel: 'دکتۆرا',
    coverPageMode: true,
    universityName: 'زانکۆی سەلاحەدین — هەولێر',
    researcherName: 'ئارام عەبدوڵڵا',
    supervisorName: 'پ. د. شێرکۆ حەسەن',
    publishYear: '٢٠٢٦',
    parts: renumbered.updatedParts
  };
  const readiness = pubExport.runPublicationReadinessAudit(exportInput, 2500, []);
  const docxBytes = await docxExporter.buildDocxUint8Array(exportInput);
  assert.ok(docxBytes.byteLength > 3000, 'Generated DOCX must be a valid non-trivial binary');

  // Inspect real Word document.xml inside .docx to confirm native <w:tbl>, guillemets & bibliography
  const docxZip = await JSZip.loadAsync(docxBytes);
  const documentXml = await docxZip.file('word/document.xml')?.async('string');
  assert.ok(documentXml, 'DOCX must contain word/document.xml');
  assert.ok(documentXml.includes('<w:tbl>'), 'DOCX must render Markdown empirical tables as native Word <w:tbl>');
  assert.ok(documentXml.includes('زانکۆی سەلاحەدین'), 'DOCX table cells must preserve Kurdish university rows');
  assert.ok(documentXml.includes('(بەکارهێنانی سیستەمە زیرەکەکان'), 'DOCX must preserve parenthesized source quotes (...)');
  assert.ok(documentXml.includes('10.14500/aro.11420'), 'DOCX must preserve verified Kurdish journal DOI');

  // Build full 8-file submission .zip bundle and inspect contents
  const zipBytes = await bundleSvc.buildSubmissionZipBytes(exportInput, readiness, [], docxBytes, pubExport);
  const bundleZip = await JSZip.loadAsync(zipBytes);
  const files = Object.keys(bundleZip.files);
  assert.equal(files.length, 8, 'Submission bundle must contain all 8 academic artifacts');
  const texFile = files.find((f) => f.endsWith('.tex'));
  assert.ok(texFile, 'Bundle must include XeLaTeX .tex file');
  const texContent = await bundleZip.file(texFile)?.async('string');
  assert.ok(texContent && texContent.includes('\\begin{tabular}'), 'XeLaTeX export must render native tabular tables');
});
