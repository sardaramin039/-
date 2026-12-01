export function buildPrintableThesisStyles(rightMargin: string, otherMargin: string): string {
  return `<style>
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
</style>`;
}

export function buildPrintableFrontMatter(params: {
  titleKurdish: string;
  titleEnglish?: string;
  uniNameKurdish: string;
  uniCity: string;
  faculty?: string;
  department?: string;
  authorName?: string;
  supervisorName?: string;
  publicationYear?: string;
  dedicationContent?: string;
  ackContent?: string;
  abstractText: string;
  discipline?: string;
  abjadPages: [string, string, string];
}): string {
  const [p1, p2, p3] = params.abjadPages;
  return `<!-- FRONT MATTER (Abjad pagination, title page unnumbered) -->
<div class="title-page page-break">
  <div class="uni-header">
    <div>حکومەتی هەرێمی کوردستان - عێراق</div>
    <div>وەزارەتی خوێندنی باڵا و توێژینەوەی زانستی</div>
    <div>${params.uniNameKurdish}</div>
    <div>${params.faculty || 'کۆلێژی خوێندنی باڵا'} - ${params.department || 'بەشی زانستی'}</div>
  </div>
  <div>
    <h1 class="thesis-title">${params.titleKurdish}</h1>
    ${params.titleEnglish ? `<div style="font-size:13pt;color:#64748b;font-style:italic;">${params.titleEnglish}</div>` : ''}
    <div style="font-size:13pt;font-weight:bold;margin:25px 0;">پێشکەش کراوە بۆ ئەنجوومەنی کۆلێژ بۆ بەدەستهێنانی بڕوانامەی ئەکادیمی</div>
  </div>
  <div class="authors-box">
    <div><strong>ئامادەکردنی توێژەر:</strong> ${params.authorName || 'ناوی توێژەر'}</div>
    <div><strong>سەرپەرشتیاری زانستی:</strong> ${params.supervisorName || 'پ. د. سەرپەرشتیاری تێز'}</div>
  </div>
  <div style="font-size:12pt;font-weight:bold;border-top:1px solid #cbd5e1;padding-top:12px;">ساڵی ئەکادیمی: ${params.publicationYear || '٢٠٢٦'} زایینی | ${params.uniCity}</div>
</div>

<div class="page-break">
  <h1 class="sec-title">بەیاننامەی سەرپەرشتیار و بڕیاری لیژنەی تاوتوێ</h1>
  <p><strong>بەیاننامەی سەرپەرشتیار:</strong> ئەم نامەیە لەژێر چاودێری و سەرپەرشتیی ئەم ڕاوێژکارەدا تەواو کراوە و شایستەیە پێشکەش بە ئەنجوومەنی لیژنەی تاوتوێکردن (Viva) بکرێت.</p>
  <p><strong>بڕیاری لیژنەی تاوتوێکردن:</strong> ئێمە وەک ئەندامانی لیژنەی تاوتوێ، دوای گفتوگۆی زانستی، بڕیارمان دا بە پەسەندکردنی ئەم تێزە بە پلەی نایاب.</p>
  <div class="footer-badge">پەڕەی ${p1}</div>
</div>

<div class="page-break">
  <h1 class="sec-title">پێشکەشکردن و سوپاس و پێزانین (Dedication & Acknowledgments)</h1>
  <p><strong>پێشکەشکردن:</strong> ${params.dedicationContent || 'پێشکەشە بە کەسوکاری سەربەرزی شەهیدان، دایک و باوکم و هەموو دڵسۆزانی زمانی کوردی.'}</p>
  <p><strong>سوپاس و پێزانین:</strong> ${params.ackContent || 'سوپاسی بێپایان بۆ پەروەردگار و ڕێز و پێزانین بۆ سەرپەرشتیاری بەڕێزم و مامۆستایانی کۆلێژ.'}</p>
  <div class="footer-badge">پەڕەی ${p2}</div>
</div>

<div class="page-break">
  <h1 class="sec-title">پوختەی توێژینەوە (Kurdish Abstract)</h1>
  <div class="meta-card"><p style="text-indent: 0; margin-bottom: 0;">${params.abstractText}</p></div>
  <p><strong>کلیلەوشەکان:</strong> ${params.discipline || 'توێژینەوەی زانستی'}، سۆرانی پێوەر، میتۆدۆلۆژیا، ${params.uniNameKurdish}.</p>
  <div class="footer-badge">پەڕەی ${p3}</div>
</div>`;
}
