import { Injectable, inject } from '@angular/core';
import { SourceRagPipelineService } from './source-rag-pipeline.service';
import { UnifiedWritingGatewayService } from './unified-writing-gateway.service';
import { ChapterMemoryGuardService } from './chapter-memory-guard.service';
import { AppWorkspaceHelpersService } from './app-workspace-helpers.service';
import { CloudWorkspaceSyncService } from './cloud-workspace-sync.service';
import { TerminologyGlossaryService } from './terminology-glossary.service';
import { EditorialCritiqueLoopService } from './editorial-critique-loop.service';
import { AcademicOutlineArchitectService } from './academic-outline-architect.service';
import { ScholarlyGroundingService } from './scholarly-grounding.service';
import { ChapterRevisionHistoryService } from './chapter-revision-history.service';
import { WorkspaceStoreService, type BookPart } from './workspace-store.service';
import { WorkspaceWorkflowService } from './workspace-workflow.service';
import { ManuscriptJobQueueService } from './manuscript-job-queue.service';

@Injectable({ providedIn: 'root' })
export class WorkspaceWritingService {
  private readonly store = inject(WorkspaceStoreService);
  private readonly workflow = inject(WorkspaceWorkflowService);
  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly writingGateway = inject(UnifiedWritingGatewayService);
  private readonly chapterMemory = inject(ChapterMemoryGuardService);
  private readonly helpers = inject(AppWorkspaceHelpersService);
  private readonly cloudSync = inject(CloudWorkspaceSyncService);
  private readonly glossary = inject(TerminologyGlossaryService);
  private readonly editorialCritique = inject(EditorialCritiqueLoopService);
  private readonly outlineArchitect = inject(AcademicOutlineArchitectService);
  private readonly scholarlyGrounding = inject(ScholarlyGroundingService);
  private readonly revisionHistory = inject(ChapterRevisionHistoryService);
  private readonly jobQueue = inject(ManuscriptJobQueueService);

  private humanizeAbort: AbortController | null = null;

  async sendToWindow2(): Promise<void> {
    if (this.store.isBusyWriting()) {
      this.store.statusMessage.set('⚠️ پرۆسەیەکی نووسین یان داڕشتنی پێڕست لە کاردایە؛ تکایە چاوەڕێ بکە.');
      return;
    }

    const title = this.store.projectTitle().trim();
    if (!title) {
      this.store.statusMessage.set('⚠️ تکایە سەرەتا ناونیشانی کتێب یان توێژینەوەکە بنووسە.');
      return;
    }
    if (this.store.subject() === 'هتد' && !this.store.customSubject().trim()) {
      this.store.statusMessage.set('⚠️ تکایە بابەتی تایبەت لە خانەی «هتد» دیاری بکە.');
      return;
    }

    const customLines = this.store.customOutlineMode()
      ? this.store.customOutlineText().split('\n').map((l) => l.trim()).filter(Boolean)
      : [];
    if (this.store.customOutlineMode() && customLines.length === 0) {
      this.store.statusMessage.set('⚠️ پێڕستی تایبەت چالاکە؛ تکایە لانیکەم ناونیشانی بەشێک بنووسە یان پێڕستی تایبەت بکوژێنەرەوە.');
      return;
    }

    if (this.store.parts().some((p) => p.content.trim().length > 0)) {
      await this.workflow.saveBookToIdb();
    }

    const activeSubject = this.store.activeSubject();
    const clampedPages = Math.max(1, Math.min(2000, Number(this.store.targetPages() || 1)));
    this.store.targetPages.set(clampedPages);

    const baseParts = this.outlineArchitect.buildStructuredInitialParts({
      projectTitle: title,
      subject: activeSubject,
      writingType: this.store.writingType(),
      academicLevel: this.store.academicLevel(),
      researchMethod: this.store.researchMethod(),
      totalPages: clampedPages,
      count: this.store.calculatedPartsCount(),
      customOutlineMode: this.store.customOutlineMode(),
      customOutlineText: this.store.customOutlineText()
    });

    if (this.store.customOutlineMode()) {
      this.store.parts.set(baseParts);
      this.store.activeWindow.set('window2');
      void this.workflow.saveBookToIdb();
      this.store.statusMessage.set(`✅ پێڕستی تایبەتی ${baseParts.length} بەش بە سەرکەوتوویی ئامادە کرا.`);
      return;
    }

    const activeProjectId = this.store.currentProjectId();
    this.store.isReviewingStructure.set(true);
    this.store.statusMessage.set(`⏳ خەریکی داڕشتنی پێڕستی زیرەک و تایبەتمەند بە AI بۆ «${title}»...`);
    try {
      const prompt = this.outlineArchitect.buildAiOutlinePrompt({
        projectTitle: title,
        subject: activeSubject,
        writingType: this.store.writingType(),
        academicLevel: this.store.academicLevel(),
        researchMethod: this.store.researchMethod(),
        count: baseParts.length
      });
      const aiRaw = await this.workflow.callGeminiDirect(prompt);
      if (this.store.currentProjectId() !== activeProjectId) return;
      const aiOutline = this.outlineArchitect.parseAndValidateAiOutline(aiRaw, baseParts, title);
      this.store.parts.set(aiOutline);
      this.store.activeWindow.set('window2');
      void this.workflow.saveBookToIdb();
      this.store.statusMessage.set(`✅ پێڕستی ئەکادیمیی تایبەتمەند بۆ «${title}» (${aiOutline.length} بەش) بە AI داڕێژرا.`);
    } catch {
      if (this.store.currentProjectId() !== activeProjectId) return;
      this.store.parts.set(baseParts);
      this.store.activeWindow.set('window2');
      void this.workflow.saveBookToIdb();
      this.store.statusMessage.set(`⚠️ پێڕستی سەرەتایی (${baseParts.length} بەش) بە قاڵبی پسپۆڕیی بوار ئامادە کرا (AI بەردەست نەبوو؛ دەتوانیت بە «پێداچوونەوەی پێکهاتە» نوێی بکەیتەوە).`);
    } finally {
      this.store.isReviewingStructure.set(false);
    }
  }

