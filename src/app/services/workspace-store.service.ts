import { Injectable, computed, inject, signal } from '@angular/core';
import { SourceDocumentSummary } from './source-rag-pipeline.service';
import { type ArchivedBookRecord } from './app-workspace-helpers.service';
import { CloudWorkspaceBundle } from './cloud-workspace-sync.service';
import { TerminologyGlossaryService } from './terminology-glossary.service';
import { EditorialCritiqueReport } from './editorial-critique-loop.service';
import { UnifiedSuiteTool } from '../components/unified-suite-modal.component';
import { AcademicPublishingExportService, PublicationReadinessReport } from './academic-publishing-export.service';
import { UNIVERSITY_TEMPLATE_PROFILES, resolveUniversityTemplate, type UniversityTemplateId } from './university-templates.helper';
import { importBibOrRisText, mergeCustomSourcesLines } from './bib-ris-importer.helper';
import { PROPOSAL_WRITING_TYPE } from './thesis-proposal.helper';

export interface PartReviewNote {
  id: string;
  author: string;
  text: string;
  resolved: boolean;
  createdAt: string;
}

export interface BookPart {
  id: number;
  title: string;
  chapterLabel?: string;
  axisTitle?: string;
  subBranches?: string[];
  chapterObjective?: string;
  targetPages: number;
  targetWords: number;
  content: string;
  summary: string;
  wordCount: number;
  lastFootnoteNum?: number;
  sourcesLedger?: string;
  reviewNotes?: PartReviewNote[];
  status: 'pending' | 'writing' | 'completed' | 'humanizing' | 'humanized' | 'error';
  errorMsg?: string;
}

@Injectable({ providedIn: 'root' })
export class WorkspaceStoreService {
  private readonly publishingExport = inject(AcademicPublishingExportService);
  private readonly glossary = inject(TerminologyGlossaryService);

  // Navigation & Modal State
  readonly viewMode = signal<'preview' | 'writing'>('preview');
  readonly activeWindow = signal<'window1' | 'window2'>('window1');
  readonly darkMode = signal<boolean>(true);
  readonly isSettingsOpen = signal<boolean>(false);
  readonly isAccountModalOpen = signal<boolean>(false);
  readonly isPublishingStudioOpen = signal<boolean>(false);
  readonly isComparisonViewerOpen = signal<boolean>(false);
  readonly isArchiveOpen = signal<boolean>(false);
  readonly activeToolModal = signal<UnifiedSuiteTool | null>(null);
  readonly inspectedPart = signal<BookPart | null>(null);
  readonly activeCritique = signal<EditorialCritiqueReport | null>(null);
  readonly isCritiquingPart = signal<boolean>(false);
  readonly isRevisingPart = signal<boolean>(false);

  // Server & Model Status
  readonly serverKeyCount = signal<number>(0);
  readonly serverGeminiConfigured = signal<boolean>(false);
  readonly selectedModel = signal<string>('gemini-4-hydrogen');
  readonly keyTestStatus = signal<string>('');
  readonly isTestingKey = signal<boolean>(false);

  // Window 1 Academic Controls
  readonly projectTitle = signal<string>('');
  readonly subject = signal<string>('ئەدەب و ڕەخنەی ئەدەبی');
  readonly customSubject = signal<string>('');
  readonly subjectsList = [
    'جوگرافیا و ژینگەناسی',
    'پزیشکی و زانستە تەندروستییەکان',
    'یاسا و زانستە سیاسییەکان',
    'ئابووری و کارگێڕی',
    'مێژوو و شوێنەوارناسی',
    'زانستە پەتییەکان (فیزیا، کیمیا، زیندەزانی)',
    'ئەندازیاری و تەکنەلۆژیا',
    'کۆمەڵناسی و دەروونناسی',
    'پەروەردە و فێرکردن',
    'فەلسەفە و هزر',
    'زمانەوانی و ڕێزمان',
    'ئەدەب و ڕەخنەی ئەدەبی',
    'ئایینناسی و شەریعەت',
    'هتد'
  ];
  readonly selectedResearchMethods = signal<string[]>(['میتۆدی وەسفی', 'میتۆدی شیکاری']);
  readonly researchMethod = computed(() => this.selectedResearchMethods().join(' + '));
  readonly empiricalMode = signal<boolean>(true);
  readonly writingType = signal<string>('کتێب');
  readonly writingTypesList = ['داڕشتن', 'ڕاپۆرت', 'لێکۆڵینەوەی دەرچوون', PROPOSAL_WRITING_TYPE, 'ماستەرنامە', 'دکتۆرانامە', 'کتێب'];
  readonly academicLevel = signal<string>('دکتۆرا');
  readonly levelsList = ['قوتابخانە', 'زانکۆ', 'ماستەر', 'دکتۆرا', 'پڕۆفیسۆر'];

