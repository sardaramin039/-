import { Component, ChangeDetectionStrategy, input, output, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ScholarlyDiagnosticsPanelComponent } from './scholarly-diagnostics-panel.component';

@Component({
  selector: 'app-settings-modal',
  imports: [CommonModule, ScholarlyDiagnosticsPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="سێتینگ و ڕێکخستنی سیستەم"
         class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
      <div class="bg-slate-900 border border-slate-700 rounded-3xl max-w-3xl w-full p-4 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div class="flex items-center justify-between border-b border-slate-800 pb-3 gap-2">
          <h3 class="text-base sm:text-lg font-bold text-amber-300 flex items-center gap-2 min-w-0">
            <span class="material-icons shrink-0">settings</span>
            <span class="truncate">سێتینگی سیستەم و مۆدێلی ژیریی دەستکرد</span>
          </h3>
          <button type="button" (click)="closeModal.emit()" aria-label="داخستنی پەنجەرەی سێتینگ"
                  class="min-w-[40px] min-h-[40px] rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center">
            ✕
          </button>
        </div>

        <div class="p-3.5 sm:p-4 rounded-2xl border border-rose-500/40 bg-rose-950/25 space-y-3">
          <div class="flex items-center gap-3">
            <button type="button" (click)="downloadCodebasePdf.emit(false)" [disabled]="isDownloadingCodebasePdf()"
                    aria-label="داگرتنی هەموو کۆدەکانی ئەپەکە بە فایلی PDF"
                    title="کلیک بکە بۆ داگرتنی هەموو کۆدەکانی ئەپەکە بە فایلی PDF"
                    class="w-12 h-12 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-lg shadow-rose-950/60 border border-rose-400/40 transition cursor-pointer disabled:opacity-50">
              <span class="material-icons text-2xl">{{ isDownloadingCodebasePdf() ? 'hourglass_top' : 'picture_as_pdf' }}</span>
            </button>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h4 class="text-sm font-bold text-rose-300">داگرتنی هەموو کۆدەکانی ئەپ بە فایلی PDF</h4>
                <span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 border border-rose-500/30 font-mono font-bold">PDF | ٦٤٥ فایل</span>
              </div>
              <p class="text-[11px] text-slate-300 leading-5 mt-0.5">
                سەرجەم فایلەکان و کۆدەکانی ئەپەکە (٢٠٤٦ لاپەڕە) لە یەک فایلی ستانداردی PDF دابەزێنە.
              </p>
            </div>
          </div>

          @if (codebaseDownloadStatus()) {
            <div class="p-2.5 rounded-xl bg-slate-950/90 border border-rose-500/40 text-xs text-rose-300 leading-5">
              {{ codebaseDownloadStatus() }}
            </div>
          }

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button type="button" (click)="downloadCodebasePdf.emit(false)" [disabled]="isDownloadingCodebasePdf()"
                    class="min-h-[42px] py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-md transition cursor-pointer disabled:opacity-50">
              <span class="material-icons text-base">picture_as_pdf</span>
              <span>{{ isDownloadingCodebasePdf() ? 'خەریکی داگرتنی PDF...' : 'دابەزاندنی هەموو کۆدەکان (PDF)' }}</span>
            </button>
            <button type="button" (click)="downloadCodebasePdf.emit(true)" [disabled]="isDownloadingCodebasePdf()"
                    class="min-h-[42px] py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50">
              <span class="material-icons text-base">refresh</span>
              <span>نوێکردنەوە و داگرتنی PDF</span>
            </button>
          </div>
        </div>

        <div class="space-y-3">
          <div>
            <label for="mam-model-select" class="block text-xs font-bold text-slate-300 mb-1">مۆدێلی ژیریی دەستکرد:</label>
            <select id="mam-model-select" [value]="selectedModel()" (change)="onModelChange($event)"
                    class="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white">
              <option value="gemini-2.5-flash">Gemini 2.5 Flash (خێرا و ستاندارد)</option>
              <option value="gemini-2.0-flash">Gemini 2.0 Flash (جێگرەوەی خێرا)</option>
              <option value="gemini-2.5-pro">Gemini 2.5 Pro (قووڵترین ئاست)</option>
            </select>
          </div>

          <div class="p-3 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
            <div class="flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="text-xs font-bold text-slate-200">دۆخی گەشەپێدەر / کلیلی ناوخۆیی (Developer / Local Key)</div>
                <p class="text-[11px] text-slate-400">
                  بە شێوەی بنەڕەتی سێرڤەری پارێزراو بەکاردێت. کلیلەکانی ناوخۆیی تەنها بۆ تاقیکردنەوەی گەشەپێدەرن ({{ apiKeysCount() }} کلیل).
                </p>
              </div>
              <button type="button" (click)="toggleDeveloperKeys()" [attr.aria-pressed]="showKeyInputs()"
                      class="min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-bold shrink-0 border transition"
                      [class.bg-amber-600]="showKeyInputs()"
                      [class.border-amber-400]="showKeyInputs()"
                      [class.text-white]="showKeyInputs()"
                      [class.bg-slate-800]="!showKeyInputs()"
                      [class.border-slate-700]="!showKeyInputs()"
                      [class.text-slate-300]="!showKeyInputs()">
                {{ showKeyInputs() ? 'شاردنەوە' : 'پیشاندان' }}
              </button>
            </div>

            @if (showKeyInputs()) {
              <div class="space-y-2.5 pt-2 border-t border-slate-800">
                <div>
                  <label for="mam-keys-textarea" class="block text-xs font-bold text-emerald-300 mb-1">کلیلی ناوخۆیی (یان چەند کلیلێک بە فاریزە):</label>
                  <textarea id="mam-keys-textarea" rows="3" [value]="rawKeysInput()" (input)="onRawKeysInput($event)"
                            placeholder="AIzaSy..." dir="ltr"
                            class="w-full p-3 rounded-xl bg-slate-900 border border-emerald-600/70 text-xs font-mono text-emerald-300"></textarea>
                </div>

                @if (keyTestStatus()) {
                  <div class="p-3 rounded-xl bg-slate-900 border border-slate-700 text-xs leading-6"
                       [class.text-emerald-400]="keyTestStatus().includes('✅')"
                       [class.border-emerald-500]="keyTestStatus().includes('✅')"
                       [class.text-amber-300]="!keyTestStatus().includes('✅')">
                    {{ keyTestStatus() }}
                  </div>
                }

                <button type="button" (click)="testKey.emit()" [disabled]="isTestingKey()"
                        class="min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5">
                  <span class="material-icons text-sm">fact_check</span>
                  <span>{{ isTestingKey() ? 'تاقیدەکرێتەوە...' : 'تاقیکردنەوەی کلیلی ناوخۆیی' }}</span>
                </button>
              </div>
            }
          </div>
        </div>

        <app-scholarly-diagnostics-panel />

        <div class="flex items-center justify-end gap-2 pt-2">
          <button type="button" (click)="saveSettings.emit()"
                  class="min-h-[42px] px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold">
            پاشەکەوتکردن و داخستن
          </button>
        </div>
      </div>
    </div>
  `
})
export class SettingsModalComponent {
  apiKeysCount = input.required<number>();
  selectedModel = input.required<string>();
  rawKeysInput = input.required<string>();
  keyTestStatus = input.required<string>();
  isTestingKey = input.required<boolean>();
  isDownloadingCodebasePdf = input.required<boolean>();
  codebaseDownloadStatus = input.required<string>();
  isProductionMode = input<boolean>(true);

  selectedModelChange = output<string>();
  rawKeysInputChange = output<string>();
  downloadCodebasePdf = output<boolean>();
  testKey = output<void>();
  saveSettings = output<void>();
  closeModal = output<void>();

  private readonly developerKeysOverride = signal<boolean | null>(null);
  readonly showKeyInputs = computed(() => {
    const override = this.developerKeysOverride();
    if (override !== null) return override;
    return !this.isProductionMode();
  });

  toggleDeveloperKeys(): void {
    this.developerKeysOverride.set(!this.showKeyInputs());
  }

  onModelChange(event: Event): void {
    const target = event.target as HTMLSelectElement | null;
    if (target) this.selectedModelChange.emit(target.value);
  }

  onRawKeysInput(event: Event): void {
    const target = event.target as HTMLTextAreaElement | null;
    if (target) this.rawKeysInputChange.emit(target.value);
  }
}
