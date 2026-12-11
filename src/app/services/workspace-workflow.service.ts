import { Injectable, inject } from '@angular/core';
import { SourceRagPipelineService } from './source-rag-pipeline.service';
import { RealDocxExporterService } from './real-docx-exporter.service';
import { AppWorkspaceHelpersService, type ArchivedBookRecord } from './app-workspace-helpers.service';
import { AcademicSuiteBridgeService } from './academic-suite-bridge.service';
import { CloudWorkspaceSyncService } from './cloud-workspace-sync.service';
import { TerminologyGlossaryService } from './terminology-glossary.service';
import { EditorialCritiqueLoopService } from './editorial-critique-loop.service';
import { AcademicPublishingExportService } from './academic-publishing-export.service';
import { AcademicSubmissionBundleService } from './academic-submission-bundle.service';
import { FootnoteRenumberingService } from './footnote-renumbering.service';
import { UnifiedSuiteTool } from '../components/unified-suite-modal.component';
import { PublishingExportFormat } from '../components/publishing-studio-modal.component';
import { WorkspaceStoreService, type BookPart } from './workspace-store.service';
import { auditAndFixSoraniSpellingAndGrammar } from '../../lib/gemini/kurdish-orthography.helper';
import { AcademicCitationInjectorService } from './academic-citation-injector.service';
import { ManuscriptJobQueueService } from './manuscript-job-queue.service';

@Injectable({ providedIn: 'root' })
export class WorkspaceWorkflowService {
  private readonly store = inject(WorkspaceStoreService);
  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly docxExporter = inject(RealDocxExporterService);
  private readonly helpers = inject(AppWorkspaceHelpersService);
  private readonly suiteBridge = inject(AcademicSuiteBridgeService);
  private readonly cloudSync = inject(CloudWorkspaceSyncService);
  private readonly glossary = inject(TerminologyGlossaryService);
  private readonly editorialCritique = inject(EditorialCritiqueLoopService);
  private readonly publishingExport = inject(AcademicPublishingExportService);
  private readonly submissionBundle = inject(AcademicSubmissionBundleService);
  private readonly footnoteRenumberer = inject(FootnoteRenumberingService);
  private readonly citationInjector = inject(AcademicCitationInjectorService);
  private readonly jobQueue = inject(ManuscriptJobQueueService);

  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  async hydrateRagForCurrentProject(): Promise<void> {
    const pid = this.store.currentProjectId();
    try { localStorage.setItem('MAM_LAST_PROJECT_ID', pid); } catch {}
    const [docs] = await Promise.all([this.sourceRag.setActiveProject(pid), this.glossary.setActiveProject(pid), this.jobQueue.loadForProject(pid)]);
    this.store.ragDocuments.set(docs);
    this.store.librarySources.set(docs.map(d => `${d.fileName} (${d.chunkCount} بڕگە${d.pageCount ? ` | ${d.pageCount} ل.` : ''} | ${d.charCount} پیت): ${d.preview}`));
    if (docs.length > 0) this.store.ragStatusMessage.set(`✅ ${docs.length} سەرچاوەی هەڵگیراوی RAG لە بیرگەی پڕۆژەکە گەڕێنرایەوە.`);
  }

  async saveBookToIdb(): Promise<void> {
    try {
      this.store.savedBooksArchive.set(await this.helpers.saveBookToIdb({
        id: this.store.currentProjectId(),
        title: this.store.projectTitle() || 'کتێبی بێ ناونیشان',
        subject: this.store.subject(),
        writingType: this.store.writingType(),
        academicLevel: this.store.academicLevel(),
        targetPages: this.store.targetPages(),
        parts: this.store.parts(),
        updatedAt: new Date().toLocaleString('ku-IQ')
      }));
      if (this.cloudSync.isSignedIn()) void this.syncActiveProjectToCloud(false);
    } catch {}
  }