  readonly targetPages = signal<number>(30);
  readonly totalWords = computed(() => Math.max(1, Number(this.targetPages() || 1)) * 300);
  readonly calculatedPartsCount = computed(() => {
    const p = Math.max(1, Number(this.targetPages() || 1));
    return p <= 5 ? Math.max(1, p) : Math.max(2, Math.ceil(p / 5));
  });
  readonly activeSubject = computed(() => (this.subject() === 'هتد' ? this.customSubject() : this.subject()));

  // Feature Toggles & Metadata
  readonly roleTriAgent = signal<boolean>(true);
  readonly dialecticMode = signal<boolean>(true);
  readonly copyStyleMode = signal<boolean>(false);
  readonly styleSampleText = signal<string>('');
  readonly styleFileName = signal<string>('');
  readonly comparisonMode = signal<boolean>(false);
  readonly compareText1 = signal<string>('');
  readonly compareFile1Name = signal<string>('');
  readonly compareText2 = signal<string>('');
  readonly compareFile2Name = signal<string>('');
  readonly comparisonAxis = signal<string>('');
  readonly temperature = signal<number>(0.5);
  readonly thinkingTokens = signal<number>(1024);
  readonly outputTokens = signal<number>(8192);
  readonly coverPageMode = signal<boolean>(true);
  readonly universityTemplateId = signal<UniversityTemplateId>('general');
  readonly universityTemplatesList = UNIVERSITY_TEMPLATE_PROFILES;
  readonly universityName = signal<string>('زانکۆی کوردستان — خوێندنی باڵا');
  readonly researcherName = signal<string>('');
  readonly supervisorName = signal<string>('');
  readonly publishYear = signal<string>('٢٠٢٦');
  readonly customSourcesMode = signal<boolean>(false);
  readonly customSourcesText = signal<string>('');
  readonly bibImportNotice = signal<string>('');
  readonly customOutlineMode = signal<boolean>(false);
  readonly customOutlineText = signal<string>('');
  readonly citationStyle = signal<string>('پەراوێزی ژمارەیی کوردی (شیکاگۆ)');
  readonly citationStylesList = ['پەراوێزی ژمارەیی کوردی (شیکاگۆ)', 'APA 7', 'Harvard', 'MLA 9', 'IEEE'];

  // Window 2 & Workspace Runtime State
  readonly parts = signal<BookPart[]>([]);
  readonly isAutoWriting = signal<boolean>(false);
  readonly isAutoHumanizing = signal<boolean>(false);
  readonly isReviewingStructure = signal<boolean>(false);
  readonly activeWritingPartId = signal<number | null>(null);
  readonly isBusyWriting = computed(() =>
    this.isAutoWriting() ||
    this.isAutoHumanizing() ||
    this.isReviewingStructure() ||
    this.activeWritingPartId() !== null ||
    this.parts().some((p) => p.status === 'writing' || p.status === 'humanizing')
  );
  readonly statusMessage = signal<string>('ئامادەیە بۆ کارکردن');
  readonly toolOutputText = signal<string>('');
  readonly isToolRunning = signal<boolean>(false);
  readonly librarySources = signal<string[]>([]);
  readonly ragDocuments = signal<SourceDocumentSummary[]>([]);
  readonly isIngestingRag = signal<boolean>(false);
  readonly ragStatusMessage = signal<string>('');
  readonly savedBooksArchive = signal<ArchivedBookRecord[]>([]);
  readonly currentProjectId = signal<string>('proj_' + Date.now());
  readonly isDownloadingCodebasePdf = signal<boolean>(false);
  readonly isDownloadingCodebaseWord = signal<boolean>(false);
  readonly codebaseDownloadStatus = signal<string>('');
  readonly codebaseFileCount = signal<number | null>(null);
  readonly codebasePageCount = signal<number | null>(null);

  readonly publicationReadiness = computed<PublicationReadinessReport>(() =>
    this.publishingExport.runPublicationReadinessAudit(
      this.buildExportInput(this.parts()),
      this.totalWords(),
      this.glossary.entries()
    )
  );

  readVal(e: Event): string {
    return (e.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null)?.value ?? '';
  }

  readNum(e: Event, fb: number): number {
    const raw = this.readVal(e);
    const n = Number(raw);
    return raw.trim() !== '' && Number.isFinite(n) ? n : fb;
  }

  errMsg(err: unknown, fb = 'هەڵەیەک ڕوویدا.'): string {
    return err instanceof Error && err.message ? err.message : fb;
  }

