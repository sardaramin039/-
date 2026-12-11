import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';

import {
  splitPdfIntoSizedBatches,
  offsetExtractedPageMarkers,
} from '../../src/app/services/pdf-splitter.helper.ts';
import {
  sanitizeLatexPayload,
  createXelatexExportRouter,
} from '../../src/server/routes/xelatex-export.routes.ts';
import {
  resolveUniversityTemplate,
  cmToTwips,
  UNIVERSITY_TEMPLATE_PROFILES,
} from '../../src/app/services/university-templates.helper.ts';
import { RealDocxExporterService } from '../../src/app/services/real-docx-exporter.service.ts';
import { AcademicPublishingExportService } from '../../src/app/services/academic-publishing-export.service.ts';
import { GeminiLiveClientService } from '../../src/app/services/gemini-live-client.service.ts';
import { setupGeminiLiveWebSocket } from '../../src/server/services/gemini-live.service.ts';
import {
  buildVivaExaminerSystemInstruction,
  LiveVivaDefensePanelComponent,
} from '../../src/app/components/live-viva-defense-panel.component.ts';
import {
  computeIndependentTTest,
  computeOneWayAnova,
  computePearsonCorrelation,
  computeChiSquareTest,
} from '../../src/app/services/statistical-inference.helper.ts';
import { EmpiricalDataChartService } from '../../src/app/services/empirical-data-chart.service.ts';

test('Upgrade 1: splitPdfIntoSizedBatches splits multi-page PDF into contiguous page ranges and offsets page markers', async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 6; i++) {
    const page = doc.addPage([400, 400]);
    page.drawText(`Kurdish Academic Page ${i + 1}`, { x: 40, y: 200 });
  }
  const bytes = await doc.save();

  // Force multi-batch split with tight threshold
  const batches = await splitPdfIntoSizedBatches(bytes, 1400);
  assert.ok(batches.length >= 2, `Expected multiple PDF batches, got ${batches.length}`);
  assert.equal(batches[0].startPage, 1);
  assert.equal(batches[batches.length - 1].endPage, 6);
  for (let i = 1; i < batches.length; i++) {
    assert.equal(batches[i].startPage, batches[i - 1].endPage + 1);
  }

  const shifted = offsetExtractedPageMarkers('[[PAGE:1]]\nناوەڕۆکی یەکەم\n[[PAGE:2]]\nناوەڕۆکی دووەم', 3);
  assert.ok(shifted.includes('[[PAGE:4]]'));
  assert.ok(shifted.includes('[[PAGE:5]]'));
});

test('Upgrade 2: XeLaTeX sanitizer blocks dangerous shell/file primitives and router handles status/fallback safely', async () => {
  const unsafe = sanitizeLatexPayload('\\documentclass{article}\n\\write18{rm -rf /}');
  assert.equal(unsafe.safe, false);
  assert.ok(unsafe.reason);

  const safeTex = '\\documentclass[12pt]{report}\n\\begin{document}\nسڵاو\n\\end{document}';
  assert.equal(sanitizeLatexPayload(safeTex).safe, true);

  const app = express();
  app.use(express.json());
  app.use('/api', createXelatexExportRouter());

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
  });

  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}/api`;

    const statusRes = await fetch(`${base}/export/xelatex-status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { success?: boolean; available?: boolean };
    assert.equal(statusJson.success, true);
    assert.equal(typeof statusJson.available, 'boolean');

    const blockedRes = await fetch(`${base}/export/compile-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texSource: '\\documentclass{report}\\immediate\\write18{id}', fileName: 'test' }),
    });
    assert.equal(blockedRes.status, 400);

    const compileRes = await fetch(`${base}/export/compile-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texSource: safeTex, fileName: 'thesis' }),
    });
    assert.equal(compileRes.status, 200);
    const compileJson = (await compileRes.json()) as { success?: boolean; fallbackToPrint?: boolean };
    assert.equal(typeof compileJson.success, 'boolean');
    if (!compileJson.success) {
      assert.equal(compileJson.fallbackToPrint, true);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Upgrade 3: Kurdistan university templates apply margins, accent color, and official headers to DOCX & XeLaTeX', async () => {
  assert.ok(UNIVERSITY_TEMPLATE_PROFILES.length >= 6);
  const salahaddin = resolveUniversityTemplate('salahaddin');
  assert.equal(salahaddin.id, 'salahaddin');
  assert.equal(salahaddin.marginCm.right, 3.5);
  assert.equal(cmToTwips(3.5), 1985);

  const docxSvc = new RealDocxExporterService();
  const pubSvc = new AcademicPublishingExportService();
  const input = {
    projectTitle: 'تێزی زانکۆی سەلاحەدین',
    subject: 'زمانەوانی',
    writingType: 'دکتۆرانامە',
    academicLevel: 'دکتۆرا',
    coverPageMode: true,
    universityTemplateId: 'salahaddin' as const,
    universityName: salahaddin.nameKu,
    researcherName: 'د. سۆران',
    supervisorName: 'پ.د. ئازاد',
    publishYear: '٢٠٢٦',
    parts: [
      {
        id: 1,
        title: 'بەشی یەکەم',
        content: 'دەقێکی ئەکادیمی بە زمانی کوردیی سۆرانی.',
        wordCount: 8,
        sourcesLedger: '1. ئەحمەد (٢٠٢٤). زمانەوانی کوردی.',
      },
    ],
  };

  const docxBytes = await docxSvc.buildDocxUint8Array(input);
  const zip = await JSZip.loadAsync(docxBytes);
  const docXml = await zip.file('word/document.xml')?.async('string');
  assert.ok(docXml && docXml.includes(`w:right="${cmToTwips(3.5)}"`), 'DOCX must use Salahaddin 3.5cm binding margin');

  const tex = pubSvc.buildXeLaTeX(input);
  assert.ok(tex.includes('top=2.5cm,bottom=2.5cm,right=3.5cm,left=2.5cm'));
  assert.ok(tex.includes('سەلاحەدین'));
});

