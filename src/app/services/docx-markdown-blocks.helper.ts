import type * as DocxModule from 'docx';
import type { AlignmentType, HeadingLevel, Paragraph, ParagraphChild, Table, TextRun } from 'docx';
import { parseMarkdownBlocks, parseMarkdownInline } from './export-markdown-parser.helper';

export type DocxLib = typeof DocxModule;
export type DocxFootnoteResolver = (markerText: string) => number | null;

export const DOCX_FONT_CONFIG = {
  name: 'Vazirmatn',
  cs: 'Traditional Arabic',
  ascii: 'Vazirmatn',
  hAnsi: 'Vazirmatn',
};

export function createDocxRtlRun(
  docx: DocxLib,
  text: string,
  size: number,
  bold: boolean,
  color: string,
  italics = false
): TextRun {
  return new docx.TextRun({
    text,
    size,
    sizeComplexScript: size,
    bold,
    boldComplexScript: bold,
    italics,
    italicsComplexScript: italics,
    color,
    font: DOCX_FONT_CONFIG,
    rightToLeft: true,
  });
}

export function createDocxRtlParagraph(
  docx: DocxLib,
  text: string,
  size: number,
  bold: boolean,
  alignment: (typeof AlignmentType)[keyof typeof AlignmentType],
  color: string,
  after: number,
  before = 0,
  heading?: (typeof HeadingLevel)[keyof typeof HeadingLevel]
): Paragraph {
  return new docx.Paragraph({
    heading,
    alignment,
    bidirectional: true,
    spacing: { before, after, line: 340 },
    children: [createDocxRtlRun(docx, text, size, bold, color)],
  });
}

export function buildInlineDocxRuns(
  docx: DocxLib,
  rawText: string,
  size: number,
  color: string,
  baseBold = false,
  baseItalics = false,
  resolveFootnote?: DocxFootnoteResolver
): ParagraphChild[] {
  const tokens = parseMarkdownInline(rawText);
  if (tokens.length === 0) return [createDocxRtlRun(docx, '', size, baseBold, color, baseItalics)];
  return tokens.map((tok): ParagraphChild => {
    switch (tok.kind) {
      case 'bold':
        return createDocxRtlRun(docx, tok.text, size, true, color, baseItalics);
      case 'italic':
        return createDocxRtlRun(docx, tok.text, size, baseBold, color, true);
      case 'bold-italic':
        return createDocxRtlRun(docx, tok.text, size, true, color, true);
      case 'code':
        return new docx.TextRun({
          text: tok.text,
          size: Math.max(18, size - 2),
          sizeComplexScript: Math.max(18, size - 2),
          color: '0F766E',
          font: 'Consolas',
        });
      case 'sup': {
        const nativeId = resolveFootnote?.(tok.text) ?? null;
        if (nativeId !== null && typeof docx.FootnoteReferenceRun === 'function') {
          return new docx.FootnoteReferenceRun(nativeId);
        }
        return new docx.TextRun({
          text: tok.text,
          size: Math.max(18, size - 4),
          sizeComplexScript: Math.max(18, size - 4),
          bold: true,
          boldComplexScript: true,
          superScript: true,
          color: '065F46',
          font: DOCX_FONT_CONFIG,
          rightToLeft: true,
        });
      }
      case 'link':
        return new docx.TextRun({
          text: tok.label,
          size,
          sizeComplexScript: size,
          bold: baseBold,
          boldComplexScript: baseBold,
          color: '0369A1',
          underline: {},
          font: DOCX_FONT_CONFIG,
          rightToLeft: true,
        });
      default:
        return createDocxRtlRun(docx, tok.text, size, baseBold, color, baseItalics);
    }
  });
}

export function buildDocxTableFromRows(
  docx: DocxLib,
  dataRows: string[][],
  resolveFootnote?: DocxFootnoteResolver
): Table | null {
  if (dataRows.length < 2) return null;
  const rows = dataRows.map(
    (cells, rIdx) =>
      new docx.TableRow({
        tableHeader: rIdx === 0,
        children: cells.map(
          (cellText) =>
            new docx.TableCell({
              shading:
                rIdx === 0
                  ? { type: docx.ShadingType.CLEAR, fill: 'E2F5EC', color: 'auto' }
                  : rIdx % 2 === 0
                    ? { type: docx.ShadingType.CLEAR, fill: 'F8FAFC', color: 'auto' }
                    : undefined,
              children: [
                new docx.Paragraph({
                  alignment: docx.AlignmentType.CENTER,
                  bidirectional: true,
                  spacing: { before: 60, after: 60 },
                  children: buildInlineDocxRuns(docx, cellText, 22, rIdx === 0 ? '065F46' : '1E293B', rIdx === 0, false, resolveFootnote),
                }),
              ],
            })
        ),
      })
  );
  return new docx.Table({ width: { size: 100, type: docx.WidthType.PERCENTAGE }, visuallyRightToLeft: true, rows });
}