  hydrateFromStorage(): void {
    try {
      const lastProj = localStorage.getItem('MAM_LAST_PROJECT_ID');
      if (lastProj?.trim()) this.currentProjectId.set(lastProj.trim());
      const savedModel = localStorage.getItem('MAM_GEMINI_MODEL')?.trim();
      if (savedModel) {
        const normalized = /^(?:models\/)?(?:gemini-1\.|gemini-2\.|gemini-3\.1-pro|gemini-3\.8)/i.test(savedModel)
          ? 'gemini-4-hydrogen'
          : savedModel;
        this.selectedModel.set(normalized);
        localStorage.setItem('MAM_GEMINI_MODEL', normalized);
      }
      localStorage.removeItem('MAM_DIRECT_KEYS');
      const savedTpl = localStorage.getItem('MAM_UNIVERSITY_TEMPLATE_ID')?.trim();
      if (savedTpl) {
        const profile = resolveUniversityTemplate(savedTpl);
        this.universityTemplateId.set(profile.id);
      }
    } catch {}
  }

  applyUniversityTemplate(templateId: string): void {
    const profile = resolveUniversityTemplate(templateId);
    this.universityTemplateId.set(profile.id);
    this.universityName.set(profile.nameKu);
    this.citationStyle.set(profile.recommendedCitationStyle);
    try { localStorage.setItem('MAM_UNIVERSITY_TEMPLATE_ID', profile.id); } catch {}
  }

  buildExportInput(parts: BookPart[]) {
    return {
      projectTitle: this.projectTitle() || 'کتێبی_زانستی',
      subject: this.activeSubject(),
      writingType: this.writingType(),
      academicLevel: this.academicLevel(),
      coverPageMode: this.coverPageMode(),
      universityTemplateId: this.universityTemplateId(),
      universityName: this.universityName(),
      researcherName: this.researcherName(),
      supervisorName: this.supervisorName(),
      publishYear: this.publishYear(),
      parts
    };
  }

  buildCloudBundle(): CloudWorkspaceBundle {
    return {
      schemaVersion: 1,
      projectId: this.currentProjectId(),
      title: this.projectTitle() || 'کتێبی بێ ناونیشان',
      subject: this.subject(),
      writingType: this.writingType(),
      academicLevel: this.academicLevel(),
      targetPages: this.targetPages(),
      parts: this.parts(),
      archive: this.savedBooksArchive().slice(0, 15),
      updatedAt: new Date().toISOString()
    };
  }

  applyCloudBundle(b: CloudWorkspaceBundle): void {
    this.currentProjectId.set(b.projectId || 'proj_' + Date.now());
    this.projectTitle.set(b.title || '');
    this.subject.set(this.normalizeSubjectValue(b.subject));
    this.writingType.set(b.writingType || 'کتێب');
    this.academicLevel.set(b.academicLevel || 'دکتۆرا');
    this.targetPages.set(Math.max(1, Math.min(2000, Number(b.targetPages) || 30)));
    const nextParts = (b.parts as BookPart[]) || [];
    this.parts.set(nextParts);
    this.inspectedPart.set(null);
    this.activeCritique.set(null);
    if (Array.isArray(b.archive) && b.archive.length) {
      this.savedBooksArchive.set(b.archive as ArchivedBookRecord[]);
    }
    this.activeWindow.set(nextParts.length > 0 ? 'window2' : 'window1');
  }

  openBookFromArchive(b: ArchivedBookRecord): void {
    this.currentProjectId.set(b.id);
    this.projectTitle.set(b.title || '');
    this.subject.set(this.normalizeSubjectValue(b.subject));
    this.writingType.set(b.writingType || 'کتێب');
    this.academicLevel.set(b.academicLevel || 'دکتۆرا');
    this.targetPages.set(Math.max(1, Math.min(2000, Number(b.targetPages) || 30)));
    const nextParts = (b.parts as BookPart[]) || [];
    this.parts.set(nextParts);
    this.inspectedPart.set(null);
    this.activeCritique.set(null);
    this.isArchiveOpen.set(false);
    this.activeWindow.set(nextParts.length > 0 ? 'window2' : 'window1');
  }

  restoreLastBookFromArchive(archive: ArchivedBookRecord[]): boolean {
    if (this.parts().length > 0 || this.projectTitle().trim().length > 0) return false;
    const match = archive.find((b) => b.id === this.currentProjectId());
    if (!match) return false;
    this.projectTitle.set(match.title || '');
    this.subject.set(this.normalizeSubjectValue(match.subject));
    this.writingType.set(match.writingType || 'کتێب');
    this.academicLevel.set(match.academicLevel || 'دکتۆرا');
    this.targetPages.set(Math.max(1, Math.min(2000, Number(match.targetPages) || 30)));
    const nextParts = (match.parts as BookPart[]) || [];
    this.parts.set(nextParts);
    this.activeWindow.set(nextParts.length > 0 ? 'window2' : 'window1');
    return true;
  }

