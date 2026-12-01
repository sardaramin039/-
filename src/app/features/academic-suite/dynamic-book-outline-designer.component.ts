import { Component, ChangeDetectionStrategy, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { EditorService } from '../editor/services/editor';
import { AppNotificationsService } from '../../core/app.notifications';
import { buildAcademicThesisOutline } from '../../helpers/outline-structure';
import { GeminiStructuredOutlineService } from '../../services/gemini-structured-outline.service';
import { SubSectionWriterService } from '../../services/sub-section-writer.service';
import { LEVEL_PROFILES, AcademicLevel } from '../../models/level-profiles';
import { AcademicBlueprint, buildLevelCalibratedBlueprint } from '../../services/BlueprintAndOutlineAgent';
import { generateLevelDesignStylesheet } from '../../services/AdaptiveWriterAndDesigner';
import {
  generateCompleteAcademicWork,
  CompleteAcademicWorkResult,
  MasterOrchestrationProgress
} from '../../services/MasterOrchestrator';
import {
  KurdishStandardEvaluation,
  buildSampleAdaptiveCitations,
  computeKurdishEvaluation,
  chapterTypeLabel,
  mapBlueprintToChapters,
  mapMasterResultToChapters,
  formatFullWorkMarkdown
} from './outline-designer.helpers';
import { OutlineProfilesPanelComponent } from './components/outline-profiles-panel.component';
import { OutlineBlueprintPanelComponent } from './components/outline-blueprint-panel.component';
import { OutlineGeminiPanelComponent } from './components/outline-gemini-panel.component';
import { OutlineDensityPanelComponent } from './components/outline-density-panel.component';
import { OutlinePipelinePanelComponent } from './components/outline-pipeline-panel.component';
import { OutlineMasterPanelComponent } from './components/outline-master-panel.component';

export type { KurdishStandardEvaluation };

@Component({
  selector: 'app-dynamic-book-outline-designer',
  imports: [
    CommonModule,
    MatIconModule,
    OutlineProfilesPanelComponent,
    OutlineBlueprintPanelComponent,
    OutlineGeminiPanelComponent,
    OutlineDensityPanelComponent,
    OutlinePipelinePanelComponent,
    OutlineMasterPanelComponent
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dynamic-book-outline-designer.component.html'
})
export class DynamicBookOutlineDesignerComponent {
  private editorService = inject(EditorService);
  private toastService = inject(AppNotificationsService);
  readonly structuredOutlineService = inject(GeminiStructuredOutlineService);
  readonly subSectionWriterService = inject(SubSectionWriterService);

  readonly levelProfiles = LEVEL_PROFILES;
  readonly academicLevelsList: AcademicLevel[] = ['phd', 'master', 'bachelor', 'school'];
  selectedProfileLevel = signal<AcademicLevel>('phd');
  currentLevelProfile = computed(() => LEVEL_PROFILES[this.selectedProfileLevel()]);
  sampleAdaptiveCitationsResult = computed(() => buildSampleAdaptiveCitations(this.selectedProfileLevel()));

  showStylesheet = signal<boolean>(false);
  currentStylesheet = computed(() => generateLevelDesignStylesheet(this.selectedProfileLevel()));

  activeDesignMode = signal<'gemini' | 'density' | 'pipeline' | 'profiles' | 'blueprint' | 'master'>('profiles');
  isBlueprintGenerating = signal<boolean>(false);
  generatedBlueprint = signal<AcademicBlueprint | null>(null);
  activeBlueprintTab = signal<'chapters' | 'analysis' | 'front_matter'>('chapters');
  isMasterOrchestrating = signal<boolean>(false);
  masterProgress = signal<MasterOrchestrationProgress | null>(null);
  masterResult = signal<CompleteAcademicWorkResult | null>(null);
  activeMasterTab = signal<'chapters' | 'front_matter' | 'conclusion' | 'bibliography'>('chapters');
  isPipelineRunning = signal<boolean>(false);
  pipelineResult = signal<any>(null);

  thesisTitle = signal<string>('ژانری سەفەرنامە لە ئەدەبی هاوچەرخی کوردیدا؛ خوێندنەوەیەکی بونیادگەری');
  academicLevel = signal<'قوتابخانە' | 'بەکالۆریۆس' | 'ماستەر' | 'دکتۆرا' | string>('دکتۆرا');
  academicDiscipline = signal<string>('ئەدەب و زمان');
  targetWords = signal<number>(90000);
  researchQuestions = signal<string[]>([
    'چۆن ڕەهەندەکانی ژانری سەفەرنامە لە ئەدەبی هاوچەرخی کوردیدا گەشەیان کردووە؟',
    'میکانیزمە بنیاتگەری و گوتارییەکان لە دەقی نووسەراندا چۆن بەرجەستە دەبن؟'
  ]);
  newQuestionInput = signal<string>('');

  targetPages = signal<number>(50);
  wordsPerPage = signal<number>(350);
  subtopicsPerChapter = signal<number>(4);

  totalWordsBudget = computed(() => this.targetPages() * this.wordsPerPage());
  totalSubstantiveUnits = computed(() => Math.max(2, Math.ceil(this.targetPages() / 2)));
  majorChaptersCount = computed(() => Math.max(2, Math.min(8, Math.ceil(this.totalSubstantiveUnits() / this.subtopicsPerChapter()))));
  wordsPerSubsection = computed(() => Math.max(350, Math.round((this.totalWordsBudget() * 0.70) / this.totalSubstantiveUnits())));
  evaluation = computed<KurdishStandardEvaluation>(() =>
    computeKurdishEvaluation(this.wordsPerSubsection(), this.wordsPerPage(), this.totalWordsBudget())
  );

  copyStylesheet(): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(this.currentStylesheet());
      this.toastService.showSuccess('ستایلی CSS کۆپیکرا', 'تایپۆگرافی و ستایلی چاپ بە سەرکەوتوویی کۆپیکرا.');
    }
  }

  setAcademicLevel(level: any): void {
    const raw = String(level || 'phd').toLowerCase();
    const lvl: AcademicLevel = raw === 'school' || raw.includes('قوتابخانە')
      ? 'school'
      : raw === 'bachelor' || raw.includes('بەکالۆریۆس')
      ? 'bachelor'
      : raw === 'master' || raw.includes('ماستەر')
      ? 'master'
      : 'phd';

    this.selectedProfileLevel.set(lvl);
    this.academicLevel.set(lvl === 'phd' ? 'دکتۆرا' : lvl === 'master' ? 'ماستەر' : lvl === 'bachelor' ? 'بەکالۆریۆس' : 'قوتابخانە');
    this.targetWords.set(LEVEL_PROFILES[lvl].structure.totalWords);
  }

  applyCalibrationProfile(level: AcademicLevel): void {
    this.selectedProfileLevel.set(level);
    this.setAcademicLevel(level);
    const prof = LEVEL_PROFILES[level];
    this.toastService.showSuccess(
      'کالیبراسیۆنی ئاست پەسەندکرا',
      `سەرجەم بزوێنەرەکان، قەبارەی وشەکان و یاساکانی شێواز بەپێی «${prof.kurdishTitle}» (${prof.structure.totalWords.toLocaleString()} وشە) ڕێکخران.`
    );
  }

  addResearchQuestion(): void {
    const q = this.newQuestionInput().trim();
    if (!q) return;
    this.researchQuestions.update(list => [...list, q]);
    this.newQuestionInput.set('');
  }

  removeResearchQuestion(index: number): void {
    this.researchQuestions.update(list => list.filter((_, i) => i !== index));
  }

  async generateGeminiOutline(): Promise<void> {
    await this.structuredOutlineService.generateThesisOutline(this.thesisTitle(), {
      academicLevel: this.academicLevel(),
      discipline: this.academicDiscipline(),
      targetWords: this.targetWords(),
      researchQuestions: this.researchQuestions()
    });
  }

  applyGeminiOutline(): void {
    const outline = this.structuredOutlineService.lastGeneratedOutline();
    if (!outline) return;
    this.structuredOutlineService.applyOutlineAndSetChapters(outline, this.targetWords());
    this.toastService.showSuccess('پەیکەری تێز جێگیرکرا', 'پەیکەری تێز بە سەرکەوتوویی لەناو دەستنووس و بەشەکاندا جێبەجێکرا.');
  }

  chapterTypeLabel(type: string): string {
    return chapterTypeLabel(type);
  }

  applyPreset(preset: 'thesis' | 'book' | 'monograph'): void {
    if (preset === 'thesis') {
      this.targetPages.set(80);
      this.wordsPerPage.set(280);
      this.subtopicsPerChapter.set(4);
    } else if (preset === 'book') {
      this.targetPages.set(120);
      this.wordsPerPage.set(350);
      this.subtopicsPerChapter.set(5);
    } else {
      this.targetPages.set(40);
      this.wordsPerPage.set(450);
      this.subtopicsPerChapter.set(3);
    }
  }

  applyDesignedOutline(): void {
    const chapters = buildAcademicThesisOutline({
      title: 'کتێبی زانستی و لێکۆڵینەوەی ئەکادیمی',
      targetPages: this.targetPages(),
      writingType: 'book',
      includeDedication: true,
      includeTOC: true,
      includeIntro: true,
      includeConclusion: true,
      includeRecommendations: true,
      includeReferences: true
    });

    this.editorService.setChapters(chapters);
    if (chapters.length > 0) this.editorService.activeChapterId.set(chapters[0].id);
    this.toastService.showSuccess(
      'پێڕستی داینامیکی جێگیرکرا',
      `پێڕستی کتێبەکە بە سەرکەوتوویی بەپێی ${this.targetPages()} لاپەڕە و ${this.totalWordsBudget()} وشە ڕێکخرا (${chapters.length} بەش).`
    );
  }

  async runPipeline(): Promise<void> {
    this.isPipelineRunning.set(true);
    try {
      const lvl = this.selectedProfileLevel();
      const profile = LEVEL_PROFILES[lvl];
      const res = await this.subSectionWriterService.runThesisWritingPipeline(lvl);
      this.pipelineResult.set(res);
      this.toastService.showSuccess(
        'بۆریی نووسین بە سەرکەوتوویی تەواو بوو',
        `نووسینی لقی ١.١.١ و ١.١.٢ بەپێی کالیبراسیۆنی «${profile.kurdishTitle}» بە سەرکەوتوویی تەواو کرا.`
      );
    } catch (err: any) {
      console.error('Error running thesis writing pipeline:', err);
      this.toastService.showError('هەڵە لە بۆریی نووسین', err?.message || 'شکست لە جێبەجێکردنی پڕۆسەی نووسین');
    } finally {
      this.isPipelineRunning.set(false);
    }
  }

  async generateBlueprint(): Promise<void> {
    this.isBlueprintGenerating.set(true);
    try {
      const level = this.selectedProfileLevel();
      const bp = await buildLevelCalibratedBlueprint(this.thesisTitle(), level);
      this.generatedBlueprint.set(bp);
      const prof = LEVEL_PROFILES[level];
      this.toastService.showSuccess(
        'نەخشەی ئەندازیاری ئامادە کرا',
        `پەیکەری تێز بەپێی کالیبراسیۆنی «${prof.kurdishTitle}» و ${bp.chapters.length} بەش بە سەرکەوتوویی داڕێژرا.`
      );
    } catch (err: any) {
      console.error('Error generating blueprint:', err);
      this.toastService.showError('هەڵە لە دروستکردنی نەخشەی ئەندازیاری', err?.message || 'شکست لە دروستکردنی پەیکەر');
    } finally {
      this.isBlueprintGenerating.set(false);
    }
  }

  applyBlueprintToManuscript(): void {
    const bp = this.generatedBlueprint();
    if (!bp) return;
    const chapters = mapBlueprintToChapters(bp);
    this.editorService.setChapters(chapters);
    if (chapters.length > 0) this.editorService.activeChapterId.set(chapters[0].id);
    this.toastService.showSuccess(
      'نەخشەی ئەندازیاری جێگیرکرا',
      `نەخشەی ئەندازیاریی تێزەکە بە ${chapters.length} بەش و هەموو لق و Micro-Topics لەناو دەستنووسدا جێگیر کرا.`
    );
  }

  async runMasterOrchestrator(): Promise<void> {
    this.isMasterOrchestrating.set(true);
    this.masterProgress.set({
      stage: 'blueprint',
      percent: 5,
      message: 'دەستپێکردنی بزوێنەری بەڕێوەبەری گشتی (Master Orchestrator)...'
    });
    try {
      const level = this.selectedProfileLevel();
      const result = await generateCompleteAcademicWork(this.thesisTitle(), level, (prog) => this.masterProgress.set(prog));
      this.masterResult.set(result);
      const prof = LEVEL_PROFILES[level];
      this.toastService.showSuccess(
        'بەرهەمی ئەکادیمی بە سەرکەوتوویی تەواو بوو',
        `تەواوی کارەکە بەپێی کالیبراسیۆنی «${prof.kurdishTitle}» و ${result.documentSections.coreChapters.length} بەش بە سەرکەوتوویی بەرهەمهێنرا.`
      );
    } catch (err: any) {
      console.error('Master orchestrator error:', err);
      this.toastService.showError('هەڵە لە بەڕێوەبەری گشتی', err?.message || 'شکست لە دروستکردنی تەواوی پڕۆژەکە');
    } finally {
      this.isMasterOrchestrating.set(false);
    }
  }

  applyMasterResultToManuscript(): void {
    const work = this.masterResult();
    if (!work) return;
    const chapters = mapMasterResultToChapters(work);
    this.editorService.setChapters(chapters);
    this.editorService.activeChapterId.set(1);
    this.toastService.showSuccess(
      'تەواوی بەرهەمەکە لەناو دەستنووسدا جێگیرکرا',
      `تەواوی پێشەکی، ${work.documentSections.coreChapters.length} بەشی سەرەکی، ئەنجامەکان و بیبلۆگرافیا (${chapters.length} بەش) لە دەستنووسدا دانران.`
    );
  }

  copyFullWorkMarkdown(): void {
    const work = this.masterResult();
    if (!work) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(formatFullWorkMarkdown(work));
      this.toastService.showSuccess('دەقی تەواو کۆپیکرا', 'تەواوی دەقی کارە ئەکادیمییەکە لە کلیپبۆرددا تۆمار کرا.');
    }
  }
}
