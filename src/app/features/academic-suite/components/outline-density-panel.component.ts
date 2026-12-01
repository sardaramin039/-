import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { KurdishStandardEvaluation } from '../outline-designer.helpers';

@Component({
  selector: 'app-outline-density-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
        <button type="button" (click)="applyPreset.emit('thesis')" class="px-2.5 py-1 text-xs rounded-lg transition cursor-pointer text-slate-300 hover:text-white hover:bg-slate-800">نامەی ماستەر/دکتۆرا</button>
        <button type="button" (click)="applyPreset.emit('book')" class="px-2.5 py-1 text-xs rounded-lg transition cursor-pointer text-slate-300 hover:text-white hover:bg-slate-800">کتێبی زانستی B5</button>
        <button type="button" (click)="applyPreset.emit('monograph')" class="px-2.5 py-1 text-xs rounded-lg transition cursor-pointer text-slate-300 hover:text-white hover:bg-slate-800">مۆنۆگرافی چڕ</button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-950 p-3.5 rounded-xl border border-slate-800">
        <div class="space-y-1.5">
          <label class="block text-xs font-bold text-slate-300 flex items-center justify-between"><span>ژمارەی لاپەڕەی کتێب:</span><span class="text-purple-400 font-mono text-sm">{{ targetPages() }} لاپەڕە</span></label>
          <input type="range" min="10" max="300" step="5" [value]="targetPages()" (input)="onPagesInput($event)" class="w-full accent-purple-500 cursor-pointer" />
          <div class="flex justify-between text-[10px] text-slate-500 font-mono"><span>١٠ لاپەڕە</span><span>١٥٠ لاپەڕە</span><span>٣٠٠ لاپەڕە</span></div>
        </div>
        <div class="space-y-1.5">
          <label class="block text-xs font-bold text-slate-300 flex items-center justify-between"><span>ڕێژەی وشە لە لاپەڕەیەکدا:</span><span class="text-indigo-400 font-mono text-sm">{{ wordsPerPage() }} وشە</span></label>
          <input type="range" min="200" max="500" step="25" [value]="wordsPerPage()" (input)="onWordsPerPageInput($event)" class="w-full accent-indigo-500 cursor-pointer" />
          <div class="flex justify-between text-[10px] text-slate-500 font-mono"><span>٢٠٠ (فراوان)</span><span>٣٥٠ (ستاندارد)</span><span>٥٠٠ (چڕ)</span></div>
        </div>
        <div class="space-y-1.5">
          <label class="block text-xs font-bold text-slate-300 flex items-center justify-between"><span>چڕیی ژێر-بەشەکان:</span><span class="text-violet-400 font-mono text-sm">{{ subtopicsPerChapter() }} تەوەر لە فەسلێکدا</span></label>
          <input type="range" min="2" max="6" step="1" [value]="subtopicsPerChapter()" (input)="onSubtopicsInput($event)" class="w-full accent-violet-500 cursor-pointer" />
          <div class="flex justify-between text-[10px] text-slate-500 font-mono"><span>٢ (سادە)</span><span>٤ (هاوسەنگ)</span><span>٦ (تەواو چڕ)</span></div>
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center"><span class="text-[10px] text-slate-400 block">کۆی وشەی کتێبەکە</span><span class="text-lg font-bold font-mono text-purple-300">{{ totalWordsBudget() }}</span><span class="text-[10px] text-slate-500 block">وشەی خەمڵێنراو</span></div>
        <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center"><span class="text-[10px] text-slate-400 block">ژمارەی فەسلە سەرەکییەکان</span><span class="text-lg font-bold font-mono text-indigo-300">{{ majorChaptersCount() }}</span><span class="text-[10px] text-slate-500 block">فەسڵی سەرەکی</span></div>
        <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center"><span class="text-[10px] text-slate-400 block">کۆی تەوەر و ژێر-بەشەکان</span><span class="text-lg font-bold font-mono text-violet-300">{{ totalSubstantiveUnits() }}</span><span class="text-[10px] text-slate-500 block">تەوەری سەربەخۆ</span></div>
        <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 text-center"><span class="text-[10px] text-slate-400 block">قەبارەی هەر تەوەرێک</span><span class="text-lg font-bold font-mono text-emerald-300">{{ wordsPerSubsection() }}</span><span class="text-[10px] text-slate-500 block">وشە لە یەک وەڵامدا</span></div>
      </div>

      @if (evaluation(); as eval) {
        <div class="p-3.5 bg-slate-950/90 rounded-xl border border-slate-800 space-y-2.5">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div class="flex items-center gap-2"><mat-icon class="!text-sm !w-4 !h-4 text-purple-400">verified</mat-icon><span class="text-xs font-bold text-slate-200">هەڵسەنگاندن بەپێی ستانداردە ئەکادیمییەکانی کوردیی سۆرانی:</span></div>
            <span [class]="eval.badgeClass" class="text-xs px-2.5 py-0.5 rounded-full font-bold">{{ eval.statusLabel }}</span>
          </div>
          <p class="text-xs text-slate-300 leading-relaxed font-serif">{{ eval.wordDensityLabel }} {{ eval.subsectionsAdvice }}</p>
          <div class="space-y-1">
            <span class="text-[10px] text-slate-400 block">هاوسەنگیی بەشەکان بەپێی نەریتی ئەکادیمی:</span>
            <div class="h-2 w-full bg-slate-900 rounded-full overflow-hidden flex">
              <div class="h-full bg-blue-500" style="width: 15%"></div><div class="h-full bg-purple-500" style="width: 25%"></div><div class="h-full bg-indigo-500" style="width: 20%"></div><div class="h-full bg-emerald-500" style="width: 30%"></div><div class="h-full bg-amber-500" style="width: 10%"></div>
            </div>
            <div class="flex justify-between text-[9px] text-slate-500 pt-0.5"><span>پێشەکی (١٥٪)</span><span>تیۆری (٢٥٪)</span><span>مێتۆد (٢٠٪)</span><span>شیکاری (٣٠٪)</span><span>ئەنجام (١٠٪)</span></div>
          </div>
        </div>
      }

      <div class="flex items-center justify-between pt-2 border-t border-slate-800">
        <span class="text-xs text-slate-400">بە پەسەندکردن، تەواوی بەشەکان بەپێی ئەم ئەندازەیە بۆ پەنجەرەی دووەم ڕێکدەخرێن.</span>
        <button type="button" (click)="applyDesignedOutline.emit()" class="px-4 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-md">
          <mat-icon class="!text-sm !w-4 !h-4">done_all</mat-icon><span>جێبەجێکردن و ڕێکخستنی پێڕست لە نووسیندا</span>
        </button>
      </div>
    </div>
  `
})
export class OutlineDensityPanelComponent {
  readonly targetPages = input.required<number>();
  readonly wordsPerPage = input.required<number>();
  readonly subtopicsPerChapter = input.required<number>();
  readonly totalWordsBudget = input.required<number>();
  readonly majorChaptersCount = input.required<number>();
  readonly totalSubstantiveUnits = input.required<number>();
  readonly wordsPerSubsection = input.required<number>();
  readonly evaluation = input.required<KurdishStandardEvaluation>();
  readonly applyPreset = output<'thesis' | 'book' | 'monograph'>();
  readonly targetPagesChange = output<number>();
  readonly wordsPerPageChange = output<number>();
  readonly subtopicsPerChapterChange = output<number>();
  readonly applyDesignedOutline = output<void>();

  onPagesInput(e: Event): void { this.targetPagesChange.emit(Number((e.target as HTMLInputElement).value)); }
  onWordsPerPageInput(e: Event): void { this.wordsPerPageChange.emit(Number((e.target as HTMLInputElement).value)); }
  onSubtopicsInput(e: Event): void { this.subtopicsPerChapterChange.emit(Number((e.target as HTMLInputElement).value)); }
}
