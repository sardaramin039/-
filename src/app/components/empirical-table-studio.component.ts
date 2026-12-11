import { Component, ChangeDetectionStrategy, output, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { EmpiricalDataChartService } from '../services/empirical-data-chart.service';
import { CloudWorkspaceSyncService } from '../services/cloud-workspace-sync.service';

@Component({
  selector: 'app-empirical-table-studio',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="p-3.5 rounded-2xl bg-slate-950/95 border border-emerald-500/40 space-y-3" aria-label="ستۆدیۆی شیکاریی ئاماری، خشتە و هێڵکاریی زانستی">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
          <span class="material-icons text-base">bar_chart</span>
          <span>ستۆدیۆی داتای مەیدانی، شیکاریی ئاماری و خشتەی Word/XeLaTeX</span>
        </div>
        <label class="cursor-pointer min-h-[32px] px-3 py-1 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1">
          <span class="material-icons text-sm">upload_file</span>
          <span>بارکردنی فایلی CSV</span>
          <input type="file" accept=".csv,.tsv,.txt" (change)="onCsvUpload($event)" class="hidden" />
        </label>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div class="sm:col-span-2">
          <label for="emp-table-title" class="block text-[10px] text-slate-400 mb-0.5">ناونیشانی خشتە / هێڵکاری:</label>
          <input id="emp-table-title" type="text" [value]="tableTitle()" (input)="onTitleInput($event)"
                 placeholder="خشتەی ژمارە (١): ئەنجامە ئامارییەکانی نموونەی توێژینەوە"
                 class="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-white" />
        </div>
        <div class="flex items-end gap-1.5">
          <button type="button" (click)="injectTableIntoChapter()" [disabled]="dataset().rows.length === 0"
                  class="flex-1 min-h-[34px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer">
            <span class="material-icons text-sm">table_chart</span>
            <span>لکاندن لە بەش</span>
          </button>
          <button type="button" (click)="downloadSvgChart()" [disabled]="dataset().chartPoints.length === 0" title="داگرتنی هێڵکاریی ستوونی SVG"
                  class="min-h-[34px] px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-amber-300 border border-slate-700 text-[11px] font-bold cursor-pointer">
            Bar SVG
          </button>
          <button type="button" (click)="downloadScatterSvg()" [disabled]="!dataset().scatterSample" title="داگرتنی هێڵکاریی پەرشوبڵاو و پاشەکشە"
                  class="min-h-[34px] px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-sky-300 border border-slate-700 text-[11px] font-bold cursor-pointer">
            Scatter
          </button>
          <button type="button" (click)="downloadBoxPlotSvg()" [disabled]="dataset().boxPlots.length === 0" title="داگرتنی بۆکس‌پڵۆت (Box Plot)"
                  class="min-h-[34px] px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-emerald-300 border border-slate-700 text-[11px] font-bold cursor-pointer">
            BoxPlot
          </button>
        </div>
      </div>

      <div>
        <label for="emp-csv-input" class="block text-[10px] text-slate-400 mb-0.5">داتای CSV یان خشتە (کۆما یان Tab — ژمارەی کوردی و ئینگلیزی پشتگیری دەکرێت):</label>
        <textarea id="emp-csv-input" rows="4" [value]="csvText()" (input)="onCsvInput($event)" dir="rtl"
                  placeholder="گرووپ,ڕێژەی سەرکەوتن,تێکڕای نمرە&#10;زانکۆی سەلاحەدین,84,78.5&#10;زانکۆی سلێمانی,88,82.0&#10;زانکۆی دهۆک,81,76.4"
                  class="w-full p-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-emerald-200 leading-5"></textarea>
      </div>

      @if (dataset().stats.length > 0) {
        <div class="overflow-x-auto rounded-xl border border-slate-800">
          <table class="w-full text-[11px] text-right">
            <thead class="bg-slate-900 text-amber-300">
              <tr>
                <th class="px-2.5 py-1.5">گۆڕاو</th>
                <th class="px-2 py-1.5 font-mono">N</th>
                <th class="px-2 py-1.5 font-mono">Mean</th>
                <th class="px-2 py-1.5 font-mono">Median</th>
                <th class="px-2 py-1.5 font-mono">SD</th>
                <th class="px-2 py-1.5 font-mono">Min–Max</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800 bg-slate-950/60 text-slate-200 font-mono">
              @for (s of dataset().stats; track s.columnName) {
                <tr>
                  <td class="px-2.5 py-1.5 font-sans font-bold text-emerald-300">{{ s.columnName }}</td>
                  <td class="px-2 py-1.5">{{ s.count }}</td>
                  <td class="px-2 py-1.5">{{ s.mean }}</td>
                  <td class="px-2 py-1.5">{{ s.median }}</td>
                  <td class="px-2 py-1.5">{{ s.stdDev }}</td>
                  <td class="px-2 py-1.5">{{ s.min }} – {{ s.max }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }

      @if (dataset().inferenceResults.length > 0) {
        <div class="rounded-xl border border-sky-500/40 bg-slate-900/70 p-2.5 space-y-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-[11px] font-bold text-sky-300 flex items-center gap-1">
              <mat-icon class="!text-sm !w-3.5 !h-3.5">analytics</mat-icon>
              <span>شیکاریی ئینفرێنشاڵ (SPSS Engine: t / ANOVA / Pearson r / χ²)</span>
            </span>
            <button type="button" (click)="generateSoraniInterpretation()" [disabled]="isInterpreting()"
                    class="min-h-[30px] px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer">
              <mat-icon class="!text-sm !w-3.5 !h-3.5">{{ isInterpreting() ? 'hourglass_top' : 'auto_awesome' }}</mat-icon>
              <span>{{ isInterpreting() ? 'خەریکی لێکدانەوەیە...' : 'لێکدانەوەی ئەکادیمی بە AI (سۆرانی)' }}</span>
            </button>
          </div>
          <div class="overflow-x-auto rounded-lg border border-slate-800">
            <table class="w-full text-[11px] text-right">
              <thead class="bg-slate-950 text-sky-300">
                <tr>
                  <th class="px-2 py-1.5">تاقیکردنەوە</th>
                  <th class="px-2 py-1.5">گۆڕاوەکان</th>
                  <th class="px-2 py-1.5 font-mono">بەها</th>
                  <th class="px-2 py-1.5 font-mono">df</th>
                  <th class="px-2 py-1.5 font-mono">p-value</th>
                  <th class="px-2 py-1.5">ئەنجام</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800 bg-slate-950/50 text-slate-200">
                @for (res of dataset().inferenceResults; track res.variableLabel + res.kind) {
                  <tr>
                    <td class="px-2 py-1.5 font-bold text-emerald-300">{{ res.testLabelKu }}</td>
                    <td class="px-2 py-1.5">{{ res.variableLabel }}</td>
                    <td class="px-2 py-1.5 font-mono">{{ res.statisticName }} = {{ res.statisticValue }}</td>
                    <td class="px-2 py-1.5 font-mono">{{ res.dfLabel }}</td>
                    <td class="px-2 py-1.5 font-mono">{{ res.pValue }}</td>
                    <td class="px-2 py-1.5">
                      <span [class]="'px-1.5 py-0.5 rounded font-bold text-[10px] ' + (res.significant05 ? 'bg-emerald-900/70 text-emerald-200' : 'bg-slate-800 text-slate-300')">
                        {{ res.significant05 ? 'واتادار (p < 0.05)' : 'ناواتادار' }}
                      </span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </div>
      }

      @if (dataset().cronbachAlpha || dataset().regressions.length > 0) {
        <div class="rounded-xl border border-amber-500/40 bg-slate-900/70 p-2.5 space-y-2 text-[11px]">
          @if (dataset().cronbachAlpha; as alpha) {
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-bold text-amber-300">متمانەپێکراویی ڕاپرسی (Cronbach’s α): <span class="font-mono text-white">{{ alpha.alpha }}</span></span>
              <span class="text-slate-300">{{ alpha.itemsCount }} بڕگە · N={{ alpha.respondentsCount }} · {{ alpha.interpretationKu }}</span>
            </div>
          }
          @for (reg of dataset().regressions; track reg.predictorName + reg.outcomeName) {
            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-1.5">
              <span class="text-emerald-300 font-bold">پاشەکشەی هێڵی ({{ reg.predictorName }} → {{ reg.outcomeName }}): <span dir="ltr" class="font-mono text-white">{{ reg.equation }}</span></span>
              <span class="font-mono text-slate-300">R²={{ reg.rSquared }} · t={{ reg.tStat }} · p={{ reg.pValue }}</span>
            </div>
          }
        </div>
      }

      @if (aiInterpretation() || interpretationError()) {
        <div class="space-y-1.5">
          @if (interpretationError()) {
            <div class="p-2 rounded-lg bg-rose-950/70 border border-rose-500/40 text-[11px] text-rose-200">⚠️ {{ interpretationError() }}</div>
          }
          @if (aiInterpretation()) {
            <label for="emp-ai-interpretation" class="block text-[10px] text-emerald-300 font-bold">پەرەگرافی لێکدانەوەی ئاماری (دەتوانیت دەستکاری بکەیت پێش لکاندن):</label>
            <textarea id="emp-ai-interpretation" rows="3" [value]="aiInterpretation()" (input)="onInterpretationInput($event)"
                      class="w-full p-2.5 rounded-xl bg-slate-900 border border-emerald-500/40 text-xs text-slate-100 leading-6"></textarea>
          }
        </div>
      }

      @if (dataset().chartPoints.length > 0) {
        <div class="p-3 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div class="text-[11px] font-bold text-amber-200 flex items-center justify-between">
            <span>هێڵکاریی ستوونی ({{ dataset().chartMetricName }})</span>
            <span class="text-[10px] text-slate-400 font-mono">{{ dataset().chartPoints.length }} پۆینت</span>
          </div>
          <div class="space-y-1.5">
            @for (pt of dataset().chartPoints; track pt.label) {
              <div class="flex items-center gap-2 text-[11px]">
                <span class="w-28 truncate text-slate-300 shrink-0">{{ pt.label }}</span>
                <div class="flex-1 h-4 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
                  <div class="h-full bg-gradient-to-l from-emerald-400 to-teal-600 rounded-full transition-all" [style.width.%]="pt.percentOfMax"></div>
                </div>
                <span class="w-12 text-left font-mono text-amber-300 shrink-0">{{ pt.value }}</span>
              </div>
            }
          </div>
        </div>
      }
    </section>
  `
})
export class EmpiricalTableStudioComponent {
  private readonly empiricalSvc = inject(EmpiricalDataChartService);
  private readonly cloudSync = inject(CloudWorkspaceSyncService);

  insertMarkdownTable = output<string>();

  readonly tableTitle = signal<string>('خشتەی ژمارە (١): شیکاریی ئاماریی داتای مەیدانی');
  readonly csvText = signal<string>('');
  readonly aiInterpretation = signal<string>('');
  readonly interpretationError = signal<string>('');
  readonly isInterpreting = signal<boolean>(false);
  readonly dataset = computed(() => this.empiricalSvc.parseDelimitedData(this.csvText()));

  onTitleInput(event: Event): void {
    this.tableTitle.set((event.target as HTMLInputElement | null)?.value ?? '');
  }

  onCsvInput(event: Event): void {
    this.csvText.set((event.target as HTMLTextAreaElement | null)?.value ?? '');
  }

  onInterpretationInput(event: Event): void {
    this.aiInterpretation.set((event.target as HTMLTextAreaElement | null)?.value ?? '');
  }

  async generateSoraniInterpretation(): Promise<void> {
    const ds = this.dataset();
    if (!ds.stats.length && !ds.inferenceResults.length) return;
    this.isInterpreting.set(true);
    this.interpretationError.set('');
    try {
      const headers = await this.cloudSync.getRequestHeaders(true);
      const res = await fetch('/api/research-methods-lab/interpret-stats', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tableTitle: this.tableTitle(),
          stats: ds.stats,
          inferenceResults: ds.inferenceResults
        })
      });
      const payload = (await res.json().catch(() => ({}))) as { success?: boolean; interpretation?: string; error?: string };
      if (!res.ok || !payload.success || !payload.interpretation) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      this.aiInterpretation.set(payload.interpretation.trim());
    } catch (err: unknown) {
      this.interpretationError.set(err instanceof Error && err.message ? err.message : 'نەتوانرا لێکدانەوە دروست بکرێت.');
    } finally {
      this.isInterpreting.set(false);
    }
  }

  async onCsvUpload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    try {
      this.csvText.set((await file.text()).slice(0, 60000));
      if (!this.tableTitle().trim()) this.tableTitle.set(`خشتەی داتای (${file.name})`);
    } finally {
      if (input) input.value = '';
    }
  }

  injectTableIntoChapter(): void {
    const md = this.empiricalSvc.buildAcademicMarkdownBlock(
      this.dataset(),
      this.tableTitle(),
      this.aiInterpretation()
    );
    if (md) this.insertMarkdownTable.emit(md);
  }

  downloadSvgChart(): void {
    this.triggerSvgDownload(this.empiricalSvc.buildSvgBarChart(this.dataset(), this.tableTitle()), 'academic-bar-chart.svg');
  }

  downloadScatterSvg(): void {
    this.triggerSvgDownload(this.empiricalSvc.buildSvgScatterChart(this.dataset()), 'academic-scatter-regression.svg');
  }

  downloadBoxPlotSvg(): void {
    this.triggerSvgDownload(this.empiricalSvc.buildSvgBoxPlotChart(this.dataset(), this.tableTitle()), 'academic-boxplot.svg');
  }

  private triggerSvgDownload(svg: string, fileName: string): void {
    if (!svg) return;
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}
