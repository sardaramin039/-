import { Component, ChangeDetectionStrategy, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { ManuscriptSettings } from './services/settings';
import { GeminiRequestManagerService } from '../../services/gemini-request-manager.service';

@Component({
  selector: 'app-settings-feature',
  standalone: true,
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-col h-full bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <!-- Header -->
      <div class="flex items-center justify-between p-4 bg-slate-800/80 border-b border-slate-700/60 backdrop-blur-md">
        <div class="flex items-center gap-3">
          <div class="w-9 h-9 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 flex items-center justify-center text-slate-950 font-bold shadow-md shadow-amber-500/10">
            <mat-icon class="text-xl">settings</mat-icon>
          </div>
          <div>
            <h3 class="text-sm font-semibold text-slate-100">ڕێکخستنەکانی توێژینەوە و ژیریی دەستکرد</h3>
            <p class="text-xs text-slate-400">ناونیشان، خولانەوەی کلیلی API (Key Rotation) و مۆدێلی Gemini</p>
          </div>
        </div>
      </div>

      <!-- Settings Content -->
      <div class="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
        @if (settings(); as s) {
          <div class="space-y-1.5">
            <label for="manuscriptTitleInput" class="text-slate-300 font-medium">ناونیشانی توێژینەوە:</label>
            <input 
              id="manuscriptTitleInput"
              #titleInput
              type="text" 
              [value]="s.title" 
              (change)="update('title', titleInput.value)"
              class="w-full bg-slate-800 border border-slate-700 text-slate-100 rounded-xl p-2.5 focus:outline-none focus:border-amber-500 font-serif"
            />
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div class="space-y-1.5">
              <label for="disciplineInput" class="text-slate-300 font-medium">ڕشتەی زانستی:</label>
              <input 
                id="disciplineInput"
                #disciplineInput
                type="text" 
                [value]="s.discipline" 
                (change)="update('discipline', disciplineInput.value)"
                class="w-full bg-slate-800 border border-slate-700 text-slate-100 rounded-xl p-2.5 focus:outline-none focus:border-amber-500 font-serif"
              />
            </div>
            <div class="space-y-1.5">
              <label for="academicLevelInput" class="text-slate-300 font-medium">ئاستی ئەکادیمی:</label>
              <input 
                id="academicLevelInput"
                #levelInput
                type="text" 
                [value]="s.academicLevel" 
                (change)="update('academicLevel', levelInput.value)"
                class="w-full bg-slate-800 border border-slate-700 text-slate-100 rounded-xl p-2.5 focus:outline-none focus:border-amber-500 font-serif"
              />
            </div>
          </div>
        }

        <!-- Server-managed Gemini key and model selection -->
        <div class="pt-4 border-t border-slate-800 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-amber-400 flex items-center gap-1.5">
              <mat-icon class="!text-sm">vpn_key</mat-icon>
              کلیلی Gemini لە سێرڤەری پارێزراو
            </span>
            <span class="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full">
              {{ serverKeyStatus() }}
            </span>
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed">
            کلیلی API لەم فۆڕمەدا مەنووسە. لە فایلە نهێنییەکانی سێرڤەر (.env یان Secrets) بە GEMINI_API_KEY دایبنێ و سێرڤەرەکە نوێ بکەرەوە.
          </p>

          <div class="flex items-center justify-between gap-3 pt-1">
            <label class="text-slate-300 font-medium">مۆدێلی ژیریی دەستکرد (Gemini Model):</label>
            <div class="flex gap-2">
              <button
                type="button"
                (click)="geminiManager.setPreferredModel('gemini-4-hydrogen')"
                [class]="geminiManager.preferredModel() === 'gemini-4-hydrogen' 
                  ? 'bg-amber-600 text-white font-bold border-amber-500' 
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-750'"
                class="px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition">
                gemini-4-hydrogen
              </button>
              <button
                type="button"
                (click)="geminiManager.setPreferredModel('gemini-3.1-flash-lite')"
                [class]="geminiManager.preferredModel() === 'gemini-3.1-flash-lite' 
                  ? 'bg-amber-600 text-white font-bold border-amber-500' 
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-750'"
                class="px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition">
                gemini-3.1-flash-lite
              </button>
            </div>
          </div>
        </div>

      </div>
    </div>
  `
})
export class SettingsFeatureComponent {
  readonly geminiManager = inject(GeminiRequestManagerService);
  readonly serverKeyStatus = signal('پشکنین لە کاردایە');

  settings = input<ManuscriptSettings | null>(null);
  updateRequested = output<Partial<ManuscriptSettings>>();

  constructor() {
    void fetch('/api/gemini/key-status')
      .then(async response => {
        if (!response.ok) throw new Error('Gemini key status unavailable');
        return response.json() as Promise<{ configured?: boolean; keyCount?: number }>;
      })
      .then(result => this.serverKeyStatus.set(
        result.configured ? `ئامادە (${Number(result.keyCount) || 0})` : 'کلیل دانەنراوە'
      ))
      .catch(() => this.serverKeyStatus.set('دۆخ نەزانراوە'));
  }

  update(key: keyof ManuscriptSettings, value: string) {
    this.updateRequested.emit({ [key]: value });
  }
}
