import axios from 'axios';
import { searchEuropePmcFallback } from './academic-search-fallback.helper';
import {
  type AcademicWorkType,
  classifyAcademicWorkType,
  mergeAndRankAcademicPapers,
  searchCrossrefBooksAndTheses,
  searchOpenAlexBooksAndTheses,
} from './academic-books-theses.helper';

export interface AcademicPaper {
  id: string;
  title: string;
  doi?: string;
  isbn?: string;
  authors: string[];
  publicationYear: number;
  abstract?: string;
  publisher?: string;
  university?: string;
  sourceType?: AcademicWorkType;
  relevanceScore?: number;
  source: 'openalex' | 'crossref' | 'googlebooks' | 'kurdisharchive';
  url?: string;
}

export class AcademicSearchService {
  private static readonly MAX_QUERY_LENGTH = 500;
  private static readonly MAX_RESULTS_PER_PROVIDER = 50;
  private static readonly POLITE_MAILTO = 'research@mam-library.org';
  private static readonly USER_AGENT =
    'Mam-Professor-Academic-Platform/1.0 (mailto:research@mam-library.org)';
  private static readonly CACHE_TTL_MS = 5 * 60 * 1000;
  private static readonly MAX_CACHE_ENTRIES = 200;
  private static readonly OPENALEX_COOLDOWN_MS = 90_000;
  private static readonly CROSSREF_COOLDOWN_MS = 60_000;

  private openAlexBaseUrl = 'https://api.openalex.org/works';
  private crossrefBaseUrl = 'https://api.crossref.org/works';
  private googleBooksBaseUrl = 'https://www.googleapis.com/books/v1/volumes';

  private resultCache = new Map<string, { expiresAt: number; data: AcademicPaper[] }>();
  private openAlexCooldownUntil = 0;
  private crossrefCooldownUntil = 0;

  private isTestRuntime(): boolean {
    return Boolean(process.env['VITEST']);
  }

  private getHttpStatus(error: unknown): number | null {
    const status = (error as { response?: { status?: unknown } })?.response?.status;
    return typeof status === 'number' ? status : null;
  }

  private getRetryDelayMs(error: unknown): number {
    const rawHeader = (error as { response?: { headers?: Record<string, unknown> } })
      ?.response?.headers?.['retry-after'];
    const parsedSeconds = Number(rawHeader);
    if (Number.isFinite(parsedSeconds) && parsedSeconds > 0) {
      return Math.max(400, Math.min(1200, Math.round(parsedSeconds * 1000)));
    }
    return 750;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private getCached(key: string): AcademicPaper[] | null {
    if (this.isTestRuntime()) return null;
    const entry = this.resultCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.resultCache.delete(key);
      return null;
    }
    return entry.data;
  }

  private setCached(key: string, data: AcademicPaper[]): void {
    if (this.isTestRuntime() || !data.length) return;
    if (this.resultCache.size >= AcademicSearchService.MAX_CACHE_ENTRIES) {
      const oldestKey = this.resultCache.keys().next().value;
      if (oldestKey) this.resultCache.delete(oldestKey);
    }
    this.resultCache.set(key, {
      expiresAt: Date.now() + AcademicSearchService.CACHE_TTL_MS,
      data,
    });
  }

  private normalizeQuery(query: string): string | null {
    if (typeof query !== 'string') return null;
    const normalized = query.normalize('NFKC').trim().replace(/\s+/g, ' ');
    if (!normalized || normalized.length > AcademicSearchService.MAX_QUERY_LENGTH) return null;
    return normalized;
  }

  private normalizeLimit(limit: number, fallback: number): number {
    if (!Number.isFinite(limit)) return fallback;
    return Math.max(1, Math.min(
      AcademicSearchService.MAX_RESULTS_PER_PROVIDER,
      Math.floor(limit)
    ));
  }

