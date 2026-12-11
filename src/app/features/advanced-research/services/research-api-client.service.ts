import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of, from, throwError, firstValueFrom } from 'rxjs';
import { GeminiRequestManagerService } from '../../../services/gemini-request-manager.service';
import { AcademicStoreService } from '../../../services/academic-store.service';
import { ExportGateResponse } from '../../../services/export-contract.service';
import {
  AcademicSourceItem, FactCheckResult, MultiAgentResponse, PeerReviewReport,
  PlagiarismAnalysisReport, CitationValidationReport, OcrExtractionResult,
  fetchSemanticScholar, fetchPubMed, fetchDOAJ, fetchEuropeana
} from '../../../../helpers/academic-integrations';
import {
  ZoteroItem, OrcidProfile, GoogleScholarMetadata, DoiResolutionResult,
  IsbnLookupResult, IssnLookupResult, ResearchTimelineNode, MindMapNode,
  ResearchOutline, AcademicTableData, AcademicFigureData, JournalMetricsResult,
  AuthorHIndexResult, WritingTemplateItem,
  resolveDoi as resolveDoiProvider,
  lookupIsbn as lookupIsbnProvider,
  lookupIssn as lookupIssnProvider
} from '../../../../helpers/extended-academic-tools';
import {
  AiDebateResult, FactVsOpinionResult, ClaimVerificationResult, CitationQualityResult,
  AiBookWriterResult, AiThesisWriterResult, AiProfessorReviewResult, AiExamGeneratorResult,
  AiPresentationSlide, AiStudyPlannerResult, TableExtractorResult, AcademicReferenceItem,
  ProfessorModeLevel, ResearchMemoryState, ResearchIntegrityAuditResult
} from '../models/multi-agent.types';

export interface ResearchControlPlaneState {
  projectId: string;
  stage: string;
  metrics: { sources: number; claims: number; evidence: number; decisions: number; evidenceCoverage: number };
  gates: { methodologyReady: boolean; evidenceReady: boolean; decisionTraceable: boolean; reviewRequired: boolean; exportBlocked: boolean };
}

@Injectable({ providedIn: 'root' })
export class ResearchApiClientService {
  private http = inject(HttpClient);
  private geminiManager = inject(GeminiRequestManagerService);
  private academicStore = inject(AcademicStoreService);

  private notConfigured<T>(method: string): Observable<T> {
    return throwError(() => new Error(`ئەم خزمەتگوزارییە (${method}) پێویستی بە بەستنەوەی سێرڤەری ڕاستەقینەیە و ئەنجامی دروستکراو ناگەڕێنێتەوە.`));
  }

  private requestStructured<T>(prompt: string): Observable<T> {
    return from((async () => {
      void this.geminiManager;
      const resp = await firstValueFrom(this.http.post<{ text?: string; content?: string }>('/api/gemini/smart-generate', { prompt }));
      const raw = String(resp?.text || resp?.content || '');
      const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
      return JSON.parse(cleaned) as T;
    })());
  }

  runMultiAgentPipeline(topic: string, professorMode: ProfessorModeLevel, _memory: ResearchMemoryState): Observable<MultiAgentResponse> {
    return this.requestStructured<MultiAgentResponse>(
      `Return valid JSON for MultiAgentResponse for academic topic "${topic}" at level "${professorMode}".`
    );
  }

  runFactCheck(_statement: string, _professorMode: ProfessorModeLevel): Observable<FactCheckResult> {
    return this.notConfigured('runFactCheck');
  }

  runMultiApiSearch(query: string): Observable<{ query: string; sources: AcademicSourceItem[]; averageConfidenceScore: number }> {
    return from((async () => {
      try {
        const [sem, pub, doaj, eur] = await Promise.all([
          fetchSemanticScholar(query), fetchPubMed(query), fetchDOAJ(query), fetchEuropeana(query)
        ]);
        const combined = [...sem, ...pub, ...doaj, ...eur];
        const scored = combined.filter(i => typeof i.confidenceScore === 'number');
        const avg = scored.length ? Math.round(scored.reduce((s, i) => s + Number(i.confidenceScore), 0) / scored.length) : 0;
        return { query, sources: combined, averageConfidenceScore: avg };
      } catch {
        return { query, sources: [], averageConfidenceScore: 0 };
      }
    })());
  }

  runOcr(_payload: { imageBase64?: string; textContent?: string; fileName?: string }): Observable<OcrExtractionResult> {
    return this.notConfigured('runOcr');
  }

  runPeerReview(_researchText: string, _topic?: string): Observable<PeerReviewReport> {
    return this.notConfigured('runPeerReview');
  }

