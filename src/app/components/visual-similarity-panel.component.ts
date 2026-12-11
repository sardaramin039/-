import {
  Component,
  ChangeDetectionStrategy,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { SourceRagPipelineService } from '../services/source-rag-pipeline.service';
import { CloudWorkspaceSyncService } from '../services/cloud-workspace-sync.service';
import {
  runRagSimilarityAudit,
  type SimilarityFlaggedSentence,
  type SimilarityPartInput,
} from '../services/similarity-auditor.helper';

@Component({
  selector: 'app-visual-similarity-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="p-3.5 rounded-2xl bg-slate-900/95 border border-emerald-500/35 space-y-3 whitespace-normal"
             aria-label="پشکنەری لێکچوونی بینراو و داڕشتنەوەی ئەکادیمی">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div class="flex items-center gap-2">
          <mat-icon class="text-emerald-400">policy</mat-icon>
          <div>
            <h4 class="text-xs sm:text-sm font-bold text-emerald-300">پشکنەری لێکچوونی بینراو بەراورد بە سەرچاوەکانی RAG</h4>
            <p class="text-[11px] text-slate-400">
              {{ audit().sourcesScannedCount }} سەرچاوە پشکنرا
              <span aria-hidden="true">·</span>
              {{ audit().totalSentencesChecked }} ڕستەی بەشەکان
              <span aria-hidden="true">·</span>
              تێکڕای لێکچوونی نەبەستراو:
              <strong class="font-mono tabular-nums" [class.text-emerald-300]="audit().overallSimilarityPercent < 15" [class.text-amber-300]="audit().overallSimilarityPercent >= 15 && audit().overallSimilarityPercent < 30" [class.text-rose-300]="audit().overallSimilarityPercent >= 30">
                {{ audit().overallSimilarityPercent }}%
              </strong>
            </p>
          </div>
        </div>
        <span class="text-[11px] font-mono tabular-nums text-slate-300">
          {{ audit().flaggedCount }} ڕستەی هاوشێوە دۆزرایەوە
        </span>
      </div>

      @if (audit().sourcesScannedCount === 0) {
        <div class="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 leading-6">
          بۆ پشکنینی لێکچوونی وشەیی، سەرەتا کتێب یان سەرچاوەی PDF/Word بار بکە بۆ ناو «کتێبخانەی سەرچاوەکان». پشکنەری گشتی AIـیش لە خوارەوە دەردەکەوێت.
        </div>
      } @else if (audit().flaggedSentences.length === 0) {
        <div class="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
          <mat-icon class="text-emerald-400 !text-base !w-4 !h-4">verified</mat-icon>
          <span>ڕێژەی لێکچوون بەراورد بە فایلە بارکراوەکان لە ئاستی سەلامەتدایە (هیچ ڕستەیەکی هاوشێوەی ≥ ٣٥٪ نەدۆزرایەوە).</span>
        </div>
      } @else {
        <div class="space-y-2.5 max-h-72 overflow-y-auto pr-0.5">
          @for (item of audit().flaggedSentences; track item.id) {
            <div class="p-3 rounded-xl border text-xs space-y-2"
                 [class.bg-rose-950/25]="item.severity === 'high'"
                 [class.border-rose-500/40]="item.severity === 'high'"
                 [class.bg-amber-950/20]="item.severity === 'medium'"
                 [class.border-amber-500/35]="item.severity === 'medium'">
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div class="text-slate-300">
                  <strong class="text-white">{{ item.chapterTitle }}</strong>
                  <span aria-hidden="true"> · </span>
                  <span class="font-mono tabular-nums" [class.text-rose-300]="item.severity === 'high'" [class.text-amber-300]="item.severity === 'medium'">
                    لێکچوون: {{ item.similarityPercent }}%
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span class="text-sky-300">{{ item.matchedFileName }}@if (item.matchedPageNumber) { (ل. {{ item.matchedPageNumber }})}</span>
                  @if (item.citedInSentence) {
                    <span class="text-emerald-300"> · ئاماژەی سەرچاوەی هەیە</span>
                  }
                </div>
                <button type="button" (click)="paraphraseItem(item)" [disabled]="rewritingId() === item.id"
                        class="min-h-[30px] px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer">
                  <mat-icon class="!text-sm !w-3.5 !h-3.5">{{ rewritingId() === item.id ? 'hourglass_top' : 'auto_fix_high' }}</mat-icon>
                  <span>{{ rewritingId() === item.id ? 'خەریکی داڕشتنەوەیە...' : 'داڕشتنەوەی ئەکادیمی' }}</span>
                </button>
              </div>

              <p class="p-2 rounded-lg text-slate-100 leading-6"
                 [class.bg-rose-900/35]="item.severity === 'high'"
                 [class.bg-amber-900/25]="item.severity === 'medium'">
                {{ item.sentence }}
              </p>

              @if (paraphrasedDrafts()[item.id]; as draft) {
                <div class="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 space-y-2">
                  <div class="text-[11px] font-bold text-emerald-300">پێشنیاری داڕشتنەوەی پاراو:</div>
                  <p class="text-emerald-100 leading-6">{{ draft }}</p>
                  <button type="button" (click)="applyParaphrase(item, draft)"
                          class="min-h-[30px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer">
                    <mat-icon class="!text-sm !w-3.5 !h-3.5">check</mat-icon>
                    <span>جێگرتنەوە لە دەقی بەشدا</span>
                  </button>
                </div>
              }
            </div>
          }
        </div>
      }

      @if (notice()) {
        <div class="p-2 rounded-lg bg-slate-950 border border-slate-700 text-[11px] text-emerald-300">{{ notice() }}</div>
      }
    </section>
  `,
})
export class VisualSimilarityPanelComponent {
  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly cloudSync = inject(CloudWorkspaceSyncService);

  readonly parts = input.required<SimilarityPartInput[]>();
  readonly academicLevel = input<string>('دکتۆرا');
  readonly replaceSentenceInPart = output<{ partId: number; oldSentence: string; newSentence: string }>();

  readonly rewritingId = signal<string | null>(null);
  readonly paraphrasedDrafts = signal<Record<string, string>>({});
  readonly notice = signal<string>('');

  readonly audit = computed(() =>
    runRagSimilarityAudit(this.parts(), this.sourceRag.getIndexedChunks())
  );

  async paraphraseItem(item: SimilarityFlaggedSentence): Promise<void> {
    this.rewritingId.set(item.id);
    this.notice.set('');
    try {
      const headers = await this.cloudSync.getRequestHeaders(true);
      const res = await fetch('/api/gemini/paraphrase-academic', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sentence: item.sentence,
          matchedSnippet: item.matchedSnippet,
          sourceLabel: item.matchedFileName,
          academicLevel: this.academicLevel(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        paraphrased?: string;
        error?: string;
      };
      if (!res.ok || !payload.success || !payload.paraphrased) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      this.paraphrasedDrafts.update((cur) => ({ ...cur, [item.id]: payload.paraphrased! }));
    } catch (err: unknown) {
      this.notice.set('❌ ' + (err instanceof Error && err.message ? err.message : 'نەتوانرا داڕشتنەوە ئەنجام بدرێت.'));
    } finally {
      this.rewritingId.set(null);
    }
  }

  applyParaphrase(item: SimilarityFlaggedSentence, newSentence: string): void {
    this.replaceSentenceInPart.emit({
      partId: item.chapterId,
      oldSentence: item.sentence,
      newSentence,
    });
    this.paraphrasedDrafts.update((cur) => {
      const copy = { ...cur };
      delete copy[item.id];
      return copy;
    });
    this.notice.set(`✅ ڕستەکە لە «${item.chapterTitle}» بە سەرکەوتوویی جێگۆڕکێی پێ کرا.`);
  }
}
