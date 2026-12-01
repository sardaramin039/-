import { LEVEL_PROFILES, AcademicLevel } from '../../../models/level-profiles';
import { AcademicBlueprint } from '../../../services/BlueprintAndOutlineAgent';
import { AdaptiveCitationManager, SourceItem } from '../../../services/AdaptiveCitationManager';
import { CompleteAcademicWorkResult } from '../../../services/MasterOrchestrator';
import { ChapterItemModel, AxisItem, SubBranchItem } from '../../../domain/models';

export interface KurdishStandardEvaluation {
  status: 'compliant' | 'warning' | 'needs_adjustment';
  statusLabel: string;
  badgeClass: string;
  wordDensityLabel: string;
  subsectionsAdvice: string;
  structureDistribution: { name: string; percentage: number; words: number }[];
}

export interface AdaptiveCitationPreview {
  formattedHtml: string;
  footnotesBlock: string;
  bibliography: string;
}

export function buildSampleAdaptiveCitations(lvl: AcademicLevel): AdaptiveCitationPreview {
  const mgr = new AdaptiveCitationManager(lvl);
  const sampleText = `وەک میخائیل باختین ئاماژەی پێدەدات{{CITE:bakhtin}}، ژانری ئەدەبی وەک یادگەی گوتار کار دەکات. میشێل فۆکۆش لە شیکاریی دیسکۆرسدا{{CITE:foucault}} هەمان بۆچوون دەسەلمێنێت. پاشان باختین لە لاپەڕەیەکی تردا{{CITE:bakhtin}} جەخت لە فرەدەنگی دەکاتەوە. لە ئەدەبی کوردیدا مارف خەزنەدار{{CITE:khaznadar}} دەقی سەفەرنامەکان دەپشکنێت، و لە ئینگلیزیشدا تۆدۆرۆڤ{{CITE:todorov}} چەمکەکە شرۆڤە دەکات.`;

  const sampleSources: SourceItem[] = [
    {
      id: 'bakhtin',
      author: 'باختین، میخائیل',
      year: '١٩٨١',
      title: 'خەیاڵدانی دیالۆگی: چوار وتار لەسەر ڕۆمان',
      publisherOrLocation: 'زانکۆی تێکساس',
      language: 'ku',
      pageOrNote: '٧٢'
    },
    {
      id: 'foucault',
      author: 'فۆکۆ، میشێل',
      year: '١٩٧١',
      title: 'نیزامی گوتار',
      publisherOrLocation: 'سلێمانی: دەزگای سەردەم',
      language: 'ku',
      pageOrNote: '٤٥'
    },
    {
      id: 'khaznadar',
      author: 'خەزنەدار، مارف',
      year: '٢٠١٠',
      title: 'مێژووی ئەدەبی کوردی (بەرگی چوارەم)',
      publisherOrLocation: 'هەولێر: دەزگای ئاراس',
      language: 'ku',
      pageOrNote: '١١٢'
    },
    {
      id: 'todorov',
      author: 'Todorov, Tzvetan',
      year: '1978',
      title: 'The Origin of Genres',
      publisherOrLocation: 'Paris: Éditions du Seuil',
      language: 'en',
      pageOrNote: '15'
    }
  ];

  const formatted = mgr.registerAndFormatCitations(sampleText, sampleSources);
  return {
    formattedHtml: formatted.cleanMarkdown,
    footnotesBlock: formatted.footnotesBlock,
    bibliography: mgr.buildBibliographySection()
  };
}

