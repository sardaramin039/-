import { Component, signal, computed, OnInit, inject, isDevMode } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SourceRagPipelineService, SourceDocumentSummary } from './services/source-rag-pipeline.service';
import { UnifiedWritingGatewayService } from './services/unified-writing-gateway.service';
import { ChapterMemoryGuardService } from './services/chapter-memory-guard.service';
import { RealDocxExporterService } from './services/real-docx-exporter.service';
import { AppWorkspaceHelpersService } from './services/app-workspace-helpers.service';
import { AcademicSuiteBridgeService } from './services/academic-suite-bridge.service';
import { CloudWorkspaceSyncService, CloudWorkspaceBundle } from './services/cloud-workspace-sync.service';
import { PwaInstallService } from './services/pwa-install.service';
import { TerminologyGlossaryService } from './services/terminology-glossary.service';
import { EditorialCritiqueLoopService, EditorialCritiqueReport } from './services/editorial-critique-loop.service';
import { SettingsModalComponent } from './components/settings-modal.component';
import { ArchiveModalComponent } from './components/archive-modal.component';
import { UnifiedSuiteModalComponent, UnifiedSuiteTool } from './components/unified-suite-modal.component';
import { PartInspectorModalComponent } from './components/part-inspector-modal.component';
import { AccountAuthModalComponent } from './components/account-auth-modal.component';
import { AcademicPublishingExportService, PublicationReadinessReport } from './services/academic-publishing-export.service';
import { AcademicSubmissionBundleService } from './services/academic-submission-bundle.service';
import { PublishingStudioModalComponent, PublishingExportFormat } from './components/publishing-studio-modal.component';
import { AcademicOutlineArchitectService } from './services/academic-outline-architect.service'; import { ScholarlyGroundingService } from './services/scholarly-grounding.service';
import { FootnoteRenumberingService } from './services/footnote-renumbering.service'; import { ChapterRevisionHistoryService } from './services/chapter-revision-history.service';

export interface BookPart {
  id: number; title: string; chapterLabel?: string; axisTitle?: string; subBranches?: string[]; chapterObjective?: string;
  targetPages: number; targetWords: number; content: string; summary: string; wordCount: number;
  lastFootnoteNum?: number; sourcesLedger?: string;
  status: 'pending' | 'writing' | 'completed' | 'humanizing' | 'humanized' | 'error'; errorMsg?: string;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, SettingsModalComponent, ArchiveModalComponent, UnifiedSuiteModalComponent, PartInspectorModalComponent, AccountAuthModalComponent, PublishingStudioModalComponent],
  templateUrl: './app.html',
  host: { '(document:keydown.escape)': 'closeActiveModal()' }
})
export class App implements OnInit {
  historyList: any = signal([]); isReadingModeOpen: any = signal(false); toastService: any = { showSuccess() {}, showError() {}, showInfo() {} }; refineForm: any = { get() { return { value: '' }; } }; addChapter: any = () => {}; renameChapter: any = () => {}; deleteChapter: any = () => {}; moveChapterUp: any = () => {}; moveChapterDown: any = () => {}; addAxis: any = () => {}; renameAxis: any = () => {}; deleteAxis: any = () => {}; addBranch: any = () => {}; renameBranch: any = () => {}; deleteBranch: any = () => {}; aiGenerateStructure: any = () => {}; writeSingleBranch: any = () => {}; applyTextFormatting: any = () => {}; injectAcademicSourceCitation: any = () => {}; updateChapterContent: any = () => {}; forceManualSyncNow: any = () => this.syncActiveProjectToCloud(false); exportWordOrPdf: any = () => {}; backupProject: any = () => {}; onBackupFileSelected: any = () => {};

  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly writingGateway = inject(UnifiedWritingGatewayService);
  private readonly chapterMemory = inject(ChapterMemoryGuardService);
  private readonly docxExporter = inject(RealDocxExporterService);
  private readonly helpers = inject(AppWorkspaceHelpersService);
  private readonly suiteBridge = inject(AcademicSuiteBridgeService);
  readonly cloudSync = inject(CloudWorkspaceSyncService); readonly pwa = inject(PwaInstallService); readonly glossary = inject(TerminologyGlossaryService);
  private readonly editorialCritique = inject(EditorialCritiqueLoopService);
  private readonly publishingExport = inject(AcademicPublishingExportService);
  private readonly submissionBundle = inject(AcademicSubmissionBundleService);
  private readonly outlineArchitect = inject(AcademicOutlineArchitectService); private readonly scholarlyGrounding = inject(ScholarlyGroundingService);
  private readonly footnoteRenumberer = inject(FootnoteRenumberingService); private readonly revisionHistory = inject(ChapterRevisionHistoryService);
  readonly isProductionMode = !isDevMode();

  viewMode = signal<'preview' | 'writing'>('preview'); activeWindow = signal<'window1' | 'window2'>('window1');
  isSettingsOpen = signal<boolean>(false); isAccountModalOpen = signal<boolean>(false); isPublishingStudioOpen = signal<boolean>(false);
  activeToolModal = signal<UnifiedSuiteTool | null>(null); inspectedPart = signal<BookPart | null>(null);
  activeCritique = signal<EditorialCritiqueReport | null>(null); isCritiquingPart = signal<boolean>(false); isRevisingPart = signal<boolean>(false);
  rawKeysInput = signal<string>(''); apiKeysList = signal<string[]>([]); currentKeyIndex = signal<number>(0);
  selectedModel = signal<string>('gemini-2.5-flash'); keyTestStatus = signal<string>(''); isTestingKey = signal<boolean>(false);
  darkMode = signal<boolean>(true);

