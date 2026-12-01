import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-outline-pipeline-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="bg-slate-950 p-4 rounded-xl border border-indigo-900/40 space-y-3">
        <div class="flex items-center justify-between border-b border-slate-800 pb-2">
          <span class="text-xs font-bold text-indigo-300 flex items-center gap-1.5"><mat-icon class="!text-sm">architecture</mat-icon>بۆریی نووسینی فرەقۆناغی (Long SubSection Multi-Pass Pipeline)</span>
          <span class="text-[10px] px-2 py-0.5 rounded font-mono bg-indigo-950 text-indigo-200 border border-indigo-800">٤،٢٠٠ وشە / لق بە ٣ قۆناغی ١،٤٠٠ وشەیی</span>
        </div>
        <p class="text-xs text-slate-300 leading-relaxed font-serif">
          ئەم بزوێنەرە تایبەتە بە نووسینی قووڵی ئەکادیمی؛ ڕێگری دەکات لە کورتکردنەوەی قەبارەی لقەکان بەوەی هەر لقێکی ٤،٢٠٠ وشەیی
          دەبەستێتەوە بە ٣ قۆناغی چڕی ١،٤٠٠ وشەیی، بە پاراستنی گرێدانی مەعریفی لەگەڵ لقی پێشوو و داڕشتنی بیبلۆگرافیای چوارزمانی.
        </p>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pt-1">
          <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800"><span class="text-[10px] text-slate-400 block font-bold">لقی یەکەم (١.١.١):</span><span class="text-slate-200 font-serif font-bold">چەمکی جینۆلۆژیا لای فۆکۆ و ژانرناسی</span><span class="text-[10px] text-indigo-400 block mt-1 font-mono">٤،٢٠٠ وشە (٣ قۆناغ)</span></div>
          <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800"><span class="text-[10px] text-slate-400 block font-bold">گرێدانی زنجیرەیی بە لقی دووەم (١.١.٢):</span><span class="text-slate-200 font-serif font-bold">تیۆریی ژانرە ئەدەبییەکان (باختین، تۆدۆرۆڤ)</span><span class="text-[10px] text-indigo-400 block mt-1 font-mono">بەستنەوە بە دواپەرەگرافی ١.١.١</span></div>
          <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800"><span class="text-[10px] text-slate-400 block font-bold">بەڕێوەبەری سەرچاوەکان:</span><span class="text-slate-200 font-serif font-bold">AcademicCitationManager</span><span class="text-[10px] text-emerald-400 block mt-1">پەراوێزی کوردی + بیبلۆگرافیای فرەزمان</span></div>
        </div>
        <div class="flex items-center justify-between pt-2 border-t border-slate-800 flex-wrap gap-2">
          <span class="text-[11px] text-slate-400">تێکڕای تێز: پەرەسەندنی مێژوویی و گێڕانەوەیی ژانری سەفەرنامە لە ئەدەبی کوردیدا</span>
          <button type="button" (click)="runPipeline.emit()" [disabled]="isPipelineRunning()"
            class="px-5 py-2.5 bg-gradient-to-r from-purple-600 via-indigo-600 to-violet-700 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-lg disabled:opacity-50">
            @if (isPipelineRunning()) { <mat-icon class="animate-spin !text-sm">sync</mat-icon><span>خەریکی نووسینی فرەقۆناغی لقەکانە...</span> }
            @else { <mat-icon class="!text-sm text-purple-200">play_arrow</mat-icon><span>جێبەجێکردنی بۆریی نووسین (Run Thesis Writing Pipeline)</span> }
          </button>
        </div>
      </div>

      @if (pipelineResult(); as res) {
        <div class="space-y-4">
          <div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2">
              <div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded bg-purple-950 text-purple-300 font-mono text-[10px] font-bold border border-purple-800">لقی ١.١.١</span><h4 class="text-xs font-bold text-white font-serif">چەمکی جینۆلۆژیا لە نێوان ڕەچەڵەکناسیی فۆکۆ و ژانرناسیی ئەدەبیدا</h4></div>
              <span class="text-xs font-mono text-emerald-400">{{ res.subSection1.totalWords }} وشە ({{ res.subSection1.passesCount }} قۆناغ)</span>
            </div>
            <div class="bg-slate-900/90 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-60 overflow-y-auto whitespace-pre-line">{{ res.subSection1.fullMarkdown }}</div>
          </div>
          <div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-2">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2">
              <div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 font-mono text-[10px] font-bold border border-indigo-800">لقی ١.١.٢</span><h4 class="text-xs font-bold text-white font-serif">تیۆریی ژانرە ئەدەبییەکان لای باختین، تۆدۆرۆڤ و شێفەر</h4></div>
              <span class="text-xs font-mono text-emerald-400">{{ res.subSection2.totalWords }} وشە ({{ res.subSection2.passesCount }} قۆناغ)</span>
            </div>
            <div class="bg-slate-900/90 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-60 overflow-y-auto whitespace-pre-line">{{ res.subSection2.fullMarkdown }}</div>
          </div>
          <div class="bg-slate-950 p-4 rounded-xl border border-purple-900/40 space-y-2">
            <div class="flex items-center justify-between border-b border-slate-800 pb-2"><h4 class="text-xs font-bold text-purple-300 font-serif flex items-center gap-1.5"><mat-icon class="!text-sm">menu_book</mat-icon>بیبلۆگرافیای کۆتایی تێزەکە</h4></div>
            <div class="bg-slate-900/90 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-60 overflow-y-auto whitespace-pre-line">{{ res.finalBibliography }}</div>
          </div>
        </div>
      }
    </div>
  `
})
export class OutlinePipelinePanelComponent {
  readonly isPipelineRunning = input<boolean>(false);
  readonly pipelineResult = input<any>(null);
  readonly runPipeline = output<void>();
}