export function evaluateKurdishDensity(
  wPerSub: number,
  wpp: number,
  totalWordsBudget: number
): KurdishStandardEvaluation {
  let status: 'compliant' | 'warning' | 'needs_adjustment' = 'compliant';
  let statusLabel = 'پەسەندکراوی تەواو بەپێی ستاندارد';
  let badgeClass = 'bg-emerald-950 text-emerald-300 border border-emerald-800';
  const wordDensityLabel = `ڕێژەی ${wpp} وشە لە لاپەڕەیەکدا تەواو هاوتایە لەگەڵ پێوەری چاپ و پێداچوونەوەی ئەکادیمیی زانکۆکانی کوردستان.`;
  let subsectionsAdvice = `قەبارەی هەر تەوەرێک (${wPerSub} وشە) لە سنوری تەواوی توانای نووسینی تێرکەردایە بەبێ کورتکردنەوە.`;

  if (wPerSub < 350) {
    status = 'warning';
    statusLabel = 'تەوەرەکان کورتن';
    badgeClass = 'bg-amber-950 text-amber-300 border border-amber-800';
    subsectionsAdvice = 'قەبارەی وشەی هەر تەوەرێک کەمە، پێشنیار دەکرێت ژمارەی تەوەرەکان کەم بکرێتەوە یان لاپەڕە زیاد بکرێت.';
  } else if (wPerSub > 850) {
    status = 'needs_adjustment';
    statusLabel = 'تەوەرەکان پێویستیان بە وردکردنەوەیە';
    badgeClass = 'bg-rose-950 text-rose-300 border border-rose-800';
    subsectionsAdvice = 'تەوەرەکان قەبارەیان زیاترە لە توانای یەک وەڵامی تێرکەر، تکایە ڕێژەی ژێر-بەشەکان زیاد بکە.';
  }

  return {
    status,
    statusLabel,
    badgeClass,
    wordDensityLabel,
    subsectionsAdvice,
    structureDistribution: [
      { name: 'پێشەکی و چوارچێوە', percentage: 15, words: Math.round(totalWordsBudget * 0.15) },
      { name: 'چوارچێوەی تیۆری', percentage: 25, words: Math.round(totalWordsBudget * 0.25) },
      { name: 'میتۆدۆلۆژیا', percentage: 20, words: Math.round(totalWordsBudget * 0.20) },
      { name: 'شیکاری و داتاکان', percentage: 30, words: Math.round(totalWordsBudget * 0.30) },
      { name: 'دەرئەنجام و ڕاسپاردە', percentage: 10, words: Math.round(totalWordsBudget * 0.10) }
    ]
  };
}

export function getChapterTypeLabel(type: string): string {
  const map: Record<string, string> = {
    front_matter: 'پێشەکی و ڕێوڕەسم',
    intro: 'دەروازەی لێکۆڵینەوە',
    theory: 'چوارچێوەی تیۆری',
    practical_1: 'شیکاریی ڕەهەندی یەکەم',
    practical_2: 'شیکاریی ڕەهەندی دووەم',
    conclusion: 'ئەنجامەکان و ڕاسپاردە',
    back_matter: 'پاشکۆ و سەرچاوەکان'
  };
  return map[type] || 'بەش';
}

export function buildBlueprintChapters(bp: AcademicBlueprint): ChapterItemModel[] {
  return bp.chapters.map((ch, chIdx) => {
    const axes: AxisItem[] = (ch.sections || []).map((sec, secIdx) => {
      const branches: SubBranchItem[] = (sec.subSections || []).map(sub => ({
        id: sub.code,
        code: sub.code,
        title: sub.title,
        targetWords: sub.targetWords,
        wordCount: 0,
        status: 'pending',
        keyConceptsCovered: sub.microTopicsToCover || []
      }));

      return {
        id: `${chIdx + 1}.${secIdx + 1}`,
        code: `تەوەری ${secIdx + 1}`,
        title: sec.title,
        targetWords: sec.targetWords,
        wordCount: 0,
        branches
      };
    });

    let content = `# ${ch.title}\n\n`;
    if (ch.chapterType === 'intro' && bp.frontMatterAndIntro.fullIntroductionMarkdown) {
      content = bp.frontMatterAndIntro.fullIntroductionMarkdown;
    } else {
      content += `ئەم بەشە بە ئامانجی شیکردنەوەی تەوەرەکانی پەیکەری تێز داڕێژراوە بەپێی کالیبراسیۆنی «${LEVEL_PROFILES[bp.level].kurdishTitle}».\n\n`;
      ch.sections.forEach(s => {
        content += `## ${s.title}\n`;
        s.subSections.forEach(sub => {
          content += `### ${sub.code} - ${sub.title} (${sub.targetWords.toLocaleString()} وشە)\n`;
          if (sub.microTopicsToCover?.length) {
            content += `تەوەرە وردەکانی ئەم لقە (Micro-Topics):\n`;
            sub.microTopicsToCover.forEach(t => (content += `- ${t}\n`));
          }
          content += `\n`;
        });
      });
    }

    return {
      id: chIdx + 1,
      title: ch.title,
      wordCount: 0,
      customTargetWords: ch.targetWords,
      status: 'pending',
      content,
      axes
    };
  });
}

