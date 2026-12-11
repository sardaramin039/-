import { Injectable } from '@angular/core';

export interface CredibleSourceRecord {
  id: string;
  title: string;
  authors: string[];
  year: string;
  venue: string;
  doi?: string;
  isbn?: string;
  url?: string;
  abstractSnippet?: string;
  fullTextExcerpt?: string;
  isOpenAccessFullText?: boolean;
  sourceType?: 'book' | 'dissertation' | 'thesis' | 'journal' | 'report';
  university?: string;
  relevanceScore?: number;
  provider: 'openalex' | 'crossref' | 'googlebooks' | 'kurdish_journal' | 'user_custom' | 'rag_library';
}

export interface ScholarlyGroundingBundle {
  sources: CredibleSourceRecord[];
  promptBlock: string;
}

export interface CitationEnforcementResult {
  finalText: string;
  lastFootnoteNum: number;
  sourcesLedger: string;
  /** @deprecated This formatter does not independently verify source identity or claim evidence. */
  verifiedSourcesCount: number;
  /** Number of distinct sources referenced by a resolvable citation token. */
  citedSourcesCount: number;
  /** Number of citation tokens retained because their IDs could not be resolved. */
  unresolvedCitationCount: number;
  /** Number of citation occurrences formatted into footnotes. */
  footnoteCount: number;
  quoteCount: number;
}

const KURDISH_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

const SUBJECT_EN_MAP: Record<string, string> = {
  'جوگرافیا': 'geography environment climate sustainability',
  'پزیشکی': 'medicine clinical health epidemiology treatment',
  'تەندروستی': 'public health clinical nursing medicine epidemiology',
  'یاسا': 'law constitutional jurisprudence political science',
  'ئابووری': 'economics management finance development policy',
  'کارگێڕی': 'management business administration leadership strategy',
  'مێژوو': 'history middle east kurdistan historiography archive',
  'زانستە پەتییەکان': 'physics chemistry biology empirical science',
  'ئەندازیاری': 'engineering technology computer science systems',
  'کۆمپیوتەر': 'computer science software artificial intelligence data',
  'ژیریی دەستکرد': 'artificial intelligence machine learning deep learning',
  'کۆمەڵناسی': 'sociology psychology social behavior culture',
  'دەروونناسی': 'psychology mental health cognitive behavioral',
  'پەروەردە': 'education pedagogy curriculum higher education',
  'فەلسەفە': 'philosophy epistemology ethics critical theory',
  'زمانەوانی': 'linguistics kurdish sorani syntax morphology discourse',
  'ئەدەب': 'literature literary criticism narrative poetics kurdish',
  'ئایینناسی': 'islamic studies theology comparative religion jurisprudence',
  'سیاسەت': 'political science governance international relations kurdistan',
  'میدیا': 'media journalism communication digital public sphere',
  'هونەر': 'art aesthetics visual culture heritage',
  'ژینگە': 'ecology environment climate change sustainability'
};

const KURDISH_TERM_EN_HINTS: Array<[RegExp, string]> = [
  [/گەشتنامە|سەفەرنامە/, 'travelogue travel writing historiography'],
  [/ژیریی?\s*دەستکرد|زیرەکیی?\s*دەستکرد/, 'artificial intelligence machine learning'],
  [/مێژوو|مێژوویی|ئەرشیف/, 'history historiography'],
  [/کورد|کوردستان|سۆرانی|کرمانجی/, 'kurdish kurdistan'],
  [/گوتار|دەسەڵات|ئایدۆلۆژیا/, 'discourse ideology power'],
  [/ناسنامە|کەلتوور|فەرهەنگ/, 'identity cultural studies'],
  [/کۆمەڵگە|کۆمەڵایەتی|کۆمەڵناسی/, 'sociology social transformation'],
  [/پەروەردە|فێرکردن|خوێندکار|قوتابخانە|زانکۆ/, 'education pedagogy curriculum'],
  [/زمان|ڕێزمان|مۆرفۆلۆژی|وشەسازی|سینتاکس/, 'linguistics grammar syntax morphology'],
  [/ئەدەب|ڕۆمان|شیعر|چیرۆک|گێڕانەوە/, 'literature narrative poetics'],
  [/ئابووری|دارایی|بازاڕ|گەشەپێدان/, 'economics finance sustainable development'],
  [/یاسا|دەستوور|مافی مرۆڤ|دادگا/, 'constitutional law human rights'],
  [/دەروون|دەروونی|خەمۆکی|دڵەڕاوکێ/, 'psychology mental health'],
  [/سیاسەت|حکومڕانی|دەوڵەت|دیموکراسی/, 'political science governance'],
  [/میدیا|ڕاگەیاندن|دیجیتاڵ|سۆشیال میدیا/, 'media journalism digital communication'],
  [/ئاین|ئیسلام|فقه|قورئان/, 'islamic studies theology'],
  [/ئافرەت|ژنان|جێندەر/, 'gender women studies'],
  [/ژینگە|کەشوهەوا|وزەی نوێبووەوە/, 'environment climate change energy'],
  [/تەندروستی|پزیشکی|نەخۆشی|چارەسەر/, 'public health medicine clinical'],
  [/فەلسەفە|ئەخلاق|مەعریفە/, 'philosophy epistemology ethics'],
  [/بەراورد|بەراوردکاری/, 'comparative analysis'],
  [/میرات|کەلەپوور|شوێنەوار/, 'cultural heritage archaeology']
];

