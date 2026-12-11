import { Injectable, inject, signal } from '@angular/core';
import { auditAndFixSoraniSpellingAndGrammar } from '../../lib/gemini/kurdish-orthography.helper';
import { AcademicCitationInjectorService } from './academic-citation-injector.service';
import { ChapterMemoryGuardService } from './chapter-memory-guard.service';
import { ChapterRevisionHistoryService } from './chapter-revision-history.service';
import { CloudWorkspaceSyncService } from './cloud-workspace-sync.service';
import { EditorialCritiqueLoopService } from './editorial-critique-loop.service';
import { CredibleSourceRecord, ScholarlyGroundingService } from './scholarly-grounding.service';
import { SourceRagPipelineService } from './source-rag-pipeline.service';
import { BookPart, WorkspaceStoreService } from './workspace-store.service';
import { WorkspaceWorkflowService } from './workspace-workflow.service';

export interface ChapterAuditDetail {
  id: number;
  title: string;
  spellingFixes: number;
  grammarFixes: number;
  punctuationFixes: number;
  totalFixes: number;
  aiRefined: boolean;
  appliedNotes: string[];
}

export interface ManuscriptLanguageAuditSummary {
  checkedAt: string;
  checkedChaptersCount: number;
  affectedChaptersCount: number;
  totalFixes: number;
  aiRefinedChaptersCount: number;
  chapters: ChapterAuditDetail[];
}

export interface PartEditorialActionResult {
  accepted: boolean;
  updatedPart: BookPart;
  notice: string;
}

const REFERENCE_SPLIT_RX = /\n---\n(?=###\s*(?:پەراوێزەکانی ئەم بەشە|لیستی سەرچاوە))/;

export function countWrittenWords(text: string): number {
  const trimmed = (text || '').trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
}

export function normalizeSourceDedupeKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/https?:\/\/(dx\.)?doi\.org\//g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 96);
}

export function detectHighestManuscriptFootnote(parts: ReadonlyArray<{ content?: string; lastFootnoteNum?: number }>): number {
  let highest = 0;
  const digitMap: Record<string, string> = {
    '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
    '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9'
  };
  for (const p of parts) {
    if (typeof p.lastFootnoteNum === 'number' && p.lastFootnoteNum > highest) {
      highest = p.lastFootnoteNum;
    }
    const ascii = (p.content || '').replace(/[٠-٩]/g, (d) => digitMap[d] || d);
    for (const m of ascii.matchAll(/\[(\d{1,4})\]|\)(\d{1,3})(?=[\s.,،؛:!؟«»\n]|$)/g)) {
      const val = Number(m[1] || m[2]);
      if (Number.isFinite(val) && val > highest && val <= 999) highest = val;
    }
  }
  return highest;
}

@Injectable({ providedIn: 'root' })
export class ManuscriptEditorialService {
  private readonly store = inject(WorkspaceStoreService);
  private readonly workflow = inject(WorkspaceWorkflowService);
  private readonly citationInjector = inject(AcademicCitationInjectorService);
  private readonly memoryGuard = inject(ChapterMemoryGuardService);
  private readonly revisionHistory = inject(ChapterRevisionHistoryService);
  private readonly grounding = inject(ScholarlyGroundingService);
  private readonly sourceRag = inject(SourceRagPipelineService);
  private readonly editorialCritique = inject(EditorialCritiqueLoopService);
  private readonly cloudSync = inject(CloudWorkspaceSyncService);

  readonly isAuditingManuscript = signal<boolean>(false);
  readonly isRestructuringHarvard = signal<boolean>(false);
  readonly isEnrichingPart = signal<boolean>(false);
  readonly lastAuditSummary = signal<ManuscriptLanguageAuditSummary | null>(null);