  async reviewStructureAndTitles(): Promise<void> {
    if (this.store.parts().length === 0) return;
    if (this.store.isBusyWriting()) {
      this.store.statusMessage.set('⚠️ تکایە چاوەڕێی تەواوبوونی پرۆسەی چالاک بکە پێش پێداچوونەوەی پێکهاتە.');
      return;
    }
    const title = this.store.projectTitle().trim() || 'لێکۆڵینەوەی زانستیی نوێ';
    this.store.isReviewingStructure.set(true);
    this.store.statusMessage.set('⏳ خەریکی داڕشتنی پێڕستی ئەکادیمیی زنجیرەیی (بەش، تەوەر و لقەکان)ە...');
    try {
      const prompt = this.outlineArchitect.buildAiOutlinePrompt({
        projectTitle: title,
        subject: this.store.activeSubject(),
        writingType: this.store.writingType(),
        academicLevel: this.store.academicLevel(),
        researchMethod: this.store.researchMethod(),
        count: this.store.parts().length
      });
      const updated = this.outlineArchitect.parseAndValidateAiOutline(
        await this.workflow.callGeminiDirect(prompt),
        this.store.parts(),
        title
      );
      this.store.parts.set(updated);
      void this.workflow.saveBookToIdb();
      this.store.statusMessage.set('✅ پێڕستی ئەکادیمی (بەشەکان، تەوەرەکان و لقەکان) بەبێ دووبارەکردنەوەی ناونیشان نوێ کرایەوە.');
    } catch (err: unknown) {
      this.store.statusMessage.set('❌ ' + this.store.errMsg(err));
    } finally {
      this.store.isReviewingStructure.set(false);
    }
  }

  cancelActiveWriting(): void {
    this.writingGateway.abort();
    this.humanizeAbort?.abort();
    this.humanizeAbort = null;
    this.store.isAutoWriting.set(false);
    this.store.isAutoHumanizing.set(false);
    this.store.activeWritingPartId.set(null);
    this.jobQueue.pauseJob();
    this.store.statusMessage.set('⏹️ پرۆسەی نووسین ڕاگیرا (دەتوانیت دواتر لە هەمان بەشەوە بەردەوام بیت).');
  }

