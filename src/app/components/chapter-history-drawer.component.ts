import { Component, ChangeDetectionStrategy, input, output, inject, signal, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ChapterRevisionHistoryService, ChapterRevisionSnapshot } from '../services/chapter-revision-history.service';

@Component({
  selector: 'app-chapter-history-drawer',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="p-3.5 rounded-2xl bg-slate-950/95 border border-indigo-500/40 space-y-3" aria-label="مێژووی وەشانەکانی بەش و گەڕانەوە">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 text-xs font-bold text-indigo-300">
          <span class="material-icons text-base">history</span>
          <span>مێژووی وەشانەکان و گەڕانەوە ({{ snapshots().length }} وەشان)</span>
        </div>
        <button type="button" (click)="saveCurrentManual()"
                class="min-h-[32px] px-3 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer">
          <span class="material-icons text-sm">bookmark_add</span>
          <span>تۆمارکردنی وەشانی ئێستا</span>
        </button>
      </div>

      @if (snapshots().length === 0) {
        <p class="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2">
          هێشتا هیچ وەشانێکی پێشوو بۆ ئەم بەشە تۆمار نەکراوە. پێش هەر دووبارەنووسین، هیومانایز یان چاکسازییەک، سیستەم بە خۆکاری کۆپییەک پاشەکەوت دەکات.
        </p>
      } @else {
        <div class="max-h-44 overflow-y-auto space-y-1.5">
          @for (snap of snapshots(); track snap.id) {
            <div class="p-2.5 rounded-xl border bg-slate-900/80 border-slate-800 space-y-1.5">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="font-bold text-amber-200 truncate">{{ snap.reason }}</span>
                  <span class="text-[10px] font-mono text-slate-400">{{ snap.wordCount }} وشە</span>
                  <span class="text-[10px] text-slate-500">{{ formatDate(snap.timestamp) }}</span>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" (click)="togglePreview(snap)"
                          class="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] font-bold cursor-pointer">
                    {{ previewId() === snap.id ? 'شاردنەوەی بەراورد' : 'بەراورد (Diff)' }}
                  </button>
                  <button type="button" (click)="restoreVersion.emit(snap)"
                          class="px-2.5 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer">
                    گەڕانەوە
                  </button>
                  <button type="button" (click)="removeSnapshot(snap.id)" aria-label="سڕینەوەی وەشان"
                          class="px-1.5 py-0.5 rounded-lg bg-slate-800 hover:bg-rose-700 text-rose-300 text-[10px] cursor-pointer">✕</button>
                </div>
              </div>

              @if (previewId() === snap.id) {
                @let diff = computeDiff(snap);
                <div class="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] space-y-1.5">
                  <div class="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                    <span class="text-slate-300">جیاوازی وشە: {{ diff.wordDelta >= 0 ? ('+' + diff.wordDelta) : diff.wordDelta }}</span>
                    <span class="text-emerald-300">+{{ diff.addedLinesCount }} دێڕی نوێ لە ئێستادا</span>
                    <span class="text-rose-300">-{{ diff.removedLinesCount }} دێڕ لەو وەشانەدا</span>
                  </div>
                  <p class="text-slate-400 line-clamp-3 leading-5">{{ snap.content.slice(0, 240) }}</p>
                </div>
              }
            </div>
          }
        </div>
      }
    </section>
  `
})
export class ChapterHistoryDrawerComponent {
  private readonly historySvc = inject(ChapterRevisionHistoryService);

  projectId = input.required<string>();
  partId = input.required<number>();
  currentContent = input<string>('');
  currentSourcesLedger = input<string | undefined>('');
  refreshToken = input<number>(0);

  restoreVersion = output<ChapterRevisionSnapshot>();

  readonly snapshots = signal<ChapterRevisionSnapshot[]>([]);
  readonly previewId = signal<string | null>(null);

  constructor() {
    effect(() => {
      const pid = this.projectId();
      const part = this.partId();
      void this.refreshToken();
      this.snapshots.set(this.historySvc.listSnapshots(pid, part));
    });
  }

  saveCurrentManual(): void {
    this.historySvc.saveSnapshot(this.projectId(), this.partId(), this.currentContent(), 'تۆمارکردنی دەستی لە دەستکاریکەردا', this.currentSourcesLedger());
    this.snapshots.set(this.historySvc.listSnapshots(this.projectId(), this.partId()));
  }

  removeSnapshot(id: string): void {
    this.snapshots.set(this.historySvc.deleteSnapshot(this.projectId(), this.partId(), id));
    if (this.previewId() === id) this.previewId.set(null);
  }

  togglePreview(snap: ChapterRevisionSnapshot): void {
    this.previewId.set(this.previewId() === snap.id ? null : snap.id);
  }

  computeDiff(snap: ChapterRevisionSnapshot) {
    return this.historySvc.computeDiffSummary(snap.content, this.currentContent());
  }

  formatDate(iso: string): string {
    try { return new Date(iso).toLocaleString('ku-IQ', { hour: '2-digit', minute: '2-digit', month: 'short', day: 'numeric' }); }
    catch { return iso.slice(0, 16); }
  }
}
