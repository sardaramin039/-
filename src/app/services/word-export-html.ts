import { PublishingMetadata } from '../features/camera-ready-publishing/models/camera-ready.models';
import { UniversityFormatPreset } from '../features/academic-suite/university-layout-formatter.component';
import { toSoraniNumber } from '../pipes/sorani-number.pipe';
import { ExportReportBuilder } from './export-report-builder';
import type { ExportChapterData, FullManuscriptExportOptions } from './word-export';

export function extractTablesAndFiguresFromChapters(
  chapters: ExportChapterData[]
): { tables: string[]; figures: string[] } {
  const tables: string[] = [];
  const figures: string[] = [];

  chapters.forEach((ch, chIdx) => {
    const content = ch.content || '';
    const tableMatches = content.match(/(?:خشتەی?\s*\(?[\u0660-\u0669\d]+[-\u0660-\u0669\d]*\)?[:\s\-]+[^\n\r]+)/g);
    if (tableMatches) {
      tableMatches.forEach(t => tables.push(t.trim()));
    } else if (content.includes('|') && content.includes('---')) {
      tables.push(`خشتەی (${toSoraniNumber(chIdx + 1)}-١): داتای شیکاری و دەقی تەوەری بەشی ${toSoraniNumber(chIdx + 1)}`);
    }

    const figMatches = content.match(/(?:شێوەی?\s*\(?[\u0660-\u0669\d]+[-\u0660-\u0669\d]*\)?[:\s\-]+[^\n\r]+|وێنەی?\s*\(?[\u0660-\u0669\d]+[-\u0660-\u0669\d]*\)?[:\s\-]+[^\n\r]+)/g);
    if (figMatches) {
      figMatches.forEach(f => figures.push(f.trim()));
    }
  });

  return { tables, figures };
}

