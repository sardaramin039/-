import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import type { RerankedEvidenceChunk } from '../../../services/hybrid-rag-client.service';

export interface ManualSourceDraft {
  title: string;
  author: string;
  year: number | null;
  venue: string;
  doi: string;
  url: string;
  claim: string;
}

export interface ClaimTraceDraft {
  claimText: string;
  snippet: string;
  page: string;
}

@Component({
  selector: 'app-source-verification-aux-views',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (activeTab() === 'RERANKING') {
      <div class="space-y-4 font-serif text-xs">
        <div class="p-4 bg-indigo-950/30 border border-indigo-800/60 rounded-xl space-y-2">
          <h4 class="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
            <mat-icon class="!text-sm text-indigo-400">psychology</mat-icon>
            Evidence Relevance Engine (HybridRagClientService):
          </h4>
          <p class="text-[11px] text-slate-300 leading-relaxed">
            ئەم ئامرازە بە شێوازی evidence-relevance heuristic هەڵسەنگاندنی ڕاستەوخۆ بۆ پەیوەندی بەڵگە ڕاکێشراوەکان بەرامبەر بانگەشە ئەکادیمییە دیاریکراوەکە (Claim) دەکات تاوەکو وردیی ڕیزبەندی سەرچاوەکان بەرز بکاتەوە.
          </p>
        </div>

        <div class="p-4 bg-slate-800/80 border border-slate-700/80 rounded-xl space-y-3">
          <label class="block text-xs font-bold text-slate-200">بانگەشەی ئەکادیمی (Target Academic Claim for Reranking):</label>
          <div class="flex items-center gap-2">
            <input
              type="text"
              [value]="rerankQuery()"
              (input)="rerankQueryChange.emit(valueOf($event))"
              placeholder="بانگەشەکە لێرەدا بنووسە..."
              class="flex-1 p-2.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-indigo-500 font-serif" />
            <button
              type="button"
              (click)="runRerank.emit()"
              class="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-md">
              <mat-icon class="!text-sm">swap_vert</mat-icon>
              <span>داوای Rerank بکه</span>
            </button>
          </div>
        </div>

        @if (rerankedResults().length > 0) {
          <div class="space-y-3 pt-2">
            <h4 class="font-bold text-slate-200 flex items-center gap-1.5">
              <mat-icon class="!text-sm text-emerald-400">task_alt</mat-icon>
              ئەنجامی ڕیزبەندی بەپێی پێوانەی heuristic ـی relevance:
            </h4>

            @for (item of rerankedResults(); track item.chunkId) {
              <div class="p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-2">
                <div class="flex items-center justify-between border-b pb-2 border-white/10 flex-wrap gap-1">
                  <div class="flex items-center gap-2">
                    <span class="w-6 h-6 rounded-full bg-indigo-600 text-white font-extrabold font-mono flex items-center justify-center text-[10px]">
                      #{{ item.rankPosition }}
                    </span>
                    <span class="font-bold text-slate-100 text-xs">{{ item.sourceTitle }}</span>
                    <span class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] border border-emerald-500/30">
                      {{ item.verificationStatus }}
                    </span>
                  </div>
                  <div class="flex items-center gap-2 font-mono text-[10.5px]">
                    <span class="text-indigo-400 font-bold bg-indigo-950 px-2 py-0.5 rounded border border-indigo-800">
                      نمرەی relevance: {{ item.crossEncoderScore }}
                    </span>
                    <span class="text-slate-400">Lexical: {{ item.lexicalMatchRatio }}</span>
                  </div>
                </div>

                <p class="text-[11.5px] text-slate-300 leading-relaxed bg-slate-900/80 p-2.5 rounded border border-slate-800">
                  "{{ item.text }}"
                </p>

                @if (item.provenance) {
                  <div class="text-[10.5px] text-slate-400 flex items-center gap-3">
                    <span>نووسەر: {{ item.provenance.author || 'نادیار' }}</span>
                    <span>ساڵ: {{ item.provenance.year || 'N/A' }}</span>
                    <span>لاپەڕە: {{ item.provenance.pageNumber || 'N/A' }}</span>
                  </div>
                }
              </div>
            }
          </div>
        }
      </div>
    }

    @if (activeTab() === 'RANKING') {
      <div class="space-y-4 font-serif">
        <div class="p-4 bg-indigo-950/30 border border-indigo-800/60 rounded-xl space-y-2">
          <h4 class="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
            <mat-icon class="!text-sm text-indigo-400">workspace_premium</mat-icon>
            سیستەمی ڕیزبەندی سەرچاوەکان (Source Tier Ranking Hierarchy):
          </h4>
          <p class="text-[11px] text-slate-300 leading-relaxed">
            Tier 1 پێکهاتووە لە داتابەیسە باوەڕپێکراوە باڵاکانی Crossref, OpenAlex, Semantic Scholar, DOAJ. تەنها ئەو سەرچاوەیانەی لەمانەوە بە سەرکەوتوویی بسەلمێندرێن شیاون بۆ پەسەندکردنی Citation.
          </p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="p-3.5 bg-emerald-950/30 border border-emerald-800/80 rounded-xl space-y-2">
            <span class="text-xs font-bold text-emerald-300 bg-emerald-500/20 px-2.5 py-0.5 rounded border border-emerald-500/40 inline-block font-mono">
              Tier 1 — Academic / Primary
            </span>
            <p class="text-[10.5px] text-slate-300">Crossref, OpenAlex, Google Books, DOAJ, PubMed, University Press</p>
            <div class="text-[10px] text-emerald-400 font-mono font-bold">Reliability Score: 85-100 / 100</div>
          </div>

          <div class="p-3.5 bg-amber-950/30 border border-amber-800/80 rounded-xl space-y-2">
            <span class="text-xs font-bold text-amber-300 bg-amber-500/20 px-2.5 py-0.5 rounded border border-amber-500/40 inline-block font-mono">
              Tier 2 — Digital Archives
            </span>
            <p class="text-[10.5px] text-slate-300">Internet Archive, Open Library, Institutional Repositories</p>
            <div class="text-[10px] text-amber-400 font-mono font-bold">Reliability Score: 70-84 / 100</div>
          </div>

          <div class="p-3.5 bg-slate-800/60 border border-slate-700/80 rounded-xl space-y-2">
            <span class="text-xs font-bold text-slate-300 bg-slate-700 px-2.5 py-0.5 rounded border border-slate-600 inline-block font-mono">
              Tier 3 — General Web
            </span>
            <p class="text-[10.5px] text-slate-300">ماڵپەڕە گشتییەکان، پێویستی بە بەڵگەی دەستییە</p>
            <div class="text-[10px] text-slate-400 font-mono font-bold">Reliability Score: 40-69 / 100</div>
          </div>
        </div>
      </div>
    }

    @if (showManualSourceModal()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" dir="rtl">
        <div class="w-full max-w-xl bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl font-serif text-right text-xs">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 class="text-sm font-bold text-slate-100 flex items-center gap-2">
              <mat-icon class="text-indigo-400">menu_book</mat-icon>
              داواکردنی سەرچاوەی دەستی لە بەکارهێنەر (Enter User Source)
            </h4>
            <button type="button" (click)="closeManualModal.emit()" class="text-slate-400 hover:text-white">
              <mat-icon class="!text-sm">close</mat-icon>
            </button>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div class="md:col-span-2">
              <label class="block text-[11px] font-bold text-slate-300 mb-1">ناونیشانی سەرچاوە / کتێب / توێژینەوە (پێویستە):</label>
              <input type="text" [value]="manualDraft().title" (input)="updateManual('title', valueOf($event))" placeholder="ناونیشانی فەرمی..." class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-sans" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">نووسەر(ان) (بە فاریزە جیایان بکەرەوە):</label>
              <input type="text" [value]="manualDraft().author" (input)="updateManual('author', valueOf($event))" placeholder="د. ئەحمەد، د. سۆران..." class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-sans" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">ساڵی بڵاوبوونەوە:</label>
              <input type="number" [value]="manualDraft().year ?? ''" (input)="updateManualYear(valueOf($event))" placeholder="2023" class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">گۆڤار / زانکۆ / چاپخانە:</label>
              <input type="text" [value]="manualDraft().venue" (input)="updateManual('venue', valueOf($event))" placeholder="گۆڤاری زانکۆی سۆران..." class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-sans" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">DOI (ئەگەر هەیە):</label>
              <input type="text" [value]="manualDraft().doi" (input)="updateManual('doi', valueOf($event))" placeholder="10.xxxx/..." class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>
            <div class="md:col-span-2">
              <label class="block text-[11px] font-bold text-slate-300 mb-1">لینک یان URLی فەرمی:</label>
              <input type="url" [value]="manualDraft().url" (input)="updateManual('url', valueOf($event))" placeholder="https://..." class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>
            <div class="md:col-span-2">
              <label class="block text-[11px] font-bold text-slate-300 mb-1">بانگەشە یان بەڵگەی پەیوەندیدار لە تێزدا:</label>
              <textarea [value]="manualDraft().claim" (input)="updateManual('claim', valueOf($event))" rows="2" placeholder="ئەم سەرچاوەیە چ دەسەلمێنێت لە تێزەکەتدا..." class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500"></textarea>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
            <button type="button" (click)="closeManualModal.emit()" class="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer">پاشگەزبوونەوە</button>
            <button type="button" (click)="submitManual.emit()" [disabled]="!manualDraft().title.trim()" class="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 text-white font-bold rounded-xl transition cursor-pointer">پشکنین و تۆمارکردن</button>
          </div>
        </div>
      </div>
    }

    @if (claimTraceSourceId()) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" dir="rtl">
        <div class="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4 shadow-2xl font-serif text-right text-xs">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3">
            <h4 class="text-sm font-bold text-slate-100 flex items-center gap-2">
              <mat-icon class="text-indigo-400">hub</mat-icon>
              بەستنەوەی بانگەشە بە سەرچاوە (Claim-to-Source Traceability)
            </h4>
            <button type="button" (click)="closeClaimTrace.emit()" class="text-slate-400 hover:text-white">
              <mat-icon class="!text-sm">close</mat-icon>
            </button>
          </div>

          <div class="space-y-3">
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">بانگەشەی ئەکادیمی (Thesis Claim):</label>
              <textarea [value]="claimDraft().claimText" (input)="updateClaim('claimText', valueOf($event))" rows="3" placeholder="دەقی بانگەشەکە بنووسە کە لە تێزدا پشت بەم سەرچاوەیە دەبەستێت..." class="w-full p-2.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500"></textarea>
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">دەقی بەڵگەی دەقاودەق (Evidence Snippet):</label>
              <textarea [value]="claimDraft().snippet" (input)="updateClaim('snippet', valueOf($event))" rows="2" placeholder="ڕستەی سەلمێنەر لە سەرچاوەکەوە..." class="w-full p-2.5 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500"></textarea>
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">ژمارەی لاپەڕە لە سەرچاوەکە:</label>
              <input type="text" [value]="claimDraft().page" (input)="updateClaim('page', valueOf($event))" placeholder="بۆ نموونە: ٤٥ یان 120-125" class="w-full p-2 bg-slate-950 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500 font-mono" />
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 border-t border-slate-800 pt-3">
            <button type="button" (click)="closeClaimTrace.emit()" class="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer">داخستن</button>
            <button type="button" (click)="saveClaimTrace.emit()" [disabled]="!claimDraft().claimText.trim()" class="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white font-bold rounded-xl transition cursor-pointer">چەسپاندنی بەستنەوە</button>
          </div>
        </div>
      </div>
    }
  `
})
export class SourceVerificationAuxViewsComponent {
  activeTab = input.required<string>();
  rerankQuery = input.required<string>();
  rerankedResults = input.required<RerankedEvidenceChunk[]>();
  showManualSourceModal = input.required<boolean>();
  manualDraft = input.required<ManualSourceDraft>();
  claimTraceSourceId = input<string | null>(null);
  claimDraft = input.required<ClaimTraceDraft>();

  rerankQueryChange = output<string>();
  runRerank = output<void>();
  manualDraftChange = output<ManualSourceDraft>();
  closeManualModal = output<void>();
  submitManual = output<void>();
  claimDraftChange = output<ClaimTraceDraft>();
  closeClaimTrace = output<void>();
  saveClaimTrace = output<void>();

  valueOf(event: Event): string {
    return (event.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  updateManual(field: Exclude<keyof ManualSourceDraft, 'year'>, value: string): void {
    this.manualDraftChange.emit({ ...this.manualDraft(), [field]: value });
  }

  updateManualYear(value: string): void {
    const parsed = value.trim() ? Number(value) : null;
    this.manualDraftChange.emit({ ...this.manualDraft(), year: Number.isFinite(parsed) ? parsed : null });
  }

  updateClaim(field: keyof ClaimTraceDraft, value: string): void {
    this.claimDraftChange.emit({ ...this.claimDraft(), [field]: value });
  }
}
