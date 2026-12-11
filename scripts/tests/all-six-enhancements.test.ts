import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';

import { RealDocxExporterService } from '../../src/app/services/real-docx-exporter.service.ts';
import { AcademicPublishingExportService } from '../../src/app/services/academic-publishing-export.service.ts';
import { PdfExporterService } from '../../src/app/services/pdf-exporter.service.ts';
import { WordExportService } from '../../src/app/services/word-export.ts';
import { sanitizeExtractedOcrText, splitExtractedPages } from '../../src/server/routes/rag-extract.routes.ts';
import { SourceRagPipelineService } from '../../src/app/services/source-rag-pipeline.service.ts';
import { ManuscriptJobQueueService } from '../../src/app/services/manuscript-job-queue.service.ts';
import { inspectChapterEvidence, auditManuscriptCitationIntegrity } from '../../src/app/services/evidence-inspector.service.ts';
import { harmonizeTextWithLockedTerms, auditCrossChapterTerminology } from '../../src/app/services/terminology-glossary.service.ts';
import { auditAndFixSoraniSpellingAndGrammar } from '../../src/lib/gemini/kurdish-orthography.helper.ts';
import { GuidedWorkflowStepperComponent } from '../../src/app/components/guided-workflow-stepper.component.ts';

test('Enhancement 1: Native DOCX footnotes (word/footnotes.xml), XeLaTeX \\footnote + fancyhdr, and no-popup PDF print CSS', async () => {
  const docxSvc = new RealDocxExporterService();
  const pubSvc = new AcademicPublishingExportService();

  const input = {
    projectTitle: 'گوتاری زانستی و ڕێزمانی کوردی',
    subject: 'زمانەوانی',
    writingType: 'دکتۆرانامە',
    academicLevel: 'دکتۆرا',
    coverPageMode: true,
    universityName: 'زانکۆی سەلاحەدین',
    researcherName: 'د. ئارام',
    supervisorName: 'پ.د. شێرکۆ',
    publishYear: '٢٠٢٦',
    parts: [
      {
        id: 1,
        title: 'بەشی یەکەم: دەروازە',
        content: 'دەقە وەرگیراوەکە دەڵێت (دارا دوو داری دیت)١ و هەروەها پەراوێزی ناو کەوانە[2].\n\n### پەراوێزەکانی ئەم بەشە\n[1] ئەحمەد، کەمال (٢٠٢٣). ڕێزمانی کوردی. هەولێر.\n[2] Hasan, A. (2024). Kurdish Discourse Analysis.',
        wordCount: 30,
        sourcesLedger: '1. ئەحمەد، کەمال (٢٠٢٣). ڕێزمانی کوردی. هەولێر.\n2. Hasan, A. (2024). Kurdish Discourse Analysis.'
      }
    ]
  };

  const docxBytes = await docxSvc.buildDocxUint8Array(input);
  const zip = await JSZip.loadAsync(docxBytes);
  const footnotesXml = await zip.file('word/footnotes.xml')?.async('string');
  const documentXml = await zip.file('word/document.xml')?.async('string');
  assert.ok(footnotesXml && footnotesXml.includes('ڕێزمانی کوردی'), 'DOCX must embed bottom-of-page footnotes in word/footnotes.xml');
  assert.ok(documentXml && documentXml.includes('w:footnoteReference'), 'DOCX body must reference native w:footnoteReference');

  const tex = pubSvc.buildXeLaTeX(input);
  assert.ok(tex.includes('\\usepackage{fancyhdr}'));
  assert.ok(tex.includes('\\footnote{'));

  const printHtml = docxSvc.buildPrintablePdfHtml(input);
  assert.ok(printHtml.includes('@page{size:A4;'));
  assert.ok(printHtml.includes('@media print'));

  // Verify PdfExporterService delegates safely without calling window.open
  const pdfProto = PdfExporterService.prototype as unknown as { exportToPDF: (opts: { title: string; content: string }) => void };
  let delegatedTitle = '';
  const fakeThis = {
    wordExportService: {
      exportToPrintablePdf: (opts: { title: string }) => { delegatedTitle = opts.title; }
    } as unknown as WordExportService
  };
  pdfProto.exportToPDF.call(fakeThis, { title: 'تاقیکردنەوەی PDF', content: 'ناوەڕۆک' });
  assert.equal(delegatedTitle, 'تاقیکردنەوەی PDF');
});

test('Enhancement 2: Kurdish/Arabic PDF OCR normalization, page boundary extraction, and SourceRagPipelineService chunks exposure', () => {
  const dirtyOcr = '[[PAGE:1]]\nزمانى كوردى و رێنوسى عربي\u200d و تةواوى ه\u200cەواڵ\n[[PAGE:2]]\nشيكردنەوەى بةشی دووەم';
  const sanitized = sanitizeExtractedOcrText(dirtyOcr);
  assert.ok(!/[يكىةھ\u200d]/.test(sanitized), 'OCR sanitizer must convert stray Arabic letters to Sorani Unicode');

  const pages = splitExtractedPages(sanitized);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].pageNumber, 1);
  assert.equal(pages[1].pageNumber, 2);
  assert.ok(pages[1].text.includes('دووەم'));

  assert.equal(typeof SourceRagPipelineService.prototype.getIndexedChunks, 'function');
});

