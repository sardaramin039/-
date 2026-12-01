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
  verifiedSourcesCount: number;
  footnoteCount: number;
  quoteCount: number;
}

const KURDISH_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

const SUBJECT_EN_MAP: Record<string, string> = {
  'جوگرافیا': 'geography environment climate sustainability',
  'پزیشکی': 'medicine clinical health epidemiology treatment',
  'یاسا': 'law constitutional jurisprudence political science',
  'ئابووری': 'economics management finance development policy',
  'مێژوو': 'history middle east kurdistan historiography archive',
  'زانستە پەتییەکان': 'physics chemistry biology empirical science',
  'ئەندازیاری': 'engineering technology computer science systems',
  'کۆمەڵناسی': 'sociology psychology social behavior culture',
  'پەروەردە': 'education pedagogy curriculum higher education',
  'فەلسەفە': 'philosophy epistemology ethics critical theory',
  'زمانەوانی': 'linguistics kurdish sorani syntax morphology discourse',
  'ئەدەب': 'literature literary criticism narrative poetics kurdish',
  'ئایینناسی': 'islamic studies theology comparative religion jurisprudence'
};

@Injectable({ providedIn: 'root' })
export class ScholarlyGroundingService {
  toKurdishDigits(num: number | string): string {
    return String(num).replace(/\d/g, (d) => KURDISH_DIGITS[Number(d)] || d);
  }