  startNewBookProject(): void {
    this.currentProjectId.set('proj_' + Date.now());
    this.projectTitle.set('');
    this.customSubject.set('');
    this.parts.set([]);
    this.inspectedPart.set(null);
    this.activeCritique.set(null);
    this.customSourcesMode.set(false);
    this.customSourcesText.set('');
    this.bibImportNotice.set('');
    this.customOutlineMode.set(false);
    this.customOutlineText.set('');
    this.copyStyleMode.set(false);
    this.styleSampleText.set('');
    this.styleFileName.set('');
    this.comparisonMode.set(false);
    this.compareText1.set('');
    this.compareFile1Name.set('');
    this.compareText2.set('');
    this.compareFile2Name.set('');
    this.comparisonAxis.set('');
    this.toolOutputText.set('');
    this.ragStatusMessage.set('');
    this.isAutoWriting.set(false);
    this.isAutoHumanizing.set(false);
    this.isReviewingStructure.set(false);
    this.activeWritingPartId.set(null);
    this.isArchiveOpen.set(false);
    this.activeWindow.set('window1');
  }

  addNewPartManual(): void {
    const list = [...this.parts()];
    const nextId = list.length + 1;
    list.push({
      id: nextId,
      title: 'بەشی ' + nextId + ': تەوەری نوێی شیکاری',
      targetPages: 10,
      targetWords: 3000,
      content: '',
      summary: '',
      lastFootnoteNum: 0,
      sourcesLedger: '',
      wordCount: 0,
      status: 'pending'
    });
    this.parts.set(list);
  }

  movePartOrder(i: number, dir: number): void {
    if (this.isBusyWriting()) {
      this.statusMessage.set('⚠️ لە کاتی نووسین یان پێداچوونەوەی چالاکدا ناتوانیت ڕیزبەندیی بەشەکان بگۆڕیت.');
      return;
    }
    const list = [...this.parts()];
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const inspected = this.inspectedPart();
    const inspectedRef = inspected ? list.find((p) => p.id === inspected.id) : undefined;
    [list[i], list[j]] = [list[j], list[i]];
    const renumbered = list.map((p, idx) => ({ ...p, id: idx + 1 }));
    this.parts.set(renumbered);
    if (inspectedRef) {
      const movedIdx = list.indexOf(inspectedRef);
      if (movedIdx >= 0) this.inspectedPart.set(renumbered[movedIdx]);
    }
  }

  removePartManual(i: number): void {
    if (this.isBusyWriting()) {
      this.statusMessage.set('⚠️ لە کاتی نووسین یان پێداچوونەوەی چالاکدا ناتوانیت بەش بسڕیتەوە.');
      return;
    }
    const list = this.parts();
    const removed = list[i];
    if (!removed) return;
    const inspected = this.inspectedPart();
    const inspectedRef = inspected && inspected.id !== removed.id ? list.find((p) => p.id === inspected.id) : undefined;
    const filtered = list.filter((_, idx) => idx !== i);
    const renumbered = filtered.map((p, idx) => ({ ...p, id: idx + 1 }));
    this.parts.set(renumbered);
    if (inspected?.id === removed.id) {
      this.inspectedPart.set(null);
      this.activeCritique.set(null);
    } else if (inspectedRef) {
      const nextIdx = filtered.indexOf(inspectedRef);
      if (nextIdx >= 0) this.inspectedPart.set(renumbered[nextIdx]);
    }
  }

  async importBibRisFile(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement | null;
    const file = inputEl?.files?.[0];
    if (!file) return;
    try {
      const rawText = await file.text();
      const result = importBibOrRisText(rawText, file.name);
      if (result.entries.length === 0) {
        const warnMsg = `⚠️ هیچ سەرچاوەیەکی دروست لە (${file.name}) نەدۆزرایەوە.`;
        this.bibImportNotice.set(warnMsg);
        this.statusMessage.set(warnMsg);
        return;
      }
      this.customSourcesText.set(mergeCustomSourcesLines(this.customSourcesText(), result.mergedCustomSourcesBlock));
      this.customSourcesMode.set(true);
      const okMsg = `✅ ${result.entries.length} سەرچاوەی (${result.format.toUpperCase()}) لە «${file.name}» هاوردە کران و لە سەرچاوە تایبەتەکاندا قفڵ کران.`;
      this.bibImportNotice.set(okMsg);
      this.statusMessage.set(okMsg);
    } catch (err) {
      this.statusMessage.set(`⚠️ هەڵە لە خوێندنەوەی فایلی سەرچاوە: ${this.errMsg(err)}`);
    } finally {
      if (inputEl) inputEl.value = '';
    }
  }

  private normalizeSubjectValue(raw?: string): string {
    const clean = (raw || '').trim();
    if (!clean || clean === 'ئەدەبی') return 'ئەدەب و ڕەخنەی ئەدەبی';
    if (this.subjectsList.includes(clean)) return clean;
    this.customSubject.set(clean);
    return 'هتد';
  }
}
