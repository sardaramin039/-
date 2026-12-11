import { Injectable, inject, signal } from '@angular/core';
import { AppNotificationsService } from '../core/app.notifications';
import { AcademicStoreService } from './academic-store.service';
import { DigitalLibraryService } from './digital-library.service';
import { buildRealSourcesPromptContext, sanitizeCitationMatches } from '../helpers/real-sources-prompt.helper';
import { POLYPHONIC_SYNTHESIS_DIRECTIVES } from '../helpers/polyphonic-synthesis.helper';
import { buildTerminologyLockPromptContext } from '../helpers/terminology-consistency-checker';
import { buildPhase3PromptEnrichment } from '../helpers/thesis-enrichment.helper';
import {
  GeminiProxyCallOptions,
  invokeGeminiProxy,
  splitTextIntoSemanticChunks,
  streamGeminiSse
} from './gemini-request-stream.helper';

export interface ChunkProgress {
  currentChunk: number;
  totalChunks: number;
  progressPercent: number;
  statusMessage: string;
}

export type GeminiCallOptions = GeminiProxyCallOptions;

export interface ChunkedProcessingOptions {
  maxWordsPerChunk?: number;
  onProgress?: (progress: ChunkProgress) => void;
}

@Injectable({
  providedIn: 'root'
})
export class GeminiRequestManagerService {
  private notifications = inject(AppNotificationsService);
  private academicStore = inject(AcademicStoreService);
  private digitalLibrary = inject(DigitalLibraryService);

  public isProcessing = signal<boolean>(false);
  public currentProgress = signal<ChunkProgress | null>(null);
  public currentWordCountProgress = signal<{
    currentWords: number;
    targetWords: number;
    percent: number;
    currentHeading: string;
  } | null>(null);
  public lastWarning = signal<string | null>(null);