  async writeSinglePart(index: number): Promise<void> {
    const initial = [...this.store.parts()];
    const part = initial[index];
    if (!part) return;
    if (this.store.activeWritingPartId() !== null || part.status === 'writing' || part.status === 'humanizing') {
      this.store.statusMessage.set('⚠️ بەشێکی تر لە قۆناغی نووسین یان هیومانایزدایە.');
      return;
    }
    const partId = part.id;
    const activeProjectId = this.store.currentProjectId();
    this.store.activeWritingPartId.set(partId);
    initial[index] = { ...part, status: 'writing', errorMsg: undefined };
    this.store.parts.set(initial);

    try {
      const interMemory = this.chapterMemory.buildInterChapterContext(this.store.parts().slice(0, index));
      interMemory.lockedTerminology = Array.from(new Set([...this.glossary.formatLockedForPrompt(), ...interMemory.lockedTerminology])).slice(0, 48);
      const prevEnding = index > 0 && this.store.parts()[index - 1]?.content ? this.store.parts()[index - 1].content.slice(-500) : '';
      const activeSubject = this.store.activeSubject();

      this.store.statusMessage.set('🔎 خەریکی هێنانی سەرچاوە باوەڕپێکراوەکان (OpenAlex / Crossref / Google Books)...');
      const [ragContext, grounding] = await Promise.all([
        this.store.ragDocuments().length > 0 ? this.sourceRag.retrieveRelevantContext(`${this.store.projectTitle()} ${part.title}`, this.store.customSourcesMode() ? 10 : 6).catch(() => '') : Promise.resolve(''),
        this.scholarlyGrounding.fetchCredibleSources({
          projectTitle: this.store.projectTitle(),
          partTitle: part.title,
          subject: activeSubject,
          subBranches: part.subBranches,
          customSourcesMode: this.store.customSourcesMode(),
          customSourcesText: this.store.customSourcesText()
        })
      ]);
      if (this.store.currentProjectId() !== activeProjectId) return;
      const combinedSources = [grounding.promptBlock, this.store.customSourcesMode() && this.store.customSourcesText().trim() ? this.store.customSourcesText().trim() : '', ragContext].filter(Boolean).join('\n\n---\n\n');
      this.store.statusMessage.set(`⏳ خەریکی نووسینی (${part.title}) بە ${grounding.sources.length} سەرچاوەی باوەڕپێکراو...`);

      const currentLiveIdx = this.findPartIndex(partId, index);
      const nextPartTitle = currentLiveIdx >= 0 ? (this.store.parts()[currentLiveIdx + 1]?.title || '') : '';
      const { payload, instructions } = this.helpers.buildWriteRequest({
        projectTitle: this.store.projectTitle(),
        subject: activeSubject,
        researchMethod: this.store.researchMethod(),
        writingType: this.store.writingType(),
        academicLevel: this.store.academicLevel(),
        mappedLevel: this.writingGateway.mapAcademicLevel(this.store.academicLevel()),
        citationStyle: this.store.citationStyle(),
        partId,
        totalParts: this.store.parts().length,
        partTitle: part.title,
        axisTitle: part.axisTitle,
        subBranches: part.subBranches,
        chapterObjective: part.chapterObjective,
        targetPages: part.targetPages,
        targetWords: part.targetWords,
        prevEnding,
        nextPartTitle,
        interMemory,
        combinedSources,
        roleTriAgent: this.store.roleTriAgent(),
        dialecticMode: this.store.dialecticMode(),
        copyStyleMode: this.store.copyStyleMode(),
        styleSampleText: this.store.styleSampleText(),
        comparisonMode: this.store.comparisonMode(),
        compareText1: this.store.compareText1(),
        compareText2: this.store.compareText2(),
        comparisonAxis: this.store.comparisonAxis(),
        customSourcesMode: this.store.customSourcesMode(),
        customOutlineMode: this.store.customOutlineMode(),
        customOutlineText: this.store.customOutlineText(),
        manuscriptTocMap: this.outlineArchitect.buildManuscriptTocContext(this.store.parts(), partId)
      });

      const outcome = await this.writingGateway.writeSubSection(payload, {
        onStatus: (msg) => { if (this.store.currentProjectId() === activeProjectId) this.store.statusMessage.set('⏳ ' + msg); },
        onStreamUpdate: (liveMarkdown, liveWc, step) => {
          if (this.store.currentProjectId() !== activeProjectId) return;
          const liveIdx = this.findPartIndex(partId, index);
          if (liveIdx < 0) return;
          const liveList = [...this.store.parts()];
          liveList[liveIdx] = { ...liveList[liveIdx], content: this.workflow.normalizeKurdish(liveMarkdown), wordCount: liveWc, status: 'writing' };
          this.store.parts.set(liveList);
          if (this.store.inspectedPart()?.id === partId) this.store.inspectedPart.set(liveList[liveIdx]);
          this.store.statusMessage.set(`✍️ پەخشی ڕاستەوخۆی بەشی ${partId} (${liveWc} وشە)${step ? ' — ' + step : ''}...`);
        },
        directFallback: (signal) => this.workflow.callGeminiDirect(instructions, signal)
      });
      if (this.store.currentProjectId() !== activeProjectId) return;

      const enforced = this.scholarlyGrounding.enforceAcademicCitationsAndQuotes(this.workflow.normalizeKurdish(outcome.text), grounding.sources, interMemory.lastFootnoteNum, this.store.citationStyle());
      const text = enforced.finalText;
      const wc = text.split(/\s+/).filter(Boolean).length;
      const mergedBib = [outcome.bibliography, enforced.sourcesLedger].filter(Boolean).join('\n');
      const snapshot = this.chapterMemory.extractChapterMemory(text, interMemory.lastFootnoteNum, interMemory.cumulativeSourcesLedger, mergedBib);
      const lastFn = Math.max(snapshot.lastFootnoteNum, enforced.lastFootnoteNum);
      const addedTerms = this.glossary.autoExtractAndMerge(text, partId);

      const liveIdx = this.findPartIndex(partId, index);
      if (liveIdx < 0) return;
      const updated = [...this.store.parts()];
      if (part.content?.trim()) this.revisionHistory.saveSnapshot(this.store.currentProjectId(), partId, part.content, 'پێش دووبارەنووسینی بەش', part.sourcesLedger);
      updated[liveIdx] = { ...updated[liveIdx], content: text, summary: snapshot.summary, lastFootnoteNum: lastFn, sourcesLedger: snapshot.sourcesLedger || enforced.sourcesLedger, wordCount: wc, status: 'completed', errorMsg: undefined };
      this.store.parts.set(updated);
      void this.workflow.saveBookToIdb();
      void this.cloudSync.refreshQuota();

      let finalPartText = text;
      let finalWordCount = wc;
      let quickAudit = this.editorialCritique.runDeterministicAudit(updated[liveIdx], updated);
      let selfHealed = false;
      if (quickAudit.integrityBadge === 'critical' && finalPartText.length >= 200) {
        this.store.statusMessage.set(`🩺 بەشی ${partId}: خۆچاکسازیی وردی پاش-نووسین (پاسەوانی ئەکادیمی) چالاک کرا...`);
        try {
          const healRes = await this.editorialCritique.applyFailClosedSurgicalRevision(
            updated[liveIdx],
            quickAudit,
            { projectTitle: this.store.projectTitle(), subject: activeSubject, academicLevel: this.store.academicLevel(), citationStyle: this.store.citationStyle() },
            (p) => this.workflow.callGeminiDirect(p)
          );
          if (healRes.accepted && healRes.finalText.trim()) {
            const healedNormalized = this.workflow.normalizeKurdish(healRes.finalText);
            const postIdx = this.findPartIndex(partId, liveIdx);
            if (postIdx >= 0) {
              const postHealList = [...this.store.parts()];
              this.revisionHistory.saveSnapshot(this.store.currentProjectId(), partId, finalPartText, 'پێش خۆچاکسازیی خۆکاری ورد', postHealList[postIdx].sourcesLedger);
              finalPartText = healedNormalized;
              finalWordCount = finalPartText.split(/\s+/).filter(Boolean).length;
              postHealList[postIdx] = { ...postHealList[postIdx], content: finalPartText, wordCount: finalWordCount };
              this.store.parts.set(postHealList);
              void this.workflow.saveBookToIdb();
              quickAudit = this.editorialCritique.runDeterministicAudit(postHealList[postIdx], postHealList);
              selfHealed = true;
            }
          }
        } catch {
          // Fail-closed: preserve original validated draft when surgical self-healing is unavailable.
        }
      }
      const settledIdx = this.findPartIndex(partId, liveIdx);
      if (settledIdx >= 0 && this.store.inspectedPart()?.id === partId) {
        this.store.inspectedPart.set(this.store.parts()[settledIdx]);
        this.store.activeCritique.set(quickAudit);
      }
      this.store.statusMessage.set(`✅ بەشی ${partId} تەواو بوو (${finalWordCount} وشە | ${enforced.citedSourcesCount} سەرچاوەی ئاماژەپێکراو | پەراوێز: ${lastFn} | وەرگیراو (...): ${enforced.quoteCount}${addedTerms ? ` | +${addedTerms} زاراوە` : ''}${selfHealed ? ' | خۆچاکسازی ✓' : ''}).`);
    } catch (err: unknown) {
      const errIdx = this.findPartIndex(partId, index);
      if (errIdx >= 0) {
        const updated = [...this.store.parts()];
        if (err instanceof Error && err.name === 'AbortError') {
          updated[errIdx] = { ...updated[errIdx], status: updated[errIdx].content.trim() ? 'completed' : 'pending', errorMsg: undefined };
          this.store.parts.set(updated);
          void this.workflow.saveBookToIdb();
          this.store.statusMessage.set('⏹️ نووسینی بەشی ' + partId + ' ڕاگیرا.');
          return;
        }
        const msg = this.store.errMsg(err);
        updated[errIdx] = { ...updated[errIdx], status: 'error', errorMsg: msg };
        this.store.parts.set(updated);
        void this.workflow.saveBookToIdb();
        this.store.statusMessage.set('❌ هەڵە لە بەشی ' + partId + ': ' + msg);
      }
    } finally {
      if (this.store.activeWritingPartId() === partId) {
        this.store.activeWritingPartId.set(null);
      }
    }
  }

