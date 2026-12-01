import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { AcademicLevel } from '../../../models/level-profiles';
import { ThesisOutlineResponse } from '../../../services/gemini-structured-outline.service';
import { getChapterTypeLabel } from './outline-designer.helpers';

@Component({
  selector: 'app-outline-gemini-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-3">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-slate-300 mb-1">ناونیشانی تەواوی تێز (Thesis Title):</label>
            <input
              type="text"
              [value]="thesisTitle()"
              (input)="onTitleInput($event)"
              placeholder="بۆ نموونە: ژانری سەفەرنامە لە ئەدەبی هاوچەرخی کوردیدا؛ خوێندنەوەیەکی بونیادگەری"
              class="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 font-serif" />
          </div>

          <div class="grid grid-cols-3 gap-2">
            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">ئاستی ئەکادیمی:</label>
              <select
                [value]="selectedProfileLevel()"
                (change)="onLevelChange($event)"
                class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-serif">
                <option value="phd">دکتۆرا (٩٠،٠٠٠ وشە)</option>
                <option value="master">ماستەر (٤٥،٠٠٠ وشە)</option>
                <option value="bachelor">بەکالۆریۆس (١٢،٠٠٠ وشە)</option>
                <option value="school">قوتابخانە (٢،٢٠٠ وشە)</option>
              </select>
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">بواری پسپۆڕی:</label>
              <select
                [value]="academicDiscipline()"
                (change)="onDisciplineChange($event)"
                class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-serif">
                <option value="ئەدەب و زمان">ئەدەب و زمان</option>
                <option value="فەلسەفە و مێژوو">فەلسەفە و مێژوو</option>
                <option value="زانستە مرۆڤایەتییەکان">زانستە مرۆڤایەتییەکان</option>
                <option value="میتۆدی ئەزموونی و ئاماری">میتۆدی ئەزموونی و ئاماری</option>
              </select>
            </div>

            <div>
              <label class="block text-[11px] font-bold text-slate-300 mb-1">تێکڕای وشەکان:</label>
              <input
                type="number"
                [value]="targetWords()"
                (input)="onTargetWordsInput($event)"
                step="5000"
                min="10000"
                max="150000"
                class="w-full bg-slate-900 border border-slate-700 rounded-lg px-2 py-2 text-xs text-slate-200 font-mono focus:outline-none focus:border-purple-500" />
            </div>
          </div>
        </div>

        <div class="pt-2.5 border-t border-slate-800/80 space-y-2">
          <label class="block text-[11px] font-bold text-slate-300 flex items-center justify-between">
            <span>پرسیارەکانی توێژینەوە (پێویستە بەش و تەوەرەکان ڕاستەوخۆ وەڵامی بدەنەوە):</span>
            <span class="text-[10px] text-purple-400 font-mono">{{ researchQuestions().length }} پرسیار</span>
          </label>

          <div class="flex items-center gap-2">
            <input
              type="text"
              [value]="newQuestionInput()"
              (input)="onQuestionInput($event)"
              (keydown.enter)="addQuestion.emit()"
              placeholder="پرسیارێکی توێژینەوە بنووسە و Enter لێبدە..."
              class="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-serif" />
            <button
              type="button"
              (click)="addQuestion.emit()"
              class="px-3 py-1.5 bg-purple-700 hover:bg-purple-600 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 shadow-sm">
              <mat-icon class="!text-xs">add</mat-icon>
              <span>زیادکردن</span>
            </button>
          </div>

          @if (researchQuestions().length > 0) {
            <div class="space-y-1 pt-1">
              @for (q of researchQuestions(); track q; let qIdx = $index) {
                <div class="flex items-center justify-between bg-slate-900/90 px-3 py-1.5 rounded-lg border border-slate-800 text-xs">
                  <div class="flex items-center gap-2">
                    <span class="w-5 h-5 rounded-full bg-purple-950 text-purple-300 border border-purple-800 flex items-center justify-center text-[10px] font-bold font-mono">
                      {{ qIdx + 1 }}
                    </span>
                    <span class="text-slate-200 font-serif">{{ q }}</span>
                  </div>
                  <button
                    type="button"
                    (click)="removeQuestion.emit(qIdx)"
                    class="text-rose-400 hover:text-rose-300 transition cursor-pointer p-0.5"
                    title="سڕینەوەی ئەم پرسیارە">
                    <mat-icon class="!text-xs">close</mat-icon>
                  </button>
                </div>
              }
            </div>
          }
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-slate-800/80 flex-wrap gap-2">
          <span class="text-[11px] text-slate-400">
            پەیکەرەکە لەژێر یاسا زێڕینەکان و Smart Word Allocation (دەروازە ٦٠٠٠، ئەنجام ٣٥٠٠، تیۆری ٢٨٪، پراکتیکی ٣٦٪ + ٣٦٪) دادەڕێژرێت.
          </span>

          <button
            type="button"
            (click)="generateOutline.emit()"
            [disabled]="isGenerating()"
            class="px-5 py-2.5 bg-gradient-to-r from-purple-600 via-indigo-600 to-violet-700 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-lg disabled:opacity-50">
            @if (isGenerating()) {
              <mat-icon class="animate-spin !text-sm">sync</mat-icon>
              <span>شیکاریی چەمک و داڕشتنی پێڕست بە Gemini...</span>
            } @else {
              <mat-icon class="!text-sm text-purple-200">auto_awesome</mat-icon>
              <span>داڕشتنی پەیکەر بە Gemini Structured Output</span>
            }
          </button>
        </div>
      </div>

      @if (outline(); as out) {
        <div class="bg-slate-950 p-4 rounded-xl border border-purple-900/40 space-y-3">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2">
            <span class="text-xs font-bold text-purple-300 flex items-center gap-1.5">
              <mat-icon class="!text-sm">psychology</mat-icon>
              شیتەڵکردنی زانستیی ناونیشان پێش داڕشتن (Title Deconstruction):
            </span>
            <span class="text-[10px] px-2 py-0.5 rounded font-mono bg-purple-950 text-purple-200 border border-purple-800">
              {{ out.titleDeconstruction.researchNature === 'qualitative_textual' ? 'شیکاریی چۆنایەتی/دەقی' : 'شیکاریی چەندایەتی/ئاماری' }}
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800">
              <span class="text-[10px] text-slate-400 block font-bold">بابەتی سەرەکی (Core Subject):</span>
              <span class="text-slate-100 font-serif">{{ out.titleDeconstruction.coreSubject }}</span>
            </div>
            <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800">
              <span class="text-[10px] text-slate-400 block font-bold">ڕەهەندی یەکەم / بەشی ٢:</span>
              <span class="text-indigo-200 font-serif">{{ out.titleDeconstruction.dimensionOne }}</span>
            </div>
            <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800">
              <span class="text-[10px] text-slate-400 block font-bold">ڕەهەندی دووەم / بەشی ٣:</span>
              <span class="text-violet-200 font-serif">{{ out.titleDeconstruction.dimensionTwo }}</span>
            </div>
            <div class="bg-slate-900 p-2.5 rounded-lg border border-slate-800">
              <span class="text-[10px] text-slate-400 block font-bold">میتۆد و تیۆری / بەشی ١:</span>
              <span class="text-emerald-200 font-serif">{{ out.titleDeconstruction.methodologyAndTheory }}</span>
            </div>
          </div>
        </div>

        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <h4 class="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <mat-icon class="!text-sm text-indigo-400">format_list_numbered_rtl</mat-icon>
              پەیکەری ستوونی بەشەکان (Vertical Alignment):
            </h4>
            <span class="text-[11px] text-slate-400">کۆی بەشەکان: {{ out.chapters.length }} بەش</span>
          </div>

          <div class="space-y-3">
            @for (ch of out.chapters; track ch.id || $index) {
              <div class="bg-slate-950 p-3.5 rounded-xl border border-slate-800 space-y-2.5">
                <div class="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-900">
                  <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-950 text-indigo-300 border border-indigo-800">
                      {{ chapterTypeLabel(ch.chapterType) }}
                    </span>
                    <h5 class="text-xs font-bold text-slate-100 font-serif">{{ ch.title }}</h5>
                  </div>
                  <span class="text-[11px] text-slate-400 font-mono">{{ ch.targetWords }} وشە</span>
                </div>

                @if (ch.sections && ch.sections.length > 0) {
                  <div class="grid grid-cols-1 gap-2">
                    @for (sec of ch.sections; track sec.title) {
                      <div class="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800/80 space-y-1.5">
                        <div class="flex items-center justify-between text-xs">
                          <span class="font-bold text-slate-200 font-serif">{{ sec.title }}</span>
                          <span class="text-[10px] text-slate-500 font-mono">{{ sec.targetWords }} وشە</span>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1">
                          @for (sub of sec.subSections; track sub.code) {
                            <div class="bg-slate-950 p-2 rounded border border-slate-800 flex flex-col justify-between text-[11px] gap-1">
                              <div class="flex items-center gap-1.5">
                                <span class="px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 font-mono text-[10px] font-bold">
                                  {{ sub.code }}
                                </span>
                                <span class="text-slate-300 font-serif leading-tight">{{ sub.title }}</span>
                              </div>
                              <div class="flex items-center justify-between text-[9px] text-slate-500 pt-1 border-t border-slate-900">
                                <span>{{ sub.targetWords }} وشە</span>
                                <span class="text-emerald-400">{{ sub.status }}</span>
                              </div>
                            </div>
                          }
                        </div>
                      </div>
                    }
                  </div>
                } @else {
                  <div class="bg-slate-900/50 p-2.5 rounded-lg border border-slate-800/50 text-[11px] text-slate-400 flex items-center justify-between">
                    <span>سەقفی جێگیر بەپێی نەریتی ئەکادیمی (Fixed Cap - ڕێوڕەسمی دەستپێک یان کۆتایی)</span>
                    <span class="text-emerald-400 font-mono font-bold">{{ ch.targetWords }} وشە</span>
                  </div>
                }
              </div>
            }
          </div>
        </div>

        <div class="flex items-center justify-between pt-3 border-t border-slate-800">
          <span class="text-xs text-slate-400">
            بە پەسەندکردن، تەواوی بەشەکانی دەستنووس نوێ دەکرێنەوە و بەپێی ئەم پەیکەرە ڕێکدەخرێن.
          </span>

          <button
            type="button"
            (click)="applyOutline.emit()"
            class="px-5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer shadow-md">
            <mat-icon class="!text-sm">done_all</mat-icon>
            <span>جێبەجێکردنی ئەم پەیکەرە لە دەستنووسدا</span>
          </button>
        </div>
      }
    </div>
  `
})
export class OutlineGeminiPanelComponent {
  thesisTitle = input.required<string>();
  selectedProfileLevel = input.required<AcademicLevel>();
  academicDiscipline = input.required<string>();
  targetWords = input.required<number>();
  researchQuestions = input.required<string[]>();
  newQuestionInput = input.required<string>();
  isGenerating = input<boolean>(false);
  outline = input<ThesisOutlineResponse | null>(null);

  thesisTitleChange = output<string>();
  levelChange = output<string>();
  disciplineChange = output<string>();
  targetWordsChange = output<number>();
  newQuestionInputChange = output<string>();
  addQuestion = output<void>();
  removeQuestion = output<number>();
  generateOutline = output<void>();
  applyOutline = output<void>();

  readonly chapterTypeLabel = getChapterTypeLabel;

  onTitleInput(event: Event): void {
    this.thesisTitleChange.emit((event.target as HTMLInputElement).value);
  }
  onLevelChange(event: Event): void {
    this.levelChange.emit((event.target as HTMLSelectElement).value);
  }
  onDisciplineChange(event: Event): void {
    this.disciplineChange.emit((event.target as HTMLSelectElement).value);
  }
  onTargetWordsInput(event: Event): void {
    this.targetWordsChange.emit(Number((event.target as HTMLInputElement).value) || 0);
  }
  onQuestionInput(event: Event): void {
    this.newQuestionInputChange.emit((event.target as HTMLInputElement).value);
  }
}