  private async searchEuropePmc(
    normalizedQuery: string,
    safeLimit: number,
    targetSource: 'openalex' | 'crossref'
  ): Promise<AcademicPaper[]> {
    if (this.isTestRuntime()) return [];
    const cacheKey = `epmc:${targetSource}:${normalizedQuery}:${safeLimit}`;
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    const papers = await searchEuropePmcFallback(normalizedQuery, safeLimit, targetSource);
    this.setCached(cacheKey, papers);
    return papers;
  }

  /**
   * گەڕان لە داتابەیزی OpenAlex
   */
  async searchOpenAlex(query: string, limit = 10): Promise<AcademicPaper[]> {
    const normalizedQuery = this.normalizeQuery(query);
    if (!normalizedQuery) return [];
    const safeLimit = this.normalizeLimit(limit, 10);
    const cacheKey = `openalex:${normalizedQuery}:${safeLimit}`;
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    if (!this.isTestRuntime() && Date.now() < this.openAlexCooldownUntil) {
      return this.searchEuropePmc(normalizedQuery, safeLimit, 'openalex');
    }

    const headers: Record<string, string> = {
      'User-Agent': AcademicSearchService.USER_AGENT,
    };
    const apiKey = process.env['OPENALEX_API_KEY']?.trim();
    const politeUrl = `${this.openAlexBaseUrl}?mailto=${encodeURIComponent(AcademicSearchService.POLITE_MAILTO)}`;
    const primaryUrl = apiKey ? `${politeUrl}&api_key=${encodeURIComponent(apiKey)}` : politeUrl;
    const requestConfig = {
      params: { search: normalizedQuery, 'per-page': safeLimit },
      headers,
      timeout: 8000,
    };

    try {
      let response;
      try {
        response = await axios.get(primaryUrl, requestConfig);
      } catch (firstErr) {
        const status = this.getHttpStatus(firstErr);
        if (apiKey && (status === 401 || status === 403)) {
          response = await axios.get(politeUrl, requestConfig);
        } else {
          throw firstErr;
        }
      }

      const results = response.data?.results;
      if (!Array.isArray(results)) return [];

      const papers = results
        .map((item: any): AcademicPaper => {
          const title = String(item.display_name || item.title || '').trim();
          const venue = String(item.primary_location?.source?.display_name || item.host_venue?.display_name || '').trim();
          const institution = String(item.authorships?.[0]?.institutions?.[0]?.display_name || '').trim();
          const abstract = item.abstract_inverted_index ? this.decodeAbstract(item.abstract_inverted_index) : undefined;
          const sourceType = classifyAcademicWorkType({ type: item.type, title, venue: `${venue} ${institution}`, abstract });
          return {
            id: item.id || item.doi || `openalex:${this.stableId(title)}`,
            title,
            doi: item.doi || undefined,
            authors: item.authorships?.map((a: any) => a.author?.display_name || '').filter(Boolean) || [],
            publicationYear: Number.isInteger(item.publication_year) ? item.publication_year : 0,
            abstract,
            publisher: venue || undefined,
            university: institution || undefined,
            sourceType,
            source: 'openalex' as const,
            url: item.doi || (item.id ? (String(item.id).startsWith('http') ? item.id : `https://openalex.org/${item.id}`) : undefined),
          };
        })
        .filter(item => Boolean(item.title && item.id));

      this.setCached(cacheKey, papers);
      return papers;
    } catch (error) {
      const status = this.getHttpStatus(error);
      if (!this.isTestRuntime() && (status === 401 || status === 403 || status === 429)) {
        this.openAlexCooldownUntil = Date.now() + AcademicSearchService.OPENALEX_COOLDOWN_MS;
      }
      return this.searchEuropePmc(normalizedQuery, safeLimit, 'openalex');
    }
  }

