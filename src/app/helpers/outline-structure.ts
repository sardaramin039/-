import { ChapterItemModel as ChapterItem, AxisItem, SubBranchItem } from '../domain/models';
import { countKurdishWords } from '../services/data';
import { buildHumanitiesCoreChapters, buildEmpiricalCoreChapters } from './outline-structure-templates';

export interface ThesisOutlineOptions {
  title: string;
  discipline?: string;
  writingType?: string;
  academicLevel?: string;
  targetPages?: number;
  includeDedication?: boolean;
  includeIntro?: boolean;
  includeTOC?: boolean;
  includeConclusion?: boolean;
  includeRecommendations?: boolean;
  includeReferences?: boolean;
  customSourcesOn?: boolean;
  customSourcesText?: string;
  customTOCOn?: boolean;
  customTOCText?: string;
  fieldWorkOn?: boolean;
  fieldWorkText?: string;
  thesisStructureType?: 'humanities' | 'empirical';
}

export function toKurdishDigits(num: number | string): string {
  const d = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return num.toString().replace(/\d/g, (m) => d[parseInt(m, 10)]);
}

export function formatTocLine(title: string, pageLabel: string, indentSpaces = 0): string {
  const indent = ' '.repeat(indentSpaces);
  const cleanTitle = `${indent}${title.trim()}`;
  const totalWidth = 78;
  const dotsCount = Math.max(6, totalWidth - cleanTitle.length - pageLabel.length);
  return `${cleanTitle} ${'.'.repeat(dotsCount)} ${pageLabel}`;
}

export function generateClassicKurdishTOC(chapters: ChapterItem[], totalTargetWords = 3000): string {
  const lines: string[] = [];
  const wordsPerPage = 300;

  lines.push('## پێڕستی بابەتەکان\n');
  lines.push(formatTocLine('بابەت', 'لاپەڕە', 0));
  lines.push('─'.repeat(78));
  lines.push(formatTocLine('پێشکەشکردن و سوپاسنامە', 'أ', 0));
  lines.push(formatTocLine('پوختەی توێژینەوە (کوردی / ئینگلیزی / عەرەبی)', 'ب', 0));

  let currentPage = 1;
  for (const ch of chapters) {
    if (
      ch.title.includes('پێشکەشە') ||
      ch.title.includes('پێڕستی بابەتەکان') ||
      ch.title.includes('Abstracts') ||
      ch.title.includes('پوختەی توێژینەوە')
    ) {
      continue;
    }

    lines.push(formatTocLine(ch.title, toKurdishDigits(currentPage), 0));

    if (ch.axes && ch.axes.length > 0) {
      for (const axis of ch.axes) {
        lines.push(formatTocLine(`${axis.code}: ${axis.title}`, toKurdishDigits(currentPage), 2));
        for (const branch of axis.branches) {
          lines.push(formatTocLine(`${branch.code} ${branch.title}`, toKurdishDigits(currentPage), 4));
          currentPage += Math.max(1, Math.round((branch.targetWords || 400) / wordsPerPage));
        }
      }
    } else {
      currentPage += Math.max(1, Math.round((ch.customTargetWords || 500) / wordsPerPage));
    }
  }

  return lines.join('\n');
}

