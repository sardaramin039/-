import {
  normalizeDoi,
  normalizeIsbn,
  normalizeIssn,
  normalizeOpenAlexId,
  normalizePmcid,
  normalizePmid,
  AcademicIdentifierValidationError
} from '../../helpers/academic-identifiers';
import {
  AcademicProviderError,
  requestProviderJson
} from '../../helpers/academic-provider-http';
import {
  resolveDoiWithCrossref,
  lookupIsbnWithOpenLibrary,
  lookupIssnWithCrossref,
  lookupPmidWithNcbi,
  lookupPmcidWithEuropePmc,
  lookupOpenAlexWork
} from '../../helpers/academic-provider-adapters';

export interface SourceIdentityInput {
  id?: string;
  sourceId?: string;
  title: string;
  author?: string;
  authors?: string[];
  year?: string | number;
  doi?: string;
  crossrefId?: string;
  isbn?: string;
  issn?: string;
  pmid?: string;
  pmcid?: string;
  openAlexId?: string;
  semanticScholarId?: string;
  publisher?: string;
  journal?: string;
  containerTitle?: string;
  publicationTitle?: string;
}

interface ProviderRecord {
  kind: string;
  provider: string;
  identifier: string;
  title: string;
  authors: string[];
  year: string;
  journal: string;
  publisher: string;
  doi?: string;
  pmid?: string;
  pmcid?: string;
  isbn?: string;
  issn?: string;
  openAlexId?: string;
}

interface MatchDecision {
  matched: boolean;
  score: number;
  threshold: number;
  details: string;
}

export interface SourceIdentityDecision {
  status: 'verified' | 'unverified' | 'rejected';
  provider?: string;
  verifiedIdentifier?: string;
  matchScore?: number;
  matchThreshold?: number;
  metadataAccuracy: number;
  details: string;
  rejectedAsFabricated: boolean;
  rejectionReason?: string;
  providerErrorCode?: string;
  providerError?: string;
  canonicalRecord?: ProviderRecord;
}

interface IdentifierLookup {
  kind: string;
  provider: string;
  identifier: string;
  load: () => Promise<ProviderRecord>;
}

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function tokens(value: string): Set<string> {
  return new Set(normalizeText(value).split(' ').filter(token => token.length > 2));
}

function similarity(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap++;
  return overlap / Math.max(a.size, b.size);
}

function authorSimilarity(input: string[], external: string[]): number {
  const a = new Set(input.flatMap(value => [...tokens(value)]));
  const b = new Set(external.flatMap(value => [...tokens(value)]));
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap++;
  return overlap / a.size;
}

function sourceAuthors(source: SourceIdentityInput): string[] {
  if (Array.isArray(source.authors)) {
    return source.authors.map(value => String(value || '').trim()).filter(Boolean);
  }
  return source.author
    ? source.author.split(/[,;،]+/u).map(value => value.trim()).filter(Boolean)
    : [];
}

function sourceYear(source: SourceIdentityInput): string {
  const match = String(source.year ?? '').match(/\b(?:18|19|20|21)\d{2}\b/u);
  return match?.[0] || '';
}

function normalizedYear(value: string): string {
  const match = String(value || '').match(/\b(?:18|19|20|21)\d{2}\b/u);
  return match?.[0] || '';
}

const TITLE_THRESHOLDS: Record<string, number> = {
  DOI: 0.82,
  ISBN: 0.78,
  ISSN: 0.85,
  PMID: 0.82,
  PMCID: 0.82,
  OpenAlex: 0.82,
  CrossrefMetadata: 0.84
};
const AUTHOR_THRESHOLD = 0.5;

