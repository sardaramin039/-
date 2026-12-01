import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { KurdishStandardEvaluation } from './outline-designer.helpers';

@Component({
  selector: 'app-outline-density-pipeline-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (mode() === 'density') {
      <div class="space-y-4">
        <div class="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
          <button type="button" (click)="applyPreset.emit('thesis')"
                  class="px-2.5 py-1 text-xs rounded-lg transition cursor-pointer text-slate-300 hover:text-white hover:bg-slate-800">
            نامەی ماستەر/دکتۆرا
          </button>
          <button type="button" (click)="applyPreset.emit('book')"
                  class="px-2.5 py-1 text-xs rounded-lg transition cursor-pointer text-slate-300 hover:text-white hover:bg-slate-800">
            کتێبی زانستی B5
          </button>
          <button type="button" (click)="applyPreset.emit('monograph')"
                  class="px-2.5 py-1 text-xs rounded-lg transition cursor-pointer text-slate-300 hover:text-white hover:bg-slate-800">
            مۆنۆگرافی چڕ
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-950 p-3.5 rounded-xl border border-slate-800">
          <div class="space-y-1.5">
            <label class="block text-xs font-bold text-slate-300 flex items-center justify-between">
              <span>ژمارەی لاپەڕەی کتێب:</span>
              <span class="text-purple-400 font-mono text-sm">{{ targetPages() }} لاپەڕە</span>
            </label>
            <input
              type="range"
              min="10"
              max="300"
              step="5"
              [value]="targetPages()"
              (input)="onPagesInput($event)"
              class="w-full accent-purple-500 cursor-pointer" />
            <div class="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>١٠ لاپەڕە</span>
              <span>١٥٠ لاپەڕە</span>
              <span>٣٠٠ لاپەڕە</span>
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-bold text-slate-300 flex items-center justify-between">
              <span>ڕێژەی وشە لە لاپەڕەیەکدا:</span>
              <span class="text-indigo-400 font-mono text-sm">{{ wordsPerPage() }} وشە</span>
            </label>
            <input
              type="range"
              min="200"
              max="500"
              step="25"
              [value]="wordsPerPage()"
              (input)="onWordsPerPageInput($event)"
              class="w-full accent-indigo-500 cursor-pointer" />
            <div class="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>٢٠٠ (فراوان)</span>
              <span>٣٥٠ (ستاندارد)</span>
              <span>٥٠٠ (چڕ)</span>
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-bold text-slate-300 flex items-center justify-between">
              <span>چڕیی ژێر-بەشەکان:</span>
              <span class="text-violet-400 font-mono text-sm">{{ subtopicsPerChapter() }} تەوەر لە فەسلێکدا</span>
            </label>
            <input
              type="range"
              min="2"
              max="6"
              step="1"
              [value]="subtopicsPerChapter()"
              (input)="onSubtopicsInput($event)"
              class="w-full accent-violet-500 cursor-pointer" />
            <div class="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>٢ (سادە)</span>
              <span>٤ (هاوسەنگ)</span>
              <span>٦ (تەواو چڕ)</span>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center">
            <span class="text-[10px] text-slate-400 block">کۆی وشەی کتێبەکە</span>
            <span class="text-lg font-bold font-mono text-purple-300">{{ totalWordsBudget() }}</span>
            <span class="text-[10px] text-slate-500 block">وشەی خەمڵێنراو</span>
          </div>
          <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center">
            <span class="text-[10px] text-slate-400 block">ژمارەی فەسلە سەرەکییەکان</span>
            <span class="text-lg font-bold font-mono text-indigo-300">{{ majorChaptersCount() }}</span>
            <span class="text-[10px] text-slate-500 block">فەسڵی سەرەکی</span>
          </div>
          <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center">
            <span class="text-[10px] text-slate-400 block">کۆی تەوەر و ژێر-بەشەکان</span>
            <span class="text-lg font-bold font-mono text-violet-300">{{ totalSubstantiveUnits() }}</span>
            <span class="text-[10px] text-slate-500 block">تەوەری سەربەخۆ</span>
          </div>
          <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center">
            <span class="text-[10px] text-slate-400 block">قەبارەی هەر تەوەرێک</span>
            <span class="text-lg font-bold font-mono text-emerald-300">{{ wordsPerSubsection() }}</span>
            <span class="text-[10px] text-slate-500 block">وشە لە یەک وەڵامدا</span>
          </div>
        </div>

        @if (evaluation(); as eval) {
          <div class="p-3.5 bg-slate-950/90 rounded-xl border border-slate-800 space-y-2.5">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <div class="flex items-center gap-2">
                <mat-icon class="!text-sm !w-4 !h-4 text-purple-400">verified</mat-icon>
                <span class="text-xs font-bold text-slate-200">هەڵسەنگاندن بەپێی ستانداردە ئەکادیمییەکانی کوردیی سۆرانی:</span>
              </div>
              <span [class]="eval.badgeClass" class="text-xs px-2.5 py-0.5 rounded-full font-bold">
                {{ eval.statusLabel }}
              </span>
            </div>

            <p class="text-xs text-slate-300 leading-relaxed font-serif">
              {{ eval.wordDensityLabel }} {{ eval.subsectionsAdvice }}
            </p>

            <div class="space-y-1">
              <span class="text-[10px] text-slate-400 block">هاوسەنگیی بەشەکان بەپێی نەریتی ئەکادیمی:</span>
              <div class="h-2 w-full bg-slate-900 rounded-full overflow-hidden flex">
                <div class="h-full bg-blue-500" style="width: 15%" title="پێشەکی و چوارچێوە: ١٥٪"></div>
                <div class="h-full bg-purple-500" style="width: 25%" title="چەمکسازی و تیۆری: ٢٥٪"></div>
                <div class="h-full bg-indigo-500" style="width: 20%" title="میتۆدۆلۆژیا: ٢٠٪"></div>
                <div class="h-full bg-emerald-500" style="width: 30%" title="شیکاری و دۆزینەوە: ٣٠٪"></div>
                <div class="h-full bg-amber-500" style="width: 10%" title="ئەنجام و ڕاسپاردە: ١٠٪"></div>
              </div>
              <div class="flex justify-between text-[9px] text-slate-500 pt-0.5">
                <span>پێشەکی (١٥٪)</span>
                <span>تیۆری (٢٥٪)</span>
                <span>مێتۆد (٢٠٪)</span>
                <span>شیکاری (٣٠٪)</span>
                <span>ئەنجام (١٠٪)</span>
              </div>
            </div>
          </div>
        }

        <div class="flex items-center justify-between pt-2 border-t border-slate-800">
          <span class="text-xs text-slate-400">
            بە پەسەندکردن، تەواوی بەشەکان بەپێی ئەم ئەندازەیە بۆ پەنجەرەی دووەم ڕێکدەخرێن.
          </span>

          <button
            type="button"
            (click)="applyDesignedOutline.emit()"
            class="px-4 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-md">
            <mat-icon class="!text-sm !w-4 !h-4">done_all</mat-icon>
            <span>جێبەجێکردن و ڕێکخستنی پێڕست لە نووسیندا</span>
          </button>
        </div>
      </div>
    }

    @if (mode() === 'pipeline') {
      <div class="space-y-4">
        <div class="bg-slate-950 p-4 rounded-xl border border-indigo-900/40 space-y-3">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2">
            <span class="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
              <mat-icon class="!text-sm">architecture</mat-icon>
              بۆریی نووسینی فرەقۆناغی (Long SubSection Multi-Pass Pipeline)
            </span>
            <span class="text-[10px] px-2 py-0.5 rounded font-mono bg-indigo-950 text-indigo-200 border border-indigo-800">
              ٤،٢٠٠ وشە / لق بە ٣ قۆناغی ١،٤٠٠ وشەیی
            </span>
          </div>

          <p class="text-xs text-slate-300 leading-relaxed font-serif">
            ئەم بزوێنەرە تایبەتە بە نووسینی قووڵی ئەکادیمی؛ ڕێگری دەکات لە کورتکردنەوەی قەبارەی لقەکان بەوەی هەر لقێکی ٤،٢٠٠ وشەیی
            دەبەستێتەوە بە ٣ قۆناغی چڕی ١،٤٠٠ وشەیی، بە پاراستنی گرێدانی مەعریفی لەگەڵ لقی پێشوو، بەکارهێنانی ڕەنووسی کوردی بۆ پەراوێزەکان،
            سڕینەوەی سەرچاوەی دووبارە بە (سەرچاوەی پێشوو)، و داڕشتنی کۆتایی بیبلۆگرافیا بەپێی چوار زمانی سەرەکی.
          </p>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1">
            <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800">
              <span class="text-[10px] text-slate-400 block font-bold">لقی یەکەم (١.١.١):</span>
              <span class="text-slate-200 font-serif font-bold">چەمکی جینۆلۆژیا لای فۆکۆ و ژانرناسی</span>
              <span class="text-[10px] text-indigo-400 block mt-1 font-mono">٤،٢٠٠ وشە (٣ قۆناغ)</span>
            </div>
            <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800">
              <span class="text-[10px] text-slate-400 block font-bold">گرێدانی زنجیرەیی بە لقی دووەم (١.١.٢):</span>
              <span class="text-slate-200 font-serif font-bold">تیۆریی ژانرە ئەدەبییەکان (باختین، تۆدۆرۆڤ)</span>
              <span class="text-[10px] text-indigo-400 block mt-1 font-mono">بەستنەوە بە دواپەرەگرافی ١.١.١</span>
            </div>
            <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800">
              <span class="text-[10px] text-slate-400 block font-bold">بەڕێوەبەری سەرچاوەکان:</span>
              <span class="text-slate-200 font-serif font-bold">AcademicCitationManager</span>
              <span class="text-[10px] text-emerald-400 block mt-1">پەراوێزی کوردی + بیبلۆگرافیای فرەزمان</span>
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-slate-800 flex-wrap gap-2">
            <span class="text-[11px] text-slate-400">
              تێکڕای تێز: پەرەسەندنی مێژوویی و گێڕانەوەیی ژانری سەفەرنامە لە ئەدەبی کوردیدا (خوێندنەوەیەکی جینۆلۆژی)
            </span>

            <button
              type="button"
              (click)="runPipeline.emit()"
              [disabled]="isPipelineRunning()"
              class="px-5 py-2.5 bg-gradient-to-r from-purple-600 via-indigo-600 to-violet-700 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-lg disabled:opacity-50">
              @if (isPipelineRunning()) {
                <mat-icon class="animate-spin !text-sm">sync</mat-icon>
                <span>خەریکی نووسینی فرەقۆناغی لقەکانە...</span>
              } @else {
                <mat-icon class="!text-sm text-purple-200">play_arrow</mat-icon>
                <span>جێبەجێکردنی بۆریی نووسین (Run Thesis Writing Pipeline)</span>
              }
            </button>
          </div>
        </div>

        @if (pipelineResult(); as res) {
          <div class="space-y-4">
            <div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2">
              <div class="flex items-center justify-between border-b border-slate-800 pb-2">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded bg-purple-950 text-purple-300 font-mono text-[10px] font-bold border border-purple-800">لقی ١.١.١</span>
                  <h4 class="text-xs font-bold text-white font-serif">چەمکی جینۆلۆژیا لە نێوان ڕەچەڵەکناسیی فۆکۆ و ژانرناسیی ئەدەبیدا</h4>
                </div>
                <span class="text-xs font-mono text-emerald-400">{{ res.subSection1.totalWords }} وشە ({{ res.subSection1.passesCount }} قۆناغ)</span>
              </div>
              <div class="bg-slate-900/90 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-60 overflow-y-auto whitespace-pre-line">
                {{ res.subSection1.fullMarkdown }}
              </div>
              @if (res.subSection1.footnotes.length > 0) {
                <div class="text-[11px] text-slate-400 pt-1 flex items-center gap-2 flex-wrap">
                  <span class="text-indigo-400 font-bold">پەراوێزەکان:</span>
                  @for (fn of res.subSection1.footnotes; track fn) {
                    <span class="bg-slate-900 px-2 py-0.5 rounded text-[10px] text-slate-300 border border-slate-800">{{ fn }}</span>
                  }
                </div>
              }
            </div>

            <div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2">
              <div class="flex items-center justify-between border-b border-slate-800 pb-2">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 font-mono text-[10px] font-bold border border-indigo-800">لقی ١.١.٢</span>
                  <h4 class="text-xs font-bold text-white font-serif">تیۆریی ژانرە ئەدەبییەکان لای باختین، تۆدۆرۆڤ و شێفەر</h4>
                </div>
                <span class="text-xs font-mono text-emerald-400">{{ res.subSection2.totalWords }} وشە ({{ res.subSection2.passesCount }} قۆناغ)</span>
              </div>
              <div class="bg-slate-900/90 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-60 overflow-y-auto whitespace-pre-line">
                {{ res.subSection2.fullMarkdown }}
              </div>
              @if (res.subSection2.footnotes.length > 0) {
                <div class="text-[11px] text-slate-400 pt-1 flex items-center gap-2 flex-wrap">
                  <span class="text-indigo-400 font-bold">پەراوێزەکان:</span>
                  @for (fn of res.subSection2.footnotes; track fn) {
                    <span class="bg-slate-900 px-2 py-0.5 rounded text-[10px] text-slate-300 border border-slate-800">{{ fn }}</span>
                  }
                </div>
              }
            </div>

            <div class="bg-slate-950 p-4 rounded-xl border border-purple-900/40 space-y-2">
              <div class="flex items-center justify-between border-b border-slate-800 pb-2">
                <h4 class="text-xs font-bold text-purple-300 font-serif flex items-center gap-1.5">
                  <mat-icon class="!text-sm">menu_book</mat-icon>
                  بیبلۆگرافیای کۆتایی تێزەکە (پۆلێنکراو بەپێی زمان و ئەلفوبێ بەبێ دووبارەبوونەوە)
                </h4>
              </div>
              <div class="bg-slate-900/90 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-60 overflow-y-auto whitespace-pre-line">
                {{ res.finalBibliography }}
              </div>
            </div>
          </div>
        }
      </div>
    }
  `
})
export class OutlineDensityPipelinePanelComponent {
  mode = input.required<'density' | 'pipeline'>();
  targetPages = input.required<number>();
  wordsPerPage = input.required<number>();
  subtopicsPerChapter = input.required<number>();
  totalWordsBudget = input.required<number>();
  majorChaptersCount = input.required<number>();
  totalSubstantiveUnits = input.required<number>();
  wordsPerSubsection = input.required<number>();
  evaluation = input.required<KurdishStandardEvaluation>();
  isPipelineRunning = input<boolean>(false);
  pipelineResult = input<any>(null);

  targetPagesChange = output<number>();
  wordsPerPageChange = output<number>();
  subtopicsPerChapterChange = output<number>();
  applyPreset = output<'thesis' | 'book' | 'monograph'>();
  applyDesignedOutline = output<void>();
  runPipeline = output<void>();

  onPagesInput(event: Event): void {
    this.targetPagesChange.emit(Number((event.target as HTMLInputElement).value) || 10);
  }
  onWordsPerPageInput(event: Event): void {
    this.wordsPerPageChange.emit(Number((event.target as HTMLInputElement).value) || 200);
  }
  onSubtopicsInput(event: Event): void {
    this.subtopicsPerChapterChange.emit(Number((event.target as HTMLInputElement).value) || 2);
  }
}