  // Window 1 Academic Controls
  projectTitle = signal<string>(''); subject = signal<string>('ئەدەبی'); customSubject = signal<string>('');
  subjectsList = ['جوگرافیا و ژینگەناسی', 'پزیشکی و زانستە تەندروستییەکان', 'یاسا و زانستە سیاسییەکان', 'ئابووری و کارگێڕی', 'مێژوو و شوێنەوارناسی', 'زانستە پەتییەکان (فیزیا، کیمیا، زیندەزانی)', 'ئەندازیاری و تەکنەلۆژیا', 'کۆمەڵناسی و دەروونناسی', 'پەروەردە و فێرکردن', 'فەلسەفە و هزر', 'زمانەوانی و ڕێزمان', 'ئەدەب و ڕەخنەی ئەدەبی', 'ئایینناسی و شەریعەت', 'هتد'];
  researchMethod = signal<string>('میتۆدی شیکاری و ڕەخنەیی');
  methodsList = ['میتۆدی شیکاری و ڕەخنەیی', 'میتۆدی وەسفی و مەیدانی', 'میتۆدی ئەزموونی و داتایی (Quantitative)', 'میتۆدی مێژوویی و بەڵگەنامەیی', 'میتۆدی بەراوردکاریی زانستی', 'میتۆدی تێکەڵ (Mixed-Methods)'];
  empiricalMode = signal<boolean>(true);
  writingType = signal<string>('کتێب'); writingTypesList = ['داڕشتن', 'ڕاپۆرت', 'لێکۆڵینەوەی دەرچوون', 'ماستەرنامە', 'دکتۆرانامە', 'کتێب'];
  academicLevel = signal<string>('دکتۆرا'); levelsList = ['قوتابخانە', 'زانکۆ', 'ماستەر', 'دکتۆرا', 'پڕۆفیسۆر'];

  targetPages = signal<number>(30);
  totalWords = computed(() => Math.max(1, Number(this.targetPages() || 1)) * 300);
  calculatedPartsCount = computed(() => { const p = Math.max(1, Number(this.targetPages() || 1)); return p <= 5 ? Math.max(1, p) : Math.max(2, Math.ceil(p / 5)); });
  publicationReadiness = computed<PublicationReadinessReport>(() => this.publishingExport.runPublicationReadinessAudit(this.buildExportInput(this.parts()), this.totalWords(), this.glossary.entries()));

  // Feature Toggles & Metadata
  roleTriAgent = signal<boolean>(true); dialecticMode = signal<boolean>(true);
  copyStyleMode = signal<boolean>(false); styleSampleText = signal<string>(''); styleFileName = signal<string>('');
  comparisonMode = signal<boolean>(false); compareText1 = signal<string>(''); compareFile1Name = signal<string>(''); compareText2 = signal<string>(''); compareFile2Name = signal<string>(''); comparisonAxis = signal<string>('');
  temperature = signal<number>(0.5); thinkingTokens = signal<number>(1024); outputTokens = signal<number>(8192);
  coverPageMode = signal<boolean>(true); universityName = signal<string>('زانکۆی کوردستان — خوێندنی باڵا'); researcherName = signal<string>(''); supervisorName = signal<string>(''); publishYear = signal<string>('٢٠٢٦');
  customSourcesMode = signal<boolean>(false); customSourcesText = signal<string>('');
  customOutlineMode = signal<boolean>(false); customOutlineText = signal<string>('');
  citationStyle = signal<string>('پەراوێزی ژمارەیی کوردی (شیکاگۆ)'); citationStylesList = ['پەراوێزی ژمارەیی کوردی (شیکاگۆ)', 'APA 7', 'Harvard', 'MLA 9', 'IEEE'];

  // Window 2 & Workspace State
  parts = signal<BookPart[]>([]);
  isAutoWriting = signal<boolean>(false); isAutoHumanizing = signal<boolean>(false); isReviewingStructure = signal<boolean>(false);
  statusMessage = signal<string>('ئامادەیە بۆ کارکردن'); toolOutputText = signal<string>(''); isToolRunning = signal<boolean>(false);
  librarySources = signal<string[]>([]); ragDocuments = signal<SourceDocumentSummary[]>([]); isIngestingRag = signal<boolean>(false); ragStatusMessage = signal<string>('');
  savedBooksArchive = signal<any[]>([]); isArchiveOpen = signal<boolean>(false); currentProjectId = signal<string>('proj_' + Date.now());
  isDownloadingCodebasePdf = signal<boolean>(false); isDownloadingCodebaseWord = signal<boolean>(false); codebaseDownloadStatus = signal<string>('');

  ngOnInit() {
    this.loadArchiveList();
    try {
      const lastProj = localStorage.getItem('MAM_LAST_PROJECT_ID');
      if (lastProj?.trim()) this.currentProjectId.set(lastProj.trim());
      const saved = localStorage.getItem('MAM_DIRECT_KEYS');
      if (saved?.trim()) this.rawKeysInput.set(saved);
    } catch {}
    void this.hydrateRagForCurrentProject();
    this.parseAndStoreKeys(this.rawKeysInput());
  }

  private async hydrateRagForCurrentProject() {
    const pid = this.currentProjectId();
    try { localStorage.setItem('MAM_LAST_PROJECT_ID', pid); } catch {}
    const [docs] = await Promise.all([this.sourceRag.setActiveProject(pid), this.glossary.setActiveProject(pid)]);
    this.ragDocuments.set(docs);
    this.librarySources.set(docs.map(d => `${d.fileName} (${d.chunkCount} بڕگە${d.pageCount ? ` | ${d.pageCount} ل.` : ''} | ${d.charCount} پیت): ${d.preview}`));
    if (docs.length > 0) this.ragStatusMessage.set(`✅ ${docs.length} سەرچاوەی هەڵگیراوی RAG لە بیرگەی پڕۆژەکە گەڕێنرایەوە.`);
  }

