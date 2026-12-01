import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { LEVEL_PROFILES, AcademicLevel, LevelCalibrationProfile } from '../../../models/level-profiles';
import { AdaptiveCitationPreview } from './outline-designer.helpers';

@Component({
  selector: 'app-outline-profiles-panel',
  imports: [CommonModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let profile = currentLevelProfile();
    <div class="space-y-4">
      <div class="grid grid-cols-2 md:grid-cols-4 gap-2">
        @for (lvl of academicLevelsList; track lvl) {
          @let p = levelProfiles[lvl];
          <button
            type="button"
            (click)="selectProfile.emit(lvl)"
            [class.ring-2]="selectedProfileLevel() === lvl"
            [class.ring-purple-500]="selectedProfileLevel() === lvl"
            [class.bg-slate-950]="selectedProfileLevel() === lvl"
            [class.border-purple-500]="selectedProfileLevel() === lvl"
            [class.bg-slate-900]="selectedProfileLevel() !== lvl"
            [class.border-slate-800]="selectedProfileLevel() !== lvl"
            class="p-3 rounded-xl border text-right transition cursor-pointer hover:border-slate-700">
            <div class="flex items-center justify-between mb-1">
              <span class="text-xs font-bold text-slate-100 font-serif">{{ p.kurdishTitle.split('(')[0] }}</span>
              <span class="text-[9px] px-1.5 py-0.5 rounded font-mono font-bold"
                    [class.bg-purple-900]="selectedProfileLevel() === lvl"
                    [class.text-purple-200]="selectedProfileLevel() === lvl"
                    [class.bg-slate-800]="selectedProfileLevel() !== lvl"
                    [class.text-slate-400]="selectedProfileLevel() !== lvl">
                {{ p.structure.totalWords.toLocaleString() }} وشە
              </span>
            </div>
            <span class="text-[10px] text-slate-400 block line-clamp-1 font-serif">
              {{ p.structure.coreChaptersCount }} بەش • {{ p.citationMode }}
            </span>
          </button>
        }
      </div>

      <div class="bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950/40 p-4 rounded-xl border border-indigo-900/50 space-y-3">
        <div class="flex items-center justify-between border-b border-slate-800/80 pb-2.5 flex-wrap gap-2">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-lg bg-purple-600/30 border border-purple-500/40 flex items-center justify-center text-purple-300">
              <mat-icon class="!text-lg">psychology</mat-icon>
            </div>
            <div>
              <h4 class="text-sm font-bold text-white font-serif">{{ profile.kurdishTitle }}</h4>
              <span class="text-[10px] text-purple-300 font-mono">Profile Level: {{ profile.level.toUpperCase() }} • {{ profile.structure.totalWords.toLocaleString() }} وشە</span>
            </div>
          </div>

          <button
            type="button"
            (click)="selectProfile.emit(selectedProfileLevel())"
            class="px-3 py-1.5 bg-purple-600 hover:bg-purple-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow">
            <mat-icon class="!text-xs !w-3.5 !h-3.5">check_circle</mat-icon>
            <span>کالیبرەکردنی هەموو بەشەکان بەپێی ئەم ئاستە</span>
          </button>
        </div>

        <div class="bg-slate-900/90 p-3 rounded-lg border border-slate-800 space-y-1">
          <span class="text-xs font-bold text-purple-300 flex items-center gap-1">
            <mat-icon class="!text-xs">record_voice_over</mat-icon>
            شوناس و کەسایەتیی نووسەر (Persona & Authorial Voice):
          </span>
          <p class="text-xs text-slate-200 font-serif leading-relaxed whitespace-pre-line">
            {{ profile.personaPrompt.trim() }}
          </p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div class="bg-slate-900/80 p-3 rounded-lg border border-slate-800 space-y-1.5">
            <span class="text-xs font-bold text-emerald-300 flex items-center gap-1">
              <mat-icon class="!text-xs">menu_book</mat-icon>
              یاساکانی زمان، زاراوە و ڕستەسازی:
            </span>
            <div class="text-xs text-slate-300 font-serif leading-relaxed whitespace-pre-line">
              {{ profile.vocabularyAndStyleRules.trim() }}
            </div>
          </div>

          <div class="bg-red-950/20 p-3 rounded-lg border border-red-900/40 space-y-1.5">
            <span class="text-xs font-bold text-rose-300 flex items-center gap-1">
              <mat-icon class="!text-xs">block</mat-icon>
              یاسا بە توندی قەدەغەکراوەکان (Strictly Forbidden):
            </span>
            <div class="text-xs text-rose-200/90 font-serif leading-relaxed whitespace-pre-line">
              {{ profile.strictlyForbiddenRules.trim() }}
            </div>
          </div>
        </div>

        <div class="bg-slate-900/80 p-3 rounded-lg border border-slate-800 space-y-1">
          <span class="text-xs font-bold text-indigo-300 flex items-center gap-1">
            <mat-icon class="!text-xs">alt_route</mat-icon>
            ڕێساکانی داڕشتنی پێشەکی و ئەنجام:
          </span>
          <div class="text-xs text-slate-300 font-serif leading-relaxed whitespace-pre-line">
            {{ profile.introAndConclusionRules.trim() }}
          </div>
        </div>

        <div class="bg-slate-950 p-3 rounded-lg border border-slate-800 space-y-2">
          <span class="text-xs font-bold text-slate-200 flex items-center gap-1">
            <mat-icon class="!text-xs">view_column</mat-icon>
            ماتریسی پێکهاتەیی و ژمارەی وشەکان (Structural Calibration Matrix):
          </span>
          <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2 text-center text-xs">
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">کۆی وشە</span>
              <span class="font-bold font-mono text-purple-300">{{ profile.structure.totalWords.toLocaleString() }}</span>
            </div>
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">دەروازە/پێشەکی</span>
              <span class="font-bold font-mono text-blue-300">{{ profile.structure.introWords.toLocaleString() }}</span>
            </div>
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">ئەنجامەکان</span>
              <span class="font-bold font-mono text-amber-300">{{ profile.structure.conclusionWords.toLocaleString() }}</span>
            </div>
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">بەشە سەرەکییەکان</span>
              <span class="font-bold font-mono text-slate-200">{{ profile.structure.coreChaptersCount }}</span>
            </div>
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">تەوەر / بەشێک</span>
              <span class="font-bold font-mono text-slate-200">{{ profile.structure.sectionsPerChapter }}</span>
            </div>
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">لق / تەوەرێک</span>
              <span class="font-bold font-mono text-slate-200">{{ profile.structure.subSectionsPerSection }}</span>
            </div>
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">سەقفی ١ قۆناغ</span>
              <span class="font-bold font-mono text-emerald-300">{{ profile.structure.maxWordsPerSinglePass }}</span>
            </div>
            <div class="bg-slate-900 p-2 rounded border border-slate-800">
              <span class="text-[9px] text-slate-400 block">کەمترین سەرچاوە</span>
              <span class="font-bold font-mono text-indigo-300">{{ profile.structure.minSources }}</span>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
            <span class="text-xs font-bold text-slate-200 flex items-center gap-1">
              <mat-icon class="!text-xs">format_quote</mat-icon>
              شێوازی سەرچاوە و پەراوێز (Citation Mode):
            </span>
            <span class="font-mono text-purple-300 text-[11px] block bg-slate-950 px-2 py-1 rounded border border-slate-800">
              {{ profile.citationMode }}
            </span>
            <p class="text-[11px] text-slate-400">
              @if (profile.citationMode === 'simple_list') {
                لیستی سادەی سەرچاوەکان لە کۆتایی ڕاپۆرتەکە بەبێ پەراوێزی ژمارەدار.
              } @else if (profile.citationMode === 'standard_footnotes') {
                پەراوێزی ژمارەدار لە ژێرەوەی لاپەڕە بە فۆرماتی ئەکادیمیی ستاندارد.
              } @else {
                پەراوێزی فرەزمانی زانستی بە ڕەنووسی کوردی (١) و پۆلێنکردنی بیبلۆگرافیای ٤ زمانی.
              }
            </p>

            @if (citationPreview(); as preview) {
              <div class="mt-2 pt-2 border-t border-slate-800/80 space-y-1.5">
                <span class="text-[10px] text-purple-300 font-bold block flex items-center gap-1">
                  <mat-icon class="!text-[10px] text-purple-400">auto_stories</mat-icon>
                  نموونەی شێوازی پەراوێز و سەرچاوەدانان بە پێوەری ئەم ئاستە (Adaptive Citation):
                </span>
                <div class="bg-slate-950 p-2 rounded border border-slate-800/80 text-[11px] font-serif text-slate-300 leading-relaxed" [innerHTML]="preview.formattedHtml"></div>
                @if (preview.footnotesBlock) {
                  <div class="bg-slate-950 p-2 rounded border border-slate-800/80 text-[10px] font-serif text-slate-400 whitespace-pre-line">
                    {{ preview.footnotesBlock }}
                  </div>
                }
                <div class="bg-slate-950 p-2 rounded border border-slate-800/80 text-[10px] font-serif text-indigo-300 max-h-24 overflow-y-auto whitespace-pre-line">
                  {{ preview.bibliography }}
                </div>
              </div>
            }
          </div>

          <div class="bg-slate-900 p-3 rounded-lg border border-slate-800 space-y-1">
            <span class="text-xs font-bold text-slate-200 flex items-center gap-1">
              <mat-icon class="!text-xs">design_services</mat-icon>
              تایبەتمەندیی دیزاین، فۆنت و چاپ (Design Spec):
            </span>
            <div class="grid grid-cols-3 gap-1.5 text-[10px] text-slate-300 pt-1">
              <div class="bg-slate-950 p-1.5 rounded border border-slate-800">
                <span class="text-slate-500 block">فۆنت:</span>
                <span class="font-mono text-slate-200">{{ profile.designSpec.fontFamily.split(',')[0] }}</span>
              </div>
              <div class="bg-slate-950 p-1.5 rounded border border-slate-800">
                <span class="text-slate-500 block">قەبارەی دەق:</span>
                <span class="font-mono text-slate-200">{{ profile.designSpec.bodyFontSizePt }}pt</span>
              </div>
              <div class="bg-slate-950 p-1.5 rounded border border-slate-800">
                <span class="text-slate-500 block">بۆشایی دێڕ:</span>
                <span class="font-mono text-slate-200">{{ profile.designSpec.lineHeight }}</span>
              </div>
              <div class="bg-slate-950 p-1.5 rounded border border-slate-800">
                <span class="text-slate-500 block">پەراوێز:</span>
                <span class="font-mono text-slate-200">{{ profile.designSpec.footnoteSizePt }}pt</span>
              </div>
              <div class="bg-slate-950 p-1.5 rounded border border-slate-800">
                <span class="text-slate-500 block">پەڕاوێزی ڕاست:</span>
                <span class="font-mono text-slate-200">{{ profile.designSpec.marginsCm.right }}cm</span>
              </div>
              <div class="bg-slate-950 p-1.5 rounded border border-slate-800">
                <span class="text-slate-500 block">مۆدێلی بینراو:</span>
                <span class="font-mono text-purple-300">{{ profile.designSpec.visualStyle }}</span>
              </div>
            </div>

            <div class="pt-2 border-t border-slate-800/80 flex items-center justify-between">
              <button
                type="button"
                (click)="toggleStylesheet.emit()"
                class="text-[11px] text-purple-300 hover:text-purple-200 flex items-center gap-1 font-bold cursor-pointer">
                <mat-icon class="!text-xs">css</mat-icon>
                <span>{{ showStylesheet() ? 'شاردنەوەی ستایلی تایپۆگرافی' : 'پیشاندانی ستایلی تایپۆگرافی و چاپی کوردی (CSS)' }}</span>
              </button>
              <button
                type="button"
                (click)="copyStylesheet.emit()"
                class="px-2 py-0.5 bg-slate-950 hover:bg-slate-800 text-slate-300 rounded text-[10px] border border-slate-800 flex items-center gap-1 cursor-pointer">
                <mat-icon class="!text-[10px]">content_copy</mat-icon>
                <span>کۆپیکردنی CSS</span>
              </button>
            </div>

            @if (showStylesheet()) {
              <pre class="bg-slate-950 p-2.5 rounded border border-slate-800 text-[10px] font-mono text-emerald-400 overflow-x-auto max-h-48 leading-relaxed whitespace-pre-wrap" dir="ltr">{{ currentStylesheet() }}</pre>
            }
          </div>
        </div>
      </div>
    </div>
  `
})
export class OutlineProfilesPanelComponent {
  readonly levelProfiles = LEVEL_PROFILES;
  readonly academicLevelsList: AcademicLevel[] = ['phd', 'master', 'bachelor', 'school'];

  selectedProfileLevel = input.required<AcademicLevel>();
  currentLevelProfile = input.required<LevelCalibrationProfile>();
  citationPreview = input<AdaptiveCitationPreview | null>(null);
  showStylesheet = input<boolean>(false);
  currentStylesheet = input<string>('');

  selectProfile = output<AcademicLevel>();
  toggleStylesheet = output<void>();
  copyStylesheet = output<void>();
}