  runPlagiarismAnalysis(_text: string): Observable<PlagiarismAnalysisReport> {
    return this.notConfigured('runPlagiarismAnalysis');
  }

  validateCitations(_citations: string[], _style = 'APA 7th'): Observable<CitationValidationReport> {
    return this.notConfigured('validateCitations');
  }

  exportAcademicDocument(_format: 'latex' | 'epub' | 'markdown', _title: string, content: string, _authors: string[] = [], _bibliography: string[] = []): Observable<Blob> {
    return of(new Blob([content], { type: 'text/plain;charset=utf-8' }));
  }

  syncZoteroMendeley(query: string, libraryType: 'Zotero' | 'Mendeley' = 'Zotero'): Observable<{ items: ZoteroItem[] }> {
    return this.http.post<{ items: ZoteroItem[] }>('/api/external-integrations/zotero-sync', { query, libraryType });
  }

  lookupOrcid(_orcidId: string, _name?: string): Observable<OrcidProfile> {
    return this.notConfigured('lookupOrcid');
  }

  searchGoogleScholar(_query: string): Observable<{ results: GoogleScholarMetadata[] }> {
    return this.notConfigured('searchGoogleScholar');
  }

  resolveDoi(doi: string): Observable<DoiResolutionResult> {
    return from(resolveDoiProvider(doi));
  }

  lookupIsbn(isbn: string): Observable<IsbnLookupResult> {
    return from(lookupIsbnProvider(isbn));
  }

  lookupIssn(issn: string): Observable<IssnLookupResult> {
    return from(lookupIssnProvider(issn));
  }

  generateResearchTimeline(topic: string): Observable<{ timeline: ResearchTimelineNode[] }> {
    return this.requestStructured<{ timeline: ResearchTimelineNode[] }>(`Return JSON {"timeline": [...]} for topic "${topic}".`);
  }

  generateMindMap(topic: string): Observable<MindMapNode> {
    return this.requestStructured<MindMapNode>(`Return JSON MindMapNode for topic "${topic}".`);
  }

  generateAutoOutline(topic: string, degreeLevel = 'ماستەر'): Observable<ResearchOutline> {
    return this.requestStructured<ResearchOutline>(`Return JSON ResearchOutline for "${topic}" (${degreeLevel}).`);
  }

  generateTableOrFigure(topic: string, type: 'table' | 'figure'): Observable<AcademicTableData | AcademicFigureData> {
    return this.requestStructured<AcademicTableData | AcademicFigureData>(`Return JSON ${type} specification for "${topic}".`);
  }

  findJournals(_topic: string): Observable<{ journals: JournalMetricsResult[] }> {
    return this.notConfigured('findJournals');
  }

  lookupAuthorHIndex(_authorName: string): Observable<AuthorHIndexResult> {
    return this.notConfigured('lookupAuthorHIndex');
  }

  loadWritingTemplates(): Observable<WritingTemplateItem[]> {
    const templates: WritingTemplateItem[] = [
      {
        id: 'imrad',
        type: 'dissertation',
        titleKurdish: 'قالبی ستانداردی IMRAD',
        titleEnglish: 'IMRAD Standard Template',
        structureSections: [
          { heading: 'Introduction', placeholderGuide: 'پێشەکی و کێشەی توێژینەوە' },
          { heading: 'Methods', placeholderGuide: 'میتۆدۆلۆژیا' },
          { heading: 'Results', placeholderGuide: 'ئەنجامەکان' },
          { heading: 'Discussion', placeholderGuide: 'گفتوگۆ و دەرەنجام' }
        ]
      }
    ];
    return of(templates);
  }

  runAiDebate(topic: string): Observable<AiDebateResult> {
    return this.requestStructured<AiDebateResult>(`Return JSON AiDebateResult for "${topic}".`);
  }

  detectFactVsOpinion(statement: string): Observable<FactVsOpinionResult> {
    return this.requestStructured<FactVsOpinionResult>(`Return JSON FactVsOpinionResult for "${statement}".`);
  }

  verifyClaim(_claim: string): Observable<ClaimVerificationResult> {
    return this.notConfigured('verifyClaim');
  }

  evaluateCitationQuality(_rawCitation: string): Observable<CitationQualityResult> {
    return this.notConfigured('evaluateCitationQuality');
  }

  askResearchAssistant(query: string, topic?: string): Observable<{ answer: string }> {
    return this.requestStructured<{ answer: string }>(`Return JSON {"answer":"..."} for query "${query}" in "${topic || 'academic'}".`);
  }

