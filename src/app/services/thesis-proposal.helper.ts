import type { AcademicOutlinePart } from './academic-outline-architect.service';

export const PROPOSAL_WRITING_TYPE = 'پێشنیازی تێز (Proposal)';

export interface ThesisProposalBuildOpts {
  projectTitle: string;
  subject: string;
  academicLevel: string;
  researchMethod: string;
  totalPages: number;
}

export function buildThesisProposalParts(opts: ThesisProposalBuildOpts): AcademicOutlinePart[] {
  const topic = (opts.projectTitle || 'تەوەری تێز').trim();
  const methods = (opts.researchMethod || 'میتۆدی وەسفی + میتۆدی شیکاری').trim();
  const totalPages = Math.max(6, opts.totalPages || 18);

  const sections: Array<{
    title: string;
    axisTitle: string;
    subBranches: string[];
    objective: string;
    weight: number;
  }> = [
    {
      title: 'تەوەرەی یەکەم: پێشەکی، کێشەی توێژینەوە و گرنگییەکەی',
      axisTitle: `پێناسەکردنی کێشەی زانستی و پاساوی توێژینەوەی «${topic}»`,
      subBranches: [
        '١.١ پێشەکیی زانستی و پاشخانی هزریی بابەتەکە',
        '١.٢ دەربڕینی کێشەی توێژینەوە (Problem Statement)',
        '١.٣ گرنگی و بایەخی تیۆری و کرداریی توێژینەوەکە'
      ],
      objective: 'دیاریکردنی وردی کێشەی زانستی و بۆچی پێویستە لەم قۆناغەدا توێژینەوەی لەسەر بکرێت.',
      weight: 0.18
    },
    {
      title: 'تەوەرەی دووەم: پرسیار، ئامانج و گریمانە زانستییەکان',
      axisTitle: 'داڕشتنی پرسیارە سەرەکی و لاوەکییەکان و گریمانە قابیلی تاقیکردنەوەکان',
      subBranches: [
        '٢.١ پرسیاری سەرەکی و پرسیارە لاوەکییەکانی توێژینەوە',
        '٢.٢ ئامانجە زانستی و کردارییەکانی توێژینەوەکە',
        '٢.٣ گریمانەکانی توێژینەوە (یان تەوەرە ڕێنوێنەکان)'
      ],
      objective: 'گرێدانی پرسیار، ئامانج و گریمانەکان بە ڕێکییەکی لۆژیکی و بابەتی.',
      weight: 0.15
    },
    {
      title: 'تەوەرەی سێیەم: سنوور و پێناسەی زاراوەکانی توێژینەوە',
      axisTitle: 'سنووری بابەتی، کاتی و شوێنی و پێناسەکردنی زاراوە سەرەکییەکان',
      subBranches: [
        '٣.١ سنووری بابەتی، کاتی، شوێنی و مرۆییی توێژینەوە',
        '٣.٢ پێناسەی چەمکی و کرداریی زاراوە سەرەکییەکان (Operational Definitions)',
        '٣.٣ دیاریکردنی گۆڕاوە سەربەخۆ و وابەستەکان'
      ],
      objective: 'دانانی سنوورێکی ڕوون بۆ توێژینەوە تا پێشنیازەکە جێبەجێکراو بێت.',
      weight: 0.12
    },
    {
      title: 'تەوەرەی چوارەم: پێشینەی توێژینەوەکان (Literature Review) و بۆشایی زانستی',
      axisTitle: 'هەڵسەنگاندنی توێژینەوەکانی پێشوو و دیاریکردنی بۆشایی توێژینەوە',
      subBranches: [
        '٤.١ پۆلێنکردنی توێژینەوە ناوخۆیی و نێودەوڵەتییەکانی پێشوو',
        '٤.٢ هەڵسەنگاندنی ڕەخنەیی و بەراوردکردنی میتۆد و ئەنجامەکان',
        '٤.٣ بۆشایی زانستی (Research Gap) و داهێنانی ئەم تێزە'
      ],
      objective: 'نیشاندانی ئەوەی ئەم تێزە چ جیاوازی و بەشدارییەکی نوێ پێشکەش دەکات بەسەر توێژینەوەکانی پێشوودا.',
      weight: 0.22
    },
    {
      title: 'تەوەرەی پێنجەم: میتۆدۆلۆژیا، نموونە، ئامراز و خشتەی کاتیی جێبەجێکردن',
      axisTitle: `پلانی میتۆدی (${methods})، ئامرازی کۆکردنەوەی داتا و خشتەی کاتی (Timeline)`,
      subBranches: [
        `٥.١ میتۆدی توێژینەوە (${methods}) و دیزاینی لێکۆڵینەوە`,
        '٥.٢ کۆمەڵگە و نموونەی توێژینەوە و شێوازی هەڵبژاردن',
        '٥.٣ ئامرازەکانی کۆکردنەوەی داتا و تاقیکردنەوەی ڕاستگۆیی و جێگیری',
        '٥.٤ خشتەی کاتیی جێبەجێکردن (Gantt Chart) بەپێی مانگ و قۆناغەکان'
      ],
      objective: 'پێشکەشکردنی نەخشەڕێگایەکی ڕوون و جێبەجێکراو لەگەڵ خشتەی کاتیی خەمڵێنراو.',
      weight: 0.21
    },
    {
      title: 'تەوەرەی شەشەم: پێکهاتەی پێشنیارکراوی تێز و سەرچاوە سەرەتاییەکان',
      axisTitle: 'دابەشبوونی بەشەکانی تێزە پێشنیارکراوەکە و لیستی سەرچاوە بنەڕەتییەکان',
      subBranches: [
        '٦.١ نەخشەی بەشە پێشنیارکراوەکانی تێز (Chapter Breakdown)',
        '٦.٢ ئاستەنگە پێشبینیکراوەکان و ڕەچاوکردنی ئاکاری توێژینەوە (Research Ethics)',
        '٦.٣ لیستی سەرچاوە سەرەتاییە پێشنیارکراوەکان'
      ],
      objective: 'بەستنەوەی پێشنیازەکە بە پلانێکی ڕێکی بەشەکانی تێز و سەرچاوە باوەڕپێکراوەکان.',
      weight: 0.12
    }
  ];

  return sections.map((sec, idx) => {
    const pages = Math.max(1, Math.round(totalPages * sec.weight));
    return {
      id: idx + 1,
      chapterLabel: `تەوەرەی ${idx + 1}`,
      title: sec.title,
      axisTitle: sec.axisTitle,
      subBranches: sec.subBranches,
      chapterObjective: sec.objective,
      targetPages: pages,
      targetWords: pages * 300,
      content: '',
      summary: '',
      lastFootnoteNum: 0,
      sourcesLedger: '',
      wordCount: 0,
      status: 'pending' as const
    };
  });
}

