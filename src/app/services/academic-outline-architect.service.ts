import { Injectable } from '@angular/core';

export interface AcademicOutlinePart {
  id: number;
  title: string;
  chapterLabel?: string;
  axisTitle?: string;
  subBranches?: string[];
  chapterObjective?: string;
  targetPages: number;
  targetWords: number;
  content: string;
  summary: string;
  lastFootnoteNum?: number;
  sourcesLedger?: string;
  wordCount: number;
  status: 'pending' | 'writing' | 'completed' | 'humanizing' | 'humanized' | 'error';
  errorMsg?: string;
}

export interface OutlineBuildOptions {
  projectTitle: string;
  subject: string;
  writingType: string;
  academicLevel: string;
  researchMethod: string;
  totalPages: number;
  count: number;
  customOutlineMode: boolean;
  customOutlineText: string;
}

interface ChapterBlueTemplate {
  title: string;
  axisTitle: string;
  subBranches: string[];
  objective: string;
}

const KURDISH_ORDINALS = [
  'یەکەم', 'دووەم', 'سێیەم', 'چوارەم', 'پێنجەم',
  'شەشەم', 'حەوتەم', 'هەشتەم', 'نۆیەم', 'دەیەم',
  'یازدەیەم', 'دوازدەیەم'
];

const DISCIPLINE_CORE_TEMPLATES: Record<string, ChapterBlueTemplate[]> = {
  'ئەدەب': [
    { title: 'پاشخانی تیۆری و چەمکناسیی ئەدەبی', axisTitle: 'ڕەگوریشەی چەمک و قوتابخانە ڕەخنەییەکان', subBranches: ['پێناسەی زمانەوانی و زاراوەیی', 'قوتابخانە و تیۆرە ڕەخنەییە هاوچەرخەکان', 'پێشینەی توێژینەوە ئەدەبییەکان و کەلێنی مەعریفی'], objective: 'بونیادنانی چوارچێوەی چەمکی و ڕەخنەیی' },
    { title: 'پێکهاتەی دەق، گێڕانەوە و تەکنیکە هونەرییەکان', axisTitle: 'شیکردنەوەی بونیادی و گۆشەنیگای دەق', subBranches: ['کەسایەتی، کات و شوێن لە بونیادی دەقدا', 'زمانی شاعیرانە و هێما و خوازە', 'ڕیتم، تۆن و ستراتیژیی گوتاری دەق'], objective: 'شیکردنەوەی بونیادی و شێوازناسیی دەقە نموونەییەکان' },
    { title: 'ڕەهەندە کۆمەڵایەتی، فیکری و کولتوورییەکان', axisTitle: 'پەیوەندیی دەق بە ژینگەی مێژوویی و هزرییەوە', subBranches: ['ڕەنگدانەوەی شوناس و کێشە مرۆییەکان', 'دەسەڵات، گوتار و نوێنەرایەتیی ئەویتر', 'بەراوردکاری لەگەڵ ئەدەبی ناوچەیی و جیهانی'], objective: 'دەرخستنی مانا قووڵە کولتووری و فیکرییەکان' }
  ],
  'زمانەوانی': [
    { title: 'بنەما تیۆرییەکانی زمانەوانی و زاراوەسازی', axisTitle: 'چوارچێوەی تیۆریی مۆرفۆ-سینتاکس و واتاسازی', subBranches: ['پێناسە و پۆلێنکردنی دیاردە زمانەوانییەکان', 'تیۆرە نوێیەکانی زمانەوانیی کارەکی و بونیادگەری', 'هەڵسەنگاندنی توێژینەوەکانی پێشوو'], objective: 'چەسپاندنی بنەما تیۆری و زاراوەییەکان' },
    { title: 'شیکاریی پێکهاتەیی (دەنگسازی، وشەسازی و ڕستەسازی)', axisTitle: 'تاقیکردنەوەی یاسا ڕێزمانییەکان لەسەر نموونەی ڕەسەن', subBranches: ['تایبەتمەندییە فۆنۆلۆژی و مۆرفۆلۆژییەکان', 'پێکهاتەی ڕستەیی و ڕۆڵە ئەرکییەکان', 'پەیوەندیی واتا و پراگماتیک لە دەقدا'], objective: 'شیکاریی وردی کۆرپۆسی زمانی کوردی' },
    { title: 'بەراوردکاریی شێوەزارەکان و کاردانەوەی کارەکی', axisTitle: 'ئەنجامە بەراوردکارییەکان و ستانداردسازی', subBranches: ['جیاوازیی بەکارهێنان لە شێوەزار و گوتارەکاندا', 'ئاستەنگەکانی ستانداردسازی و فێرکردن', 'پێوەرە پێشنیارکراوەکان بۆ سیاسەتی زمان'], objective: 'پێشکەشکردنی دەرەنجامی کارەکی و زمانەوانی' }
  ],
  'مێژوو': [
    { title: 'چوارچێوەی مێژوویی، جوگرافی و ڕەوشە گشتییەکان', axisTitle: 'پاشخانی سیاسی و کۆمەڵایەتیی سەردەمەکە', subBranches: ['هەلومەرجی سیاسی و کارگێڕی', 'باری ئابووری و پێکهاتەی کۆمەڵایەتی', 'ڕەخنەی سەرچاوە مێژوویی و بەڵگەنامەییەکان'], objective: 'کێشانی نەخشەی گشتیی سەردەمەکە' },
    { title: 'قۆناغە سەرەکییەکان و وەرچەرخانە مێژووییەکان', axisTitle: 'شیکردنەوەی ڕووداوە یەکلاکەرەوەکان و هۆکارەکان', subBranches: ['قۆناغی سەرهەڵدان و فاکتەرە ناوخۆییەکان', 'کارلێکی هێزە هەرێمی و نێودەوڵەتییەکان', 'دۆکیومێنتە سەرەتاییەکان و بەراوردی گێڕانەوەکان'], objective: 'شیکاریی هۆکار و دەرەنجامی ڕووداوەکان' },
    { title: 'لێکەوتە درێژخایەنەکان و کاریگەری لەسەر هاوچەرخ', axisTitle: 'هەڵسەنگاندنی میراتی مێژوویی و گۆڕانکارییەکان', subBranches: ['کاردانەوەی سیاسی و دامەزراوەیی', 'گۆڕانی هۆشیاری و ناسنامەی کۆمەڵگە', 'پوختەی وانە مێژووییەکان'], objective: 'بەستنەوەی مێژوو بە ڕەهەندی شیکاریی نوێوە' }
  ],
  'یاسا': [
    { title: 'چوارچێوەی چەمکی و ڕەگوریشەی یاسایی', axisTitle: 'پێناسەی یاسایی و پۆلێنکردنی دەقەکان', subBranches: ['چەمک و تایبەتمەندییە یاساییەکان', 'جیاکردنەوە لە چەمکە هاوسێ و لێکچووەکان', 'پەرەسەندنی یاسادانان و پێشینەی دادوەری'], objective: 'بناغەدانانی یاسایی و فیقهیی بابەتەکە' },
    { title: 'ڕێکخستنی دەستووری و یاسایی لە سیستەمی نیشتمانی و بەراوردکاریدا', axisTitle: 'شیکردنەوەی ماددە یاساییەکان و بڕیارە دادوەرییەکان', subBranches: ['مەرجە بابەتی و شکڵییەکان لە یاسادا', 'بەراورد لەگەڵ یاسادانانی نێودەوڵەتی و پەیماننامەکان', 'بۆشاییە یاساییەکان و گرفتەکانی جێبەجێکردن'], objective: 'شیکردنەوەی وردی دەقە یاساییەکان' },
    { title: 'بەرپرسیارێتی، سزا و میکانیزمی چاکسازیی یاسایی', axisTitle: 'پاراستنی مافەکان و پێشنیاری هەموارکردن', subBranches: ['بەرپرسیارێتیی مەدەنی و سزایی و کارگێڕی', 'ڕۆڵی دادگاکان و دامەزراوە چاودێرییەکان', 'پڕۆژەی هەموارکردن و ڕاسپاردە یاساییەکان'], objective: 'دۆزینەوەی چارەسەری یاساییی پراکتیکی' }
  ],
  'پزیشکی': [
    { title: 'بنەما بایۆلۆژی، پاتۆفیزیۆلۆژی و پێداچوونەوەی ئەدەبیاتی کلینیکی', axisTitle: 'میکانیزمی نەخۆشی و بەڵگە کلینیکییە نوێیەکان', subBranches: ['پێناسەی پزیشکی، پۆلێن و پەتاناسی (Epidemiology)', 'میکانیزمە فیزیۆلۆژی و هۆکارە مەترسیدارەکان', 'پوختەی توێژینەوە کلینیکییە نێودەوڵەتییەکان'], objective: 'پێشکەشکردنی بنەمای زانستیی سەلمێنراو' },
    { title: 'میتۆدۆلۆژیا، دیزاینی توێژینەوە و کۆکردنەوەی داتای کلینیکی', axisTitle: 'پڕۆتۆکۆڵی پشکنین، نموونە و پێوەرە ئامارییەکان', subBranches: ['دیزاینی توێژینەوە و پێوەرەکانی هەڵبژاردنی نموونە', 'ئامرازەکانی دەستنیشانکردن و ئێتیکی پزیشکی', 'ڕێگاکانی شیکردنەوەی ئاماری و کۆنتڕۆڵی گۆڕاوەکان'], objective: 'چەسپاندنی ڕەوایی و وردیی میتۆدی' },
    { title: 'خستنەڕووی ئەنجامەکان، گفتوگۆی کلینیکی و ڕێنمایی چارەسەر', axisTitle: 'لێکدانەوەی داتا و بەراورد لەگەڵ ڕێبەرە جیهانییەکان', subBranches: ['شیکاریی داتا کلینیکی و تاقیگەییەکان', 'بەراوردکردنی ئەنجامەکان لەگەڵ ئەدەبیاتی پزیشکی', 'سنووردارێتییەکان و ڕاسپاردەی کلینیکی'], objective: 'بەرهەمهێنانی بەڵگەی کلینیکیی سوودبەخش' }
  ]
};

