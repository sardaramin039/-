import { Component, ChangeDetectionStrategy, OnInit, inject, isDevMode, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { type ArchivedBookRecord } from './services/app-workspace-helpers.service';
import { CloudWorkspaceSyncService } from './services/cloud-workspace-sync.service';
import { PwaInstallService } from './services/pwa-install.service';
import { TerminologyGlossaryService } from './services/terminology-glossary.service';
import { SettingsModalComponent } from './components/settings-modal.component';
import { ArchiveModalComponent } from './components/archive-modal.component';
import { UnifiedSuiteModalComponent, UnifiedSuiteTool } from './components/unified-suite-modal.component';
import { PartInspectorModalComponent } from './components/part-inspector-modal.component';
import { AccountAuthModalComponent } from './components/account-auth-modal.component';
import { DocumentComparisonModalComponent } from './components/document-comparison-modal.component';
import { PublishingStudioModalComponent, PublishingExportFormat } from './components/publishing-studio-modal.component';
import { WorkspaceWindowOneComponent } from './components/workspace-window-one.component';
import { WorkspaceWindowTwoComponent } from './components/workspace-window-two.component';
import { GuidedWorkflowStepperComponent } from './components/guided-workflow-stepper.component';
import { WorkspaceStoreService, type BookPart } from './services/workspace-store.service';
import { WorkspaceWorkflowService } from './services/workspace-workflow.service';
import { WorkspaceWritingService } from './services/workspace-writing.service';

export type { BookPart } from './services/workspace-store.service';

@Component({
  selector: 'app-root',
  imports: [
    CommonModule,
    SettingsModalComponent,
    ArchiveModalComponent,
    UnifiedSuiteModalComponent,
    PartInspectorModalComponent,
    AccountAuthModalComponent,
    PublishingStudioModalComponent,
    DocumentComparisonModalComponent,
    WorkspaceWindowOneComponent,
    WorkspaceWindowTwoComponent,
    GuidedWorkflowStepperComponent
  ],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closeActiveModal()' }
})
export class App implements OnInit {
  readonly store = inject(WorkspaceStoreService);
  private readonly workflow = inject(WorkspaceWorkflowService);
  private readonly writing = inject(WorkspaceWritingService);
  readonly cloudSync = inject(CloudWorkspaceSyncService);
  readonly pwa = inject(PwaInstallService);
  readonly glossary = inject(TerminologyGlossaryService);
  readonly isProductionMode = !isDevMode();

  // Template-bound signals & lists delegated to WorkspaceStoreService
  readonly viewMode = this.store.viewMode;
  readonly activeWindow = this.store.activeWindow;
  readonly darkMode = this.store.darkMode;
  readonly isSettingsOpen = this.store.isSettingsOpen;
  readonly isAccountModalOpen = this.store.isAccountModalOpen;
  readonly isPublishingStudioOpen = this.store.isPublishingStudioOpen;
  readonly isComparisonViewerOpen = this.store.isComparisonViewerOpen;
  readonly isArchiveOpen = this.store.isArchiveOpen;
  readonly activeToolModal = this.store.activeToolModal;
  readonly inspectedPart = this.store.inspectedPart;
  readonly activeCritique = this.store.activeCritique;
  readonly isCritiquingPart = this.store.isCritiquingPart;
  readonly isRevisingPart = this.store.isRevisingPart;
  readonly serverKeyCount = this.store.serverKeyCount;
  readonly serverGeminiConfigured = this.store.serverGeminiConfigured;
  readonly selectedModel = this.store.selectedModel;
  readonly keyTestStatus = this.store.keyTestStatus;
  readonly isTestingKey = this.store.isTestingKey;
  readonly projectTitle = this.store.projectTitle;
  readonly subject = this.store.subject;
  readonly customSubject = this.store.customSubject;
  readonly subjectsList = this.store.subjectsList;
  readonly selectedResearchMethods = this.store.selectedResearchMethods;
  readonly researchMethod = this.store.researchMethod;
  readonly empiricalMode = this.store.empiricalMode;
  readonly writingType = this.store.writingType;
  readonly writingTypesList = this.store.writingTypesList;
  readonly academicLevel = this.store.academicLevel;
  readonly levelsList = this.store.levelsList;
  readonly targetPages = this.store.targetPages;
  readonly totalWords = this.store.totalWords;
  readonly calculatedPartsCount = this.store.calculatedPartsCount;
  readonly publicationReadiness = this.store.publicationReadiness;
  readonly roleTriAgent = this.store.roleTriAgent;
  readonly dialecticMode = this.store.dialecticMode;
  readonly copyStyleMode = this.store.copyStyleMode;
  readonly styleSampleText = this.store.styleSampleText;
  readonly styleFileName = this.store.styleFileName;
  readonly comparisonMode = this.store.comparisonMode;
  readonly compareText1 = this.store.compareText1;
  readonly compareFile1Name = this.store.compareFile1Name;
  readonly compareText2 = this.store.compareText2;
  readonly compareFile2Name = this.store.compareFile2Name;
  readonly comparisonAxis = this.store.comparisonAxis;
  readonly temperature = this.store.temperature;
  readonly thinkingTokens = this.store.thinkingTokens;
  readonly outputTokens = this.store.outputTokens;
  readonly coverPageMode = this.store.coverPageMode;
  readonly universityName = this.store.universityName;
  readonly researcherName = this.store.researcherName;
  readonly supervisorName = this.store.supervisorName;
  readonly publishYear = this.store.publishYear;
  readonly customSourcesMode = this.store.customSourcesMode;
  readonly customSourcesText = this.store.customSourcesText;
  readonly customOutlineMode = this.store.customOutlineMode;
  readonly customOutlineText = this.store.customOutlineText;
  readonly citationStyle = this.store.citationStyle;
  readonly citationStylesList = this.store.citationStylesList;
  readonly parts = this.store.parts;
  readonly writtenPartsCount = computed(() => this.parts().filter((p) => (p.content || '').trim().length > 0).length);
  readonly publishingExportInput = computed(() => this.store.buildExportInput(this.parts()));
  readonly isAutoWriting = this.store.isAutoWriting;
  readonly isAutoHumanizing = this.store.isAutoHumanizing;
  readonly isReviewingStructure = this.store.isReviewingStructure;
  readonly statusMessage = this.store.statusMessage;
  readonly toolOutputText = this.store.toolOutputText;
  readonly isToolRunning = this.store.isToolRunning;
  readonly librarySources = this.store.librarySources;
  readonly ragDocuments = this.store.ragDocuments;
  readonly isIngestingRag = this.store.isIngestingRag;
  readonly ragStatusMessage = this.store.ragStatusMessage;
  readonly savedBooksArchive = this.store.savedBooksArchive;
  readonly currentProjectId = this.store.currentProjectId;
  readonly isDownloadingCodebasePdf = this.store.isDownloadingCodebasePdf;
  readonly isDownloadingCodebaseWord = this.store.isDownloadingCodebaseWord;
  readonly codebaseDownloadStatus = this.store.codebaseDownloadStatus;
  readonly codebaseFileCount = this.store.codebaseFileCount;
  readonly codebasePageCount = this.store.codebasePageCount;

  readVal(e: Event): string { return this.store.readVal(e); }
  readNum(e: Event, fb: number): number { return this.store.readNum(e, fb); }

  ngOnInit() {
    this.store.hydrateFromStorage();
    void this.workflow.loadArchiveList(true);
    void this.workflow.hydrateRagForCurrentProject();
    void this.workflow.refreshServerGeminiStatus();
    void this.workflow.refreshCodebaseInfo();
  }

  saveBookToIdb() { return this.workflow.saveBookToIdb(); }
  syncActiveProjectToCloud(forceOverwrite = false) { return this.workflow.syncActiveProjectToCloud(forceOverwrite); }
  pullProjectFromCloud() { return this.workflow.pullProjectFromCloud(); }
  acceptCloudConflict() { this.workflow.acceptCloudConflict(); }
  handleAccountSignIn(c: { email: string; password: string }) { return this.workflow.handleAccountSignIn(c); }
  handleAccountSignUp(c: { email: string; password: string }) { return this.workflow.handleAccountSignUp(c); }
  loadArchiveList() { return this.workflow.loadArchiveList(); }
  openBookFromArchive(b: ArchivedBookRecord) { this.workflow.openBookFromArchive(b); }
  deleteBookFromArchive(id: string) { return this.workflow.deleteBookFromArchive(id); }
  startNewBookProject() { this.workflow.startNewBookProject(); }
  addNewPartManual() { this.store.addNewPartManual(); }
  movePartOrder(i: number, dir: number) { this.store.movePartOrder(i, dir); }
  removePartManual(i: number) { this.store.removePartManual(i); }
  updatePartTitle(i: number, title: string) { this.workflow.updatePartTitle(i, title); }
  handleInspectedPartUpdated(updated: BookPart) { this.workflow.handleInspectedPartUpdated(updated); }
  downloadBackupJson() { this.workflow.downloadBackupJson(); }
  refreshCodebaseInfo() { return this.workflow.refreshCodebaseInfo(); }
  refreshServerGeminiStatus() { return this.workflow.refreshServerGeminiStatus(); }
  saveSettings() { this.workflow.saveSettings(); }
  downloadCodebasePdf(regenerateFirst = false) { return this.workflow.downloadCodebasePdf(regenerateFirst); }
  downloadCodebaseWord() { return this.workflow.downloadCodebaseWord(); }
  testApiKeyNow() { return this.workflow.testApiKeyNow(); }
  callGeminiDirect(prompt: string, signal?: AbortSignal) { return this.workflow.callGeminiDirect(prompt, signal); }
  normalizeKurdish(text: string) { return this.workflow.normalizeKurdish(text); }
  removeRagDocument(fileName: string) { this.workflow.removeRagDocument(fileName); }
  clearAllRagSources() { this.workflow.clearAllRagSources(); }
  handleFileUpload(event: Event, target: 'style' | 'comp1' | 'comp2' | 'library') { return this.workflow.handleFileUpload(event, target); }
  importBibRisFile(event: Event) { return this.store.importBibRisFile(event); }
  extractTextFromFile(file: File) { return this.workflow.extractTextFromFile(file); }
  sendToWindow2() { return this.writing.sendToWindow2(); }
  reviewStructureAndTitles() { return this.writing.reviewStructureAndTitles(); }
  cancelActiveWriting() { this.writing.cancelActiveWriting(); }
  writeSinglePart(index: number) { return this.writing.writeSinglePart(index); }
  toggleAutoWrite() { return this.writing.toggleAutoWrite(); }
  humanizeSinglePart(index: number, signal?: AbortSignal) { return this.writing.humanizeSinglePart(index, signal); }
  toggleAutoHumanize() { return this.writing.toggleAutoHumanize(); }
  openPartInspector(part: BookPart) { this.writing.openPartInspector(part); }
  runPartCritique(part: BookPart) { return this.writing.runPartCritique(part); }
  applyPartSurgicalRevision(part: BookPart) { return this.writing.applyPartSurgicalRevision(part); }
  extractGlossaryFromAllChapters() { this.workflow.extractGlossaryFromAllChapters(); }
  harmonizeTerminologyAcrossChapters() { this.workflow.harmonizeTerminologyAcrossChapters(); }
  runAiFourLangGlossary() { return this.workflow.runAiFourLangGlossary(); }
  applyGeneratedAbstractToBook(formattedText: string) { this.workflow.applyGeneratedAbstractToBook(formattedText); }
  replaceChapterSentence(payload: { partId: number; oldSentence: string; newSentence: string }) { this.workflow.replaceChapterSentence(payload); }
  openUnifiedToolModal(tool: UnifiedSuiteTool) { return this.workflow.openUnifiedToolModal(tool); }
  sanitizeAllPartsOrthography() { this.workflow.sanitizeAllPartsOrthography(); }
  renumberAllManuscriptFootnotes() { this.workflow.renumberAllManuscriptFootnotes(); }
  saveAllAsBook(format: PublishingExportFormat) { return this.workflow.saveAllAsBook(format); }

  closeActiveModal() {
    if (this.inspectedPart()) { this.inspectedPart.set(null); this.activeCritique.set(null); return; }
    if (this.isComparisonViewerOpen()) { this.isComparisonViewerOpen.set(false); return; }
    if (this.isPublishingStudioOpen()) { this.isPublishingStudioOpen.set(false); return; }
    if (this.isAccountModalOpen()) { this.isAccountModalOpen.set(false); return; }
    if (this.pwa.showIosGuide()) { this.pwa.showIosGuide.set(false); return; }
    if (this.isSettingsOpen()) { this.isSettingsOpen.set(false); return; }
    if (this.activeToolModal()) { this.activeToolModal.set(null); return; }
    if (this.isArchiveOpen()) { this.isArchiveOpen.set(false); }
  }
}
export { App as AppComponent };