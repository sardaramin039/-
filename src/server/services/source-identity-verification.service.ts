import {
  evaluateSourceIdentityMatch,
  sourceAuthors,
  sourceYear,
  type SourceIdentityInput,
  type ProviderRecord
} from './source-identity-matching';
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
    encodeURIComponent(query) + '&rows=5' +
    (process.env['CROSSREF_MAILTO'] ? '&mailto=' + encodeURIComponent(process.env['CROSSREF_MAILTO'].trim()) : ''),
    {
      timeoutMs: 5000,
      maxRetries: 1,
      headers: { 'User-Agent': 'Mam-Professor-Academic-Platform/1.0' }
    });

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
    .map(record => ({ record, match: evaluateSourceIdentityMatch(source, record) }))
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
      const match = evaluateSourceIdentityMatch(source, record);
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
      details: providerError.provider + ' did not find the supplied identifier (' + providerError.code + '). The identity cannot be verified; absence from one provider alone is not proof of fabrication.',
      rejectedAsFabricated: false,
      rejectionReason: providerError.message,
      providerErrorCode: providerError.code,
      providerError: providerError.provider
    };
  }

  if (failures.length) return transientFailure(failures[0]);

  const decisions = records.map(record => ({ record, match: evaluateSourceIdentityMatch(source, record) }));
  const mismatch = decisions.find(item => !item.match.matched);
  if (mismatch) {
    if (
      mismatch.record.kind === 'ISSN' &&
      !String(source.journal || source.containerTitle || source.publicationTitle || '').trim()
    ) {
      return {
        status: 'unverified',
        provider: mismatch.record.provider,
        verifiedIdentifier: mismatch.record.identifier,
        matchScore: 0,
        matchThreshold: Math.round(mismatch.match.threshold * 100),
        metadataAccuracy: 0,
        details: 'The ISSN record was found, but the source did not provide a journal title to match it against.',
        rejectedAsFabricated: false,
        canonicalRecord: mismatch.record
      };
    }
    return {
      status: 'rejected',
      provider: mismatch.record.provider,
      verifiedIdentifier: mismatch.record.identifier,
      matchScore: Math.round(mismatch.match.score * 100),
      matchThreshold: Math.round(mismatch.match.threshold * 100),
      metadataAccuracy: Math.round(mismatch.match.score * 100),
      details: mismatch.record.provider + ' record does not match the submitted source metadata: ' + mismatch.match.details + '.',
      rejectedAsFabricated: false,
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
