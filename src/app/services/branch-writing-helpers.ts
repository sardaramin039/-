import { ChapterItemModel as ChapterItem, AxisItem, SubBranchItem } from '../domain/models';
import { DOCTORAL_ACADEMIC_DIRECTIVES } from '../../prompts/academic-rules';

export interface ReviewedBranchTitle { id: string; title: string; }
export interface ReviewedAxisTitle { id: string; title: string; branches: ReviewedBranchTitle[]; }
export interface ReviewedChapterTitle { id: number; title: string; axes: ReviewedAxisTitle[]; }
export interface ReviewedManuscriptTitles { title: string; chapters: ReviewedChapterTitle[]; }

export interface StreamedEvidenceReport {
  status?: 'verified' | 'partial' | 'no_verified_evidence' | 'no_claims' | 'unavailable';
  attemptedClaimCount?: number;
  totalClaimCount?: number;
  auditedClaimCount?: number;
  notAuditedClaimCount?: number;
  verifiedClaimCount?: number;
  unverifiedClaimCount?: number;
  candidateSourceCount?: number;
  identityVerifiedSourceCount?: number;
  exactTextMatchCoveragePercentage?: number;
  citations?: Array<{
    sourceId: string;
    title: string;
    author: string;
    year: string;
    doi?: string;
    matchedClaim: string;
  }>;
  message?: string;
}

export interface StreamedSubWriterResult {
  academicContentMarkdown: string;
  closingParagraph: string;
  executiveSummaryForNext: string;
  suggestedCitations: string[];
  keyConceptsCovered?: string[];
  evidenceReport?: StreamedEvidenceReport;
}

export function validateAndApplyReviewedTitles(
  chapters: ChapterItem[],
  responseText: string
): { title: string; chapters: ChapterItem[] } {
  const start = responseText.indexOf('{');
  const end = responseText.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('وەڵامی پێداچوونەوە JSON ـی دروست نەبوو.');

  const reviewed = JSON.parse(responseText.slice(start, end + 1)) as ReviewedManuscriptTitles;
  if (
    typeof reviewed.title !== 'string' ||
    !reviewed.title.trim() ||
    !Array.isArray(reviewed.chapters) ||
    reviewed.chapters.length !== chapters.length
  ) {
    throw new Error('وەڵامی پێداچوونەوە شێوە یان ژمارەی بەشەکانی نەگونجاوە.');
  }
  if (new Set(reviewed.chapters.map(c => c.id)).size !== chapters.length) {
    throw new Error('وەڵامی پێداچوونەوە ناسنامەی دووبارەی بەشەکان هەیە.');
  }

  const reviewedById = new Map(reviewed.chapters.map(c => [c.id, c]));
  const updated = chapters.map(chapter => {
    const result = reviewedById.get(chapter.id);
    if (!result || typeof result.title !== 'string' || !result.title.trim()) {
      throw new Error(`ناونیشانی بەشی ${chapter.id} لە وەڵامدا نەدۆزرایەوە.`);
    }
    const existingAxes = chapter.axes || [];
    if (!Array.isArray(result.axes) || result.axes.length !== existingAxes.length) {
      throw new Error(`ژمارەی تەوەرەکانی بەشی ${chapter.id} لە وەڵامدا گۆڕاوە.`);
    }
    if (new Set(result.axes.map(a => a.id)).size !== existingAxes.length) {
      throw new Error(`ناسنامەی تەوەرەکانی بەشی ${chapter.id} دووبارەیە.`);
    }
    const axisById = new Map(result.axes.map(a => [a.id, a]));
    const axes = existingAxes.map(axis => {
      const reviewedAxis = axisById.get(axis.id);
      if (!reviewedAxis || typeof reviewedAxis.title !== 'string' || !reviewedAxis.title.trim()) {
        throw new Error(`ناونیشانی تەوەری ${axis.id} لە وەڵامدا نەدۆزرایەوە.`);
      }
      if (!Array.isArray(reviewedAxis.branches) || reviewedAxis.branches.length !== axis.branches.length) {
        throw new Error(`ژمارەی لقەکانی تەوەری ${axis.id} لە وەڵامدا گۆڕاوە.`);
      }
      if (new Set(reviewedAxis.branches.map(b => b.id)).size !== axis.branches.length) {
        throw new Error(`ناسنامەی لقەکانی تەوەری ${axis.id} دووبارەیە.`);
      }
      const branchById = new Map(reviewedAxis.branches.map(b => [b.id, b]));
      const branches = axis.branches.map(branch => {
        const reviewedBranch = branchById.get(branch.id);
        if (!reviewedBranch || typeof reviewedBranch.title !== 'string' || !reviewedBranch.title.trim()) {
          throw new Error(`ناونیشانی لقی ${branch.id} لە وەڵامدا نەدۆزرایەوە.`);
        }
        return { ...branch, title: reviewedBranch.title.trim() };
      });
      return { ...axis, title: reviewedAxis.title.trim(), branches };
    });
    return { ...chapter, title: result.title.trim(), axes };
  });

  return { title: reviewed.title.trim(), chapters: updated };
}

