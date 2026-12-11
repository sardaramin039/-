import { Injectable, inject } from '@angular/core';
import { RealDocxExporterService, type RealDocxExportInput, type RealDocxPartInput } from './real-docx-exporter.service';
import {
  AcademicPublishingExportService,
  type PublicationReadinessReport
} from './academic-publishing-export.service';
import type { TerminologyEntry } from './terminology-glossary.service';
import { sanitizeKurdishOrthographyWithMetrics } from '../../lib/gemini/kurdish-orthography.helper';

export interface OrthographySanitizeResult<T extends RealDocxPartInput> {
  cleanedParts: T[];
  totalReplacements: number;
  affectedPartsCount: number;
}

@Injectable({ providedIn: 'root' })
export class AcademicSubmissionBundleService {
  private readonly docxExporter = inject(RealDocxExporterService);
  private readonly publishingExport = inject(AcademicPublishingExportService);

  sanitizeTextOrthography(text: string): { text: string; replacements: number } {
    return sanitizeKurdishOrthographyWithMetrics(text);
  }

  sanitizeManuscriptOrthography<T extends RealDocxPartInput>(parts: T[]): OrthographySanitizeResult<T> {
    let totalReplacements = 0;
    let affectedPartsCount = 0;
    const cleanedParts = parts.map((part) => {
      const contentRes = this.sanitizeTextOrthography(part.content || '');
      const titleRes = this.sanitizeTextOrthography(part.title || '');
      const partDiff = contentRes.replacements + titleRes.replacements;
      if (partDiff > 0) {
        totalReplacements += partDiff;
        affectedPartsCount += 1;
        return { ...part, title: titleRes.text, content: contentRes.text };
      }
      return part;
    });
    return { cleanedParts, totalReplacements, affectedPartsCount };
  }

  buildGlossaryCsv(entries: TerminologyEntry[]): string {
    const csvCell = (val: string | number | boolean) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = ['Kurdish Term', 'Foreign Equivalent', 'Locked', 'First Chapter', 'Updated At'].map(csvCell).join(',');
    const rows = entries.map((e) =>
      [e.kurdish, e.foreign, e.locked ? 'true' : 'false', e.sourceChapterId ?? '', e.updatedAt].map(csvCell).join(',')
    );
    return '\ufeff' + [header, ...rows].join('\r\n') + '\r\n';
  }

  buildReadinessMarkdownReport(input: RealDocxExportInput, report: PublicationReadinessReport): string {
    const statusLabel = (s: 'pass' | 'warn' | 'fail') => (s === 'pass' ? 'تێپەڕیو (PASS)' : s === 'warn' ? 'ئاگاداری (WARN)' : 'پێویستی بە چاکسازی (FAIL)');
    const lines = [
      `# ڕاپۆرتی پشکنینی پێش پێشکەشکردن — ${input.projectTitle || 'تێزی زانستی'}`,
      '',
      `- **جۆری کار:** ${input.writingType} (${input.academicLevel})`,
      `- **بابەت:** ${input.subject}`,
      `- **زانکۆ / ناوەند:** ${input.universityName || '—'}`,
      `- **توێژەر:** ${input.researcherName || '—'}`,
      `- **سەرپەرشتیار:** ${input.supervisorName || '—'}`,
      `- **ساڵ:** ${input.publishYear || '٢٠٢٦'}`,
      `- **دۆخی گشتی:** ${report.readyForSubmission ? 'ئامادەیە بۆ پێشکەشکردن' : 'پێویستی بە تەواوکردن هەیە'} (${report.passedCount}/${report.totalChecks})`,
      `- **بەشە نووسراوەکان:** ${report.writtenPartsCount} / ${report.totalPartsCount}`,
      `- **کۆی وشە:** ${report.actualWordCount} / ${report.targetWordCount}`,
      `- **سەرچاوەی یەکگرتوو:** ${report.uniqueSourcesCount}`,
      `- **زاراوەی قفڵکراو:** ${report.lockedTermsCount}`,
      '',
      '## وردەکاریی پشکنینی شەش‌پێوەری',
      '',
      '| پێوەر | دۆخ | وردەکاری |',
      '|---|---|---|',
      ...report.checks.map((c) => `| ${c.label} | ${statusLabel(c.status)} | ${c.detail} |`),
      ''
    ];
    return lines.join('\n');
  }

  async buildSubmissionZipBytes(
    input: RealDocxExportInput,
    report: PublicationReadinessReport,
    glossary: TerminologyEntry[] = [],
    docxBytes?: Uint8Array,
    exporter: AcademicPublishingExportService = this.publishingExport
  ): Promise<Uint8Array> {
    const written = input.parts.filter((p) => (p.content || '').trim().length > 0);
    if (written.length === 0) {
      throw new Error('هیچ بەشێک هێشتا نەنووسراوە بۆ دروستکردنی پاکێجی پێشکەشکردن!');
    }
    const baseName = exporter.sanitizeFileName(input.projectTitle || 'mam-manuscript');
    const jszipMod = await import('jszip');
    const JSZip = (jszipMod as unknown as { default?: typeof import('jszip') }).default ?? (jszipMod as unknown as typeof import('jszip'));
    const zip = new JSZip();

    if (docxBytes && docxBytes.byteLength > 0) {
      zip.file(`${baseName}.docx`, docxBytes);
    }
    zip.file(`${baseName}.tex`, exporter.buildXeLaTeX(input));
    zip.file(`${baseName}.bib`, exporter.buildBibTeX(written));
    zip.file(`${baseName}.ris`, exporter.buildRis(written));
    zip.file(`${baseName}.md`, exporter.buildAcademicMarkdown(input));
    zip.file('glossary.csv', this.buildGlossaryCsv(glossary));
    zip.file('READINESS_REPORT.md', this.buildReadinessMarkdownReport(input, report));
    zip.file('readiness-audit.json', JSON.stringify(report, null, 2) + '\n');

    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  }

  async downloadSubmissionZip(
    input: RealDocxExportInput,
    report: PublicationReadinessReport,
    glossary: TerminologyEntry[] = []
  ): Promise<void> {
    const docxBytes = await this.docxExporter.buildDocxUint8Array(input);
    const zipBytes = await this.buildSubmissionZipBytes(input, report, glossary, docxBytes);
    const baseName = this.publishingExport.sanitizeFileName(input.projectTitle || 'mam-manuscript');
    const blob = new Blob([zipBytes.slice().buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}_submission_bundle.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