  async saveBookToIdb() {
    try {
      this.savedBooksArchive.set(await this.helpers.saveBookToIdb({ id: this.currentProjectId(), title: this.projectTitle() || 'کتێبی بێ ناونیشان', subject: this.subject(), writingType: this.writingType(), academicLevel: this.academicLevel(), targetPages: this.targetPages(), parts: this.parts(), updatedAt: new Date().toLocaleString('ku-IQ') }));
      if (this.cloudSync.isSignedIn()) void this.syncActiveProjectToCloud(false);
    } catch {}
  }

  private buildCloudBundle(): CloudWorkspaceBundle {
    return { schemaVersion: 1, projectId: this.currentProjectId(), title: this.projectTitle() || 'کتێبی بێ ناونیشان', subject: this.subject(), writingType: this.writingType(), academicLevel: this.academicLevel(), targetPages: this.targetPages(), parts: this.parts(), archive: this.savedBooksArchive().slice(0, 15), updatedAt: new Date().toISOString() };
  }

  private applyCloudBundle(b: CloudWorkspaceBundle) {
    this.currentProjectId.set(b.projectId || ('proj_' + Date.now())); this.projectTitle.set(b.title || ''); this.subject.set(b.subject || 'ئەدەبی');
    this.writingType.set(b.writingType || 'کتێب'); this.academicLevel.set(b.academicLevel || 'دکتۆرا'); this.targetPages.set(b.targetPages || 30);
    this.parts.set((b.parts as BookPart[]) || []); if (Array.isArray(b.archive) && b.archive.length) this.savedBooksArchive.set(b.archive);
    this.activeWindow.set('window2'); void this.hydrateRagForCurrentProject();
  }

  async syncActiveProjectToCloud(forceOverwrite = false) {
    if ((await this.cloudSync.pushWorkspace(this.buildCloudBundle(), { forceOverwrite })) === 'conflict') this.statusMessage.set('⚠️ پێکدادانی وەشان لە هەور؛ پەنجەرەی هەژمار بکەرەوە بۆ چارەسەر.');
  }
  async pullProjectFromCloud() { const b = await this.cloudSync.pullWorkspace(); if (b) { this.applyCloudBundle(b); this.statusMessage.set('✅ پڕۆژەکەت لە هەور وەرگیرا.'); } }
  acceptCloudConflict() { const r = this.cloudSync.conflictRemoteBundle(); if (r) { this.applyCloudBundle(r); this.cloudSync.clearConflict(); this.statusMessage.set('✅ وەشانی هەور پەسەند کرا.'); } }
  async handleAccountSignIn(c: { email: string; password: string }) { if (await this.cloudSync.signIn(c.email, c.password)) await this.pullProjectFromCloud(); }
  async handleAccountSignUp(c: { email: string; password: string }) { await this.cloudSync.signUp(c.email, c.password); }
  async loadArchiveList() { try { this.savedBooksArchive.set(await this.helpers.loadArchiveList()); } catch {} }

  openBookFromArchive(b: any) {
    this.currentProjectId.set(b.id); this.projectTitle.set(b.title || ''); this.subject.set(b.subject || 'ئەدەبی'); this.writingType.set(b.writingType || 'کتێب');
    this.academicLevel.set(b.academicLevel || 'دکتۆرا'); this.targetPages.set(b.targetPages || 30); this.parts.set(b.parts || []);
    this.isArchiveOpen.set(false); this.activeWindow.set('window2'); void this.hydrateRagForCurrentProject();
    this.statusMessage.set('کتێبی (' + b.title + ') لە بیرگەی IndexedDB کرایەوە.');
  }

  async deleteBookFromArchive(id: string) { try { this.savedBooksArchive.set(await this.helpers.deleteBookFromIdb(id)); } catch {} }
  startNewBookProject() { this.currentProjectId.set('proj_' + Date.now()); this.projectTitle.set(''); this.parts.set([]); this.isArchiveOpen.set(false); this.activeWindow.set('window1'); void this.hydrateRagForCurrentProject(); this.statusMessage.set('پڕۆژەی کتێبی نوێ ئامادەیە.'); }
  addNewPartManual() { const list = [...this.parts()], nextId = list.length + 1; list.push({ id: nextId, title: 'بەشی ' + nextId + ': تەوەری نوێی شیکاری', targetPages: 10, targetWords: 3000, content: '', summary: '', lastFootnoteNum: 0, sourcesLedger: '', wordCount: 0, status: 'pending' }); this.parts.set(list); }
  movePartOrder(i: number, dir: number) { const list = [...this.parts()], j = i + dir; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; list.forEach((p, idx) => (p.id = idx + 1)); this.parts.set(list); }
  removePartManual(i: number) { const list = this.parts().filter((_, idx) => idx !== i); list.forEach((p, idx) => (p.id = idx + 1)); this.parts.set(list); }
  downloadBackupJson() { this.helpers.downloadBackupJson(this.projectTitle(), this.parts()); }

  parseAndStoreKeys(raw: string) {
    const parsed = this.helpers.parseKeys(raw); this.apiKeysList.set(parsed); this.currentKeyIndex.set(0);
    try { localStorage.setItem('MAM_DIRECT_KEYS', parsed.join(',')); } catch {}
  }
  saveSettings() { this.parseAndStoreKeys(this.rawKeysInput()); this.statusMessage.set(this.apiKeysList().length + ' کلیلی جیمینی بە سەرکەوتوویی پاشەکەوت کرا.'); this.isSettingsOpen.set(false); }

  async downloadCodebasePdf(regenerateFirst = false) {
    this.isDownloadingCodebasePdf.set(true);
    this.codebaseDownloadStatus.set(regenerateFirst ? '⏳ خەریکی نوێکردنەوەی فایلی PDF...' : '⏳ خەریکی داگرتنی کۆدەکان بە PDF...');
    try {
      const ok = await this.helpers.downloadCodebasePdfFile(regenerateFirst);
      const msg = ok ? '✅ تەواوی کۆدەکانی ئەپەکە بە فایلی PDF دابەزێنرایە ناو ئامێرەکەت.' : '✅ داگرتنی فایلی PDF دەستی پێکرد.';
      this.codebaseDownloadStatus.set(msg); this.statusMessage.set(msg);
    } finally { this.isDownloadingCodebasePdf.set(false); setTimeout(() => this.codebaseDownloadStatus.set(''), 6000); }
  }
  async downloadCodebaseWord() { return this.downloadCodebasePdf(false); }