export function protectVerbatimSegments(text: string): { text: string; tokens: string[] } {
  const tokens: string[] = [];
  const protectedText = text.replace(
    /«[^»\n]*»|“[^”\n]*”|"[^"\n]*"|\[[^\]\n]*[0-9٠-٩۰-۹][^\]\n]*\]|[0-9٠-٩۰-۹]+(?:[.,٫][0-9٠-٩۰-۹]+)*/gu,
    match => {
      const placeholder = `[[MAM_LOCK_${String(tokens.length).padStart(3, '0')}]]`;
      tokens.push(match);
      return placeholder;
    }
  );
  return { text: protectedText, tokens };
}

export function restoreVerbatimSegments(text: string, tokens: string[]): string {
  const positions: number[] = [];
  for (let index = 0; index < tokens.length; index++) {
    const placeholder = `[[MAM_LOCK_${String(index).padStart(3, '0')}]]`;
    const first = text.indexOf(placeholder);
    if (
      first < 0 ||
      text.indexOf(placeholder, first + placeholder.length) >= 0 ||
      (positions.length > 0 && first <= positions[positions.length - 1])
    ) {
      throw new Error('مۆدێلی نووسین نیشانەی پارێزراوی وتە، ژمارە یان پەراوێزی گۆڕی.');
    }
    positions.push(first);
  }
  let restored = text;
  for (let index = tokens.length - 1; index >= 0; index--) {
    const placeholder = `[[MAM_LOCK_${String(index).padStart(3, '0')}]]`;
    restored = restored.replace(placeholder, tokens[index]);
  }
  if (/\[\[MAM_LOCK_\d{3}\]\]/u.test(restored)) {
    throw new Error('مۆدێلی نووسین نیشانەی پارێزراوێکی نەناسراوی زیاد کرد.');
  }
  return restored;
}

export function assembleChapterMarkdown(axes: AxisItem[]): string {
  let assembled = '';
  for (const ax of axes) {
    const writtenBranches = ax.branches.filter(b => b.content && b.content.trim().length > 0);
    if (writtenBranches.length > 0) {
      assembled += `## ${ax.code}: ${ax.title}\n\n`;
      for (const b of writtenBranches) {
        const bText = b.content!.trim();
        assembled += !bText.startsWith('###')
          ? `### ${b.code} ${b.title}\n\n${bText}\n\n`
          : `${bText}\n\n`;
      }
    }
  }
  return assembled.trim();
}

export function cloneChaptersWithActiveUpdate(chapters: ChapterItem[], activeChapter: ChapterItem): ChapterItem[] {
  return chapters.map(c => {
    if (c.id !== activeChapter.id) return c;
    return {
      ...c,
      content: activeChapter.content,
      wordCount: activeChapter.wordCount,
      axes: (activeChapter.axes || []).map(ax => ({
        ...ax,
        wordCount: ax.branches.reduce((sum, b) => sum + (b.wordCount || 0), 0),
        branches: ax.branches.map(br => ({ ...br }))
      }))
    };
  });
}

