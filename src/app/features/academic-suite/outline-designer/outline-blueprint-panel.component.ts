import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { LEVEL_PROFILES, AcademicLevel } from '../../../models/level-profiles';
import { AcademicBlueprint } from '../../../services/BlueprintAndOutlineAgent';

@Component({
  selector: 'app-outline-blueprint-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="bg-slate-950 p-4 rounded-xl border border-slate-800 space-y-3">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <span class="text-xs font-bold text-slate-200 flex items-center gap-1.5">
            <mat-icon class="!text-sm text-purple-400">psychology</mat-icon>
            <span>ئەندازیاریی تێز و پێڕست بە پێوەری زێڕینی ٤ ئاستەکە (Blueprint & Outline Agent)</span>
          </span>
          <span class="text-[11px] px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800 font-mono">
            Micro-Topics Overlap Prevention
          </span>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
          @for (lvl of academicLevelsList; track lvl) {
            @let p = levelProfiles[lvl];
            <button
              type="button"
              (click)="selectProfile.emit(lvl)"
              [class.ring-2]="selectedProfileLevel() === lvl"
              [class.ring-purple-500]="selectedProfileLevel() === lvl"
              [class.bg-purple-950]="selectedProfileLevel() === lvl"
              [class.border-purple-600]="selectedProfileLevel() === lvl"
              [class.bg-slate-900]="selectedProfileLevel() !== lvl"
              [class.border-slate-800]="selectedProfileLevel() !== lvl"
              class="p-2 rounded-lg border text-right cursor-pointer transition">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-slate-100">{{ p.kurdishTitle.split('(')[0] }}</span>
                <span class="text-[10px] font-mono text-purple-300 font-bold">{{ p.structure.totalWords.toLocaleString() }}</span>
              </div>
              <span class="text-[10px] text-slate-400 block mt-0.5">{{ p.structure.coreChaptersCount }} بەش • {{ p.structure.sectionsPerChapter * p.structure.subSectionsPerSection }} لق</span>
            </button>
          }
        </div>

        <div class="space-y-2 pt-2 border-t border-slate-800/80">
          <label class="block text-xs font-bold text-slate-300">ناونیشانی لێکۆڵینەوە یان پڕۆژەی تێز:</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              [value]="thesisTitle()"
              (input)="onTitleInput($event)"
              placeholder="ناونیشانی تێز یان ڕاپۆرت بنووسە..."
              class="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 font-serif" />
            <button
              type="button"
              (click)="generateBlueprint.emit()"
              [disabled]="isGenerating()"
              class="px-4 py-2 bg-gradient-to-r from-purple-600 via-indigo-600 to-violet-600 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-xs rounded-lg transition flex items-center justify-center gap-2 cursor-pointer shadow-lg disabled:opacity-50">
              @if (isGenerating()) {
                <mat-icon class="!text-sm animate-spin">autorenew</mat-icon>
                <span>خەریکی داڕشتنی نەخشەی ئەندازیارییە...</span>
              } @else {
                <mat-icon class="!text-sm">auto_awesome</mat-icon>
                <span>دروستکردنی نەخشەی ئەندازیاری (Generate Blueprint)</span>
              }
            </button>
          </div>
        </div>
      </div>

      @if (blueprint(); as bp) {
        <div class="bg-slate-950 p-4 rounded-xl border border-purple-900/60 shadow-xl space-y-4">
          <div class="flex items-center justify-between border-b border-slate-800 pb-2 flex-wrap gap-2">
            <div class="flex items-center gap-1">
              <button
                type="button"
                (click)="activeTabChange.emit('chapters')"
                [class.bg-purple-600]="activeTab() === 'chapters'"
                [class.text-white]="activeTab() === 'chapters'"
                [class.text-slate-400]="activeTab() !== 'chapters'"
                class="px-3 py-1 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer">
                <mat-icon class="!text-xs">view_list</mat-icon>
                <span>پەیکەری بەش و لقەکان ({{ bp.chapters.length }} بەش)</span>
              </button>
              <button
                type="button"
                (click)="activeTabChange.emit('analysis')"
                [class.bg-purple-600]="activeTab() === 'analysis'"
                [class.text-white]="activeTab() === 'analysis'"
                [class.text-slate-400]="activeTab() !== 'analysis'"
                class="px-3 py-1 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer">
                <mat-icon class="!text-xs">query_stats</mat-icon>
                <span>شیکاریی ڕەهەندەکانی ناونیشان</span>
              </button>
              <button
                type="button"
                (click)="activeTabChange.emit('front_matter')"
                [class.bg-purple-600]="activeTab() === 'front_matter'"
                [class.text-white]="activeTab() === 'front_matter'"
                [class.text-slate-400]="activeTab() !== 'front_matter'"
                class="px-3 py-1 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer">
                <mat-icon class="!text-xs">article</mat-icon>
                <span>دەروازە و پوختەکان</span>
              </button>
            </div>

            <button
              type="button"
              (click)="applyToManuscript.emit()"
              class="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow">
              <mat-icon class="!text-xs">library_add_check</mat-icon>
              <span>جێبەجێکردن لەناو دەستنووس (Apply to Manuscript)</span>
            </button>
          </div>

          @if (activeTab() === 'chapters') {
            <div class="space-y-3">
              @for (ch of bp.chapters; track ch.title; let chIdx = $index) {
                <div class="bg-slate-900 rounded-xl border border-slate-800 p-3 space-y-2">
                  <div class="flex items-center justify-between pb-2 border-b border-slate-800/80">
                    <div class="flex items-center gap-2">
                      <span class="w-6 h-6 rounded-full bg-purple-900/60 text-purple-300 font-mono text-xs flex items-center justify-center font-bold">
                        {{ chIdx + 1 }}
                      </span>
                      <span class="text-xs font-bold text-slate-100 font-serif">{{ ch.title }}</span>
                      <span class="text-[10px] px-2 py-0.5 rounded bg-slate-950 text-slate-400 border border-slate-800 font-mono">
                        {{ ch.chapterType }}
                      </span>
                    </div>
                    <span class="text-xs font-bold font-mono text-purple-300 bg-purple-950/80 px-2 py-0.5 rounded border border-purple-800/60">
                      {{ ch.targetWords.toLocaleString() }} وشە
                    </span>
                  </div>

                  <div class="space-y-2 pr-2 border-r-2 border-purple-900/40">
                    @for (sec of ch.sections; track sec.title) {
                      <div class="bg-slate-950/60 p-2.5 rounded-lg border border-slate-800/60 space-y-1.5">
                        <div class="flex items-center justify-between text-xs font-bold text-slate-200">
                          <span class="flex items-center gap-1 font-serif">
                            <mat-icon class="!text-xs text-indigo-400">subdirectory_arrow_right</mat-icon>
                            {{ sec.title }}
                          </span>
                          <span class="font-mono text-[11px] text-slate-400">{{ sec.targetWords.toLocaleString() }} وشە</span>
                        </div>

                        <div class="grid grid-cols-1 md:grid-cols-2 gap-2 mt-1">
                          @for (sub of sec.subSections; track sub.code) {
                            <div class="bg-slate-900/80 p-2 rounded border border-slate-800 space-y-1 text-xs">
                              <div class="flex items-center justify-between">
                                <span class="font-mono text-purple-300 font-bold text-[11px]">{{ sub.code }}</span>
                                <span class="font-mono text-emerald-400 text-[10px] bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">
                                  {{ sub.targetWords.toLocaleString() }} وشە
                                </span>
                              </div>
                              <div class="font-bold text-slate-200 font-serif text-[11px]">{{ sub.title }}</div>

                              @if (sub.microTopicsToCover.length) {
                                <div class="mt-1 pt-1 border-t border-slate-800/80">
                                  <span class="text-[9px] text-purple-300 font-bold block mb-0.5">تەوەرە وردە تایبەتەکان (ڕێگری لە سووتانی بابەت):</span>
                                  <div class="space-y-0.5">
                                    @for (topic of sub.microTopicsToCover; track topic) {
                                      <div class="text-[10px] text-slate-300 flex items-start gap-1">
                                        <span class="text-purple-400 font-bold">•</span>
                                        <span>{{ topic }}</span>
                                      </div>
                                    }
                                  </div>
                                </div>
                              }
                            </div>
                          }
                        </div>
                      </div>
                    }
                  </div>
                </div>
              }
            </div>
          }

          @if (activeTab() === 'analysis') {
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                <span class="text-[11px] text-purple-400 font-bold block">بابەت یان کەرەستەی سەرەکی (Core Subject):</span>
                <p class="text-slate-200 font-serif leading-relaxed">{{ bp.titleAnalysis.coreSubject }}</p>
              </div>
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                <span class="text-[11px] text-blue-400 font-bold block">ڕەهەندی یەکەم / بەشی دووەم (Primary Dimension):</span>
                <p class="text-slate-200 font-serif leading-relaxed">{{ bp.titleAnalysis.primaryDimension }}</p>
              </div>
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                <span class="text-[11px] text-emerald-400 font-bold block">ڕەهەندی دووەم / بەشی سێیەم (Secondary Dimension):</span>
                <p class="text-slate-200 font-serif leading-relaxed">{{ bp.titleAnalysis.secondaryDimension }}</p>
              </div>
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                <span class="text-[11px] text-amber-400 font-bold block">میتۆد و ڕێبازی زانستی (Recommended Approach):</span>
                <p class="text-slate-200 font-serif leading-relaxed">{{ bp.titleAnalysis.recommendedApproach }}</p>
              </div>
            </div>
          }

          @if (activeTab() === 'front_matter') {
            <div class="space-y-3 text-xs">
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                <span class="text-[11px] text-purple-300 font-bold block">بەخشین و سوپاسنامەی فەرمی (Dedication & Acknowledgments):</span>
                <p class="text-slate-300 font-serif leading-relaxed">{{ bp.frontMatterAndIntro.dedicationAndAck }}</p>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                  <span class="text-[11px] text-indigo-300 font-bold block">پوختەی کوردی (Kurdish Abstract):</span>
                  <p class="text-slate-300 font-serif leading-relaxed">{{ bp.frontMatterAndIntro.abstractKurdish }}</p>
                </div>
                <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1 text-left" dir="ltr">
                  <span class="text-[11px] text-indigo-300 font-bold block">English Abstract:</span>
                  <p class="text-slate-300 font-sans leading-relaxed">{{ bp.frontMatterAndIntro.abstractEnglish }}</p>
                </div>
              </div>
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-2">
                <span class="text-[11px] text-emerald-300 font-bold block">دەقی تەواوی پێشەکی / دەروازەی لێکۆڵینەوە (Full Introduction Markdown):</span>
                <div class="bg-slate-950 p-3 rounded border border-slate-800 max-h-60 overflow-y-auto whitespace-pre-line font-serif text-slate-200 text-xs leading-relaxed">
                  {{ bp.frontMatterAndIntro.fullIntroductionMarkdown }}
                </div>
              </div>
            </div>
          }
        </div>
      }
    </div>
  `
})
export class OutlineBlueprintPanelComponent {
  readonly levelProfiles = LEVEL_PROFILES;
  readonly academicLevelsList: AcademicLevel[] = ['phd', 'master', 'bachelor', 'school'];

  selectedProfileLevel = input.required<AcademicLevel>();
  thesisTitle = input.required<string>();
  isGenerating = input<boolean>(false);
  blueprint = input<AcademicBlueprint | null>(null);
  activeTab = input<'chapters' | 'analysis' | 'front_matter'>('chapters');

  selectProfile = output<AcademicLevel>();
  thesisTitleChange = output<string>();
  generateBlueprint = output<void>();
  activeTabChange = output<'chapters' | 'analysis' | 'front_matter'>();
  applyToManuscript = output<void>();

  onTitleInput(event: Event): void {
    this.thesisTitleChange.emit((event.target as HTMLInputElement).value);
  }
}
