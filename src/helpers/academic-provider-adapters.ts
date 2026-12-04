import {
  normalizeDoi,
  normalizeIsbn,
  normalizeIssn,
  normalizeOpenAlexId,
  normalizePmcid,
  normalizePmid
} from './academic-identifiers';
import {
  AcademicProviderError,
  requestProviderJson
} from './academic-provider-http';

export interface DoiProviderRecord {
  doi: string;
  title: string;
  authors: string[];
  publisher: string;
  journal: string;
  publishedYear: string;
  volume?: string;
  issue?: string;
  page?: string;
  url: string;
  citationFormattedAPA: string;
}

export interface IsbnProviderRecord {
  isbn: string;
  title: string;
  authors: string[];
  publisher: string;
  publishDate: string;
  pages?: number;
  coverUrl?: string;
  description?: string;
}

export interface IssnProviderRecord {
  issn: string;
  journalTitle: string;
  publisher: string;
  country: string;
  quartile: 'Q1' | 'Q2' | 'Q3' | 'Q4' | null;
  impactFactor: number | null;
  openAccess: boolean | null;
  subjects: string[];
}

export interface PubMedIdentityRecord {
  pmid: string;
  title: string;
  authors: string[];
  publishedYear: string;
  journal: string;
  doi?: string;
}

export interface EuropePmcIdentityRecord {
  pmcid: string;
  pmid?: string;
  title: string;
  authors: string[];
  publishedYear: string;
  journal: string;
  doi?: string;
}

export interface OpenAlexIdentityRecord {
  openAlexId: string;
  doi?: string;
  title: string;
  authors: string[];
  publishedYear: string;
  journal: string;
  publisher: string;
  pmid?: string;
  pmcid?: string;
}

function extractYear(...values: Array<unknown>): string {
  for (const value of values) {
    const text = String(value ?? '').trim();
    const match = text.match(/\b(?:18|19|20|21)\d{2}\b/u);
    if (match) return match[0];
  }
  return '';
}

function toAuthors(values: Array<{ given?: string; family?: string }> | undefined): string[] {
  return (values || [])
    .map(value => [value.given, value.family].filter(Boolean).join(' ').trim())
    .filter(Boolean);
}

function notFound(provider: 'Crossref' | 'OpenLibrary' | 'NCBI PubMed' | 'Europe PMC' | 'OpenAlex', id: string): never {
  throw new AcademicProviderError(
    provider,
    'NOT_FOUND',
    provider + ' has no record for the supplied identifier ' + id + '.',
    { attempts: 1, retryable: false }
  );
}

export async function resolveDoiWithCrossref(value: string): Promise<DoiProviderRecord> {
  const doi = normalizeDoi(value);
  const mailto = String(process.env['CROSSREF_MAILTO'] || '').trim();
  const url = 'https://api.crossref.org/works/doi/' + encodeURIComponent(doi) +
    (mailto ? '?mailto=' + encodeURIComponent(mailto) : '');
  const data = await requestProviderJson<{
    message?: {
      DOI?: string;
      title?: string[];
      author?: Array<{ given?: string; family?: string }>;
      publisher?: string;
      'container-title'?: string[];
      'published-online'?: { 'date-parts'?: number[][] };
      'published-print'?: { 'date-parts'?: number[][] };
      issued?: { 'date-parts'?: number[][] };
      created?: { 'date-parts'?: number[][] };
      volume?: string;
      issue?: string;
      page?: string;
      URL?: string;
    };
  }>('Crossref', url, {
    timeoutMs: 5000,
    maxRetries: 1,
    headers: { 'User-Agent': 'Mam-Professor-Academic-Platform/1.0' }
  });

  const record = data.message;
  if (!record) return notFound('Crossref', doi);
  if (!record.DOI || normalizeDoi(record.DOI) !== doi) {
    throw new AcademicProviderError(
      'Crossref',
      'INVALID_RESPONSE',
      'Crossref did not confirm the exact requested DOI.',
      { attempts: 1, retryable: false }
    );
  }

  const title = record.title?.[0]?.trim() || '';
  if (!title) {
    throw new AcademicProviderError(
      'Crossref',
      'INVALID_RESPONSE',
      'Crossref record is missing its publication title.',
      { attempts: 1, retryable: false }
    );
  }

  const authors = toAuthors(record.author);
  const publishedYear = extractYear(
    record['published-online']?.['date-parts']?.[0]?.[0],
    record['published-print']?.['date-parts']?.[0]?.[0],
    record.issued?.['date-parts']?.[0]?.[0],
    record.created?.['date-parts']?.[0]?.[0]
  );
  const journal = record['container-title']?.[0]?.trim() || '';
  const publisher = record.publisher?.trim() || '';
  const apa = authors.join(', ') + ' (' + (publishedYear || 'n.d.') + '). ' +
    title + '. ' + journal + ', ' + (record.volume || '') +
    '(' + (record.issue || '') + '), ' + (record.page || '') +
    '. https://doi.org/' + doi;

  return {
    doi,
    title,
    authors,
    publisher,
    journal,
    publishedYear,
    volume: record.volume,
    issue: record.issue,
    page: record.page,
    url: record.URL || 'https://doi.org/' + doi,
    citationFormattedAPA: apa
  };
}

