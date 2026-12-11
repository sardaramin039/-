import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';

import { AcademicPublishingExportService } from '../../src/app/services/academic-publishing-export.service.ts';

const sampleParts = [
  {
    id: 1,
    title: 'بەشی یەکەم: چوارچێوەی تیۆری و بنەماکان (100% & #1)',
    content: '# پێشەکی\n\n## چەمکی سەرەکی\nتوێژینەوەکە شیکاریی قووڵی **گوتاری زانستی** دەکات بە ڕێژەی 95% و هێمای $ و _ [1].\n\n### وردەکاریی مەنهەجی\nپێوەرەکان بە وردی پشتڕاستکراون.',
    wordCount: 500,
    sourcesLedger: [
      '1. Dr. Soran Karim (2024). "Kurdish Academic Discourse & Methodology". Journal of Kurdish Studies. 10.1016/j.lingua.2024.103098',
      '- د. هێمن ئەحمەد (2022). «ڕێزمانی زانستی و گوتاری ئەکادیمی». هەولێر: چاپخانەی زانکۆ.'
    ].join('\n')
  },
  {
    id: 2,
    title: 'بەشی دووەم: شیکاریی مەیدانی',
    content: 'ئەنجامەکان دەریدەخەن کە ڕەسەنایەتیی زمانەوانی پەیوەندییەکی ڕاستەوخۆی بە یەکگرتوویی زاراوەکانەوە هەیە [2].',
    wordCount: 450,
    sourcesLedger: [
      '1. Dr. Soran Karim (2024). "Kurdish Academic Discourse & Methodology". Journal of Kurdish Studies. 10.1016/j.lingua.2024.103098',
      '2. Azad Omar (2023). "Terminology Consistency in Sorani Theses". Sulaimani University Press.'
    ].join('\n')
  }
];

const sampleInput = {
  projectTitle: 'شیکاریی گوتاری ئەکادیمیی کوردی',
  subject: 'زمانەوانی و ڕێزمان',
  writingType: 'دکتۆرانامە',
  academicLevel: 'دکتۆرا',
  coverPageMode: true,
  universityName: 'زانکۆی کوردستان',
  researcherName: 'د. ئارام کوردستانی',
  supervisorName: 'پ.د. شێرزاد عەلی',
  publishYear: '٢٠٢٦',
  parts: sampleParts
};

test('AcademicPublishingExportService deduplicates consolidated references across chapters', () => {
  const svc = new AcademicPublishingExportService();
  const sources = svc.collectUniqueSources(sampleParts);
  assert.equal(sources.length, 3);
  assert.ok(sources[0].startsWith('Dr. Soran Karim'));
  assert.ok(sources[1].startsWith('د. هێمن ئەحمەد'));
});

test('AcademicPublishingExportService builds valid BibTeX and RIS outputs with extracted metadata and DOI', () => {
  const svc = new AcademicPublishingExportService();
  const bib = svc.buildBibTeX(sampleParts);
  assert.ok(bib.includes('@misc{drsorankarim2024_1,'));
  assert.ok(bib.includes('year   = {2024},'));
  assert.ok(bib.includes('doi    = {10.1016/j.lingua.2024.103098},'));

  const ris = svc.buildRis(sampleParts);
  assert.ok(ris.includes('TY  - GEN'));
  assert.ok(ris.includes('PY  - 2024'));
  assert.ok(ris.includes('DO  - 10.1016/j.lingua.2024.103098'));
  assert.ok(ris.includes('ER  -'));
});

test('AcademicPublishingExportService generates RTL XeLaTeX with escaped special characters and bibliography', () => {
  const svc = new AcademicPublishingExportService();
  const tex = svc.buildXeLaTeX(sampleInput);
  assert.ok(tex.includes('\\usepackage{polyglossia}'));
  assert.ok(tex.includes('\\newfontfamily\\arabicfont[Script=Arabic]{Vazirmatn}'));
  assert.ok(tex.includes('\\maketitle'));
  assert.ok(tex.includes('100\\% \\& \\#1'));
  assert.ok(tex.includes('95\\%'));
  assert.ok(tex.includes('\\$'));
  assert.ok(tex.includes('\\_'));
  assert.ok(tex.includes('\\chapter*{لیستی سەرچاوەکان و ژێدەرەکان}'));
  assert.ok(tex.includes('\\end{document}'));
});

test('AcademicPublishingExportService generates Academic Markdown with RTL YAML frontmatter and TOC', () => {
  const svc = new AcademicPublishingExportService();
  const md = svc.buildAcademicMarkdown(sampleInput);
  assert.ok(md.startsWith('---\n'));
  assert.ok(md.includes('dir: rtl'));
  assert.ok(md.includes('lang: ckb'));
  assert.ok(md.includes('## پێڕستی بەشەکان'));
  assert.ok(md.includes('# لیستی سەرچاوەکان و ژێدەرەکان'));
});

