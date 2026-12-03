import { enrichSourcesWithFullText } from './full-text-evidence.service';
import { sourceVerificationService } from './source-verification.service';

export interface DraftEvidenceCitation {
  sourceId: string;
  author: string;
  year: string;
  title: string;
  publisher: string;
  doi?: string;
  verifiedClaimText: string;
  evidenceUrl?: string;
  inTextMarker: string;
  footnote?: string;
}

export interface DraftEvidenceReport {
  status: 'verified' | 'partial' | 'no_verified_evidence' | 'no_claims' | 'unavailable';
  attemptedClaimCount: number;
  totalClaimCount: number;
  auditedClaimCount: number;
  notAuditedClaimCount: number;
  verifiedClaimCount: number;
  unverifiedClaimCount: number;
  candidateSourceCount: number;
  identityVerifiedSourceCount: number;
  exactTextMatchCoveragePercentage: number;
  verificationMethod: 'server_full_text_exact_normalized_claim_match';
  citations: Array<{
    sourceId: string;
    title: string;
    author: string;
    year: string;
    doi?: string;
    matchedClaim: string;
  }>;
  message: string;
}

export interface DraftEvidenceIntegrationResult {
  markdown: string;
  bibliographyMarkdown: string;
  report: DraftEvidenceReport;
}

interface OpenAlexWork {
  id?: string;
  doi?: string | null;
  title?: string | null;
  publication_year?: number | null;
  authorships?: Array<{ author?: { display_name?: string | null } }>;
  host_venue?: { display_name?: string | null };
  primary_location?: { source?: { display_name?: string | null }; landing_page_url?: string | null };
  best_oa_location?: { is_oa?: boolean; landing_page_url?: string | null };
  ids?: { pmid?: string | null; pmcid?: string | null };
}

interface DraftSourceCandidate {
  id: string;
  sourceId: string;
  title: string;
  author: string;
  authors: string[];
  year: string;
  publisher: string;
  doi: string;
  openAlexId: string;
  pmid?: string;
  pmcid?: string;
  sourceType: 'OpenAlex';
}

const MAX_SOURCE_CANDIDATES = 8;
const MAX_CLAIMS = 10;

function cleanDoi(value: string): string {
  return value
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;]+$/u, '');
}

