import { Injectable, inject } from '@angular/core';
import type { Paragraph, HeadingLevel, AlignmentType } from 'docx';
import { CameraReadyService } from '../features/camera-ready-publishing/services/camera-ready.service';
import { PublishingMetadata } from '../features/camera-ready-publishing/models/camera-ready.models';
import { UNIVERSITIES, UniversityFormatPreset } from '../features/academic-suite/university-layout-formatter.component';
import { TEMPLATES as APPENDIX_TEMPLATES } from '../features/academic-suite/thesis-appendices-generator.component';
import { toSoraniNumber } from '../pipes/sorani-number.pipe';
import { ExportReportBuilder, VerifiedSourceExportItem, WordCountExportAudit } from './export-report-builder';

import { AcademicCitationManager } from './academic-citation-manager.service';
import { buildPrintableManuscriptHtml, extractTablesAndFiguresFromChapters } from './word-export-html';

export interface ExportChapterData { title: string; content: string; }
export interface ExportSourceItem { id?: string; title: string; author: string; year?: number | string; doi?: string; publisher?: string; }
export interface FullManuscriptExportOptions {
  title: string;
  discipline?: string;
  academicLevel?: string;
  chapters: ExportChapterData[];
  sources?: ExportSourceItem[];
  abstractText?: string;
  customUniversityId?: string;
  appendices?: Array<{ title: string; content: string }>;
  verifiedSourcesReport?: VerifiedSourceExportItem[];
  wordCountAuditReport?: WordCountExportAudit;
}

@Injectable({ providedIn: 'root' })
export class WordExportService {
  private cameraReadyService = inject(CameraReadyService);
  private citationManager = inject(AcademicCitationManager);

  public getActiveUniversityPreset(customId?: string): UniversityFormatPreset {
    let uniId = customId;
    if (!uniId) {
      try { uniId = localStorage.getItem('mam_selected_university') || 'salahaddin'; } catch { uniId = 'salahaddin'; }
    }
    return UNIVERSITIES.find(u => u.id === uniId) || UNIVERSITIES[0];
  }

  public getActiveMetadata(fallbackTitle: string): PublishingMetadata {
    const meta = this.cameraReadyService.loadMetadata();
    if (!meta.titleKurdish?.trim()) meta.titleKurdish = fallbackTitle || 'توێژینەوەی ئەکادیمی';
    return meta;
  }

  public getDefaultAppendices(): Array<{ title: string; content: string }> {
    return [];
  }

  private extractTablesAndFigures(chapters: ExportChapterData[]): { tables: string[]; figures: string[] } {
    return extractTablesAndFiguresFromChapters(chapters);
  }

