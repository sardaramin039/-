import { Injectable } from '@angular/core';
import { selectDisciplineTemplates } from './academic-discipline-templates';
import {
  PROPOSAL_WRITING_TYPE,
  buildThesisProposalAiPrompt,
  buildThesisProposalParts,
} from './thesis-proposal.helper';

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

const KURDISH_ORDINALS = [
  'یەکەم', 'دووەم', 'سێیەم', 'چوارەم', 'پێنجەم',
  'شەشەم', 'حەوتەم', 'هەشتەم', 'نۆیەم', 'دەیەم',
  'یازدەیەم', 'دوازدەیەم'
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

    if (opts.writingType === PROPOSAL_WRITING_TYPE) {
      return buildThesisProposalParts({
        projectTitle: opts.projectTitle,
        subject: opts.subject,
        academicLevel: opts.academicLevel,
        researchMethod: opts.researchMethod,
        totalPages: opts.totalPages,
      });
    }

    const coreTemplates = selectDisciplineTemplates(opts.subject);
    const methods = this.parseSelectedMethods(opts.researchMethod);
    const methodsLabel = methods.join(' + ');
    const topicFocus = this.extractTopicFocus(opts.projectTitle);
    const parts: AcademicOutlinePart[] = [];

    for (let i = 0; i < count; i++) {
      const ord = KURDISH_ORDINALS[i] || String(i + 1);
      if (i === 0) {
        const methodBranches = [
          `کێشەی توێژینەوە، گرنگی و هۆکاری هەڵبژاردنی بابەتی (${topicFocus})`,
          'ئامانجەکان، پرسیارە زانستییەکان و گریمانە سەرەکییەکان',
          `چوارچێوەی میتۆدۆلۆژیا (${methodsLabel}) و سنووری بابەتی و کاتیی لێکۆڵینەوە`
        ];
        parts.push({
          id: 1,
          chapterLabel: 'بەشی یەکەم',
          title: 'بەشی یەکەم: دەروازەی گشتی و چوارچێوەی میتۆدیی توێژینەوە',
          axisTitle: `نەخشەی میتۆدی (${methodsLabel}) و داڕشتنی پرسیارە بنەڕەتییەکان`,
          subBranches: methodBranches,
          chapterObjective: `دیاریکردنی کێشە، ئامانج، پرسیارەکان و پاساوی زانستیی تێکەڵکردنی ڕێبازەکانی (${methodsLabel}) بێ دووبارەکردنەوەی ناونیشانی سەرەکی.`,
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
            'پوختەی دۆزینەوە زانستییەکان و وەڵامدانەوەی پرسیار و گریمانەکان',
            'ڕاسپاردە و پێشنیارە کردارییەکان بۆ ناوەند و توێژینەوەکانی داهاتوو',
            'لیستی یەکگرتووی سەرچاوەکان و ژێدەرە باوەڕپێکراوەکان'
          ],
          chapterObjective: 'کۆکردنەوەی ئەنجامە بەڵگەمەندەکان بە گرێدراوی لەگەڵ تەواوی بەشەکانی پێشوو.',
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
        const tailoredBranches = this.tailorBranchesToMethods([...tpl.subBranches], methods, i, count);
        parts.push({
          id: i + 1,
          chapterLabel: `بەشی ${ord}`,
          title: `بەشی ${ord}: ${titleBody}`,
          axisTitle: tpl.axisTitle,
          subBranches: tailoredBranches,
          chapterObjective: `${tpl.objective} لە چوارچێوەی (${methodsLabel}).`,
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
    if (opts.writingType === PROPOSAL_WRITING_TYPE) {
      return buildThesisProposalAiPrompt(opts);
    }
    const methods = this.parseSelectedMethods(opts.researchMethod);
    return [
      'تۆ پڕۆفیسۆری باڵای ڕێبازەکانی لێکۆڵینەوەی زانستیت بە زمانی کوردی (سۆرانیی پێوەر).',
      `ئەرک: باشترین پێڕستی ئەکادیمیی زنجیرەیی و ورد بۆ ئەم کارە زانستییە دابڕێژە لە ڕێک (${opts.count}) بەشدا بە شێوەیەک ١٠٠٪ پەیوەندیی ڕاستەوخۆی بە ناوەڕۆکی لێکۆڵینەوەکەوە هەبێت.`,
      `ناونیشانی سەرەکی: «${opts.projectTitle}»`,
      `بوار: ${opts.subject} | جۆر: ${opts.writingType} | ئاست: ${opts.academicLevel}`,
      `ڕێبازە هەڵبژێردراوەکانی لێکۆڵینەوە (${methods.length} ڕێباز): ${methods.join(' + ')}`,
      'یاسا پۆڵایینەکان (بە توندی پابەندبە):',
      '١. پەیوەندیی تەواو بە ناوەڕۆکەوە (100% Content-Aligned TOC): هەموو ناونیشانی بەش، تەوەر و لقێک دەبێت ڕاستەوخۆ خزمەتی پرسیارە سەرەکییەکانی ناونیشانەکە بکات و لە هیچ شوێنێکدا بابەتی لاوەکی، پچڕاو یان دووبارە نەبێت.',
      '٢. قەدەغەکردنی دووبارەکردنەوەی دەقاودەقی ناونیشانی سەرەکی: هەرگیز ناونیشانی سەرەکی وەک خۆی لە هەموو بەش و لقەکاندا دووبارە مەکەرەوە؛ هەر بەشێک تەوەرێکی تایبەتمەند و پلەبەندکراوی خۆی هەڵدەگرێت.',
      '٣. ڕەنگدانەوەی هەموو ڕێبازە هەڵبژێردراوەکان: بەشە تیۆری، شیکاری، مێژوویی، بەراوردکاری یان مەیدانییەکان بەپێی ڕێبازە دیاریکراوەکان دابەش بکە.',
      '٤. هەرگیز وشە قاڵبکراوەکانی (تێز، دژەتێز، سێنتێز، سەنتێز) لە ناونیشانی هیچ بەش و لقێکدا مەنووسە.',
      '٥. هەر بەشێک دەبێت ناونیشانی تایبەتی خۆی (title)، تەوەری سەرەکی (axisTitle)، و ٣ تا ٤ لقی ورد و ژمارەدار (subBranches) و ئامانجی ناوەڕۆکیی دیاریکراو (chapterObjective) هەبێت.',
      '٦. تەنها و تەنها JSONـی دروست بگەڕێنەرەوە بەبێ هیچ دەقی زیادە:',
      '{"parts":[{"id":1,"title":"بەشی یەکەم: ...","axisTitle":"...","subBranches":["١.١ ...","١.٢ ...","١.٣ ..."],"chapterObjective":"..."}]}'
    ].join('\n');
  }

  buildManuscriptTocContext(
    allParts: Array<{ id: number; title: string; axisTitle?: string; subBranches?: string[] }>,
    currentPartId: number
  ): string {
    if (!allParts || allParts.length === 0) return '';
    const lines = allParts.map((p) => {
      const marker = p.id === currentPartId ? ' ◀ [بەشی ئێستا]' : '';
      const branches = (p.subBranches || []).map((b, idx) => `   - ${p.id}.${idx + 1} ${b.replace(/^[\d٠-٩]+[\.\-–\s]+/, '').trim()}`).join('\n');
      return `${p.id}. ${p.title}${marker}${branches ? '\n' + branches : ''}`;
    });
    return (
      'نەخشەی تەواوی پێڕستی توێژینەوەکە (بۆ پاراستنی یەکێتیی ناوەڕۆک و قەدەغەکردنی تێکەڵبوون یان دووبارەبوونەوەی بابەتی بەشەکانی تر):\n' +
      lines.join('\n')
    );
  }

  extractAlignedSubHeadings(part: { id: number; content?: string; subBranches?: string[] }): string[] {
    const content = (part.content || '').trim();
    const extracted: string[] = [];
    if (content) {
      for (const line of content.split('\n')) {
        const m = line.trim().match(/^#{2,3}\s+(.+)$/);
        if (!m) continue;
        const heading = m[1].replace(/\*\*/g, '').trim();
        if (!heading) continue;
        if (/^(?:پەراوێزەکانی ئەم بەشە|لیستی سەرچاوە|سەرچاوە بەکارهاتووەکان|References|Bibliography)/i.test(heading)) {
          continue;
        }
        extracted.push(heading);
      }
    }
    if (extracted.length > 0) return extracted.slice(0, 8);
    return (part.subBranches || []).map((b, i) => {
      const clean = b.replace(/^[\d٠-٩]+(?:\.[\d٠-٩]+)*\s*[-–:.]?\s*/, '').trim();
      return `${part.id}.${i + 1} ${clean}`;
    });
  }

  parseAndValidateAiOutline(
    rawText: string,
    fallbackParts: AcademicOutlinePart[],
    projectTitle: string
  ): AcademicOutlinePart[] {
    const fencedMatch = (rawText || '').match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidateSource = fencedMatch ? fencedMatch[1] : (rawText || '');
    const jsonMatch = candidateSource.match(/\{[\s\S]*\}/);
    let parsedParts: Array<{ id?: number; title?: string; axisTitle?: string; subBranches?: string[]; chapterObjective?: string }> = [];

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
        if (m) parsedParts.push({ id: Number(m[1]), title: m[2].trim() });
      }
    }

    if (parsedParts.length === 0) return fallbackParts;

    const updated = fallbackParts.map((base, idx) => {
      const ai = parsedParts.find((item) => Number(item?.id) === base.id) || parsedParts[idx];
      if (!ai?.title) return base;
      const ord = KURDISH_ORDINALS[idx] || String(idx + 1);
      const cleanedTitle = this.stripRedundantProjectTitle(ai.title, projectTitle, base.title);
      const finalTitle = cleanedTitle.startsWith('بەشی') ? cleanedTitle : `بەشی ${ord}: ${cleanedTitle}`;
      const cleanedAxis = ai.axisTitle
        ? this.stripRedundantProjectTitle(ai.axisTitle, projectTitle, base.axisTitle || '')
        : base.axisTitle;
      const cleanedBranches = Array.isArray(ai.subBranches) && ai.subBranches.length >= 2
        ? this.deduplicateSubBranches(
            ai.subBranches.slice(0, 4).map((b, bIdx) =>
              this.stripRedundantProjectTitle(String(b || ''), projectTitle, base.subBranches?.[bIdx] || `لقی ${idx + 1}.${bIdx + 1}`)
            ),
            base.subBranches || []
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

  private parseSelectedMethods(raw: string): string[] {
    const parsed = (raw || '')
      .split(/[+،,|]+/)
      .map((m) => m.trim())
      .filter(Boolean);
    return parsed.length > 0 ? parsed : ['میتۆدی وەسفی', 'میتۆدی شیکاری'];
  }

  private extractTopicFocus(projectTitle: string): string {
    const clean = (projectTitle || '').replace(/[«»"']/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) return 'تەوەری سەرەکیی لێکۆڵینەوە';
    const words = clean.split(' ');
    return words.length <= 6 ? clean : words.slice(0, 6).join(' ');
  }

  private tailorBranchesToMethods(branches: string[], methods: string[], partIndex: number, totalParts: number): string[] {
    const joined = methods.join(' ');
    const out = [...branches];
    const isAppliedSlot = partIndex >= Math.max(2, totalParts - 2);
    if (!isAppliedSlot) return out;

    const methodRules: Array<{ match: boolean; covered: boolean; branch: string }> = [
      {
        match: joined.includes('بەراوردکاری'),
        covered: out.some((b) => b.includes('بەراورد')),
        branch: 'شیکاریی بەراوردکاری لەنێوان نموونە و ڕوانگەکاندا بەپێی پێوەرە زانستییەکان'
      },
      {
        match: joined.includes('مەیدانی') || joined.includes('ئاماری') || joined.includes('چەندایەتی'),
        covered: out.some((b) => b.includes('مەیدانی') || b.includes('ئاماری')),
        branch: 'شیکردنەوەی داتا مەیدانی و ئامارییەکان و تاقیکردنەوەی گریمانەکان'
      },
      {
        match: joined.includes('گوتار'),
        covered: out.some((b) => b.includes('گوتار')),
        branch: 'شیکاریی ڕەخنەییی گوتار و پێکهاتە واتاییەکان لە نموونە هەڵبژێردراوەکاندا'
      },
      {
        match: joined.includes('مێژوویی'),
        covered: out.some((b) => b.includes('مێژوو')),
        branch: 'شوێنپێهەڵگرتنی گۆڕانکارییە مێژووییەکان و بەڵگەنامە ڕەسەنەکان'
      }
    ];

    const alreadyHasMethodBranch = methodRules.some((r) => r.match && r.covered);
    const missingRule = methodRules.find((r) => r.match && !r.covered);
    if (missingRule) {
      if (alreadyHasMethodBranch && out.length < 4) out.push(missingRule.branch);
      else if (!alreadyHasMethodBranch) out[out.length - 1] = missingRule.branch;
    }
    return out;
  }

  private deduplicateSubBranches(branches: string[], fallbackBranches: string[]): string[] {
    const seen = new Set<string>();
    return branches.map((b, idx) => {
      const norm = b.replace(/^[\d٠-٩]+(?:\.[\d٠-٩]+)*\s*[-–:.]?\s*/, '').trim().toLowerCase();
      if (!norm || seen.has(norm)) {
        return fallbackBranches[idx] || b;
      }
      seen.add(norm);
      return b;
    });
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