  async toggleAutoWrite(): Promise<void> {
    if (this.store.isAutoWriting()) {
      this.writingGateway.abort();
      this.store.isAutoWriting.set(false);
      this.store.activeWritingPartId.set(null);
      this.jobQueue.pauseJob();
      if (this.store.parts().some(p => p.content)) {
        this.workflow.downloadBackupJson();
        this.store.statusMessage.set('⏹️ ئۆتۆڕایت وەستێنرا و کۆپییەکی پاڵپشت دابەزێنرا.');
      } else {
        this.store.statusMessage.set('⏹️ ئۆتۆڕایت وەستێنرا.');
      }
      return;
    }
    if (this.store.isBusyWriting()) { this.store.statusMessage.set('⚠️ تکایە چاوەڕێی تەواوبوونی پرۆسەی ئێستا بکە.'); return; }
    this.store.isAutoWriting.set(true);
    this.jobQueue.startJob(this.store.currentProjectId(), 'auto_write', this.store.parts());
    try {
      for (let i = 0; i < this.store.parts().length && this.store.isAutoWriting(); i++) {
        const p = this.store.parts()[i];
        if (!p) break;
        if (p.status !== 'completed' && p.status !== 'humanized') {
          this.jobQueue.markPartStarted(p.id, p.title);
          await this.writeSinglePart(i);
          const after = this.store.parts()[i];
          if (after?.status === 'completed' || after?.status === 'humanized') this.jobQueue.markPartCompleted(p.id);
          else if (after?.status === 'error') this.jobQueue.markPartFailed(p.id, after.errorMsg || 'هەڵە');
          if (!this.store.isAutoWriting()) break;
          if (i < this.store.parts().length - 1) { this.store.statusMessage.set('⏳ پشووی پاراستنی کلیلەکان (٣ چرکە)...'); await new Promise(r => setTimeout(r, 3000)); }
        }
      }
    } finally {
      if (this.store.isAutoWriting()) this.jobQueue.completeJob(); else this.jobQueue.pauseJob();
      this.store.isAutoWriting.set(false);
    }
  }