  /**
   * گەڕان لە داتابەیزی Crossref
   */
  async searchCrossRef(query: string, limit = 10): Promise<AcademicPaper[]> {
    const normalizedQuery = this.normalizeQuery(query);
    if (!normalizedQuery) return [];
    const safeLimit = this.normalizeLimit(limit, 10);
    const cacheKey = `crossref:${normalizedQuery}:${safeLimit}`;
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    if (!this.isTestRuntime() && Date.now() < this.crossrefCooldownUntil) {
      return this.searchEuropePmc(normalizedQuery, safeLimit, 'crossref');
    }

    const baseHeaders: Record<string, string> = {
      'User-Agent': AcademicSearchService.USER_AGENT,
    };
    const token = process.env['CROSSREF_PLUS_TOKEN']?.trim();
    const requestHeaders: Record<string, string> = token
      ? { ...baseHeaders, 'Crossref-Plus-API-Token': `Bearer ${token}` }
      : baseHeaders;
    const politeUrl = `${this.crossrefBaseUrl}?mailto=${encodeURIComponent(AcademicSearchService.POLITE_MAILTO)}`;

    const executeRequest = (headers: Record<string, string>) =>
      axios.get(politeUrl, {
        params: { query: normalizedQuery, rows: safeLimit },
        headers,
        timeout: 8000,
      });

    try {
      let response;
      try {
        response = await executeRequest(requestHeaders);
      } catch (firstErr) {
        const status = this.getHttpStatus(firstErr);
        if (token && (status === 401 || status === 403)) {
          response = await executeRequest(baseHeaders);
        } else if (status === 429 && !this.isTestRuntime()) {
          await this.sleep(this.getRetryDelayMs(firstErr));
          response = await executeRequest(baseHeaders);
        } else {
          throw firstErr;
        }
      }

      const items = response.data?.message?.items;
      if (!Array.isArray(items)) return [];

      const papers = items
        .map((item: any): AcademicPaper => {
          const year =
            item.published?.['date-parts']?.[0]?.[0] ??
            item.issued?.['date-parts']?.[0]?.[0] ??
            item['published-print']?.['date-parts']?.[0]?.[0] ??
            item['published-online']?.['date-parts']?.[0]?.[0] ??
            item.created?.['date-parts']?.[0]?.[0];
          const title = String(item.title?.[0] || '').trim();
          const publisher = String(item.publisher || item['container-title']?.[0] || '').trim();
          const university = String(item.institution?.[0]?.name || '').trim();
          const isbn = Array.isArray(item.ISBN) ? String(item.ISBN[0] || '').trim() || undefined : undefined;
          const cleanAbstract = typeof item.abstract === 'string'
            ? item.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320)
            : typeof item['container-title']?.[0] === 'string'
              ? `Published in ${item['container-title'][0]}${item.publisher ? ` (${item.publisher})` : ''}`
              : undefined;
          const sourceType = classifyAcademicWorkType({ type: item.type, title, venue: `${publisher} ${university}`, abstract: cleanAbstract, isbn });
          return {
            id: item.DOI || `crossref:${this.stableId(title)}`,
            title,
            doi: item.DOI,
            isbn,
            authors: item.author?.map((a: any) => `${a.given || ''} ${a.family || ''}`.trim()).filter(Boolean) || [],
            publicationYear: Number.isInteger(year) ? year : 0,
            abstract: cleanAbstract,
            publisher: publisher || undefined,
            university: university || undefined,
            sourceType,
            source: 'crossref' as const,
            url: item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : undefined),
          };
        })
        .filter(item => Boolean(item.title && item.id));

