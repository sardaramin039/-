import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RerankedEvidenceChunk } from '../../../services/hybrid-rag-client.service';

@Component({
  selector: 'app-source-verification-ranking-tabs',
  imports: [MatIconModule],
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
              (input)="onQueryInput($event)"
              placeholder="بانگەشەکە لێرەدا بنووسە..."
              class="flex-1 p-2.5 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-xs focus:outline-none focus:border-indigo-500 font-serif" />
            <button
              type="button"
              (click)="executeRerank.emit()"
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
  `
})
export class SourceVerificationRankingTabsComponent {
  activeTab = input<string>('VERIFICATION');
  rerankQuery = input<string>('');
  rerankedResults = input<RerankedEvidenceChunk[]>([]);

  rerankQueryChange = output<string>();
  executeRerank = output<void>();

  onQueryInput(event: Event): void {
    this.rerankQueryChange.emit((event.target as HTMLInputElement).value);
  }
}
