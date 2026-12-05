import axios from 'axios';
import { searchEuropePmcFallback } from './academic-search-fallback.helper';

export interface AcademicPaper {
  id: string;
  title: string;
  doi?: string;
  isbn?: string;
  authors: string[];
  publicationYear: number;
  abstract?: string;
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
        .map((item: any) => ({
          id: item.id || item.doi || `openalex:${this.stableId(item.display_name || item.title || '')}`,
          title: String(item.display_name || item.title || '').trim(),
          doi: item.doi || undefined,
          authors: item.authorships?.map((a: any) => a.author?.display_name || '').filter(Boolean) || [],
          publicationYear: Number.isInteger(item.publication_year) ? item.publication_year : 0,
          abstract: item.abstract_inverted_index ? this.decodeAbstract(item.abstract_inverted_index) : undefined,
          source: 'openalex' as const,
          url: item.doi || (item.id ? (String(item.id).startsWith('http') ? item.id : `https://openalex.org/${item.id}`) : undefined),
        }))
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
        .map((item: any) => {
          const year =
            item.published?.['date-parts']?.[0]?.[0] ??
            item.issued?.['date-parts']?.[0]?.[0] ??
            item['published-print']?.['date-parts']?.[0]?.[0] ??
            item['published-online']?.['date-parts']?.[0]?.[0] ??
            item.created?.['date-parts']?.[0]?.[0];
          const cleanAbstract = typeof item.abstract === 'string'
            ? item.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320)
            : typeof item['container-title']?.[0] === 'string'
              ? `Published in ${item['container-title'][0]}${item.publisher ? ` (${item.publisher})` : ''}`
              : undefined;
          return {
            id: item.DOI || `crossref:${this.stableId(item.title?.[0] || '')}`,
            title: String(item.title?.[0] || '').trim(),
            doi: item.DOI,
            authors: item.author?.map((a: any) => `${a.given || ''} ${a.family || ''}`.trim()).filter(Boolean) || [],
            publicationYear: Number.isInteger(year) ? year : 0,
            abstract: cleanAbstract,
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
          source: 'googlebooks' as const,
          url: info.infoLink,
          abstract: info.description ? info.description.slice(0, 200) + '...' : undefined,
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
        headers: { 'User-Agent': 'Mam-Professor-Academic-Platform/1.0 (mailto:research@mam-library.org)' },
        timeout: 8000,
      });
      const docs = response.data?.docs;
      if (!Array.isArray(docs)) return [];
      return docs
        .map((doc: any) => {
          const isbn = Array.isArray(doc.isbn) ? String(doc.isbn[0] || '').trim() || undefined : undefined;
          const publisher = Array.isArray(doc.publisher) ? String(doc.publisher[0] || '').trim() : '';
          return {
            id: doc.key || isbn || `openlibrary:${this.stableId(doc.title || '')}`,
            title: String(doc.title || '').trim(),
            isbn,
            authors: Array.isArray(doc.author_name) ? doc.author_name.map((a: any) => String(a || '').trim()).filter(Boolean) : [],
            publicationYear: Number.isInteger(doc.first_publish_year) ? doc.first_publish_year : 0,
            abstract: publisher ? `Published by ${publisher} (Open Library Catalog)` : undefined,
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
   * گەڕانی یەکگرتوو بەناو سەرجەم کەتەلۆگە جیهانییەکان
   */
  async searchAll(query: string, limit = 6): Promise<AcademicPaper[]> {
    const normalizedQuery = this.normalizeQuery(query);
    if (!normalizedQuery) return [];
    const safeLimit = this.normalizeLimit(limit, 6);
    const subLimit = Math.max(2, Math.ceil(safeLimit / 3));
    const [openAlex, crossref, googleBooks] = await Promise.all([
      this.searchOpenAlex(normalizedQuery, subLimit),
      this.searchCrossRef(normalizedQuery, subLimit),
      this.searchGoogleBooks(normalizedQuery, subLimit),
    ]);

    const combined = [...openAlex, ...crossref, ...googleBooks]
      .filter(item => Boolean(item.title && item.id))
      .map(item => ({ ...item, title: item.title.trim() }));

    const seenIdentifiers = new Set<string>();
    const seenFallbackKeys = new Set<string>();
    const deduplicated = combined.filter(item => {
      const doi = item.doi ? this.normalizeDoi(item.doi) : '';
      const isbn = item.isbn ? this.normalizeIsbn(item.isbn) : '';
      const identifier = doi ? `doi:${doi}` : isbn ? `isbn:${isbn}` : '';
      const authors = item.authors.map(author => author.toLocaleLowerCase().trim()).filter(Boolean).join('|');
      const fallbackKey = `${item.title.toLocaleLowerCase().trim()}::${item.publicationYear || 'n.d.'}::${authors}`;

      if (identifier) {
        if (seenIdentifiers.has(identifier)) return false;
        seenIdentifiers.add(identifier);
        return true;
      }

      if (seenFallbackKeys.has(fallbackKey)) return false;
      seenFallbackKeys.add(fallbackKey);
      return true;
    });

    return deduplicated.slice(0, safeLimit);
  }

  /**
   * وەرگێڕانی Abstractی پێچەوانەکراو (Inverted Index) لە OpenAlexەوە بۆ دەقی ئاسایی
   */
  private decodeAbstract(invertedIndex: Record<string, number[]>): string {
    const words: [string, number][] = [];
    for (const [word, positions] of Object.entries(invertedIndex)) {
      positions.forEach((pos) => words.push([word, pos]));
    }
    return words
      .sort((a, b) => a[1] - b[1])
      .map((w) => w[0])
      .join(' ');
  }


  private normalizeDoi(value: string): string {
    let normalized = String(value).trim().toLocaleLowerCase();
    normalized = normalized.replace('https://doi.org/', '');
    normalized = normalized.replace('http://doi.org/', '');
    normalized = normalized.replace('https://dx.doi.org/', '');
    normalized = normalized.replace('http://dx.doi.org/', '');
    normalized = normalized.replace(/^doi:\s*/, '');
    return normalized;
  }

  private normalizeIsbn(value: string): string {
    return String(value).toLocaleLowerCase().replace(/[-\s]/g, '');
  }

  private stableId(value: string): string {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  /**
   * پشکنینی خۆکاری جێگیری، بەردەستبوون و وەڵامدانەوەی APIـە ئەکادیمییەکان
   */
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
        return {
          status: latencyMs > 3500 ? 'degraded' : 'healthy',
          latencyMs,
        };
      } catch (err: any) {
        return {
          status: 'down',
          latencyMs: Date.now() - start,
          error: err?.message || 'Connection failed',
        };
      }
    };

    const healthHeaders = { 'User-Agent': AcademicSearchService.USER_AGENT };
    const mailto = encodeURIComponent(AcademicSearchService.POLITE_MAILTO);
    const [crossref, openalex, googlebooks] = await Promise.all([
      checkOne(async () => {
        const res = await axios.get(`${this.crossrefBaseUrl}?rows=1&mailto=${mailto}`, {
          headers: healthHeaders,
          timeout: 4500,
        });
        if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
      }),
      checkOne(async () => {
        const res = await axios.get(`${this.openAlexBaseUrl}?per-page=1&mailto=${mailto}`, {
          headers: healthHeaders,
          timeout: 4500,
        });
        if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
      }),
      checkOne(async () => {
        const res = await axios.get(`${this.googleBooksBaseUrl}?q=science&maxResults=1`, { timeout: 4500 });
        if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
      }),
    ]);

    const allHealthy = crossref.status === 'healthy' && openalex.status === 'healthy' && googlebooks.status === 'healthy';

    return {
      crossref,
      openalex,
      googlebooks,
      timestamp: new Date().toISOString(),
      allHealthy,
    };
  }
}

export const academicSearchService = new AcademicSearchService();