export async function lookupIsbnWithOpenLibrary(value: string): Promise<IsbnProviderRecord> {
  const isbn = normalizeIsbn(value);
  const url = new URL('https://openlibrary.org/search.json');
  url.searchParams.set('q', 'isbn:' + isbn);
  url.searchParams.set('limit', '5');
  url.searchParams.set(
    'fields',
    'key,title,author_name,publisher,publish_date,first_publish_year,isbn,number_of_pages_median,cover_i'
  );
  const contact = String(process.env['OPENLIBRARY_CONTACT_EMAIL'] || '').trim();
  const data = await requestProviderJson<{
    docs?: Array<{
      key?: string;
      title?: string;
      isbn?: string[];
      author_name?: string[];
      publisher?: string[];
      publish_date?: string[];
      first_publish_year?: number;
      number_of_pages_median?: number;
      cover_i?: number;
    }>;
  }>('OpenLibrary', url.toString(), {
    timeoutMs: 5000,
    maxRetries: 1,
    maxResponseBytes: 1_500_000,
    headers: {
      'User-Agent': 'Mam-Professor-Academic-Platform/1.0',
      ...(contact ? { From: contact } : {})
    }
  });

  const item = (data.docs || []).find(candidate =>
    (candidate.isbn || []).some(candidateIsbn => {
      try { return normalizeIsbn(candidateIsbn) === isbn; } catch { return false; }
    })
  );
  if (!item) return notFound('OpenLibrary', isbn);
  const title = item.title?.trim() || '';
  if (!title) {
    throw new AcademicProviderError(
      'OpenLibrary',
      'INVALID_RESPONSE',
      'Open Library record is missing its book title.',
      { attempts: 1, retryable: false }
    );
  }

  const coverUrl = Number.isInteger(item.cover_i)
    ? 'https://covers.openlibrary.org/b/id/' + item.cover_i + '-M.jpg'
    : undefined;
  return {
    isbn,
    title,
    authors: (item.author_name || []).map(author => String(author || '').trim()).filter(Boolean),
    publisher: item.publisher?.[0]?.trim() || '',
    publishDate: item.publish_date?.[0]?.trim() || String(item.first_publish_year || ''),
    pages: Number.isFinite(item.number_of_pages_median) ? item.number_of_pages_median : undefined,
    coverUrl,
    description: 'Open Library metadata record for ISBN ' + isbn
  };
}

export async function lookupIssnWithCrossref(value: string): Promise<IssnProviderRecord> {
  const issn = normalizeIssn(value);
  const journalMailto = String(process.env['CROSSREF_MAILTO'] || '').trim();
  const url = 'https://api.crossref.org/journals/' + encodeURIComponent(issn) +
    (journalMailto ? '?mailto=' + encodeURIComponent(journalMailto) : '');
  const data = await requestProviderJson<{
    message?: { title?: string; publisher?: string; ISSN?: string[] };
  }>('Crossref', url, {
    timeoutMs: 5000,
    maxRetries: 1,
    headers: { 'User-Agent': 'Mam-Professor-Academic-Platform/1.0' }
  });
  const record = data.message;
  if (!record?.title?.trim()) return notFound('Crossref', issn);
  const returnedIssns = (record.ISSN || []).flatMap(item => {
    try { return [normalizeIssn(item)]; } catch { return []; }
  });
  if (!returnedIssns.includes(issn)) {
    throw new AcademicProviderError(
      'Crossref',
      'INVALID_RESPONSE',
      'Crossref journal record did not confirm the requested ISSN.',
      { attempts: 1, retryable: false }
    );
  }

  return {
    issn,
    journalTitle: record.title.trim(),
    publisher: record.publisher?.trim() || '',
    country: '',
    quartile: null,
    impactFactor: null,
    openAccess: null,
    subjects: []
  };
}

