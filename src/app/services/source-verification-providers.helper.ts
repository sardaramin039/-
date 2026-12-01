import type { VerifiedAcademicSource } from './source-verification.service';

export function cleanDoiValue(doi: string): string {
  return (doi || '')
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:/i, '')
    .trim();
}

export function isValidDoiString(doi: string): boolean {
  const clean = cleanDoiValue(doi);
  return /^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/i.test(clean);
}

export async function fetchCrossrefVerification(doiOrTitle: string): Promise<VerifiedAcademicSource> {
  const isDoi = isValidDoiString(doiOrTitle);
  const clean = isDoi ? cleanDoiValue(doiOrTitle) : doiOrTitle.trim();
  const retrievalTime = new Date().toISOString();

  const url = isDoi
    ? `https://api.crossref.org/works/${encodeURIComponent(clean)}`
    : `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(clean)}&rows=1`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mam-Professor-Academic-Platform/2.0' },
      signal: AbortSignal.timeout(6000)
    });

    if (!res.ok) {
      return {
        id: `src_crossref_${Date.now()}`,
        title: clean,
        authors: [],
        year: 'n.d.',
        venue: '',
        doi: isDoi ? clean : undefined,
        url: isDoi ? `https://doi.org/${clean}` : '',
        provider: 'crossref',
        retrievalTime,
        status: 'FAILED',
        userApproved: false,
        failureReason: `سەرچاوەکە لە Crossref نەدۆزرایەوە (کۆدی وەڵام: ${res.status}). تکایە دڵنیابە لە دروستیی DOI یان سەرناوی سەرچاوەکە.`
      };
    }

    const json = await res.json();
    const item = isDoi ? json?.message : json?.message?.items?.[0];

    if (!item || !item.title?.[0]) {
      return {
        id: `src_crossref_${Date.now()}`,
        title: clean,
        authors: [],
        year: 'n.d.',
        venue: '',
        doi: isDoi ? clean : undefined,
        url: isDoi ? `https://doi.org/${clean}` : '',
        provider: 'crossref',
        retrievalTime,
        status: 'FAILED',
        userApproved: false,
        failureReason: 'داتای سەرچاوەکە لە Crossref بەتاڵە یان ناونیشانی فەرمی نییە.'
      };
    }

    const title = String(item.title[0]).trim();
    const authors = (item.author || []).map((a: any) => [a.given, a.family].filter(Boolean).join(' ').trim()).filter(Boolean);
    const rawYear = item.published?.['date-parts']?.[0]?.[0] || item.issued?.['date-parts']?.[0]?.[0];
    const year = rawYear ? Number(rawYear) : 'n.d.';
    const venue = (item['container-title']?.[0] || item.publisher || '').trim();
    const doi = item.DOI ? cleanDoiValue(item.DOI) : (isDoi ? clean : undefined);
    const canonicalUrl = item.URL || (doi ? `https://doi.org/${doi}` : '');
    const isComplete = Boolean(title && authors.length > 0 && year !== 'n.d.');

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
      status: isComplete ? 'VERIFIED' : 'NEEDS_REVIEW',
      userApproved: false,
      failureReason: isComplete ? undefined : 'هەندێک زانیاریی سەرەکی (وەک ساڵ یان نووسەر) لە داتابەیسی Crossref نادیارە و پێویستی بە پێداچوونەوەیە.',
      citationCount: item['is-referenced-by-count'],
      rawMetadata: item
    };
  } catch (err: any) {
    return {
      id: `src_crossref_err_${Date.now()}`,
      title: clean,
      authors: [],
      year: 'n.d.',
      venue: '',
      doi: isDoi ? clean : undefined,
      url: isDoi ? `https://doi.org/${clean}` : '',
      provider: 'crossref',
      retrievalTime,
      status: 'FAILED',
      userApproved: false,
      failureReason: `پەیوەندیکردن بە Crossref شکستی هێنا: ${err?.message || 'کێشەی تۆڕ'}`
    };
  }
}

export async function fetchOpenAlexVerification(doiOrTitle: string): Promise<VerifiedAcademicSource> {
  const isDoi = isValidDoiString(doiOrTitle);
  const clean = isDoi ? cleanDoiValue(doiOrTitle) : doiOrTitle.trim();
  const retrievalTime = new Date().toISOString();

  const url = isDoi
    ? `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(clean)}`
    : `https://api.openalex.org/works?search=${encodeURIComponent(clean)}&per-page=1`;

  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mam-Professor-Academic-Platform/2.0' },
      signal: AbortSignal.timeout(6000)
    });

    if (!res.ok) {
      return {
        id: `src_openalex_${Date.now()}`,
        title: clean,
        authors: [],
        year: 'n.d.',
        venue: '',
        doi: isDoi ? clean : undefined,
        url: isDoi ? `https://doi.org/${clean}` : '',
        provider: 'openalex',
        retrievalTime,
        status: 'FAILED',
        userApproved: false,
        failureReason: `سەرچاوەکە لە OpenAlex نەدۆزرایەوە (کۆدی وەڵام: ${res.status}).`
      };
    }

    const json = await res.json();
    const item = isDoi ? json : json?.results?.[0];

    if (!item || !item.title) {
      return {
        id: `src_openalex_${Date.now()}`,
        title: clean,
        authors: [],
        year: 'n.d.',
        venue: '',
        doi: isDoi ? clean : undefined,
        url: isDoi ? `https://doi.org/${clean}` : '',
        provider: 'openalex',
        retrievalTime,
        status: 'FAILED',
        userApproved: false,
        failureReason: 'سەرچاوەکە لە داتابەیسی OpenAlex تۆمار نەکراوە.'
      };
    }

    const title = String(item.title).trim();
    const authors = (item.authorships || []).map((a: any) => a.author?.display_name?.trim()).filter(Boolean);
    const year = item.publication_year || 'n.d.';
    const venue = (item.primary_location?.source?.display_name || item.host_venue?.display_name || '').trim();
    const doi = item.doi ? cleanDoiValue(item.doi) : (isDoi ? clean : undefined);
    const canonicalUrl = item.primary_location?.landing_page_url || (doi ? `https://doi.org/${doi}` : item.id || '');
    const isComplete = Boolean(title && authors.length > 0 && year !== 'n.d.');

    return {
      id: `openalex_${item.id ? item.id.replace(/[^a-zA-Z0-9]/g, '_') : Date.now()}`,
      title,
      authors,
      year,
      venue,
      doi,
      url: canonicalUrl,
      provider: 'openalex',
      retrievalTime,
      status: isComplete ? 'VERIFIED' : 'NEEDS_REVIEW',
      userApproved: false,
      failureReason: isComplete ? undefined : 'هەندێک زانیاریی سەرەکی لە OpenAlex نادیارە و پێویستی بە پشتڕاستکردنەوەی مرۆیی هەیە.',
      citationCount: item.cited_by_count,
      rawMetadata: item
    };
  } catch (err: any) {
    return {
      id: `src_openalex_err_${Date.now()}`,
      title: clean,
      authors: [],
      year: 'n.d.',
      venue: '',
      doi: isDoi ? clean : undefined,
      url: isDoi ? `https://doi.org/${clean}` : '',
      provider: 'openalex',
      retrievalTime,
      status: 'FAILED',
      userApproved: false,
      failureReason: `پەیوەندیکردن بە OpenAlex شکستی هێنا: ${err?.message || 'کێشەی تۆڕ'}`
    };
  }
}