  async humanizeSinglePart(index: number, signal?: AbortSignal): Promise<void> {
    const current = [...this.store.parts()];
    const part = current[index];
    if (!part || !part.content) return;
    if (this.store.activeWritingPartId() !== null || part.status === 'writing' || part.status === 'humanizing') { this.store.statusMessage.set('⚠️ بەشێکی تر لە کاردایە؛ تکایە چاوەڕێ بکە.'); return; }
    const partId = part.id;
    const activeProjectId = this.store.currentProjectId();
    this.store.activeWritingPartId.set(partId);
    current[index] = { ...part, status: 'humanizing' };
    this.store.parts.set(current);
    this.store.statusMessage.set('✨ خەریکی هیومانایزکردنی بەشی ' + partId + 'ە (بە پاسەوانی ئەکادیمی)...');
    try {
      const prompt = `ئەم دەقە زانستییە بە شێوازێکی تەواو مرۆیی و ئەکادیمیی باڵا (ئاستی ${this.store.academicLevel()}) دابڕێژەرەوە. هەرگیز هیچ ژمارە، ساڵ، ڕێژەی سەدی، هێمای پەراوێز، سەرچاوەی ناو کەوانە، DOI/ISBN یان دەقی ناو کەوانەی وتە مەگۆڕە و مەسڕەوە:\n\n${part.content}`;
      const guard = this.chapterMemory.verifyHumanizedRewrite(part.content, await this.workflow.callGeminiDirect(prompt, signal));
      if (this.store.currentProjectId() !== activeProjectId) return;
      const liveIdx = this.findPartIndex(partId, index);
      if (liveIdx < 0) return;
      const updated = [...this.store.parts()];
      const cleanFinal = guard.accepted ? this.workflow.normalizeKurdish(guard.finalText) : guard.finalText;
      if (guard.accepted && part.content.trim()) this.revisionHistory.saveSnapshot(this.store.currentProjectId(), partId, part.content, 'پێش هیومانایزکردنی بەش', part.sourcesLedger);
      updated[liveIdx] = guard.accepted
        ? { ...updated[liveIdx], content: cleanFinal, wordCount: cleanFinal.split(/\s+/).filter(Boolean).length, status: 'humanized' }
        : { ...updated[liveIdx], content: cleanFinal, status: 'completed' };
      this.store.parts.set(updated);
      void this.workflow.saveBookToIdb();
      if (this.store.inspectedPart()?.id === partId) this.store.inspectedPart.set(updated[liveIdx]);
      this.store.statusMessage.set(guard.accepted ? ('✨ بەشی ' + partId + ' بە سەرکەوتوویی و بە پشکنینی پاسەوانی ئەکادیمی هیومانایز کرا.') : (guard.warning || '⚠️ پاسەوانی ئەکادیمی: هیومانایز ڕەتکرایەوە و دەقە ڕەسەنەکە پارێزرا.'));
    } catch (err: unknown) {
      const errIdx = this.findPartIndex(partId, index);
      if (errIdx >= 0) { const updated = [...this.store.parts()]; updated[errIdx] = { ...updated[errIdx], status: 'completed' }; this.store.parts.set(updated); void this.workflow.saveBookToIdb(); }
      this.store.statusMessage.set(err instanceof Error && err.name === 'AbortError' ? '⏹️ هیومانایز ڕاگیرا.' : '❌ ' + this.store.errMsg(err));
    } finally {
      if (this.store.activeWritingPartId() === partId) this.store.activeWritingPartId.set(null);
    }
  }

