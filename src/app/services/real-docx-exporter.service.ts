import { Injectable } from '@angular/core';
import type { Document, Paragraph, Table } from 'docx';
import {
  escapeExportHtml,
  renderMarkdownToPrintableHtml,
} from './export-markdown-parser.helper';
import {
  DOCX_FONT_CONFIG,
  buildChapterDocxBlocks,
  createDocxRtlParagraph,
  createDocxRtlRun,
  type DocxLib,
} from './docx-markdown-blocks.helper';
import {
  extractChapterFootnoteDefinitions,
  parseFootnoteMarkerNumber,
} from './export-footnotes-extractor.helper';
import {
  cmToTwips,
  resolveUniversityTemplate,
  type UniversityTemplateId,
  type UniversityTemplateProfile,
} from './university-templates.helper';

export interface RealDocxPartInput {
  id: number;
  title: string;
  subBranches?: string[];
  content: string;
  wordCount?: number;
  sourcesLedger?: string;
}

export interface RealDocxExportInput {
  projectTitle: string;
  subject: string;
  writingType: string;
  academicLevel: string;
  coverPageMode: boolean;
  universityTemplateId?: UniversityTemplateId;
  universityName: string;
  researcherName: string;
  supervisorName: string;
  publishYear: string;
  parts: RealDocxPartInput[];
}

@Injectable({ providedIn: 'root' })
export class RealDocxExporterService {
  async buildDocxDocument(input: RealDocxExportInput, docx?: DocxLib): Promise<Document> {
    const lib = docx ?? (await import('docx'));
    const written = input.parts.filter((p) => (p.content || '').trim().length > 0);
    if (written.length === 0) {
      throw new Error('هیچ بەشێک هێشتا نەنووسراوە بۆ هەناردەکردنی Word!');
    }

    const title = (input.projectTitle || 'کتێبی_زانستی').trim();
    const tpl = resolveUniversityTemplate(input.universityTemplateId || input.universityName);
    const children: Array<Paragraph | Table> = [];

    if (input.coverPageMode) {
      children.push(...this.buildCoverPage(lib, input, title, tpl));
    }

    children.push(...this.buildTocSection(lib, written));

    const footnotesMap: Record<string, { children: Paragraph[] }> = {};
    let nextDocxFootnoteId = 1;

    written.forEach((part, idx) => {
      if (idx > 0) children.push(this.pageBreakParagraph(lib));
      const extracted = extractChapterFootnoteDefinitions(part.content || '', part.sourcesLedger);
      const chapterBody = extracted.extractedCount > 0 ? extracted.cleanedContent : (part.content || '');
      const resolver = (markerText: string): number | null => {
        const num = parseFootnoteMarkerNumber(markerText);
        if (!num) return null;
        const defText = extracted.definitions.get(num);
        if (!defText) return null;
        const assignedId = nextDocxFootnoteId++;
        footnotesMap[String(assignedId)] = {
          children: [
            new lib.Paragraph({
              alignment: lib.AlignmentType.RIGHT,
              bidirectional: true,
              spacing: { after: 60, line: 260 },
              children: [createDocxRtlRun(lib, ` ${defText}`, 20, false, '1E293B')],
            }),
          ],
        };
        return assignedId;
      };
      children.push(...buildChapterDocxBlocks(lib, part.title, chapterBody, resolver));
    });

    const bibliographyItems = this.collectConsolidatedSources(written);
    if (bibliographyItems.length > 0) {
      children.push(this.pageBreakParagraph(lib));
      children.push(...this.buildBibliographySection(lib, bibliographyItems));
    }

    const header = new lib.Header({
      children: [
        new lib.Paragraph({
          alignment: lib.AlignmentType.RIGHT,
          bidirectional: true,
          children: [createDocxRtlRun(lib, title, 18, false, '64748B', true)],
        }),
      ],
    });

    const footer = new lib.Footer({
      children: [
        new lib.Paragraph({
          alignment: lib.AlignmentType.CENTER,
          bidirectional: true,
            children: [
              createDocxRtlRun(lib, 'لاپەڕە ', 20, false, '475569'),
              new lib.TextRun({ children: [lib.PageNumber.CURRENT], font: DOCX_FONT_CONFIG, size: 20, rightToLeft: true, color: tpl.accentHex, bold: true }),
              createDocxRtlRun(lib, ' لە ', 20, false, '475569'),
              new lib.TextRun({ children: [lib.PageNumber.TOTAL_PAGES], font: DOCX_FONT_CONFIG, size: 20, rightToLeft: true, color: '475569' }),
            ],
          }),
        ],
      });

    return new lib.Document({
      title,
      creator: input.researcherName || 'Mam Academic Workspace',
      description: `${input.writingType} — ${input.academicLevel} (${input.subject})`,
      ...(Object.keys(footnotesMap).length > 0 ? { footnotes: footnotesMap } : {}),
      sections: [
        {
          properties: {
            page: {
              margin: {
                top: cmToTwips(tpl.marginCm.top),
                bottom: cmToTwips(tpl.marginCm.bottom),
                left: cmToTwips(tpl.marginCm.left),
                right: cmToTwips(tpl.marginCm.right),
              },
            },
          },
          headers: { default: header },
          footers: { default: footer },
          children,
        },
      ],
    });
  }

