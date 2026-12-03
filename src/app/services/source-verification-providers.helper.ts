import type { VerifiedAcademicSource } from './source-verification.service';

export const MINIMUM_TITLE_MATCH_SCORE = 0.82;

export function cleanDoiValue(doi: string): string {
  return (doi || '')
    .replace(/^https?:\\/\\/(dx\\.)?doi\\.org\\//i, '')
    .replace(/^doi:/i, '')
    .trim();
}

export function isValidDoiString(doi: string): boolean {
  const clean = cleanDoiValue(doi);
  return /^10\\.\\d{4,9}\\/[-._;()/:A-Za-z0-9]+$/i.test(clean);
}

function normalizeBibliographicTitle(value: string): string[] {
  return (value || '')
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\\p{L}\\p{N}]+/gu, ' ')
    .split(/\\s+/)
    .filter(token => token.length > 1);
}

/**
 * Sørce-title overlap uses Sørensen–Dice over normalized tokens.
 * It is a conservative identity aid, not proof of source authenticity.
 */
export function calculateTitleSimilarity(expected: string, actual: string): number {
  const left = new Set(normalizeBibliographicTitle(expected));
  const right = new Set(normalizeBibliographicTitle(actual));
  if (left.size === 0 || right.size === 0) return 0;

  let overlap = 0;
  for (const token of left) {
    if (right.has(token)) overlap += 1;
  }
  return (2 * overlap) / (left.size + right.size);
}

function extractCrossrefYear(item: any): number | 'n.d.' {
  const value = item?.published?.['date-parts']?.[0]?.[0] || item?.issued?.['date-parts']?.[0]?.[0];
  return value ? Number(value) : 'n.d.';
}

function extractCrossrefAuthors(item: any): string[] {
  return (item?.author || [])
    .map((author: any) => [author.given, author.family].filter(Boolean).join(' ').trim())
    .filter(Boolean);
}

function extractOpenAlexAuthors(item: any): string[] {
  return (item?.authorships || [])
    .map((entry: any) => entry?.author?.display_name?.trim())
    .filter(Boolean);
}

function sourceFailureReason(identityMatchScore: number, complete: boolean): string | undefined {
  if (identityMatchScore < MINIMUM_TITLE_MATCH_SCORE) {
    return 'سەرچاوەی گەڕان دۆزراوەتەوە، بەڵام ناونیشانەکەی بە پێی پێوەری هاوشێوەیی لەگەڵ داواکاریی تۆدا ناگونجێت. بۆیە تەنها وەک کاندید هەڵگیراوە و پێویستی بە پشکنینی مرۆیی هەیە.';
  }
  if (!complete) {
    return 'تۆماری سەرچاوەکە لە داتابەیسەکە دۆزرایەوە، بەڵام هەندێک زانیاریی سەرەکی وەک نووسەر یان ساڵ ناتەواوە و پێویستی بە پێداچوونەوەیە.';
  }
  return undefined;
}

function failedSource(
  provider: 'crossref' | 'openalex',
  query: string,
  isDoi: boolean,
  retrievalTime: string,
  reason: string
): VerifiedAcademicSource {
  const doi = isDoi ? cleanDoiValue(query) : undefined;
  return {
    id: `src_${provider}_${Date.now()}`,
    title: query,
    authors: [],
    year: 'n.d.',
    venue: '',
    doi,
    url: doi ? `https://doi.org/${doi}` : '',
    provider,
    retrievalTime,
    status: 'FAILED',
    userApproved: false,
    identityMatchScore: 0,
    failureReason: reason
  };
}