  async testApiKeyNow() {
    this.parseAndStoreKeys(this.rawKeysInput());
    if (this.apiKeysList().length === 0) { this.keyTestStatus.set('❌ هیچ کلیلێکی دروست نەدۆزرایەوە (دەبێت بە AIza دەست پێ بکات).'); return; }
    this.isTestingKey.set(true); this.keyTestStatus.set('⏳ خەریکی تاقیکردنەوەی پەیوەندیی ڕاستەوخۆیە لەگەڵ گووگڵ...');
    try { this.keyTestStatus.set('✅ سەرکەوتوو بوو! وەڵامی گووگڵ: ' + await this.callGeminiDirect('بە کوردی بنووسە: پەیوەندیی کتێبخانەی مام چالاکە.')); }
    catch (err: any) { this.keyTestStatus.set('❌ هەڵە: ' + (err?.message || 'پەیوەندی سەرکەوتوو نەبوو')); }
    finally { this.isTestingKey.set(false); }
  }

  async callGeminiDirect(prompt: string, signal?: AbortSignal): Promise<string> {
    if (this.apiKeysList().length === 0) { this.isSettingsOpen.set(true); throw new Error('تکایە سەرەتا کلیلی نوێی Gemini لە پەنجەرەی سێتینگ دابنێ.'); }
    return this.helpers.callGeminiDirect(prompt, {
      keys: this.apiKeysList(), currentKeyIndex: this.currentKeyIndex(), selectedModel: this.selectedModel(),
      temperature: this.temperature(), thinkingTokens: this.thinkingTokens(), outputTokens: this.outputTokens(),
      signal, onKeyIndexUsed: (idx) => this.currentKeyIndex.set(idx)
    });
  }

  normalizeKurdish(text: string): string { return this.helpers.normalizeKurdish(text); }
  removeRagDocument(fileName: string) { this.sourceRag.removeDocument(fileName); const docs = this.sourceRag.getDocuments(); this.ragDocuments.set(docs); this.librarySources.set(docs.map(d => `${d.fileName} (${d.chunkCount} بڕگە | ${d.charCount} پیت): ${d.preview}`)); }
  clearAllRagSources() { this.sourceRag.clearAllSources(); this.ragDocuments.set([]); this.librarySources.set([]); this.ragStatusMessage.set('هەموو سەرچاوە بارکراوەکانی RAG سڕانەوە.'); }

  async handleFileUpload(event: Event, target: 'style' | 'comp1' | 'comp2' | 'library') {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    try {
      if (target === 'library') {
        this.isIngestingRag.set(true); this.ragStatusMessage.set(`⏳ خەریکی خوێندنەوە و ئیندێکسکردنی "${file.name}" بۆ سیستەمی RAG...`);
        const summary = await this.sourceRag.ingestFile(file);
        const docs = this.sourceRag.getDocuments(); this.ragDocuments.set(docs);
        this.librarySources.set(docs.map(d => `${d.fileName} (${d.chunkCount} بڕگە${d.pageCount ? ` | ${d.pageCount} ل.` : ''} | ${d.charCount} پیت): ${d.preview}`));
        this.ragStatusMessage.set(`✅ "${summary.fileName}" ئیندێکس کرا (${summary.chunkCount} بڕگە | ${summary.charCount} پیت).`);
        this.statusMessage.set(`✅ سەرچاوەی "${summary.fileName}" زیاد کرا بۆ سیستەمی RAG.`);
      } else {
        const extracted = await this.extractTextFromFile(file);
        if (target === 'style') { this.styleFileName.set(file.name); this.styleSampleText.set(extracted); }
        else if (target === 'comp1') { this.compareFile1Name.set(file.name); this.compareText1.set(extracted); }
        else if (target === 'comp2') { this.compareFile2Name.set(file.name); this.compareText2.set(extracted); }
      }
    } catch (err: any) {
      const msg = err?.message || 'هەڵە لە خوێندنەوەی فایلەکەدا ڕوویدا.';
      if (target === 'library') this.ragStatusMessage.set('❌ ' + msg);
      this.statusMessage.set('❌ ' + msg);
    } finally { if (target === 'library') this.isIngestingRag.set(false); input.value = ''; }
  }