  async buildDocxUint8Array(input: RealDocxExportInput): Promise<Uint8Array> {
    const docx = await import('docx');
    const doc = await this.buildDocxDocument(input, docx);
    const blob = await docx.Packer.toBlob(doc);
    return new Uint8Array(await blob.arrayBuffer());
  }

  async exportDocx(input: RealDocxExportInput): Promise<void> {
    const title = (input.projectTitle || 'کتێبی_زانستی').trim();
    const docx = await import('docx');
    const doc = await this.buildDocxDocument(input, docx);
    const blob = await docx.Packer.toBlob(doc);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.sanitizeFileName(title)}.docx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  buildPrintablePdfHtml(input: RealDocxExportInput): string {
    const written = input.parts.filter((p) => (p.content || '').trim().length > 0);
    if (written.length === 0) {
      throw new Error('هیچ بەشێک هێشتا نەنووسراوە بۆ چاپکردنی PDF!');
    }

    const esc = escapeExportHtml;
    const sources = this.collectConsolidatedSources(written);
    const tpl = resolveUniversityTemplate(input.universityTemplateId || input.universityName);
    const accent = `#${tpl.accentHex}`;

    const cover = input.coverPageMode
      ? `<div class="cover-page" style="page-break-after:always;text-align:center;padding:56px 40px;border:4px double ${accent};border-radius:12px;margin-bottom:40px;">` +
        `<p style="font-size:12.5pt;color:#475569;margin-bottom:10px;">${esc(tpl.headerBannerKu)}</p>` +
        `<h3 style="font-size:20pt;color:${accent};margin-top:0;">${esc(input.universityName || tpl.nameKu)}</h3>` +
        `<p style="font-size:14pt;color:#475569;">${esc(input.writingType)} — ئاستی: ${esc(input.academicLevel)} (${esc(input.subject)})</p>` +
        `<h1 style="font-size:28pt;font-weight:bold;margin:40px 0;">${esc(input.projectTitle)}</h1>` +
        (input.researcherName ? `<p style="font-size:15pt;">ئامادەکردن: ${esc(input.researcherName)}</p>` : '') +
        (input.supervisorName ? `<p style="font-size:15pt;">سەرپەرشتیار: ${esc(input.supervisorName)}</p>` : '') +
        `<p style="font-size:14pt;margin-top:30px;">ساڵ: ${esc(input.publishYear)}</p></div>`
      : '';

    const toc =
      `<div style="page-break-after:always;padding:25px;"><h2 style="color:#065f46;border-bottom:2px solid #065f46;padding-bottom:6px;">پێڕستی بەش و لقەکان</h2><ul class="md-ul">` +
      written
        .map((p) => {
          const subs = this.extractSyncedSubHeadings(p);
          const subHtml = subs.length
            ? `<ul style="margin:4pt 0 8pt 0;padding-right:0.8cm;list-style:circle;">` +
              subs.map((h) => `<li style="font-size:11.5pt;color:#334155;">${esc(h)}</li>`).join('') +
              `</ul>`
            : '';
          return `<li><strong>${esc(p.title)}</strong> (${p.wordCount || 0} وشە)${subHtml}</li>`;
        })
        .join('') +
      `</ul></div>`;

    const body = written
      .map(
        (p) =>
          `<div class="chapter-section" style="page-break-after:always;padding:20px 10px;">` +
          `<h2 style="font-size:20pt;color:#065f46;border-right:5px solid #065f46;padding-right:12px;margin-bottom:16px;">${esc(p.title)}</h2>` +
          `<div class="chapter-body">${renderMarkdownToPrintableHtml(p.content)}</div></div>`
      )
      .join('');

    const bib =
      sources.length > 0
        ? `<div style="padding:20px 10px;"><h2 style="font-size:20pt;color:#065f46;border-right:5px solid #065f46;padding-right:12px;">لیستی سەرچاوەکان</h2><ol class="bib-ol">` +
          sources.map((s) => `<li style="font-size:13pt;line-height:1.9;margin-bottom:8px;">${esc(s)}</li>`).join('') +
          `</ol></div>`
        : '';

    return (
      `<!DOCTYPE html><html lang="ku" dir="rtl"><head><meta charset="utf-8"><title>${esc(input.projectTitle)}</title>` +
      `<style>` +
      `@page{size:A4;margin:${tpl.marginCm.top}cm ${tpl.marginCm.right}cm ${tpl.marginCm.bottom}cm ${tpl.marginCm.left}cm;@top-right{content:"${esc(input.projectTitle)}";font-size:9pt;color:#64748b;}@bottom-center{content:"لاپەڕە " counter(page) " لە " counter(pages);font-size:9.5pt;color:${accent};}}` +
      `@media print{body{margin:0;}.chapter-section{break-after:page;}.cover-page{break-after:page;}}` +
      `body{font-family:"${esc(tpl.fontFamily)}","Noto Naskh Arabic","Traditional Arabic",serif;direction:rtl;margin:${tpl.marginCm.top}cm ${tpl.marginCm.right}cm ${tpl.marginCm.bottom}cm ${tpl.marginCm.left}cm;color:#111827;line-height:${tpl.lineSpacing + 0.45};font-size:${tpl.bodyFontSizePt}pt;}` +
      `.md-p{text-align:justify;text-indent:0.65cm;margin:0 0 11pt 0;}` +
      `.md-h{color:#065f46;margin:16pt 0 8pt 0;page-break-after:avoid;}` +
      `.md-h1,.md-h2{font-size:16pt;border-bottom:1px solid #d1fae5;padding-bottom:3pt;}` +
      `.md-h3{font-size:14.5pt;color:#0f766e;}.md-h4{font-size:13pt;color:#0f766e;}` +
      `.md-quote{margin:12pt 0;padding:10pt 14pt;border-right:4px solid #065f46;background:#f8fafc;color:#334155;font-style:italic;}` +
      `.md-quote p{margin:0 0 4pt 0;text-indent:0;}` +
      `.md-ul{margin:8pt 0 12pt 0;padding-right:0.9cm;}` +
      `.md-ol{list-style:none;margin:8pt 0 12pt 0;padding-right:0.8cm;}` +
      `.md-ul li,.md-ol li{margin-bottom:5pt;text-align:justify;}` +
      `.ol-marker{font-weight:700;color:#065f46;margin-left:6px;}` +
      `.md-table{width:100%;border-collapse:collapse;margin:14pt 0;font-size:11.5pt;}` +
      `.md-table th,.md-table td{border:1px solid #cbd5e1;padding:6pt 8pt;text-align:center;}` +
      `.md-table th{background:#e2f5ec;color:#065f46;font-weight:700;}` +
      `.md-table tr:nth-child(even) td{background:#f8fafc;}` +
      `.md-pre{background:#f1f5f9;border:1px solid #cbd5e1;padding:10pt;border-radius:6px;font-family:Consolas,monospace;font-size:10.5pt;white-space:pre-wrap;}` +
      `.inline-code{background:#f1f5f9;padding:1pt 4pt;border-radius:3px;font-family:Consolas,monospace;font-size:11.5pt;color:#0f766e;}` +
      `.fn-sup{color:#065f46;font-weight:700;font-size:9.5pt;margin:0 1pt;}` +
      `.md-hr{border:0;border-top:1px solid #cbd5e1;margin:14pt 0;}` +
      `a{color:#0369a1;text-decoration:underline;}` +
      `</style></head><body>${cover}${toc}${body}${bib}</body></html>`
    );
  }