export async function streamSubsectionViaSse(
  url: string,
  payload: Record<string, unknown>,
  onProgress: (liveMarkdown: string, liveWordCount: number, statusStep?: string) => void
): Promise<{ result: StreamedSubWriterResult | null; bibliography: string; error: string | null }> {
  const state: { result: StreamedSubWriterResult | null; bibliography: string; error: string | null } = {
    result: null,
    bibliography: '',
    error: null
  };

  try {
    const streamResp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!streamResp.ok) {
      const responseText = await streamResp.text();
      try {
        const parsed = JSON.parse(responseText) as { error?: string; code?: string };
        state.error = parsed.error || parsed.code || `داواکاریی نووسین بە کۆدی ${streamResp.status} ڕەتکرایەوە.`;
      } catch {
        state.error = responseText.slice(0, 240) || `داواکاریی نووسین بە کۆدی ${streamResp.status} ڕەتکرایەوە.`;
      }
      return state;
    }

    if (!streamResp.body) {
      return { ...state, error: 'سێرڤەری نووسین پەخشی دەق نەکرد.' };
    }

    const reader = streamResp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let sseBuf = '';

    const processSseFrame = (frame: string): void => {
      const data = frame.split(/\r?\n/)
        .filter(line => line.startsWith('data:'))
        .map(line => line.replace(/^data:\s?/, ''))
        .join('\n')
        .trim();
      if (!data || data === '[DONE]') return;

      try {
        const parsed = JSON.parse(data);
        if (parsed.status === 'chunk') {
          onProgress(parsed.markdown, parsed.wordCount, parsed.step);
        } else if (parsed.status === 'completed') {
          const completedText = typeof parsed.text === 'string'
            ? parsed.text
            : typeof parsed.content === 'string'
            ? parsed.content
            : typeof parsed.delta === 'string'
            ? parsed.delta
            : parsed.result?.fullSubSectionMarkdown || '';
          if (typeof completedText === 'string' && completedText.trim()) {
            state.result = {
              academicContentMarkdown: completedText.trim(),
              closingParagraph: parsed.result?.lastParagraph || '',
              executiveSummaryForNext: (parsed.result?.keyFindings || []).join(' | '),
              suggestedCitations: [],
              evidenceReport: parsed.evidenceReport || parsed.result?.evidenceReport
            };
            if (parsed.bibliography) state.bibliography = parsed.bibliography;
          }
        } else if (parsed.error) {
          state.error = parsed.error;
        }
      } catch (parseError) {
        state.error = parseError instanceof Error
          ? `وەڵامی پەخشی سێرڤەر نەخوێندرایەوە: ${parseError.message}`
          : 'وەڵامی پەخشی سێرڤەر نەخوێندرایەوە.';
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      sseBuf += decoder.decode(value, { stream: true });
      const frames = sseBuf.split(/\r?\n\r?\n/);
      sseBuf = frames.pop() || '';
      for (const frame of frames) processSseFrame(frame);
    }
    sseBuf += decoder.decode();
    if (sseBuf.trim()) processSseFrame(sseBuf);

    if (!state.result?.academicContentMarkdown && !state.error) {
      state.error = 'پەخشی نووسین بەبێ وەڵامی تەواو کۆتایی هات؛ هەوڵی نووسینی ڕاستەوخۆ دەدرێت.';
    }
  } catch (streamErr: unknown) {
    state.error = streamErr instanceof Error ? streamErr.message : 'پەیوەندی بە سێرڤەری نووسین سەرکەوتوو نەبوو.';
  }

  return state;
}