export function buildThesisProposalAiPrompt(opts: {
  projectTitle: string;
  subject: string;
  academicLevel: string;
  researchMethod: string;
  count: number;
}): string {
  return [
    'تۆ ڕاوێژکاری باڵای لیژنەی زانستی و خوێندنی باڵایت بۆ داڕشتنی پێشنیازی تێز (Thesis / Dissertation Proposal).',
    `ئەرک: پێکهاتەی پێشنیازێکی تێزی زانستیی تەواو بۆ ناونیشانی «${opts.projectTitle}» لە ${opts.count} تەوەرەدا دابڕێژە.`,
    `بوار: ${opts.subject} | ئاست: ${opts.academicLevel} | میتۆد: ${opts.researchMethod}`,
    'تەوەرە پێویستەکانی Proposal: (١) پێشەکی و کێشەی توێژینەوە، (٢) پرسیار و ئامانج و گریمانەکان، (٣) سنوور و پێناسەی زاراوەکان، (٤) پێشینەی توێژینەوەکان و بۆشایی زانستی، (٥) میتۆدۆلۆژیا و خشتەی کاتیی جێبەجێکردن، (٦) پێکهاتەی تێز و سەرچاوە سەرەتاییەکان.',
    'تەنها و تەنها JSONـی دروست بگەڕێنەرەوە بەبێ هیچ دەقی زیادە:',
    '{"parts":[{"id":1,"title":"تەوەرەی یەکەم: ...","axisTitle":"...","subBranches":["١.١ ...","١.٢ ...","١.٣ ..."],"chapterObjective":"..."}]}'
  ].join('\n');
}