  scheduleSaveBookToIdb(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => { this.saveTimer = null; void this.saveBookToIdb(); }, 450);
  }

  async syncActiveProjectToCloud(forceOverwrite = false): Promise<void> {
    if ((await this.cloudSync.pushWorkspace(this.store.buildCloudBundle(), { forceOverwrite })) === 'conflict') {
      this.store.statusMessage.set('⚠️ پێکدادانی وەشان لە هەور؛ پەنجەرەی هەژمار بکەرەوە بۆ چارەسەر.');
    }
  }

  async pullProjectFromCloud(): Promise<void> {
    const b = await this.cloudSync.pullWorkspace();
    if (b) {
      this.store.applyCloudBundle(b);
      void this.hydrateRagForCurrentProject();
      this.store.statusMessage.set('✅ پڕۆژەکەت لە هەور وەرگیرا.');
    }
  }

  acceptCloudConflict(): void {
    const r = this.cloudSync.conflictRemoteBundle();
    if (r) {
      this.store.applyCloudBundle(r);
      this.cloudSync.clearConflict();
      void this.hydrateRagForCurrentProject();
      this.store.statusMessage.set('✅ وەشانی هەور پەسەند کرا.');
    }
  }

  async handleAccountSignIn(c: { email: string; password: string }): Promise<void> {
    if (await this.cloudSync.signIn(c.email, c.password)) await this.pullProjectFromCloud();
  }

  async handleAccountSignUp(c: { email: string; password: string }): Promise<void> {
    await this.cloudSync.signUp(c.email, c.password);
  }

  async loadArchiveList(restoreMatching = false): Promise<void> {
    try {
      const archive = await this.helpers.loadArchiveList();
      this.store.savedBooksArchive.set(archive);
      if (restoreMatching) {
        const restored = this.store.restoreLastBookFromArchive(archive);
        if (restored) {
          this.store.statusMessage.set('✅ دوایین پڕۆژەی کارکردنت لە بیرگەی ناوخۆیی گەڕێنرایەوە.');
        }
      }
    } catch {}
  }

  openBookFromArchive(b: ArchivedBookRecord): void {
    this.store.openBookFromArchive(b);
    void this.hydrateRagForCurrentProject();
    this.store.statusMessage.set('کتێبی (' + b.title + ') لە بیرگەی IndexedDB کرایەوە.');
  }

  async deleteBookFromArchive(id: string): Promise<void> {
    try { this.store.savedBooksArchive.set(await this.helpers.deleteBookFromIdb(id)); } catch {}
  }

  startNewBookProject(): void {
    this.store.startNewBookProject();
    void this.hydrateRagForCurrentProject();
    this.store.statusMessage.set('پڕۆژەی کتێبی نوێ ئامادەیە.');
  }

  updatePartTitle(i: number, title: string): void {
    const list = [...this.store.parts()];
    if (!list[i]) return;
    list[i] = { ...list[i], title };
    this.store.parts.set(list);
    if (this.store.inspectedPart()?.id === list[i].id) this.store.inspectedPart.set(list[i]);
    this.scheduleSaveBookToIdb();
  }

  handleInspectedPartUpdated(updated: BookPart): void {
    const list = this.store.parts().map(p => p.id === updated.id ? updated : p);
    this.store.parts.set(list);
    this.store.inspectedPart.set(updated);
    this.store.activeCritique.set(updated.content?.trim() ? this.editorialCritique.runDeterministicAudit(updated, list) : null);
    this.scheduleSaveBookToIdb();
  }

  downloadBackupJson(): void {
    this.helpers.downloadBackupJson(this.store.projectTitle(), this.store.parts());
  }

  async refreshCodebaseInfo(): Promise<void> {
    if (typeof window === 'undefined') return;
    const info = await this.helpers.fetchCodebaseInfo();
    if (info) { this.store.codebaseFileCount.set(info.fileCount); this.store.codebasePageCount.set(info.pageCount); }
  }

  async refreshServerGeminiStatus(): Promise<void> {
    if (typeof window === 'undefined') return;
    const st = await this.helpers.fetchServerGeminiStatus();
    if (st) { this.store.serverGeminiConfigured.set(st.configured); this.store.serverKeyCount.set(st.keyCount); }
  }

  saveSettings(): void {
    try { localStorage.setItem('MAM_GEMINI_MODEL', this.store.selectedModel()); } catch {}
    this.store.statusMessage.set('ڕێکخستنەکانی مۆدێلی سێرڤەر بە سەرکەوتوویی پاشەکەوت کران.');
    this.store.isSettingsOpen.set(false);
  }

  async downloadCodebasePdf(regenerateFirst = false): Promise<void> {
    this.store.isDownloadingCodebasePdf.set(true);
    this.store.codebaseDownloadStatus.set(regenerateFirst ? '⏳ خەریکی نوێکردنەوەی فایلی PDF...' : '⏳ خەریکی داگرتنی کۆدەکان بە PDF...');
    try {
      const ok = await this.helpers.downloadCodebasePdfFile(regenerateFirst);
      const msg = ok ? '✅ تەواوی کۆدەکانی ئەپەکە بە فایلی PDF دابەزێنرایە ناو ئامێرەکەت.' : '✅ داگرتنی فایلی PDF دەستی پێکرد.';
      this.store.codebaseDownloadStatus.set(msg);
      this.store.statusMessage.set(msg);
      if (regenerateFirst) void this.refreshCodebaseInfo();
    } finally {
      this.store.isDownloadingCodebasePdf.set(false);
      setTimeout(() => this.store.codebaseDownloadStatus.set(''), 6000);
    }
  }

  async downloadCodebaseWord(): Promise<void> {
    this.store.isDownloadingCodebaseWord.set(true);
    this.store.codebaseDownloadStatus.set('⏳ خەریکی داگرتنی کۆدەکانی ئەپەکە بە فایلی Word...');
    try {
      const ok = await this.helpers.downloadCodebaseWordFile();
      const msg = ok ? '✅ تەواوی کۆدەکانی ئەپەکە بە فایلی Word دابەزێنرایە ناو ئامێرەکەت.' : '✅ داگرتنی فایلی Word دەستی پێکرد.';
      this.store.codebaseDownloadStatus.set(msg);
      this.store.statusMessage.set(msg);
    } finally {
      this.store.isDownloadingCodebaseWord.set(false);
      setTimeout(() => this.store.codebaseDownloadStatus.set(''), 6000);
    }
  }

  async testApiKeyNow(): Promise<void> {
    this.store.isTestingKey.set(true);
    this.store.keyTestStatus.set('⏳ خەریکی تاقیکردنەوەی پەیوەندیی سێرڤەری Geminiـە...');
    await this.refreshServerGeminiStatus();
    try {
      this.store.keyTestStatus.set('✅ سەرکەوتوو بوو! وەڵامی سێرڤەر: ' + await this.callGeminiDirect('بە کوردی بنووسە: پەیوەندیی کتێبخانەی مام چالاکە.'));
    } catch (err: unknown) {
      this.store.keyTestStatus.set('❌ هەڵە: ' + this.store.errMsg(err, 'پەیوەندی سەرکەوتوو نەبوو'));
    } finally {
      this.store.isTestingKey.set(false);
    }
  }

  async callGeminiDirect(prompt: string, signal?: AbortSignal): Promise<string> {
    const headers = await this.cloudSync.getRequestHeaders(true);
    return this.helpers.callGeminiDirect(prompt, {
      selectedModel: this.store.selectedModel(),
      temperature: this.store.temperature(),
      thinkingTokens: this.store.thinkingTokens(),
      outputTokens: this.store.outputTokens(),
      signal,
      headers
    });
  }

  normalizeKurdish(text: string): string {
    return this.helpers.normalizeKurdish(text);
  }

  removeRagDocument(fileName: string): void {
    this.sourceRag.removeDocument(fileName);
    const docs = this.sourceRag.getDocuments();
    this.store.ragDocuments.set(docs);
    this.store.librarySources.set(docs.map(d => `${d.fileName} (${d.chunkCount} بڕگە | ${d.charCount} پیت): ${d.preview}`));
  }

  clearAllRagSources(): void {
    this.sourceRag.clearAllSources();
    this.store.ragDocuments.set([]);
    this.store.librarySources.set([]);
    this.store.ragStatusMessage.set('هەموو سەرچاوە بارکراوەکانی RAG سڕانەوە.');
  }

  async handleFileUpload(event: Event, target: 'style' | 'comp1' | 'comp2' | 'library'): Promise<void> {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    try {
      if (target === 'library') {
        this.store.isIngestingRag.set(true);
        this.store.ragStatusMessage.set(`⏳ خەریکی خوێندنەوە و ئیندێکسکردنی "${file.name}" بۆ سیستەمی RAG...`);
        const summary = await this.sourceRag.ingestFile(file, (msg) => {
          this.store.ragStatusMessage.set(msg);
          this.store.statusMessage.set(msg);
        });
        const docs = this.sourceRag.getDocuments();
        this.store.ragDocuments.set(docs);
        this.store.librarySources.set(docs.map(d => `${d.fileName} (${d.chunkCount} بڕگە${d.pageCount ? ` | ${d.pageCount} ل.` : ''} | ${d.charCount} پیت): ${d.preview}`));
        this.store.ragStatusMessage.set(`✅ "${summary.fileName}" ئیندێکس کرا (${summary.chunkCount} بڕگە | ${summary.charCount} پیت).`);
        this.store.statusMessage.set(`✅ سەرچاوەی "${summary.fileName}" زیاد کرا بۆ سیستەمی RAG.`);
      } else {
        const extracted = await this.extractTextFromFile(file);
        if (target === 'style') { this.store.styleFileName.set(file.name); this.store.styleSampleText.set(extracted); }
        else if (target === 'comp1') { this.store.compareFile1Name.set(file.name); this.store.compareText1.set(extracted); }
        else if (target === 'comp2') { this.store.compareFile2Name.set(file.name); this.store.compareText2.set(extracted); }
      }
    } catch (err: unknown) {
      const msg = this.store.errMsg(err, 'هەڵە لە خوێندنەوەی فایلەکەدا ڕوویدا.');
      if (target === 'library') this.store.ragStatusMessage.set('❌ ' + msg);
      this.store.statusMessage.set('❌ ' + msg);
    } finally {
      if (target === 'library') this.store.isIngestingRag.set(false);
      input.value = '';
    }
  }

  async extractTextFromFile(file: File): Promise<string> {
    if (/\.(docx|pdf|txt|md)$/i.test(file.name)) return await this.sourceRag.extractText(file);
    try {
      return new TextDecoder('utf-8', { fatal: false })
        .decode(new Uint8Array(await file.arrayBuffer()))
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 20000) || file.name;
    } catch {
      return file.name;
    }
  }

  extractGlossaryFromAllChapters(): void {
    let added = 0;
    for (const p of this.store.parts()) added += this.glossary.autoExtractAndMerge(p.content, p.id);
    this.store.statusMessage.set(added > 0 ? `✅ ${added} زاراوەی نوێ لە بەشەکان دەرهێنرا و قفڵ کرا.` : 'ℹ️ هەموو زاراوە جووتزمانییەکان پێشتر تۆمار کراون.');
  }

  harmonizeTerminologyAcrossChapters(): void {
    const locked = this.glossary.lockedEntries();
    if (locked.length === 0) {
      this.store.toolOutputText.set('⚠️ هیچ زاراوەیەکی قفڵکراو نییە؛ سەرەتا زاراوەکان لە بەشەکان دەربهێنە یان دەستی زیادیان بکە.');
      this.store.statusMessage.set('⚠️ سەرەتا زاراوەیەک قفڵ بکە بۆ یەکخستنی بەشەکان.');
      return;
    }

    const auditBefore = this.glossary.auditCrossChapterVariants(this.store.parts());
    let totalReplacements = 0;
    let changedChapters = 0;
    const notes = new Set<string>();

    const updatedParts = this.store.parts().map((part) => {
      if (!part.content?.trim()) return part;
      const res = this.glossary.harmonizeChapterText(part.content);
      if (res.replacementsCount === 0 || res.updatedText === part.content) return part;
      changedChapters += 1;
      totalReplacements += res.replacementsCount;
      res.notes.forEach((n) => notes.add(n));
      const wordCount = res.updatedText.trim() ? res.updatedText.trim().split(/\s+/).filter(Boolean).length : 0;
      return { ...part, content: res.updatedText, wordCount };
    });

    if (changedChapters > 0) {
      this.store.parts.set(updatedParts);
      const open = this.store.inspectedPart();
      if (open) {
        const synced = updatedParts.find((p) => p.id === open.id) || open;
        this.store.inspectedPart.set(synced);
        this.store.activeCritique.set(synced.content?.trim() ? this.editorialCritique.runDeterministicAudit(synced, updatedParts) : null);
      }
      void this.saveBookToIdb();
      const summary = `✅ ${totalReplacements} زاراوە لە ${changedChapters} بەشدا یەکخرانەوە بەپێی ${locked.length} زاراوەی قفڵکراو.`;
      this.store.statusMessage.set(summary);
      this.store.toolOutputText.set(`${summary}\n${Array.from(notes).slice(0, 8).map((n) => `• ${n}`).join('\n')}`);
      return;
    }

    const cleanMsg = auditBefore.totalConflicts === 0
      ? `✅ هەموو بەشەکان لەسەر ${locked.length} زاراوە قفڵکراوەکە یەکگرتوون و هیچ ناکۆکییەک نییە.`
      : `ℹ️ ناکۆکیی بەراوردکاری:\n${auditBefore.findings.slice(0, 6).map((f) => `• ${f}`).join('\n')}`;
    this.store.toolOutputText.set(cleanMsg);
    this.store.statusMessage.set('✅ پشکنینی یەکگرتوویی زاراوەکان تەواو بوو.');
  }

  async runAiFourLangGlossary(): Promise<void> {
    const written = this.store.parts().filter(p => p.content.trim().length > 0);
    if (!written.length) { this.store.toolOutputText.set('سەرەتا لانیکەم بەشێک بنووسە.'); return; }
    this.store.isToolRunning.set(true);
    this.store.toolOutputText.set('⏳ خەریکی ئامادەکردنی فەرهەنگی چوارزمانەی AI...');
    try {
      this.store.toolOutputText.set(await this.callGeminiDirect(this.helpers.buildToolPrompt('glossary', written.map(p => p.content).join('\n\n').slice(0, 10000))));
    } catch (err: unknown) {
      this.store.toolOutputText.set('❌ ' + this.store.errMsg(err, 'هەڵە لە ئامادەکردنی فەرهەنگ.'));
    } finally {
      this.store.isToolRunning.set(false);
    }
  }

  applyGeneratedAbstractToBook(formattedText: string): void {
    this.store.parts.set(this.helpers.mergeGeneratedAbstractPart(this.store.parts(), formattedText));
    void this.saveBookToIdb();
    this.store.statusMessage.set('✅ پوختەی زانستیی توێژینەوە بۆ کتێبەکە زیاد کرا.');
  }

  replaceChapterSentence(payload: { partId: number; oldSentence: string; newSentence: string }): void {
    const cleanNew = (payload.newSentence || '').trim();
    if (!cleanNew || !payload.oldSentence) return;
    let replaced = false;
    const nextParts = this.store.parts().map((p) => {
      if (p.id !== payload.partId || !p.content.includes(payload.oldSentence)) return p;
      replaced = true;
      const content = p.content.replace(payload.oldSentence, cleanNew);
      const wordCount = content.trim() ? content.trim().split(/\s+/).filter(Boolean).length : 0;
      return { ...p, content, wordCount };
    });
    if (!replaced) return;
    this.store.parts.set(nextParts);
    void this.saveBookToIdb();
    this.store.statusMessage.set(`✅ ڕستەی هاوشێوە لە بەشی ${payload.partId} بە داڕشتنەوەی ئەکادیمی جێگۆڕکێی پێ کرا.`);
  }

  async openUnifiedToolModal(tool: UnifiedSuiteTool): Promise<void> {
    this.store.activeToolModal.set(tool);
    if (tool === 'library' || tool === 'reader') return;
    if (tool === 'glossary') { this.store.toolOutputText.set(''); return; }
    const writtenParts = this.store.parts().filter(p => p.content.trim().length > 0);
    if (tool === 'abstract' && writtenParts.length === 0) { this.store.toolOutputText.set(''); return; }
    if (writtenParts.length === 0) { this.store.toolOutputText.set('تکایە سەرەتا لانیکەم بەشێک بنووسە تا ئەم ئامرازە شیکاریی بۆ بکات.'); return; }
    this.store.isToolRunning.set(true);
    this.store.toolOutputText.set('⏳ خەریکی پەیوەندیکردن بە خزمەتگوزاریی زانستیی سێرڤەرە...');
    try {
      if (tool === 'plagiarism') this.store.toolOutputText.set((await this.suiteBridge.runPlagiarismAudit(this.store.projectTitle(), writtenParts)).reportText);
      else if (tool === 'viva') this.store.toolOutputText.set((await this.suiteBridge.runDefenseRehearsal(this.store.currentProjectId(), this.store.projectTitle(), this.store.activeSubject(), this.store.researchMethod(), writtenParts)).reportText);
      else if (tool === 'abstract') this.store.toolOutputText.set(await this.suiteBridge.buildAbstractAndSourcesReport(writtenParts, ''));
      else this.store.toolOutputText.set(await this.callGeminiDirect(this.helpers.buildToolPrompt(tool, writtenParts.map(p => p.content).join('\n\n').slice(0, 10000))));
    } catch (err: unknown) {
      this.store.toolOutputText.set('❌ ' + this.store.errMsg(err));
    } finally {
      this.store.isToolRunning.set(false);
    }
  }

  sanitizeAllPartsOrthography(): void {
    let totalFixes = 0;
    let affectedPartsCount = 0;
    const cleanedParts = this.store.parts().map((part) => {
      const titleRes = auditAndFixSoraniSpellingAndGrammar(part.title || '');
      const contentRes = auditAndFixSoraniSpellingAndGrammar(part.content || '');
      const colRes = this.citationInjector.refineColloquialToAcademicKurdish(contentRes.text);
      const nextTitle = titleRes.text;
      const nextContent = colRes.updatedText;
      const changed = nextTitle !== (part.title || '') || nextContent !== (part.content || '');
      const partFixes = titleRes.totalFixes + contentRes.totalFixes + colRes.replacementsCount;
      if (changed) {
        affectedPartsCount += 1;
        totalFixes += Math.max(1, partFixes);
        const wordCount = nextContent.trim() ? nextContent.trim().split(/\s+/).filter(Boolean).length : 0;
        return { ...part, title: nextTitle, content: nextContent, wordCount };
      }
      return part;
    });
    if (affectedPartsCount === 0) {
      this.store.statusMessage.set('✅ ڕێنووس و ڕێزمانی سۆرانیی هەموو بەشەکان پاک و بێخەوشە.');
      return;
    }
    this.store.parts.set(cleanedParts);
    const open = this.store.inspectedPart();
    if (open) {
      const synced = cleanedParts.find((p) => p.id === open.id) || open;
      this.store.inspectedPart.set(synced);
      this.store.activeCritique.set(synced.content?.trim() ? this.editorialCritique.runDeterministicAudit(synced, cleanedParts) : null);
    }
    void this.saveBookToIdb();
    this.store.statusMessage.set(`✅ ${totalFixes} هەڵەی ڕێنووس و ڕێزمان لە ${affectedPartsCount} بەشدا چاک کرایەوە و پاشەکەوت کرا.`);
  }

  renumberAllManuscriptFootnotes(): void {
    const res = this.footnoteRenumberer.renumberManuscript(this.store.parts());
    this.store.parts.set(res.updatedParts);
    const open = this.store.inspectedPart();
    if (open) this.store.inspectedPart.set(res.updatedParts.find(p => p.id === open.id) || open);
    void this.saveBookToIdb();
    this.store.statusMessage.set(`✅ ژمارەدانانی ${res.totalFootnotes} پەراوێز لە ${res.changedChaptersCount} بەشدا بە شێوەی زنجیرەیی ڕێک خرایەوە.`);
  }

  async saveAllAsBook(format: PublishingExportFormat): Promise<void> {
    const written = this.store.parts().filter(p => p.content.trim().length > 0);
    if (written.length === 0) { this.store.statusMessage.set('⚠️ هیچ بەشێک هێشتا نەنووسراوە بۆ پاشەکەوتکردن!'); return; }
    const exportInput = this.store.buildExportInput(written);
    const baseName = this.publishingExport.sanitizeFileName(exportInput.projectTitle);
    try {
      if (format === 'word') { this.store.statusMessage.set('⏳ خەریکی دروستکردنی فایلی فەرمیی Word (.docx)...'); await this.docxExporter.exportDocx(exportInput); this.store.statusMessage.set('✅ فایلی ڕاستەقینەی Word (.docx) بە فۆڕماتی RTL و سەرچاوەکانەوە دابەزێنرا.'); }
      else if (format === 'pdf') { this.docxExporter.exportPrintablePdf(exportInput); this.store.statusMessage.set('✅ پەنجەرەی چاپ و پاشەکەوتکردنی PDF (بێ پۆپ‌ئەپ) کرایەوە.'); }
      else if (format === 'latex') { this.publishingExport.downloadTextFile(`${baseName}.tex`, this.publishingExport.buildXeLaTeX(exportInput), 'application/x-tex;charset=utf-8'); this.store.statusMessage.set('✅ فایلی XeLaTeX (.tex) ئامادە بۆ Overleaf دابەزێنرا.'); }
      else if (format === 'xelatex_pdf') {
        this.store.statusMessage.set('⏳ خەریکی کۆمپایلکردنی XeLaTeX PDF لەسەر ڕاژەکار...');
        const texSource = this.publishingExport.buildXeLaTeX(exportInput);
        const res = await fetch('/api/export/compile-pdf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texSource, fileName: baseName }) });
        const payload = await res.json().catch(() => ({}));
        if (payload?.success && typeof payload?.base64 === 'string') {
          const bin = atob(payload.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
          const a = document.createElement('a'); a.href = url; a.download = payload.fileName || `${baseName}.pdf`; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
          this.store.statusMessage.set('✅ فایلی PDFـی کۆمپایلکراو بە XeLaTeX دابەزێنرا.');
        } else {
          this.docxExporter.exportPrintablePdf(exportInput);
          this.store.statusMessage.set(payload?.message || 'ℹ️ کۆمپایلەری XeLaTeX لەم ژینگەیەدا نییە؛ چاپی ستانداردی RTL کرایەوە.');
        }
      }
      else if (format === 'bibtex') { this.publishingExport.downloadTextFile(`${baseName}.bib`, this.publishingExport.buildBibTeX(written), 'application/x-bibtex;charset=utf-8'); this.store.statusMessage.set('✅ فایلی سەرچاوەکانی BibTeX (.bib) دابەزێنرا.'); }
      else if (format === 'ris') { this.publishingExport.downloadTextFile(`${baseName}.ris`, this.publishingExport.buildRis(written), 'application/x-research-info-systems;charset=utf-8'); this.store.statusMessage.set('✅ فایلی سەرچاوەکانی RIS (.ris) بۆ Zotero/EndNote دابەزێنرا.'); }
      else if (format === 'glossary_csv') { this.publishingExport.downloadTextFile(`${baseName}_glossary.csv`, this.submissionBundle.buildGlossaryCsv(this.glossary.entries()), 'text/csv;charset=utf-8'); this.store.statusMessage.set('✅ خشتەی فەرهەنگی زاراوەکان (CSV) دابەزێنرا.'); }
      else if (format === 'bundle') { this.store.statusMessage.set('⏳ خەریکی دروستکردنی پاکێجی تەواوی پێشکەشکردن (.zip)...'); await this.submissionBundle.downloadSubmissionZip(exportInput, this.store.publicationReadiness(), this.glossary.entries()); this.store.statusMessage.set('✅ پاکێجی تەواوی پێشکەشکردن (.zip) بە هەموو فۆڕماتەکانەوە دابەزێنرا.'); }
      else { this.publishingExport.downloadTextFile(`${baseName}.md`, this.publishingExport.buildAcademicMarkdown(exportInput), 'text/markdown;charset=utf-8'); this.store.statusMessage.set('✅ فایلی Markdown (.md) بە YAML Metadata دابەزێنرا.'); }
    } catch (err: unknown) {
      this.store.statusMessage.set('❌ هەڵە لە هەناردەکردندا: ' + this.store.errMsg(err, 'نەتوانرا فایلەکە دروست بکرێت'));
    }
  }
}