const GENERAL_ACADEMIC_TEMPLATES: ChapterBlueTemplate[] = [
  { title: 'بنەما تیۆری و چەمکناسییەکانی بابەت', axisTitle: 'پێناسە زانستییەکان و چوارچێوەی هزری', subBranches: ['پێناسەی زمانەوانی و زاراوەییی چەمکە سەرەکییەکان', 'گەشەسەندنی مێژوویی و ڕەوتە تیۆرییەکان', 'مۆدێل و تیۆرە ڕاڤەکارە هاوچەرخەکان'], objective: 'چەسپاندنی بناغەی تیۆری و چەمکی' },
  { title: 'پێداچوونەوەی ڕەخنەییی ئەدەبیاتی پێشوو و کەلێنی مەعریفی', axisTitle: 'هەڵسەنگاندنی توێژینەوە ناوخۆیی و جیهانییەکان', subBranches: ['توێژینەوە کوردی و ناوچەییە پەیوەندیدارەکان', 'ئەدەبیاتی ئەکادیمیی نێودەوڵەتی', 'دەستنیشانکردنی کەلێنی مەعریفی و خاڵی جیاوازیی ئەم لێکۆڵینەوەیە'], objective: 'سەلماندنی پێویستیی زانستیی توێژینەوەکە' },
  { title: 'شیکاریی پێکهاتەیی، هۆکارەکان و کارلێکە سەرەکییەکان', axisTitle: 'تافیکردنەوەی ڕەهەند و گۆڕاوە بنەڕەتییەکان', subBranches: ['فاکتەرە ناوخۆیی و بونیادییەکان', 'کاردانەوە دەرەکی و ژینگەییەکان', 'پەیوەندیی هۆکار و دەرەنجام بە بەڵگەی زانستی'], objective: 'شیکردنەوەی قووڵی میکانیزم و کارلێکەکان' },
  { title: 'لایەنی پراکتیکی، نموونەی بەراوردکاری و شیکاریی داتا', axisTitle: 'جێبەجێکردنی مەیدانی یان تاوتوێی کەیسی ڕاستەقینە', subBranches: ['وەسفی نموونە، ئامراز و پێوەرەکانی هەڵسەنگاندن', 'خستنەڕوو و ڕاڤەکردنی بەڵگە و داتاکان', 'بەراوردکاریی ئەزموونە سەرکەوتووەکان'], objective: 'سەلماندنی گریمانەکان بە بەڵگەی کرداری' },
  { title: 'هەڵسەنگاندنی ڕەخنەیی، ئاستەنگەکان و سیناریۆکانی داهاتوو', axisTitle: 'چارەسەرە ستراتیژییەکان و ئاسۆی گەشەپێدان', subBranches: ['دەستنیشانکردنی کێشە و بەربەستە سەرەکییەکان', 'پێشکەشکردنی مۆدێلی چارەسەری زانستی', 'پێشبینییەکان و ئاراستەکانی توێژینەوەی داهاتوو'], objective: 'گەیشتن بە چارەسەر و دیدگای داهاتوو' }
];