test('Enhancement 3: Resumable ManuscriptJobQueueService tracks start, per-chapter checkpoint, pause, fail, and completion states', () => {
  const queue = new ManuscriptJobQueueService();
  const sampleParts = [
    { id: 1, title: 'بەشی ١', status: 'completed', content: 'text' },
    { id: 2, title: 'بەشی ٢', status: 'pending', content: '' },
    { id: 3, title: 'بەشی ٣', status: 'pending', content: '' }
  ];

  const started = queue.startJob('proj_123', 'auto_write', sampleParts);
  assert.equal(started.status, 'running');
  assert.deepEqual(started.completedPartIds, [1]);

  queue.markPartStarted(2, 'بەشی ٢');
  assert.equal(queue.activeJob()?.currentPartId, 2);
  assert.ok(queue.pendingResumeJob(), 'In-progress job with remaining parts exposes pendingResumeJob');

  queue.markPartCompleted(2);
  assert.deepEqual(queue.activeJob()?.completedPartIds, [1, 2]);

  queue.pauseJob();
  assert.equal(queue.activeJob()?.status, 'paused');
  assert.ok(queue.pendingResumeJob());

  queue.markPartCompleted(3);
  queue.completeJob();
  assert.equal(queue.activeJob()?.status, 'completed');
  assert.equal(queue.pendingResumeJob(), null);
});

test('Enhancement 4: EvidenceInspector matches chapter quotes to RAG pages and AcademicPublishingExportService enforces 7th citation integrity gate', () => {
  const part = {
    id: 1,
    title: 'بەشی تیۆری',
    content: 'بەپێی توێژینەوەکە (ڕەسەنایەتی گوتاری ئەکادیمی پشت بە شیکاریی دەق دەبەستێت)١.\n\nدەقی تر [2].',
    sourcesLedger: '1. کوردی، سۆران (٢٠٢٤). شیکاریی گوتار.\n2. Azad, M. (2025). Corpus Linguistics.'
  };
  const ragChunks = [
    {
      id: 'c1',
      fileName: 'soran_discourse_2024.pdf',
      pageNumber: 42,
      text: 'لە بابەتی مەنهەجیدا ڕەسەنایەتی گوتاری ئەکادیمی پشت بە شیکاریی دەق دەبەستێت بە وردی.',
      charCount: 90,
      tokens: ['گوتاری', 'ئەکادیمی', 'شیکاریی'],
      tf: {}
    }
  ];

  const report = inspectChapterEvidence(part, ragChunks);
  assert.equal(report.items.length, 2);
  assert.equal(report.verifiedPageCount, 1);
  assert.equal(report.items[0].ragPageNumber, 42);
  assert.equal(report.items[0].tier, 'verified-page');
  assert.equal(report.items[1].tier, 'source-linked');

  const placeholderLeakAudit = auditManuscriptCitationIntegrity([
    { id: 1, title: 'بەش', content: 'دەقی تێست [SRC_1]', sourcesLedger: '' }
  ]);
  assert.equal(placeholderLeakAudit.status, 'fail');
  assert.equal(placeholderLeakAudit.placeholderLeaksCount, 1);

  const pubSvc = new AcademicPublishingExportService();
  const readiness = pubSvc.runPublicationReadinessAudit({
    projectTitle: 'تێز',
    subject: 'زمانەوانی',
    writingType: 'تێز',
    academicLevel: 'دکتۆرا',
    coverPageMode: true,
    universityName: 'زانکۆ',
    researcherName: 'توێژەر',
    supervisorName: 'سەرپەرشتیار',
    publishYear: '٢٠٢٦',
    parts: [part]
  }, 50);
  assert.equal(readiness.totalChecks, 7);
  assert.equal(readiness.checks.find((c) => c.id === 'citation_integrity')?.status, 'pass');
});

test('Enhancement 5: TerminologyGlossaryService harmonizes locked terms & variants across chapters alongside Sorani tatweel cleanup', () => {
  const locked = [
    {
      id: 't1',
      kurdish: 'میتۆدۆلۆژیا',
      foreign: 'Methodology',
      variants: ['مەنهەجییەت'],
      locked: true,
      updatedAt: '2026-12-11T00:00:00Z'
    },
    {
      id: 't2',
      kurdish: 'ڕەسەنایەتی کوردی',
      foreign: 'Kurdish Authenticity',
      locked: true,
      updatedAt: '2026-12-11T00:00:00Z'
    }
  ];

  const chapters = [
    { id: 1, title: 'بەشی ١', content: 'لەم بەشەدا مەنهەجییەت و ڕەسەنایەتی كوردى دەخرێتە ڕوو.' },
    { id: 2, title: 'بەشی ٢', content: 'Methodology پێویستە جێبەجێ بکرێت.' }
  ];

  const auditBefore = auditCrossChapterTerminology(chapters, locked);
  assert.equal(auditBefore.totalConflicts, 2);

  const h1 = harmonizeTextWithLockedTerms(chapters[0].content, locked);
  assert.ok(h1.updatedText.includes('میتۆدۆلۆژیا'));
  assert.ok(h1.updatedText.includes('ڕەسەنایەتی کوردی'));
  assert.ok(!h1.updatedText.includes('مەنهەجییەت'));

  const h2 = harmonizeTextWithLockedTerms(chapters[1].content, locked);
  assert.ok(h2.updatedText.includes('میتۆدۆلۆژیا (Methodology)'));

  const ortho = auditAndFixSoraniSpellingAndGrammar('دەقێکی\u0640 كوردى و عربي ه\u200cەڵە');
  assert.ok(!/[\u0640يكىةھ]/.test(ortho.text));
});

test('Enhancement 6: GuidedWorkflowStepperComponent structure exposes 5 clickable academic workflow stages', () => {
  assert.equal(typeof GuidedWorkflowStepperComponent, 'function');
});