export function buildAcademicThesisOutline(options: ThesisOutlineOptions): ChapterItem[] {
  const title = (options.title || '').trim() || 'تێزی زانستی';
  const targetPages = Math.max(1, options.targetPages || 10);
  const totalTargetWords = targetPages * 300;
  const isHumanities = options.thesisStructureType !== 'empirical';

  const chapters: ChapterItem[] = [];
  let currentId = 1;

  if (options.includeDedication !== false) {
    chapters.push({
      id: currentId++,
      title: 'پێشکەشە و سوپاسنامە (Dedication & Acknowledgments)',
      wordCount: 0,
      status: 'pending',
      content: `## پێشکەشکردن\n\n«پێشکەشە بەو زاتە پاکانەی کە چرای زانست و مەعریفیان لە دڵدا هەڵگیرساند و ڕێگەی تاریکیی نەزانییان بە فکری رۆشن ڕووناک کردەوە؛\nبە گیانی پاکی مامۆستایانی دڵسۆز و پێشەنگانی زمانی کوردی کە لە پێناوی گەشەپێدان و پاراستنی ناسنامەی نەتەوەییدا ماندوونووبوون؛\nو بە هەموو ئەو توێژەر و خۆشەویستانەی خزمەت بە کتێبخانەی کوردی دەکەن؛\nئەم بەرهەمە ئەکادیمییە پێشکەش بە ئاراستەی زانست و وشیاریی نەتەوەیی دەکەین.»\n\n---\n\n## سوپاس و پێزانین\n\n«سوپاس بۆ خودای مەزن کە توانای پێبەخشین تا ئەم کارە ئەکادیمییە بخەینە خزمەت مەعریفی کوردییەوە.\nهەروەها، لە قووڵایی دڵمانەوە سوپاس و پێزانینی بێپایان ئاراستەی سەرجەم ئەو مامۆستا و ڕێنیشاندەرە ئەکادیمییە بەڕێزانە دەکەین کە لە کاتی داڕشتن، سەرپەرشتیکردن و پێداچوونەوەی ئەم تێزەدا، بە ڕێنماییە زانستییەکانیان هاوکارمان بوون. هەروەها دەستخۆشی لەو دەزگا و ناوەندە رۆشنبیری و دیجیتالییانە دەکەین کە سەرچاوە و زانیاریی پێویستیان بۆ توێژەر دابین کرد، بەتایبەت سیستەمی زیرەکی پلاتفۆرمی (Mam Professor) کە لە ڕێکخستنی میتۆدۆلۆژی و داڕشتنی بابەتییدا پشتیوانێکی کارا بوو.»`,
      academicNotes: 'پێشکەشکردنی ئەکادیمی و دەربڕینی پێزانینی زانستی بەپێی نەریتی ئەکادیمی.',
      customTargetWords: 150,
      axes: []
    });
  }

  if (options.includeTOC !== false) {
    chapters.push({
      id: currentId++,
      title: 'پێڕستی بابەتەکان و خشتەکان (Table of Contents)',
      wordCount: 0,
      status: 'pending',
      content: '',
      academicNotes: 'پێڕستی فەرمیی تێز بەپێی ستانداردی زانکۆکانی کوردستان (بابەت .......... لاپەڕە).',
      customTargetWords: 200,
      axes: []
    });
  }

  const core = isHumanities
    ? buildHumanitiesCoreChapters(title, totalTargetWords, currentId, options.includeConclusion !== false)
    : buildEmpiricalCoreChapters(totalTargetWords, currentId);
  chapters.push(...core.chapters);
  currentId = core.nextId;

  const absContent = [
    `## پوختەی توێژینەوە بە زمانی کوردی\nئەم توێژینەوەیە بە ناونیشانی «${title}» بەدواداچوونی ورد و شیکاریی زانستی بۆ ئارگیومێنتە بنەڕەتییەکان و ڕەهەندە مەعریفییەکانی بابەتەکە دەکات لە چوارچێوەی بواری زانستیی دەستنیشانکراودا. لەم تێزەدا لە ڕێگەی گرتنەبەری میتۆدۆلۆژیایەکی ڕەخنەیی و سیستماتیکی چڕەوە، هەوڵ دراوە کەلەبەری مەعریفی و بۆشایی توێژینەوەکانی پێشوو دەستنیشان بکرێت و پەیوەندییە پێکهاتەییەکان ڕاڤە بکرێن. دەرەنجامە زانستییەکان ئەوە دووپات دەکەنەوە کە بونیاتنانی چوارچێوەیەکی تۆکمەی تیۆری و جێبەجێکردنی شیکاریی بەڵگەمەند، بەشدارییەکی بەرچاو لە دەوڵەمەندکردنی ئەدەبیاتی زانستی و کتێبخانەی ئەکادیمیدا دەکات.\n\nکلیلەوشەکان: ${title}، چوارچێوەی تیۆری، میتۆدۆلۆژیای ئەکادیمی، شیکاریی زانستی، سەنتێزی مەعریفی.`,
    `---\n## Abstract in English\nThis scholarly dissertation, entitled "${title}", conducts an in-depth investigation into the critical theoretical foundations, structural dimensions, and methodological imperatives pertinent to the subject matter. Adopting a rigorous analytical framework, this study systematically addresses a well-defined gap within the extant academic literature. By examining foundational premises and contextual evidence, the research elucidates the dynamic interactions governing the phenomenon under inquiry. The principal findings corroborate the necessity of an integrated paradigm, demonstrating that grounded theoretical synthesis not only enhances methodological rigor but also makes a substantive and original contribution to contemporary academic discourse.\n\nKeywords: ${title}, Theoretical Framework, Methodological Rigor, Empirical Analysis, Academic Synthesis.`,
    `---\n## المستخلص باللغة العربية\nتهدف هذه الأطروحة الأكاديمية المعنونة بـ «${title}» إلى تقديم دراسة تحليلية معمقة للأبعاد المنهجية والمعرفية المحورية في إطار التخصص العلمي المعني. ومن خلال تبني مقاربة نقدية منهجية رصينة، تسعى الدراسة إلى سد الفجوة المعرفية في الأدبيات السابقة وتحليل العلاقات البنيوية والسياقية للظاهرة قيد البحث. وتؤكد النتائج المستخلصة على أهمية التأصيل النظري والتكاملي، بما يبرهن على أن الربط المحكم بين المفاهيم النظرية والأدلة التطبيقية يشكل إضافة علمية نوعية للمكتبة الأكاديمية والبحثية.\n\nالكلمات المفتاحية: ${title}، التأصيل النظري، المنهجية الأكاديمية، التحليل النقدي، الفجوة المعرفية.`
  ].join('\n\n');

  chapters.push({
    id: currentId++,
    title: 'پوختەی توێژینەوە بە کوردی، ئینگلیزی و عەرەبی (Abstracts)',
    wordCount: countKurdishWords(absContent),
    status: 'pending',
    content: absContent,
    academicNotes: 'پوختەی فەرمی بە ٣ زمان بەپێی یاسای وەزارەتی خوێندنی باڵا.',
    customTargetWords: 350,
    axes: []
  });

  if (options.includeReferences !== false) {
    chapters.push({
      id: currentId++,
      title: 'لیستی سەرچاوە و بەیبلۆگرافی (References & Bibliography)',
      wordCount: 0,
      status: 'pending',
      content: `## لیستی سەرچاوە زانستییەکان\n\n### یەکەم: سەرچاوە کوردییەکان (بەپێی ئەلفوبێ):\n\n### دووەم: سەرچاوە عەرەبییەکان:\n\n### سێیەم: سەرچاوە بیانییەکان (English / Foreign References - APA 7th / Chicago):`,
      academicNotes: 'تەواوی سەرچاوە بەکارهاتووەکانی ناو دەق بە شێوازی یاسایی و بێ هەڵبەستن.',
      customTargetWords: 400,
      axes: []
    });
  }

  chapters.forEach(ch => {
    ch.customSourcesOn = Boolean(options.customSourcesOn);
    ch.fieldWorkOn = Boolean(options.fieldWorkOn);
  });

  const tocCh = chapters.find(ch => ch.title.includes('پێڕستی بابەتەکان'));
  if (tocCh) {
    tocCh.content = generateClassicKurdishTOC(chapters, totalTargetWords);
    tocCh.wordCount = countKurdishWords(tocCh.content);
    tocCh.status = 'completed';
  }

  syncLiveTOCWordCounts(chapters);
  return chapters;
}