@Injectable({ providedIn: 'root' })
export class AcademicOutlineArchitectService {
  buildStructuredInitialParts(opts: OutlineBuildOptions): AcademicOutlinePart[] {
    const count = Math.max(1, Math.min(20, Math.floor(opts.count || 3)));
    const pagesPerPart = Math.max(1, Math.round(Math.max(1, opts.totalPages) / count));
    const customLines = opts.customOutlineMode
      ? opts.customOutlineText.split('\n').map((l) => l.trim()).filter(Boolean)
      : [];

    if (customLines.length > 0) {
      const targetCount = Math.max(count, customLines.length);
      const customPages = Math.max(1, Math.round(Math.max(1, opts.totalPages) / targetCount));
      return customLines.map((line, idx) => {
        const ord = KURDISH_ORDINALS[idx] || String(idx + 1);
        const cleanLine = line.replace(/^\d+[\.\-\)\s]+/, '').trim();
        return {
          id: idx + 1,
          chapterLabel: `بەشی ${ord}`,
          title: cleanLine.startsWith('بەشی') ? cleanLine : `بەشی ${ord}: ${cleanLine}`,
          axisTitle: `تەوەری شیکاریی تایبەت بە ${cleanLine}`,
          subBranches: [
            `بنەما و چەمکسازیی ${cleanLine}`,
            `شیکاریی بەڵگەمەند و ڕەخنەییی ${cleanLine}`,
            `دەرەنجام و بەستنەوەی بە ئامانجی گشتی`
          ],
          chapterObjective: `جێبەجێکردنی وردی تەوەری ${cleanLine}`,
          targetPages: customPages,
          targetWords: customPages * 300,
          content: '',
          summary: '',
          lastFootnoteNum: 0,
          sourcesLedger: '',
          wordCount: 0,
          status: 'pending' as const
        };
      });
    }

