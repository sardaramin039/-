import { Injectable, signal, computed, inject } from '@angular/core';
import { AcademicStoreService } from './academic-store.service';
import { Data } from './data';
import {
  cleanDoiValue,
  isValidDoiString,
  fetchCrossrefVerification,
  fetchOpenAlexVerification,
  calculateTitleSimilarity,
  MINIMUM_TITLE_MATCH_SCORE
} from './source-verification-providers.helper';

export type SourceVerificationStatus = 'VERIFIED' | 'NEEDS_REVIEW' | 'FAILED';
export type AcademicProvider = 'crossref' | 'openalex' | 'manual';

export interface VerifiedAcademicSource {
  id: string;
  title: string;
  authors: string[];
  year: number | string;
  venue: string;
  doi?: string;
  url: string;
  provider: AcademicProvider;
  retrievalTime: string;
  status: SourceVerificationStatus;
  userApproved: boolean;
  identityMatchScore?: number;
  failureReason?: string;
  claimText?: string;
  evidenceSnippet?: string;
  evidenceStatus?: 'verified' | 'unverified' | 'not_available';
  evidenceType?: 'abstract' | 'snippet' | 'full-text';
  evidenceProvenance?: 'server-verified-fulltext' | 'user-supplied-content' | 'unknown';
  evidenceVerificationMethod?: 'exact-normalized-claim-match';
  evidenceReceiptId?: string;
  evidenceQuote?: string;
  pageNumber?: string | number;
  sourceType?: string;
  citationCount?: number;
  rawMetadata?: any;
}

export interface VerificationCheckResult {
  eligible: boolean;
  reason?: string;
  source?: VerifiedAcademicSource;
}

const STORAGE_KEY = 'MAM_VERIFIED_ACADEMIC_SOURCES';

@Injectable({
  providedIn: 'root'
})
export class SourceVerificationService {
  private academicStore?: AcademicStoreService;
  private dataService?: Data;

  public readonly sources = signal<VerifiedAcademicSource[]>(this.loadStoredSources());
  public readonly searchQuery = signal<string>('');
  public readonly statusFilter = signal<'ALL' | SourceVerificationStatus>('ALL');

