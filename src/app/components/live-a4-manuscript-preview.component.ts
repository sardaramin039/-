import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import type { RealDocxExportInput, RealDocxPartInput } from '../services/real-docx-exporter.service';
import { resolveUniversityTemplate } from '../services/university-templates.helper';
import { extractChapterFootnoteDefinitions } from '../services/export-footnotes-extractor.helper';
import {
  parseMarkdownBlocks,
  parseMarkdownInline,
  type ExportInlineToken,
  type ExportMarkdownBlock,
} from '../services/export-markdown-parser.helper';

export interface PreviewPageModel {
  id: string;
  label: string;
  kind: 'cover' | 'toc' | 'chapter' | 'bibliography';
  chapterTitle?: string;
  blocks?: ExportMarkdownBlock[];
  footnotes?: Array<{ num: number; text: string }>;
  tocItems?: Array<{ title: string; wordCount: number; subs: string[] }>;
  bibliographyItems?: string[];
}

export function buildLiveA4PreviewPages(exportInput: RealDocxExportInput): PreviewPageModel[] {
  const written = (exportInput.parts || []).filter((p) => (p.content || '').trim().length > 0);
  if (written.length === 0) return [];

  const pages: PreviewPageModel[] = [];

  if (exportInput.coverPageMode) {
    pages.push({
      id: 'cover',
      label: 'بەرگی فەرمی',
      kind: 'cover',
    });
  }

  pages.push({
    id: 'toc',
    label: 'پێڕست',
    kind: 'toc',
    tocItems: written.map((p) => ({
      title: p.title,
      wordCount: p.wordCount || 0,
      subs: extractPartSubHeadings(p),
    })),
  });

  written.forEach((part, idx) => {
    const extracted = extractChapterFootnoteDefinitions(part.content || '', part.sourcesLedger);
    const body = extracted.extractedCount > 0 ? extracted.cleanedContent : (part.content || '');
    const footnotes = Array.from(extracted.definitions.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([num, text]) => ({ num, text }));

    pages.push({
      id: `chapter_${part.id}`,
      label: `بەشی ${idx + 1}`,
      kind: 'chapter',
      chapterTitle: part.title,
      blocks: parseMarkdownBlocks(body),
      footnotes,
    });
  });

  const bib = collectPreviewSources(written);
  if (bib.length > 0) {
    pages.push({
      id: 'bibliography',
      label: 'سەرچاوەکان',
      kind: 'bibliography',
      bibliographyItems: bib,
    });
  }

  return pages;
}

function extractPartSubHeadings(part: RealDocxPartInput): string[] {
  const found: string[] = [];
  for (const line of (part.content || '').split('\n')) {
    const m = line.trim().match(/^#{2,3}\s+(.+)$/);
    if (!m) continue;
    const h = m[1].replace(/\*\*/g, '').trim();
    if (!h || /^(?:پەراوێزەکانی\s+ئەم\s+بەشە|لیستی\s+سەرچاوە|سەرچاوە\s+بەکارهاتووەکان|References|Bibliography)/i.test(h)) {
      continue;
    }
    found.push(h);
  }
  if (found.length > 0) return found.slice(0, 6);
  return (part.subBranches || []).map((b, i) => `${part.id}.${i + 1} ${b.replace(/^[\d٠-٩]+(?:\.[\d٠-٩]+)*\s*[-–:.]?\s*/, '').trim()}`);
}

function collectPreviewSources(parts: RealDocxPartInput[]): string[] {
  const seen = new Map<string, string>();
  for (const part of parts) {
    for (const rawLine of (part.sourcesLedger || '').split('\n')) {
      const cleaned = rawLine.replace(/^[-•*\d٠-٩]+[\.\)\-–]?\s*/, '').trim();
      if (cleaned.length < 10) continue;
      const key = cleaned.toLowerCase().slice(0, 120);
      if (!seen.has(key)) seen.set(key, cleaned);
    }
  }
  return Array.from(seen.values());
}