function evaluateMatch(source: SourceIdentityInput, record: ProviderRecord): MatchDecision {
  const kind = record.kind;
  const sourceTitle = kind === 'ISSN'
    ? String(source.journal || source.containerTitle || source.publicationTitle || '').trim()
    : source.title;
  if (!sourceTitle) {
    return {
      matched: false,
      score: 0,
      threshold: TITLE_THRESHOLDS[kind] || 0.82,
      details: 'Journal title is required to verify an ISSN against a source record.'
    };
  }

  const titleScore = similarity(sourceTitle, record.title);
  const titleThreshold = TITLE_THRESHOLDS[kind] || 0.82;
  const checks: number[] = [titleScore];
  let matched = titleScore >= titleThreshold;
  const reasons: string[] = [
    'title ' + Math.round(titleScore * 100) + '% (minimum ' + Math.round(titleThreshold * 100) + '%)'
  ];

  const inputAuthors = sourceAuthors(source);
  if (kind !== 'ISSN' && inputAuthors.length) {
    const authorsScore = authorSimilarity(inputAuthors, record.authors);
    checks.push(authorsScore);
    const authorsMatched = authorsScore >= AUTHOR_THRESHOLD;
    matched = matched && authorsMatched;
    reasons.push(
      'authors ' + Math.round(authorsScore * 100) + '% (minimum ' +
      Math.round(AUTHOR_THRESHOLD * 100) + '%)'
    );
  }

  const year = sourceYear(source);
  const externalYear = normalizedYear(record.year);
  if (kind !== 'ISSN' && year) {
    const yearMatched = Boolean(externalYear) && Math.abs(Number(year) - Number(externalYear)) <= 1;
    checks.push(Number(yearMatched));
    matched = matched && yearMatched;
    reasons.push('year ' + (yearMatched ? 'matched' : 'mismatch'));
  }

  if (kind === 'ISSN') {
    const sourcePublisher = normalizeText(source.publisher || '');
    const recordPublisher = normalizeText(record.publisher || '');
    if (sourcePublisher && recordPublisher) {
      const publisherMatched = sourcePublisher === recordPublisher;
      checks.push(Number(publisherMatched));
      matched = matched && publisherMatched;
      reasons.push('publisher ' + (publisherMatched ? 'matched' : 'mismatch'));
    }
  }

  return {
    matched,
    score: checks.reduce((sum, value) => sum + value, 0) / checks.length,
    threshold: titleThreshold,
    details: reasons.join('; ')
  };
}

function toDoiRecord(identifier: string, record: Awaited<ReturnType<typeof resolveDoiWithCrossref>>): ProviderRecord {
  return {
    kind: 'DOI',
    provider: 'Crossref',
    identifier,
    title: record.title,
    authors: record.authors,
    year: record.publishedYear,
    journal: record.journal,
    publisher: record.publisher,
    doi: record.doi
  };
}

function toIsbnRecord(identifier: string, record: Awaited<ReturnType<typeof lookupIsbnWithOpenLibrary>>): ProviderRecord {
  return {
    kind: 'ISBN',
    provider: 'OpenLibrary',
    identifier,
    title: record.title,
    authors: record.authors,
    year: record.publishDate,
    journal: '',
    publisher: record.publisher,
    isbn: record.isbn
  };
}

function toIssnRecord(identifier: string, record: Awaited<ReturnType<typeof lookupIssnWithCrossref>>): ProviderRecord {
  return {
    kind: 'ISSN',
    provider: 'Crossref',
    identifier,
    title: record.journalTitle,
    authors: [],
    year: '',
    journal: record.journalTitle,
    publisher: record.publisher,
    issn: record.issn
  };
}

function toPmidRecord(identifier: string, record: Awaited<ReturnType<typeof lookupPmidWithNcbi>>): ProviderRecord {
  return {
    kind: 'PMID',
    provider: 'NCBI PubMed',
    identifier,
    title: record.title,
    authors: record.authors,
    year: record.publishedYear,
    journal: record.journal,
    publisher: '',
    doi: record.doi,
    pmid: record.pmid
  };
}

function toPmcidRecord(identifier: string, record: Awaited<ReturnType<typeof lookupPmcidWithEuropePmc>>): ProviderRecord {
  return {
    kind: 'PMCID',
    provider: 'Europe PMC',
    identifier,
    title: record.title,
    authors: record.authors,
    year: record.publishedYear,
    journal: record.journal,
    publisher: '',
    doi: record.doi,
    pmid: record.pmid,
    pmcid: record.pmcid
  };
}