  readonly preferredModel = signal<string>(this.loadModelFromStorage());

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('MAM_GEMINI_API_KEYS');
        localStorage.removeItem('gemini_api_key');
        localStorage.removeItem('GEMINI_API_KEY');
      } catch {
        console.warn('Unable to clear obsolete client-side Gemini key storage.');
      }
    }
  }

  private loadModelFromStorage(): string {
    if (typeof window === 'undefined') return 'gemini-4-hydrogen';
    try {
      const saved = (localStorage.getItem('MAM_GEMINI_MODEL') || '').trim();
      if (!saved || /^(?:models\/)?(?:gemini-1\.|gemini-2\.|gemini-3\.1-pro|gemini-3\.8)/i.test(saved)) {
        return 'gemini-4-hydrogen';
      }
      return saved;
    } catch { return 'gemini-4-hydrogen'; }
  }

  public setPreferredModel(model: string): void {
    this.preferredModel.set(model);
    if (typeof window !== 'undefined') localStorage.setItem('MAM_GEMINI_MODEL', model);
  }

  public splitAcademicTextIntoChunks(text: string, maxWordsPerChunk: number = 1200): string[] {
    return splitTextIntoSemanticChunks(text, maxWordsPerChunk);
  }

  public async executeWithTimeout<T>(
    operationName: string,
    asyncFn: (signal: AbortSignal) => Promise<T>,
    timeoutSeconds: number = 75
  ): Promise<T> {
    this.isProcessing.set(true);
    this.lastWarning.set(null);
    const controller = new AbortController();

    const warnTimer1 = setTimeout(() => {
      this.lastWarning.set('داواکارییەکە لە ژێر پرۆسەکردندایە... پێویستی بە کاتی زیاترە بەهۆی درێژی دەقەکە.');
      this.notifications.showInfo(operationName, 'پرۆسەکردنی دەقە ئەکادیمییەکە لە کاردایە، تکایە کەمێک چاوەڕێ بکە...');
    }, 15000);

    const warnTimer2 = setTimeout(() => {
      this.lastWarning.set('دەقی ئەکادیمی قەبارە گەورە لە قۆناغی کۆتایی داڕشتنەوەدایە.');
    }, 40000);

    const timeoutTimer = setTimeout(() => controller.abort(), timeoutSeconds * 1000);

    try {
      const result = await asyncFn(controller.signal);
      clearTimeout(warnTimer1);
      clearTimeout(warnTimer2);
      clearTimeout(timeoutTimer);
      this.isProcessing.set(false);
      return result;
    } catch (err: any) {
      clearTimeout(warnTimer1);
      clearTimeout(warnTimer2);
      clearTimeout(timeoutTimer);
      this.isProcessing.set(false);

      if (err.name === 'AbortError' || controller.signal.aborted) {
        const timeoutMsg = `داواکاریی ${operationName} بەهۆی خاوبوونەوەی وەڵام پچڕا (Timeout). دەتوانیت بەشەکان بچووکتر بکەرەوە یان دیسانەوە هەوڵ بدەیت.`;
        this.notifications.showWarning('کاتی داواکاری بەسەرچوو', timeoutMsg);
        throw new Error(timeoutMsg);
      }
      throw err;
    }
  }

  public async processLargeManuscriptInChunks(
    fullText: string,
    processChunkFn: (chunk: string, chunkIndex: number) => Promise<string>,
    options?: ChunkedProcessingOptions
  ): Promise<string> {
    const maxWords = options?.maxWordsPerChunk || 1200;
    const chunks = this.splitAcademicTextIntoChunks(fullText, maxWords);
    if (chunks.length <= 1) return processChunkFn(fullText, 0);

    this.isProcessing.set(true);
    const aggregatedResults: string[] = [];

    for (let i = 0; i < chunks.length; i++) {
      const progress: ChunkProgress = {
        currentChunk: i + 1,
        totalChunks: chunks.length,
        progressPercent: Math.round(((i + 1) / chunks.length) * 100),
        statusMessage: `پرۆسەکردنی بەشی ${i + 1} لە ${chunks.length}...`
      };
      this.currentProgress.set(progress);
      options?.onProgress?.(progress);

      try {
        const result = await this.executeWithTimeout(
          `بەشی ${i + 1} لە ${chunks.length}`,
          () => processChunkFn(chunks[i], i),
          60
        );
        aggregatedResults.push(result);
      } catch (err) {
        console.warn(`Error processing chunk ${i + 1}:`, err);
        aggregatedResults.push(chunks[i]);
      }
    }

    this.isProcessing.set(false);
    this.currentProgress.set(null);
    return aggregatedResults.join('\n\n');
  }

  public async expandAcademicChapterSectionBySection(params: {
    chapterTitle: string;
    targetWords: number;
    outlineHeadings?: string[];
    generateSectionFn: (heading: string, sectionTargetWords: number, sectionIndex: number) => Promise<string>;
    onSectionGenerated?: (accumulatedContent: string, currentWords: number) => void;
  }): Promise<{ content: string; wordCount: number }> {
    const targetWords = Math.max(1000, params.targetWords || 1500);
    const headings = params.outlineHeadings && params.outlineHeadings.length > 0
      ? params.outlineHeadings
      : [
          `١. دەروازەی تیۆری، چەمکسازی و ئیپستۆمۆلۆژیای «${params.chapterTitle}»`,
          `٢. شرۆڤە و پێداچوونەوەی ڕەخنەگرانەی ئەدەبیاتی پێشوو و کەلێنی مەعریفی`,
          `٣. شیکاریی ئەرگیومێنت و بەڵگەسازی بە مۆدێلی تولمین (Toulmin Method)`,
          `٤. ڕوانگە هاودژەکان، ڕەخنەگری و وەڵامدانەوەی زانستی (Rebuttal)`,
          `٥. دەرەنجام، هاوسەنگیی دیالێکتیکی و لێکەوتەکانی توێژینەوە`
        ];

    this.isProcessing.set(true);
    let accumulatedText = '';
    const sectionTarget = Math.round(targetWords / headings.length);

    for (let i = 0; i < headings.length; i++) {
      const heading = headings[i];
      const currentWords = accumulatedText.trim().split(/\s+/).filter(Boolean).length;
      this.currentWordCountProgress.set({
        currentWords,
        targetWords,
        percent: Math.min(95, Math.round((currentWords / targetWords) * 100)),
        currentHeading: heading
      });

      try {
        const sectionContent = await this.executeWithTimeout(
          heading,
          () => params.generateSectionFn(heading, sectionTarget, i),
          65
        );
        if (sectionContent && sectionContent.trim().length > 0) {
          accumulatedText += (accumulatedText ? '\n\n' : '') + sectionContent.trim();
        }
      } catch (err) {
        console.warn(`Section expansion warning for "${heading}":`, err);
      }

      const updatedWords = accumulatedText.trim().split(/\s+/).filter(Boolean).length;
      params.onSectionGenerated?.(accumulatedText, updatedWords);
    }

    let finalWords = accumulatedText.trim().split(/\s+/).filter(Boolean).length;
    if (finalWords < targetWords * 0.85) {
      const deficit = targetWords - finalWords;
      const expansionHeading = `٦. شیکاریی بەراوردکاریی فرەڕەهەند و بەهێزکردنی ئەرگیومێنت`;
      this.currentWordCountProgress.set({
        currentWords: finalWords,
        targetWords,
        percent: Math.min(98, Math.round((finalWords / targetWords) * 100)),
        currentHeading: expansionHeading
      });
      try {
        const extraSection = await this.executeWithTimeout(
          expansionHeading,
          () => params.generateSectionFn(expansionHeading, deficit, headings.length),
          65
        );
        if (extraSection && extraSection.trim().length > 0) {
          accumulatedText += '\n\n' + extraSection.trim();
        }
      } catch (err) {
        console.warn('Deficit expansion pass warning:', err);
      }
    }

    finalWords = accumulatedText.trim().split(/\s+/).filter(Boolean).length;
    this.currentWordCountProgress.set({ currentWords: finalWords, targetWords, percent: 100, currentHeading: 'تەواو بوو' });
    this.isProcessing.set(false);
    setTimeout(() => this.currentWordCountProgress.set(null), 4000);
    return { content: accumulatedText, wordCount: finalWords };
  }

  public async callGeminiApi(contents: any, systemInstruction?: string, options: GeminiCallOptions = {}): Promise<string> {
    return invokeGeminiProxy(contents, this.preferredModel(), systemInstruction, options);
  }

  public async streamGeminiApi(
    prompt: string,
    onChunk: (chunkText: string) => void,
    systemInstruction?: string
  ): Promise<string> {
    return streamGeminiSse(prompt, onChunk, () => this.callGeminiApi(prompt, systemInstruction), systemInstruction);
  }

  private async fetchChapterChunk(title: string, chapterTitle: string, words: number): Promise<string> {
    const prompt = `تکایە بەشێکی زانستیی دەوڵەمەند بۆ نامەی ماستەر لەسەر: «${title} - ${chapterTitle}» بنووسە. ئامانجی وشە نزیکەی ${words} وشەیە بە کوردیی سۆرانیی پێوەر و زاراوەی ئەکادیمی.`;
    return this.callGeminiApi(prompt);
  }

  public getRealSourcesPromptContext(): string {
    return buildRealSourcesPromptContext(this.academicStore.sources() || [], this.digitalLibrary.books() || []);
  }

  public validateAndSanitizeCitations(text: string): string {
    if (!text) return text;
    const allKnown = [
      ...(this.academicStore.sources() || []).map(s => (s.author || '').toLowerCase()),
      ...(this.digitalLibrary.books() || []).map(b => (b.author || '').toLowerCase())
    ];
    return sanitizeCitationMatches(text, allKnown, (unmatched) => {
      this.academicStore.addLog(`[پشکنینی سەرچاوە] ئاماژەی نادۆزراوە «${unmatched}» دەستنیشانکرا.`);
    });
  }

  public async generateLongAcademicSection(
    prompt: string,
    targetWordCount: number = 1500,
    onProgressCallback?: (progress: { currentWords: number; targetWords: number; percent: number }) => void,
    chapterContext?: { chapterId?: number; chapterTitle?: string }
  ): Promise<{ content: string; wordCount: number }> {
    const targetWords = Math.max(300, targetWordCount);
    const enrichedPrompt = [
      prompt,
      this.getRealSourcesPromptContext(),
      POLYPHONIC_SYNTHESIS_DIRECTIVES,
      buildTerminologyLockPromptContext(),
      buildPhase3PromptEnrichment({
        chapterId: chapterContext?.chapterId ?? 1,
        chapterTitle: chapterContext?.chapterTitle,
        corpusCards: this.academicStore.researchCorpusCards(),
        matrix: this.academicStore.verticalAlignmentMatrix(),
        chapters: this.academicStore.chapters()
      })
    ].filter(Boolean).join('\n\n');

    let accumulatedContent = '';
    if (targetWords <= 900) {
      this.currentWordCountProgress.set({ currentWords: 0, targetWords, percent: 20, currentHeading: 'داڕشتنی ڕاستەوخۆ' });
      accumulatedContent = await this.fetchChapterChunk(enrichedPrompt, enrichedPrompt.slice(0, 100), targetWords);
    }

    let currentCount = accumulatedContent.trim().split(/\s+/).filter(Boolean).length;
    if (targetWords > 900 || currentCount < targetWords * 0.90) {
      const subAxes = [
        'تەوەری یەکەم: چوارچێوەی ئیپستۆمۆلۆژی، چەمکسازی و کێشەی توێژینەوە',
        'تەوەری دووەم: پێداچوونەوەی ڕەخنەگرانەی فرەدەنگی ئەدەبیاتی پێشوو و دیالۆگی زانایان',
        'تەوەری سێیەم: شیکاریی بەڵگەمحوەر و بونیاتنانی ئەرگیومێنت بە مۆدێلی تولمین',
        'تەوەری چوارەم: خستنەڕووی بۆچوونی جیاواز، ڕەخنەگری و وەڵامدانەوەی زانستی',
        'تەوەری پێنجەم: دەرەنجامگیری، سەنتێزی کەسیی توێژەر و لێکەوتە زانستییەکان'
      ];
      const sectionWords = Math.round(Math.max(targetWords - currentCount, targetWords) / subAxes.length);

      for (const axis of subAxes) {
        currentCount = accumulatedContent.trim().split(/\s+/).filter(Boolean).length;
        const percent = Math.min(95, Math.round((currentCount / targetWords) * 100));
        this.currentWordCountProgress.set({ currentWords: currentCount, targetWords, percent, currentHeading: axis });
        onProgressCallback?.({ currentWords: currentCount, targetWords, percent });

        const axisPrompt = `${enrichedPrompt}\n\n[پڕۆتۆکۆڵی داڕشتنی دکتۆرا بە فرەدەنگی، تولمین و سۆرانیی پاراو]:\nتەوەر: «${axis}»\nئامانجی وشە: لانیکەم ${sectionWords} وشە.\nپاشخانی پێشوو:\n${accumulatedContent.slice(-800)}`;
        const text = await this.fetchChapterChunk(axisPrompt, axis, sectionWords);
        if (text) accumulatedContent += (accumulatedContent ? '\n\n' : '') + text;
      }

      currentCount = accumulatedContent.trim().split(/\s+/).filter(Boolean).length;
      if (currentCount < targetWords * 0.90) {
        const extraText = await this.fetchChapterChunk(enrichedPrompt, 'تەوەری شەشەم: سەنتێزی فرەڕەهەند و شیکاریی قوڵتر', targetWords - currentCount);
        if (extraText) accumulatedContent += '\n\n' + extraText;
      }
    }

    accumulatedContent = this.validateAndSanitizeCitations(accumulatedContent);
    currentCount = accumulatedContent.trim().split(/\s+/).filter(Boolean).length;
    this.currentWordCountProgress.set({ currentWords: currentCount, targetWords, percent: 100, currentHeading: 'تەواو بوو' });
    onProgressCallback?.({ currentWords: currentCount, targetWords, percent: 100 });
    setTimeout(() => this.currentWordCountProgress.set(null), 4000);
    return { content: accumulatedContent, wordCount: currentCount };
  }
}