  exportPrintablePdf(input: RealDocxExportInput): void {
    const html = this.buildPrintablePdfHtml(input);
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      document.body.removeChild(iframe);
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } finally {
        setTimeout(() => {
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 400);
  }

  private buildCoverPage(docx: DocxLib, input: RealDocxExportInput, title: string, tpl: UniversityTemplateProfile): Paragraph[] {
    const blocks: Paragraph[] = [
      createDocxRtlParagraph(docx, tpl.headerBannerKu, 22, false, docx.AlignmentType.CENTER, '475569', 140, 200),
      createDocxRtlParagraph(docx, input.universityName || tpl.nameKu, 30, true, docx.AlignmentType.CENTER, tpl.accentHex, 240, 200),
      createDocxRtlParagraph(docx, `${input.writingType} — ئاستی: ${input.academicLevel} (${input.subject})`, 24, false, docx.AlignmentType.CENTER, '475569', 900),
      createDocxRtlParagraph(docx, title, 44, true, docx.AlignmentType.CENTER, '0F172A', 900, 200, docx.HeadingLevel.TITLE),
    ];

    if (input.researcherName?.trim()) {
      blocks.push(createDocxRtlParagraph(docx, `ئامادەکردنی توێژەر: ${input.researcherName.trim()}`, 26, true, docx.AlignmentType.CENTER, '1E293B', 200));
    }
    if (input.supervisorName?.trim()) {
      blocks.push(createDocxRtlParagraph(docx, `سەرپەرشتیاری زانستی: ${input.supervisorName.trim()}`, 26, true, docx.AlignmentType.CENTER, '1E293B', 400));
    }
    blocks.push(
      createDocxRtlParagraph(docx, `ساڵی ئەکادیمی: ${input.publishYear || '٢٠٢٦'}`, 24, true, docx.AlignmentType.CENTER, tpl.accentHex, 200, 600),
      this.pageBreakParagraph(docx)
    );
    return blocks;
  }

  private buildTocSection(docx: DocxLib, parts: RealDocxPartInput[]): Paragraph[] {
    const items: Paragraph[] = [
      createDocxRtlParagraph(docx, 'پێڕستی بەش و لقەکان', 34, true, docx.AlignmentType.RIGHT, '065F46', 320, 0, docx.HeadingLevel.HEADING_1),
    ];
    for (const part of parts) {
      const wcText = part.wordCount ? ` (${part.wordCount} وشە)` : '';
      items.push(createDocxRtlParagraph(docx, `• ${part.title}${wcText}`, 24, true, docx.AlignmentType.RIGHT, '0F172A', 100));
      for (const sub of this.extractSyncedSubHeadings(part)) {
        items.push(createDocxRtlParagraph(docx, `   ◦ ${sub}`, 21, false, docx.AlignmentType.RIGHT, '475569', 70));
      }
    }
    items.push(this.pageBreakParagraph(docx));
    return items;
  }

  private extractSyncedSubHeadings(part: RealDocxPartInput): string[] {
    const found: string[] = [];
    for (const line of (part.content || '').split('\n')) {
      const m = line.trim().match(/^#{2,3}\s+(.+)$/);
      if (!m) continue;
      const heading = m[1].replace(/\*\*/g, '').trim();
      if (!heading || /^(?:پەراوێزەکانی ئەم بەشە|لیستی سەرچاوە|سەرچاوە بەکارهاتووەکان|References|Bibliography)/i.test(heading)) continue;
      found.push(heading);
    }
    if (found.length > 0) return found.slice(0, 8);
    return (part.subBranches || []).map((b, i) => `${part.id}.${i + 1} ${b.replace(/^[\d٠-٩]+(?:\.[\d٠-٩]+)*\s*[-–:.]?\s*/, '').trim()}`);
  }

  private buildBibliographySection(docx: DocxLib, sources: string[]): Paragraph[] {
    const blocks: Paragraph[] = [
      createDocxRtlParagraph(docx, 'لیستی سەرچاوەکان و ژێدەرەکان', 34, true, docx.AlignmentType.RIGHT, '065F46', 300, 100, docx.HeadingLevel.HEADING_1),
    ];
    sources.forEach((src, i) => {
      blocks.push(
        new docx.Paragraph({
          alignment: docx.AlignmentType.RIGHT,
          bidirectional: true,
          spacing: { after: 140, line: 320 },
          children: [createDocxRtlRun(docx, `${i + 1}. ${src}`, 24, false, '1E293B')],
        })
      );
    });
    return blocks;
  }

  private collectConsolidatedSources(parts: RealDocxPartInput[]): string[] {
    const seen = new Map<string, string>();
    for (const part of parts) {
      const ledger = (part.sourcesLedger || '').trim();
      if (!ledger) continue;
      for (const rawLine of ledger.split('\n')) {
        const cleaned = rawLine.replace(/^[-•*\d٠-٩]+[\.\)\-–]?\s*/, '').trim();
        if (cleaned.length < 10) continue;
        const key = cleaned.toLowerCase().slice(0, 120);
        if (!seen.has(key)) seen.set(key, cleaned);
      }
    }
    return Array.from(seen.values());
  }

  private pageBreakParagraph(docx: DocxLib): Paragraph {
    return new docx.Paragraph({ bidirectional: true, children: [new docx.PageBreak()] });
  }

  private sanitizeFileName(name: string): string {
    return (name || 'mam-book').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').slice(0, 80);
  }
}