export function buildSubBranchWritingPrompt(
  thesisTitle: string,
  level: string,
  discipline: string,
  chapter: ChapterItem,
  axis: AxisItem,
  branch: SubBranchItem,
  targetWords: number,
  refineFormValue?: any
): string {
  let customRules = '';
  if (refineFormValue) {
    if (refineFormValue.methodology) customRules += `\n- میتۆدۆلۆژیای پەسەندکراو: ${refineFormValue.methodology}`;
    if (refineFormValue.customInstructions?.trim()) customRules += `\n- ڕێنمایی تایبەتی نووسەر: ${refineFormValue.customInstructions.trim()}`;
    if (refineFormValue.customSourcesText?.trim()) customRules += `\n- سەرچاوە زۆرەملێکانی دەستنیشانکراو: ${refineFormValue.customSourcesText.trim()}`;
    if (refineFormValue.fieldWorkText?.trim()) customRules += `\n- داتاکانی کاری مەیدانی بۆ شیتاڵکردن: ${refineFormValue.fieldWorkText.trim()}`;
    if (refineFormValue.compareAspect?.trim()) customRules += `\n- ڕووی بەراوردکاری: ${refineFormValue.compareAspect.trim()}`;
    if (refineFormValue.copyStyleText?.trim()) customRules += `\n- شێوازی داڕشتنی دەنگ: ${refineFormValue.copyStyleText.slice(0, 500).trim()}`;
  }

  return `[سیستەمی نووسینی دکتۆرا و ماستەر بەپێی ستانداردی ئەکادیمی - بەرهەمهێنانی ڕاستەوخۆی لق]:
ناونیشانی گشتیی تێز: «${thesisTitle}»
کایەی زانستی: ${discipline}
ئاستی لێکۆڵینەوە: ${level}
بەشی سەرەکی: «${chapter.title}»
تەوەری زانستی: «${axis.code}: ${axis.title}»
لقی داواکراو بۆ نووسین: «${branch.code}: ${branch.title}»
ئامانجی وشە بۆ ئەم لقە: لانیکەم ${targetWords} وشەی ئەکادیمیی سۆرانی بەبێ کورتکردنەوە.
${customRules ? `مەرج و ڕێنماییە دەستنیشانکراوەکانی بەکارهێنەر:${customRules}\n` : ''}
یاسا و مەرجە نەگۆڕەکانی ئەم لقە:
١. تەنها و تەنها دەقی ناوەڕۆکی لقی «${branch.code}: ${branch.title}» بنووسە بە پەڕەگرافی چڕ و ڕەخنەگرانە.
٢. دەستپێکی ڕاستەوخۆی مەعریفی (Epistemological Framing) بەبێ هیچ پێشەکییەکی ڕۆژنامەوانی یان ئینشائی.
٣. یاسای پۆڵایینی دژە-کورتکردنەوە (STRICT ANTI-SHORTCUT): بە توندی قەدەغەیە «بە کورتی»، «لە کۆتاییدا»، «بە کورتییەکەی».
٤. ئەرگیومێنتسازی بە پایەکانی مۆدێلی تولمین و دیالۆگی فرەدەنگی لەنێوان سەرچاوەکان.
٥. پێویستە دەقەکە تا سەدی سەدی کوۆتای ${targetWords} وشە بەدی بێت.

${DOCTORAL_ACADEMIC_DIRECTIVES}

ڕاستەوخۆ دەست بە دەقی لقەکە بکە:`;
}

export function buildBranchExpansionPrompt(
  branch: SubBranchItem,
  targetWords: number,
  currentWords: number,
  deficitWords: number,
  previousText: string
): string {
  return `[بانگەوازی درێژەپێدانی قووڵی زانستی بۆ تەواوکردنی قەبارەی لق]:
دەقی پێشووی لقی «${branch.code}: ${branch.title}» تا ئێستا گەیشتووەتە ${currentWords} وشە، بەڵام کوۆتای پێویست بریتییە لە لانیکەم ${targetWords} وشە (${deficitWords} وشەی ماوە بۆ تەواوکردنی ١٠٠٪).

تکایە دەستبەجێ بە پەڕەگرافی قووڵ، چڕ و سەربەخۆ بەردەوامی بە شیکاریی ئەم لقە بدە:
- خستنەڕووی نموونەی بەڵگەیی نوێ و شیتاڵی ڕەخنەیی دەقەکان.
- تاوتوێکردنی بۆچوونی زانایانی دیکە و بەراوردکاریی فرەدەنگ.
- سەنتێزی مەعریفی و لێکەوتە تیۆری و پراکتیکییەکان.
- بێ بەکارهێنانی هیچ دەستەواژەیەکی کۆتاییهێنان یان کورتکردنەوە.

پاشخانی چەند دێڕی کۆتایی دەقی پێشوو:
${previousText.slice(-500)}

تکایە دەستبەجێ دەقی درێژکراوەی نوێ بنووسە:`;
}