function toOpenAlexRecord(identifier: string, record: Awaited<ReturnType<typeof lookupOpenAlexWork>>): ProviderRecord {
  return {
    kind: 'OpenAlex',
    provider: 'OpenAlex',
    identifier,
    title: record.title,
    authors: record.authors,
    year: record.publishedYear,
    journal: record.journal,
    publisher: record.publisher,
    doi: record.doi,
    pmid: record.pmid,
    pmcid: record.pmcid,
    openAlexId: record.openAlexId
  };
}

function suppliedLookups(source: SourceIdentityInput): IdentifierLookup[] {
  const lookups: IdentifierLookup[] = [];
  const add = (
    kind: string,
    raw: string | undefined,
    normalize: (value: string) => string,
    provider: string,
    load: (identifier: string) => Promise<ProviderRecord>
  ) => {
    if (!raw?.trim()) return;
    const identifier = normalize(raw);
    if (lookups.some(item => item.kind === kind && item.identifier === identifier)) return;
    lookups.push({ kind, provider, identifier, load: () => load(identifier) });
  };

  add('DOI', source.doi, normalizeDoi, 'Crossref', async id =>
    toDoiRecord(id, await resolveDoiWithCrossref(id)));
  add('DOI', source.crossrefId, normalizeDoi, 'Crossref', async id =>
    toDoiRecord(id, await resolveDoiWithCrossref(id)));
  add('ISBN', source.isbn, normalizeIsbn, 'OpenLibrary', async id =>
    toIsbnRecord(id, await lookupIsbnWithOpenLibrary(id)));
  add('ISSN', source.issn, normalizeIssn, 'Crossref', async id =>
    toIssnRecord(id, await lookupIssnWithCrossref(id)));
  add('PMID', source.pmid, normalizePmid, 'NCBI PubMed', async id =>
    toPmidRecord(id, await lookupPmidWithNcbi(id)));
  add('PMCID', source.pmcid, normalizePmcid, 'Europe PMC', async id =>
    toPmcidRecord(id, await lookupPmcidWithEuropePmc(id)));
  add('OpenAlex', source.openAlexId, normalizeOpenAlexId, 'OpenAlex', async id =>
    toOpenAlexRecord(id, await lookupOpenAlexWork(id)));
  return lookups;
}

async function searchCrossrefMetadata(source: SourceIdentityInput): Promise<ProviderRecord | null> {
  const query = [source.title, sourceAuthors(source).join(' '), source.publisher]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (!query) return null;

  const data = await requestProviderJson<{
    message?: {
      items?: Array<{
        DOI?: string;
        title?: string[];
        author?: Array<{ given?: string; family?: string }>;
        publisher?: string;
        published?: { 'date-parts'?: number[][] };
        issued?: { 'date-parts'?: number[][] };
        'container-title'?: string[];
      }>;
    };
  }>('Crossref', 'https://api.crossref.org/works?query.bibliographic=' +
    encodeURIComponent(query) + '&rows=5', { timeoutMs: 5000, maxRetries: 1 });

  const inputAuthors = sourceAuthors(source);
  const inputYear = sourceYear(source);
  const candidates = (data.message?.items || [])
    .flatMap(item => {
      const title = item.title?.[0]?.trim() || '';
      const doi = item.DOI ? normalizeDoi(item.DOI) : '';
      if (!title || !doi) return [];
      const authors = (item.author || [])
        .map(author => [author.given, author.family].filter(Boolean).join(' ').trim())
        .filter(Boolean);
      return [{
        kind: 'CrossrefMetadata',
        provider: 'Crossref',
        identifier: doi,
        title,
        authors,
        year: String(item.published?.['date-parts']?.[0]?.[0] ??
          item.issued?.['date-parts']?.[0]?.[0] ?? ''),
        journal: item['container-title']?.[0] || '',
        publisher: item.publisher || '',
        doi
      } satisfies ProviderRecord];
    })
    .map(record => ({ record, match: evaluateMatch(source, record) }))
    .filter(item => item.match.matched && (inputAuthors.length > 0 || Boolean(inputYear)))
    .sort((a, b) => b.match.score - a.match.score);

  return candidates[0]?.record || null;
}