test('AcademicPublishingExportService readiness audit flags incomplete/dirty manuscripts and passes clean complete ones', () => {
  const svc = new AcademicPublishingExportService();

  const dirtyReport = svc.runPublicationReadinessAudit(
    {
      ...sampleInput,
      researcherName: '',
      parts: [
        {
          id: 1,
          title: 'بەشی یەکەم',
          content: 'كوردى كوردى كوردى كوردى كوردى كوردى عربي عربي عربي عربي عربي عربي',
          wordCount: 12,
          sourcesLedger: ''
        },
        { id: 2, title: 'بەشی دووەم', content: '', wordCount: 0, sourcesLedger: '' }
      ]
    },
    1000,
    []
  );
  assert.equal(dirtyReport.readyForSubmission, false);
  assert.equal(dirtyReport.checks.find((c) => c.id === 'orthography')?.status, 'fail');
  assert.equal(dirtyReport.checks.find((c) => c.id === 'sources')?.status, 'fail');
  assert.equal(dirtyReport.checks.find((c) => c.id === 'word_budget')?.status, 'fail');
  assert.equal(dirtyReport.checks.find((c) => c.id === 'metadata')?.status, 'warn');

  const cleanReport = svc.runPublicationReadinessAudit(sampleInput, 1000, [
    {
      id: 't1',
      kurdish: 'گوتاری ئەکادیمی',
      foreign: 'Academic Discourse',
      locked: true,
      sourceChapterId: 1,
      updatedAt: new Date().toISOString()
    }
  ]);
  assert.equal(cleanReport.readyForSubmission, true);
  assert.equal(cleanReport.passedCount, 7);
  assert.equal(cleanReport.totalChecks, 7);
  assert.equal(cleanReport.uniqueSourcesCount, 3);
  assert.equal(cleanReport.lockedTermsCount, 1);
});

test('AcademicSubmissionBundleService sanitizes Sorani orthography across all parts so readiness upgrades to pass', async () => {
  const { AcademicSubmissionBundleService } = await import('../../src/app/services/academic-submission-bundle.service.ts');
  const exportSvc = new AcademicPublishingExportService();
  const bundleProto = AcademicSubmissionBundleService.prototype;

  const dirtyParts = [
    {
      id: 1,
      title: 'بەشی یەکەم: زمانى كوردى',
      content: 'دەقى عربي و كوردى بە شێوەى فەرمى.',
      wordCount: 500,
      sourcesLedger: sampleParts[0].sourcesLedger
    }
  ];

  const sanitized = bundleProto.sanitizeManuscriptOrthography(dirtyParts);
  assert.ok(sanitized.totalReplacements >= 6);
  assert.equal(sanitized.affectedPartsCount, 1);
  assert.equal(sanitized.cleanedParts[0].title, 'بەشی یەکەم: زمانی کوردی');
  assert.ok(!/[يكى]/.test(sanitized.cleanedParts[0].content));

  const postReport = exportSvc.runPublicationReadinessAudit({ ...sampleInput, parts: sanitized.cleanedParts }, 500, []);
  assert.equal(postReport.checks.find((c) => c.id === 'orthography')?.status, 'pass');
});

test('AcademicSubmissionBundleService builds glossary CSV, readiness Markdown, and complete 8-file .zip bundle with real .docx', async () => {
  const [{ default: JSZip }, { RealDocxExporterService }, { AcademicSubmissionBundleService }] = await Promise.all([
    import('jszip'),
    import('../../src/app/services/real-docx-exporter.service.ts'),
    import('../../src/app/services/academic-submission-bundle.service.ts')
  ]);

  const exportSvc = new AcademicPublishingExportService();
  const docxSvc = new RealDocxExporterService();
  const bundleProto = AcademicSubmissionBundleService.prototype;

  const glossary = [
    {
      id: 't1',
      kurdish: 'گوتاری ئەکادیمی',
      foreign: 'Academic "Discourse"',
      locked: true,
      sourceChapterId: 1,
      updatedAt: '2026-11-24T00:00:00.000Z'
    }
  ];

  const report = exportSvc.runPublicationReadinessAudit(sampleInput, 1000, glossary);
  const csv = bundleProto.buildGlossaryCsv(glossary);
  assert.ok(csv.startsWith('\ufeff'));
  assert.ok(csv.includes('"Academic ""Discourse"""'));

  const mdReport = bundleProto.buildReadinessMarkdownReport(sampleInput, report);
  assert.ok(mdReport.includes('ڕاپۆرتی پشکنینی پێش پێشکەشکردن'));
  assert.ok(mdReport.includes('تێپەڕیو (PASS)'));

  const docxBytes = await docxSvc.buildDocxUint8Array(sampleInput);
  assert.ok(docxBytes.byteLength > 2000);

  const zipBytes = await bundleProto.buildSubmissionZipBytes(sampleInput, report, glossary, docxBytes, exportSvc);
  const loaded = await JSZip.loadAsync(zipBytes);
  const fileNames = Object.keys(loaded.files);

  assert.equal(fileNames.length, 8);
  assert.ok(fileNames.some((n) => n.endsWith('.docx')));
  assert.ok(fileNames.some((n) => n.endsWith('.tex')));
  assert.ok(fileNames.some((n) => n.endsWith('.bib')));
  assert.ok(fileNames.some((n) => n.endsWith('.ris')));
  assert.ok(fileNames.some((n) => n.endsWith('.md') && !n.includes('READINESS_REPORT')));
  assert.ok(fileNames.includes('glossary.csv'));
  assert.ok(fileNames.includes('READINESS_REPORT.md'));
  assert.ok(fileNames.includes('readiness-audit.json'));
});