export function syncLiveTOCWordCounts(chapters: ChapterItem[]): void {
  for (const ch of chapters) {
    const chContent = ch.content || '';
    ch.wordCount = countKurdishWords(chContent);

    if (ch.axes && ch.axes.length > 0) {
      let accumulatedChWords = 0;
      for (const axis of ch.axes) {
        let axisTotal = 0;
        for (const branch of axis.branches) {
          if (branch.content) {
            branch.wordCount = countKurdishWords(branch.content);
          } else {
            const escapedCode = branch.code.replace(/\./g, '\\.');
            const pattern = new RegExp(`(?:###|####)\\s*${escapedCode}[^\\n]*\\n([\\s\\S]*?)(?=(?:###|####|##|$))`, 'i');
            const match = chContent.match(pattern);
            if (match && match[1]) {
              branch.wordCount = countKurdishWords(match[1]);
              branch.content = match[1].trim();
            } else {
              branch.wordCount = 0;
            }
          }
          branch.status = branch.wordCount >= branch.targetWords * 0.95
            ? 'completed'
            : (branch.wordCount > 0 ? 'writing' : 'pending');
          axisTotal += branch.wordCount;
        }
        axis.wordCount = axisTotal;
        accumulatedChWords += axisTotal;
      }
      if (accumulatedChWords > 0) ch.wordCount = accumulatedChWords;
    }
  }

  const liveTocCh = chapters.find(ch => ch.title.includes('پێڕستی بابەتەکان'));
  if (liveTocCh) {
    liveTocCh.content = generateClassicKurdishTOC(chapters);
    liveTocCh.wordCount = countKurdishWords(liveTocCh.content);
  }
}