  async auditAndFixAllManuscriptChapters(useAiGrammar = true): Promise<ManuscriptLanguageAuditSummary | null> {
    const allParts = this.store.parts();
    if (allParts.length === 0) {
      this.store.statusMessage.set('⚠️ هیچ بەشێک لە پێڕستی دەستنووسدا نییە بۆ پشکنینی ڕێنووس و ڕێزمان.');
      return null;
    }

    this.isAuditingManuscript.set(true);
    this.store.statusMessage.set('⏳ پشکنینی گشتگیری ڕێنووس و ڕێزمانی ئەکادیمیی سۆرانی بۆ هەموو بەشەکان دەستی پێکرد...');

    try {
      const localChapters = allParts.map((part) => {
        const titleAudit = auditAndFixSoraniSpellingAndGrammar(part.title || '');
        const contentAudit = auditAndFixSoraniSpellingAndGrammar(part.content || '');
        const colRes = this.citationInjector.refineColloquialToAcademicKurdish(contentAudit.text);
        const finalLocal = colRes.updatedText;
        return {
          part,
          updatedTitle: titleAudit.text,
          updatedContent: finalLocal,
          spellingFixes: titleAudit.spellingFixes + contentAudit.spellingFixes,
          grammarFixes: titleAudit.grammarFixes + contentAudit.grammarFixes + colRes.replacementsCount,
          punctuationFixes: titleAudit.punctuationFixes + contentAudit.punctuationFixes,
          appliedNotes: [
            ...contentAudit.appliedNotes,
            ...(colRes.replacementsCount > 0 ? ['بەرزکردنەوەی دەربڕینی ڕۆژانە بۆ زاراوەی ئەکادیمی'] : [])
          ]
        };
      });

      const serverMap = new Map<number, {
        updatedTitle: string;
        updatedContent: string;
        spellingFixes: number;
        grammarFixes: number;
        punctuationFixes: number;
        aiRefined: boolean;
        appliedNotes: string[];
      }>();

      const writtenChapters = localChapters
        .filter((c) => c.updatedContent.trim().length >= 40)
        .map((c) => ({ id: c.part.id, title: c.updatedTitle, content: c.updatedContent }));

      if (useAiGrammar && writtenChapters.length > 0 && typeof fetch === 'function') {
        try {
          const headers = await this.cloudSync.getRequestHeaders(true);
          const res = await fetch('/api/gemini/manuscript-language-check', {
            method: 'POST',
            headers,
            body: JSON.stringify({ useAi: true, chapters: writtenChapters })
          });
          if (res.ok) {
            const payload = await res.json().catch(() => null) as {
              chapters?: Array<{
                id: number;
                updatedTitle: string;
                updatedContent: string;
                spellingFixes: number;
                grammarFixes: number;
                punctuationFixes: number;
                aiRefined: boolean;
                appliedNotes: string[];
              }>;
            } | null;
            for (const ch of payload?.chapters || []) {
              serverMap.set(ch.id, ch);
            }
          }
        } catch {
          // Graceful local-only fallback keeps deterministic Sorani spelling and grammar fixes intact.
        }
      }

      const projectId = this.store.currentProjectId();
      const details: ChapterAuditDetail[] = [];
      let affectedChaptersCount = 0;
      let totalFixes = 0;
      let aiRefinedChaptersCount = 0;

      const updatedParts: BookPart[] = localChapters.map((loc) => {
        const srv = serverMap.get(loc.part.id);
        let nextTitle = srv?.updatedTitle || loc.updatedTitle;
        let nextContent = srv?.updatedContent || loc.updatedContent;
        const guardCheck = loc.part.content?.trim()
          ? this.memoryGuard.verifyHumanizedRewrite(loc.updatedContent, nextContent)
          : { accepted: true, finalText: nextContent, mismatches: [] };
        if (!guardCheck.accepted) {
          nextContent = loc.updatedContent;
        }

        const spellingFixes = loc.spellingFixes + (srv?.spellingFixes || 0);
        const grammarFixes = loc.grammarFixes + (guardCheck.accepted ? (srv?.grammarFixes || 0) : 0);
        const punctuationFixes = loc.punctuationFixes + (srv?.punctuationFixes || 0);
        const partTotalFixes = spellingFixes + grammarFixes + punctuationFixes;
        const aiRefined = Boolean(guardCheck.accepted && srv?.aiRefined);
        if (aiRefined) aiRefinedChaptersCount += 1;

        const changed = nextTitle !== (loc.part.title || '') || nextContent !== (loc.part.content || '');
        if (changed) {
          affectedChaptersCount += 1;
          if ((loc.part.content || '').trim()) {
            this.revisionHistory.saveSnapshot(
              projectId,
              loc.part.id,
              loc.part.content,
              'پێش پشکنینی گشتگیری ڕێنووس و ڕێزمانی سۆرانی',
              loc.part.sourcesLedger
            );
          }
        }
        totalFixes += partTotalFixes;

        const mergedNotes = Array.from(new Set([...loc.appliedNotes, ...(srv?.appliedNotes || [])])).slice(0, 8);
        details.push({
          id: loc.part.id,
          title: nextTitle,
          spellingFixes,
          grammarFixes,
          punctuationFixes,
          totalFixes: partTotalFixes,
          aiRefined,
          appliedNotes: mergedNotes
        });

        if (!changed) return loc.part;
        return {
          ...loc.part,
          title: nextTitle,
          content: nextContent,
          wordCount: countWrittenWords(nextContent)
        };
      });

      this.store.parts.set(updatedParts);
      const currentOpen = this.store.inspectedPart();
      if (currentOpen) {
        const synced = updatedParts.find((p) => p.id === currentOpen.id) || currentOpen;
        this.store.inspectedPart.set(synced);
        this.store.activeCritique.set(
          synced.content?.trim() ? this.editorialCritique.runDeterministicAudit(synced, updatedParts) : null
        );
      }
      if (affectedChaptersCount > 0) {
        await this.workflow.saveBookToIdb();
      }

      const summary: ManuscriptLanguageAuditSummary = {
        checkedAt: new Date().toISOString(),
        checkedChaptersCount: updatedParts.length,
        affectedChaptersCount,
        totalFixes,
        aiRefinedChaptersCount,
        chapters: details
      };
      this.lastAuditSummary.set(summary);

      const statusMsg = affectedChaptersCount > 0
        ? `✅ پشکنینی گشتگیر تەواو بوو: ${totalFixes} هەڵەی ڕێنووس و ڕێزمان لە ${affectedChaptersCount} بەشدا چاککران${aiRefinedChaptersCount > 0 ? ` (${aiRefinedChaptersCount} بەش بە شیکاریی AI)` : ''}.`
        : `✅ پشکنینی هەموو ${updatedParts.length} بەش تەواو بوو: دەستنووس لە ڕێنووس و ڕێزمانی سۆرانیدا پاک و ستانداردە.`;
      this.store.statusMessage.set(statusMsg);
      return summary;
    } finally {
      this.isAuditingManuscript.set(false);
    }
  }

