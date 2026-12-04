import { GoogleGenAI } from '@google/genai';
import { isServerVerifiedFullTextSource, preserveServerVerifiedFullText } from './full-text-evidence.service';
import { resolveSourceIdentity } from './source-identity-verification.service';
import type { SourceIdentityInput } from './source-identity-matching';
import {
  assessEvidenceVerification,
  isCitationEligibleEvidence,
  readEvidence
} from './evidence-verification-policy';
import type {
  EvidenceProvenance,
  EvidenceType,
  EvidenceVerificationStatus
} from './evidence-verification-policy';

export {
  assessEvidenceVerification,
  isCitationEligibleEvidence
} from './evidence-verification-policy';
export type {
  EvidenceProvenance,
  EvidenceType,
  EvidenceVerificationStatus
} from './evidence-verification-policy';

export type TrustLevel = 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
export type IdentityVerificationStatus = 'verified' | 'unverified' | 'rejected';

export interface SourceVerificationReport {
  sourceId: string;
  sourceTitle: string;
  author: string;
  authors?: string[];
  year?: string;
  publisher: string;
  doiOrIsbn?: string;
  integrityScore: number;
  trustLevel: TrustLevel;
  existenceVerified: boolean;
  identityStatus: IdentityVerificationStatus;
  identityProvider?: string;
  verifiedIdentifier?: string;
  identityMatchScore?: number;
  identityMatchThreshold?: number;
  providerErrorCode?: string;
  providerError?: string;
  evidenceStatus: EvidenceVerificationStatus;
  citationEligible: boolean;
  evidenceVerificationMethod?: 'exact-normalized-claim-match';
  evidenceText?: string;
  verifiedClaimText?: string;
  evidenceUrl?: string;
  evidenceType?: EvidenceType;
  evidenceProvenance?: EvidenceProvenance;
  pageNumber?: string | number | null;
  metadataAccuracy: number;
  peerReviewed: boolean;
  rejectedAsFabricated: boolean;
  rejectionReasonKurdish?: string;
  kurdishVerificationDetails: string;
}

export interface CitationEligibleSource extends SourceVerificationReport {
  citationEligible: true;
  identityStatus: 'verified';
  evidenceStatus: 'verified';
}

type InputSource = SourceIdentityInput & {
  claimText?: string;
  evidenceText?: string;
  evidenceUrl?: string;
  content?: string;
  fullText?: string;
  text?: string;
  chunkText?: string;
  evidenceType?: EvidenceType;
  evidenceProvenance?: EvidenceProvenance;
  pageNumber?: string | number | null;
};

function sourceAuthorList(source: InputSource): string[] {
  if (Array.isArray(source.authors)) {
    return source.authors.map(author => String(author || '').trim()).filter(Boolean);
  }
  return source.author ? [source.author.trim()].filter(Boolean) : [];
}

function sourceAuthorString(source: InputSource): string {
  return sourceAuthorList(source).join(', ');
}

function buildBaseReport(
  source: InputSource,
  sourceId: string,
  identityStatus: IdentityVerificationStatus,
  integrityScore: number,
  trustLevel: TrustLevel,
  metadataAccuracy: number,
  details: string,
  rejectedAsFabricated = false,
  rejectionReasonKurdish?: string,
  identity?: {
    provider?: string;
    verifiedIdentifier?: string;
    matchScore?: number;
    matchThreshold?: number;
    providerErrorCode?: string;
    providerError?: string;
  }
): SourceVerificationReport {
  const suppliedEvidenceText = readEvidence(source);
  // Only object identity registered by the server full-text retriever can prove provenance.
  const serverRetrievedFullText = isServerVerifiedFullTextSource(source) && Boolean(suppliedEvidenceText);
  const assessedEvidence: ReturnType<typeof assessEvidenceVerification> = serverRetrievedFullText
    ? assessEvidenceVerification(source)
    : { status: suppliedEvidenceText ? 'unverified' : 'not_available' };
  const evidenceStatus: EvidenceVerificationStatus = assessedEvidence.status;
  const evidenceType: EvidenceType = serverRetrievedFullText
    ? 'full-text'
    : suppliedEvidenceText ? 'snippet' : source.evidenceType === 'abstract' ? 'abstract' : 'snippet';
  const evidenceProvenance: EvidenceProvenance = serverRetrievedFullText
    ? 'server-verified-fulltext'
    : suppliedEvidenceText ? 'user-supplied-content' : 'unknown';
  const citationEligible =
    identityStatus === 'verified' &&
    serverRetrievedFullText &&
    isCitationEligibleEvidence(
      evidenceStatus,
      Boolean(suppliedEvidenceText),
      evidenceType,
      evidenceProvenance
    );

  return {
    sourceId,
    sourceTitle: source.title,
    author: sourceAuthorString(source) || 'نادیار',
    authors: sourceAuthorList(source),
    year: source.year ? String(source.year) : undefined,
    publisher: source.publisher || 'نادیار',
    doiOrIsbn: source.doi || source.isbn || source.issn || source.pmid || source.pmcid || source.openAlexId || undefined,
    integrityScore,
    trustLevel,
    existenceVerified: identityStatus === 'verified',
    identityStatus,
    identityProvider: identity?.provider,
    verifiedIdentifier: identity?.verifiedIdentifier,
    identityMatchScore: identity?.matchScore,
    identityMatchThreshold: identity?.matchThreshold,
    providerErrorCode: identity?.providerErrorCode,
    providerError: identity?.providerError,
    evidenceStatus,
    citationEligible,
    evidenceVerificationMethod: serverRetrievedFullText ? assessedEvidence.method : undefined,
    evidenceText: suppliedEvidenceText || undefined,
    verifiedClaimText: evidenceStatus === 'verified' && serverRetrievedFullText ? source.claimText : undefined,
    evidenceUrl: serverRetrievedFullText ? source.evidenceUrl : undefined,
    evidenceType,
    evidenceProvenance,
    pageNumber: source.pageNumber ?? null,
    metadataAccuracy,
    peerReviewed: false,
    rejectedAsFabricated,
    rejectionReasonKurdish,
    kurdishVerificationDetails: details
  };
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  const batchSize = Math.max(1, Math.floor(concurrency));
  for (let offset = 0; offset < items.length; offset += batchSize) {
    const batch = items.slice(offset, offset + batchSize);
    const resolved = await Promise.all(
      batch.map((item, index) => mapper(item, offset + index))
    );
    resolved.forEach((result, index) => {
      results[offset + index] = result;
    });
  }
  return results;
}