@Injectable({ providedIn: 'root' })
export class ScholarlyGroundingService {
  toKurdishDigits(num: number | string): string {
    return String(num).replace(/\d/g, (d) => KURDISH_DIGITS[Number(d)] || d);
  }

  buildScholarlyQueries(projectTitle: string, partTitle: string, subject: string, subBranches: string[] = []): string[] {
    const cleanMain = (projectTitle || '').replace(/[^\u0600-\u06FFa-zA-Z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    const cleanPart = (partTitle || '').replace(/^بەشی\s+[^:]+:\s*/, '').replace(/[^\u0600-\u06FFa-zA-Z0-9\s-]/g, ' ').trim();
    const combinedRaw = `${projectTitle || ''} ${partTitle || ''} ${subject || ''} ${subBranches.join(' ')}`;
    const enTerms = combinedRaw.match(/[A-Za-z][A-Za-z0-9\-]{2,}/g) || [];
    const hintTokens: string[] = [];
    for (const [rx, enHint] of KURDISH_TERM_EN_HINTS) {
      if (rx.test(combinedRaw)) hintTokens.push(...enHint.split(/\s+/));
    }
    let mappedEn = '';
    for (const [kuKey, enVal] of Object.entries(SUBJECT_EN_MAP)) {
      if ((subject || '').includes(kuKey) || combinedRaw.includes(kuKey)) {
        mappedEn = enVal;
        break;
      }
    }
    const bilingualTerms = Array.from(new Set([...enTerms, ...hintTokens, ...(mappedEn ? mappedEn.split(/\s+/) : [])])).filter(Boolean);
    const queries: string[] = [];
    if (cleanMain) queries.push(cleanMain.slice(0, 140));
    if (bilingualTerms.length >= 2) queries.push(bilingualTerms.slice(0, 8).join(' '));
    else if (mappedEn) queries.push(`${mappedEn} ${cleanPart.slice(0, 40)}`.trim());
    if (cleanPart && cleanPart !== cleanMain && cleanPart.length >= 6) queries.push(cleanPart.slice(0, 120));
    const coreConcept = bilingualTerms.slice(0, 4).join(' ') || cleanMain.slice(0, 60);
    if (coreConcept) queries.push(`${coreConcept} book dissertation thesis`.trim().slice(0, 140));
    return Array.from(new Set(queries.filter((q) => q.length >= 2))).slice(0, 4);
  }

  parseCustomSources(rawText: string): CredibleSourceRecord[] {
    const lines = (rawText || '').split('\n').map((l) => l.replace(/^[-•*\d٠-٩]+[\.\)\-–]?\s*/, '').trim()).filter((l) => l.length >= 10);
    return lines.slice(0, 12).map((line, i) => {
      const yearMatch = line.match(/\b(1[89]\d{2}|20\d{2})\b/);
      const doiMatch = line.match(/\b(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)\b/i);
      const authorPart = yearMatch ? line.slice(0, yearMatch.index).replace(/[(\[,،:\-–]+$/, '').trim() : line.split(/[،,.]/)[0]?.trim() || 'توێژەر';
      return {
        id: `USR_${i + 1}`,
        title: line,
        authors: [authorPart || 'توێژەر'],
        year: yearMatch?.[1] || '٢٠٢٤',
        venue: 'سەرچاوەی تایبەتی توێژەر',
        doi: doiMatch?.[1],
        provider: 'user_custom' as const
      };
    });
  }

  async fetchCredibleSources(opts: {
    projectTitle: string;
    partTitle: string;
    subject: string;
    subBranches?: string[];
    customSourcesMode?: boolean;
    customSourcesText?: string;
  }): Promise<ScholarlyGroundingBundle> {
    const customList = opts.customSourcesMode && opts.customSourcesText?.trim()
      ? this.parseCustomSources(opts.customSourcesText)
      : [];

    if (opts.customSourcesMode && customList.length > 0) {
      return { sources: customList, promptBlock: this.formatSourcesForPrompt(customList) };
    }

    const queries = this.buildScholarlyQueries(opts.projectTitle, opts.partTitle, opts.subject, opts.subBranches);
    const collected: CredibleSourceRecord[] = [];
    const seen = new Set<string>();

    const inferType = (raw: any, provider: CredibleSourceRecord['provider']): CredibleSourceRecord['sourceType'] => {
      const explicit = raw?.sourceType;
      if (explicit === 'book' || explicit === 'dissertation' || explicit === 'thesis' || explicit === 'journal' || explicit === 'report') return explicit;
      const text = `${raw?.title || ''} ${raw?.journalName || raw?.publisher || ''} ${raw?.abstract || ''}`.toLowerCase();
      if (/dissertation|doctoral|تێزی دکتۆرا|أطروحة دكتوراه/i.test(text)) return 'dissertation';
      if (/thesis|master|نامەی ماستەر|رسالة ماجستير/i.test(text)) return 'thesis';
      if (raw?.isbn || provider === 'googlebooks' || /\b(?:book|monograph|handbook|press)\b|کتێب/i.test(text)) return 'book';
      return 'journal';
    };

    const queryTokens = Array.from(new Set(
      `${opts.projectTitle} ${opts.partTitle} ${opts.subject} ${(opts.subBranches || []).join(' ')}`
        .toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((t) => t.length >= 3)
    ));
    const computePriorityScore = (src: Omit<CredibleSourceRecord, 'id'>): number => {
      const hay = `${src.title} ${src.venue} ${src.university || ''} ${src.abstractSnippet || ''}`.toLowerCase();
      let score = src.sourceType === 'dissertation' ? 24 : src.sourceType === 'thesis' ? 22 : src.sourceType === 'book' ? 20 : src.provider === 'kurdish_journal' ? 16 : 10;
      for (const tok of queryTokens) {
        if (src.title.toLowerCase().includes(tok)) score += 10;
        else if (hay.includes(tok)) score += 4;
      }
      if (src.abstractSnippet && src.abstractSnippet.length >= 40) score += 8;
      if (src.doi || src.isbn) score += 6;
      if (src.year !== 'n.d.') score += 3;
      return score;
    };

    const pushPaper = (raw: any, fallbackProvider: CredibleSourceRecord['provider']) => {
      const title = String(raw?.title || '').trim();
      if (title.length < 6) return;
      const doi = typeof raw?.doi === 'string' ? raw.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim() : undefined;
      const isbn = typeof raw?.isbn === 'string' ? raw.isbn.trim() : undefined;
      const dedupeKey = (doi || isbn || title.toLowerCase().slice(0, 90));
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      const authors = Array.isArray(raw?.authors) && raw.authors.length
        ? raw.authors.map((a: any) => String(a || '').trim()).filter(Boolean).slice(0, 4)
        : ['Scholarly Author'];
      const yearNum = Number(raw?.publicationYear);
      const year = Number.isFinite(yearNum) && yearNum >= 1800 && yearNum <= 2100 ? String(yearNum) : 'n.d.';
      const provider = (raw?.source || fallbackProvider) as CredibleSourceRecord['provider'];
      const university = typeof raw?.university === 'string' && raw.university.trim() ? raw.university.trim() : undefined;
      const publisher = typeof raw?.publisher === 'string' && raw.publisher.trim() ? raw.publisher.trim() : '';
      const sourceType = inferType(raw, provider);
      const customVenue = typeof raw?.journalName === 'string' && raw.journalName.trim()
        ? `${raw.journalName.trim()}${university ? ` (${university})` : ''}`
        : publisher || university || '';
      const fallbackVenue = sourceType === 'dissertation'
        ? `Doctoral Dissertation${university ? ` — ${university}` : ''}`
        : sourceType === 'thesis'
          ? `Master's Thesis${university ? ` — ${university}` : ''}`
          : sourceType === 'book' || provider === 'googlebooks'
            ? 'Published Academic Book'
            : provider === 'openalex'
              ? 'OpenAlex Peer-Reviewed Registry'
              : 'Crossref Peer-Reviewed Registry';
      const draft: CredibleSourceRecord = {
        id: `SRC_${collected.length + 1}`,
        title,
        authors,
        year,
        venue: customVenue || fallbackVenue,
        doi,
        isbn,
        url: typeof raw?.url === 'string' ? raw.url : doi ? `https://doi.org/${doi}` : undefined,
        abstractSnippet: typeof raw?.abstract === 'string' ? raw.abstract.slice(0, 550).trim() : undefined,
        sourceType,
        university,
        provider
      };
      draft.relevanceScore = typeof raw?.relevanceScore === 'number' ? raw.relevanceScore : computePriorityScore(draft);
      collected.push(draft);
    };

    try {
      await Promise.all(
        queries.map(async (q) => {
          type SearchPayload = { results?: unknown[] } | null;
          const fetchSearchJson = (url: string): Promise<SearchPayload> =>
            fetch(url)
              .then((r): Promise<SearchPayload> => (r.ok ? (r.json() as Promise<SearchPayload>) : Promise.resolve(null)))
              .catch((): null => null);
          const [kuRes, btRes, schRes, booksRes] = await Promise.all([
            fetchSearchJson(`/api/scholarly/kurdish-journals?q=${encodeURIComponent(q)}&limit=6`),
            fetchSearchJson(`/api/scholarly/books-theses?q=${encodeURIComponent(q)}&limit=8`),
            fetchSearchJson(`/api/scholarly/search?q=${encodeURIComponent(q)}&limit=8`),
            fetchSearchJson(`/api/scholarly/google-books?q=${encodeURIComponent(q)}&limit=5`)
          ]);
          for (const item of Array.isArray(btRes?.results) ? btRes.results : []) pushPaper(item, 'openalex');
          for (const item of Array.isArray(kuRes?.results) ? kuRes.results : []) pushPaper(item, 'kurdish_journal');
          for (const item of Array.isArray(schRes?.results) ? schRes.results : []) pushPaper(item, 'openalex');
          for (const item of Array.isArray(booksRes?.results) ? booksRes.results : []) pushPaper(item, 'googlebooks');
        })
      );
    } catch {}

    const rankedCollected = [...collected]
      .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
      .slice(0, 14)
      .map((s, idx) => ({ ...s, id: `SRC_${idx + 1}` }));
    const finalSources = [...customList, ...rankedCollected].slice(0, 14);
    await this.attachOpenAccessFullTextExcerpts(finalSources, `${opts.projectTitle} ${opts.partTitle} ${(opts.subBranches || []).join(' ')}`);
    return { sources: finalSources, promptBlock: this.formatSourcesForPrompt(finalSources) };
  }

  private async attachOpenAccessFullTextExcerpts(sources: CredibleSourceRecord[], topic: string): Promise<void> {
    const candidates = sources.filter((s) => s.provider !== 'user_custom' && (s.doi || s.url)).slice(0, 8);
    if (!candidates.length || typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/scholarly/enrich-excerpts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.slice(0, 480) || 'academic research',
          sources: candidates.map((s) => ({
            id: s.id,
            title: s.title,
            doi: s.doi,
            url: s.url,
            provider: s.provider
          }))
        }),
        signal: AbortSignal.timeout(7000)
      });
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        enriched?: Array<{ id?: string; excerpt?: string; evidenceUrl?: string; isOpenAccessFullText?: boolean }>;
      } | null;
      if (!Array.isArray(data?.enriched)) return;
      const byId = new Map(sources.map((s) => [s.id, s]));
      for (const item of data.enriched) {
        const target = item.id ? byId.get(item.id) : undefined;
        if (target && item.isOpenAccessFullText && item.excerpt) {
          target.fullTextExcerpt = item.excerpt;
          target.isOpenAccessFullText = true;
          if (item.evidenceUrl && !target.url) target.url = item.evidenceUrl;
        }
      }
    } catch {
      // Non-blocking enrichment; falls back cleanly to verified metadata & abstract snippets.
    }
  }

  formatSourcesForPrompt(sources: CredibleSourceRecord[]): string {
    if (!sources.length) return '';
    return sources
      .map((s) => {
        const kindTag = s.sourceType === 'dissertation'
          ? '[تێزی دکتۆرا]'
          : s.sourceType === 'thesis'
            ? '[نامەی ماستەر]'
            : s.sourceType === 'book' || s.provider === 'googlebooks'
              ? '[کتێبی ئەکادیمی]'
              : '[گۆڤاری زانستی]';
        const meta = `${kindTag} ${s.authors.join(', ')} (${s.year}). "${s.title}". ${s.venue}${s.doi ? `. DOI: ${s.doi}` : ''}${s.isbn ? `. ISBN: ${s.isbn}` : ''}`;
        const evidenceNote = s.fullTextExcerpt
          ? `\n   بڕگەی دەقی تەواوی کراوە [OA Full-Text] (دەقی وەرگیراو بخە ناو کەوانە و کۆدەکە ڕاستەوخۆ دوای کەوانە دابنێ وەک (دەق)[${s.id}]): (${s.fullTextExcerpt})`
          : s.abstractSnippet
            ? `\n   کورتەی بەڵگە (دەقی وەرگیراو بخە ناو کەوانە و کۆدەکە ڕاستەوخۆ دوای کەوانە دابنێ وەک (دەق)[${s.id}]): (${s.abstractSnippet})`
            : '';
        return `[${s.id}] ${meta}${evidenceNote}`;
      })
      .join('\n');
  }

  formatCitationLine(src: CredibleSourceRecord, citationStyle: string): string {
    const authors = src.authors.join('، ');
    const doiOrIsbn = src.doi ? ` DOI: ${src.doi}` : src.isbn ? ` ISBN: ${src.isbn}` : '';
    const style = (citationStyle || '').toLowerCase();
    if (style.includes('apa') || style.includes('harvard')) {
      return `${authors} (${src.year}). ${src.title}. ${src.venue}.${doiOrIsbn}`.trim();
    }
    if (style.includes('mla')) {
      return `${authors}. «${src.title}». ${src.venue}, ${src.year}.${doiOrIsbn}`.trim();
    }
    if (style.includes('ieee')) {
      return `${authors}, «${src.title}», ${src.venue}, ${src.year}.${doiOrIsbn}`.trim();
    }
    return `${authors} (${src.year})، «${src.title}»، ${src.venue}.${doiOrIsbn}`.trim();
  }

  normalizeAcademicQuotes(text: string): { text: string; quoteCount: number } {
    const citePattern = '(?:\\{\\{CITE:[^}]+\\}\\}|\\[(?:SRC_\\d+|USR_\\d+|[٠-٩\\d]+)\\])';
    let out = (text || '')
      .replace(new RegExp(`[«"“]([^»"”\\n]{8,600})[»"”]\\s*(${citePattern})`, 'gi'), '($1)$2')
      .replace(new RegExp(`\\(([^()\\n]{8,600})\\)\\s+(${citePattern})`, 'gi'), '($1)$2')
      .replace(/\(([^()\n]{6,600})\)\s*(?:\[([0-9٠-٩]{1,3})\]|([٠-٩]{1,3})(?=[\s.,،؛:!؟«»\n]|$))/g, (_m, q, brNum, bareNum) => {
        const num = this.toKurdishDigits(brNum || bareNum || '');
        return `(${q})${num}`;
      })
      .replace(/“([^”\n]{12,450})”/g, '«$1»')
      .replace(/(^|[\s:،(])"([^"\n=<>]{14,450})"(?=[\s.,،؛:!؟)\]\n]|$)/gm, '$1«$2»');
    const parenthesizedTokenQuotes = (out.match(new RegExp(`\\([^()\\n]{6,600}\\)${citePattern}`, 'gi')) || []).length;
    const parenthesizedBareQuotes = (out.match(/\([^()\n]{6,600}\)[0-9٠-٩]{1,3}(?=[\s.,،؛:!؟«»\n]|$)/g) || []).length;
    const guillemetQuotes = (out.match(/«[^»\n]{6,500}»/g) || []).length;
    return { text: out, quoteCount: parenthesizedTokenQuotes + parenthesizedBareQuotes + guillemetQuotes };
  }

  enforceAcademicCitationsAndQuotes(
    rawText: string,
    credibleSources: CredibleSourceRecord[],
    startFootnoteNum: number,
    citationStyle: string
  ): CitationEnforcementResult {
    const { text: quotedText, quoteCount } = this.normalizeAcademicQuotes(rawText);
    const byId = new Map(
      credibleSources
        .filter((source) => typeof source.id === 'string' && source.id.trim().length > 0)
        .map((source) => [source.id.trim().toLowerCase(), source])
    );
    const citedOrder: CredibleSourceRecord[] = [];
    const seenIds = new Set<string>();
    const citationOccurrences: Array<{ num: number; src: CredibleSourceRecord }> = [];
    const initialFootnoteNum = Number.isFinite(startFootnoteNum)
      ? Math.max(0, Math.floor(startFootnoteNum))
      : 0;
    let fnCounter = initialFootnoteNum;
    let unresolvedCitationCount = 0;

    // Resolve only exact source IDs. Never substitute an unrelated source by array position.
    let text = quotedText.replace(/(\)\s*)?(?:\{\{CITE:([^}]+)\}\}|\[(SRC_\d+|USR_\d+)\])/gi, (marker, closingParenSpace, g1, g2) => {
      const id = String(g1 || g2 || '').trim().toLowerCase();
      const src = byId.get(id);
      if (!src) {
        unresolvedCitationCount += 1;
        return marker;
      }

      fnCounter += 1;
      citationOccurrences.push({ num: fnCounter, src });
      const sourceKey = src.id.trim().toLowerCase();
      if (!seenIds.has(sourceKey)) {
        seenIds.add(sourceKey);
        citedOrder.push(src);
      }
      const kuNum = this.toKurdishDigits(fnCounter);
      return closingParenSpace ? `)${kuNum}` : `[${kuNum}]`;
    });

    // Search results are candidates, not citations. A source enters the ledger only
    // when the manuscript contains a resolvable citation token for that exact ID.
    const activeSources = citedOrder;
    const hasBibHeader = /(?:^|\n)\s*(?:#+\s*|\*\*)?(?:لیستی سەرچاوە|سەرچاوە بەکارهاتووەکان|References|Bibliography)/i.test(text);
    const appendixBlocks: string[] = [];

    if (citationOccurrences.length > 0) {
      const footnoteItems = citationOccurrences.map(
        (item) => `[${this.toKurdishDigits(item.num)}] ${this.formatCitationLine(item.src, citationStyle)}`
      );
      appendixBlocks.push(`### پەراوێزەکانی ئەم بەشە (ئاماژە ناسراوەکان)\n${footnoteItems.join('\n')}`);
    }

    if (activeSources.length > 0 && !hasBibHeader) {
      const bibliographyItems = activeSources.map(
        (src, index) => `${this.toKurdishDigits(index + 1)}. ${this.formatCitationLine(src, citationStyle)}`
      );
      appendixBlocks.push(`### لیستی سەرچاوە بەکارهاتووەکان (${citationStyle})\n${bibliographyItems.join('\n')}`);
    }

    if (appendixBlocks.length > 0) {
      text = `${text.trim()}\n\n---\n${appendixBlocks.join('\n\n')}`;
    }

    const sourcesLedger = activeSources
      .map((src) => this.formatCitationLine(src, citationStyle))
      .join('\n');

    return {
      finalText: text,
      lastFootnoteNum: fnCounter,
      sourcesLedger,
      // This stage formats citation references; it does not verify publisher records,
      // DOI resolution, source authenticity, or claim-to-evidence entailment.
      verifiedSourcesCount: 0,
      citedSourcesCount: activeSources.length,
      unresolvedCitationCount,
      footnoteCount: citationOccurrences.length,
      quoteCount
    };
  }
}