  async generateDocxBlob(
    title: string,
    discipline: string = 'زانستە گشتییەکان',
    academicLevel: string = 'ماستەر',
    chapters: ExportChapterData[] = [],
    options?: Partial<FullManuscriptExportOptions>
  ): Promise<Blob> {
    const { Document, HeadingLevel, Packer, Paragraph, TextRun, AlignmentType, SectionType, Footer, PageNumber, NumberFormat } = await import('docx');
    const uni = this.getActiveUniversityPreset(options?.customUniversityId);
    const meta = this.getActiveMetadata(title);
    
    // Retrieve real sources from options or from citationManager
    let sources = options?.sources || [];
    if (sources.length === 0) {
      const recorded = this.citationManager.getAllSources();
      if (recorded.length > 0) {
        sources = recorded.map((s, idx) => ({
          id: s.id || `src_${idx}`,
          author: s.author,
          title: s.title,
          year: s.year,
          publisher: s.publisherOrJournal
        }));
      }
    }

    let abstract = options?.abstractText || '';
    if (!abstract) {
      const absCh = chapters.find(c => c.title.includes('پوختە') || c.title.toLowerCase().includes('abstract'));
      if (absCh && absCh.content) {
        abstract = absCh.content.replace(/#+\s*/g, '').replace(/---/g, '').trim();
      }
    }
    if (!abstract) {
      abstract = meta.ethicalStatement || 'ئەم توێژینەوەیە بەدواداچوونی ورد بۆ ئارگیومێنتە زانستییەکان و ڕەهەندە مەعریفییەکانی بابەتەکە دەکات بەپێی میتۆدۆلۆژیای ئەکادیمی.';
    }

    const appendices = options?.appendices || [];

    const rightMarginTwips = Math.round((uni.innerGutterMarginCm || 3.5) * 567);
    const outerMarginTwips = Math.round((uni.outerMarginCm || 2.5) * 567);
    const fontName = 'UniQAIDAR';

    const mkP = (txt: string, size = 26, bold = false, align: any = AlignmentType.RIGHT, after = 180, line?: number, pageBreak = false, heading?: any) =>
      new Paragraph({
        heading,
        children: [new TextRun({ text: txt, size, bold, font: fontName })],
        alignment: align,
        bidirectional: true,
        pageBreakBefore: pageBreak,
        spacing: { after, line }
      });

    const frontMatterChildren: Paragraph[] = [];
    const mainBodyChildren: Paragraph[] = [];
    const { tables, figures } = this.extractTablesAndFigures(chapters);

    // --- SECTION 1: FRONT MATTER ---
    // 1. Title Page (No page number on first page)
    frontMatterChildren.push(
      mkP('حکومەتی هەرێمی کوردستان - عێراق', 24, true, AlignmentType.CENTER, 100),
      mkP('وەزارەتی خوێندنی باڵا و توێژینەوەی زانستی', 24, true, AlignmentType.CENTER, 100),
      mkP(uni.nameKurdish, 28, true, AlignmentType.CENTER, 100),
      mkP(`${meta.faculty || 'کۆلێژی خوێندنی باڵا'} - ${meta.department || 'بەشی زانستی'}`, 22, false, AlignmentType.CENTER, 500),
      mkP(meta.titleKurdish || title, 36, true, AlignmentType.CENTER, 200, undefined, false, HeadingLevel.TITLE)
    );
    if (meta.titleEnglish) {
      frontMatterChildren.push(new Paragraph({
        children: [new TextRun({ text: meta.titleEnglish, size: 24, italics: true, font: 'Times New Roman' })],
        alignment: AlignmentType.CENTER,
        spacing: { after: 350 }
      }));
    }
    const degreeLabel = { bachelor: 'نامەی بەکالۆریۆس', master: 'تێزی ماستەر', phd: 'تێزی دکتۆرا', postdoc: 'توێژینەوەی پۆست-دکتۆرا', book: 'کتێبی زانستی' }[meta.academicDegree] || `بڕوانامەی ${academicLevel}`;
    frontMatterChildren.push(
      mkP(`پێشکەش کراوە بۆ ئەنجوومەنی کۆلێژ بۆ بەدەستهێنانی: ${degreeLabel}`, 24, true, AlignmentType.CENTER, 350),
      mkP('ئامادەکردنی توێژەر:', 22, true, AlignmentType.CENTER, 40),
      mkP(meta.authorName || 'ناوی توێژەر', 26, true, AlignmentType.CENTER, 250),
      mkP('سەرپەرشتیاری زانستی:', 22, true, AlignmentType.CENTER, 40),
      mkP(meta.supervisorName || 'پ. د. سەرپەرشتیاری تێز', 26, true, AlignmentType.CENTER, 350),
      mkP(`ساڵی ئەکادیمی: ${meta.publicationYear || '٢٠٢٦'} زایینی | هەولێر`, 22, true, AlignmentType.CENTER, 200),
      new Paragraph({ children: [], pageBreakBefore: true })
    );

    // 2. Supervisor & Viva Declaration
    frontMatterChildren.push(
      mkP('بەیاننامەی سەرپەرشتیاری زانستی و بڕیاری لیژنەی تاوتوێ', 30, true, AlignmentType.RIGHT, 200, undefined, false, HeadingLevel.HEADING_1),
      mkP('بەیاننامەی سەرپەرشتیار:', 24, true, AlignmentType.RIGHT, 100),
      mkP('ئەم نامەیە لەژێر چاودێری و سەرپەرشتیی ئەم ڕاوێژکارەدا بەپێی ستانداردە زانستییەکان تەواو کراوە و شایستەی ئەوەیە پێشکەش بە ئەنجوومەنی لیژنەی تاوتوێکردن (Viva Committee) بکرێت بۆ بەدەستهێنانی بڕوانامە.', 24, false, AlignmentType.RIGHT, 300, 360),
      mkP('واژۆی سەرپەرشتیار: ___________________          بەروار: ____ / ____ / ٢٠٢٦', 22, true, AlignmentType.RIGHT, 400),
      mkP('بڕیاری لیژنەی تاوتوێکردن (Viva Committee Decision):', 24, true, AlignmentType.RIGHT, 100),
      mkP('ئێمە وەک سەرۆک و ئەندامانی لیژنەی تاوتوێکردن، دوای ئەنجامدانی بەرگریی ئاشکرا و گفتوگۆی زانستی، بڕیارمان دا بە پەسەندکردنی ئەم تێزە بە پلەی شایستە بۆ بەدەستهێنانی پلەی زانستی.', 24, false, AlignmentType.RIGHT, 300, 360),
      mkP('سەرۆکی لیژنە: _________________   ئەندام: _________________   ئەندام: _________________', 22, true, AlignmentType.CENTER, 200),
      new Paragraph({ children: [], pageBreakBefore: true })
    );

    // 3. Dedication & Acknowledgments
    frontMatterChildren.push(
      mkP('پێشکەشکردن (Dedication)', 30, true, AlignmentType.RIGHT, 180, undefined, false, HeadingLevel.HEADING_1),
      mkP('پێشکەشە بە ڕۆحی پاکی شەهیدانی کوردستان، بە باوک و دایکم کە چرای هەمیشەیی ڕێگەی زانست و ژیانم بوون، و بە هەموو ئەو توێژەر و دڵسۆزانەی خزمەت بە زمان و ناسنامەی نەتەوەکەمان دەکەن.', 25, false, AlignmentType.RIGHT, 400, 360),
      mkP('سوپاس و پێزانین (Acknowledgments)', 30, true, AlignmentType.RIGHT, 180, undefined, false, HeadingLevel.HEADING_1),
      mkP('پێش هەموو شتێک سوپاس و ستایش بۆ پەروەردگاری مەزن کە توانای پێ بەخشیم ئەم ئەرکە زانستییە تەواو بکەم. سوپاسی تایبەتم بۆ سەرپەرشتیاری بەڕێزم کە بە ڕێنوێنییە وردەکانی ڕێگەی لێکۆڵینەوەی بۆ ڕۆشن کردمەوە. هەروەها سوپاسی سەرجەم مامۆستایانی بەش و کتێبخانەکان دەکەم بۆ هاوکارییە بەردەوامەکانیان.', 25, false, AlignmentType.RIGHT, 240, 360),
      new Paragraph({ children: [], pageBreakBefore: true })
    );

    // 4. Abstract
    frontMatterChildren.push(
      mkP('پوختەی توێژینەوە (Kurdish Abstract)', 32, true, AlignmentType.RIGHT, 200, undefined, false, HeadingLevel.HEADING_1),
      mkP(abstract || 'ئەم توێژینەوەیە لە چوارچێوەی لێکۆڵینەوەیەکی زانستی بەپێی ستانداردە ئەکادیمییەکان ئەنجامدراوە.', 27, false, AlignmentType.RIGHT, 240, 360),
      mkP(`کلیلەوشەکان: ${discipline}، مێتۆدۆلۆژیا، سۆرانی پێوەر، ئەکادیمی، فرەدەنگی`, 24, true, AlignmentType.RIGHT, 400),
      new Paragraph({ children: [], pageBreakBefore: true })
    );

    // Filter out front matter chapters from main body to avoid duplicating them
    const bodyChapters = chapters.filter(c => 
      !c.title.includes('پێشکەشکردن') && 
      !c.title.includes('پێشکەشە') && 
      !c.title.includes('سوپاس و پێزانین') && 
      !c.title.includes('پوختەی توێژینەوە') && 
      !c.title.includes('پێڕستی بابەتەکان')
    );

    // 5. Table of Contents
    frontMatterChildren.push(mkP('پێڕستی بابەتەکان (Table of Contents)', 32, true, AlignmentType.RIGHT, 240, undefined, false, HeadingLevel.HEADING_1));
    bodyChapters.forEach((ch, idx) => {
      const cleanTitle = ch.title.startsWith('بەشی') ? ch.title : `بەشی ${toSoraniNumber(idx + 1)}: ${ch.title}`;
      frontMatterChildren.push(mkP(cleanTitle, 24, true, AlignmentType.RIGHT, 100));
    });
    frontMatterChildren.push(
      mkP('لیستی سەرچاوە و ژێدەرەکان (References)', 24, true, AlignmentType.RIGHT, 100)
    );
    if (appendices.length > 0) {
      frontMatterChildren.push(mkP('پاشکۆکان (Appendices)', 24, true, AlignmentType.RIGHT, 240));
    }

    // 6. Table of Tables (Auto-generated if tables exist)
    if (tables.length > 0) {
      frontMatterChildren.push(
        new Paragraph({ children: [], pageBreakBefore: true }),
        mkP('پێڕستی خشتەکان (Table of Tables)', 30, true, AlignmentType.RIGHT, 200, undefined, false, HeadingLevel.HEADING_1)
      );
      tables.forEach(t => frontMatterChildren.push(mkP(t, 23, false, AlignmentType.RIGHT, 100)));
    }

    // 7. Table of Figures (Auto-generated if figures exist)
    if (figures.length > 0) {
      frontMatterChildren.push(
        new Paragraph({ children: [], pageBreakBefore: true }),
        mkP('پێڕستی وێنە و شێوەکان (Table of Figures)', 30, true, AlignmentType.RIGHT, 200, undefined, false, HeadingLevel.HEADING_1)
      );
      figures.forEach(f => frontMatterChildren.push(mkP(f, 23, false, AlignmentType.RIGHT, 100)));
    }

    // --- SECTION 2: MAIN BODY (Starts at page 1 Decimal) ---
    bodyChapters.forEach((chapter, index) => {
      const cleanTitle = chapter.title.startsWith('بەشی') 
        ? chapter.title 
        : `بەشی ${toSoraniNumber(index + 1)}: ${chapter.title}`;
      mainBodyChildren.push(mkP(cleanTitle, 32, true, AlignmentType.RIGHT, 240, undefined, false, HeadingLevel.HEADING_1));
      const paras = String(chapter.content || '').split(/\n{2,}|\r\n{2,}/);
      const bodyParas: string[] = [];
      const footnoteParas: string[] = [];
      let inFootnotes = false;

      paras.filter(Boolean).forEach(rawP => {
        const clean = rawP.replace(/\n/g, ' ').trim();
        if (clean.includes('پەراوێزەکان') || clean.includes('Footnotes') || clean === '--- پەراوێز ---') {
          inFootnotes = true;
          return;
        }
        if (inFootnotes || /^\[([\u0660-\u0669\d]+)\]\s+/.test(clean)) {
          footnoteParas.push(clean);
        } else {
          bodyParas.push(clean);
        }
      });

      bodyParas.forEach(clean => {
        const isSub = clean.startsWith('###') || clean.startsWith('##');
        mainBodyChildren.push(mkP(clean.replace(/^#+\s*/, ''), isSub ? 28 : 27, isSub, AlignmentType.RIGHT, 160, 360, false, isSub ? HeadingLevel.HEADING_2 : undefined));
      });

      if (footnoteParas.length > 0) {
        mainBodyChildren.push(mkP('────────────────────────', 18, false, AlignmentType.RIGHT, 80));
        footnoteParas.forEach(fn => mainBodyChildren.push(mkP(fn, 21, false, AlignmentType.RIGHT, 70, 240)));
      }

      mainBodyChildren.push(new Paragraph({ children: [], pageBreakBefore: true }));
    });

    // Bibliography
    mainBodyChildren.push(mkP('لیستی سەرچاوە و ژێدەرە زانستییەکان (Bibliography)', 32, true, AlignmentType.RIGHT, 240, undefined, false, HeadingLevel.HEADING_1));
    if (sources.length > 0) {
      sources.forEach((s, idx) => mainBodyChildren.push(mkP(`${toSoraniNumber(idx + 1)}. ${s.author} (${toSoraniNumber(s.year) || 'بێ ساڵ'}). ${s.title}. ${s.publisher || ''} ${s.doi ? `DOI: ${s.doi}` : ''}`.trim(), 24, false, AlignmentType.RIGHT, 120)));
    } else {
      mainBodyChildren.push(mkP('سەرچاوەکان بەپێی شێوازی APA 7th Edition ڕیزکراون.', 24, false, AlignmentType.RIGHT, 200));
    }

    // Appendices
    if (appendices.length > 0) {
      mainBodyChildren.push(
        new Paragraph({ children: [], pageBreakBefore: true }),
        mkP('پاشکۆکان و فۆڕمەکانی لێژنەی ئەخلاقی (Appendices)', 32, true, AlignmentType.RIGHT, 240, undefined, false, HeadingLevel.HEADING_1)
      );
      appendices.forEach(app => {
        mainBodyChildren.push(
          mkP(app.title, 28, true, AlignmentType.RIGHT, 120, undefined, false, HeadingLevel.HEADING_2),
          mkP(app.content.replace(/#+\s*/g, ''), 24, false, AlignmentType.RIGHT, 200, 360)
        );
      });
    }

    // Reports: Source Verification and Word Count Compliance
    if (options?.verifiedSourcesReport) {
      const vReports = await ExportReportBuilder.buildDocxVerificationReport(options.verifiedSourcesReport);
      mainBodyChildren.push(...vReports);
    }
    if (options?.wordCountAuditReport) {
      const wcReports = await ExportReportBuilder.buildDocxWordCountReport(options.wordCountAuditReport);
      mainBodyChildren.push(...wcReports);
    }

    const document = new Document({
      sections: [
        // Section 1: Front Matter with Abjad / Roman Pagination & Unnumbered Title Page
        {
          properties: {
            type: SectionType.NEXT_PAGE,
            page: {
              margin: { top: outerMarginTwips, right: rightMarginTwips, bottom: outerMarginTwips, left: outerMarginTwips },
              pageNumbers: { start: 1, formatType: NumberFormat.ARABIC_ABJAD }
            }
          },
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ children: [PageNumber.CURRENT], font: fontName, size: 22 })]
                })
              ]
            })
          },
          children: frontMatterChildren
        },
        // Section 2: Main Body with Arabic / Kurdish Numerals starting strictly at 1
        {
          properties: {
            type: SectionType.NEXT_PAGE,
            page: {
              margin: { top: outerMarginTwips, right: rightMarginTwips, bottom: outerMarginTwips, left: outerMarginTwips },
              pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL }
            }
          },
          footers: {
            default: new Footer({
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ children: [PageNumber.CURRENT], font: fontName, size: 22 })]
                })
              ]
            })
          },
          children: mainBodyChildren
        }
      ]
    });

    return Packer.toBlob(document);
  }

  public generatePrintableHTML(options: FullManuscriptExportOptions): string {
    const uni = this.getActiveUniversityPreset(options.customUniversityId);
    const meta = this.getActiveMetadata(options.title);
    const appendices = options.appendices?.length ? options.appendices : this.getDefaultAppendices();
    return buildPrintableManuscriptHtml(options, uni, meta, appendices);
  }

  public exportToPrintablePdf(options: FullManuscriptExportOptions): void {
    const html = this.generatePrintableHTML(options);
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => { printWindow.print(); }, 500);
  }

  public generateManuscriptTextBlob(title: string, discipline: string, academicLevel: string, chapters: ExportChapterData[]): Blob {
    const html = this.generatePrintableHTML({ title, discipline, academicLevel, chapters });
    return new Blob(['\ufeff' + html], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document;charset=utf-8' });
  }
}