export async function lookupPmidWithNcbi(value: string): Promise<PubMedIdentityRecord> {
  const pmid = normalizePmid(value);
  const url = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=' +
    encodeURIComponent(pmid) + '&retmode=json';
  const data = await requestProviderJson<{
    result?: Record<string, {
      uid?: string;
      title?: string;
      pubdate?: string;
      authors?: Array<{ name?: string }>;
      fulljournalname?: string;
      elocationid?: string;
      articleids?: Array<{ idtype?: string; value?: string }>;
    }>;
  }>('NCBI PubMed', url, { timeoutMs: 6000, maxRetries: 1 });
  const record = data.result?.[pmid];
  if (!record || String(record.uid || '') !== pmid) return notFound('NCBI PubMed', pmid);
  if (!record.title?.trim()) {
    throw new AcademicProviderError(
      'NCBI PubMed',
      'INVALID_RESPONSE',
      'PubMed record is missing its publication title.',
      { attempts: 1, retryable: false }
    );
  }
  const doi = record.articleids?.find(item => item.idtype === 'doi')?.value;
  return {
    pmid,
    title: record.title.trim(),
    authors: (record.authors || []).map(author => String(author.name || '').trim()).filter(Boolean),
    publishedYear: extractYear(record.pubdate),
    journal: record.fulljournalname?.trim() || '',
    doi: doi ? normalizeDoi(doi) : undefined
  };
}

export async function lookupPmcidWithEuropePmc(value: string): Promise<EuropePmcIdentityRecord> {
  const pmcid = normalizePmcid(value);
  const url = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=' +
    encodeURIComponent('EXT_ID:' + pmcid) + '&format=json&resultType=core&pageSize=1';
  const data = await requestProviderJson<{
    resultList?: {
      result?: Array<{
        pmcid?: string;
        pmid?: string;
        title?: string;
        authorString?: string;
        pubYear?: string;
        journalInfo?: { journal?: { title?: string } };
        doi?: string;
      }>;
    };
  }>('Europe PMC', url, { timeoutMs: 6000, maxRetries: 1 });
  const record = data.resultList?.result?.[0];
  if (!record?.pmcid || normalizePmcid(record.pmcid) !== pmcid) {
    return notFound('Europe PMC', pmcid);
  }
  if (!record.title?.trim()) {
    throw new AcademicProviderError(
      'Europe PMC',
      'INVALID_RESPONSE',
      'Europe PMC record is missing its publication title.',
      { attempts: 1, retryable: false }
    );
  }

  return {
    pmcid,
    pmid: record.pmid ? normalizePmid(record.pmid) : undefined,
    title: record.title.trim(),
    authors: String(record.authorString || '').split(',').map(author => author.trim()).filter(Boolean),
    publishedYear: extractYear(record.pubYear),
    journal: record.journalInfo?.journal?.title?.trim() || '',
    doi: record.doi ? normalizeDoi(record.doi) : undefined
  };
}

export async function lookupOpenAlexWork(value: string): Promise<OpenAlexIdentityRecord> {
  const openAlexId = normalizeOpenAlexId(value);
  const url = 'https://api.openalex.org/works/' + encodeURIComponent(openAlexId);
  const data = await requestProviderJson<{
    id?: string;
    doi?: string | null;
    title?: string;
    publication_year?: number;
    authorships?: Array<{ author?: { display_name?: string } }>;
    primary_location?: {
      source?: { display_name?: string | null };
    };
    host_venue?: { display_name?: string | null };
    publisher?: string | null;
    ids?: { pmid?: string | null; pmcid?: string | null };
  }>('OpenAlex', url, { timeoutMs: 6000, maxRetries: 1 });

  if (!data.id || normalizeOpenAlexId(data.id) !== openAlexId) {
    return notFound('OpenAlex', openAlexId);
  }
  if (!data.title?.trim()) {
    throw new AcademicProviderError(
      'OpenAlex',
      'INVALID_RESPONSE',
      'OpenAlex work record is missing its publication title.',
      { attempts: 1, retryable: false }
    );
  }

  return {
    openAlexId,
    doi: data.doi ? normalizeDoi(data.doi) : undefined,
    title: data.title.trim(),
    authors: (data.authorships || [])
      .map(item => item.author?.display_name?.trim() || '')
      .filter(Boolean),
    publishedYear: extractYear(data.publication_year),
    journal: data.primary_location?.source?.display_name ||
      data.host_venue?.display_name || '',
    publisher: data.publisher?.trim() || '',
    pmid: data.ids?.pmid ? normalizePmid(data.ids.pmid) : undefined,
    pmcid: data.ids?.pmcid ? normalizePmcid(data.ids.pmcid) : undefined
  };
}