  writeBookStructure(topic: string, targetAudience?: string): Observable<AiBookWriterResult> {
    return this.requestStructured<AiBookWriterResult>(`Return JSON AiBookWriterResult for "${topic}" (${targetAudience || 'academic'}).`);
  }

  writeThesisSection(topic: string, degreeLevel: string, chapterType?: string): Observable<AiThesisWriterResult> {
    return this.requestStructured<AiThesisWriterResult>(`Return JSON AiThesisWriterResult for "${topic}" (${degreeLevel}, ${chapterType || 'general'}).`);
  }

  reviewByProfessor(draftText: string): Observable<AiProfessorReviewResult> {
    return this.requestStructured<AiProfessorReviewResult>(`Return JSON AiProfessorReviewResult reviewing: ${draftText.slice(0, 4000)}`);
  }

  generateExamOrQuiz(topic: string, mode: 'exam' | 'quiz' | 'flashcard'): Observable<AiExamGeneratorResult> {
    return this.requestStructured<AiExamGeneratorResult>(`Return JSON AiExamGeneratorResult (${mode}) for "${topic}".`);
  }

  generatePresentation(topic: string, slideCount = 5): Observable<{ slides: AiPresentationSlide[] }> {
    return this.requestStructured<{ slides: AiPresentationSlide[] }>(`Return JSON {"slides":[...]} (${slideCount} slides) for "${topic}".`);
  }

  generateStudyPlanner(targetGoal: string, totalWeeks = 4): Observable<AiStudyPlannerResult> {
    return this.requestStructured<AiStudyPlannerResult>(`Return JSON AiStudyPlannerResult for "${targetGoal}" over ${totalWeeks} weeks.`);
  }

  chatWithPdfDocument(textContent: string, userQuestion: string): Observable<{ answer: string }> {
    return this.requestStructured<{ answer: string }>(`Return JSON {"answer":"..."} answering "${userQuestion}" from: ${textContent.slice(0, 4000)}`);
  }

  extractTableFromData(textContent: string): Observable<TableExtractorResult> {
    return this.requestStructured<TableExtractorResult>(`Return JSON TableExtractorResult from: ${textContent.slice(0, 4000)}`);
  }

  auditResearchIntegrity(_payload: { title: string; [key: string]: unknown }): Observable<ResearchIntegrityAuditResult> {
    return this.notConfigured('auditResearchIntegrity');
  }

  assessScholarship55(payload: Record<string, unknown>): Observable<unknown> {
    return this.http.post('/api/platform/scholarship-55', payload);
  }

  getScholarship55Catalog(): Observable<unknown> {
    return this.http.get('/api/platform/scholarship-55/catalog');
  }

  runResearchMethodsLab(mode: string, payload: Record<string, unknown>): Observable<{ mode: string; result: unknown; generatedAt: string }> {
    return this.http.post<{ mode: string; result: unknown; generatedAt: string }>(`/api/research-methods-lab/${encodeURIComponent(mode)}`, payload);
  }

  listResearchVersions(limit = 30): Observable<{ versions: Array<Record<string, unknown>> }> {
    return this.http.get<{ versions: Array<Record<string, unknown>> }>(`/api/research-versions?limit=${limit}`);
  }

  saveResearchVersion(_payload: { projectId: string; workspaceId: string; content: string }): Observable<Record<string, unknown>> {
    return this.notConfigured('saveResearchVersion');
  }

  getResearchControlPlane(projectId: string): Observable<ResearchControlPlaneState> {
    return this.http.get<ResearchControlPlaneState>(`/api/research-control/${encodeURIComponent(projectId)}`);
  }

  getWorkspace(_workspaceId: string): Observable<{ workspaceId: string; projectName: string; activeChapter: string; draftContent: string; citationsList: Array<Record<string, unknown>> }> {
    return this.notConfigured('getWorkspace');
  }

  requestExportGate(_documentText: string, _sources: Array<Record<string, unknown>>): Observable<ExportGateResponse> {
    return this.notConfigured('requestExportGate');
  }

  listResearchDecisions(_projectId: string): Observable<{ decisions: Array<Record<string, unknown>> }> {
    return this.notConfigured('listResearchDecisions');
  }

  addResearchDecision(_projectId: string, _payload: Record<string, unknown>): Observable<Record<string, unknown>> {
    return this.notConfigured('addResearchDecision');
  }

  findAcademicReferences(_topic: string): Observable<{ references: AcademicReferenceItem[] }> {
    void this.academicStore;
    return this.notConfigured('findAcademicReferences');
  }
}
