import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { PublicationReadinessReport } from '../services/academic-publishing-export.service';
import type { RealDocxExportInput } from '../services/real-docx-exporter.service';
import { LiveA4ManuscriptPreviewComponent } from './live-a4-manuscript-preview.component';

export type PublishingExportFormat = 'word' | 'pdf' | 'latex' | 'xelatex_pdf' | 'bibtex' | 'ris' | 'markdown' | 'bundle' | 'glossary_csv';

@Component({
  selector: 'app-publishing-studio-modal',
  imports: [CommonModule, LiveA4ManuscriptPreviewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="ستۆدیۆی چاپ و بڵاوکردنەوەی ئەکادیمی"
         class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div class="bg-slate-900 border border-emerald-500/40 rounded-3xl max-w-4xl w-full p-4 sm:p-6 space-y-5 max-h-[90vh] flex flex-col shadow-2xl">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div class="min-w-0">
            <h3 class="text-base sm:text-lg font-black text-emerald-300 flex items-center gap-2">
              <span class="material-icons text-amber-300">publish</span>
              <span>ستۆدیۆی چاپ، پشکنینی پێش پێشکەشکردن و هەناردەی زانستی</span>
            </h3>
            <p class="text-xs text-slate-400 mt-0.5 truncate">{{ projectTitle() || 'تێزی زانستی' }}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <div role="tablist" aria-label="بەشەکانی ستۆدیۆی چاپ"
                 class="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button type="button" role="tab" [attr.aria-selected]="activeTab() === 'export'"
                      (click)="activeTab.set('export')"
                      class="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer"
                      [class.bg-emerald-600]="activeTab() === 'export'"
                      [class.text-white]="activeTab() === 'export'"
                      [class.text-slate-300]="activeTab() !== 'export'">
                ئامادەکردن و هەناردە
              </button>
              <button type="button" role="tab" [attr.aria-selected]="activeTab() === 'preview'"
                      (click)="activeTab.set('preview')"
                      class="min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer"
                      [class.bg-amber-600]="activeTab() === 'preview'"
                      [class.text-white]="activeTab() === 'preview'"
                      [class.text-slate-300]="activeTab() !== 'preview'">
                <span class="material-icons text-sm">preview</span>
                <span>پێشبینینی لاپەڕەی A4</span>
              </button>
            </div>
            <button type="button" (click)="closeModal.emit()" aria-label="داخستنی ستۆدیۆی چاپ"
                    class="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shrink-0 cursor-pointer">
              داخستن ✕
            </button>
          </div>
        </div>

        <div class="overflow-y-auto flex-1 space-y-5 pr-0.5">
          @if (activeTab() === 'preview') {
            @if (exportPreviewInput(); as previewData) {
              <app-live-a4-manuscript-preview [exportInput]="previewData" />
            }
          } @else {
          <!-- Deterministic Readiness Summary Strip -->
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
            <div class="p-3 rounded-2xl bg-slate-950 border border-slate-800">
              <div class="text-[11px] text-slate-400">بەشە نووسراوەکان</div>
              <div class="text-base font-black text-emerald-300 font-mono mt-0.5">{{ report().writtenPartsCount }} / {{ report().totalPartsCount }}</div>
            </div>
            <div class="p-3 rounded-2xl bg-slate-950 border border-slate-800">
              <div class="text-[11px] text-slate-400">کۆی وشە</div>
              <div class="text-base font-black text-amber-300 font-mono mt-0.5">{{ report().actualWordCount | number }}</div>
            </div>
            <div class="p-3 rounded-2xl bg-slate-950 border border-slate-800">
              <div class="text-[11px] text-slate-400">سەرچاوەکان</div>
              <div class="text-base font-black text-sky-300 font-mono mt-0.5">{{ report().uniqueSourcesCount }}</div>
            </div>
            <div class="p-3 rounded-2xl bg-slate-950 border border-slate-800">
              <div class="text-[11px] text-slate-400">پێوەرە تێپەڕیوەکان</div>
              <div class="text-base font-black font-mono mt-0.5"
                   [class.text-emerald-400]="report().readyForSubmission"
                   [class.text-amber-300]="!report().readyForSubmission">
                {{ report().passedCount }} / {{ report().totalChecks }}
              </div>
            </div>
          </div>

          <!-- 6-Pillar Readiness Checklist -->
          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="text-xs sm:text-sm font-bold text-slate-200 flex items-center gap-1.5">
                <span class="material-icons text-sm text-emerald-400">fact_check</span>
                <span>پشکنینی ڕاستەوخۆی ئامادەییی پێش بڵاوکردنەوە (بێ نمرەی ساختە)</span>
              </h4>
              <div class="flex flex-wrap items-center gap-2">
                @if (orthographyNeedsFix()) {
                  <button type="button" (click)="sanitizeOrthographyRequested.emit()"
                          class="min-h-[32px] px-3 py-1 rounded-full bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition">
                    <span class="material-icons text-sm">auto_fix_high</span>
                    <span>پاککردنەوەی خۆکارانەی ڕێنووسی سۆرانی</span>
                  </button>
                }
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold border"
                      [class.bg-emerald-500/15]="report().readyForSubmission"
                      [class.border-emerald-500/40]="report().readyForSubmission"
                      [class.text-emerald-300]="report().readyForSubmission"
                      [class.bg-amber-500/15]="!report().readyForSubmission"
                      [class.border-amber-500/40]="!report().readyForSubmission"
                      [class.text-amber-200]="!report().readyForSubmission">
                  {{ report().readyForSubmission ? 'ئامادەیە بۆ هەناردەکردن' : 'پێویستی بە تەواوکردن هەیە' }}
                </span>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              @for (item of report().checks; track item.id) {
                <div class="p-3 rounded-2xl bg-slate-950 border text-xs space-y-1"
                     [class.border-emerald-500/40]="item.status === 'pass'"
                     [class.border-amber-500/40]="item.status === 'warn'"
                     [class.border-rose-500/40]="item.status === 'fail'">
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-bold text-slate-100">{{ item.label }}</span>
                    <span class="material-icons text-base"
                          [class.text-emerald-400]="item.status === 'pass'"
                          [class.text-amber-300]="item.status === 'warn'"
                          [class.text-rose-400]="item.status === 'fail'">
                      {{ item.status === 'pass' ? 'check_circle' : item.status === 'warn' ? 'warning' : 'error' }}
                    </span>
                  </div>
                  <p class="text-[11px] text-slate-400 leading-5">{{ item.detail }}</p>
                </div>
              }
            </div>
          </div>

          <!-- Multi-Format Academic Publishing Actions -->
          <div class="space-y-2.5">
            <h4 class="text-xs sm:text-sm font-bold text-amber-300 flex items-center gap-1.5">
              <span class="material-icons text-sm">download</span>
              <span>فۆڕماتە فەرمییەکانی هەناردە و بڵاوکردنەوەی ئەکادیمی</span>
            </h4>

            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <button type="button" (click)="exportRequested.emit('word')" [disabled]="report().writtenPartsCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-sky-700/20 hover:bg-sky-700/40 disabled:opacity-40 border border-sky-500/40 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-sky-300 text-2xl shrink-0">description</span>
                <div>
                  <div class="text-xs font-black text-white">Word (.docx)</div>
                  <div class="text-[10.5px] text-slate-300">بەرگ، پێڕست، ژمارەپەڕە و سەرچاوە بە RTL</div>
                </div>
              </button>

              <button type="button" (click)="exportRequested.emit('pdf')" [disabled]="report().writtenPartsCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-teal-700/20 hover:bg-teal-700/40 disabled:opacity-40 border border-teal-500/40 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-teal-300 text-2xl shrink-0">picture_as_pdf</span>
                <div>
                  <div class="text-xs font-black text-white">PDF / چاپ</div>
                  <div class="text-[10.5px] text-slate-300">چاپی ڕاستەوخۆ بەبێ پۆپ‌ئەپ (iFrame-Safe)</div>
                </div>
              </button>

              <button type="button" (click)="exportRequested.emit('latex')" [disabled]="report().writtenPartsCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-emerald-700/20 hover:bg-emerald-700/40 disabled:opacity-40 border border-emerald-500/40 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-emerald-300 text-2xl shrink-0">code</span>
                <div>
                  <div class="text-xs font-black text-white">XeLaTeX (.tex)</div>
                  <div class="text-[10.5px] text-slate-300">ئامادە بۆ Overleaf و گۆڤارە زانستییەکان</div>
                </div>
              </button>

              <button type="button" (click)="exportRequested.emit('xelatex_pdf')" [disabled]="report().writtenPartsCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-indigo-700/20 hover:bg-indigo-700/40 disabled:opacity-40 border border-indigo-500/40 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-indigo-300 text-2xl shrink-0">local_printshop</span>
                <div>
                  <div class="text-xs font-black text-white">کۆمپایلی PDF بە XeLaTeX</div>
                  <div class="text-[10.5px] text-slate-300">کۆمپایلی ڕاژەکار (لە Docker) یان چاپی RTL</div>
                </div>
              </button>

              <button type="button" (click)="exportRequested.emit('bibtex')" [disabled]="report().uniqueSourcesCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-amber-700/20 hover:bg-amber-700/40 disabled:opacity-40 border border-amber-500/40 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-amber-300 text-2xl shrink-0">format_quote</span>
                <div>
                  <div class="text-xs font-black text-white">BibTeX (.bib)</div>
                  <div class="text-[10.5px] text-slate-300">بۆ LaTeX، JabRef و Zotero</div>
                </div>
              </button>

              <button type="button" (click)="exportRequested.emit('ris')" [disabled]="report().uniqueSourcesCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-rose-700/20 hover:bg-rose-700/40 disabled:opacity-40 border border-rose-500/40 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-rose-300 text-2xl shrink-0">library_books</span>
                <div>
                  <div class="text-xs font-black text-white">RIS (.ris)</div>
                  <div class="text-[10.5px] text-slate-300">بۆ EndNote، Mendeley و Zotero</div>
                </div>
              </button>

              <button type="button" (click)="exportRequested.emit('markdown')" [disabled]="report().writtenPartsCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-slate-800/80 hover:bg-slate-700/80 disabled:opacity-40 border border-slate-600/60 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-slate-200 text-2xl shrink-0">article</span>
                <div>
                  <div class="text-xs font-black text-white">Markdown (.md)</div>
                  <div class="text-[10.5px] text-slate-300">دەقی یەکپارچە بە YAML Metadata</div>
                </div>
              </button>
            </div>

            <!-- Step 6: Complete Submission Bundle (.zip) & Glossary CSV -->
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <button type="button" (click)="exportRequested.emit('bundle')" [disabled]="report().writtenPartsCount === 0"
                      class="sm:col-span-2 min-h-[64px] p-3.5 rounded-2xl bg-gradient-to-l from-emerald-700/40 via-teal-700/35 to-sky-700/35 hover:from-emerald-600/60 hover:to-sky-600/50 disabled:opacity-40 border border-emerald-400/50 text-right flex items-center gap-3 transition cursor-pointer shadow-lg">
                <span class="material-icons text-emerald-300 text-2xl shrink-0">folder_zip</span>
                <div>
                  <div class="text-xs font-black text-white">پاکێجی تەواوی پێشکەشکردن (.zip)</div>
                  <div class="text-[10.5px] text-emerald-100/90">Word + XeLaTeX + BibTeX + RIS + Markdown + فەرهەنگ + ڕاپۆرتی پشکنین</div>
                </div>
              </button>

              <button type="button" (click)="exportRequested.emit('glossary_csv')" [disabled]="report().lockedTermsCount === 0 && report().writtenPartsCount === 0"
                      class="min-h-[64px] p-3.5 rounded-2xl bg-cyan-800/25 hover:bg-cyan-700/40 disabled:opacity-40 border border-cyan-500/40 text-right flex items-center gap-3 transition cursor-pointer">
                <span class="material-icons text-cyan-300 text-2xl shrink-0">table_view</span>
                <div>
                  <div class="text-xs font-black text-white">فەرهەنگ (CSV)</div>
                  <div class="text-[10.5px] text-slate-300">خشتەی زاراوەکان بۆ Excel</div>
                </div>
              </button>
            </div>
          </div>
          }
        </div>
      </div>
    </div>
  `
})
export class PublishingStudioModalComponent {
  projectTitle = input<string>('');
  report = input.required<PublicationReadinessReport>();
  exportPreviewInput = input<RealDocxExportInput | null>(null);
  exportRequested = output<PublishingExportFormat>();
  sanitizeOrthographyRequested = output<void>();
  closeModal = output<void>();

  readonly activeTab = signal<'export' | 'preview'>('export');
  readonly orthographyNeedsFix = computed(() => {
    const check = this.report().checks.find((c) => c.id === 'orthography');
    return Boolean(check && check.status !== 'pass');
  });
}