  async toggleAutoHumanize(): Promise<void> {
    if (this.store.isAutoHumanizing()) {
      this.humanizeAbort?.abort(); this.humanizeAbort = null; this.store.isAutoHumanizing.set(false); this.store.activeWritingPartId.set(null); this.jobQueue.pauseJob(); return;
    }
    if (this.store.isBusyWriting()) { this.store.statusMessage.set('⚠️ تکایە چاوەڕێی تەواوبوونی پرۆسەی ئێستا بکە.'); return; }
    this.store.isAutoHumanizing.set(true);
    const ctrl = new AbortController();
    this.humanizeAbort = ctrl;
    this.jobQueue.startJob(this.store.currentProjectId(), 'auto_humanize', this.store.parts());
    try {
      for (let i = 0; i < this.store.parts().length && this.store.isAutoHumanizing(); i++) {
        const p = this.store.parts()[i];
        if (!p) break;
        if (p.content && p.status !== 'humanized') {
          this.jobQueue.markPartStarted(p.id, p.title);
          await this.humanizeSinglePart(i, ctrl.signal);
          if (this.store.parts()[i]?.status === 'humanized') this.jobQueue.markPartCompleted(p.id);
          if (!this.store.isAutoHumanizing() || ctrl.signal.aborted) break;
          if (i < this.store.parts().length - 1) await new Promise(r => setTimeout(r, 3000));
        }
      }
    } finally {
      this.humanizeAbort = null;
      if (this.store.isAutoHumanizing()) this.jobQueue.completeJob(); else this.jobQueue.pauseJob();
      this.store.isAutoHumanizing.set(false);
    }
  }