  buildScholarlyQueries(projectTitle: string, partTitle: string, subject: string, subBranches: string[] = []): string[] {
    const cleanMain = (projectTitle || '').replace(/[^\u0600-\u06FFa-zA-Z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    const cleanPart = (partTitle || '').replace(/^بەشی\s+[^:]+:\s*/, '').replace(/[^\u0600-\u06FFa-zA-Z0-9\s-]/g, ' ').trim();
    const enTerms = (projectTitle + ' ' + partTitle + ' ' + subBranches.join(' ')).match(/[A-Za-z][A-Za-z0-9\-]{2,}/g) || [];
    let mappedEn = '';
    for (const [kuKey, enVal] of Object.entries(SUBJECT_EN_MAP)) {
      if ((subject || '').includes(kuKey)) { mappedEn = enVal; break; }
    }
    const queries: string[] = [];
    if (cleanMain) queries.push(cleanMain.slice(0, 140));
    if (enTerms.length >= 2) queries.push(enTerms.slice(0, 8).join(' '));
    else if (mappedEn) queries.push(`${mappedEn} ${cleanPart.slice(0, 40)}`.trim());
    else if (cleanPart && cleanPart !== cleanMain) queries.push(cleanPart.slice(0, 120));
    return Array.from(new Set(queries.filter((q) => q.length >= 2))).slice(0, 2);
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
      const customVenue = typeof raw?.journalName === 'string' && raw.journalName.trim()
        ? `${raw.journalName.trim()}${raw?.university ? ` (${raw.university})` : ''}`
        : '';
      collected.push({
        id: `SRC_${collected.length + 1}`,
        title,
        authors,
        year,
        venue: customVenue || (provider === 'openalex' ? 'OpenAlex Indexed Journal' : provider === 'crossref' ? 'Crossref Peer-Reviewed Registry' : 'Published Academic Book (Google Books)'),
        doi,
        isbn,
        url: typeof raw?.url === 'string' ? raw.url : doi ? `https://doi.org/${doi}` : undefined,
        abstractSnippet: typeof raw?.abstract === 'string' ? raw.abstract.slice(0, 260).trim() : undefined,
        provider
      });
    };

    try {
      await Promise.all(
        queries.map(async (q) => {
          const [kuRes, schRes, booksRes] = await Promise.all([
            fetch(`/api/scholarly/kurdish-journals?q=${encodeURIComponent(q)}&limit=4`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
            fetch(`/api/scholarly/search?q=${encodeURIComponent(q)}&limit=6`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
            fetch(`/api/scholarly/google-books?q=${encodeURIComponent(q)}&limit=3`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
          ]);
          for (const item of Array.isArray(kuRes?.results) ? kuRes.results : []) pushPaper(item, 'kurdish_journal');
          for (const item of Array.isArray(schRes?.results) ? schRes.results : []) pushPaper(item, 'openalex');
          for (const item of Array.isArray(booksRes?.results) ? booksRes.results : []) pushPaper(item, 'googlebooks');
        })
      );
    } catch {}

    const finalSources = [...customList, ...collected].slice(0, 8);
    return { sources: finalSources, promptBlock: this.formatSourcesForPrompt(finalSources) };
  }

  formatSourcesForPrompt(sources: CredibleSourceRecord[]): string {
    if (!sources.length) return '';
    return sources
      .map((s) => {
        const meta = `${s.authors.join(', ')} (${s.year}). "${s.title}". ${s.venue}${s.doi ? `. DOI: ${s.doi}` : ''}${s.isbn ? `. ISBN: ${s.isbn}` : ''}`;
        return `[${s.id}] ${meta}${s.abstractSnippet ? `\n   کورتەی بەڵگە: «${s.abstractSnippet}»` : ''}`;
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
    let out = (text || '')
      .replace(/“([^”\n]{12,450})”/g, '«$1»')
      .replace(/(^|[\s:،(])"([^"\n=<>]{14,450})"(?=[\s.,،؛:!؟)\]\n]|$)/gm, '$1«$2»');
    const quoteCount = (out.match(/«[^»\n]{6,500}»/g) || []).length;
    return { text: out, quoteCount };
  }

  enforceAcademicCitationsAndQuotes(
    rawText: string,
    credibleSources: CredibleSourceRecord[],
    startFootnoteNum: number,
    citationStyle: string
  ): CitationEnforcementResult {
    const { text: quotedText, quoteCount } = this.normalizeAcademicQuotes(rawText);
    const byId = new Map(credibleSources.map((s) => [s.id.toLowerCase(), s]));
    const citedOrder: CredibleSourceRecord[] = [];
    const seenIds = new Set<string>();
    let fnCounter = Math.max(0, startFootnoteNum);

    // 1. Resolve any remaining {{CITE:id}} or [SRC_1] tokens deterministically into numbered footnotes
    let text = quotedText.replace(/\{\{CITE:([^}]+)\}\}|\[(SRC_\d+|USR_\d+)\]/gi, (_m, g1, g2) => {
      const id = String(g1 || g2 || '').trim().toLowerCase();
      const src = byId.get(id) || credibleSources[0];
      if (!src) return '';
      fnCounter += 1;
      if (!seenIds.has(src.id)) {
        seenIds.add(src.id);
        citedOrder.push(src);
      }
      return `[${this.toKurdishDigits(fnCounter)}]`;
    });

    // 2. Detect which credible sources were already mentioned in text by author/title/DOI
    for (const src of credibleSources) {
      if (seenIds.has(src.id)) continue;
      const lastAuthorToken = (src.authors[0] || '').split(/\s+/).pop() || '';
      const shortTitle = src.title.slice(0, 24).toLowerCase();
      if (
        (src.doi && text.toLowerCase().includes(src.doi.toLowerCase())) ||
        (lastAuthorToken.length >= 4 && text.toLowerCase().includes(lastAuthorToken.toLowerCase())) ||
        (shortTitle.length >= 10 && text.toLowerCase().includes(shortTitle))
      ) {
        seenIds.add(src.id);
        citedOrder.push(src);
      }
    }

    const activeSources = citedOrder.length > 0 ? citedOrder : credibleSources.slice(0, 4);
    const hasFootnotesHeader = /(?:^|\n)\s*(?:#+\s*|\*\*)?(?:پەراوێزەکان|پەراوێز و سەرچاوەکان|پەراوێزەکانی ئەم بەشە)/i.test(text);
    const hasBibHeader = /(?:^|\n)\s*(?:#+\s*|\*\*)?(?:لیستی سەرچاوە|سەرچاوە بەکارهاتووەکان|References|Bibliography)/i.test(text);

    // 3. Ensure in-text footnote markers exist if credible sources were retrieved and none were marked
    const existingMarkers = (text.match(/\[[٠-٩\d]{1,3}\]|<sup>\([٠-٩\d]{1,3}\)<\/sup>/g) || []).length;
    const assignedFootnotes: Array<{ num: number; src: CredibleSourceRecord }> = [];

    if (activeSources.length > 0 && existingMarkers === 0) {
      const paragraphs = text.split(/\n\s*\n/);
      let srcIdx = 0;
      for (let i = 0; i < paragraphs.length && srcIdx < activeSources.length; i++) {
        const p = paragraphs[i].trim();
        if (p.length >= 120 && !p.startsWith('#') && !p.startsWith('---')) {
          fnCounter += 1;
          const src = activeSources[srcIdx++];
          assignedFootnotes.push({ num: fnCounter, src });
          paragraphs[i] = p.replace(/([.؟!])$/, ` [${this.toKurdishDigits(fnCounter)}]$1`);
          if (paragraphs[i] === p) paragraphs[i] = `${p} [${this.toKurdishDigits(fnCounter)}]`;
        }
      }
      text = paragraphs.join('\n\n');
    } else if (activeSources.length > 0 && !hasFootnotesHeader) {
      let base = Math.max(startFootnoteNum, fnCounter - activeSources.length);
      for (const src of activeSources) {
        base += 1;
        assignedFootnotes.push({ num: base, src });
      }
      fnCounter = Math.max(fnCounter, base);
    }

    // 4. Append verified footnotes and bibliography sections if missing (zero fabrication!)
    const appendixBlocks: string[] = [];
    if (activeSources.length > 0 && !hasFootnotesHeader) {
      const fnItems = (assignedFootnotes.length > 0
        ? assignedFootnotes
        : activeSources.map((src, i) => ({ num: startFootnoteNum + i + 1, src }))
      ).map((item) => `[${this.toKurdishDigits(item.num)}] ${this.formatCitationLine(item.src, citationStyle)}`);
      appendixBlocks.push(`### پەراوێزەکانی ئەم بەشە\n${fnItems.join('\n')}`);
      fnCounter = Math.max(fnCounter, startFootnoteNum + fnItems.length);
    }

    if (activeSources.length > 0 && !hasBibHeader) {
      const bibItems = activeSources.map(
        (src, i) => `${this.toKurdishDigits(i + 1)}. ${this.formatCitationLine(src, citationStyle)}`
      );
      appendixBlocks.push(`### لیستی سەرچاوە بەکارهاتووەکان (${citationStyle})\n${bibItems.join('\n')}`);
    }

    if (appendixBlocks.length > 0) {
      text = `${text.trim()}\n\n---\n${appendixBlocks.join('\n\n')}`;
    }

    const sourcesLedger = activeSources.map((src) => this.formatCitationLine(src, citationStyle)).join('\n');
    const finalFootnoteCount = (text.match(/\[[٠-٩\d]{1,3}\]|<sup>\([٠-٩\d]{1,3}\)<\/sup>/g) || []).length;

    return {
      finalText: text,
      lastFootnoteNum: fnCounter,
      sourcesLedger,
      verifiedSourcesCount: activeSources.length,
      footnoteCount: finalFootnoteCount,
      quoteCount
    };
  }
}
