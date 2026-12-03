import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AppNotificationsService } from '../core/app.notifications';
import { EditorService } from '../features/editor/services/editor';
import { GeminiRequestManagerService } from './gemini-request-manager.service';
import { SubSectionWriterService } from './sub-section-writer.service';
import { AcademicCitationManager } from './academic-citation-manager.service';
import { ChapterItemModel as ChapterItem } from '../domain/models';
import { countKurdishWords } from './data';
import { syncLiveTOCWordCounts } from '../helpers/outline-structure';
import { SYSTEM_PROMPT_GENERATE_CHAPTER } from '../../prompts/system-prompts';
import { LiveProgressService } from './live-progress.service';
import { AcademicLevel } from '../models/level-profiles';
import { AcademicControlsMatrixService } from '../core/services/academic-controls-matrix.service';
import {
  assembleChapterMarkdown,
  buildBranchExpansionPrompt,
  cloneChaptersWithActiveUpdate,
  protectVerbatimSegments,
  restoreVerbatimSegments,
  StreamedSubWriterResult,
  streamSubsectionViaSse,
  validateAndApplyReviewedTitles
} from './branch-writing-helpers';

export interface BranchWritingOptions {
  manuscriptTitle?: string;
  academicLevel?: string;
  discipline?: string;
  targetChapterId?: number;
  targetBranchId?: string;
  refineFormValue?: any;
  chaptersSignal?: { (): ChapterItem[]; set: (v: ChapterItem[]) => void };
  onUpdate?: () => void;
}

@Injectable({
  providedIn: 'root'
})
export class BranchWritingEngineService {
  private http = inject(HttpClient);
  private notifications = inject(AppNotificationsService);
  private editorService = inject(EditorService);
  private requestManager = inject(GeminiRequestManagerService);
  private subSectionWriter = inject(SubSectionWriterService);
  public citationManager = inject(AcademicCitationManager);
  public liveProgress = inject(LiveProgressService);
  private academicControlsMatrix = inject(AcademicControlsMatrixService);

  public isBranchWritingInProgress = signal<boolean>(false);
  public currentWritingStatus = signal<string>('');
  public activeSubBranchId = signal<string | null>(null);
  public currentBranchWords = signal<number>(0);
  public targetBranchWords = signal<number>(0);
  public branchProgressPercent = signal<number>(0);

  private geminiApiUrl(path: string): string {
    if (typeof window !== 'undefined' && window.location.port === '4200') {
      return `http://${window.location.hostname}:3000${path}`;
    }
    return path;
  }

  public async reviewAllChapterStructure(
    chapters: ChapterItem[],
    manuscriptTitle: string
  ): Promise<string | null> {
    if (this.isBranchWritingInProgress()) {
      this.notifications.showWarning('پێداچوونەوەی پێکهاتە', 'پڕۆسەیەکی نووسین یان پشکنین لە کاردایە.');
      return null;
    }
    if (chapters.length === 0) {
      this.notifications.showWarning('پێداچوونەوەی پێکهاتە', 'هیچ بەشێک بۆ پێداچوونەوە نییە.');
      return null;
    }

    this.isBranchWritingInProgress.set(true);
    this.currentWritingStatus.set('پێداچوونەوەی ناونیشانەکان...');
    try {
      const source = {
        title: manuscriptTitle,
        chapters: chapters.map(chapter => ({
          id: chapter.id,
          title: chapter.title,
          axes: (chapter.axes || []).map(axis => ({
            id: axis.id,
            title: axis.title,
            branches: (axis.branches || []).map(branch => ({ id: branch.id, title: branch.title }))
          }))
        }))
      };
      const responseText = await this.requestManager.callGeminiApi(
        `ناونیشانی گشتی و هەموو سەردێڕەکانی پێکهاتەی خوارەوە بە کوردیی ئەکادیمی چاک بکە. تەنها JSON ـێکی دروست بە هەمان ID و هەمان ڕیزبەندی بگەڕێنەوە؛ هیچ بەشێک مەسڕەوە و هیچ بەشێک زیاد مەکە. شێوازی وەڵام: {"title":"...","chapters":[{"id":1,"title":"...","axes":[{"id":"...","title":"...","branches":[{"id":"...","title":"..."}]}]}]}\n${JSON.stringify(source)}`,
        'تەنها پێکهاتە و ناونیشانەکان چاک بکە. ID و ژمارەی هەموو ئاستەکان بێ گۆڕان بمێنن.'
      );
      const reviewed = validateAndApplyReviewedTitles(chapters, responseText);
      this.editorService.setChapters(reviewed.chapters);
      this.notifications.showSuccess('پێداچوونەوەی پێکهاتە تەواو بوو', 'ناونیشانی کتێب و هەموو ئاستەکانی پێڕست چاککران.');
      return reviewed.title;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'پێداچوونەوەی پێکهاتە سەرکەوتوو نەبوو.';
      this.notifications.showError('هەڵە لە پێداچوونەوەی پێکهاتە', message);
      return null;
    } finally {
      this.isBranchWritingInProgress.set(false);
      this.currentWritingStatus.set('');
    }
  }