  async extractTextFromFile(file: File): Promise<string> {
    if (/\.(docx|pdf|txt|md)$/i.test(file.name)) return await this.sourceRag.extractText(file);
    try { return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(await file.arrayBuffer())).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20000) || file.name; }
    catch { return file.name; }
  }

  sendToWindow2() {
    const title = this.projectTitle().trim() || 'لێکۆڵینەوەی زانستیی نوێ'; this.projectTitle.set(title);
    const activeSubject = this.subject() === 'هتد' ? this.customSubject() : this.subject();
    const list = this.outlineArchitect.buildStructuredInitialParts({
      projectTitle: title, subject: activeSubject, writingType: this.writingType(), academicLevel: this.academicLevel(),
      researchMethod: this.researchMethod(), totalPages: Math.max(1, Number(this.targetPages() || 1)),
      count: this.calculatedPartsCount(), customOutlineMode: this.customOutlineMode(), customOutlineText: this.customOutlineText()
    });
    this.parts.set(list); this.activeWindow.set('window2');
    this.statusMessage.set(`✅ پێڕستی ئەکادیمیی ${list.length} بەش بە تەوەر و لقە سەربەخۆکانەوە دروست کرا (بێ دووبارەبوونەوەی ناونیشان).`);
  }

  async reviewStructureAndTitles() {
    if (this.parts().length === 0) return;
    this.isReviewingStructure.set(true);
    this.statusMessage.set('⏳ خەریکی داڕشتنی پێڕستی ئەکادیمیی زنجیرەیی (بەش، تەوەر و لقەکان)ە...');
    try {
      const activeSubject = this.subject() === 'هتد' ? this.customSubject() : this.subject();
      const prompt = this.outlineArchitect.buildAiOutlinePrompt({
        projectTitle: this.projectTitle(), subject: activeSubject, writingType: this.writingType(),
        academicLevel: this.academicLevel(), researchMethod: this.researchMethod(), count: this.parts().length
      });
      const updated = this.outlineArchitect.parseAndValidateAiOutline(await this.callGeminiDirect(prompt), this.parts(), this.projectTitle());
      this.parts.set(updated); this.saveBookToIdb();
      this.statusMessage.set('✅ پێڕستی ئەکادیمی (بەشەکان، تەوەرەکان و لقەکان) بەبێ دووبارەکردنەوەی ناونیشان نوێ کرایەوە.');
    } catch (err: any) { this.statusMessage.set('❌ ' + err.message); }
    finally { this.isReviewingStructure.set(false); }
  }

  cancelActiveWriting() { this.writingGateway.abort(); this.isAutoWriting.set(false); this.statusMessage.set('⏹️ پرۆسەی نووسین ڕاگیرا.'); }

  async writeSinglePart(index: number) {
    const current = [...this.parts()], part = current[index];
    if (!part) return;
    current[index] = { ...part, status: 'writing', errorMsg: undefined };
    this.parts.set(current);
    const interMemory = this.chapterMemory.buildInterChapterContext(this.parts().slice(0, index));
    interMemory.lockedTerminology = Array.from(new Set([...this.glossary.formatLockedForPrompt(), ...interMemory.lockedTerminology])).slice(0, 48);
    const prevEnding = index > 0 && this.parts()[index - 1].content ? this.parts()[index - 1].content.slice(-500) : '';
    const activeSubject = this.subject() === 'هتد' ? this.customSubject() : this.subject();

    this.statusMessage.set('🔎 خەریکی هێنانی سەرچاوە باوەڕپێکراوەکان (OpenAlex / Crossref / Google Books)...');
    const [ragContext, grounding] = await Promise.all([
      this.ragDocuments().length > 0 ? this.sourceRag.retrieveRelevantContext(`${this.projectTitle()} ${part.title}`, this.customSourcesMode() ? 10 : 6).catch(() => '') : Promise.resolve(''),
      this.scholarlyGrounding.fetchCredibleSources({
        projectTitle: this.projectTitle(), partTitle: part.title, subject: activeSubject, subBranches: part.subBranches,
        customSourcesMode: this.customSourcesMode(), customSourcesText: this.customSourcesText()
      })
    ]);
    const combinedSources = [grounding.promptBlock, this.customSourcesMode() && this.customSourcesText().trim() ? this.customSourcesText().trim() : '', ragContext].filter(Boolean).join('\n\n---\n\n');
    this.statusMessage.set(`⏳ خەریکی نووسینی (${part.title}) بە ${grounding.sources.length} سەرچاوەی باوەڕپێکراو...`);

    const { payload, instructions } = this.helpers.buildWriteRequest({
      projectTitle: this.projectTitle(), subject: activeSubject, researchMethod: this.researchMethod(), writingType: this.writingType(), academicLevel: this.academicLevel(),
      mappedLevel: this.writingGateway.mapAcademicLevel(this.academicLevel()), citationStyle: this.citationStyle(),
      partId: part.id, totalParts: this.parts().length, partTitle: part.title, axisTitle: part.axisTitle, subBranches: part.subBranches, chapterObjective: part.chapterObjective,
      targetPages: part.targetPages, targetWords: part.targetWords, prevEnding, nextPartTitle: this.parts()[index + 1]?.title || '', interMemory, combinedSources,
      roleTriAgent: this.roleTriAgent(), dialecticMode: this.dialecticMode(), copyStyleMode: this.copyStyleMode(), styleSampleText: this.styleSampleText(),
      comparisonMode: this.comparisonMode(), compareText1: this.compareText1(), compareText2: this.compareText2(), comparisonAxis: this.comparisonAxis(),
      customSourcesMode: this.customSourcesMode(), customOutlineMode: this.customOutlineMode(), customOutlineText: this.customOutlineText()
    });

    try {
      const outcome = await this.writingGateway.writeSubSection(payload, {
        onStatus: (msg) => this.statusMessage.set('⏳ ' + msg),
        onStreamUpdate: (liveMarkdown, liveWc, step) => {
          const liveList = [...this.parts()];
          if (liveList[index]) {
            liveList[index] = { ...liveList[index], content: this.normalizeKurdish(liveMarkdown), wordCount: liveWc, status: 'writing' };
            this.parts.set(liveList);
            if (this.inspectedPart()?.id === part.id) this.inspectedPart.set(liveList[index]);
          }
          this.statusMessage.set(`✍️ پەخشی ڕاستەوخۆی بەشی ${part.id} (${liveWc} وشە)${step ? ' — ' + step : ''}...`);
        },
        directFallback: (signal) => this.callGeminiDirect(instructions, signal)
      });

      const enforced = this.scholarlyGrounding.enforceAcademicCitationsAndQuotes(this.normalizeKurdish(outcome.text), grounding.sources, interMemory.lastFootnoteNum, this.citationStyle());
      const text = enforced.finalText;
      const wc = text.split(/\s+/).filter(Boolean).length;
      const mergedBib = [outcome.bibliography, enforced.sourcesLedger].filter(Boolean).join('\n');
      const snapshot = this.chapterMemory.extractChapterMemory(text, interMemory.lastFootnoteNum, interMemory.cumulativeSourcesLedger, mergedBib);
      const lastFn = Math.max(snapshot.lastFootnoteNum, enforced.lastFootnoteNum);
      const addedTerms = this.glossary.autoExtractAndMerge(text, part.id);
      const updated = [...this.parts()];
      if (part.content?.trim()) this.revisionHistory.saveSnapshot(this.currentProjectId(), part.id, part.content, 'پێش دووبارەنووسینی بەش', part.sourcesLedger);
      updated[index] = { ...updated[index], content: text, summary: snapshot.summary, lastFootnoteNum: lastFn, sourcesLedger: snapshot.sourcesLedger || enforced.sourcesLedger, wordCount: wc, status: 'completed', errorMsg: undefined };
      this.parts.set(updated); this.saveBookToIdb(); void this.cloudSync.refreshQuota();
      const quickAudit = this.editorialCritique.runDeterministicAudit(updated[index], updated);
      if (this.inspectedPart()?.id === part.id) { this.inspectedPart.set(updated[index]); this.activeCritique.set(quickAudit); }
      this.statusMessage.set(`✅ بەشی ${part.id} تەواو بوو (${wc} وشە | ${enforced.verifiedSourcesCount} سەرچاوە | پەراوێز: ${lastFn} | وتەی «...»: ${enforced.quoteCount}${addedTerms ? ` | +${addedTerms} زاراوە` : ''}).`);
    } catch (err: any) {
      const updated = [...this.parts()];
      if (err?.name === 'AbortError') {
        updated[index] = { ...updated[index], status: updated[index]?.content?.trim() ? 'completed' : 'pending', errorMsg: undefined };
        this.parts.set(updated); this.saveBookToIdb(); this.statusMessage.set('⏹️ نووسینی بەشی ' + part.id + ' ڕاگیرا.');
        return;
      }
      updated[index] = { ...updated[index], status: 'error', errorMsg: err.message };
      this.parts.set(updated); this.saveBookToIdb(); this.statusMessage.set('❌ هەڵە لە بەشی ' + part.id + ': ' + err.message);
    }
  }

  async toggleAutoWrite() {
    if (this.isAutoWriting()) {
      this.writingGateway.abort();
      this.isAutoWriting.set(false);
      if (this.parts().some(p => p.content)) { this.downloadBackupJson(); this.statusMessage.set('⏹️ ئۆتۆڕایت وەستێنرا و کۆپییەکی پاڵپشت دابەزێنرا.'); }
      else this.statusMessage.set('⏹️ ئۆتۆڕایت وەستێنرا.');
      return;
    }
    this.isAutoWriting.set(true);
    for (let i = 0; i < this.parts().length; i++) {
      if (!this.isAutoWriting()) break;
      if (this.parts()[i].status !== 'completed' && this.parts()[i].status !== 'humanized') {
        await this.writeSinglePart(i);
        if (this.isAutoWriting() && i < this.parts().length - 1) { this.statusMessage.set('⏳ پشووی پاراستنی کلیلەکان (٣ چرکە)...'); await new Promise(r => setTimeout(r, 3000)); }
      }
    }
    this.isAutoWriting.set(false);
  }

  async humanizeSinglePart(index: number) {
    const current = [...this.parts()], part = current[index];
    if (!part || !part.content) return;
    current[index] = { ...part, status: 'humanizing' }; this.parts.set(current);
    this.statusMessage.set('✨ خەریکی هیومانایزکردنی بەشی ' + part.id + 'ە (بە پاسەوانی ئەکادیمی)...');
    try {
      const prompt = `ئەم دەقە زانستییە بە شێوازێکی تەواو مرۆیی و ئەکادیمیی باڵا (ئاستی ${this.academicLevel()}) دابڕێژەرەوە. هەرگیز هیچ ژمارە، ساڵ، ڕێژەی سەدی، هێمای پەراوێز، سەرچاوەی ناو کەوانە، DOI/ISBN یان دەقی ناو کەوانەی وتە مەگۆڕە و مەسڕەوە:\n\n${part.content}`;
      const guard = this.chapterMemory.verifyHumanizedRewrite(part.content, await this.callGeminiDirect(prompt));
      const updated = [...this.parts()];
      if (guard.accepted && part.content?.trim()) this.revisionHistory.saveSnapshot(this.currentProjectId(), part.id, part.content, 'پێش هیومانایزکردنی بەش', part.sourcesLedger);
      updated[index] = guard.accepted
        ? { ...updated[index], content: guard.finalText, wordCount: guard.finalText.split(/\s+/).filter(Boolean).length, status: 'humanized' }
        : { ...updated[index], content: guard.finalText, status: 'completed' };
      this.parts.set(updated); this.saveBookToIdb();
      if (this.inspectedPart()?.id === part.id) this.inspectedPart.set(updated[index]);
      this.statusMessage.set(guard.accepted ? ('✨ بەشی ' + part.id + ' بە سەرکەوتوویی و بە پشکنینی پاسەوانی ئەکادیمی هیومانایز کرا.') : (guard.warning || '⚠️ پاسەوانی ئەکادیمی: هیومانایز ڕەتکرایەوە و دەقە ڕەسەنەکە پارێزرا.'));
    } catch (err: any) {
      const updated = [...this.parts()]; updated[index] = { ...updated[index], status: 'completed' };
      this.parts.set(updated); this.saveBookToIdb(); this.statusMessage.set('❌ ' + err.message);
    }
  }

  async toggleAutoHumanize() {
    if (this.isAutoHumanizing()) { this.isAutoHumanizing.set(false); return; }
    this.isAutoHumanizing.set(true);
    for (let i = 0; i < this.parts().length && this.isAutoHumanizing(); i++) {
      if (this.parts()[i].content && this.parts()[i].status !== 'humanized') {
        await this.humanizeSinglePart(i);
        if (this.isAutoHumanizing() && i < this.parts().length - 1) await new Promise(r => setTimeout(r, 3000));
      }
    }
    this.isAutoHumanizing.set(false);
  }

  openPartInspector(part: BookPart) {
    this.inspectedPart.set(part);
    this.activeCritique.set(part.content?.trim() ? this.editorialCritique.runDeterministicAudit(part, this.parts()) : null);
  }

  async runPartCritique(part: BookPart) {
    this.isCritiquingPart.set(true);
    const activeSubject = this.subject() === 'هتد' ? this.customSubject() : this.subject();
    try {
      const rep = await this.editorialCritique.runDeepPeerReview(part, this.parts(), { projectTitle: this.projectTitle(), subject: activeSubject, academicLevel: this.academicLevel(), citationStyle: this.citationStyle() }, this.apiKeysList().length ? (p) => this.callGeminiDirect(p) : undefined);
      this.activeCritique.set(rep);
    } finally { this.isCritiquingPart.set(false); }
  }

  async applyPartSurgicalRevision(part: BookPart) {
    this.isRevisingPart.set(true);
    const activeSubject = this.subject() === 'هتد' ? this.customSubject() : this.subject();
    try {
      const report = this.activeCritique()?.partId === part.id ? this.activeCritique()! : this.editorialCritique.runDeterministicAudit(part, this.parts());
      const res = await this.editorialCritique.applyFailClosedSurgicalRevision(part, report, { projectTitle: this.projectTitle(), subject: activeSubject, academicLevel: this.academicLevel(), citationStyle: this.citationStyle() }, this.apiKeysList().length ? (p) => this.callGeminiDirect(p) : undefined);
      if (!res.accepted) { this.statusMessage.set(res.warning || '⚠️ چاکسازیی ورد ڕەتکرایەوە و دەقە ڕەسەنەکە پارێزرا.'); return; }
      const idx = this.parts().findIndex(p => p.id === part.id);
      if (idx >= 0) {
        const list = [...this.parts()]; const clean = this.normalizeKurdish(res.finalText);
        if (list[idx].content?.trim()) this.revisionHistory.saveSnapshot(this.currentProjectId(), part.id, list[idx].content, 'پێش چاکسازیی ورد', list[idx].sourcesLedger);
        list[idx] = { ...list[idx], content: clean, wordCount: clean.split(/\s+/).filter(Boolean).length };
        this.parts.set(list); this.inspectedPart.set(list[idx]); this.saveBookToIdb();
        this.activeCritique.set(this.editorialCritique.runDeterministicAudit(list[idx], list));
      }
      this.statusMessage.set(`✅ بەشی #${part.id} بە چاکسازیی ورد و پشکنینی پاسەوانی ئەکادیمی نوێ کرایەوە.`);
    } catch (err: any) { this.statusMessage.set('❌ ' + (err?.message || 'چاکسازیی ورد سەرکەوتوو نەبوو.')); }
    finally { this.isRevisingPart.set(false); }
  }

  extractGlossaryFromAllChapters() {
    let added = 0; for (const p of this.parts()) added += this.glossary.autoExtractAndMerge(p.content, p.id);
    this.statusMessage.set(added > 0 ? `✅ ${added} زاراوەی نوێ لە بەشەکان دەرهێنرا و قفڵ کرا.` : 'ℹ️ هەموو زاراوە جووتزمانییەکان پێشتر تۆمار کراون.');
  }

  async runAiFourLangGlossary() {
    const written = this.parts().filter(p => p.content.trim().length > 0);
    if (!written.length) { this.toolOutputText.set('سەرەتا لانیکەم بەشێک بنووسە.'); return; }
    this.isToolRunning.set(true); this.toolOutputText.set('⏳ خەریکی ئامادەکردنی فەرهەنگی چوارزمانەی AI...');
    try { this.toolOutputText.set(await this.callGeminiDirect(this.helpers.buildToolPrompt('glossary', written.map(p => p.content).join('\n\n').slice(0, 10000)))); }
    catch (err: any) { this.toolOutputText.set('❌ ' + (err?.message || 'هەڵە لە ئامادەکردنی فەرهەنگ.')); }
    finally { this.isToolRunning.set(false); }
  }

  closeActiveModal() {
    if (this.inspectedPart()) { this.inspectedPart.set(null); this.activeCritique.set(null); return; }
    if (this.isPublishingStudioOpen()) { this.isPublishingStudioOpen.set(false); return; }
    if (this.isAccountModalOpen()) { this.isAccountModalOpen.set(false); return; }
    if (this.pwa.showIosGuide()) { this.pwa.showIosGuide.set(false); return; }
    if (this.isSettingsOpen()) { this.isSettingsOpen.set(false); return; }
    if (this.activeToolModal()) { this.activeToolModal.set(null); return; }
    if (this.isArchiveOpen()) { this.isArchiveOpen.set(false); }
  }

  async openUnifiedToolModal(tool: UnifiedSuiteTool) {
    this.activeToolModal.set(tool);
    if (tool === 'library' || tool === 'reader') return;
    if (tool === 'glossary') { this.toolOutputText.set(''); return; }
    const writtenParts = this.parts().filter(p => p.content.trim().length > 0);
    if (writtenParts.length === 0) { this.toolOutputText.set('تکایە سەرەتا لانیکەم بەشێک بنووسە تا ئەم ئامرازە شیکاریی بۆ بکات.'); return; }
    this.isToolRunning.set(true); this.toolOutputText.set('⏳ خەریکی پەیوەندیکردن بە خزمەتگوزاریی زانستیی سێرڤەرە...');
    const activeSubject = this.subject() === 'هتد' ? this.customSubject() : this.subject();
    try {
      if (tool === 'plagiarism') this.toolOutputText.set((await this.suiteBridge.runPlagiarismAudit(this.projectTitle(), writtenParts)).reportText);
      else if (tool === 'viva') this.toolOutputText.set((await this.suiteBridge.runDefenseRehearsal(this.currentProjectId(), this.projectTitle(), activeSubject, this.researchMethod(), writtenParts)).reportText);
      else if (tool === 'abstract') {
        const aiAbs = this.apiKeysList().length > 0 ? await this.callGeminiDirect(this.helpers.buildToolPrompt('abstract', writtenParts.map(p => p.content).join('\n\n').slice(0, 10000))) : '';
        this.toolOutputText.set(await this.suiteBridge.buildAbstractAndSourcesReport(writtenParts, aiAbs));
      } else this.toolOutputText.set(await this.callGeminiDirect(this.helpers.buildToolPrompt(tool, writtenParts.map(p => p.content).join('\n\n').slice(0, 10000))));
    } catch (err: any) { this.toolOutputText.set('❌ ' + (err?.message || 'هەڵەیەک ڕوویدا.')); }
    finally { this.isToolRunning.set(false); }
  }

  private buildExportInput(parts: BookPart[]) {
    return {
      projectTitle: this.projectTitle() || 'کتێبی_زانستی', subject: this.subject() === 'هتد' ? this.customSubject() : this.subject(),
      writingType: this.writingType(), academicLevel: this.academicLevel(), coverPageMode: this.coverPageMode(),
      universityName: this.universityName(), researcherName: this.researcherName(), supervisorName: this.supervisorName(), publishYear: this.publishYear(), parts
    };
  }

  sanitizeAllPartsOrthography() {
    const res = this.submissionBundle.sanitizeManuscriptOrthography(this.parts());
    if (res.totalReplacements === 0) { this.statusMessage.set('✅ ڕێنووسی سۆرانیی هەموو بەشەکان پاک و بێخەوشە.'); return; }
    this.parts.set(res.cleanedParts); this.saveBookToIdb();
    this.statusMessage.set(`✅ ${res.totalReplacements} پیتی عەرەبیی تێکەڵ لە ${res.affectedPartsCount} بەشدا پاک کرایەوە و پاشەکەوت کرا.`);
  }
  renumberAllManuscriptFootnotes() {
    const res = this.footnoteRenumberer.renumberManuscript(this.parts());
    this.parts.set(res.updatedParts); const open = this.inspectedPart(); if (open) this.inspectedPart.set(res.updatedParts.find(p => p.id === open.id) || open);
    this.saveBookToIdb(); this.statusMessage.set(`✅ ژمارەدانانی ${res.totalFootnotes} پەراوێز لە ${res.changedChaptersCount} بەشدا بە شێوەی زنجیرەیی ڕێک خرایەوە.`);
  }

  async saveAllAsBook(format: PublishingExportFormat) {
    const written = this.parts().filter(p => p.content.trim().length > 0);
    if (written.length === 0) { this.statusMessage.set('⚠️ هیچ بەشێک هێشتا نەنووسراوە بۆ پاشەکەوتکردن!'); return; }
    const exportInput = this.buildExportInput(written);
    const baseName = this.publishingExport.sanitizeFileName(exportInput.projectTitle);
    try {
      if (format === 'word') { this.statusMessage.set('⏳ خەریکی دروستکردنی فایلی فەرمیی Word (.docx)...'); await this.docxExporter.exportDocx(exportInput); this.statusMessage.set('✅ فایلی ڕاستەقینەی Word (.docx) بە فۆڕماتی RTL و سەرچاوەکانەوە دابەزێنرا.'); }
      else if (format === 'pdf') { this.docxExporter.exportPrintablePdf(exportInput); this.statusMessage.set('✅ پەنجەرەی چاپ و پاشەکەوتکردنی PDF (بێ پۆپ‌ئەپ) کرایەوە.'); }
      else if (format === 'latex') { this.publishingExport.downloadTextFile(`${baseName}.tex`, this.publishingExport.buildXeLaTeX(exportInput), 'application/x-tex;charset=utf-8'); this.statusMessage.set('✅ فایلی XeLaTeX (.tex) ئامادە بۆ Overleaf دابەزێنرا.'); }
      else if (format === 'bibtex') { this.publishingExport.downloadTextFile(`${baseName}.bib`, this.publishingExport.buildBibTeX(written), 'application/x-bibtex;charset=utf-8'); this.statusMessage.set('✅ فایلی سەرچاوەکانی BibTeX (.bib) دابەزێنرا.'); }
      else if (format === 'ris') { this.publishingExport.downloadTextFile(`${baseName}.ris`, this.publishingExport.buildRis(written), 'application/x-research-info-systems;charset=utf-8'); this.statusMessage.set('✅ فایلی سەرچاوەکانی RIS (.ris) بۆ Zotero/EndNote دابەزێنرا.'); }
      else if (format === 'glossary_csv') { this.publishingExport.downloadTextFile(`${baseName}_glossary.csv`, this.submissionBundle.buildGlossaryCsv(this.glossary.entries()), 'text/csv;charset=utf-8'); this.statusMessage.set('✅ خشتەی فەرهەنگی زاراوەکان (CSV) دابەزێنرا.'); }
      else if (format === 'bundle') { this.statusMessage.set('⏳ خەریکی دروستکردنی پاکێجی تەواوی پێشکەشکردن (.zip)...'); await this.submissionBundle.downloadSubmissionZip(exportInput, this.publicationReadiness(), this.glossary.entries()); this.statusMessage.set('✅ پاکێجی تەواوی پێشکەشکردن (.zip) بە هەموو فۆڕماتەکانەوە دابەزێنرا.'); }
      else { this.publishingExport.downloadTextFile(`${baseName}.md`, this.publishingExport.buildAcademicMarkdown(exportInput), 'text/markdown;charset=utf-8'); this.statusMessage.set('✅ فایلی Markdown (.md) بە YAML Metadata دابەزێنرا.'); }
    } catch (err: any) { this.statusMessage.set('❌ هەڵە لە هەناردەکردندا: ' + (err?.message || 'نەتوانرا فایلەکە دروست بکرێت')); }
  }
}
export { App as AppComponent };