  public readonly filteredSources = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const filter = this.statusFilter();
    return this.sources().filter(s => {
      const matchesFilter = filter === 'ALL' || s.status === filter;
      if (!matchesFilter) return false;
      if (!q) return true;
      return (
        (s.title || '').toLowerCase().includes(q) ||
        (s.authors || []).some(a => a.toLowerCase().includes(q)) ||
        (s.doi || '').toLowerCase().includes(q) ||
        (s.venue || '').toLowerCase().includes(q) ||
        (s.claimText || '').toLowerCase().includes(q)
      );
    });
  });

  public readonly totalCount = computed(() => this.sources().length);
  public readonly verifiedCount = computed(() => this.sources().filter(s => this.hasVerifiedBibliographicIdentity(s)).length);
  public readonly approvedCount = computed(() => this.sources().filter(s => this.hasVerifiedBibliographicIdentity(s) && s.userApproved).length);
  public readonly needsReviewCount = computed(() => this.sources().filter(s => s.status === 'NEEDS_REVIEW').length);
  public readonly failedCount = computed(() => this.sources().filter(s => s.status === 'FAILED').length);

  constructor() {
    try {
      this.academicStore = inject(AcademicStoreService, { optional: true }) || undefined;
      this.dataService = inject(Data, { optional: true }) || undefined;
    } catch {
      // Isolated test runner environment
    }
    this.syncToExternalStores(this.sources());
  }

  private loadStoredSources(): VerifiedAcademicSource[] {
    if (typeof window === 'undefined') return [];
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          let migrated = false;
          const sources = parsed.map((item: VerifiedAcademicSource) => {
            if (item?.status !== 'VERIFIED') return item;
            const score = typeof item.identityMatchScore === 'number' ? item.identityMatchScore : 0;
            if (score >= MINIMUM_TITLE_MATCH_SCORE) return item;

            migrated = true;
            return {
              ...item,
              status: 'NEEDS_REVIEW' as const,
              userApproved: false,
              failureReason: 'ئەم تۆمارە لە وەشانی پێشووی سیستەمدا بەبێ پشکنینی هاوتاییی ناونیشان هەڵگیراوە؛ پێویستە لەگەڵ Crossref یان OpenAlex دووبارە بپشکنرێت.'
            };
          });
          if (migrated) localStorage.setItem(STORAGE_KEY, JSON.stringify(sources));
          return sources;
        }
      }
    } catch (e) {
      console.warn('Failed to parse or migrate verified sources from storage:', e);
    }
    return [];
  }

  private hasVerifiedBibliographicIdentity(source: VerifiedAcademicSource): boolean {
    return source.status === 'VERIFIED' &&
      typeof source.identityMatchScore === 'number' &&
      Number.isFinite(source.identityMatchScore) &&
      source.identityMatchScore >= MINIMUM_TITLE_MATCH_SCORE;
  }

  private hasServerVerifiedClaimEvidence(source: VerifiedAcademicSource): boolean {
    return source.evidenceStatus === 'verified' &&
      source.evidenceType === 'full-text' &&
      source.evidenceProvenance === 'server-verified-fulltext' &&
      source.evidenceVerificationMethod === 'exact-normalized-claim-match' &&
      typeof source.evidenceReceiptId === 'string' &&
      source.evidenceReceiptId.trim().length > 0 &&
      typeof source.evidenceQuote === 'string' &&
      source.evidenceQuote.trim().length >= 10;
  }

  private saveToStorage(items: VerifiedAcademicSource[]): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch (e) {
      console.warn('Failed to save verified sources to storage:', e);
    }
    this.syncToExternalStores(items);
  }

  private syncToExternalStores(items: VerifiedAcademicSource[]): void {
    try {
      const mappedForData = items.map(s => ({
        id: s.id,
        userId: 'current_user',
        author: s.authors.join(', ') || 'نووسەری دیارینەکراو',
        authors: s.authors,
        title: s.title,
        year: typeof s.year === 'number' ? s.year : parseInt(String(s.year), 10) || 0,
        publisher: s.venue,
        sourceType: (s.sourceType as any) || 'journal',
        doi: s.doi,
        url: s.url,
        claimText: s.claimText,
        evidenceText: s.evidenceSnippet,
        pageNumber: s.pageNumber,
        identityStatus: this.hasVerifiedBibliographicIdentity(s) ? 'verified' as const : 'unverified' as const,
        evidenceStatus: s.evidenceSnippet ? 'verified' as const : 'not_available' as const,
        citationEligible: this.hasVerifiedBibliographicIdentity(s) && s.userApproved && this.hasServerVerifiedClaimEvidence(s),
        isVerified: this.hasVerifiedBibliographicIdentity(s) && s.userApproved,
        createdAt: { seconds: Math.floor(Date.now() / 1000) }
      }));
      if (this.dataService?.sourcesList) {
        this.dataService.sourcesList.set(mappedForData);
      }
    } catch (err) {
      console.warn('Sync to dataService failed:', err);
    }
  }

  public cleanDoi(doi: string): string {
    return cleanDoiValue(doi);
  }

  public isValidDoiFormat(doi: string): boolean {
    return isValidDoiString(doi);
  }

  public async verifyWithCrossref(doiOrTitle: string): Promise<VerifiedAcademicSource> {
    return fetchCrossrefVerification(doiOrTitle);
  }

  public async verifyWithOpenAlex(doiOrTitle: string): Promise<VerifiedAcademicSource> {
    return fetchOpenAlexVerification(doiOrTitle);
  }

  public async verifySource(queryOrDoi: string): Promise<VerifiedAcademicSource> {
    const crossrefResult = await this.verifyWithCrossref(queryOrDoi);
    if (crossrefResult.status === 'VERIFIED') {
      this.addOrUpdateSource(crossrefResult);
      return crossrefResult;
    }

    const openAlexResult = await this.verifyWithOpenAlex(queryOrDoi);
    if (openAlexResult.status === 'VERIFIED') {
      this.addOrUpdateSource(openAlexResult);
      return openAlexResult;
    }

    const crossrefScore = crossrefResult.identityMatchScore ?? 0;
    const openAlexScore = openAlexResult.identityMatchScore ?? 0;
    const bestResult = crossrefScore === openAlexScore
      ? (crossrefResult.authors.length >= openAlexResult.authors.length ? crossrefResult : openAlexResult)
      : (crossrefScore > openAlexScore ? crossrefResult : openAlexResult);
    this.addOrUpdateSource(bestResult);
    return bestResult;
  }

  public async verifyCustomUserSource(input: {
    title: string;
    author?: string;
    authors?: string[];
    year?: number | string;
    venue?: string;
    doi?: string;
    claimText?: string;
    evidenceSnippet?: string;
    pageNumber?: string | number;
  }): Promise<VerifiedAcademicSource> {
    const rawDoi = input.doi?.trim();
    const lookup = rawDoi && this.isValidDoiFormat(rawDoi) ? rawDoi : input.title.trim();
    const verified = await this.verifySource(lookup);
    const mismatches: string[] = [];

    const titleScore = calculateTitleSimilarity(input.title, verified.title);
    if (titleScore < MINIMUM_TITLE_MATCH_SCORE) {
      mismatches.push('ناونیشانی سەرچاوەی پێشکەشکراو لەگەڵ تۆماری داتابەیسەکە ناگونجێت');
    }

    const suppliedAuthor = input.author?.trim() || input.authors?.[0]?.trim();
    if (suppliedAuthor && verified.authors.length > 0) {
      const familyName = (value: string): string => {
        const beforeComma = value.split(',')[0] || value;
        const tokens = beforeComma.normalize('NFKC').toLocaleLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(token => token.length > 1);
        return tokens[tokens.length - 1] || '';
      };
      const expectedFamilyName = familyName(suppliedAuthor);
      const providerFamilyNames = verified.authors.map(familyName).filter(Boolean);
      if (!expectedFamilyName || !providerFamilyNames.includes(expectedFamilyName)) {
        mismatches.push('ناوی نووسەری سەرچاوەی پێشکەشکراو لەگەڵ تۆماری داتابەیسەکە ناگونجێت');
      }
    } else if (suppliedAuthor && verified.authors.length === 0) {
      mismatches.push('ناوی نووسەر لە تۆماری داتابەیسەکەدا پشتڕاست نەکراوەتەوە');
    }

    if (input.year !== undefined && String(input.year).trim()) {
      const requestedYear = String(input.year).replace(/[^0-9٠-٩]/g, '');
      const providerYear = String(verified.year).replace(/[^0-9٠-٩]/g, '');
      if (!requestedYear || !providerYear || requestedYear !== providerYear) {
        mismatches.push('ساڵی چاپی سەرچاوەی پێشکەشکراو لەگەڵ تۆماری داتابەیسەکە ناگونجێت');
      }
    }

    if (input.claimText) verified.claimText = input.claimText;
    if (input.evidenceSnippet) verified.evidenceSnippet = input.evidenceSnippet;
    if (input.pageNumber) verified.pageNumber = input.pageNumber;
    verified.identityMatchScore = Math.min(verified.identityMatchScore ?? 0, titleScore);

    if (verified.status === 'FAILED' || mismatches.length > 0) {
      verified.status = 'NEEDS_REVIEW';
      verified.userApproved = false;
      verified.failureReason = mismatches.length > 0
        ? `ناسنامەی سەرچاوەکە لەگەڵ زانیاریی پێشکەشکراو ناگونجێت: ${mismatches.join('؛ ')}. تکایە خۆت پێداچوونەوەی بکە.`
        : 'سەرچاوەکە لە داتابەیسی دەرەکی بە شێوەی پێویست نەدۆزرایەوە. تکایە DOI یان لینکێکی فەرمی دابین بکە.';
    }

    this.addOrUpdateSource(verified);
    return verified;
  }

  public addOrUpdateSource(source: VerifiedAcademicSource): void {
    this.sources.update(prev => {
      const idx = prev.findIndex(s => s.id === source.id || (s.doi && source.doi && s.doi === source.doi));
      const next = idx >= 0
        ? prev.map((item, i) => i === idx ? { ...item, ...source } : item)
        : [source, ...prev];
      this.saveToStorage(next);
      return next;
    });
  }

  public approveSource(id: string): { success: boolean; message: string } {
    let success = false;
    let message = '';

    this.sources.update(prev => prev.map(s => {
      if (s.id !== id) return s;
      if (!this.hasVerifiedBibliographicIdentity(s)) {
        message = 'تەنها سەرچاوەی VERIFIED دەتوانرێت پەسەند بکرێت. تکایە سەرەتا دڵنیابە لە دروستیی زانیارییەکانی سەرچاوەکە.';
        return s;
      }
      success = true;
      message = 'زانیاریی ناسنامەی بیبلۆگرافیی سەرچاوەکە هاوتا و پەسەندکرا؛ ئەمە بەڵگەی پەیوەندیی ناوەڕۆکی سەرچاوەکە بە بانگەشەکە نییە.';
      return { ...s, userApproved: true };
    }));

    if (success) this.saveToStorage(this.sources());
    return { success, message };
  }

  public revokeApproval(id: string): void {
    this.sources.update(prev => {
      const next = prev.map(s => s.id === id ? { ...s, userApproved: false } : s);
      this.saveToStorage(next);
      return next;
    });
  }

  public removeSource(id: string): void {
    this.sources.update(prev => {
      const next = prev.filter(s => s.id !== id);
      this.saveToStorage(next);
      return next;
    });
  }

  public linkClaimToSource(sourceId: string, claimText: string, evidenceSnippet?: string, pageNumber?: string | number): void {
    this.sources.update(prev => {
      const next = prev.map(s => s.id === sourceId
        ? { ...s, claimText, evidenceSnippet: evidenceSnippet || s.evidenceSnippet, pageNumber: pageNumber || s.pageNumber }
        : s
      );
      this.saveToStorage(next);
      return next;
    });
  }

  public isEligibleForCitation(source: VerifiedAcademicSource | any): VerificationCheckResult {
    if (!source) return { eligible: false, reason: 'هیچ زانیارییەکی سەرچاوە دابین نەکراوە.' };

    const match = this.sources().find(s =>
      s.id === source.id ||
      (source.doi && s.doi === this.cleanDoi(source.doi)) ||
      (source.title && s.title.toLowerCase() === source.title.toLowerCase())
    );
    const target = match || source;

    if (!this.hasVerifiedBibliographicIdentity(target)) {
      return {
        eligible: false,
        source: target,
        reason: target.failureReason || 'هاوتاییی ناسنامەی بیبلۆگرافیی ئەم سەرچاوەیە لە Crossref/OpenAlex بە پێوەری پێویست پشتڕاست نەکراوەتەوە.'
      };
    }
    if (!target.userApproved) {
      return {
        eligible: false,
        source: target,
        reason: 'ئەم سەرچاوەیە پشتڕاستکراوەتەوە بەڵام هێشتا لە لایەن بەکارهێنەرەوە پەسەند (Approved) نەکراوە.'
      };
    }
    if (!this.hasServerVerifiedClaimEvidence(target)) {
      return {
        eligible: false,
        source: target,
        reason: 'ناسنامەی بیبلۆگرافی پشکنراوە، بەڵام بەڵگەی دەقی تەواو و پەیوەندیی ڕاستەوخۆی بە بانگەشەکە لەلایەن سێرڤەرەوە پشتڕاست نەکراوەتەوە. پەراوێزێکی Verified دروست ناکرێت.'
      };
    }
    if (!target.title?.trim() || !target.authors?.length) {
      return { eligible: false, source: target, reason: 'سەرچاوەکە ناونیشان یان نووسەری فەرمیی کەمە.' };
    }
    return { eligible: true, source: target };
  }

  public formatCitation(source: VerifiedAcademicSource, mode: 'inline' | 'footnote' | 'bibliography' = 'inline'): string {
    const authorsStr = (source.authors || []).join('، ') || 'نووسەری فەرمی';
    const firstAuthor = source.authors?.[0]?.split(' ').pop() || source.authors?.[0] || 'نووسەر';
    const yearStr = source.year ? String(source.year) : 'n.d.';
    const pageStr = source.pageNumber ? `: ${source.pageNumber}` : '';

    if (mode === 'inline') return `(${firstAuthor}، ${yearStr}${pageStr})`;
    if (mode === 'footnote') {
      const pageSuffix = source.pageNumber ? `، ل. ${source.pageNumber}` : '';
      return `[^١]: ${authorsStr}، «${source.title}» (${yearStr})${source.venue ? `، ${source.venue}` : ''}${pageSuffix}${source.doi ? `، DOI: ${source.doi}` : ''}.`;
    }
    const doiPart = source.doi ? ` https://doi.org/${source.doi}` : (source.url ? ` ${source.url}` : '');
    return `${authorsStr} (${yearStr}). *${source.title}*. ${source.venue ? `${source.venue}.` : ''}${doiPart}`.trim();
  }

  public validateForExport(chapters: Array<{ title: string; content: string }>): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const unapprovedSources = this.sources().filter(s => !this.hasVerifiedBibliographicIdentity(s) || !s.userApproved || !this.hasServerVerifiedClaimEvidence(s));
    const contentAll = chapters.map(c => c.content).join('\n\n');

    for (const unapproved of unapprovedSources) {
      const author = unapproved.authors?.[0] || unapproved.title;
      if (author && author.length > 3 && contentAll.includes(author)) {
        errors.push(`سەرچاوەی «${author}» لە دەقی تێزدا هاتووە، بەڵام یان ناسنامەکەی/پەسەندکردنەکەی ناتەواوە یان بەڵگەی دەقی تەواوی پشتیوانیی بانگەشەکە نییە.`);
      }
    }

    const approved = this.sources().filter(s => this.hasVerifiedBibliographicIdentity(s) && s.userApproved && this.hasServerVerifiedClaimEvidence(s));
    if (approved.length === 0 && contentAll.includes('(')) {
      errors.push('هیچ سەرچاوەیەک بە ناسنامەی هاوتاکراو، پەسەندکراو و بەڵگەی دەقی تەواوی پشکنراوی سێرڤەر بۆ Citation بەردەست نییە.');
    }

    return { valid: errors.length === 0, errors };
  }
}
