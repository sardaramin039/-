import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { LEVEL_PROFILES, AcademicLevel } from '../../../models/level-profiles';
import { CompleteAcademicWorkResult, MasterOrchestrationProgress } from '../../../services/MasterOrchestrator';

@Component({
  selector: 'app-outline-master-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-4">
      <div class="bg-slate-950 p-4 rounded-xl border border-purple-900/60 shadow-xl space-y-3">
        <div class="flex items-center justify-between flex-wrap gap-2">
          <span class="text-xs font-bold text-slate-200 flex items-center gap-1.5">
            <mat-icon class="!text-sm text-purple-400">auto_awesome_motion</mat-icon>
            <span>بەڕێوەبەری گشتیی دروستکردنی تەواوی بەرهەمی ئەکادیمی (Master Orchestrator)</span>
          </span>
          <span class="text-[11px] px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800 font-mono">
            End-to-End Autonomous Pipeline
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
              class="p-2.5 rounded-lg border text-right cursor-pointer transition">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-slate-100">{{ p.kurdishTitle.split('(')[0] }}</span>
                <span class="text-[10px] font-mono text-purple-300 font-bold">{{ p.structure.totalWords.toLocaleString() }} وشە</span>
              </div>
              <span class="text-[10px] text-slate-400 block mt-1">{{ p.structure.coreChaptersCount }} بەش • {{ p.structure.minSources }} سەرچاوە</span>
            </button>
          }
        </div>

        <div class="space-y-2 pt-2 border-t border-slate-800/80">
          <label class="block text-xs font-bold text-slate-300">ناونیشانی تەواوی لێکۆڵینەوە یان تێز:</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              [value]="thesisTitle()"
              (input)="onTitleInput($event)"
              placeholder="ناونیشانی تێز یان ڕاپۆرت بنووسە..."
              class="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 font-serif" />
            <button
              type="button"
              (click)="runMaster.emit()"
              [disabled]="isOrchestrating()"
              class="px-5 py-2.5 bg-gradient-to-r from-purple-600 via-indigo-600 to-violet-700 hover:from-purple-500 hover:to-indigo-500 text-white font-bold text-xs rounded-xl transition flex items-center justify-center gap-2 cursor-pointer shadow-lg disabled:opacity-50">
              @if (isOrchestrating()) {
                <mat-icon class="!text-sm animate-spin">sync</mat-icon>
                <span>خەریکی جێبەجێکردنی تەواوی پڕۆژەکەیە...</span>
              } @else {
                <mat-icon class="!text-sm">play_circle</mat-icon>
                <span>جێبەجێکردنی تەواوی پڕۆژەکە (Generate Complete Academic Work)</span>
              }
            </button>
          </div>
        </div>

        @if (isOrchestrating() && progress(); as prog) {
          <div class="p-3 bg-slate-900 rounded-lg border border-purple-800/60 space-y-2">
            <div class="flex items-center justify-between text-xs font-bold">
              <span class="text-purple-300 flex items-center gap-1.5">
                <mat-icon class="!text-xs animate-spin">refresh</mat-icon>
                {{ prog.message }}
              </span>
              <span class="font-mono text-emerald-400">{{ prog.percent }}%</span>
            </div>
            <div class="h-2 w-full bg-slate-950 rounded-full overflow-hidden">
              <div class="h-full bg-gradient-to-r from-purple-600 via-indigo-500 to-emerald-500 transition-all duration-300" [style.width.%]="prog.percent"></div>
            </div>
            @if (prog.currentSubSection) {
              <span class="text-[10px] text-slate-400 block font-serif">
                لق لە نووسیندایە: {{ prog.currentSubSection }}
              </span>
            }
          </div>
        }
      </div>

      @if (result(); as work) {
        <div class="bg-slate-950 p-4 rounded-xl border border-purple-900/60 shadow-xl space-y-4">
          <div class="flex items-center justify-between border-b border-slate-800 pb-3 flex-wrap gap-2">
            <div>
              <h4 class="text-sm font-bold text-white font-serif flex items-center gap-2">
                <span>{{ work.metadata.title }}</span>
                <span class="text-[10px] px-2 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800 font-mono font-bold">
                  {{ work.metadata.level }}
                </span>
              </h4>
              <span class="text-xs text-slate-400 font-mono">
                کۆی وشەی بەرهەمهاتوو بەپێی کالیبراسیۆنی زانستی: {{ work.metadata.targetWords.toLocaleString() }} وشە
              </span>
            </div>

            <div class="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                (click)="applyToManuscript.emit()"
                class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow">
                <mat-icon class="!text-sm">library_add_check</mat-icon>
                <span>جێبەجێکردن لەناو دەستنووس (Apply to Manuscript)</span>
              </button>
              <button
                type="button"
                (click)="copyFullWork.emit()"
                class="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold flex items-center gap-1 transition cursor-pointer border border-slate-700">
                <mat-icon class="!text-xs">content_copy</mat-icon>
                <span>کۆپیکردنی دەقی تەواو</span>
              </button>
            </div>
          </div>

          <div class="flex items-center gap-1 border-b border-slate-800/80 pb-2 flex-wrap">
            <button
              type="button"
              (click)="activeTabChange.emit('chapters')"
              [class.bg-purple-600]="activeTab() === 'chapters'"
              [class.text-white]="activeTab() === 'chapters'"
              [class.text-slate-400]="activeTab() !== 'chapters'"
              class="px-3 py-1 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer">
              <mat-icon class="!text-xs">menu_book</mat-icon>
              <span>بەشە سەرەکییە نووسراوەکان ({{ work.documentSections.coreChapters.length }} بەش)</span>
            </button>
            <button
              type="button"
              (click)="activeTabChange.emit('front_matter')"
              [class.bg-purple-600]="activeTab() === 'front_matter'"
              [class.text-white]="activeTab() === 'front_matter'"
              [class.text-slate-400]="activeTab() !== 'front_matter'"
              class="px-3 py-1 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer">
              <mat-icon class="!text-xs">article</mat-icon>
              <span>ڕێوڕەسم و دەروازە</span>
            </button>
            <button
              type="button"
              (click)="activeTabChange.emit('conclusion')"
              [class.bg-purple-600]="activeTab() === 'conclusion'"
              [class.text-white]="activeTab() === 'conclusion'"
              [class.text-slate-400]="activeTab() !== 'conclusion'"
              class="px-3 py-1 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer">
              <mat-icon class="!text-xs">check_circle</mat-icon>
              <span>ئەنجام و ڕاسپاردەکان</span>
            </button>
            <button
              type="button"
              (click)="activeTabChange.emit('bibliography')"
              [class.bg-purple-600]="activeTab() === 'bibliography'"
              [class.text-white]="activeTab() === 'bibliography'"
              [class.text-slate-400]="activeTab() !== 'bibliography'"
              class="px-3 py-1 rounded text-xs font-bold transition flex items-center gap-1 cursor-pointer">
              <mat-icon class="!text-xs">format_quote</mat-icon>
              <span>بیبلۆگرافیا و ستایلی چاپ</span>
            </button>
          </div>

          @if (activeTab() === 'chapters') {
            <div class="space-y-3">
              @for (chMd of work.documentSections.coreChapters; track chMd; let chIdx = $index) {
                <div class="bg-slate-900 rounded-xl border border-slate-800 p-3 space-y-2">
                  <div class="flex items-center justify-between pb-2 border-b border-slate-800">
                    <span class="text-xs font-bold text-purple-300 font-serif flex items-center gap-1.5">
                      <mat-icon class="!text-xs">folder</mat-icon>
                      بەشی {{ chIdx + 1 }}
                    </span>
                    <span class="text-[10px] text-slate-400 font-mono">بەشە سەرەکییەکان</span>
                  </div>
                  <div class="bg-slate-950 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-64 overflow-y-auto whitespace-pre-line">
                    {{ chMd }}
                  </div>
                </div>
              }
            </div>
          }

          @if (activeTab() === 'front_matter') {
            <div class="space-y-3 text-xs">
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                <span class="text-[11px] text-purple-300 font-bold block">بەخشین و سوپاسنامە:</span>
                <p class="text-slate-300 font-serif leading-relaxed">{{ work.documentSections.dedicationAndAck }}</p>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
                  <span class="text-[11px] text-indigo-300 font-bold block">پوختەی کوردی:</span>
                  <p class="text-slate-300 font-serif leading-relaxed">{{ work.documentSections.abstractKurdish }}</p>
                </div>
                <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1 text-left" dir="ltr">
                  <span class="text-[11px] text-indigo-300 font-bold block">English Abstract:</span>
                  <p class="text-slate-300 font-sans leading-relaxed">{{ work.documentSections.abstractEnglish }}</p>
                </div>
              </div>
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-2">
                <span class="text-[11px] text-emerald-300 font-bold block">دەقی دەروازەی لێکۆڵینەوە:</span>
                <div class="bg-slate-950 p-3 rounded border border-slate-800 max-h-60 overflow-y-auto whitespace-pre-line font-serif text-slate-200 leading-relaxed">
                  {{ work.documentSections.introductionOrGateway }}
                </div>
              </div>
            </div>
          }

          @if (activeTab() === 'conclusion') {
            <div class="bg-slate-900 p-4 rounded-xl border border-slate-800 space-y-2 text-xs">
              <div class="flex items-center justify-between border-b border-slate-800 pb-2">
                <h4 class="text-xs font-bold text-emerald-300 font-serif flex items-center gap-1.5">
                  <mat-icon class="!text-sm">verified</mat-icon>
                  ئەنجامە زانستییەکان، سەنتێز و ڕاسپاردەکان
                </h4>
              </div>
              <div class="bg-slate-950 p-3 rounded-lg border border-slate-800/80 text-xs text-slate-200 font-serif leading-relaxed max-h-64 overflow-y-auto whitespace-pre-line">
                {{ work.documentSections.conclusion }}
              </div>
            </div>
          }

          @if (activeTab() === 'bibliography') {
            <div class="space-y-3 text-xs">
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-2">
                <span class="text-[11px] text-purple-300 font-bold block">لیستی بیبلۆگرافیای پۆلێنکراو بەپێی زمان و ئەلفوبێ:</span>
                <div class="bg-slate-950 p-3 rounded border border-slate-800/80 text-xs font-serif text-slate-200 leading-relaxed max-h-60 overflow-y-auto whitespace-pre-line">
                  {{ work.documentSections.bibliography }}
                </div>
              </div>
              <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-2">
                <span class="text-[11px] text-emerald-300 font-bold block">ستایلی تایپۆگرافی و چاپی کوردی (CSS Stylesheet):</span>
                <pre class="bg-slate-950 p-3 rounded border border-slate-800 text-[10px] font-mono text-emerald-400 overflow-x-auto max-h-48 leading-relaxed whitespace-pre-wrap" dir="ltr">{{ work.cssStylesheet }}</pre>
              </div>
            </div>
          }
        </div>
      }
    </div>
  `
})
export class OutlineMasterPanelComponent {
  readonly levelProfiles = LEVEL_PROFILES;
  readonly academicLevelsList: AcademicLevel[] = ['phd', 'master', 'bachelor', 'school'];

  selectedProfileLevel = input.required<AcademicLevel>();
  thesisTitle = input.required<string>();
  isOrchestrating = input<boolean>(false);
  progress = input<MasterOrchestrationProgress | null>(null);
  result = input<CompleteAcademicWorkResult | null>(null);
  activeTab = input<'chapters' | 'front_matter' | 'conclusion' | 'bibliography'>('chapters');

  selectProfile = output<AcademicLevel>();
  thesisTitleChange = output<string>();
  runMaster = output<void>();
  activeTabChange = output<'chapters' | 'front_matter' | 'conclusion' | 'bibliography'>();
  applyToManuscript = output<void>();
  copyFullWork = output<void>();

  onTitleInput(event: Event): void {
    this.thesisTitleChange.emit((event.target as HTMLInputElement).value);
  }
}
