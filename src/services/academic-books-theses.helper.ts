import axios from 'axios';
import type { AcademicPaper } from './academic-search.service';

export type AcademicWorkType = 'book' | 'dissertation' | 'thesis' | 'journal' | 'report';

const THESIS_RX = /\b(?:master['’]?s?\s+thesis|m\.?a\.?\s+thesis|m\.?sc\.?\s+thesis|dissertation|thesis)\b|نامەی\s+ماستەر|رسالة\s+ماجستير/i;
const PHD_RX = /\b(?:ph\.?d\.?\s*(?:dissertation|thesis)|doctoral\s*(?:dissertation|thesis)|dissertation)\b|تێزی\s+دکتۆرا|أطروحة\s+دكتوراه/i;
const BOOK_RX = /\b(?:monograph|edited-book|book-chapter|book|handbook|encyclopedia)\b|کتێب/i;

export function classifyAcademicWorkType(raw: {
  type?: string;
  title?: string;
  venue?: string;
  abstract?: string;
  isbn?: string;
}): AcademicWorkType {
  const typeLower = (raw.type || '').toLowerCase();
  const text = `${raw.type || ''} ${raw.title || ''} ${raw.venue || ''} ${raw.abstract || ''}`;
  if (typeLower.includes('dissertation') || PHD_RX.test(text)) return 'dissertation';
  if (THESIS_RX.test(text)) return 'thesis';
  if (raw.isbn || BOOK_RX.test(typeLower) || /\b(?:university press|oxford|cambridge|routledge|springer|sage|palgrave|brill)\b/i.test(raw.venue || '')) {
    return 'book';
  }
  if (typeLower.includes('report')) return 'report';
  return 'journal';
}

export function scoreAcademicPaperRelevance(paper: AcademicPaper, query: string): number {
  const qTokens = Array.from(
    new Set(
      (query || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 3)
    )
  );
  const titleLower = (paper.title || '').toLowerCase();
  const bodyLower = `${titleLower} ${(paper.abstract || '').toLowerCase()} ${(paper.publisher || '').toLowerCase()} ${(paper.university || '').toLowerCase()}`;

  let score = 0;
  for (const tok of qTokens) {
    if (titleLower.includes(tok)) score += 14;
    else if (bodyLower.includes(tok)) score += 5;
  }

  if (paper.sourceType === 'dissertation' || paper.sourceType === 'thesis') score += 18;
  else if (paper.sourceType === 'book') score += 16;
  else if (paper.source === 'kurdisharchive') score += 14;
  else score += 8;

  if (paper.abstract && paper.abstract.length >= 40) score += 8;
  if (paper.doi || paper.isbn) score += 6;
  if (paper.authors.length > 0 && paper.publicationYear >= 1980) score += 4;
  return score;
}

function decodeInvertedAbstract(invertedIndex: Record<string, number[]> | undefined): string | undefined {
  if (!invertedIndex || typeof invertedIndex !== 'object') return undefined;
  const words: [string, number][] = [];
  for (const [word, positions] of Object.entries(invertedIndex)) {
    if (Array.isArray(positions)) {
      for (const pos of positions) words.push([word, pos]);
    }
  }
  if (!words.length) return undefined;
  return words.sort((a, b) => a[1] - b[1]).map((w) => w[0]).join(' ').slice(0, 520);
}

export async function searchOpenAlexBooksAndTheses(
  query: string,
  limit: number,
  userAgent: string,
  politeMailto: string
): Promise<AcademicPaper[]> {
  try {
    const apiKey = process.env['OPENALEX_API_KEY']?.trim();
    const base = `https://api.openalex.org/works?mailto=${encodeURIComponent(politeMailto)}${apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : ''}`;
    const res = await axios.get(base, {
      params: {
        search: query,
        filter: 'type:dissertation|book|monograph|book-chapter',
        'per-page': Math.max(2, Math.min(15, limit))
      },
      headers: { 'User-Agent': userAgent },
      timeout: 7000
    });
    const results = Array.isArray(res.data?.results) ? res.data.results : [];
    return results
      .map((item: any): AcademicPaper | null => {
        const title = String(item?.display_name || item?.title || '').trim();
        if (!title) return null;
        const venue = String(item?.primary_location?.source?.display_name || item?.host_venue?.display_name || '').trim();
        const institution = String(item?.authorships?.[0]?.institutions?.[0]?.display_name || '').trim();
        const abstract = decodeInvertedAbstract(item?.abstract_inverted_index);
        const sourceType = classifyAcademicWorkType({ type: item?.type, title, venue: `${venue} ${institution}`, abstract });
        return {
          id: String(item?.id || item?.doi || `oa_bt_${title.slice(0, 24)}`),
          title,
          doi: item?.doi || undefined,
          authors: (item?.authorships || []).map((a: any) => a?.author?.display_name || '').filter(Boolean).slice(0, 4),
          publicationYear: Number.isInteger(item?.publication_year) ? item.publication_year : 0,
          abstract: abstract || (institution ? `Academic ${sourceType} — ${institution}` : venue || undefined),
          publisher: venue || undefined,
          university: institution || undefined,
          sourceType,
          source: 'openalex',
          url: item?.doi || item?.primary_location?.landing_page_url || item?.id || undefined
        };
      })
      .filter((p: AcademicPaper | null): p is AcademicPaper => Boolean(p));
  } catch {
    return [];
  }
}

export async function searchCrossrefBooksAndTheses(
  query: string,
  limit: number,
  userAgent: string,
  politeMailto: string
): Promise<AcademicPaper[]> {
  try {
    const res = await axios.get(`https://api.crossref.org/works?mailto=${encodeURIComponent(politeMailto)}`, {
      params: {
        query,
        filter: 'type:dissertation,type:book,type:monograph',
        rows: Math.max(2, Math.min(15, limit))
      },
      headers: { 'User-Agent': userAgent },
      timeout: 7000
    });
    const items = Array.isArray(res.data?.message?.items) ? res.data.message.items : [];
    return items
      .map((item: any): AcademicPaper | null => {
        const title = String(item?.title?.[0] || '').trim();
        if (!title) return null;
        const year =
          item?.published?.['date-parts']?.[0]?.[0] ??
          item?.issued?.['date-parts']?.[0]?.[0] ??
          item?.created?.['date-parts']?.[0]?.[0] ??
          0;
        const university = String(item?.institution?.[0]?.name || '').trim();
        const publisher = String(item?.publisher || item?.['container-title']?.[0] || '').trim();
        const isbn = Array.isArray(item?.ISBN) ? String(item.ISBN[0] || '').trim() || undefined : undefined;
        const cleanAbstract = typeof item?.abstract === 'string'
          ? item.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 420)
          : university
            ? `Dissertation / Thesis — ${university}`
            : publisher
              ? `Published by ${publisher}`
              : undefined;
        const sourceType = classifyAcademicWorkType({ type: item?.type, title, venue: `${publisher} ${university}`, abstract: cleanAbstract, isbn });
        return {
          id: item?.DOI || `cr_bt_${title.slice(0, 24)}`,
          title,
          doi: item?.DOI,
          isbn,
          authors: (item?.author || []).map((a: any) => `${a.given || ''} ${a.family || ''}`.trim()).filter(Boolean).slice(0, 4),
          publicationYear: Number.isInteger(year) ? year : 0,
          abstract: cleanAbstract,
          publisher: publisher || undefined,
          university: university || undefined,
          sourceType,
          source: 'crossref',
          url: item?.URL || (item?.DOI ? `https://doi.org/${item.DOI}` : undefined)
        };
      })
      .filter((p: AcademicPaper | null): p is AcademicPaper => Boolean(p));
  } catch {
    return [];
  }
}

function normalizeWorkDoi(value: string): string {
  return String(value)
    .trim()
    .toLocaleLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, '')
    .replace(/^doi:\s*/, '');
}