  async resumePendingJob(): Promise<void> {
    const pending = this.jobQueue.pendingResumeJob();
    if (!pending || this.store.isBusyWriting()) return;
    if (pending.jobType === 'auto_humanize') await this.toggleAutoHumanize(); else await this.toggleAutoWrite();
  }

  openPartInspector(part: BookPart): void {
    this.store.inspectedPart.set(part);
    this.store.activeCritique.set(part.content?.trim() ? this.editorialCritique.runDeterministicAudit(part, this.store.parts()) : null);
  }

  async runPartCritique(part: BookPart): Promise<void> {
    this.store.isCritiquingPart.set(true);
    try {
      const rep = await this.editorialCritique.runDeepPeerReview(
        part,
        this.store.parts(),
        { projectTitle: this.store.projectTitle(), subject: this.store.activeSubject(), academicLevel: this.store.academicLevel(), citationStyle: this.store.citationStyle() },
        (p) => this.workflow.callGeminiDirect(p)
      );
      this.store.activeCritique.set(rep);
    } finally {
      this.store.isCritiquingPart.set(false);
    }
  }

  async applyPartSurgicalRevision(part: BookPart): Promise<void> {
    this.store.isRevisingPart.set(true);
    try {
      const report = this.store.activeCritique()?.partId === part.id ? this.store.activeCritique()! : this.editorialCritique.runDeterministicAudit(part, this.store.parts());
      const res = await this.editorialCritique.applyFailClosedSurgicalRevision(
        part,
        report,
        { projectTitle: this.store.projectTitle(), subject: this.store.activeSubject(), academicLevel: this.store.academicLevel(), citationStyle: this.store.citationStyle() },
        (p) => this.workflow.callGeminiDirect(p)
      );
      if (!res.accepted) { this.store.statusMessage.set(res.warning || '⚠️ چاکسازیی ورد ڕەتکرایەوە و دەقە ڕەسەنەکە پارێزرا.'); return; }
      const idx = this.store.parts().findIndex(p => p.id === part.id);
      if (idx >= 0) {
        const list = [...this.store.parts()];
        const clean = this.workflow.normalizeKurdish(res.finalText);
        if (list[idx].content?.trim()) this.revisionHistory.saveSnapshot(this.store.currentProjectId(), part.id, list[idx].content, 'پێش چاکسازیی ورد', list[idx].sourcesLedger);
        list[idx] = { ...list[idx], content: clean, wordCount: clean.split(/\s+/).filter(Boolean).length };
        this.store.parts.set(list);
        this.store.inspectedPart.set(list[idx]);
        void this.workflow.saveBookToIdb();
        this.store.activeCritique.set(this.editorialCritique.runDeterministicAudit(list[idx], list));
      }
      this.store.statusMessage.set(`✅ بەشی #${part.id} بە چاکسازیی ورد و پشکنینی پاسەوانی ئەکادیمی نوێ کرایەوە.`);
    } catch (err: unknown) {
      this.store.statusMessage.set('❌ ' + this.store.errMsg(err, 'چاکسازیی ورد سەرکەوتوو نەبوو.'));
    } finally {
      this.store.isRevisingPart.set(false);
    }
  }

  private findPartIndex(partId: number, fallbackIdx: number): number {
    const list = this.store.parts();
    const byId = list.findIndex((p) => p.id === partId);
    if (byId >= 0) return byId;
    return fallbackIdx >= 0 && fallbackIdx < list.length ? fallbackIdx : -1;
  }
}