      this.setCached(cacheKey, papers);
      return papers;
    } catch (error) {
      const status = this.getHttpStatus(error);
      if (!this.isTestRuntime() && status === 429) {
        this.crossrefCooldownUntil = Date.now() + AcademicSearchService.CROSSREF_COOLDOWN_MS;
      }
      return this.searchEuropePmc(normalizedQuery, safeLimit, 'crossref');
    }
  }

  /**
   * هاوتاکردن بۆ بەکارهێنان لە کۆدە هاوپێچەکان (Alias for searchCrossRef)
   */
  async searchCrossref(query: string, limit = 10): Promise<AcademicPaper[]> {
    return this.searchCrossRef(query, limit);
  }

  /**
   * گەڕان لە Google Books API
   */
  async searchGoogleBooks(query: string, limit = 5): Promise<AcademicPaper[]> {
    const normalizedQuery = this.normalizeQuery(query);
    if (!normalizedQuery) return [];
    const safeLimit = this.normalizeLimit(limit, 5);
    try {
      const apiKey = process.env['GOOGLE_BOOKS_API_KEY'];
      const params: Record<string, string | number> = {
        q: normalizedQuery,
        maxResults: safeLimit,
      };
      if (apiKey) params['key'] = apiKey;

      const response = await axios.get(this.googleBooksBaseUrl, {
        params,
        timeout: 8000,
      });

      const items = response.data?.items;
      if (!Array.isArray(items)) return [];

      return items.map((item: any) => {
        const info = item.volumeInfo || {};
        const yearMatch = info.publishedDate?.match(/\d{4}/);
        const year = yearMatch ? parseInt(yearMatch[0], 10) : 0;

        const isbn = info.industryIdentifiers?.find((entry: any) => entry?.type === 'ISBN_13')?.identifier
          || info.industryIdentifiers?.find((entry: any) => entry?.type === 'ISBN_10')?.identifier;
        return {
          id: item.id || isbn || `gbooks:${this.stableId(info.title || '')}`,
          title: String(info.title || '').trim(),
          isbn,
          authors: info.authors || [],
          publicationYear: year,
          publisher: info.publisher ? String(info.publisher).trim() : undefined,
          sourceType: 'book' as const,
          source: 'googlebooks' as const,
          url: info.infoLink,
          abstract: info.description ? info.description.slice(0, 260) + '...' : undefined,
        };
      });
    } catch {
      return this.searchOpenLibrary(normalizedQuery, safeLimit);
    }
  }

  async searchOpenLibrary(query: string, limit = 5): Promise<AcademicPaper[]> {
    const normalizedQuery = this.normalizeQuery(query);
    if (!normalizedQuery) return [];
    const safeLimit = this.normalizeLimit(limit, 5);
    try {
      const response = await axios.get('https://openlibrary.org/search.json', {
        params: { q: normalizedQuery, limit: safeLimit },
        headers: { 'User-Agent': AcademicSearchService.USER_AGENT },
        timeout: 8000,
      });
      const docs = response.data?.docs;
      if (!Array.isArray(docs)) return [];
      return docs
        .map((doc: any): AcademicPaper => {
          const title = String(doc.title || '').trim();
          const isbn = Array.isArray(doc.isbn) ? String(doc.isbn[0] || '').trim() || undefined : undefined;
          const publisher = Array.isArray(doc.publisher) ? String(doc.publisher[0] || '').trim() : '';
          const sourceType = classifyAcademicWorkType({ type: 'book', title, venue: publisher, isbn: isbn || 'openlibrary' });
          return {
            id: doc.key || isbn || `openlibrary:${this.stableId(title)}`,
            title,
            isbn,
            authors: Array.isArray(doc.author_name) ? doc.author_name.map((a: any) => String(a || '').trim()).filter(Boolean) : [],
            publicationYear: Number.isInteger(doc.first_publish_year) ? doc.first_publish_year : 0,
            abstract: publisher ? `Published by ${publisher} (Open Library Catalog)` : undefined,
            publisher: publisher || undefined,
            sourceType,
            source: 'googlebooks' as const,
            url: doc.key ? `https://openlibrary.org${doc.key}` : undefined,
          };
        })
        .filter((item: AcademicPaper) => Boolean(item.title && item.id));
    } catch {
      return [];
    }
  }

  /**
   * گەڕانی تایبەتمەند بە کتێبی زانستی، تێزی دکتۆرا و نامەی ماستەر
   */
  async searchBooksAndTheses(query: string, limit = 8): Promise<AcademicPaper[]> {
    const normalizedQuery = this.normalizeQuery(query);
    if (!normalizedQuery) return [];
    const safeLimit = this.normalizeLimit(limit, 8);
    const cacheKey = `books_theses:${normalizedQuery}:${safeLimit}`;
    const cached = this.getCached(cacheKey);
    if (cached) return cached;

    const perProvider = Math.max(3, Math.ceil(safeLimit / 2));
    const [oaBt, crBt, gBooks, openLib] = await Promise.all([
      searchOpenAlexBooksAndTheses(normalizedQuery, perProvider, AcademicSearchService.USER_AGENT, AcademicSearchService.POLITE_MAILTO),
      searchCrossrefBooksAndTheses(normalizedQuery, perProvider, AcademicSearchService.USER_AGENT, AcademicSearchService.POLITE_MAILTO),
      this.searchGoogleBooks(normalizedQuery, Math.min(perProvider, 5)),
      this.searchOpenLibrary(normalizedQuery, Math.min(perProvider, 5)),
    ]);

    const ranked = mergeAndRankAcademicPapers([...oaBt, ...crBt, ...gBooks, ...openLib], normalizedQuery, safeLimit);
    this.setCached(cacheKey, ranked);
    return ranked;
  }

  /**
   * گەڕانی یەکگرتوو بەناو سەرجەم کەتەلۆگە جیهانییەکان بە پێشینەدان بە کتێب و تێز
   */
  async searchAll(query: string, limit = 10): Promise<AcademicPaper[]> {
    const normalizedQuery = this.normalizeQuery(query);
    if (!normalizedQuery) return [];
    const safeLimit = this.normalizeLimit(limit, 10);
    const subLimit = Math.max(3, Math.ceil(safeLimit / 2));
    const [openAlex, crossref, booksAndTheses] = await Promise.all([
      this.searchOpenAlex(normalizedQuery, subLimit),
      this.searchCrossRef(normalizedQuery, subLimit),
      this.searchBooksAndTheses(normalizedQuery, subLimit),
    ]);

    return mergeAndRankAcademicPapers([...booksAndTheses, ...openAlex, ...crossref], normalizedQuery, safeLimit);
  }

  private decodeAbstract(invertedIndex: Record<string, number[]>): string {
    const words: [string, number][] = [];
    for (const [word, positions] of Object.entries(invertedIndex)) {
      positions.forEach((pos) => words.push([word, pos]));
    }
    return words.sort((a, b) => a[1] - b[1]).map((w) => w[0]).join(' ');
  }

  private stableId(value: string): string {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  async checkApisHealth(): Promise<{
    crossref: { status: 'healthy' | 'degraded' | 'down'; latencyMs: number; error?: string };
    openalex: { status: 'healthy' | 'degraded' | 'down'; latencyMs: number; error?: string };
    googlebooks: { status: 'healthy' | 'degraded' | 'down'; latencyMs: number; error?: string };
    timestamp: string;
    allHealthy: boolean;
  }> {
    const checkOne = async (fn: () => Promise<any>): Promise<{ status: 'healthy' | 'degraded' | 'down'; latencyMs: number; error?: string }> => {
      const start = Date.now();
      try {
        await fn();
        const latencyMs = Date.now() - start;
        return { status: latencyMs > 3500 ? 'degraded' : 'healthy', latencyMs };
      } catch (err: any) {
        return { status: 'down', latencyMs: Date.now() - start, error: err?.message || 'Connection failed' };
      }
    };
    const healthHeaders = { 'User-Agent': AcademicSearchService.USER_AGENT };
    const mailto = encodeURIComponent(AcademicSearchService.POLITE_MAILTO);
    const probe = async (url: string, headers?: Record<string, string>) => {
      const res = await axios.get(url, { headers, timeout: 4500 });
      if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    };
    const [crossref, openalex, googlebooks] = await Promise.all([
      checkOne(() => probe(`${this.crossrefBaseUrl}?rows=1&mailto=${mailto}`, healthHeaders)),
      checkOne(() => probe(`${this.openAlexBaseUrl}?per-page=1&mailto=${mailto}`, healthHeaders)),
      checkOne(() => probe(`${this.googleBooksBaseUrl}?q=science&maxResults=1`)),
    ]);
    return {
      crossref,
      openalex,
      googlebooks,
      timestamp: new Date().toISOString(),
      allHealthy: crossref.status === 'healthy' && openalex.status === 'healthy' && googlebooks.status === 'healthy',
    };
  }
}

export const academicSearchService = new AcademicSearchService();