test('Upgrade 4: Live Voice Viva builds thesis context prompt and manages live transcript log', () => {
  assert.equal(typeof setupGeminiLiveWebSocket, 'function');
  assert.equal(typeof LiveVivaDefensePanelComponent, 'function');

  const instruction = buildVivaExaminerSystemInstruction({
    projectTitle: 'گوتاری سیاسیی کوردی',
    subject: 'زمانەوانی',
    researchMethod: 'شیکاری گوتار',
    parts: [{ id: 1, title: 'بەشی یەکەم', content: 'پوختەی بەشی یەکەم سەبارەت بە زمان.' }],
  });
  assert.ok(instruction.includes('گوتاری سیاسیی کوردی'));
  assert.ok(instruction.includes('بەشی یەکەم'));

  const liveClient = new GeminiLiveClientService();
  liveClient.sendContextUpdate(instruction);
  assert.equal(liveClient.activeContextPrompt(), instruction);

  liveClient.clearTranscript();
  assert.equal(liveClient.transcriptLog().length, 0);
});

test('Upgrade 5: SPSS inferential statistics engine computes accurate t-test, ANOVA, Pearson r, and Chi-Square', () => {
  const tRes = computeIndependentTTest('گرووپی ١', [85, 88, 90, 92, 95], 'گرووپی ٢', [65, 68, 70, 72, 74], 'نمرە');
  assert.ok(tRes);
  assert.equal(tRes.dfLabel, '8');
  assert.equal(tRes.significant05, true);
  assert.ok(tRes.pValue < 0.001, `Expected p < 0.001, got ${tRes.pValue}`);

  const anovaRes = computeOneWayAnova(
    [
      { name: 'A', values: [10, 12, 11, 13] },
      { name: 'B', values: [22, 24, 21, 25] },
      { name: 'C', values: [35, 36, 38, 37] },
    ],
    'خاڵ'
  );
  assert.ok(anovaRes);
  assert.equal(anovaRes.dfLabel, '2, 9');
  assert.equal(anovaRes.significant05, true);
  assert.ok(anovaRes.statisticValue > 100);

  const pearsonRes = computePearsonCorrelation([1, 2, 3, 4, 5], [2, 4, 6, 8, 10], 'X', 'Y');
  assert.ok(pearsonRes);
  assert.equal(pearsonRes.statisticValue, 1);
  assert.equal(pearsonRes.significant05, true);

  const chiRes = computeChiSquareTest(
    [
      [40, 10],
      [15, 35],
    ],
    'توێژینەوە × دەرئەنجام'
  );
  assert.ok(chiRes);
  assert.equal(chiRes.dfLabel, '1');
  assert.equal(chiRes.significant05, true);

  const empSvc = new EmpiricalDataChartService();
  const ds = empSvc.parseDelimitedData(
    'گرووپ,کاتژمێر,نمرە\nA,2,65\nA,3,68\nA,4,70\nB,6,85\nB,7,89\nB,8,92'
  );
  assert.ok(ds.inferenceResults.some((r) => r.kind === 't_test'));
  assert.ok(ds.inferenceResults.some((r) => r.kind === 'pearson_r'));
  const md = empSvc.buildAcademicMarkdownBlock(ds, 'خشتەی تاقیکردنەوە', 'پەرەگرافی لێکدانەوە.');
  assert.ok(md.includes('SPSS Inferential Analysis'));
  assert.ok(md.includes('پەرەگرافی لێکدانەوە.'));
});