  public async humanizeChaptersSequentially(
    manuscriptTitle: string,
    academicLevel: string,
    discipline: string,
    chaptersSignal?: { (): ChapterItem[]; set: (value: ChapterItem[]) => void },
    onUpdate?: () => void
  ): Promise<void> {
    if (this.isBranchWritingInProgress()) {
      this.notifications.showWarning('ئۆتۆهیومانایز', 'پڕۆسەیەکی نووسین یان پشکنین لە کاردایە.');
      return;
    }
    const completed = this.editorService.chapters().filter(chapter => chapter.content?.trim());
    if (completed.length === 0) {
      this.notifications.showWarning('ئۆتۆهیومانایز', 'هیچ دەقێکی تەواو نییە بۆ هیومانایزکردن.');
      return;
    }

    this.isBranchWritingInProgress.set(true);
    try {
      for (const chapter of completed) {
        this.currentWritingStatus.set(`هیومانایزکردنی بەشی ${chapter.id} لە ${completed.length}...`);
        const protectedText = protectVerbatimSegments(chapter.content);
        const revised = await this.requestManager.callGeminiApi(
          `دەقی کوردیی ئەکادیمیی خوارەوە بە شێوەیەکی ڕەوان و مرۆییتر بنووسە. ناونیشان: ${chapter.title}\nکتێب: ${manuscriptTitle}\nئاست: ${academicLevel}\nبوار: ${discipline}\nژمارە و نیشانەکانی [[MAM_LOCK_nnn]] دەبێت بە هەمان شێوە و تەنها یەک جار بمێنن؛ هیچ گۆڕانکارییەک لە پێکهاتەیاندا مەکە. هیچ پێشەکی یان کۆتاییی زیادە مەنووسە.\n\n${protectedText.text}`,
          'دەقەکە بە کوردیی ئەکادیمی ڕەوان بکە؛ نیشانە پارێزراوەکان، ژمارەکان و دەقی ناو وتە و پەراوێز دەستکاری مەکە.'
        );
        const content = restoreVerbatimSegments(revised, protectedText.tokens);
        if (!content.trim()) throw new Error(`هیومانایزکردنی بەشی ${chapter.id} وەڵامی بەتاڵی دا.`);

        this.editorService.updateChapterContent(chapter.id, content, 'هیومانایزکردنی زنجیرەیی');
        chaptersSignal?.set(this.editorService.chapters());
        onUpdate?.();
      }
      this.notifications.showSuccess('ئۆتۆهیومانایز تەواو بوو', `هیومانایزکردنی ${completed.length} بەش بە ڕیز تەواو بوو.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'هیومانایزکردنی بەشەکان سەرکەوتوو نەبوو.';
      this.notifications.showError('هەڵە لە ئۆتۆهیومانایز', message);
    } finally {
      this.isBranchWritingInProgress.set(false);
      this.currentWritingStatus.set('');
    }
  }

  public async executeBranchByBranchWriting(
    chapters: ChapterItem[],
    options: BranchWritingOptions = {}
  ): Promise<void> {
    if (this.isBranchWritingInProgress()) {
      this.notifications.showWarning('نووسین لە کاردایە', 'پڕۆسەی نووسینی لقەکان ئێستا چالاکە.');
      return;
    }

    const title = (options.manuscriptTitle || '').trim() || 'تێزی ئەکادیمی';
    const level = options.academicLevel || 'ماستەر';
    const discipline = options.discipline || 'زانستە ئەکادیمییەکان';
    const targetChapters = options.targetChapterId
      ? chapters.filter(c => c.id === options.targetChapterId)
      : chapters.filter(c => c.axes && c.axes.length > 0);

    if (targetChapters.length === 0) {
      this.notifications.showWarning('پێکهاتەی بەشەکان', 'تکایە سەرەتا پێکهاتەی ٣ ئاستی (بەش، تەوەر، لق) ڕێکبخە.');
      return;
    }

    this.isBranchWritingInProgress.set(true);
    try {
      let totalBranches = 0;
      for (const ch of targetChapters) {
        for (const ax of ch.axes || []) {
          for (const br of ax.branches || []) {
            if (!options.targetBranchId || br.id === options.targetBranchId) totalBranches++;
          }
        }
      }
      totalBranches = Math.max(1, totalBranches);
      let branchesCompleted = 0;

      const actionKey = options.targetBranchId ? `branch_${options.targetBranchId}` : options.targetChapterId ? `chapter_${options.targetChapterId}` : 'write_all';
      const initialDesc = options.targetBranchId
        ? 'خەریکی داڕشتنی لقی زانستی بە ستانداردی ئەکادیمی...'
        : `خەریکی نووسینی لقە ئەکادیمییەکان (١ لە ${totalBranches})...`;
      this.liveProgress.startTask(actionKey, initialDesc, totalBranches * 45);

      let lastSubSectionInfo: { code: string; title: string; executiveSummary: string; lastParagraph: string } | undefined;
      const normLevel: AcademicLevel = (level.includes('دکتۆرا') || level.toLowerCase().includes('phd') || level.toLowerCase().includes('journal') || level.toLowerCase().includes('scopus'))
        ? 'phd'
        : (level.includes('بەکالۆریۆس') || level.toLowerCase().includes('bachelor'))
        ? 'bachelor'
        : (level.includes('قوتابخانە') || level.toLowerCase().includes('school'))
        ? 'school'
        : 'master';

      let lastServerBibliography = '';
      const verifiedEvidenceReferences = new Map<string, { title: string; author: string; year: string; doi?: string }>();
      let nextEvidenceFootnoteNumber = this.citationManager.getAllFootnotes().length;

      for (let chIdx = 0; chIdx < targetChapters.length; chIdx++) {
        const chapter = targetChapters[chIdx];
        if (!chapter.axes || chapter.axes.length === 0) continue;
        chapter.status = 'writing';
        const chName = chapter.title.split(':')[0] || `بەشی ${chIdx + 1}`;

        for (let aIdx = 0; aIdx < chapter.axes.length; aIdx++) {
          const axis = chapter.axes[aIdx];
          for (let bIdx = 0; bIdx < axis.branches.length; bIdx++) {
            const branch = axis.branches[bIdx];
            if (options.targetBranchId && branch.id !== options.targetBranchId) continue;

            const targetWords = Math.max(350, branch.targetWords || 600);
            this.activeSubBranchId.set(branch.id);
            this.targetBranchWords.set(targetWords);
            this.currentBranchWords.set(0);
            this.branchProgressPercent.set(0);
            branch.status = 'writing';

            const statusText = `خەریکی نووسینی ${chName} لە ${targetChapters.length} (لقی ${branch.code}: ${branch.title})...`;
            this.currentWritingStatus.set(statusText);
            this.liveProgress.updateProgress(Math.round((branchesCompleted / totalBranches) * 100), statusText, (totalBranches - branchesCompleted) * 45);

            let nextSubSection: { code: string; title: string } | undefined;
            if (bIdx + 1 < axis.branches.length) {
              nextSubSection = { code: axis.branches[bIdx + 1].code, title: axis.branches[bIdx + 1].title };
            } else if (aIdx + 1 < chapter.axes.length && chapter.axes[aIdx + 1].branches?.length > 0) {
              nextSubSection = { code: chapter.axes[aIdx + 1].branches[0].code, title: chapter.axes[aIdx + 1].branches[0].title };
            }

            const streamPayload = {
              thesisTitle: title,
              level: normLevel,
              discipline,
              chapterTitle: chapter.title,
              sectionTitle: `${axis.code}: ${axis.title}`,
              subSection: {
                code: branch.code,
                title: branch.title,
                targetWords,
                microTopicsToCover: [branch.title],
                transitionFromPreviousGoal: lastSubSectionInfo?.title ? `گرێدان بە ${lastSubSectionInfo.title}` : '',
                transitionToNextGoal: nextSubSection?.title ? `ڕادەستکردن بە ${nextSubSection.title}` : ''
              },
              previousClosingParagraph: lastSubSectionInfo?.lastParagraph || '',
              academicControls: this.academicControlsMatrix.state(),
              citationStyle: options.refineFormValue?.citationStyle || options.refineFormValue?.academicStyle || 'chicago',
              deferEvidenceAudit: true
            };

            const applyBranchProgress = (liveMarkdown: string, liveWordCount: number, statusStep?: string) => {
              branch.content = liveMarkdown;
              branch.wordCount = liveWordCount;
              this.currentBranchWords.set(liveWordCount);
              this.branchProgressPercent.set(Math.min(100, Math.round((liveWordCount / targetWords) * 100)));
              axis.wordCount = axis.branches.reduce((sum, b) => sum + (b.wordCount || 0), 0);
              chapter.content = assembleChapterMarkdown(chapter.axes || []);
              chapter.wordCount = countKurdishWords(chapter.content);

              const liveClone = cloneChaptersWithActiveUpdate(chapters, chapter);
              this.editorService.setChapters(liveClone);
              options.chaptersSignal?.set(liveClone);
              if (statusStep) this.currentWritingStatus.set(statusStep);
            };

            const sseOut = await streamSubsectionViaSse(
              this.geminiApiUrl('/api/gemini/stream-subsection'),
              streamPayload,
              applyBranchProgress
            );
            let subWriterResult: StreamedSubWriterResult | null = sseOut.result;
            let lastBranchError: string | null = sseOut.error;
            if (sseOut.bibliography) lastServerBibliography = sseOut.bibliography;

            if (!subWriterResult?.academicContentMarkdown) {
              try {
                const apiRes = await firstValueFrom(
                  this.http.post<{ success: boolean; result: any; bibliography?: string; evidenceReport?: any }>(
                    this.geminiApiUrl('/api/gemini/write-subsection'),
                    streamPayload
                  )
                );
                if (apiRes?.success && apiRes.result?.fullSubSectionMarkdown?.trim()) {
                  subWriterResult = {
                    academicContentMarkdown: apiRes.result.fullSubSectionMarkdown.trim(),
                    closingParagraph: apiRes.result.lastParagraph || '',
                    executiveSummaryForNext: (apiRes.result.keyFindings || []).join(' | '),
                    suggestedCitations: [],
                    evidenceReport: apiRes.evidenceReport || apiRes.result?.evidenceReport
                  };
                  if (apiRes.bibliography) lastServerBibliography = apiRes.bibliography;
                }
              } catch (apiErr: any) {
                const serverMessage = apiErr?.error?.error;
                lastBranchError = typeof serverMessage === 'string' ? serverMessage : apiErr?.message || String(apiErr);
              }
            }

            let branchContent = (subWriterResult?.academicContentMarkdown || '').trim();
            let words = countKurdishWords(branchContent);

            if (!branchContent || words === 0) {
              const errMsg = lastBranchError || `نووسینی لقی «${branch.title}» ناوەڕۆکی بەرهەم نەهێنا.`;
              this.notifications.showError('هەڵە لە نووسیندا', errMsg);
              this.liveProgress.failTask(`نووسینی لقەکە ڕاوەستا: ${errMsg}`);
              this.currentWritingStatus.set(`هەڵە لە لقی ${branch.code}: ${errMsg}`);
              branch.status = 'pending';
              this.isBranchWritingInProgress.set(false);
              return;
            }

            this.currentBranchWords.set(words);
            this.branchProgressPercent.set(Math.min(100, Math.round((words / targetWords) * 100)));

            let expansionAttempts = 0;
            while (words < targetWords * 0.90 && expansionAttempts < 3) {
              expansionAttempts++;
              branch.status = 'expanding';
              this.currentWritingStatus.set(`درێژەپێدانی قووڵی زانستی: ${chName} / ${axis.code} / لقی ${branch.code} — ${words} لە ${targetWords} وشە...`);
              try {
                const expPrompt = buildBranchExpansionPrompt(branch, targetWords, words, targetWords - words, branchContent);
                const extraText = await this.requestManager.callGeminiApi(expPrompt, SYSTEM_PROMPT_GENERATE_CHAPTER);
                if (extraText && extraText.trim()) {
                  branchContent += '\n\n' + extraText.trim();
                  words = countKurdishWords(branchContent);
                  this.currentBranchWords.set(words);
                  this.branchProgressPercent.set(Math.min(100, Math.round((words / targetWords) * 100)));
                } else break;
              } catch { break; }
            }

            const lastPara = subWriterResult!.closingParagraph?.trim() || branchContent.split('\n\n').pop() || '';
            lastSubSectionInfo = {
              code: branch.code,
              title: branch.title,
              executiveSummary: subWriterResult!.executiveSummaryForNext,
              lastParagraph: lastPara
            };

            // Model-suggested references are discovery metadata only. Final citations are inserted by the server evidence audit below.

            // Audit the complete final text after client-side expansion so no newly added paragraph bypasses evidence checks.
            this.currentWritingStatus.set(`پشکنینی بەڵگەی دەقی تەواوی لقی ${branch.code}...`);
            try {
              const auditResponse = await firstValueFrom(
                this.http.post<{
                  success: boolean;
                  markdown: string;
                  bibliographyMarkdown: string;
                  evidenceReport: StreamedSubWriterResult['evidenceReport'];
                }>(
                  this.geminiApiUrl('/api/gemini/verify-draft'),
                  {
                    topic: [title, chapter.title, axis.title, branch.title, discipline].filter(Boolean).join(' | '),
                    draftMarkdown: branchContent,
                    citationStyle: streamPayload.citationStyle,
                    initialFootnoteNumber: nextEvidenceFootnoteNumber,
                    customSourcesOnly: this.academicControlsMatrix.state()?.customSourcesEnabled === true,
                    customSourcesText: this.academicControlsMatrix.state()?.customSourcesList || ''
                  }
                )
              );

              if (auditResponse?.success && typeof auditResponse.markdown === 'string' && auditResponse.markdown.trim()) {
                branchContent = auditResponse.markdown.trim();
                words = countKurdishWords(branchContent);
                subWriterResult!.evidenceReport = auditResponse.evidenceReport;
                const citations = auditResponse.evidenceReport?.citations || [];
                for (const citation of citations) {
                  const key = citation.doi?.toLowerCase() ||
                    `${citation.author.trim().toLowerCase()}|${citation.title.trim().toLowerCase()}`;
                  if (!verifiedEvidenceReferences.has(key)) {
                    verifiedEvidenceReferences.set(key, {
                      title: citation.title,
                      author: citation.author,
                      year: citation.year,
                      doi: citation.doi
                    });
                  }
                }
                nextEvidenceFootnoteNumber += citations.length;
              } else {
                throw new Error('Evidence audit returned no verified draft payload.');
              }
            } catch (auditError) {
              // Fail closed: keep the prose but do not manufacture or locally format citations when the verifier is unavailable.
              const auditMessage = auditError instanceof Error ? auditError.message : 'Evidence audit unavailable';
              subWriterResult!.evidenceReport = {
                status: 'unavailable',
                attemptedClaimCount: 0,
                verifiedClaimCount: 0,
                unverifiedClaimCount: 0,
                candidateSourceCount: 0,
                identityVerifiedSourceCount: 0,
                exactTextMatchCoveragePercentage: 0,
                citations: [],
                message: `پشکنینی بەڵگە ئەنجام نەدرا: ${auditMessage}. هیچ Citation ـێکی نوێ زیاد نەکرا.`
              };
            }
            branch.content = branchContent;
            branch.wordCount = words;
            branch.status = 'completed';
            branch.expansionRounds = expansionAttempts;
            branch.executiveSummary = subWriterResult!.executiveSummaryForNext;
            branch.closingParagraph = subWriterResult!.closingParagraph;
            branch.suggestedCitations = subWriterResult!.suggestedCitations;
            branch.keyConceptsCovered = subWriterResult!.keyConceptsCovered;

            axis.wordCount = axis.branches.reduce((sum, b) => sum + (b.wordCount || 0), 0);
            chapter.content = assembleChapterMarkdown(chapter.axes || []);
            chapter.wordCount = countKurdishWords(chapter.content);

            const updatedChapters = cloneChaptersWithActiveUpdate(chapters, chapter);
            syncLiveTOCWordCounts(updatedChapters);
            this.editorService.setChapters(updatedChapters);
            options.chaptersSignal?.set(updatedChapters);
            this.editorService.updateChapterContent(chapter.id, chapter.content, `نووسینی لقی ${branch.code} بە ستانداردی ئەکادیمی`);

            branchesCompleted++;
            this.liveProgress.updateProgress(Math.round((branchesCompleted / totalBranches) * 100));
            options.onUpdate?.();
            const evidenceMessage = subWriterResult!.evidenceReport?.message;
            this.currentWritingStatus.set(evidenceMessage
              ? `پشکنینی بەڵگەی لقی ${branch.code}: ${evidenceMessage}`
              : `تەواوبوو: ${chName} / ${axis.code} / لقی ${branch.code} (${words} وشە)`);

            if (!options.targetBranchId && branchesCompleted < totalBranches) {
              await new Promise(r => setTimeout(r, 1500));
            }
          }
        }
        chapter.status = 'completed';
      }

      const refChapter = chapters.find(c =>
        c.title.includes('سەرچاوە') || c.title.toLowerCase().includes('references') || c.title.includes('بیبلۆگرافیا')
      );
      if (refChapter) {
        const baseBibliography = lastServerBibliography || this.citationManager.generateFinalBibliographyMarkdown();
        const evidenceBibliography = verifiedEvidenceReferences.size > 0
          ? `## سەرچاوە پشتڕاستکراوە بە بەڵگەی دەقی تەواو\\n\\n${Array.from(verifiedEvidenceReferences.values()).map(item =>
              `${item.author} (${item.year}). *${item.title}*.${item.doi ? ` https://doi.org/${item.doi}` : ''}`
            ).join('\\n')}`
          : '';
        const bibMarkdown = [baseBibliography, evidenceBibliography].filter(Boolean).join('\\n\\n');
        if (bibMarkdown?.trim()) {
          refChapter.content = bibMarkdown;
          refChapter.wordCount = countKurdishWords(bibMarkdown);
          refChapter.status = 'completed';
          this.editorService.updateChapterContent(refChapter.id, bibMarkdown, 'نوێکردنەوەی خودکاری لیستی سەرچاوە و بیبلۆگرافیا بەپێی زمانەکان');
        }
      }

      let totalWrittenWords = 0;
      for (const ch of targetChapters) {
        for (const ax of ch.axes || []) {
          for (const br of ax.branches || []) totalWrittenWords += (br.wordCount || 0);
        }
      }

      if (totalWrittenWords > 0) {
        this.currentWritingStatus.set(`سەرجەم لقەکان بە سەرکەوتوویی تەواو کران (${totalWrittenWords} وشە).`);
        this.liveProgress.finishTask(`نووسینی لقە ئەکادیمییەکان بە تەواوی بە ئەنجام گەیشت (${totalWrittenWords} وشە).`);
        this.notifications.showSuccess('سەرکەوتوو بوو', `نووسینی لقە ئەکادیمییەکان بە سەرکەوتوویی تەواو بوو (${totalWrittenWords} وشە).`);
      } else {
        this.liveProgress.failTask('پڕۆسەی نووسین بەبێ بەرهەمهێنانی وشە کۆتایی هات.');
        this.notifications.showError('هەڵە', 'دەق بەرهەم نەهات. تکایە کلیل و پەیوەندیی سێرڤەر بپشکنە.');
      }
    } catch (error: any) {
      console.error('Error during branch writing:', error);
      const errMsg = error?.message || 'پڕۆسەی نووسینی لقەکان ڕاوەستا.';
      this.notifications.showError('هەڵە لە نووسیندا', errMsg);
      this.liveProgress.failTask(errMsg);
    } finally {
      this.isBranchWritingInProgress.set(false);
      this.activeSubBranchId.set(null);
      setTimeout(() => this.currentWritingStatus.set(''), 5000);
    }
  }
}
