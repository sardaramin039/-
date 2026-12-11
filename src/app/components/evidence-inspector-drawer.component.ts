import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { ChapterEvidenceReport } from '../services/evidence-inspector.service';

type EvidenceFilter = 'all' | 'verified-page' | 'source-linked' | 'needs-citation';

@Component({
  selector: 'app-evidence-inspector-drawer',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section dir="rtl" aria-label="پشکنەری سەرچاوە لە تەنیشت دەق"
             class="p-3.5 rounded-2xl bg-slate-950 border border-teal-500/35 space-y-3 text-xs">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div class="space-y-0.5 min-w-0">
          <h4 class="font-bold text-teal-300 flex items-center gap-1.5">
            <span class="material-icons text-sm">manage_search</span>
            <span>پشکنەری سەرچاوە و دەقی وەرگیراو</span>
          </h4>
          <div class="flex items-center gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
            <span>کۆی پەراوێز: {{ report().items.length }}</span>
            <span aria-hidden="true">·</span>
            <span>سەلمێنراو لە فایل: {{ report().verifiedPageCount }}</span>
            <span aria-hidden="true">·</span>
            <span>بێ-ژێدەر: {{ report().missingDefinitionCount }}</span>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-900 border border-slate-800">
          <button type="button" (click)="filter.set('all')"
                  class="px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  [class.bg-teal-700]="filter() === 'all'" [class.text-white]="filter() === 'all'"
                  [class.text-slate-400]="filter() !== 'all'">هەمووی</button>
          <button type="button" (click)="filter.set('verified-page')"
                  class="px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  [class.bg-teal-700]="filter() === 'verified-page'" [class.text-white]="filter() === 'verified-page'"
                  [class.text-slate-400]="filter() !== 'verified-page'">سەلمێنراو</button>
          <button type="button" (click)="filter.set('needs-citation')"
                  class="px-2.5 py-1 rounded-md text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  [class.bg-teal-700]="filter() === 'needs-citation'" [class.text-white]="filter() === 'needs-citation'"
                  [class.text-slate-400]="filter() !== 'needs-citation'">پێویستی بە پشکنین</button>
        </div>
      </div>

      @if (filteredItems().length === 0) {
        <p class="text-slate-400 py-3 text-center">
          {{ report().items.length === 0 ? 'هیچ پەراوێز یان دەقێکی ناو کەوانە لەم بەشەدا نەدۆزرایەوە.' : 'هیچ بڕگەیەک لەم فلتەرەدا نەدۆزرایەوە.' }}
        </p>
      } @else {
        <div class="max-h-64 overflow-y-auto space-y-2 pr-0.5">
          @for (item of filteredItems(); track item.id) {
            <div class="p-3 rounded-xl bg-slate-900 border space-y-1.5"
                 [class.border-emerald-500/40]="item.tier === 'verified-page'"
                 [class.border-slate-800]="item.tier === 'source-linked'"
                 [class.border-amber-500/45]="item.tier === 'needs-citation'">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div class="font-bold text-slate-100 font-mono tabular-nums">
                  پەراوێزی {{ item.footnoteNumber }} · {{ item.markerLabel }}
                </div>
                <span class="text-[11px] font-bold"
                      [class.text-emerald-400]="item.tier === 'verified-page'"
                      [class.text-sky-300]="item.tier === 'source-linked'"
                      [class.text-amber-300]="item.tier === 'needs-citation'">
                  {{ item.statusLabel }}
                </span>
              </div>

              @if (item.quotedPassage) {
                <div class="text-slate-200 leading-6">«{{ item.quotedPassage }}»</div>
              }

              @if (item.footnoteDefinition) {
                <div class="text-[11px] text-slate-400 leading-5">سەرچاوە: {{ item.footnoteDefinition }}</div>
              }

              @if (item.ragFileName) {
                <div class="pt-1 border-t border-slate-800 text-[11px] text-teal-300 space-y-1">
                  <div class="font-bold">
                    فایلی بارکراو: {{ item.ragFileName }}
                    @if (item.ragPageNumber) { · لاپەڕە {{ item.ragPageNumber }} }
                    · هاوشێوەیی: {{ item.matchScore }}٪
                  </div>
                  @if (item.ragExcerpt) {
                    <p class="text-slate-400 leading-5">{{ item.ragExcerpt }}...</p>
                  }
                </div>
              }
            </div>
          }
        </div>
      }
    </section>
  `
})
export class EvidenceInspectorDrawerComponent {
  report = input.required<ChapterEvidenceReport>();
  readonly filter = signal<EvidenceFilter>('all');

  readonly filteredItems = computed(() => {
    const f = this.filter();
    const list = this.report().items;
    return f === 'all' ? list : list.filter((i) => i.tier === f);
  });
}