function transientFailure(error: unknown): SourceIdentityDecision {
  const providerError = error instanceof AcademicProviderError
    ? error
    : undefined;
  return {
    status: 'unverified',
    metadataAccuracy: 0,
    details: providerError
      ? providerError.provider + ' unavailable (' + providerError.code + '); identity is unverified.'
      : 'Provider verification failed; identity is unverified.',
    rejectedAsFabricated: false,
    providerErrorCode: providerError?.code || 'PROVIDER_ERROR',
    providerError: providerError?.provider || 'Unknown provider'
  };
}

export async function resolveSourceIdentity(
  source: SourceIdentityInput
): Promise<SourceIdentityDecision> {
  let lookups: IdentifierLookup[];
  try {
    lookups = suppliedLookups(source);
  } catch (error) {
    if (error instanceof AcademicIdentifierValidationError) {
      return {
        status: 'rejected',
        metadataAccuracy: 0,
        details: error.message,
        rejectedAsFabricated: false,
        rejectionReason: error.message,
        providerErrorCode: error.code
      };
    }
    return transientFailure(error);
  }

  if (!lookups.length) {
    try {
      const record = await searchCrossrefMetadata(source);
      if (!record) {
        return {
          status: 'unverified',
          metadataAccuracy: 0,
          details: 'No source identifier was supplied and Crossref metadata did not meet the required title/author/year match threshold.',
          rejectedAsFabricated: false
        };
      }
      const match = evaluateMatch(source, record);
      return {
        status: 'verified',
        provider: record.provider,
        verifiedIdentifier: record.identifier,
        matchScore: Math.round(match.score * 100),
        matchThreshold: Math.round(match.threshold * 100),
        metadataAccuracy: Math.round(match.score * 100),
        details: 'Crossref metadata matched by strict bibliographic thresholds; this does not establish peer review or full-text evidence.',
        rejectedAsFabricated: false,
        canonicalRecord: record
      };
    } catch (error) {
      return transientFailure(error);
    }
  }

  const settled = await Promise.allSettled(lookups.map(lookup => lookup.load()));
  const records: ProviderRecord[] = [];
  const failures: unknown[] = [];
  settled.forEach((result, index) => {
    if (result.status === 'fulfilled') records.push(result.value);
    else failures.push(result.reason);
  });

  const notFound = failures.find(error =>
    error instanceof AcademicProviderError && error.code === 'NOT_FOUND'
  );
  if (notFound) {
    const providerError = notFound as AcademicProviderError;
    return {
      status: 'rejected',
      provider: providerError.provider,
      metadataAccuracy: 0,
      details: providerError.provider + ' did not find the supplied identifier (' + providerError.code + ').',
      rejectedAsFabricated: true,
      rejectionReason: providerError.message,
      providerErrorCode: providerError.code,
      providerError: providerError.provider
    };
  }

  if (failures.length) return transientFailure(failures[0]);

  const decisions = records.map(record => ({ record, match: evaluateMatch(source, record) }));
  const mismatch = decisions.find(item => !item.match.matched);
  if (mismatch) {
    return {
      status: 'rejected',
      provider: mismatch.record.provider,
      verifiedIdentifier: mismatch.record.identifier,
      matchScore: Math.round(mismatch.match.score * 100),
      matchThreshold: Math.round(mismatch.match.threshold * 100),
      metadataAccuracy: Math.round(mismatch.match.score * 100),
      details: mismatch.record.provider + ' record does not match the submitted source metadata: ' + mismatch.match.details + '.',
      rejectedAsFabricated: true,
      rejectionReason: 'Provider identity and submitted bibliographic metadata conflict.',
      canonicalRecord: mismatch.record
    };
  }

  const canonical = records[0];
  const score = Math.min(...decisions.map(item => item.match.score));
  return {
    status: 'verified',
    provider: [...new Set(records.map(item => item.provider))].join(' + '),
    verifiedIdentifier: records.map(item => item.identifier).join('; '),
    matchScore: Math.round(score * 100),
    matchThreshold: Math.round(Math.max(...decisions.map(item => item.match.threshold)) * 100),
    metadataAccuracy: Math.round(score * 100),
    details: 'All supplied provider identifiers resolved and matched the bibliographic metadata; identity verification is not peer-review or evidence verification.',
    rejectedAsFabricated: false,
    canonicalRecord: canonical
  };
}