export function buildPrintableManuscriptHtml(
  options: FullManuscriptExportOptions,
  uni: UniversityFormatPreset,
  meta: PublishingMetadata,
  appendices: Array<{ title: string; content: string }>
): string {
  const chapters = options.chapters || [];
  const sources = options.sources || [];
  const abstract = options.abstractText || meta.ethicalStatement || '';
  const rightMargin = `${uni.innerGutterMarginCm || 3.5}cm`;
  const otherMargin = `${uni.outerMarginCm || 2.5}cm`;
  const { tables, figures } = extractTablesAndFiguresFromChapters(chapters);

  const abjad = ['أ', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'هـ', 'و', 'ز', 'ح', 'ط', 'ی'];
  let abjadIdx = 0;

  let html = `<!DOCTYPE html><html lang="ku" dir="rtl"><head><meta charset="UTF-8"><title>${meta.titleKurdish || options.title}</title>
<style>
@page { size: A4 portrait; margin-top: ${otherMargin}; margin-bottom: ${otherMargin}; margin-left: ${otherMargin}; margin-right: ${rightMargin}; }
body { font-family: 'UniQAIDAR', 'Unikurd Goran', 'Traditional Arabic', 'Segoe UI', Tahoma, sans-serif; direction: rtl; text-align: justify; color: #0f172a; line-height: 1.85; padding: 0; margin: 0; font-size: 13.5pt; }
.page-break { page-break-after: always; break-after: page; }
.title-page { text-align: center; padding-top: 30px; min-height: 88vh; display: flex; flex-direction: column; justify-content: space-between; }
.uni-header { font-size: 15pt; font-weight: bold; line-height: 1.6; margin-bottom: 30px; }
.thesis-title { font-size: 22pt; font-weight: bold; color: #1e293b; margin: 20px 0 10px; }
.authors-box { font-size: 13pt; line-height: 2; margin: 25px 0; }
h1.sec-title { font-size: 18pt; font-weight: bold; border-bottom: 2px solid #334155; padding-bottom: 8px; margin-top: 30px; margin-bottom: 20px; }
h2.sub-title { font-size: 15pt; font-weight: bold; color: #334155; margin-top: 25px; margin-bottom: 12px; }
p { margin-bottom: 16px; text-indent: 0.8cm; }
.meta-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0; text-indent: 0; }
.toc-item { display: flex; justify-content: space-between; border-bottom: 1px dotted #cbd5e1; padding: 8px 0; font-weight: bold; font-size: 12pt; }
.ref-item { margin-bottom: 12px; text-indent: -0.8cm; padding-right: 0.8cm; font-size: 12pt; }
.footer-badge { text-align: center; font-size: 11pt; color: #64748b; font-family: 'UniQAIDAR', serif; margin-top: 30px; border-top: 1px solid #e2e8f0; padding-top: 6px; }
@media print { body { padding: 0; } .no-print { display: none; } }
</style></head><body>
<div class="title-page page-break">
  <div class="uni-header">
    <div>حکومەتی هەرێمی کوردستان - عێراق</div>
    <div>وەزارەتی خوێندنی باڵا و توێژینەوەی زانستی</div>
    <div>${uni.nameKurdish}</div>
    <div>${meta.faculty || 'کۆلێژی خوێندنی باڵا'} - ${meta.department || 'بەشی زانستی'}</div>
  </div>
  <div>
    <h1 class="thesis-title">${meta.titleKurdish || options.title}</h1>
    ${meta.titleEnglish ? `<div style="font-size:13pt;color:#64748b;font-style:italic;">${meta.titleEnglish}</div>` : ''}
    <div style="font-size:13pt;font-weight:bold;margin:25px 0;">پێشکەش کراوە بۆ ئەنجوومەنی کۆلێژ بۆ بەدەستهێنانی بڕوانامەی ئەکادیمی</div>
  </div>
  <div class="authors-box">
    <div><strong>ئامادەکردنی توێژەر:</strong> ${meta.authorName || 'ناوی توێژەر'}</div>
    <div><strong>سەرپەرشتیاری زانستی:</strong> ${meta.supervisorName || 'پ. د. سەرپەرشتیاری تێز'}</div>
  </div>
  <div style="font-size:12pt;font-weight:bold;border-top:1px solid #cbd5e1;padding-top:12px;">ساڵی ئەکادیمی: ${meta.publicationYear || '٢٠٢٦'} زایینی | ${uni.city}</div>
</div>

<div class="page-break">
  <h1 class="sec-title">بەیاننامەی سەرپەرشتیار و بڕیاری لیژنەی تاوتوێ</h1>
  <p><strong>بەیاننامەی سەرپەرشتیار:</strong> ئەم نامەیە لەژێر چاودێری و سەرپەرشتیی ئەم ڕاوێژکارەدا تەواو کراوە و شایستەیە پێشکەش بە ئەنجوومەنی لیژنەی تاوتوێکردن (Viva) بکرێت.</p>
  <p><strong>بڕیاری لیژنەی تاوتوێکردن:</strong> ئێمە وەک ئەندامانی لیژنەی تاوتوێ، دوای گفتوگۆی زانستی، بڕیارمان دا بە پەسەندکردنی ئەم تێزە بە پلەی نایاب.</p>
  <div class="footer-badge">پەڕەی ${abjad[++abjadIdx]}</div>
</div>

<div class="page-break">
  <h1 class="sec-title">پێشکەشکردن و سوپاس و پێزانین (Dedication & Acknowledgments)</h1>
  <p><strong>پێشکەشکردن:</strong> ${chapters.find(c => c.title.includes('پێشکەش'))?.content?.replace(/#+\s*/g, '') || 'پێشکەشە بە کەسوکاری سەربەرزی شەهیدان، دایک و باوکم و هەموو دڵسۆزانی زمانی کوردی.'}</p>
  <p><strong>سوپاس و پێزانین:</strong> ${chapters.find(c => c.title.includes('سوپاس'))?.content?.replace(/#+\s*/g, '') || 'سوپاسی بێپایان بۆ پەروەردگار و ڕێز و پێزانین بۆ سەرپەرشتیاری بەڕێزم و مامۆستایانی کۆلێژ.'}</p>
  <div class="footer-badge">پەڕەی ${abjad[++abjadIdx]}</div>
</div>

<div class="page-break">
  <h1 class="sec-title">پوختەی توێژینەوە (Kurdish Abstract)</h1>
  <div class="meta-card"><p style="text-indent: 0; margin-bottom: 0;">${abstract}</p></div>
  <p><strong>کلیلەوشەکان:</strong> ${options.discipline || 'توێژینەوەی زانستی'}، سۆرانی پێوەر، میتۆدۆلۆژیا، ${uni.nameKurdish}.</p>
  <div class="footer-badge">پەڕەی ${abjad[++abjadIdx]}</div>
</div>

<div class="page-break">
  <h1 class="sec-title">پێڕستی بابەتەکان (Table of Contents)</h1>
  <div style="margin-top: 15px;">
`;
  const bodyChapters = chapters.filter(c =>
    !c.title.includes('پێشکەشکردن') &&
    !c.title.includes('پێشکەشە') &&
    !c.title.includes('سوپاس و پێزانین') &&
    !c.title.includes('پوختەی توێژینەوە') &&
    !c.title.includes('پێڕستی بابەتەکان')
  );

  bodyChapters.forEach((ch, idx) => {
    const cleanTitle = ch.title.startsWith('بەشی') ? ch.title : `بەشی ${toSoraniNumber(idx + 1)}: ${ch.title}`;
    html += `    <div class="toc-item"><span>${cleanTitle}</span><span>لاپەڕە ${toSoraniNumber((idx * 15) + 1)}</span></div>\n`;
  });
  html += `    <div class="toc-item"><span>لیستی سەرچاوە و ژێدەرەکان (Bibliography)</span><span>سەرچاوە</span></div>\n`;
  if (appendices.length > 0) {
    html += `    <div class="toc-item"><span>پاشکۆکان (Appendices)</span><span>پاشکۆ</span></div>\n`;
  }
  html += `  </div>
  <div class="footer-badge">پەڕەی ${abjad[++abjadIdx]}</div>
</div>
`;

  if (tables.length > 0) {
    html += `<div class="page-break"><h1 class="sec-title">پێڕستی خشتەکان (Table of Tables)</h1>\n`;
    tables.forEach((t, idx) => {
      html += `  <div class="toc-item"><span>${t}</span><span>خشتەی ${toSoraniNumber(idx + 1)}</span></div>\n`;
    });
    html += `  <div class="footer-badge">پەڕەی ${abjad[++abjadIdx]}</div></div>\n`;
  }

  if (figures.length > 0) {
    html += `<div class="page-break"><h1 class="sec-title">پێڕستی وێنە و شێوەکان (Table of Figures)</h1>\n`;
    figures.forEach((f, idx) => {
      html += `  <div class="toc-item"><span>${f}</span><span>شێوەی ${toSoraniNumber(idx + 1)}</span></div>\n`;
    });
    html += `  <div class="footer-badge">پەڕەی ${abjad[++abjadIdx]}</div></div>\n`;
  }

  let pageNum = 1;
  bodyChapters.forEach((ch, idx) => {
    const cleanTitle = ch.title.startsWith('بەشی') ? ch.title : `بەشی ${toSoraniNumber(idx + 1)}: ${ch.title}`;
    html += `<div class="page-break"><h1 class="sec-title">${cleanTitle}</h1>\n`;
    const paragraphs = String(ch.content || '').split(/\n{2,}|\r\n{2,}/);
    const bodyParas: string[] = [];
    const footnoteParas: string[] = [];
    let inFootnotes = false;

    paragraphs.filter(Boolean).forEach(pText => {
      const clean = pText.trim();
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
      if (clean.startsWith('###') || clean.startsWith('##')) {
        html += `<h2 class="sub-title">${clean.replace(/^#+\s*/, '')}</h2>\n`;
      } else {
        html += `<p>${clean.replace(/\n/g, '<br>')}</p>\n`;
      }
    });

    if (footnoteParas.length > 0) {
      html += `<div style="margin-top: 25px; border-top: 1px solid #94a3b8; padding-top: 10px; font-size: 10.5pt; color: #334155;">\n`;
      footnoteParas.forEach(fn => { html += `<div style="margin-bottom: 5px; line-height: 1.5;">${fn}</div>\n`; });
      html += `</div>\n`;
    }
    html += `<div class="footer-badge">لاپەڕە ${toSoraniNumber(pageNum++)}</div>\n</div>\n`;
  });

  html += `<div class="page-break"><h1 class="sec-title">لیستی سەرچاوە و ژێدەرە زانستییەکان (Bibliography)</h1>\n`;
  if (sources.length > 0) {
    sources.forEach((s, idx) => {
      html += `<div class="ref-item">${toSoraniNumber(idx + 1)}. ${s.author} (${toSoraniNumber(s.year) || 'بێ ساڵ'}). <i>${s.title}</i>. ${s.publisher || ''} ${s.doi ? `DOI: ${s.doi}` : ''}</div>\n`;
    });
  } else {
    html += `<p>سەرجەم سەرچاوەکان بەپێی ستانداردی ئەکادیمی ڕیزکراون.</p>\n`;
  }
  html += `<div class="footer-badge">لاپەڕە ${toSoraniNumber(pageNum++)}</div>\n</div>\n`;

  if (appendices.length > 0) {
    html += `<div><h1 class="sec-title">پاشکۆکان و بەڵگەنامە ئەخلاقییەکان (Appendices & IRB)</h1>\n`;
    appendices.forEach(app => {
      html += `<h2 class="sub-title">${app.title}</h2><div class="meta-card"><pre style="font-family: inherit; white-space: pre-wrap; font-size: 12pt;">${app.content}</pre></div>\n`;
    });
    html += `<div class="footer-badge">لاپەڕە ${toSoraniNumber(pageNum++)}</div>\n</div>\n`;
  }

  if (options.verifiedSourcesReport?.length || options.wordCountAuditReport) {
    html += ExportReportBuilder.buildHtmlReports(options.verifiedSourcesReport || [], options.wordCountAuditReport);
  }

  html += `</body></html>`;
  return html;
}