    const coreTemplates = this.pickDisciplineTemplates(opts.subject);
    const parts: AcademicOutlinePart[] = [];

    for (let i = 0; i < count; i++) {
      const ord = KURDISH_ORDINALS[i] || String(i + 1);
      if (i === 0) {
        parts.push({
          id: 1,
          chapterLabel: 'بەشی یەکەم',
          title: 'بەشی یەکەم: دەروازەی گشتی و چوارچێوەی میتۆدیی توێژینەوە',
          axisTitle: `میتۆدۆلۆژیا (${opts.researchMethod || 'میتۆدی شیکاری'}) و پرسیارە سەرەکییەکان`,
          subBranches: [
            'کێشەی توێژینەوە، گرنگی و هۆکاری هەڵبژاردنی بابەت',
            'ئامانجەکان، پرسیارە زانستییەکان و گریمانە سەرەکییەکان',
            'میتۆدۆلۆژیا، سنووری بابەتی و پەیکەربەندیی لێکۆڵینەوە'
          ],
          chapterObjective: 'دیاریکردنی نەخشەڕێگای زانستی، میتۆد و پرسیارە بنەڕەتییەکان بێ دووبارەکردنەوەی ناونیشان.',
          targetPages: pagesPerPart,
          targetWords: pagesPerPart * 300,
          content: '',
          summary: '',
          lastFootnoteNum: 0,
          sourcesLedger: '',
          wordCount: 0,
          status: 'pending' as const
        });
      } else if (i === count - 1 && count > 1) {
        parts.push({
          id: i + 1,
          chapterLabel: `بەشی ${ord}`,
          title: `بەشی ${ord}: ئەنجامگیریی زانستی، ڕاسپاردەکان و لیستی سەرچاوەکان`,
          axisTitle: 'کۆبەندی دۆزینەوە سەلمێنراوەکان و پێشنیارە کارەکییەکان',
          subBranches: [
            'پوختەی دۆزینەوە زانستییەکان و وەڵامی پرسیارەکانی توێژینەوە',
            'ڕاسپاردە و پێشنیارە کردارییەکان بۆ ناوەندە پەیوەندیدارەکان',
            'لیستی یەکگرتووی سەرچاوەکان و ژێدەرە باوەڕپێکراوەکان'
          ],
          chapterObjective: 'کۆکردنەوەی ئەنجامە بەڵگەمەندەکان، ڕاسپاردە و لیستی تەواوی سەرچاوەکان.',
          targetPages: pagesPerPart,
          targetWords: pagesPerPart * 300,
          content: '',
          summary: '',
          lastFootnoteNum: 0,
          sourcesLedger: '',
          wordCount: 0,
          status: 'pending' as const
        });
      } else {
        const tpl = coreTemplates[(i - 1) % coreTemplates.length];
        const cycleSuffix = Math.floor((i - 1) / coreTemplates.length);
        const titleBody = cycleSuffix === 0 ? tpl.title : `${tpl.title} (ڕەهەندی تەواوکاری ${cycleSuffix + 1})`;
        parts.push({
          id: i + 1,
          chapterLabel: `بەشی ${ord}`,
          title: `بەشی ${ord}: ${titleBody}`,
          axisTitle: tpl.axisTitle,
          subBranches: [...tpl.subBranches],
          chapterObjective: tpl.objective,
          targetPages: pagesPerPart,
          targetWords: pagesPerPart * 300,
          content: '',
          summary: '',
          lastFootnoteNum: 0,
          sourcesLedger: '',
          wordCount: 0,
          status: 'pending' as const
        });
      }
    }

