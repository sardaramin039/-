import { Component, ChangeDetectionStrategy, OnInit, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SourceRagPipelineService, RagDocumentLatencyMetric } from '../services/source-rag-pipeline.service';

export interface ArchiveProbeView {
  id: string;
  name: string;
  category: string;
  probeUrl: string;
  status: 'online' | 'degraded' | 'rate_limited' | 'offline';
  httpStatus: number | null;
  latencyMs: number;
  error?: string;
}

export interface ArchivesReportView {
  totalArchives: number;
  onlineCount: number;
  degradedCount: number;
  rateLimitedCount: number;
  offlineCount: number;
  averageLatencyMs: number;
  optimized: boolean;
  checkedAt: string;
  archives: ArchiveProbeView[];
}

@Component({
  selector: 'app-scholarly-diagnostics-panel',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="p-3.5 sm:p-4 rounded-2xl border border-sky-500/35 bg-slate-950/90 space-y-3" aria-label="پانێڵی پشکنینی ڕاستەوخۆی ٤٠ ئەرشیف و سەرچاوەکانی RAG">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div class="min-w-0">
          <h4 class="text-xs sm:text-sm font-bold text-sky-300 flex items-center gap-1.5">
            <span class="material-icons text-base">monitor_heart</span>
            <span>پشکنینی ڕاستەوخۆی ٤٠ ئەرشیفی زانستی و خێرایی RAG</span>
          </h4>
          <p class="text-[11px] text-slate-400 mt-0.5">
            هەڵسەنگاندنی پەیوەندیی ڕاستەوخۆ بە هەموو ٤٠ ئەرشیفە جیهانی و کوردییەکان و پێوانەکردنی خێرایی هەر سەرچاوەیەکی RAG بە جیا.
          </p>
        </div>
        <button type="button" (click)="runDiagnostics()" [disabled]="isLoading()"
                class="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer">
          <span class="material-icons text-sm" [class.animate-spin]="isLoading()">sync</span>
          <span>{{ isLoading() ? 'خەریکی پشکنینە...' : 'پشکنینی ڕاستەوخۆ' }}</span>
        </button>
      </div>

      @if (errorMsg()) {
        <div class="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200">
          {{ errorMsg() }}
        </div>
      }

      @if (report(); as rep) {
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
          <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
            <div class="text-[10px] text-slate-400">کۆی ئەرشیف</div>
            <div class="text-sm font-black font-mono text-white">{{ rep.totalArchives }}</div>
          </div>
          <div class="p-2 rounded-xl bg-emerald-950/40 border border-emerald-500/30">
            <div class="text-[10px] text-emerald-300">سەرهێڵ (Online)</div>
            <div class="text-sm font-black font-mono text-emerald-300">{{ rep.onlineCount }}</div>
          </div>
          <div class="p-2 rounded-xl bg-amber-950/40 border border-amber-500/30">
            <div class="text-[10px] text-amber-300">هێواش/سنووردار</div>
            <div class="text-sm font-black font-mono text-amber-300">{{ rep.degradedCount + rep.rateLimitedCount }}</div>
          </div>
          <div class="p-2 rounded-xl bg-rose-950/40 border border-rose-500/30">
            <div class="text-[10px] text-rose-300">بێ-وەڵام</div>
            <div class="text-sm font-black font-mono text-rose-300">{{ rep.offlineCount }}</div>
          </div>
          <div class="p-2 rounded-xl bg-slate-900 border border-sky-500/30 col-span-2 sm:col-span-1">
            <div class="text-[10px] text-sky-300">تێکڕای خێرایی</div>
            <div class="text-sm font-black font-mono text-sky-200">{{ rep.averageLatencyMs }} ms</div>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs"
             [class.bg-emerald-950/35]="rep.optimized"
             [class.border-emerald-500/40]="rep.optimized"
             [class.text-emerald-200]="rep.optimized"
             [class.bg-amber-950/35]="!rep.optimized"
             [class.border-amber-500/40]="!rep.optimized"
             [class.text-amber-200]="!rep.optimized">
          <span class="font-bold flex items-center gap-1.5">
            <span class="material-icons text-sm">{{ rep.optimized ? 'verified' : 'warning_amber' }}</span>
            <span>{{ rep.optimized ? 'گەڕانی سەرچاوە زانستییەکان لە دۆخی باشترین و خێراتریندایە.' : 'هەندێک ئەرشیف هێواش یان سنووردارن؛ سەرچاوە سەرهێڵەکان بە خۆکاری کاران.' }}</span>
          </span>
          <div class="flex items-center gap-1">
            <button type="button" (click)="statusFilter.set('all')" class="px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                    [class.bg-sky-600]="statusFilter() === 'all'" [class.border-sky-400]="statusFilter() === 'all'" [class.text-white]="statusFilter() === 'all'"
                    [class.bg-slate-900]="statusFilter() !== 'all'" [class.border-slate-700]="statusFilter() !== 'all'" [class.text-slate-300]="statusFilter() !== 'all'">هەموو ({{ rep.totalArchives }})</button>
            <button type="button" (click)="statusFilter.set('online')" class="px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                    [class.bg-emerald-600]="statusFilter() === 'online'" [class.border-emerald-400]="statusFilter() === 'online'" [class.text-white]="statusFilter() === 'online'"
                    [class.bg-slate-900]="statusFilter() !== 'online'" [class.border-slate-700]="statusFilter() !== 'online'" [class.text-slate-300]="statusFilter() !== 'online'">سەرهێڵ</button>
            <button type="button" (click)="statusFilter.set('issues')" class="px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                    [class.bg-amber-600]="statusFilter() === 'issues'" [class.border-amber-400]="statusFilter() === 'issues'" [class.text-white]="statusFilter() === 'issues'"
                    [class.bg-slate-900]="statusFilter() !== 'issues'" [class.border-slate-700]="statusFilter() !== 'issues'" [class.text-slate-300]="statusFilter() !== 'issues'">کێشەدار</button>
          </div>
        </div>

        <div class="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-0.5">
          @for (arch of filteredArchives(); track arch.id) {
            <div class="px-2.5 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-2 text-[11px]">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="w-2 h-2 rounded-full shrink-0"
                      [class.bg-emerald-400]="arch.status === 'online'"
                      [class.bg-amber-400]="arch.status === 'degraded' || arch.status === 'rate_limited'"
                      [class.bg-rose-500]="arch.status === 'offline'"></span>
                <span class="truncate text-slate-200 font-medium" [title]="arch.probeUrl">{{ arch.name }}</span>
              </div>
              <div class="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                <span [class.text-emerald-300]="arch.status === 'online'"
                      [class.text-amber-300]="arch.status === 'degraded' || arch.status === 'rate_limited'"
                      [class.text-rose-300]="arch.status === 'offline'">
                  {{ arch.httpStatus || 'ERR' }}
                </span>
                <span class="text-slate-400">{{ arch.latencyMs }}ms</span>
              </div>
            </div>
          }
        </div>
      }

      <!-- Per-Document RAG Latency Diagnostics -->
      <div class="pt-2 border-t border-slate-800 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="text-xs font-bold text-teal-300 flex items-center gap-1.5">
            <span class="material-icons text-sm">speed</span>
            <span>پێوانەکردنی خێرایی هەر سەرچاوەیەکی کتێبخانەی RAG ({{ ragMetrics().length }} بەڵگەنامە)</span>
          </div>
          <span class="text-[10px] font-mono text-slate-400">
            {{ ragMetrics().length > 0 ? ('تێکڕا: ' + avgRagLatency() + ' ms') : 'هیچ بەڵگەنامەیەک بار نەکراوە' }}
          </span>
        </div>

        @if (ragMetrics().length === 0) {
          <p class="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2">
            هیچ فایلێکی سەرچاوە (PDF / Word / TXT) لە کتێبخانەی RAGی ئەم پڕۆژەیەدا بار نەکراوە. دوای بارکردنی سەرچاوەکان لە «کتێبخانە»، خێرایی گەڕانی هەر فایلێک لێرە دەردەکەوێت.
          </p>
        } @else {
          <div class="max-h-36 overflow-y-auto space-y-1.5">
            @for (doc of ragMetrics(); track doc.fileName) {
              <div class="px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div class="min-w-0 flex-1">
                  <div class="font-bold text-slate-100 truncate">{{ doc.fileName }}</div>
                  <div class="text-[10px] text-slate-400">
                    {{ doc.chunkCount }} بڕگە{{ doc.pageCount ? (' • ' + doc.pageCount + ' لاپەڕە') : '' }} • {{ doc.hasEmbeddings ? 'ئیندێکسی ڤێکتەر چالاکە' : 'گەڕانی وشەیی BM25 چالاکە' }}
                  </div>
                </div>
                <div class="flex items-center gap-2 font-mono text-[11px] shrink-0">
                  <span class="text-sky-300 font-bold">{{ doc.latencyMs }} ms</span>
                  <span class="px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                        [class.bg-emerald-500/20]="doc.status === 'optimal'"
                        [class.border-emerald-500/40]="doc.status === 'optimal'"
                        [class.text-emerald-300]="doc.status === 'optimal'"
                        [class.bg-amber-500/20]="doc.status !== 'optimal'"
                        [class.border-amber-500/40]="doc.status !== 'optimal'"
                        [class.text-amber-300]="doc.status !== 'optimal'">
                    {{ doc.status === 'optimal' ? 'باشترین' : (doc.status === 'slow' ? 'هێواش' : 'بەتاڵ') }}
                  </span>
                </div>
              </div>
            }
          </div>
        }
      </div>
    </section>
  `
})
export class ScholarlyDiagnosticsPanelComponent implements OnInit {
  private readonly sourceRag = inject(SourceRagPipelineService);

  readonly isLoading = signal<boolean>(false);
  readonly errorMsg = signal<string>('');
  readonly report = signal<ArchivesReportView | null>(null);
  readonly ragMetrics = signal<RagDocumentLatencyMetric[]>([]);
  readonly statusFilter = signal<'all' | 'online' | 'issues'>('all');

  readonly filteredArchives = computed(() => {
    const rep = this.report();
    if (!rep) return [];
    const f = this.statusFilter();
    if (f === 'online') return rep.archives.filter((a) => a.status === 'online');
    if (f === 'issues') return rep.archives.filter((a) => a.status !== 'online');
    return rep.archives;
  });

  readonly avgRagLatency = computed(() => {
    const list = this.ragMetrics();
    if (!list.length) return 0;
    return Number((list.reduce((s, d) => s + d.latencyMs, 0) / list.length).toFixed(2));
  });

  ngOnInit(): void {
    void this.runDiagnostics();
  }

  async runDiagnostics(): Promise<void> {
    this.isLoading.set(true);
    this.errorMsg.set('');
    this.ragMetrics.set(this.sourceRag.benchmarkDocumentLatencies());
    try {
      const res = await fetch('/api/scholarly/archives-diagnostics');
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.report) throw new Error(data?.error || `HTTP ${res.status}`);
      this.report.set(data.report as ArchivesReportView);
    } catch (err: unknown) {
      this.errorMsg.set(err instanceof Error ? err.message : 'نەتوانرا پشکنینی ئەرشیفەکان ئەنجام بدرێت.');
    } finally {
      this.isLoading.set(false);
    }
  }
}