export function mergeAndRankAcademicPapers(papers: AcademicPaper[], query: string, limit: number): AcademicPaper[] {
  const seenIds = new Set<string>();
  const seenFallback = new Set<string>();
  const unique: AcademicPaper[] = [];

  for (const raw of papers) {
    if (!raw?.title || !raw?.id) continue;
    const item: AcademicPaper = {
      ...raw,
      title: raw.title.trim(),
      sourceType: raw.sourceType || classifyAcademicWorkType({ title: raw.title, venue: raw.publisher || raw.university, abstract: raw.abstract, isbn: raw.isbn }),
    };
    const doi = item.doi ? normalizeWorkDoi(item.doi) : '';
    const isbn = item.isbn ? String(item.isbn).toLocaleLowerCase().replace(/[-\s]/g, '') : '';
    const identifier = doi ? `doi:${doi}` : isbn ? `isbn:${isbn}` : '';
    if (identifier) {
      if (seenIds.has(identifier)) continue;
      seenIds.add(identifier);
    } else {
      const authors = (item.authors || []).map((a) => a.toLocaleLowerCase().trim()).filter(Boolean).join('|');
      const fallbackKey = `${item.title.toLocaleLowerCase()}::${item.publicationYear || 'n.d.'}::${authors}`;
      if (seenFallback.has(fallbackKey)) continue;
      seenFallback.add(fallbackKey);
    }
    item.relevanceScore = scoreAcademicPaperRelevance(item, query);
    unique.push(item);
  }

  return unique
    .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0))
    .slice(0, Math.max(1, limit));
}

