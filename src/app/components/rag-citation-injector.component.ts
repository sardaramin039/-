import { Component, ChangeDetectionStrategy, input, output, inject, signal, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SourceRagPipelineService, RagCitationCandidate } from '../services/source-rag-pipeline.service';
import { AcademicCitationInjectorService, InlineCitationFormat } from '../services/academic-citation-injector.service';

export interface InjectedCitationPayload {
  formattedCitation: string;
  sourceLine: string;
}

@Component({
  selector: 'app-rag-citation-injector',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="p-3.5 rounded-2xl bg-slate-950/95 border border-teal-500/40 space-y-3" aria-label="ئامرازی لکاندنی سەرچاوەی RAG لە پەرەگرافی چالاک">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 text-xs font-bold text-teal-300">
          <span class="material-icons text-base">format_quote</span>
          <span>لکاندنی ڕاستەوخۆی سەرچاوەی RAG لە پەرەگرافی چالاک (پەرەگرافی #{{ activeParagraph() }})</span>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" (click)="citationFormat.set('bracket_en')"
                  class="px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold border"
                  [class.bg-teal-600]="citationFormat() === 'bracket_en'" [class.border-teal-400]="citationFormat() === 'bracket_en'" [class.text-white]="citationFormat() === 'bracket_en'"
                  [class.bg-slate-900]="citationFormat() !== 'bracket_en'" [class.border-slate-700]="citationFormat() !== 'bracket_en'" [class.text-slate-300]="citationFormat() !== 'bracket_en'">
            [Surname, Year, p. X]
          </button>
          <button type="button" (click)="citationFormat.set('kurdish_paren')"
                  class="px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                  [class.bg-teal-600]="citationFormat() === 'kurdish_paren'" [class.border-teal-400]="citationFormat() === 'kurdish_paren'" [class.text-white]="citationFormat() === 'kurdish_paren'"
                  [class.bg-slate-900]="citationFormat() !== 'kurdish_paren'" [class.border-slate-700]="citationFormat() !== 'kurdish_paren'" [class.text-slate-300]="citationFormat() !== 'kurdish_paren'">
            (نازناو، ساڵ، ل. X)
          </button>
        </div>
      </div>

      @if (candidates().length === 0) {
        <p class="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2">
          هیچ سەرچاوەیەکی RAG بار نەکراوە. لە شریتی سەرەوە «کتێبخانە» بکەرەوە و فایلی سەرچاوەکەت باربکە، یان بەشەکە بنووسە تا سەرچاوە باوەڕپێکراوەکان لێرە دەربکەون.
        </p>
      } @else {
        <div class="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
          @for (item of candidates(); track item.id) {
            <button type="button" (click)="selectCandidate(item)"
                    class="p-2.5 rounded-xl border text-right transition-all space-y-1 cursor-pointer"
                    [class.bg-teal-950/60]="selectedId() === item.id"
                    [class.border-teal-400]="selectedId() === item.id"
                    [class.ring-1]="selectedId() === item.id"
                    [class.ring-teal-400/50]="selectedId() === item.id"
                    [class.bg-slate-900/80]="selectedId() !== item.id"
                    [class.border-slate-800]="selectedId() !== item.id">
              <div class="flex items-center justify-between gap-1.5">
                <span class="text-[11px] font-bold text-amber-200 truncate">{{ item.fileName }}</span>
                <span class="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-teal-300 font-mono shrink-0">
                  {{ item.sourceOrigin === 'rag_library' ? 'RAG • ل.' + item.pageNumber : 'سەرچاوە' }}
                </span>
              </div>
              <p class="text-[10px] text-slate-300 line-clamp-2 leading-4">{{ item.excerpt }}</p>
            </button>
          }
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end pt-1">
          <div>
            <label for="rag-cite-surname" class="block text-[10px] text-slate-400 mb-0.5">نازناوی نووسەر (Surname):</label>
            <input id="rag-cite-surname" type="text" [value]="surname()" (input)="onField($event, 'surname')"
                   class="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white" />
          </div>
          <div>
            <label for="rag-cite-year" class="block text-[10px] text-slate-400 mb-0.5">ساڵ (Year):</label>
            <input id="rag-cite-year" type="text" [value]="year()" (input)="onField($event, 'year')"
                   class="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono" />
          </div>
          <div>
            <label for="rag-cite-page" class="block text-[10px] text-slate-400 mb-0.5">لاپەڕە (p. X):</label>
            <input id="rag-cite-page" type="text" [value]="pageNumber()" (input)="onField($event, 'page')"
                   class="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white font-mono" />
          </div>
          <button type="button" (click)="emitInject()"
                  class="min-h-[36px] px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer">
            <span class="material-icons text-sm">add_link</span>
            <span>لکاندن لە پەرەگراف</span>
          </button>
        </div>

        <div class="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-[11px] flex items-center justify-between gap-2">
          <span class="text-slate-400">پێشبینینی سەرچاوە:</span>
          <code dir="ltr" class="text-emerald-300 font-bold">{{ previewCitation() }}</code>
        </div>
      }
    </section>
  `
})
export class RagCitationInjectorComponent {
  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly injectorService = inject(AcademicCitationInjectorService);

  sourcesLedger = input<string | undefined>('');
  activeParagraph = input<number>(1);
  injectCitation = output<InjectedCitationPayload>();

  readonly citationFormat = signal<InlineCitationFormat>('bracket_en');
  readonly selectedId = signal<string>('');
  readonly surname = signal<string>('');
  readonly year = signal<string>('');
  readonly pageNumber = signal<string>('1');

  readonly candidates = computed<RagCitationCandidate[]>(() => {
    const rag = this.sourceRag.getCitationCandidates();
    const ledger = this.injectorService.parseLedgerSourcesToCandidates(this.sourcesLedger());
    return [...rag, ...ledger];
  });

  readonly previewCitation = computed(() =>
    this.injectorService.formatInlineCitation(this.surname(), this.year(), this.pageNumber(), this.citationFormat())
  );

  constructor() {
    effect(() => {
      const list = this.candidates();
      if (list.length > 0 && !this.selectedId()) {
        this.selectCandidate(list[0]);
      }
    });
  }

  selectCandidate(item: RagCitationCandidate): void {
    this.selectedId.set(item.id);
    this.surname.set(item.surname);
    this.year.set(item.year);
    this.pageNumber.set(item.pageNumber);
  }

  onField(event: Event, field: 'surname' | 'year' | 'page'): void {
    const val = (event.target as HTMLInputElement | null)?.value ?? '';
    if (field === 'surname') this.surname.set(val);
    else if (field === 'year') this.year.set(val);
    else this.pageNumber.set(val);
  }

  emitInject(): void {
    const selected = this.candidates().find((c) => c.id === this.selectedId());
    const formatted = this.previewCitation();
    const sourceLine = selected
      ? `${this.surname()} (${this.year()}). ${selected.fileName}, p. ${this.pageNumber()}.`
      : `${this.surname()} (${this.year()}), p. ${this.pageNumber()}.`;
    this.injectCitation.emit({ formattedCitation: formatted, sourceLine });
  }
}