export function buildChapterDocxBlocks(
  docx: DocxLib,
  title: string,
  content: string,
  resolveFootnote?: DocxFootnoteResolver
): Array<Paragraph | Table> {
  const blocks: Array<Paragraph | Table> = [
    createDocxRtlParagraph(docx, title, 34, true, docx.AlignmentType.RIGHT, '065F46', 280, 120, docx.HeadingLevel.HEADING_1),
  ];

  for (const block of parseMarkdownBlocks(content || '')) {
    switch (block.kind) {
      case 'table': {
        const wordTable = buildDocxTableFromRows(docx, block.rows, resolveFootnote);
        if (wordTable) blocks.push(wordTable);
        break;
      }
      case 'heading': {
        const cfg =
          block.level === 4
            ? { size: 24, color: '0F766E', after: 140, before: 160, h: docx.HeadingLevel.HEADING_4 }
            : block.level === 3
              ? { size: 26, color: '0F766E', after: 160, before: 200, h: docx.HeadingLevel.HEADING_3 }
              : block.level === 2
                ? { size: 30, color: '065F46', after: 200, before: 240, h: docx.HeadingLevel.HEADING_2 }
                : { size: 32, color: '065F46', after: 240, before: 240, h: docx.HeadingLevel.HEADING_2 };
        blocks.push(
          new docx.Paragraph({
            heading: cfg.h,
            alignment: docx.AlignmentType.RIGHT,
            bidirectional: true,
            spacing: { before: cfg.before, after: cfg.after, line: 340 },
            children: buildInlineDocxRuns(docx, block.text, cfg.size, cfg.color, true, false, resolveFootnote),
          })
        );
        break;
      }
      case 'hr':
        blocks.push(
          new docx.Paragraph({
            bidirectional: true,
            spacing: { before: 140, after: 140 },
            border: { bottom: { style: docx.BorderStyle.SINGLE, size: 6, color: 'CBD5E1', space: 4 } },
            children: [],
          })
        );
        break;
      case 'blockquote':
        block.lines.forEach((quoteLine) => {
          blocks.push(
            new docx.Paragraph({
              alignment: docx.AlignmentType.BOTH,
              bidirectional: true,
              spacing: { before: 80, after: 120, line: 340 },
              indent: { left: 240, right: 360 },
              shading: { type: docx.ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
              border: { right: { style: docx.BorderStyle.SINGLE, size: 18, color: '065F46', space: 10 } },
              children: buildInlineDocxRuns(docx, quoteLine, 24, '334155', false, true, resolveFootnote),
            })
          );
        });
        break;
      case 'unordered-list':
        block.items.forEach((item) => {
          blocks.push(
            new docx.Paragraph({
              alignment: docx.AlignmentType.BOTH,
              bidirectional: true,
              spacing: { after: 110, line: 340 },
              indent: { right: 480, hanging: 240 },
              children: [
                createDocxRtlRun(docx, '•  ', 26, true, '065F46'),
                ...buildInlineDocxRuns(docx, item, 26, '111827', false, false, resolveFootnote),
              ],
            })
          );
        });
        break;
      case 'ordered-list':
        block.items.forEach((item) => {
          blocks.push(
            new docx.Paragraph({
              alignment: docx.AlignmentType.BOTH,
              bidirectional: true,
              spacing: { after: 110, line: 340 },
              indent: { right: 520, hanging: 280 },
              children: [
                createDocxRtlRun(docx, `${item.marker} `, 26, true, '065F46'),
                ...buildInlineDocxRuns(docx, item.text, 26, '111827', false, false, resolveFootnote),
              ],
            })
          );
        });
        break;
      case 'codeblock':
        blocks.push(
          new docx.Paragraph({
            alignment: docx.AlignmentType.LEFT,
            bidirectional: false,
            spacing: { before: 100, after: 140, line: 280 },
            shading: { type: docx.ShadingType.CLEAR, fill: 'F1F5F9', color: 'auto' },
            children: [new docx.TextRun({ text: block.code, font: 'Consolas', size: 20, color: '0F172A' })],
          })
        );
        break;
      default:
        blocks.push(
          new docx.Paragraph({
            alignment: docx.AlignmentType.BOTH,
            bidirectional: true,
            spacing: { after: 180, line: 360 },
            indent: { firstLine: 420 },
            children: buildInlineDocxRuns(docx, block.text, 26, '111827', false, false, resolveFootnote),
          })
        );
    }
  }
  return blocks;
}