function extractDoiList(text: string): string[] {
  const matches = text.match(/10\.\d{4,9}\/[A-Za-z0-9._;()/:+-]+/gu) || [];
  return [...new Set(matches.map(cleanDoi).filter(doi => /^10\.\d{4,9}\//u.test(doi)))].slice(0, MAX_SOURCE_CANDIDATES);
}

function normalizePubMedId(value?: string | null): string | undefined {
  const digits = String(value || '').match(/\d{1,12}/u)?.[0];
  return digits;
}

function normalizePmcId(value?: string | null): string | undefined {
  const match = String(value || '').match(/PMC\d{1,10}/iu)?.[0];
  return match?.toUpperCase();
}

function toCandidate(work: OpenAlexWork): DraftSourceCandidate | null {
  const workId = String(work.id || '').replace(/^https?:\/\/openalex\.org\//i, '').trim();
  const doi = cleanDoi(String(work.doi || ''));
  const title = String(work.title || '').trim();
  const authors = (work.authorships || [])
    .map(item => String(item.author?.display_name || '').trim())
    .filter(Boolean);
  const year = Number(work.publication_year);
  if (!/^W\d+$/u.test(workId) || !/^10\.\d{4,9}\//u.test(doi) ||
      !title || !authors.length || !Number.isInteger(year) || year < 1500 || year > 2100) {
    return null;
  }

  return {
    id: `openalex_${workId}`,
    sourceId: `openalex_${workId}`,
    title,
    author: authors.join(', '),
    authors,
    year: String(year),
    publisher: String(work.primary_location?.source?.display_name || work.host_venue?.display_name || '').trim(),
    doi,
    openAlexId: workId,
    pmid: normalizePubMedId(work.ids?.pmid),
    pmcid: normalizePmcId(work.ids?.pmcid),
    sourceType: 'OpenAlex'
  };
}

async function fetchOpenAlexWorkByDoi(doi: string): Promise<OpenAlexWork | null> {
  try {
    const url = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`;
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) return null;
    return await response.json() as OpenAlexWork;
  } catch {
    return null;
  }
}

async function discoverCandidates(
  query: string,
  customSourcesOnly: boolean,
  customSourcesText: string
): Promise<DraftSourceCandidate[]> {
  if (customSourcesOnly) {
    const dois = extractDoiList(customSourcesText);
    const works = await Promise.all(dois.map(fetchOpenAlexWorkByDoi));
    return works
      .filter((work): work is OpenAlexWork => Boolean(work))
      .map(toCandidate)
      .filter((candidate): candidate is DraftSourceCandidate => Boolean(candidate))
      .slice(0, MAX_SOURCE_CANDIDATES);
  }

  try {
    const url = new URL('https://api.openalex.org/works');
    url.searchParams.set('search', query.slice(0, 500));
    url.searchParams.set('filter', 'is_oa:true');
    url.searchParams.set('per-page', String(MAX_SOURCE_CANDIDATES));
    url.searchParams.set('select', 'id,doi,title,publication_year,authorships,host_venue,primary_location,best_oa_location,ids');

    const response = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) return [];
    const payload = await response.json() as { results?: OpenAlexWork[] };
    return (Array.isArray(payload.results) ? payload.results : [])
      .map(toCandidate)
      .filter((candidate): candidate is DraftSourceCandidate => Boolean(candidate))
      .slice(0, MAX_SOURCE_CANDIDATES);
  } catch {
    return [];
  }
}

function extractDraftClaims(markdown: string): { claims: string[]; totalCandidateCount: number } {
  const body = markdown
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/^\s{0,3}#{1,6}\s.*$/gmu, ' ')
    .replace(/^\s*>\s?/gmu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  const sentences = body.split(/(?<=[.!?؟؛…])\s+/u);
  const seen = new Set<string>();
  const claims: string[] = [];
  let totalCandidateCount = 0;

  for (const sentence of sentences) {
    const claim = sentence.trim();
    const wordCount = claim.split(/\s+/u).filter(Boolean).length;
    if (claim.length < 45 || claim.length > 500 || wordCount < 6 || wordCount > 60) continue;
    if (/\{\{CITE:|https?:\/\/|10\.\d{4,9}\//iu.test(claim)) continue;
    const key = claim.normalize('NFKC').toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    totalCandidateCount += 1;
    if (claims.length < MAX_CLAIMS) claims.push(claim);
  }
  return { claims, totalCandidateCount };
}

function toKurdishNumber(value: number): string {
  const digits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(value).replace(/\d/gu, digit => digits[Number(digit)]);
}

function authorLabel(authors: string[]): string {
  const first = authors[0] || 'نووسەری نادیار';
  const surname = first.split(/[\s,،]+/u).filter(Boolean).pop() || first;
  return authors.length > 1 ? `${surname} et al.` : surname;
}

function emptyReport(
  status: DraftEvidenceReport['status'],
  attemptedClaimCount: number,
  totalClaimCount: number,
  candidateSourceCount: number,
  message: string
): DraftEvidenceReport {
  return {
    status,
    attemptedClaimCount,
    totalClaimCount,
    auditedClaimCount: 0,
    notAuditedClaimCount: totalClaimCount,
    verifiedClaimCount: 0,
    unverifiedClaimCount: totalClaimCount,
    candidateSourceCount,
    identityVerifiedSourceCount: 0,
    exactTextMatchCoveragePercentage: 0,
    verificationMethod: 'server_full_text_exact_normalized_claim_match',
    citations: [],
    message
  };
}

export async function integrateDraftEvidence(params: {
  topic: string;
  draftMarkdown: string;
  citationStyle?: string;
  initialFootnoteNumber?: number;
  customSourcesOnly?: boolean;
  customSourcesText?: string;
}): Promise<DraftEvidenceIntegrationResult> {
  // Phase-8 placeholders are not verification receipts. Remove unresolved internal markers before claim matching.
  const originalMarkdown = params.draftMarkdown.replace(/\\{\\{CITE:[^}]+\\}\\}/gu, '');
  const selection = extractDraftClaims(originalMarkdown);
  const claims = selection.claims;
  const totalClaimCount = selection.totalCandidateCount;
  if (!totalClaimCount) {
    return {
      markdown: originalMarkdown,
      bibliographyMarkdown: '',
      report: emptyReport('no_claims', 0, 0, 0, 'هیچ ڕستەیەکی گونجاو بۆ پشکنینی بەڵگەی دەقی تەواو نەدۆزرایەوە.')
    };
  }

  const candidates = await discoverCandidates(
    params.topic,
    params.customSourcesOnly === true,
    String(params.customSourcesText || '')
  );
  if (!candidates.length) {
    const message = params.customSourcesOnly
      ? 'لە لیستی سەرچاوە تایبەتەکاندا DOI ـیەکی گونجاو نەدۆزرایەوە؛ هیچ Citation ـێکی خۆکار دروست نەکرا.'
      : 'سەرچاوەی OpenAlex ـی کراوە و خاوەن DOI نەدۆزرایەوە؛ هیچ Citation ـێکی پشتڕاستکراو دروست نەکرا.';
    return {
      markdown: originalMarkdown,
      bibliographyMarkdown: '',
      report: emptyReport('no_verified_evidence', 0, totalClaimCount, 0, message)
    };
  }

  try {
    const enrichedSources = await enrichSourcesWithFullText(candidates, claims);
    const verification = await sourceVerificationService.verifySources(enrichedSources, () => undefined as never);
    const eligibleReports = verification.citationEligibleSources
      .filter(report =>
        report.evidenceVerificationMethod === 'exact-normalized-claim-match' &&
        Boolean(report.verifiedClaimText?.trim())
      );

    let markdown = originalMarkdown;
    let footnoteNumber = Math.max(0, Number(params.initialFootnoteNumber) || 0);
    const citedClaims = new Set<string>();
    const inserted: DraftEvidenceCitation[] = [];

    for (const report of eligibleReports) {
      const claim = String(report.verifiedClaimText || '').trim();
      if (!claim || citedClaims.has(claim) || !markdown.includes(claim)) continue;

      const author = report.authors?.length ? report.authors : [report.author];
      const year = String(report.year || 'n.d.');
      const title = report.sourceTitle;
      const doi = String(report.doiOrIsbn || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
      const publisher = report.publisher || '';
      const isAuthorDate = /apa|harvard|author.?date/i.test(String(params.citationStyle || ''));

      let marker: string;
      let footnote: string | undefined;
      if (isAuthorDate) {
        marker = ` (${authorLabel(author)}، ${year})`;
      } else {
        footnoteNumber += 1;
        marker = `<sup>(${toKurdishNumber(footnoteNumber)})</sup>`;
        footnote = `(${toKurdishNumber(footnoteNumber)}) ${author.join('، ')} (${year})، *${title}*${publisher ? `، ${publisher}` : ''}${doi ? `، DOI: https://doi.org/${doi}` : ''}.`;
      }

      const index = markdown.indexOf(claim);
      markdown = markdown.slice(0, index) + claim + marker + markdown.slice(index + claim.length);
      citedClaims.add(claim);
      inserted.push({
        sourceId: report.sourceId,
        author: author.join(', '),
        year,
        title,
        publisher,
        doi: doi || undefined,
        verifiedClaimText: claim,
        evidenceUrl: (report as typeof report & { evidenceUrl?: string }).evidenceUrl,
        inTextMarker: marker.trim(),
        footnote
      });
    }

    const bibliographyLines = inserted.map((item, index) =>
      `${index + 1}. ${item.author} (${item.year}). *${item.title}*.${item.publisher ? ` ${item.publisher}.` : ''}${item.doi ? ` https://doi.org/${item.doi}` : ''}`
    );
    const bibliographyMarkdown = bibliographyLines.length
      ? `## سەرچاوە پشتڕاستکراوە بە بەڵگەی دەقی تەواو\n\n${bibliographyLines.join('\n')}`
      : '';

    const footnotes = inserted.map(item => item.footnote).filter((value): value is string => Boolean(value));
    if (footnotes.length) {
      markdown += `\n\n---\n**پەراوێزی بەڵگەی پشتڕاستکراو:**\n\n${footnotes.join('\n')}`;
    }

    const verifiedClaimCount = citedClaims.size;
    const notAuditedClaimCount = Math.max(0, totalClaimCount - claims.length);
    const coverage = Math.round((verifiedClaimCount / totalClaimCount) * 100);
    const status: DraftEvidenceReport['status'] = verifiedClaimCount === 0
      ? 'no_verified_evidence'
      : verifiedClaimCount === totalClaimCount ? 'verified' : 'partial';
    const message = verifiedClaimCount === 0
      ? `هیچ ڕستەیەک بە دەقی تەواوی سەرچاوەی پشتڕاستکراو نەگونجێنرا؛ ${notAuditedClaimCount} ڕستە لەبەر سنووری پشکنین هێشتا نەخرایە پشکنین.`
      : `${verifiedClaimCount} لە ${totalClaimCount} ڕستەی کاندید بە دەقی تەواو هاوتا بوو؛ ${notAuditedClaimCount} ڕستە لەبەر سنووری پشکنین هێشتا نەخرایە پشکنین.`;

    if (status !== 'verified') {
      markdown += '\n\n> ⚠️ پشکنینی بەڵگە: ' + message + ' ڕستە نەپشکنراوەکان Citationی پشتڕاستکراویان وەرنەگرتووە.';
    }

    const report: DraftEvidenceReport = {
      status,
      attemptedClaimCount: claims.length,
      totalClaimCount,
      auditedClaimCount: claims.length,
      notAuditedClaimCount,
      verifiedClaimCount,
      unverifiedClaimCount: totalClaimCount - verifiedClaimCount,
      candidateSourceCount: candidates.length,
      identityVerifiedSourceCount: verification.verifiedSources.length,
      exactTextMatchCoveragePercentage: coverage,
      verificationMethod: 'server_full_text_exact_normalized_claim_match',
      citations: inserted.map(item => ({
        sourceId: item.sourceId,
        title: item.title,
        author: item.author,
        year: item.year,
        doi: item.doi,
        matchedClaim: item.verifiedClaimText
      })),
      message
    };

    return { markdown, bibliographyMarkdown, report };
  } catch (error) {
    console.warn('[DraftEvidenceIntegration] Evidence check unavailable:', error);
    return {
      markdown: originalMarkdown,
      bibliographyMarkdown: '',
      report: emptyReport(
        'unavailable',
        0,
        totalClaimCount,
        candidates.length,
        'پشکنینی سەرچاوە و دەقی تەواو لە خزمەتگوزاریی دەرەکی بەردەست نەبوو؛ دەقەکە بەبێ Citation ـی نوێ پارێزرا.'
      )
    };
  }
}