    return parts;
  }

  buildAiOutlinePrompt(opts: {
    projectTitle: string;
    subject: string;
    writingType: string;
    academicLevel: string;
    researchMethod: string;
    count: number;
  }): string {
    return [
      'تۆ پڕۆفیسۆری باڵای ڕێبازەکانی لێکۆڵینەوەی زانستیت بە زمانی کوردی (سۆرانیی پێوەر).',
      `ئەرک: پێڕستێکی ئەکادیمیی زنجیرەیی و ڕەسەن بۆ ئەم کارە زانستییە دابڕێژە لە ڕێک (${opts.count}) بەشدا.`,
      `ناونیشانی سەرەکی: «${opts.projectTitle}»`,
      `بوار: ${opts.subject} | جۆر: ${opts.writingType} | ئاست: ${opts.academicLevel} | میتۆد: ${opts.researchMethod}`,
      'یاسا پۆڵایینەکان (بە توندی پابەندبە):',
      '١. قەدەغەکردنی ڕەهای دووبارەکردنەوەی ناونیشانی سەرەکی: هەرگیز ناونیشانی سەرەکی وەک خۆی لە هەموو بەش و تەوەر و لقەکاندا دووبارە مەکەرەوە! هەر بەشێک دەبێت تەوەرێکی سەربەخۆ، ورد و تایبەتمەند بە بابەتەکە هەڵبگرێت.',
      '٢. پلەبەندیی زانستی: لە دەروازەی میتۆدی -> بنەما تیۆرییەکان -> شیکردنەوەی قووڵی بابەتەکە -> لایەنی پراکتیکی/بەراوردکاری -> ئەنجام و ڕاسپاردە و لیستی سەرچاوەکان.',
      '٣. هەر بەشێک دەبێت ناونیشانی تایبەتی خۆی (title)، تەوەری سەرەکی (axisTitle)، و ٣ لقی جیاواز و دیاریکراوی (subBranches) هەبێت.',
      '٤. تەنها و تەنها JSONـی دروست بگەڕێنەرەوە بەبێ هیچ دەقی زیادە:',
      '{"parts":[{"id":1,"title":"بەشی یەکەم: ...","axisTitle":"...","subBranches":["١.١ ...","١.٢ ...","١.٣ ..."],"chapterObjective":"..."}]}'
    ].join('\n');
  }

  parseAndValidateAiOutline(
    rawText: string,
    fallbackParts: AcademicOutlinePart[],
    projectTitle: string
  ): AcademicOutlinePart[] {
    const jsonMatch = (rawText || '').match(/\{[\s\S]*\}/);
    let parsedParts: Array<{ title?: string; axisTitle?: string; subBranches?: string[]; chapterObjective?: string }> = [];

    if (jsonMatch) {
      try {
        const obj = JSON.parse(jsonMatch[0]);
        if (Array.isArray(obj?.parts)) parsedParts = obj.parts;
      } catch {}
    }

    if (parsedParts.length === 0) {
      const lines = (rawText || '').split('\n');
      for (const line of lines) {
        const m = line.match(/^(\d+)\s*[|\-:\.]\s*(.+)/);
        if (m) parsedParts.push({ title: m[2].trim() });
      }
    }

    if (parsedParts.length === 0) return fallbackParts;

    const updated = fallbackParts.map((base, idx) => {
      const ai = parsedParts[idx];
      if (!ai?.title) return base;
      const ord = KURDISH_ORDINALS[idx] || String(idx + 1);
      const cleanedTitle = this.stripRedundantProjectTitle(ai.title, projectTitle, base.title);
      const finalTitle = cleanedTitle.startsWith('بەشی') ? cleanedTitle : `بەشی ${ord}: ${cleanedTitle}`;
      const cleanedAxis = ai.axisTitle
        ? this.stripRedundantProjectTitle(ai.axisTitle, projectTitle, base.axisTitle || '')
        : base.axisTitle;
      const cleanedBranches = Array.isArray(ai.subBranches) && ai.subBranches.length >= 2
        ? ai.subBranches.slice(0, 4).map((b, bIdx) =>
            this.stripRedundantProjectTitle(String(b || ''), projectTitle, base.subBranches?.[bIdx] || `لقی ${idx + 1}.${bIdx + 1}`)
          )
        : base.subBranches;

      return {
        ...base,
        chapterLabel: `بەشی ${ord}`,
        title: finalTitle,
        axisTitle: cleanedAxis,
        subBranches: cleanedBranches,
        chapterObjective: ai.chapterObjective?.trim() || base.chapterObjective
      };
    });

    return this.deduplicateSiblingTitles(updated, fallbackParts);
  }

  private pickDisciplineTemplates(subject: string): ChapterBlueTemplate[] {
    const s = (subject || '').trim();
    for (const [key, templates] of Object.entries(DISCIPLINE_CORE_TEMPLATES)) {
      if (s.includes(key)) return [...templates, ...GENERAL_ACADEMIC_TEMPLATES.slice(3)];
    }
    return GENERAL_ACADEMIC_TEMPLATES;
  }

  private stripRedundantProjectTitle(candidate: string, projectTitle: string, fallback: string): string {
    const clean = (candidate || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) return fallback;
    const normCand = this.normalizeTokens(clean);
    const normMain = this.normalizeTokens(projectTitle);
    if (normMain.size >= 3 && normCand.size > 0) {
      let shared = 0;
      for (const tok of normMain) {
        if (normCand.has(tok)) shared++;
      }
      const containsAlmostEntireTitle = shared / normMain.size >= 0.85 && normCand.size <= normMain.size + 4;
      if (containsAlmostEntireTitle) return fallback;
    }
    return clean;
  }

  private deduplicateSiblingTitles(parts: AcademicOutlinePart[], fallbackParts: AcademicOutlinePart[]): AcademicOutlinePart[] {
    const seen = new Set<string>();
    return parts.map((p, idx) => {
      const core = p.title.replace(/^بەشی\s+[^:]+:\s*/, '').trim().toLowerCase();
      if (seen.has(core) && fallbackParts[idx]) {
        return { ...p, title: fallbackParts[idx].title, axisTitle: fallbackParts[idx].axisTitle };
      }
      seen.add(core);
      return p;
    });
  }

  private normalizeTokens(text: string): Set<string> {
    return new Set(
      (text || '')
        .toLowerCase()
        .replace(/[^\u0600-\u06FFa-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
    );
  }
}
