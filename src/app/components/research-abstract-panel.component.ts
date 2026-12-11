import { Component, ChangeDetectionStrategy, input, output, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';

export interface AbstractPartInput {
  id: number;
  title: string;
  content: string;
  summary?: string;
  subBranches?: string[];
}

export interface GeneratedResearchAbstract {
  kurdishAbstract: string;
  englishAbstract: string;
  keywordsKurdish: string[];
  keywordsEnglish: string[];
  methodologyHighlight: string;
  notes?: string;
}

@Component({
  selector: 'app-research-abstract-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4 whitespace-normal">
      <div class="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="text-slate-200 font-bold">
            ئامادەکردنی خۆکاری پوختەی توێژینەوە (IMRaD Research Abstract)
          </div>
          <div class="text-slate-400">
            {{ projectTitle() || 'پڕۆژەی بێ ناونیشان' }} · {{ subject() || 'بوار دیارینەکراوە' }} · {{ academicLevel() }}
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <label for="abstract-summary-input" class="text-xs font-bold text-slate-300">
              پوختەی ناوەڕۆکی پڕۆژە (بە شێوەی خۆکار لە بەشەکان یان پێڕست دەهێنرێت، دەتوانیت دەستکاریشی بکەیت):
            </label>
            <button type="button" (click)="populateFromProject()"
                    class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 flex items-center gap-1 whitespace-nowrap">
              <mat-icon class="text-sm">refresh</mat-icon><span>وەرگرتنەوە لە پڕۆژە</span>
            </button>
          </div>
          <textarea id="abstract-summary-input" rows="4" [value]="contentSummary()" (input)="contentSummary.set(readVal($event))"
                    placeholder="ناونیشانی بەشەکان یان کورتەی بابەت و دەرئەنجامە سەرەکییەکان لێرە بنووسە..."
                    class="w-full p-3 rounded-xl bg-slate-950 border border-slate-700 text-xs text-slate-100 leading-6 focus:border-emerald-500 focus:outline-none"></textarea>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-1 p-1 bg-slate-950 rounded-lg border border-slate-800">
            <button type="button" (click)="languageMode.set('bilingual')"
                    class="px-3 py-1 rounded text-xs font-bold"
                    [class.bg-emerald-700]="languageMode() === 'bilingual'" [class.text-white]="languageMode() === 'bilingual'"
                    [class.text-slate-400]="languageMode() !== 'bilingual'">کوردی + ئینگلیزی</button>
            <button type="button" (click)="languageMode.set('kurdish')"
                    class="px-3 py-1 rounded text-xs font-bold"
                    [class.bg-emerald-700]="languageMode() === 'kurdish'" [class.text-white]="languageMode() === 'kurdish'"
                    [class.text-slate-400]="languageMode() !== 'kurdish'">تەنها کوردی</button>
            <button type="button" (click)="languageMode.set('english')"
                    class="px-3 py-1 rounded text-xs font-bold"
                    [class.bg-emerald-700]="languageMode() === 'english'" [class.text-white]="languageMode() === 'english'"
                    [class.text-slate-400]="languageMode() !== 'english'">تەنها ئینگلیزی</button>
          </div>

          <button type="button" (click)="generateAbstract()" [disabled]="isGenerating()"
                  class="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap">
            <mat-icon class="text-sm">{{ isGenerating() ? 'hourglass_top' : 'auto_awesome' }}</mat-icon>
            <span>{{ isGenerating() ? 'خەریکی دروستکردنی پوختە...' : 'دروستکردنی پوختەی ئەکادیمی بە Gemini' }}</span>
          </button>
        </div>
      </div>

      @if (errorMessage()) {
        <div class="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">{{ errorMessage() }}</div>
      }

      @if (generated(); as abs) {
        <div class="p-4 rounded-xl bg-slate-900 border border-emerald-500/30 space-y-4 text-xs leading-7 text-slate-200">
          @if (languageMode() !== 'english' && abs.kurdishAbstract) {
            <div class="space-y-2">
              <h4 class="text-sm font-bold text-emerald-300">پوختەی توێژینەوە (کوردی)</h4>
              <p class="leading-7 text-slate-100">{{ abs.kurdishAbstract }}</p>
              @if (abs.keywordsKurdish.length > 0) {
                <p class="text-slate-300">
                  <strong class="text-amber-300">کلیلەوشەکان:</strong> {{ abs.keywordsKurdish.join(' · ') }}
                </p>
              }
            </div>
          }

          @if (languageMode() !== 'kurdish' && abs.englishAbstract) {
            <div dir="ltr" class="space-y-2 pt-3 border-t border-slate-800 text-left">
              <h4 class="text-sm font-bold text-sky-300">Research Abstract (English)</h4>
              <p class="leading-7 text-slate-100">{{ abs.englishAbstract }}</p>
              @if (abs.keywordsEnglish.length > 0) {
                <p class="text-slate-300">
                  <strong class="text-amber-300">Keywords:</strong> {{ abs.keywordsEnglish.join(' · ') }}
                </p>
              }
            </div>
          }

          <div class="pt-3 border-t border-slate-800 space-y-1.5">
            <div><strong class="text-amber-300">ڕۆڵی میتۆدۆلۆژیا:</strong> {{ abs.methodologyHighlight }}</div>
            @if (abs.notes) {
              <div class="text-slate-300"><strong class="text-slate-200">تێبینیی زانستی:</strong> {{ abs.notes }}</div>
            }
          </div>

          <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" (click)="copyFormatted()"
                    class="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 text-xs font-bold flex items-center gap-1 whitespace-nowrap">
              <mat-icon class="text-sm">content_copy</mat-icon><span>{{ copyLabel() }}</span>
            </button>
            <button type="button" (click)="applyAsChapter()"
                    class="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1 whitespace-nowrap">
              <mat-icon class="text-sm">playlist_add</mat-icon><span>زیادکردن وەک بەشی پوختە</span>
            </button>
          </div>
        </div>
      }
    </div>
  `
})
export class ResearchAbstractPanelComponent implements OnInit {
  projectTitle = input<string>('');
  subject = input<string>('');
  researchMethod = input<string>('');
  academicLevel = input<string>('دکتۆرا');
  writingType = input<string>('توێژینەوەی زانستی');
  parts = input<AbstractPartInput[]>([]);

  applyAbstract = output<string>();

  contentSummary = signal<string>('');
  languageMode = signal<'bilingual' | 'kurdish' | 'english'>('bilingual');
  isGenerating = signal<boolean>(false);
  errorMessage = signal<string>('');
  generated = signal<GeneratedResearchAbstract | null>(null);
  copyLabel = signal<string>('کۆپیکردنی پوختە');

  ngOnInit(): void {
    this.populateFromProject();
  }

  readVal(event: Event): string {
    return (event.target as HTMLTextAreaElement | null)?.value || '';
  }

  populateFromProject(): void {
    const items = this.parts();
    const written = items.filter((p) => (p.content || '').trim().length > 0);
    if (written.length > 0) {
      const digest = written
        .map((p) => {
          const snippet = (p.summary || p.content || '').replace(/\s+/g, ' ').trim().slice(0, 700);
          return `${p.title}: ${snippet}`;
        })
        .join('\n');
      this.contentSummary.set(digest.slice(0, 8000));
      return;
    }
    if (items.length > 0) {
      const outlineDigest = items
        .map((p) => {
          const branches = (p.subBranches || []).filter(Boolean).join('، ');
          return branches ? `${p.title} (${branches})` : p.title;
        })
        .join('\n');
      this.contentSummary.set(outlineDigest.slice(0, 4000));
      return;
    }
    if (this.projectTitle().trim()) {
      this.contentSummary.set(`ناونیشان: ${this.projectTitle()} | بوار: ${this.subject()} | میتۆد: ${this.researchMethod()}`);
    }
  }

  async generateAbstract(): Promise<void> {
    if (!this.projectTitle().trim() && !this.contentSummary().trim()) {
      this.errorMessage.set('تکایە ناونیشانی پڕۆژە یان پوختەی ناوەڕۆک بنووسە.');
      return;
    }
    this.isGenerating.set(true);
    this.errorMessage.set('');
    try {
      const res = await fetch('/api/gemini/generate-abstract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectTitle: this.projectTitle(),
          subject: this.subject(),
          researchMethod: this.researchMethod(),
          academicLevel: this.academicLevel(),
          writingType: this.writingType(),
          contentSummary: this.contentSummary(),
          languageMode: this.languageMode()
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        abstract?: GeneratedResearchAbstract;
        error?: string;
      };
      if (!res.ok || !data.success || !data.abstract) {
        throw new Error(data.error || `سێرڤەر بە کۆدی ${res.status} وەڵامی دایەوە.`);
      }
      this.generated.set(data.abstract);
    } catch (err: unknown) {
      this.errorMessage.set(err instanceof Error ? err.message : 'دروستکردنی پوختە سەرکەوتوو نەبوو.');
    } finally {
      this.isGenerating.set(false);
    }
  }

  private formatAbstractBlock(abs: GeneratedResearchAbstract): string {
    const sections: string[] = [];
    if (this.languageMode() !== 'english' && abs.kurdishAbstract) {
      sections.push(`### پوختەی توێژینەوە\n${abs.kurdishAbstract}`);
      if (abs.keywordsKurdish.length > 0) sections.push(`کلیلەوشەکان: ${abs.keywordsKurdish.join('، ')}`);
    }
    if (this.languageMode() !== 'kurdish' && abs.englishAbstract) {
      sections.push(`### Abstract\n${abs.englishAbstract}`);
      if (abs.keywordsEnglish.length > 0) sections.push(`Keywords: ${abs.keywordsEnglish.join(', ')}`);
    }
    return sections.join('\n\n');
  }

  async copyFormatted(): Promise<void> {
    const abs = this.generated();
    if (!abs || typeof navigator === 'undefined' || !navigator.clipboard) return;
    await navigator.clipboard.writeText(this.formatAbstractBlock(abs)).catch(() => {});
    this.copyLabel.set('کۆپی کرا');
    setTimeout(() => this.copyLabel.set('کۆپیکردنی پوختە'), 2000);
  }

  applyAsChapter(): void {
    const abs = this.generated();
    if (!abs) return;
    this.applyAbstract.emit(this.formatAbstractBlock(abs));
  }
}