@Component({
  selector: 'app-live-a4-manuscript-preview',
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div dir="rtl" class="space-y-4">
      @if (pages().length === 0) {
        <div class="p-8 rounded-2xl bg-slate-950 border border-slate-800 text-center text-xs text-slate-400">
          هێشتا هیچ بەشێک نەنووسراوە بۆ پێشبینینی لاپەڕەی A4. سەرەتا لانی کەم بەشێک بنووسە.
        </div>
      } @else {
        <!-- Top Template & Pagination Strip -->
        <div class="p-3 rounded-2xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div class="text-slate-300 flex flex-wrap items-center gap-2">
            <span class="font-bold text-emerald-300">{{ template().nameKu }}</span>
            <span class="text-slate-600">·</span>
            <span class="font-mono tabular-nums text-[11px] text-slate-400">
              پەراوێز: ڕاست {{ template().marginCm.right }}cm · چەپ {{ template().marginCm.left }}cm · سەر {{ template().marginCm.top }}cm
            </span>
            <span class="text-slate-600">·</span>
            <span class="text-[11px] text-slate-400">{{ template().fontFamily }} ({{ template().bodyFontSizePt }}pt)</span>
          </div>

          <div class="flex items-center gap-1.5">
            @for (z of [75, 90, 100]; track z) {
              <button type="button" (click)="zoomPercent.set(z)"
                      class="min-h-[30px] px-2 py-1 rounded-lg text-[11px] font-mono tabular-nums font-bold border transition cursor-pointer"
                      [class.bg-emerald-600]="zoomPercent() === z"
                      [class.border-emerald-400]="zoomPercent() === z"
                      [class.text-white]="zoomPercent() === z"
                      [class.bg-slate-900]="zoomPercent() !== z"
                      [class.border-slate-700]="zoomPercent() !== z"
                      [class.text-slate-300]="zoomPercent() !== z">
                {{ z }}%
              </button>
            }
          </div>
        </div>

        <!-- Page Navigation Chips -->
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-1.5">
            @for (pg of pages(); track pg.id; let idx = $index) {
              <button type="button" (click)="activePageIndex.set(idx)"
                      class="min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer"
                      [class.bg-amber-600]="safePageIndex() === idx"
                      [class.border-amber-400]="safePageIndex() === idx"
                      [class.text-white]="safePageIndex() === idx"
                      [class.bg-slate-950]="safePageIndex() !== idx"
                      [class.border-slate-800]="safePageIndex() !== idx"
                      [class.text-slate-300]="safePageIndex() !== idx">
                {{ idx + 1 }}. {{ pg.label }}
              </button>
            }
          </div>
          <div class="flex items-center gap-1.5">
            <button type="button" (click)="prevPage()" [disabled]="safePageIndex() === 0"
                    class="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-white cursor-pointer">
              پێشوو
            </button>
            <span class="text-xs font-mono tabular-nums text-slate-400 px-1">{{ safePageIndex() + 1 }} / {{ pages().length }}</span>
            <button type="button" (click)="nextPage()" [disabled]="safePageIndex() >= pages().length - 1"
                    class="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-white cursor-pointer">
              دواتر
            </button>
          </div>
        </div>

        <!-- Scaled A4 Sheet -->
        @if (activePage(); as pg) {
          <div class="p-3 sm:p-5 rounded-2xl bg-slate-950 border border-slate-800 overflow-x-auto">
            <article class="mx-auto bg-white text-slate-900 shadow-lg border border-slate-300 flex flex-col justify-between transition-all"
                     [style.width.px]="scaledWidthPx()"
                     [style.minHeight.px]="scaledMinHeightPx()"
                     [style.paddingTop.px]="cmToPreviewPx(template().marginCm.top)"
                     [style.paddingRight.px]="cmToPreviewPx(template().marginCm.right)"
                     [style.paddingBottom.px]="cmToPreviewPx(template().marginCm.bottom)"
                     [style.paddingLeft.px]="cmToPreviewPx(template().marginCm.left)"
                     [style.fontFamily]="template().fontFamily + ', Noto Naskh Arabic, serif'">
              <div>
                <header class="border-b border-slate-200 pb-1.5 mb-5 flex items-center justify-between text-[10px] text-slate-500">
                  <span class="truncate">{{ exportInput().projectTitle || 'تێزی زانستی' }}</span>
                  <span class="font-mono tabular-nums">A4 · {{ template().nameKu }}</span>
                </header>

                @switch (pg.kind) {
                  @case ('cover') {
                    <div class="text-center py-10 px-6 rounded-xl border-4 border-double space-y-6"
                         [style.borderColor]="'#' + template().accentHex">
                      <p class="text-xs text-slate-600 font-semibold">{{ template().headerBannerKu }}</p>
                      <h3 class="text-lg font-black" [style.color]="'#' + template().accentHex">
                        {{ exportInput().universityName || template().nameKu }}
                      </h3>
                      <p class="text-xs text-slate-600">
                        {{ exportInput().writingType }} — ئاستی: {{ exportInput().academicLevel }} ({{ exportInput().subject }})
                      </p>
                      <h1 class="text-2xl font-black text-slate-950 py-6 leading-relaxed">
                        {{ exportInput().projectTitle || 'ناونیشانی تێز' }}
                      </h1>
                      @if (exportInput().researcherName) {
                        <p class="text-sm font-bold text-slate-800">ئامادەکردنی توێژەر: {{ exportInput().researcherName }}</p>
                      }
                      @if (exportInput().supervisorName) {
                        <p class="text-sm font-bold text-slate-800">سەرپەرشتیاری زانستی: {{ exportInput().supervisorName }}</p>
                      }
                      <p class="text-sm font-bold pt-4" [style.color]="'#' + template().accentHex">
                        ساڵی ئەکادیمی: {{ exportInput().publishYear || '٢٠٢٦' }}
                      </p>
                    </div>
                  }

                  @case ('toc') {
                    <div class="space-y-4">
                      <h2 class="text-lg font-black border-b-2 pb-1.5"
                          [style.color]="'#' + template().accentHex"
                          [style.borderColor]="'#' + template().accentHex">
                        پێڕستی بەش و لقەکان
                      </h2>
                      <ul class="space-y-3 text-xs leading-6">
                        @for (item of pg.tocItems || []; track item.title) {
                          <li>
                            <div class="flex items-center justify-between font-bold text-slate-900">
                              <span>• {{ item.title }}</span>
                              <span class="font-mono tabular-nums text-[11px] text-slate-500">({{ item.wordCount }} وشە)</span>
                            </div>
                            @if (item.subs.length > 0) {
                              <ul class="pr-5 mt-1 space-y-0.5 text-[11px] text-slate-600">
                                @for (sub of item.subs; track sub) {
                                  <li>◦ {{ sub }}</li>
                                }
                              </ul>
                            }
                          </li>
                        }
                      </ul>
                    </div>
                  }

                  @case ('bibliography') {
                    <div class="space-y-4">
                      <h2 class="text-lg font-black border-r-4 pr-3"
                          [style.color]="'#' + template().accentHex"
                          [style.borderColor]="'#' + template().accentHex">
                        لیستی سەرچاوەکان و ژێدەرەکان
                      </h2>
                      <ol class="space-y-2 text-xs leading-7 text-slate-800 list-decimal pr-5">
                        @for (src of pg.bibliographyItems || []; track src) {
                          <li>{{ src }}</li>
                        }
                      </ol>
                    </div>
                  }

                  @case ('chapter') {
                    <div class="space-y-3">
                      <h2 class="text-lg font-black border-r-4 pr-3 mb-4"
                          [style.color]="'#' + template().accentHex"
                          [style.borderColor]="'#' + template().accentHex">
                        {{ pg.chapterTitle }}
                      </h2>
                      <div class="space-y-2.5 text-[13px] leading-7 text-slate-900 text-justify">
                        @for (blk of pg.blocks || []; track $index) {
                          @switch (blk.kind) {
                            @case ('heading') {
                              <h3 class="font-black pt-2"
                                  [style.color]="'#' + template().accentHex"
                                  [class.text-base]="blk.level <= 2"
                                  [class.text-sm]="blk.level > 2">
                                {{ blk.text }}
                              </h3>
                            }
                            @case ('paragraph') {
                              <p class="indent-5">
                                @for (tok of tokens(blk.text); track $index) {
                                  @switch (tok.kind) {
                                    @case ('bold') { <strong>{{ tok.text }}</strong> }
                                    @case ('italic') { <em>{{ tok.text }}</em> }
                                    @case ('bold-italic') { <strong><em>{{ tok.text }}</em></strong> }
                                    @case ('code') { <code class="bg-slate-100 px-1 rounded text-[11px] font-mono">{{ tok.text }}</code> }
                                    @case ('sup') { <sup class="font-bold text-[10px] mx-0.5" [style.color]="'#' + template().accentHex">{{ tok.text }}</sup> }
                                    @case ('link') { <a [href]="tok.url" target="_blank" rel="noopener noreferrer" class="underline text-sky-700">{{ tok.label }}</a> }
                                    @case ('text') { <span>{{ tok.text }}</span> }
                                  }
                                }
                              </p>
                            }
                            @case ('blockquote') {
                              <blockquote class="border-r-4 pr-3 py-1 bg-slate-50 text-slate-700 italic space-y-1"
                                          [style.borderColor]="'#' + template().accentHex">
                                @for (line of blk.lines; track $index) {
                                  <p>{{ line }}</p>
                                }
                              </blockquote>
                            }
                            @case ('unordered-list') {
                              <ul class="list-disc pr-5 space-y-1">
                                @for (item of blk.items; track $index) { <li>{{ item }}</li> }
                              </ul>
                            }
                            @case ('ordered-list') {
                              <ol class="space-y-1 pr-4">
                                @for (item of blk.items; track $index) {
                                  <li><strong class="ml-1">{{ item.marker }}</strong>{{ item.text }}</li>
                                }
                              </ol>
                            }
                            @case ('table') {
                              <table class="w-full border-collapse text-[11px] my-2">
                                <thead>
                                  <tr>
                                    @for (cell of blk.rows[0] || []; track $index) {
                                      <th class="border border-slate-300 bg-slate-100 px-2 py-1 font-bold text-slate-900">{{ cell }}</th>
                                    }
                                  </tr>
                                </thead>
                                <tbody>
                                  @for (row of blk.rows.slice(1); track $index) {
                                    <tr>
                                      @for (cell of row; track $index) {
                                        <td class="border border-slate-300 px-2 py-1 text-center">{{ cell }}</td>
                                      }
                                    </tr>
                                  }
                                </tbody>
                              </table>
                            }
                            @case ('codeblock') {
                              <pre dir="ltr" class="bg-slate-100 border border-slate-300 p-2 rounded text-[11px] font-mono overflow-x-auto">{{ blk.code }}</pre>
                            }
                            @case ('hr') {
                              <hr class="border-slate-300 my-2" />
                            }
                          }
                        }
                      </div>

                      @if ((pg.footnotes || []).length > 0) {
                        <aside class="mt-6 pt-3 border-t border-slate-300 space-y-1 text-[11px] leading-5 text-slate-700">
                          <div class="font-bold text-slate-500 text-[10px]">پەراوێزەکانی پەڕە:</div>
                          @for (fn of pg.footnotes || []; track fn.num) {
                            <div>
                              <span class="font-bold font-mono tabular-nums ml-1" [style.color]="'#' + template().accentHex">[{{ fn.num }}]</span>
                              <span>{{ fn.text }}</span>
                            </div>
                          }
                        </aside>
                      }
                    </div>
                  }
                }
              </div>

              <footer class="mt-8 pt-2 border-t border-slate-200 text-center text-[10px] font-mono tabular-nums text-slate-500">
                لاپەڕە {{ safePageIndex() + 1 }} لە {{ pages().length }}
              </footer>
            </article>
          </div>
        }
      }
    </div>
  `,
})
export class LiveA4ManuscriptPreviewComponent {
  exportInput = input.required<RealDocxExportInput>();
  zoomPercent = signal<number>(90);
  activePageIndex = signal<number>(0);

  readonly template = computed(() =>
    resolveUniversityTemplate(this.exportInput().universityTemplateId || this.exportInput().universityName)
  );
  readonly pages = computed(() => buildLiveA4PreviewPages(this.exportInput()));
  readonly safePageIndex = computed(() => {
    const len = this.pages().length;
    if (len === 0) return 0;
    return Math.min(Math.max(0, this.activePageIndex()), len - 1);
  });
  readonly activePage = computed(() => this.pages()[this.safePageIndex()] ?? null);

  readonly scaledWidthPx = computed(() => Math.round((680 * this.zoomPercent()) / 100));
  readonly scaledMinHeightPx = computed(() => Math.round((962 * this.zoomPercent()) / 100));

  cmToPreviewPx(cm: number): number {
    return Math.round(((cm * 22) * this.zoomPercent()) / 100);
  }

  tokens(text: string): ExportInlineToken[] {
    return parseMarkdownInline(text);
  }

  prevPage(): void {
    this.activePageIndex.set(Math.max(0, this.safePageIndex() - 1));
  }

  nextPage(): void {
    this.activePageIndex.set(Math.min(this.pages().length - 1, this.safePageIndex() + 1));
  }
}