export function buildChaptersFromAcademicBlueprint(blueprint: any, title = 'تێزی ئەکادیمی'): ChapterItem[] {
  const chapters: ChapterItem[] = [];
  let currentId = 1;
  const isSchool = blueprint.level === 'school';

  if (!isSchool && blueprint.frontMatterAndIntro?.dedicationMarkdown) {
    chapters.push({
      id: currentId++,
      title: 'پێشکەشکردن (Dedication)',
      wordCount: countKurdishWords(blueprint.frontMatterAndIntro.dedicationMarkdown),
      status: 'completed',
      content: `## پێشکەشکردن\n\n${blueprint.frontMatterAndIntro.dedicationMarkdown}`,
      academicNotes: 'پێشکەشکردنی ئەکادیمی بە زمانی کوردیی باڵا.',
      customTargetWords: 150,
      axes: []
    });
  }

  if (!isSchool && blueprint.frontMatterAndIntro?.acknowledgmentMarkdown) {
    chapters.push({
      id: currentId++,
      title: 'سوپاس و پێزانین (Acknowledgments)',
      wordCount: countKurdishWords(blueprint.frontMatterAndIntro.acknowledgmentMarkdown),
      status: 'completed',
      content: `## سوپاس و پێزانین\n\n${blueprint.frontMatterAndIntro.acknowledgmentMarkdown}`,
      academicNotes: 'سوپاس و پێزانین بۆ سەرپەرشتیار و لێژنەی زانستی.',
      customTargetWords: 150,
      axes: []
    });
  }

  if (!isSchool && (blueprint.frontMatterAndIntro?.abstractKurdish || blueprint.frontMatterAndIntro?.abstractEnglish)) {
    const absContent = [
      `## پوختەی توێژینەوە بە زمانی کوردی\n${blueprint.frontMatterAndIntro.abstractKurdish || ''}`,
      `---\n## Abstract in English\n${blueprint.frontMatterAndIntro.abstractEnglish || ''}`,
      blueprint.frontMatterAndIntro.abstractArabic ? `---\n## المستخلص باللغة العربية\n${blueprint.frontMatterAndIntro.abstractArabic}` : ''
    ].filter(Boolean).join('\n\n');

    chapters.push({
      id: currentId++,
      title: 'پوختەی توێژینەوە بە کوردی، ئینگلیزی و عەرەبی (Abstracts)',
      wordCount: countKurdishWords(absContent),
      status: 'completed',
      content: absContent,
      academicNotes: 'پوختەی فەرمی بەپێی یاسای وەزارەتی خوێندنی باڵا.',
      customTargetWords: 350,
      axes: []
    });
  }

  chapters.push({
    id: currentId++,
    title: 'پێڕستی بابەتەکان و خشتەکان (Table of Contents)',
    wordCount: countKurdishWords(blueprint.tocMarkdown || ''),
    status: 'completed',
    content: blueprint.tocMarkdown || '## پێڕستی بابەتەکان\n',
    academicNotes: 'پێڕستی فەرمیی تێز بە شێوازی کلاسیكی کوردی (بابەت .......... لاپەڕە).',
    customTargetWords: 200,
    axes: []
  });

  const introTitle = isSchool ? 'پێشەکی' : 'دەروازەی گشتیی توێژینەوە';
  chapters.push({
    id: currentId++,
    title: `${introTitle}: چوارچێوەی گشتی و میتۆدی لێکۆڵینەوە`,
    wordCount: countKurdishWords(blueprint.frontMatterAndIntro?.fullIntroductionMarkdown || ''),
    status: blueprint.frontMatterAndIntro?.fullIntroductionMarkdown ? 'completed' : 'pending',
    content: blueprint.frontMatterAndIntro?.fullIntroductionMarkdown
      ? `## ${introTitle}\n\n${blueprint.frontMatterAndIntro.fullIntroductionMarkdown}`
      : '',
    academicNotes: 'دەروازەی سەرەکی و بنەما میتۆدییەکانی توێژینەوە.',
    customTargetWords: isSchool ? 350 : 2500,
    axes: []
  });

  if (Array.isArray(blueprint.chapters)) {
    blueprint.chapters.forEach((ch: any, cIdx: number) => {
      const axes: AxisItem[] = (ch.sections || []).map((sec: any, sIdx: number) => {
        const axId = `${cIdx + 1}.${sIdx + 1}`;
        const branches: SubBranchItem[] = (sec.subSections || []).map((sub: any, bIdx: number) => ({
          id: `${axId}.${bIdx + 1}`,
          code: sub.code || `${cIdx + 1}.${sIdx + 1}.${bIdx + 1}`,
          title: sub.title || `لقی ${bIdx + 1}`,
          targetWords: sub.targetWords || 600,
          wordCount: 0,
          content: '',
          status: 'pending' as const
        }));

        return {
          id: axId,
          code: `تەوەری ${['یەکەم', 'دووەم', 'سێیەم', 'چوارەم', 'پێنجەم'][sIdx] || sIdx + 1}`,
          title: sec.title,
          targetWords: sec.targetWords || 1200,
          wordCount: 0,
          branches
        };
      });

      const kurdishOrdinals = ['یەکەم', 'دووەم', 'سێیەم', 'چوارەم', 'پێنجەم', 'شەشەم', 'حەوتەم', 'هەشتەم', 'نۆیەم', 'دەیەم'];
      const cleanChapterTitle = (ch.title || '').trim()
        .replace(/^(?:بەشی\s*(?:[\u0660-\u0669\d]+|[a-zA-Z]+|یەکەم|دووەم|سێیەم|چوارەم|پێنجەم|شەشەم|حەوتەم|هەشتەم|نۆیەم|دەیەم)\s*[:\-–—]\s*)+/i, '')
        .trim();

      chapters.push({
        id: currentId++,
        title: `بەشی ${kurdishOrdinals[cIdx] || cIdx + 1}: ${cleanChapterTitle || 'تەوەری ئەکادیمی'}`,
        wordCount: 0,
        status: 'pending',
        content: '',
        academicNotes: ch.chapterObjective || 'بەشی زانستیی تێز.',
        customTargetWords: ch.targetWords || 3000,
        axes
      });
    });
  }

  chapters.push({
    id: currentId++,
    title: isSchool ? 'ئەنجامی ڕاپۆرت' : 'ئەنجامەکانی توێژینەوە (Findings)',
    wordCount: 0, status: 'pending', content: '',
    academicNotes: 'کۆبەندی دۆزینەوە و ئەنجامە سەلمێنراوەکان.',
    customTargetWords: isSchool ? 300 : 1500,
    axes: []
  });

  chapters.push({
    id: currentId++,
    title: isSchool ? 'پێشنیار و سوودەکان' : 'ڕاسپاردە و پێشنیارەکان (Recommendations)',
    wordCount: 0, status: 'pending', content: '',
    academicNotes: 'ڕاسپاردەی زانستی و کرداری بۆ لایەنە پەیوەندیدارەکان.',
    customTargetWords: isSchool ? 200 : 1000,
    axes: []
  });

  if (blueprint.glossaryMarkdown || (blueprint.glossaryTerms && blueprint.glossaryTerms.length > 0)) {
    chapters.push({
      id: currentId++,
      title: 'فەرهەنگۆکی زاراوە زانستییەکان (Glossary)',
      wordCount: countKurdishWords(blueprint.glossaryMarkdown || ''),
      status: 'completed',
      content: blueprint.glossaryMarkdown || '',
      academicNotes: 'زاراوە سەرەکییەکانی توێژینەوەکە بە کوردی، ئینگلیزی و عەرەبی.',
      customTargetWords: 300,
      axes: []
    });
  }

  const bibTitle = isSchool ? 'سەرچاوەکانی ڕاپۆرت' : 'لیستی سەرچاوە و بیبلۆگرافیا (Bibliography)';
  chapters.push({
    id: currentId++,
    title: bibTitle,
    wordCount: 0, status: 'pending',
    content: `## ${bibTitle}\n\n### یەکەم: سەرچاوە کوردییەکان\n\n### دووەم: سەرچاوە عەرەبییەکان\n\n### سێیەم: سەرچاوە بیانییەکان (Foreign / English References)`,
    academicNotes: 'سەرچاوە ڕاستەقینە بەکارهاتووەکان بەپێی ستانداردی ئەکادیمی.',
    customTargetWords: 400,
    axes: []
  });

  syncLiveTOCWordCounts(chapters);
  return chapters;
}