  async restructurePartHarvardSorani(part: BookPart): Promise<PartEditorialActionResult> {
    const content = (part.content || '').trim();
    if (!content) {
      return {
        accepted: false,
        updatedPart: part,
        notice: '⚠️ ئەم بەشە هێشتا دەقی تێدا نییە بۆ ڕێکخستنەوەی هارڤارد.'
      };
    }

    this.isRestructuringHarvard.set(true);
    try {
      const headers = await this.cloudSync.getRequestHeaders(true);
      const res = await fetch('/api/gemini/harvard-restructure', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: part.title,
          content: part.content,
          subject: this.store.activeSubject(),
          academicLevel: this.store.academicLevel(),
          citationStyle: this.store.citationStyle()
        })
      });
      const data = await res.json().catch(() => ({})) as {
        accepted?: boolean;
        restructuredContent?: string;
        structuralChanges?: string[];
        academicSummary?: string;
        warning?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (!data.accepted || !data.restructuredContent?.trim()) {
        return {
          accepted: false,
          updatedPart: part,
          notice: data.warning || '⚠️ ڕێکخستنەوەی هارڤارد جێبەجێ نەکرا و دەقە ڕەسەنەکە پارێزرا.'
        };
      }

      const guard = this.memoryGuard.verifyHumanizedRewrite(part.content, data.restructuredContent);
      if (!guard.accepted) {
        return {
          accepted: false,
          updatedPart: part,
          notice: guard.warning || '⚠️ پاسەوانی ئەکادیمی ڕێکخستنەوەکەی ڕەتکردەوە بۆ پاراستنی سەرچاوە و ژمارەکان.'
        };
      }

      const updatedPart: BookPart = {
        ...part,
        content: guard.finalText,
        wordCount: countWrittenWords(guard.finalText)
      };
      const changesCount = data.structuralChanges?.length || 0;
      return {
        accepted: true,
        updatedPart,
        notice: `✅ ڕستەسازی و ڕەوانبێژیی هارڤارد بۆ بەشی #${part.id} جێبەجێ کرا${changesCount ? ` (${changesCount} باشسازیی پەیکەری و زمانەوانی)` : ''}. ${data.academicSummary || ''}`.trim()
      };
    } catch (err: unknown) {
      return {
        accepted: false,
        updatedPart: part,
        notice: `❌ هەڵە لە ڕێکخستنەوەی هارڤارددا: ${this.store.errMsg(err, 'پەیوەندی بە سێرڤەرەوە سەرکەوتوو نەبوو')}`
      };
    } finally {
      this.isRestructuringHarvard.set(false);
    }
  }

  async enrichPartWithResearchAndSources(part: BookPart): Promise<PartEditorialActionResult> {
    const content = (part.content || '').trim();
    if (!content) {
      return {
        accepted: false,
        updatedPart: part,
        notice: '⚠️ سەرەتا دەقی بەشەکە بنووسە پێش زیادکردنی نموونەی لێکۆڵینەوە و سەرچاوە.'
      };
    }

    this.isEnrichingPart.set(true);
    try {
      const candidates = await this.collectFreshGroundedSources(part);
      if (candidates.length === 0) {
        return {
          accepted: false,
          updatedPart: part,
          notice: 'ℹ️ هیچ سەرچاوەیەکی پشتڕاستکراوی نوێ (OpenAlex / Crossref / Google Books / RAG) بۆ ئەم بەشە نەدۆزرایەوە.'
        };
      }

      const headers = await this.cloudSync.getRequestHeaders(true);
      const res = await fetch('/api/gemini/enrich-chapter', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title: part.title,
          content: part.content,
          subject: this.store.activeSubject(),
          academicLevel: this.store.academicLevel(),
          citationStyle: this.store.citationStyle(),
          sources: candidates
        })
      });
      const data = await res.json().catch(() => ({})) as {
        accepted?: boolean;
        enrichedContent?: string;
        addedExamplesSummary?: string[];
        usedSourceIds?: string[];
        warning?: string;
        error?: string;
      };
      if (!res.ok && !data.warning) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (!data.accepted || !data.enrichedContent?.trim()) {
        return {
          accepted: false,
          updatedPart: part,
          notice: data.warning || '⚠️ نەتوانرا نموونە و سەرچاوەی نوێ بێ تێکدانی دەقی ڕەسەن تێکەڵ بکرێت.'
        };
      }

      const startFootnoteNum = detectHighestManuscriptFootnote(this.store.parts());
      const merged = this.mergeEnrichedCitations(
        data.enrichedContent,
        candidates,
        startFootnoteNum,
        this.store.citationStyle(),
        part.sourcesLedger || ''
      );

      const updatedPart: BookPart = {
        ...part,
        content: merged.finalContent,
        wordCount: countWrittenWords(merged.finalContent),
        lastFootnoteNum: merged.lastFootnoteNum,
        sourcesLedger: merged.sourcesLedger
      };
      const exCount = data.addedExamplesSummary?.length || merged.newSourcesCount;
      return {
        accepted: true,
        updatedPart,
        notice: `✅ ${merged.newSourcesCount} سەرچاوەی زانستیی پشتڕاستکراو و ${exCount} نموونەی لێکۆڵینەوە بە سەرکەوتوویی بۆ بەشی #${part.id} زیاد کران.`
      };
    } catch (err: unknown) {
      return {
        accepted: false,
        updatedPart: part,
        notice: `❌ هەڵە لە زیادکردنی نموونە و سەرچاوەدا: ${this.store.errMsg(err, 'خزمەتگوزاریی سێرڤەر بەردەست نەبوو')}`
      };
    } finally {
      this.isEnrichingPart.set(false);
    }
  }

  private async collectFreshGroundedSources(part: BookPart): Promise<CredibleSourceRecord[]> {
    const existingLedger = (part.sourcesLedger || '').toLowerCase();
    const bundle = await this.grounding.fetchCredibleSources({
      projectTitle: this.store.projectTitle() || part.title,
      partTitle: part.title,
      subject: this.store.activeSubject(),
      subBranches: part.subBranches,
      customSourcesMode: this.store.customSourcesMode(),
      customSourcesText: this.store.customSourcesText()
    });

    const ragCandidates = this.sourceRag.getCitationCandidates().slice(0, 4).map((c, i): CredibleSourceRecord => ({
      id: `SRC_${bundle.sources.length + i + 1}`,
      title: c.fileName.replace(/\.[^.]+$/, ''),
      authors: [c.surname || 'RAG Author'],
      year: c.year || '٢٠٢٤',
      venue: `سەرچاوەی بارکراوی RAG (ل. ${c.pageNumber})`,
      abstractSnippet: c.excerpt,
      provider: 'rag_library'
    }));

    const rankWeight = (s: CredibleSourceRecord) => (s.sourceType === 'dissertation' ? 3 : s.sourceType === 'thesis' ? 2 : s.sourceType === 'book' ? 1 : 0);
    const combined = [...bundle.sources, ...ragCandidates].sort((a, b) => rankWeight(b) - rankWeight(a));
    const fresh = combined.filter((src) => {
      const doiMatch = src.doi && existingLedger.includes(src.doi.toLowerCase());
      const titleKey = normalizeSourceDedupeKey(src.title).slice(0, 42);
      return !doiMatch && !(titleKey.length >= 12 && existingLedger.includes(titleKey));
    });
    const chosen = (fresh.length > 0 ? fresh : combined).slice(0, 14);
    return chosen.map((s, idx) => ({ ...s, id: s.id.startsWith('USR_') ? s.id : `SRC_${idx + 1}` }));
  }

  private mergeEnrichedCitations(
    enrichedText: string,
    candidates: CredibleSourceRecord[],
    startFootnoteNum: number,
    citationStyle: string,
    existingLedger: string
  ): { finalContent: string; lastFootnoteNum: number; sourcesLedger: string; newSourcesCount: number } {
    const [rawBody, ...existingFooterParts] = enrichedText.split(REFERENCE_SPLIT_RX);
    const body = rawBody.trim();
    const existingFooter = existingFooterParts.join('\n---\n').trim();

    const hasMarker = /\{\{CITE:[^}]+\}\}|\[(?:SRC|USR)_\d+\]/i.test(body);
    if (!hasMarker) {
      return {
        finalContent: enrichedText,
        lastFootnoteNum: startFootnoteNum,
        sourcesLedger: existingLedger,
        newSourcesCount: 0
      };
    }

    const enforced = this.grounding.enforceAcademicCitationsAndQuotes(body, candidates, startFootnoteNum, citationStyle);
    const ledgerLines = new Map<string, string>();
    for (const line of `${existingLedger}\n${enforced.sourcesLedger}`.split('\n')) {
      const clean = line.trim();
      if (clean.length < 8) continue;
      const key = normalizeSourceDedupeKey(clean);
      if (!ledgerLines.has(key)) ledgerLines.set(key, clean);
    }

    if (!existingFooter) {
      return {
        finalContent: enforced.finalText,
        lastFootnoteNum: enforced.lastFootnoteNum,
        sourcesLedger: Array.from(ledgerLines.values()).join('\n'),
        newSourcesCount: enforced.citedSourcesCount
      };
    }

    const [newBodyOnly, newAppendix = ''] = enforced.finalText.split(REFERENCE_SPLIT_RX);
    const mergedFooter = [existingFooter, newAppendix].filter(Boolean).join('\n\n');
    return {
      finalContent: `${newBodyOnly.trim()}\n\n---\n${mergedFooter}`,
      lastFootnoteNum: enforced.lastFootnoteNum,
      sourcesLedger: Array.from(ledgerLines.values()).join('\n'),
      newSourcesCount: enforced.citedSourcesCount
    };
  }
}