export async function fetchCrossrefVerification(doiOrTitle: string): Promise<VerifiedAcademicSource> {
  const isDoi = isValidDoiString(doiOrTitle);
  const clean = isDoi ? cleanDoiValue(doiOrTitle) : doiOrTitle.trim();
  const retrievalTime = new Date().toISOString();
  const url = isDoi
    ? `https://api.crossref.org/works/${encodeURIComponent(clean)}`
    : `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(clean)}&rows=5`;

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mam-Professor-Academic-Platform/2.0' },
      signal: AbortSignal.timeout(6000)
    });

    if (!response.ok) {
      return failedSource(
        'crossref',
        clean,
        isDoi,
        retrievalTime,
        `سەرچاوەکە لە Crossref نەدۆزرایەوە (کۆدی وەڵام: ${response.status}). تکایە دڵنیابە لە دروستیی DOI یان سەرناوی سەرچاوەکە.`
      );
    }

    const payload = await response.json();
    const candidates = isDoi
      ? [payload?.message].filter(Boolean)
      : (payload?.message?.items || []);
    if (candidates.length === 0) {
      return failedSource('crossref', clean, isDoi, retrievalTime, 'داتای سەرچاوەکە لە Crossref نەدۆزرایەوە.');
    }

    const ranked = candidates.map((item: any) => {
      const candidateDoi = item?.DOI ? cleanDoiValue(String(item.DOI)) : '';
      const candidateTitle = String(item?.title?.[0] || '').trim();
      const score = isDoi
        ? (candidateDoi && candidateDoi.toLowerCase() === clean.toLowerCase() ? 1 : 0)
        : calculateTitleSimilarity(clean, candidateTitle);
      return { item, candidateDoi, candidateTitle, score };
    }).sort((left: any, right: any) => right.score - left.score);

    const best = ranked[0];
    const item = best.item;
    const title = best.candidateTitle;
    const authors = extractCrossrefAuthors(item);
    const year = extractCrossrefYear(item);
    const venue = String(item?.['container-title']?.[0] || item?.publisher || '').trim();
    const doi = best.candidateDoi || undefined;
    const canonicalUrl = String(item?.URL || (doi ? `https://doi.org/${doi}` : '')).trim();
    const complete = Boolean(title && authors.length > 0 && year !== 'n.d.');
    const identityMatchScore = best.score;
    const failureReason = sourceFailureReason(identityMatchScore, complete);

    return {
      id: `crossref_${doi ? doi.replace(/[^a-zA-Z0-9]/g, '_') : Date.now()}`,
      title,
      authors,
      year,
      venue,
      doi,
      url: canonicalUrl,
      provider: 'crossref',
      retrievalTime,
      status: complete && !failureReason ? 'VERIFIED' : 'NEEDS_REVIEW',
      userApproved: false,
      identityMatchScore,
      failureReason,
      citationCount: item?.['is-referenced-by-count'],
      rawMetadata: item
    };
  } catch (error: any) {
    return failedSource(
      'crossref',
      clean,
      isDoi,
      retrievalTime,
      `پەیوەندیکردن بە Crossref شکستی هێنا: ${error?.message || 'کێشەی تۆڕ'}`
    );
  }
}

export async function fetchOpenAlexVerification(doiOrTitle: string): Promise<VerifiedAcademicSource> {
  const isDoi = isValidDoiString(doiOrTitle);
  const clean = isDoi ? cleanDoiValue(doiOrTitle) : doiOrTitle.trim();
  const retrievalTime = new Date().toISOString();
  const url = isDoi
    ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(clean)}`
    : `https://api.openalex.org/works?search=${encodeURIComponent(clean)}&per-page=5`;

  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mam-Professor-Academic-Platform/2.0' },
      signal: AbortSignal.timeout(6000)
    });

    if (!response.ok) {
      return failedSource(
        'openalex',
        clean,
        isDoi,
        retrievalTime,
        `سەرچاوەکە لە OpenAlex نەدۆزرایەوە (کۆدی وەڵام: ${response.status}).`
      );
    }

    const payload = await response.json();
    const candidates = isDoi ? [payload].filter(Boolean) : (payload?.results || []);
    if (candidates.length === 0) {
      return failedSource('openalex', clean, isDoi, retrievalTime, 'سەرچاوەکە لە داتابەیسی OpenAlex تۆمار نەکراوە.');
    }

    const ranked = candidates.map((item: any) => {
      const candidateDoi = item?.doi ? cleanDoiValue(String(item.doi)) : '';
      const candidateTitle = String(item?.title || '').trim();
      const score = isDoi
        ? (candidateDoi && candidateDoi.toLowerCase() === clean.toLowerCase() ? 1 : 0)
        : calculateTitleSimilarity(clean, candidateTitle);
      return { item, candidateDoi, candidateTitle, score };
    }).sort((left: any, right: any) => right.score - left.score);

    const best = ranked[0];
    const item = best.item;
    const title = best.candidateTitle;
    const authors = extractOpenAlexAuthors(item);
    const year = item?.publication_year || 'n.d.';
    const venue = String(item?.primary_location?.source?.display_name || item?.host_venue?.display_name || '').trim();
    const doi = best.candidateDoi || undefined;
    const canonicalUrl = String(item?.primary_location?.landing_page_url || (doi ? `https://doi.org/${doi}` : item?.id || '')).trim();
    const complete = Boolean(title && authors.length > 0 && year !== 'n.d.');
    const identityMatchScore = best.score;
    const failureReason = sourceFailureReason(identityMatchScore, complete);

    return {
      id: `openalex_${item?.id ? String(item.id).replace(/[^a-zA-Z0-9]/g, '_') : Date.now()}`,
      title,
      authors,
      year,
      venue,
      doi,
      url: canonicalUrl,
      provider: 'openalex',
      retrievalTime,
      status: complete && !failureReason ? 'VERIFIED' : 'NEEDS_REVIEW',
      userApproved: false,
      identityMatchScore,
      failureReason,
      citationCount: item?.cited_by_count,
      rawMetadata: item
    };
  } catch (error: any) {
    return failedSource(
      'openalex',
      clean,
      isDoi,
      retrievalTime,
      `پەیوەندیکردن بە OpenAlex شکستی هێنا: ${error?.message || 'کێشەی تۆڕ'}`
    );
  }
}