export class SourceVerificationService {
  public async verifySources(
    sources: InputSource[],
    _getGeminiClient: () => GoogleGenAI
  ): Promise<{
    verifiedSources: SourceVerificationReport[];
    citationEligibleSources: CitationEligibleSource[];
    rejectedSources: SourceVerificationReport[];
    unverifiedSources: SourceVerificationReport[];
    allReports: SourceVerificationReport[];
    rejectedSourcesCount: number;
  }> {
    const uniqueSources = sources.filter(
      source => source && typeof source.title === 'string'
    );

    // Bound external identity lookups per call and limit concurrent source batches.
    // Inputs beyond the processing budget remain visible as unverified, never silently dropped.
    const MAX_SOURCES_PER_VERIFICATION = 20;
    const candidates = uniqueSources.slice(0, MAX_SOURCES_PER_VERIFICATION);
    const deferredSources = uniqueSources.slice(MAX_SOURCES_PER_VERIFICATION);
    const reports = await mapWithConcurrency(
      candidates,
      4,
      async (source): Promise<SourceVerificationReport> => {
      const sourceId = String(
        source.id || source.sourceId || source.doi || source.isbn ||
        source.issn || source.pmid || source.pmcid || source.openAlexId || source.title
      ).trim();
      const identity = await resolveSourceIdentity(source);
      const identityStatus = identity.status;
      const canonical = identity.canonicalRecord;
      const canonicalSource: InputSource = identityStatus === 'verified' && canonical
        ? preserveServerVerifiedFullText(source, {
            ...source,
            title: canonical.kind === 'ISSN' ? source.title : canonical.title,
            author: canonical.authors.join(', ') || source.author,
            authors: canonical.authors.length ? canonical.authors : sourceAuthorList(source),
            year: canonical.year || source.year,
            publisher: canonical.publisher || source.publisher,
            journal: canonical.journal || source.journal,
            doi: canonical.doi || source.doi,
            isbn: canonical.isbn || source.isbn,
            issn: canonical.issn || source.issn,
            pmid: canonical.pmid || source.pmid,
            pmcid: canonical.pmcid || source.pmcid,
            openAlexId: canonical.openAlexId || source.openAlexId
          })
        : source;

      const details = identityStatus === 'verified'
        ? 'ناسنامەی سەرچاوە بە دابینکەری دەرەکی و پێوەری هاوتایی metadata پشتڕاستکرایەوە؛ ئەمە بەڵگەی peer-review یان بەڵگەی دەقی تەواو نییە.'
        : identityStatus === 'rejected'
          ? 'ناسنامەی سەرچاوە ڕەتکرایەوە، چونکە ناسێنەر یان metadata لەگەڵ تۆماری دابینکەر ناگونجێت. ' + identity.details
          : 'ناسنامەی سەرچاوە پشتڕاست نەکراوەتەوە؛ دابینکەر یان زانیاریی metadata بەردەست نەبوو. ' + identity.details;

      return buildBaseReport(
        canonicalSource,
        sourceId,
        identityStatus,
        0,
        identityStatus === 'verified' ? 'C' : identityStatus === 'rejected' ? 'F' : 'D',
        identity.metadataAccuracy,
        details,
        identity.rejectedAsFabricated,
        identity.rejectionReason,
        {
          provider: identity.provider,
          verifiedIdentifier: identity.verifiedIdentifier,
          matchScore: identity.matchScore,
          matchThreshold: identity.matchThreshold,
          providerErrorCode: identity.providerErrorCode,
          providerError: identity.providerError
        }
      );
      }
    );

    const deferredReports = deferredSources.map(source => {
      const sourceId = String(
        source.id || source.sourceId || source.doi || source.isbn ||
        source.issn || source.pmid || source.pmcid || source.openAlexId || source.title
      ).trim();
      return buildBaseReport(
        source,
        sourceId,
        'unverified',
        0,
        'D',
        0,
        'سنووری پشتڕاستکردنەوەی هەر داواکاری ٢٠ سەرچاوەیە؛ ئەم تۆمارە نەخرایە پشکنینی دابینکەر و نابێت وەک Verified بەکاربهێنرێت.',
        false,
        undefined,
        {
          providerErrorCode: 'VERIFICATION_BATCH_LIMIT',
          providerError: 'source verification processing budget'
        }
      );
    });
    reports.push(...deferredReports);

    const verifiedSources = reports.filter(
      report => report.identityStatus === 'verified' && !report.rejectedAsFabricated
    );
    const citationEligibleSources = reports.filter(
      (report): report is CitationEligibleSource => report.citationEligible
    );
    const rejectedSources = reports.filter(report => report.identityStatus === 'rejected');
    const unverifiedSources = reports.filter(report => report.identityStatus === 'unverified');

    return {
      verifiedSources,
      citationEligibleSources,
      rejectedSources,
      unverifiedSources,
      allReports: reports,
      rejectedSourcesCount: rejectedSources.length
    };
  }
}

export const sourceVerificationService = new SourceVerificationService();
