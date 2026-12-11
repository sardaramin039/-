import { Component, ChangeDetectionStrategy, input, output, signal, computed, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { SourceRagPipelineService } from '../services/source-rag-pipeline.service';
import { computeSideBySideComparison } from '../services/document-comparison.helper';

export interface ComparisonChapterOption {
  id: number;
  title: string;
  content: string;
}

export interface ComparisonAiReport {
  executiveSummary: string;
  stylisticDifferences: string[];
  contentDifferences: string[];
  sharedThemes: string[];
  methodologicalComparison: string;
}

@Component({
  selector: 'app-document-comparison-modal',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="بەراوردکردنی دەق و شێوازناسی"
         class="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div class="bg-slate-900 border border-slate-700 rounded-2xl max-w-7xl w-full h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <!-- Header -->
        <div class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800 bg-slate-950/70">
          <div class="flex items-center gap-2.5 min-w-0">
            <mat-icon class="text-purple-400 shrink-0">compare_arrows</mat-icon>
            <h3 class="text-sm sm:text-base font-bold text-slate-100 truncate">
              بەراوردکاری شێوازناسی و ناوەڕۆکی بەڵگەنامە زانستییەکان (Side-by-Side)
            </h3>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" (click)="swapDocuments()" aria-label="گۆڕینەوەی لایەنی چەپ و ڕاست"
                    class="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap">
              <mat-icon class="text-sm">swap_horiz</mat-icon><span>ئاڵوگۆڕ</span>
            </button>
            <button type="button" (click)="syncWorkspace()" aria-label="هاوکاتکردن لەگەڵ نووسین"
                    class="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap">
              <mat-icon class="text-sm">sync</mat-icon><span>ناردن بۆ نووسین</span>
            </button>
            <button type="button" (click)="closeModal.emit()" aria-label="داخستنی بەراوردکار"
                    class="min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap">
              <mat-icon class="text-sm">close</mat-icon><span>داخستن</span>
            </button>
          </div>
        </div>

        <!-- Document Input Bar -->
        <div class="grid grid-cols-1 lg:grid-cols-2 border-b border-slate-800 bg-slate-950/40 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-800">
          <!-- Doc 1 -->
          <div class="p-3 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-xs font-bold text-emerald-300 shrink-0">١. بەڵگەنامەی یەکەم:</span>
                <span class="text-xs text-slate-300 truncate">{{ doc1Name() || 'دەقی ڕاستەوخۆ' }}</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                @if (writtenChapters().length > 0) {
                  <select aria-label="بارکردنی بەش بۆ بەڵگەنامەی یەکەم" (change)="loadChapter(1, $event)"
                          class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-200 max-w-[140px]">
                    <option value="">لە بەشەکانەوە...</option>
                    @for (ch of writtenChapters(); track ch.id) {
                      <option [value]="ch.id">{{ ch.title }}</option>
                    }
                  </select>
                }
                <label class="cursor-pointer px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-purple-700 border border-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap">
                  <mat-icon class="text-sm">upload_file</mat-icon><span>Word/PDF/TXT</span>
                  <input type="file" accept=".docx,.pdf,.txt,.md" (change)="uploadFile(1, $event)" class="hidden" />
                </label>
              </div>
            </div>
            <textarea rows="3" [value]="doc1Text()" (input)="doc1Text.set(readText($event))"
                      placeholder="دەقی بەڵگەنامەی یەکەم لێرە دابنێ یان فایلی Word / PDF باربکە..."
                      class="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none text-xs text-slate-100 leading-6"></textarea>
          </div>

          <!-- Doc 2 -->
          <div class="p-3 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-xs font-bold text-sky-300 shrink-0">٢. بەڵگەنامەی دووەم:</span>
                <span class="text-xs text-slate-300 truncate">{{ doc2Name() || 'دەقی ڕاستەوخۆ' }}</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                @if (writtenChapters().length > 0) {
                  <select aria-label="بارکردنی بەش بۆ بەڵگەنامەی دووەم" (change)="loadChapter(2, $event)"
                          class="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-200 max-w-[140px]">
                    <option value="">لە بەشەکانەوە...</option>
                    @for (ch of writtenChapters(); track ch.id) {
                      <option [value]="ch.id">{{ ch.title }}</option>
                    }
                  </select>
                }
                <label class="cursor-pointer px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-purple-700 border border-slate-700 text-slate-100 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap">
                  <mat-icon class="text-sm">upload_file</mat-icon><span>Word/PDF/TXT</span>
                  <input type="file" accept=".docx,.pdf,.txt,.md" (change)="uploadFile(2, $event)" class="hidden" />
                </label>
              </div>
            </div>
            <textarea rows="3" [value]="doc2Text()" (input)="doc2Text.set(readText($event))"
                      placeholder="دەقی بەڵگەنامەی دووەم لێرە دابنێ یان فایلی Word / PDF باربکە..."
                      class="w-full p-2.5 rounded-lg bg-slate-950 border border-slate-800 focus:border-sky-500 focus:outline-none text-xs text-slate-100 leading-6"></textarea>
          </div>
        </div>

        <!-- Tabs, Focus Axis & Summary Strip -->
        <div class="px-4 py-2.5 border-b border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-1 p-1 bg-slate-950 rounded-lg border border-slate-800">
            <button type="button" (click)="activeTab.set('diff')"
                    class="px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap"
                    [class.bg-purple-700]="activeTab() === 'diff'" [class.text-white]="activeTab() === 'diff'"
                    [class.text-slate-400]="activeTab() !== 'diff'">دەق بەرامبەر دەق</button>
            <button type="button" (click)="activeTab.set('stylistic')"
                    class="px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap"
                    [class.bg-purple-700]="activeTab() === 'stylistic'" [class.text-white]="activeTab() === 'stylistic'"
                    [class.text-slate-400]="activeTab() !== 'stylistic'">پێوەرە شێوازناسییەکان</button>
            <button type="button" (click)="activeTab.set('ai')"
                    class="px-3 py-1.5 rounded-md text-xs font-bold transition-colors whitespace-nowrap"
                    [class.bg-purple-700]="activeTab() === 'ai'" [class.text-white]="activeTab() === 'ai'"
                    [class.text-slate-400]="activeTab() !== 'ai'">شیکاریی Gemini</button>
          </div>

          <div class="flex flex-wrap items-center gap-3 text-xs text-slate-300 tabular-nums">
            <span>هاوبەشی وشەیی: <strong class="text-emerald-300">{{ comparison().jaccardSimilarityPercent }}%</strong></span>
            <span>·</span>
            <span>هاوبەش: <strong class="text-slate-100">{{ comparison().equalCount }}</strong></span>
            <span>·</span>
            <span>گۆڕدراو: <strong class="text-amber-300">{{ comparison().modifiedCount }}</strong></span>
            <span>·</span>
            <span>لابراو: <strong class="text-rose-300">{{ comparison().removedCount }}</strong></span>
            <span>·</span>
            <span>زیادکراو: <strong class="text-sky-300">{{ comparison().addedCount }}</strong></span>
          </div>

          @if (activeTab() === 'diff') {
            <div class="flex items-center gap-1 p-1 bg-slate-950 rounded-lg border border-slate-800">
              <button type="button" (click)="rowFilter.set('all')"
                      class="px-2.5 py-1 rounded text-[11px] font-bold"
                      [class.bg-slate-800]="rowFilter() === 'all'" [class.text-white]="rowFilter() === 'all'"
                      [class.text-slate-400]="rowFilter() !== 'all'">هەموو</button>
              <button type="button" (click)="rowFilter.set('changed')"
                      class="px-2.5 py-1 rounded text-[11px] font-bold"
                      [class.bg-slate-800]="rowFilter() === 'changed'" [class.text-amber-300]="rowFilter() === 'changed'"
                      [class.text-slate-400]="rowFilter() !== 'changed'">تەنها جیاوازییەکان</button>
              <button type="button" (click)="rowFilter.set('equal')"
                      class="px-2.5 py-1 rounded text-[11px] font-bold"
                      [class.bg-slate-800]="rowFilter() === 'equal'" [class.text-emerald-300]="rowFilter() === 'equal'"
                      [class.text-slate-400]="rowFilter() !== 'equal'">هاوبەشەکان</button>
            </div>
          }
        </div>

        @if (uploadStatus()) {
          <div class="px-4 py-1.5 bg-slate-950 border-b border-slate-800 text-xs text-amber-300">{{ uploadStatus() }}</div>
        }

        <!-- Scrollable Body -->
        <div class="flex-1 overflow-y-auto p-4 bg-slate-950 space-y-4">
          @if (!hasBothTexts()) {
            <div class="py-12 text-center space-y-2 text-slate-400 text-xs">
              <mat-icon class="text-3xl text-slate-500">difference</mat-icon>
              <p class="text-sm font-bold text-slate-200">هەردوو بەڵگەنامەکە دابنێ بۆ بەراوردکاریی تەنیشت‌یەکی</p>
              <p>دەتوانیت فایلی Word / PDF / TXT باربکەیت، یان بەشە نووسراوەکانی کتێبەکەت هەڵبژێریت.</p>
            </div>
          } @else if (activeTab() === 'diff') {
            <div class="border border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-800">
              <div class="grid grid-cols-1 md:grid-cols-2 bg-slate-900/90 text-xs font-bold border-b border-slate-800">
                <div class="px-3.5 py-2 text-emerald-300 border-b md:border-b-0 md:border-l border-slate-800">
                  ١. {{ doc1Name() || 'بەڵگەنامەی یەکەم' }}
                </div>
                <div class="px-3.5 py-2 text-sky-300">
                  ٢. {{ doc2Name() || 'بەڵگەنامەی دووەم' }}
                </div>
              </div>

              @if (filteredRows().length === 0) {
                <div class="p-6 text-center text-xs text-slate-400">هیچ ڕستەیەک لەم فلتەرەدا نەدۆزرایەوە.</div>
              } @else {
                @for (row of filteredRows(); track row.index) {
                  <div class="grid grid-cols-1 md:grid-cols-2 text-xs leading-7"
                       [class.bg-amber-950/15]="row.status === 'modified'"
                       [class.bg-rose-950/15]="row.status === 'removed'"
                       [class.bg-sky-950/15]="row.status === 'added'">
                    <div class="p-3 md:border-l border-slate-800 flex items-start gap-2 min-w-0">
                      <span class="font-mono tabular-nums text-[10px] text-slate-500 pt-1 shrink-0">{{ row.index }}</span>
                      <div class="min-w-0 break-words">
                        @if (row.leftTokens.length === 0) {
                          <span class="text-slate-600 italic">—</span>
                        } @else {
                          @for (tok of row.leftTokens; track $index) {
                            <span [class.bg-rose-500/25]="tok.kind === 'removed'"
                                  [class.text-rose-200]="tok.kind === 'removed'"
                                  [class.line-through]="tok.kind === 'removed'"
                                  [class.px-1]="tok.kind === 'removed'"
                                  [class.rounded]="tok.kind === 'removed'">{{ tok.text }}</span>{{ ' ' }}
                          }
                        }
                      </div>
                    </div>
                    <div class="p-3 flex items-start gap-2 min-w-0">
                      <span class="font-mono tabular-nums text-[10px] text-slate-500 pt-1 shrink-0">{{ row.index }}</span>
                      <div class="min-w-0 break-words">
                        @if (row.rightTokens.length === 0) {
                          <span class="text-slate-600 italic">—</span>
                        } @else {
                          @for (tok of row.rightTokens; track $index) {
                            <span [class.bg-emerald-500/25]="tok.kind === 'added'"
                                  [class.text-emerald-200]="tok.kind === 'added'"
                                  [class.px-1]="tok.kind === 'added'"
                                  [class.rounded]="tok.kind === 'added'">{{ tok.text }}</span>{{ ' ' }}
                          }
                        }
                      </div>
                    </div>
                  </div>
                }
              }
            </div>
          } @else if (activeTab() === 'stylistic') {
            <div class="border border-slate-800 rounded-xl overflow-hidden">
              <table class="w-full text-xs text-right tabular-nums">
                <thead class="bg-slate-900 text-slate-300 border-b border-slate-800">
                  <tr>
                    <th class="p-3 font-bold">پێوەری شێوازناسی و پێکهاتە</th>
                    <th class="p-3 font-bold text-emerald-300">{{ doc1Name() || 'بەڵگەنامەی یەکەم' }}</th>
                    <th class="p-3 font-bold text-sky-300">{{ doc2Name() || 'بەڵگەنامەی دووەم' }}</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-800 bg-slate-950 text-slate-200">
                  <tr><td class="p-3">کۆی ژمارەی وشەکان</td><td class="p-3 font-mono">{{ comparison().leftMetrics.wordCount }}</td><td class="p-3 font-mono">{{ comparison().rightMetrics.wordCount }}</td></tr>
                  <tr><td class="p-3">ژمارەی ڕستەکان</td><td class="p-3 font-mono">{{ comparison().leftMetrics.sentenceCount }}</td><td class="p-3 font-mono">{{ comparison().rightMetrics.sentenceCount }}</td></tr>
                  <tr><td class="p-3">تێکڕای درێژیی ڕستە (وشە)</td><td class="p-3 font-mono">{{ comparison().leftMetrics.avgSentenceWords }}</td><td class="p-3 font-mono">{{ comparison().rightMetrics.avgSentenceWords }}</td></tr>
                  <tr><td class="p-3">وشە بێهاوتاکان</td><td class="p-3 font-mono">{{ comparison().leftMetrics.uniqueWordCount }}</td><td class="p-3 font-mono">{{ comparison().rightMetrics.uniqueWordCount }}</td></tr>
                  <tr><td class="p-3">دەوڵەمەندیی وشەیی (Lexical Diversity)</td><td class="p-3 font-mono">{{ comparison().leftMetrics.lexicalDiversityPercent }}%</td><td class="p-3 font-mono">{{ comparison().rightMetrics.lexicalDiversityPercent }}%</td></tr>
                  <tr><td class="p-3">ئاماژەی پەراوێز و سەرچاوە</td><td class="p-3 font-mono">{{ comparison().leftMetrics.citationMarkerCount }}</td><td class="p-3 font-mono">{{ comparison().rightMetrics.citationMarkerCount }}</td></tr>
                  <tr><td class="p-3">وتە و دەقی وەرگیراو («...»)</td><td class="p-3 font-mono">{{ comparison().leftMetrics.quoteCount }}</td><td class="p-3 font-mono">{{ comparison().rightMetrics.quoteCount }}</td></tr>
                </tbody>
              </table>
            </div>
          } @else {
            <div class="space-y-4">
              <div class="flex flex-wrap items-center gap-2">
                <input type="text" [value]="focusAxis()" (input)="focusAxis.set(readText($event))"
                       placeholder="تەوەری داواکراوی بەراوردکاری (بۆ نموونە: شێوازی زمان، میتۆدۆلۆژیا، بەڵگەهێنانەوە)..."
                       class="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-100" />
                <button type="button" (click)="runAiComparison()" [disabled]="isAnalyzingAi()"
                        class="min-h-[38px] px-4 py-2 rounded-lg bg-purple-700 hover:bg-purple-600 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap">
                  <mat-icon class="text-sm">{{ isAnalyzingAi() ? 'hourglass_top' : 'analytics' }}</mat-icon>
                  <span>{{ isAnalyzingAi() ? 'خەریکی شیکاریی Gemini...' : 'شیکاریی ورد بە Gemini' }}</span>
                </button>
              </div>

              @if (aiError()) {
                <div class="p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">{{ aiError() }}</div>
              }

              @if (aiReport(); as rep) {
                <div class="space-y-4 text-xs leading-7 text-slate-200 border border-slate-800 rounded-xl p-4 bg-slate-900/60">
                  <div>
                    <h4 class="text-sm font-bold text-amber-300 mb-1">پوختەی بەراوردکاری</h4>
                    <p>{{ rep.executiveSummary }}</p>
                  </div>
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800">
                    <div>
                      <h5 class="font-bold text-purple-300 mb-1.5">جیاوازییە شێوازناسییەکان</h5>
                      <ul class="list-disc pr-5 space-y-1">
                        @for (item of rep.stylisticDifferences; track $index) { <li>{{ item }}</li> }
                      </ul>
                    </div>
                    <div>
                      <h5 class="font-bold text-sky-300 mb-1.5">جیاوازییەکانی ناوەڕۆک و بەڵگە</h5>
                      <ul class="list-disc pr-5 space-y-1">
                        @for (item of rep.contentDifferences; track $index) { <li>{{ item }}</li> }
                      </ul>
                    </div>
                  </div>
                  <div class="pt-2 border-t border-slate-800 space-y-2">
                    <h5 class="font-bold text-emerald-300">خاڵە هاوبەشەکان</h5>
                    <ul class="list-disc pr-5 space-y-1">
                      @for (item of rep.sharedThemes; track $index) { <li>{{ item }}</li> }
                    </ul>
                    <h5 class="font-bold text-amber-200 pt-2">بەراوردی میتۆدۆلۆژیا</h5>
                    <p>{{ rep.methodologicalComparison }}</p>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      </div>
    </div>
  `
})
export class DocumentComparisonModalComponent implements OnInit {
  private readonly sourceRag = inject(SourceRagPipelineService);

  parts = input<ComparisonChapterOption[]>([]);
  initialDoc1Name = input<string>('');
  initialDoc1Text = input<string>('');
  initialDoc2Name = input<string>('');
  initialDoc2Text = input<string>('');
  initialAxis = input<string>('');

  syncedToWorkspace = output<{ doc1Name: string; doc1Text: string; doc2Name: string; doc2Text: string; axis: string }>();
  closeModal = output<void>();

  doc1Name = signal<string>('');
  doc1Text = signal<string>('');
  doc2Name = signal<string>('');
  doc2Text = signal<string>('');
  focusAxis = signal<string>('');
  activeTab = signal<'diff' | 'stylistic' | 'ai'>('diff');
  rowFilter = signal<'all' | 'changed' | 'equal'>('all');
  uploadStatus = signal<string>('');
  isAnalyzingAi = signal<boolean>(false);
  aiError = signal<string>('');
  aiReport = signal<ComparisonAiReport | null>(null);

  writtenChapters = computed(() => this.parts().filter((p) => (p.content || '').trim().length > 0));
  hasBothTexts = computed(() => this.doc1Text().trim().length > 0 && this.doc2Text().trim().length > 0);
  comparison = computed(() => computeSideBySideComparison(this.doc1Text(), this.doc2Text()));
  filteredRows = computed(() => {
    const filter = this.rowFilter();
    const rows = this.comparison().rows;
    if (filter === 'changed') return rows.filter((r) => r.status !== 'equal');
    if (filter === 'equal') return rows.filter((r) => r.status === 'equal');
    return rows;
  });

  ngOnInit(): void {
    this.doc1Name.set(this.initialDoc1Name());
    this.doc1Text.set(this.initialDoc1Text());
    this.doc2Name.set(this.initialDoc2Name());
    this.doc2Text.set(this.initialDoc2Text());
    this.focusAxis.set(this.initialAxis());
  }

  readText(event: Event): string {
    return (event.target as HTMLTextAreaElement | HTMLInputElement | null)?.value || '';
  }

  swapDocuments(): void {
    const n1 = this.doc1Name();
    const t1 = this.doc1Text();
    this.doc1Name.set(this.doc2Name());
    this.doc1Text.set(this.doc2Text());
    this.doc2Name.set(n1);
    this.doc2Text.set(t1);
    this.aiReport.set(null);
  }

  syncWorkspace(): void {
    this.syncedToWorkspace.emit({
      doc1Name: this.doc1Name(),
      doc1Text: this.doc1Text(),
      doc2Name: this.doc2Name(),
      doc2Text: this.doc2Text(),
      axis: this.focusAxis()
    });
    this.uploadStatus.set('دەقی هەردوو بەڵگەنامە و تەوەرەکە نێردرا بۆ بەشی نووسین.');
  }

  loadChapter(slot: 1 | 2, event: Event): void {
    const id = Number((event.target as HTMLSelectElement | null)?.value || 0);
    const chapter = this.writtenChapters().find((p) => p.id === id);
    if (!chapter) return;
    if (slot === 1) {
      this.doc1Name.set(chapter.title);
      this.doc1Text.set(chapter.content);
    } else {
      this.doc2Name.set(chapter.title);
      this.doc2Text.set(chapter.content);
    }
    this.aiReport.set(null);
  }

  async uploadFile(slot: 1 | 2, event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    if (!file) return;
    this.uploadStatus.set(`خەریکی خوێندنەوەی "${file.name}"...`);
    try {
      const text = await this.sourceRag.extractText(file);
      if (slot === 1) {
        this.doc1Name.set(file.name);
        this.doc1Text.set(text);
      } else {
        this.doc2Name.set(file.name);
        this.doc2Text.set(text);
      }
      this.aiReport.set(null);
      this.uploadStatus.set(`"${file.name}" بە سەرکەوتوویی خوێنرایەوە.`);
    } catch (err: unknown) {
      this.uploadStatus.set(err instanceof Error ? err.message : 'هەڵە لە خوێندنەوەی فایل.');
    } finally {
      inputEl.value = '';
    }
  }

  async runAiComparison(): Promise<void> {
    if (!this.hasBothTexts()) return;
    this.isAnalyzingAi.set(true);
    this.aiError.set('');
    try {
      const res = await fetch('/api/gemini/compare-documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doc1Name: this.doc1Name() || 'بەڵگەنامەی یەکەم',
          doc1Text: this.doc1Text(),
          doc2Name: this.doc2Name() || 'بەڵگەنامەی دووەم',
          doc2Text: this.doc2Text(),
          focusAxis: this.focusAxis()
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        analysis?: ComparisonAiReport;
        error?: string;
      };
      if (!res.ok || !data.success || !data.analysis) {
        throw new Error(data.error || `سێرڤەر بە کۆدی ${res.status} وەڵامی دایەوە.`);
      }
      this.aiReport.set(data.analysis);
    } catch (err: unknown) {
      this.aiError.set(err instanceof Error ? err.message : 'شیکاریی Gemini سەرکەوتوو نەبوو.');
    } finally {
      this.isAnalyzingAi.set(false);
    }
  }
}
