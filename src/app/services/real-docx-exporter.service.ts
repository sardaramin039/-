import { Injectable } from '@angular/core';
import {
  AlignmentType,
  Document,
  Footer,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

export interface RealDocxPartInput {
  id: number;
  title: string;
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
  universityName: string;
  researcherName: string;
  supervisorName: string;
  publishYear: string;
  parts: RealDocxPartInput[];
}

const FONT_CONFIG = {
  name: 'Vazirmatn',
  cs: 'Traditional Arabic',
  ascii: 'Vazirmatn',
  hAnsi: 'Vazirmatn',
};

@Injectable({ providedIn: 'root' })
export class RealDocxExporterService {
  buildDocxDocument(input: RealDocxExportInput): Document {
    const written = input.parts.filter((p) => (p.content || '').trim().length > 0);
    if (written.length === 0) {
      throw new Error('هیچ بەشێک هێشتا نەنووسراوە بۆ هەناردەکردنی Word!');
    }

    const title = (input.projectTitle || 'کتێبی_زانستی').trim();
    const children: Array<Paragraph | Table> = [];

    if (input.coverPageMode) {
      children.push(...this.buildCoverPage(input, title));
    }

    children.push(...this.buildTocSection(written));

    written.forEach((part, idx) => {
      if (idx > 0) children.push(this.pageBreakParagraph());
      children.push(...this.buildChapterBlocks(part));
    });

    const bibliographyItems = this.collectConsolidatedSources(written);
    if (bibliographyItems.length > 0) {
      children.push(this.pageBreakParagraph());
      children.push(...this.buildBibliographySection(bibliographyItems));
    }

    const footer = new Footer({
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          bidirectional: true,
          children: [
            this.rtlRun('لاپەڕە ', 20, false, '475569'),
            new TextRun({ children: [PageNumber.CURRENT], font: FONT_CONFIG, size: 20, rightToLeft: true, color: '065F46', bold: true }),
            this.rtlRun(' لە ', 20, false, '475569'),
            new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT_CONFIG, size: 20, rightToLeft: true, color: '475569' }),
          ],
        }),
      ],
    });

    return new Document({
      title,
      creator: input.researcherName || 'Mam Academic Workspace',
      description: `${input.writingType} — ${input.academicLevel} (${input.subject})`,
      sections: [
        {
          properties: {
            page: {
              margin: {
                top: 1417,
                bottom: 1417,
                left: 1417,
                right: 1701,
              },
            },
          },
          footers: { default: footer },
          children,
        },
      ],
    });
  }

  async buildDocxUint8Array(input: RealDocxExportInput): Promise<Uint8Array> {
    const blob = await Packer.toBlob(this.buildDocxDocument(input));
    return new Uint8Array(await blob.arrayBuffer());
  }

  async exportDocx(input: RealDocxExportInput): Promise<void> {
    const title = (input.projectTitle || 'کتێبی_زانستی').trim();
    const blob = await Packer.toBlob(this.buildDocxDocument(input));
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${this.sanitizeFileName(title)}.docx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  exportPrintablePdf(input: RealDocxExportInput): void {
    const written = input.parts.filter((p) => (p.content || '').trim().length > 0);
    if (written.length === 0) {
      throw new Error('هیچ بەشێک هێشتا نەنووسراوە بۆ چاپکردنی PDF!');
    }

    const esc = (v: string) =>
      (v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const sources = this.collectConsolidatedSources(written);

    const cover = input.coverPageMode
      ? `<div style="page-break-after:always;text-align:center;padding:60px 40px;border:4px double #065f46;border-radius:12px;margin-bottom:40px;">` +
        `<h3 style="font-size:20pt;color:#065f46;">${esc(input.universityName)}</h3>` +
        `<p style="font-size:14pt;color:#475569;">${esc(input.writingType)} — ئاستی: ${esc(input.academicLevel)} (${esc(input.subject)})</p>` +
        `<h1 style="font-size:28pt;font-weight:bold;margin:40px 0;">${esc(input.projectTitle)}</h1>` +
        (input.researcherName ? `<p style="font-size:15pt;">ئامادەکردن: ${esc(input.researcherName)}</p>` : '') +
        (input.supervisorName ? `<p style="font-size:15pt;">سەرپەرشتیار: ${esc(input.supervisorName)}</p>` : '') +
        `<p style="font-size:14pt;margin-top:30px;">ساڵ: ${esc(input.publishYear)}</p></div>`
      : '';

    const toc =
      `<div style="page-break-after:always;padding:25px;"><h2 style="color:#065f46;border-bottom:2px solid #065f46;">پێڕستی بەشەکان</h2><ul>` +
      written.map((p) => `<li style="font-size:14pt;line-height:2;"><strong>${esc(p.title)}</strong> (${p.wordCount || 0} وشە)</li>`).join('') +
      `</ul></div>`;

    const body = written
      .map(
        (p) =>
          `<div style="page-break-after:always;padding:20px 10px;">` +
          `<h2 style="font-size:20pt;color:#065f46;border-right:5px solid #065f46;padding-right:12px;">${esc(p.title)}</h2>` +
          `<div style="font-size:14pt;line-height:2;text-align:justify;white-space:pre-wrap;">${esc(p.content)}</div></div>`
      )
      .join('');

    const bib =
      sources.length > 0
        ? `<div style="padding:20px 10px;"><h2 style="font-size:20pt;color:#065f46;border-right:5px solid #065f46;padding-right:12px;">لیستی سەرچاوەکان</h2><ol>` +
          sources.map((s) => `<li style="font-size:13pt;line-height:1.9;margin-bottom:8px;">${esc(s)}</li>`).join('') +
          `</ol></div>`
        : '';

    const html =
      `<!DOCTYPE html><html lang="ku" dir="rtl"><head><meta charset="utf-8"><title>${esc(input.projectTitle)}</title>` +
      `<style>body{font-family:"Vazirmatn","Traditional Arabic",serif;direction:rtl;margin:2.5cm 3cm 2.5cm 2.5cm;color:#111827;line-height:2.1;}p,div{text-indent:0.6cm;}</style>` +
      `</head><body>${cover}${toc}${body}${bib}</body></html>`;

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

  private buildCoverPage(input: RealDocxExportInput, title: string): Paragraph[] {
    const blocks: Paragraph[] = [
      this.rtlParagraph(input.universityName || 'زانکۆی کوردستان — خوێندنی باڵا', 30, true, AlignmentType.CENTER, '065F46', 240, 600),
      this.rtlParagraph(`${input.writingType} — ئاستی: ${input.academicLevel} (${input.subject})`, 24, false, AlignmentType.CENTER, '475569', 900),
      this.rtlParagraph(title, 44, true, AlignmentType.CENTER, '0F172A', 900, 200, HeadingLevel.TITLE),
    ];

    if (input.researcherName?.trim()) {
      blocks.push(this.rtlParagraph(`ئامادەکردنی توێژەر: ${input.researcherName.trim()}`, 26, true, AlignmentType.CENTER, '1E293B', 200));
    }
    if (input.supervisorName?.trim()) {
      blocks.push(this.rtlParagraph(`سەرپەرشتیاری زانستی: ${input.supervisorName.trim()}`, 26, true, AlignmentType.CENTER, '1E293B', 400));
    }
    blocks.push(
      this.rtlParagraph(`ساڵی ئەکادیمی: ${input.publishYear || '٢٠٢٦'}`, 24, true, AlignmentType.CENTER, '065F46', 200, 600),
      this.pageBreakParagraph()
    );
    return blocks;
  }

  private buildTocSection(parts: RealDocxPartInput[]): Paragraph[] {
    const items: Paragraph[] = [
      this.rtlParagraph('پێڕستی بەشەکان', 34, true, AlignmentType.RIGHT, '065F46', 320, 0, HeadingLevel.HEADING_1),
    ];
    for (const part of parts) {
      const wcText = part.wordCount ? ` (${part.wordCount} وشە)` : '';
      items.push(this.rtlParagraph(`• ${part.title}${wcText}`, 24, false, AlignmentType.RIGHT, '1E293B', 140));
    }
    items.push(this.pageBreakParagraph());
    return items;
  }

  private buildChapterBlocks(part: RealDocxPartInput): Array<Paragraph | Table> {
    const blocks: Array<Paragraph | Table> = [
      this.rtlParagraph(part.title, 34, true, AlignmentType.RIGHT, '065F46', 280, 120, HeadingLevel.HEADING_1),
    ];

    const lines = (part.content || '').replace(/\r\n/g, '\n').split('\n');
    let i = 0;
    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line) { i += 1; continue; }

      if (line.startsWith('|') && line.endsWith('|') && i + 1 < lines.length && /^\|[\s\-:|]+\|$/.test(lines[i + 1].trim())) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('|') && lines[i].trim().endsWith('|')) {
          tableLines.push(lines[i].trim());
          i += 1;
        }
        const wordTable = this.buildWordTableFromMarkdown(tableLines);
        if (wordTable) blocks.push(wordTable);
        continue;
      }

      if (line.startsWith('#### ')) {
        blocks.push(this.rtlParagraph(line.slice(5).trim(), 24, true, AlignmentType.RIGHT, '0F766E', 140, 160, HeadingLevel.HEADING_4));
      } else if (line.startsWith('### ')) {
        blocks.push(this.rtlParagraph(line.slice(4).trim(), 26, true, AlignmentType.RIGHT, '0F766E', 160, 200, HeadingLevel.HEADING_3));
      } else if (line.startsWith('## ')) {
        blocks.push(this.rtlParagraph(line.slice(3).trim(), 30, true, AlignmentType.RIGHT, '065F46', 200, 240, HeadingLevel.HEADING_2));
      } else if (line.startsWith('# ')) {
        blocks.push(this.rtlParagraph(line.slice(2).trim(), 32, true, AlignmentType.RIGHT, '065F46', 240, 240, HeadingLevel.HEADING_2));
      } else {
        blocks.push(
          new Paragraph({
            alignment: AlignmentType.BOTH,
            bidirectional: true,
            spacing: { after: 180, line: 360 },
            indent: { firstLine: 420 },
            children: [this.rtlRun(line.replace(/\*\*/g, ''), 26, false, '111827')],
          })
        );
      }
      i += 1;
    }
    return blocks;
  }

  private buildWordTableFromMarkdown(tableLines: string[]): Table | null {
    const parseCells = (row: string) => row.slice(1, -1).split('|').map((c) => c.trim());
    const dataRows = tableLines.filter((l, idx) => idx !== 1 && !/^\|[\s\-:|]+\|$/.test(l)).map(parseCells);
    if (dataRows.length < 2) return null;
    const rows = dataRows.map(
      (cells, rIdx) =>
        new TableRow({
          tableHeader: rIdx === 0,
          children: cells.map(
            (cellText) =>
              new TableCell({
                shading: rIdx === 0 ? { type: ShadingType.CLEAR, fill: 'E2F5EC', color: 'auto' } : undefined,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    bidirectional: true,
                    spacing: { before: 60, after: 60 },
                    children: [this.rtlRun(cellText, 22, rIdx === 0, rIdx === 0 ? '065F46' : '1E293B')],
                  }),
                ],
              })
          ),
        })
    );
    return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, visuallyRightToLeft: true, rows });
  }

  private buildBibliographySection(sources: string[]): Paragraph[] {
    const blocks: Paragraph[] = [
      this.rtlParagraph('لیستی سەرچاوەکان و ژێدەرەکان', 34, true, AlignmentType.RIGHT, '065F46', 300, 100, HeadingLevel.HEADING_1),
    ];
    sources.forEach((src, i) => {
      blocks.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          bidirectional: true,
          spacing: { after: 140, line: 320 },
          children: [this.rtlRun(`${i + 1}. ${src}`, 24, false, '1E293B')],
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

  private rtlParagraph(
    text: string,
    size: number,
    bold: boolean,
    alignment: (typeof AlignmentType)[keyof typeof AlignmentType],
    color: string,
    after: number,
    before = 0,
    heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel]
  ): Paragraph {
    return new Paragraph({
      heading,
      alignment,
      bidirectional: true,
      spacing: { before, after, line: 340 },
      children: [this.rtlRun(text, size, bold, color)],
    });
  }

  private rtlRun(text: string, size: number, bold: boolean, color: string): TextRun {
    return new TextRun({ text, size, bold, color, font: FONT_CONFIG, rightToLeft: true });
  }

  private pageBreakParagraph(): Paragraph {
    return new Paragraph({ bidirectional: true, children: [new PageBreak()] });
  }

  private sanitizeFileName(name: string): string {
    return (name || 'mam-book').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').slice(0, 80);
  }
}