export function buildMasterChapters(work: CompleteAcademicWorkResult): ChapterItemModel[] {
  const chapters: ChapterItemModel[] = [];

  let introContent = `# دەروازەی لێکۆڵینەوە\n\n`;
  if (work.documentSections.dedicationAndAck) {
    introContent += `## بەخشین و سوپاسنامە\n${work.documentSections.dedicationAndAck}\n\n`;
  }
  if (work.documentSections.abstractKurdish) {
    introContent += `## پوختەی لێکۆڵینەوە\n${work.documentSections.abstractKurdish}\n\n`;
  }
  if (work.documentSections.introductionOrGateway) {
    introContent += `${work.documentSections.introductionOrGateway}\n\n`;
  }

  chapters.push({
    id: 1,
    title: 'دەروازەی لێکۆڵینەوە و چوارچێوەی گشتی',
    wordCount: 0,
    status: 'completed',
    content: introContent
  });

  work.documentSections.coreChapters.forEach((chMd, idx) => {
    chapters.push({
      id: idx + 2,
      title: `بەشی ${idx + 1}: شیکاریی زانستی و پێکهاتەیی`,
      wordCount: 0,
      status: 'completed',
      content: chMd
    });
  });

  chapters.push({
    id: chapters.length + 1,
    title: 'ئەنجامە زانستییەکان، سەنتێز و ڕاسپاردەکان',
    wordCount: 0,
    status: 'completed',
    content: work.documentSections.conclusion
  });

  chapters.push({
    id: chapters.length + 1,
    title: 'لیستی سەرچاوە و بیبلۆگرافیا',
    wordCount: 0,
    status: 'completed',
    content: work.documentSections.bibliography
  });

  return chapters;
}

export function buildFullWorkMarkdown(work: CompleteAcademicWorkResult): string {
  let full = `# ${work.metadata.title}\n\n`;
  full += `> ئاستی ئەکادیمی: ${work.metadata.level} (${work.metadata.targetWords.toLocaleString()} وشە)\n\n`;
  if (work.documentSections.dedicationAndAck) {
    full += `## بەخشین و سوپاسنامە\n${work.documentSections.dedicationAndAck}\n\n`;
  }
  if (work.documentSections.abstractKurdish) {
    full += `## پوختەی کوردی\n${work.documentSections.abstractKurdish}\n\n`;
  }
  if (work.documentSections.abstractEnglish) {
    full += `## Abstract\n${work.documentSections.abstractEnglish}\n\n`;
  }
  if (work.documentSections.introductionOrGateway) {
    full += `${work.documentSections.introductionOrGateway}\n\n`;
  }
  work.documentSections.coreChapters.forEach(ch => {
    full += `${ch}\n\n`;
  });
  if (work.documentSections.conclusion) {
    full += `${work.documentSections.conclusion}\n\n`;
  }
  if (work.documentSections.bibliography) {
    full += `${work.documentSections.bibliography}\n\n`;
  }
  return full;
}
