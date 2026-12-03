import '@angular/compiler';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AdaptiveCitationManager, type SourceItem } from '../../src/app/services/AdaptiveCitationManager.ts';
import { CitationVerificationTrackerService } from '../../src/app/services/citation-verification-tracker.service.ts';
import { SourceVerificationService } from '../../src/app/services/source-verification.service.ts';
import {
  calculateTitleSimilarity,
  fetchCrossrefVerification,
  fetchOpenAlexVerification
} from '../../src/app/services/source-verification-providers.helper.ts';

const source: SourceItem = {
  id: 'SRC-CANDIDATE',
  author: 'Jane Researcher',
  year: '2024',
  title: 'An Academic Study',
  publisherOrLocation: 'Journal of Applied Research',
  language: 'en',
  verificationOrigin: 'google_search_grounded'
};

test('tracker starts empty and does not seed fake verified references', () => {
  const tracker = new CitationVerificationTrackerService();
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verificationProgress(), 0);
  assert.equal(tracker.qualityMetrics().qualityScore, 0);
});

test('metadata-only recordVerification calls are downgraded to candidates', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordVerification(source);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 1);
  assert.equal(tracker.citationCandidates()[0]?.status, 'needs_verification');
  assert.equal(tracker.verificationProgress(), 0);
});

test('only a full-text verification receipt with citation eligibility enters verified citations', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordVerification({
    ...source,
    verificationStatus: 'full_text_verified',
    citationEligible: true,
    verificationReceiptId: 'evidence-receipt-001'
  });
  assert.equal(tracker.verifiedCitations().length, 1);
  assert.equal(tracker.verifiedCitations()[0]?.verificationReceiptId, 'evidence-receipt-001');
  assert.equal(tracker.verifiedCitations()[0]?.citationEligible, true);
  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verificationProgress(), 100);
});

test('promoting a candidate to fully verified does not double-count the verification attempt', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordCandidate(source);
  tracker.recordVerification({
    ...source,
    verificationStatus: 'full_text_verified',
    citationEligible: true,
    verificationReceiptId: 'evidence-receipt-promoted'
  });

  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verifiedCitations().length, 1);
  assert.equal(tracker.totalAttemptedCount(), 1);
  assert.equal(tracker.verificationProgress(), 100);
});

test('manually supplied alternative resolves the warning but is not falsely marked verified', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordRejection({
    id: 'rejection-001',
    author: 'Unknown Author',
    year: '2020',
    title: 'Missing Record',
    publisherOrLocation: 'Unknown Publisher',
    language: 'en'
  }, 'No provider match', 'missing_record');

  const result = tracker.resolveRejectionWithAlternative('rejection-001', {
    author: 'Jane Researcher',
    year: '2021',
    title: 'A Manually Supplied Academic Reference',
    publisherOrLocation: 'University Press',
    language: 'en'
  });

  assert.equal(result.success, true);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 1);
  assert.equal(tracker.citationCandidates()[0]?.verificationOrigin, 'user_supplied_unverified');
  assert.equal(tracker.rejectedCitations()[0]?.resolved, true);
  assert.equal(tracker.rejectedCitations()[0]?.alternativeProvided?.status, 'needs_verification');
});

test('AdaptiveCitationManager preserves an explicit warning instead of formatting an unverified source', () => {
  const tracker = new CitationVerificationTrackerService();
  const manager = new AdaptiveCitationManager('phd', tracker);
  const result = manager.registerAndFormatCitations(
    'Claim supported by {{CITE:SRC-CANDIDATE}}.',
    [source]
  );

  assert.ok(result.cleanMarkdown.includes('[پێویستی بە پشتڕاستکردنەوەی سەرچاوە: SRC-CANDIDATE]'));
  assert.equal(result.footnotesBlock, '');
  assert.equal(manager.getSources().length, 0);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.citationCandidates().length, 1);
});

test('AdaptiveCitationManager formats only a source with explicit full-text verification receipt', () => {
  const tracker = new CitationVerificationTrackerService();
  const manager = new AdaptiveCitationManager('phd', tracker);
  const eligible: SourceItem = {
    ...source,
    id: 'SRC-VERIFIED',
    verificationStatus: 'full_text_verified',
    citationEligible: true,
    verificationReceiptId: 'evidence-receipt-002'
  };

  const result = manager.registerAndFormatCitations(
    'Claim supported by {{CITE:SRC-VERIFIED}}.',
    [eligible]
  );

  assert.ok(result.cleanMarkdown.includes('<sup>(١)</sup>'));
  assert.ok(result.footnotesBlock.includes('Jane Researcher'));
  assert.equal(manager.getSources().length, 1);
  assert.equal(tracker.verifiedCitations().length, 1);
  assert.equal(tracker.citationCandidates().length, 0);
});

test('reset clears candidate, rejected, and verified state', () => {
  const tracker = new CitationVerificationTrackerService();
  tracker.recordCandidate(source);
  tracker.reset();
  assert.equal(tracker.citationCandidates().length, 0);
  assert.equal(tracker.verifiedCitations().length, 0);
  assert.equal(tracker.rejectedCitations().length, 0);
  assert.equal(tracker.totalAttemptedCount(), 0);
});

test('WriterAgent does not fabricate source years or promote discovery leads to verified library entries', () => {
  const writer = readFileSync('src/lib/gemini/WriterAgent.ts', 'utf8');
  const core = readFileSync('src/lib/gemini/CoreEngine.ts', 'utf8');

  assert.equal(writer.includes('year: "2024"'), false);
  assert.equal(writer.includes('|| "2024"'), false);
  assert.equal(writer.includes('verificationOrigin: "user_verified_library"'), false);
  assert.equal(writer.includes('verificationStatus: "registry_recorded"'), true);
  assert.equal(writer.includes('citationEligible: false'), true);
  assert.equal(writer.includes('User-supplied reference text — not independently verified'), true);
  assert.equal(core.includes('|| "Academic Press"'), false);
});


async function withFetchMock(
  handler: (input: any, init?: any) => Promise<Response>,
  run: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function crossrefItem(overrides: Record<string, unknown> = {}) {
  return {
    DOI: '10.1000/reliable-study',
    title: ['A Reliable Study of Academic Methods'],
    author: [{ given: 'Jane', family: 'Researcher' }],
    published: { 'date-parts': [[2021]] },
    'container-title': ['Journal of Reliable Research'],
    URL: 'https://doi.org/10.1000/reliable-study',
    ...overrides
  };
}

function openAlexItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'https://openalex.org/W123',
    doi: 'https://doi.org/10.1000/reliable-study',
    title: 'A Reliable Study of Academic Methods',
    authorships: [{ author: { display_name: 'Jane Researcher' } }],
    publication_year: 2021,
    primary_location: {
      source: { display_name: 'Journal of Reliable Research' },
      landing_page_url: 'https://example.org/reliable-study'
    },
    ...overrides
  };
}

test('legacy cached VERIFIED rows without identity scores are downgraded and persisted for review', () => {
  const runtime = globalThis as any;
  const previousWindow = runtime.window;
  const previousStorage = runtime.localStorage;
  const storage = new Map<string, string>();
  runtime.window = {};
  runtime.localStorage = {
    getItem: (key: string) => storage.get(key) || null,
    setItem: (key: string, value: string) => storage.set(key, String(value)),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear()
  };

  try {
    storage.set('MAM_VERIFIED_ACADEMIC_SOURCES', JSON.stringify([{
      id: 'legacy-verified',
      title: 'Legacy Source Title',
      authors: ['Legacy Author'],
      year: 2020,
      venue: 'Legacy Journal',
      url: '',
      provider: 'crossref',
      retrievalTime: '2025-01-01T00:00:00.000Z',
      status: 'VERIFIED',
      userApproved: true
    }]));

    const service = new SourceVerificationService();
    assert.equal(service.sources()[0]?.status, 'NEEDS_REVIEW');
    assert.equal(service.sources()[0]?.userApproved, false);
    assert.match(service.sources()[0]?.failureReason || '', /وەشانی پێشووی/);
    const persisted = JSON.parse(storage.get('MAM_VERIFIED_ACADEMIC_SOURCES') || '[]');
    assert.equal(persisted[0]?.status, 'NEEDS_REVIEW');
  } finally {
    if (previousWindow === undefined) delete runtime.window;
    else runtime.window = previousWindow;
    if (previousStorage === undefined) delete runtime.localStorage;
    else runtime.localStorage = previousStorage;
  }
});

test('bibliographic verification alone is not citation-eligible without server-verified claim evidence', () => {
  const service = new SourceVerificationService();
  const bibliographicOnly = {
    id: 'SRC-METADATA-ONLY',
    title: 'A Reliable Study of Academic Methods',
    authors: ['Jane Researcher'],
    year: 2021,
    venue: 'Journal of Reliable Research',
    doi: '10.1000/reliable-study',
    url: 'https://doi.org/10.1000/reliable-study',
    provider: 'crossref' as const,
    retrievalTime: new Date().toISOString(),
    status: 'VERIFIED' as const,
    identityMatchScore: 1,
    userApproved: true
  };

  const result = service.isEligibleForCitation(bibliographicOnly);
  assert.equal(result.eligible, false);
  assert.match(result.reason || '', /دەقی تەواو/);
});

test('citation eligibility requires server-verified full-text claim evidence and a receipt', () => {
  const service = new SourceVerificationService();
  const fullyGrounded = {
    id: 'SRC-FULLTEXT',
    title: 'A Reliable Study of Academic Methods',
    authors: ['Jane Researcher'],
    year: 2021,
    venue: 'Journal of Reliable Research',
    doi: '10.1000/reliable-study',
    url: 'https://doi.org/10.1000/reliable-study',
    provider: 'crossref' as const,
    retrievalTime: new Date().toISOString(),
    status: 'VERIFIED' as const,
    identityMatchScore: 1,
    userApproved: true,
    evidenceStatus: 'verified' as const,
    evidenceType: 'full-text' as const,
    evidenceProvenance: 'server-verified-fulltext' as const,
    evidenceVerificationMethod: 'exact-normalized-claim-match' as const,
    evidenceReceiptId: 'server-evidence-receipt-test',
    evidenceQuote: 'The exact supported claim is present in the retrieved full text.'
  };

  const result = service.isEligibleForCitation(fullyGrounded);
  assert.equal(result.eligible, true);
  assert.equal(result.source?.id, 'SRC-FULLTEXT');
});

test('a client-supplied provenance label without a receipt remains ineligible', () => {
  const service = new SourceVerificationService();
  const forged = {
    id: 'SRC-FORGED',
    title: 'A Reliable Study of Academic Methods',
    authors: ['Jane Researcher'],
    year: 2021,
    venue: 'Journal of Reliable Research',
    doi: '10.1000/reliable-study',
    url: 'https://doi.org/10.1000/reliable-study',
    provider: 'crossref' as const,
    retrievalTime: new Date().toISOString(),
    status: 'VERIFIED' as const,
    identityMatchScore: 1,
    userApproved: true,
    evidenceStatus: 'verified' as const,
    evidenceType: 'full-text' as const,
    evidenceProvenance: 'server-verified-fulltext' as const,
    evidenceVerificationMethod: 'exact-normalized-claim-match' as const,
    evidenceQuote: 'A client-provided statement without a server receipt.'
  };

  assert.equal(service.isEligibleForCitation(forged).eligible, false);
});

test('bibliographic title similarity normalizes punctuation but rejects unrelated titles', () => {
  assert.equal(calculateTitleSimilarity(
    'A Reliable Study: Academic Methods',
    'A Reliable Study — Academic Methods'
  ), 1);
  assert.ok(calculateTitleSimilarity(
    'A Reliable Study of Academic Methods',
    'Unrelated Marine Biology Survey'
  ) < 0.82);
});

test('Crossref chooses the best matching result instead of blindly taking the first', async () => {
  await withFetchMock(async () => new Response(JSON.stringify({
    message: {
      items: [
        crossrefItem({ DOI: '10.1000/unrelated', title: ['Unrelated Marine Biology Survey'] }),
        crossrefItem()
      ]
    }
  }), { status: 200 }), async () => {
    const result = await fetchCrossrefVerification('A Reliable Study of Academic Methods');
    assert.equal(result.status, 'VERIFIED');
    assert.equal(result.title, 'A Reliable Study of Academic Methods');
    assert.equal(result.doi, '10.1000/reliable-study');
    assert.equal(result.identityMatchScore, 1);
  });
});

test('Crossref metadata completeness cannot override a weak title identity match', async () => {
  await withFetchMock(async () => new Response(JSON.stringify({
    message: {
      items: [crossrefItem({ title: ['Unrelated Marine Biology Survey'] })]
    }
  }), { status: 200 }), async () => {
    const result = await fetchCrossrefVerification('A Reliable Study of Academic Methods');
    assert.equal(result.status, 'NEEDS_REVIEW');
    assert.ok((result.identityMatchScore || 0) < 0.82);
    assert.match(result.failureReason || '', /ناونیشانەکە/);
  });
});

test('OpenAlex metadata completeness cannot override a weak title identity match', async () => {
  await withFetchMock(async () => new Response(JSON.stringify({
    results: [openAlexItem({ title: 'Unrelated Marine Biology Survey' })]
  }), { status: 200 }), async () => {
    const result = await fetchOpenAlexVerification('A Reliable Study of Academic Methods');
    assert.equal(result.status, 'NEEDS_REVIEW');
    assert.ok((result.identityMatchScore || 0) < 0.82);
    assert.match(result.failureReason || '', /ناونیشانەکە/);
  });
});

test('DOI lookup must return the same DOI and cannot substitute the requested DOI', async () => {
  await withFetchMock(async () => new Response(JSON.stringify({
    message: crossrefItem({ DOI: '10.1000/different-doi' })
  }), { status: 200 }), async () => {
    const result = await fetchCrossrefVerification('10.1000/requested-doi');
    assert.equal(result.status, 'NEEDS_REVIEW');
    assert.equal(result.doi, '10.1000/different-doi');
    assert.equal(result.identityMatchScore, 0);
  });
});

test('custom source verification rejects supplied author and year mismatches', async () => {
  await withFetchMock(async () => new Response(JSON.stringify({
    message: { items: [crossrefItem()] }
  }), { status: 200 }), async () => {
    const service = new SourceVerificationService();
    const result = await service.verifyCustomUserSource({
      title: 'A Reliable Study of Academic Methods',
      author: 'Different Author',
      year: 2022
    });

    assert.equal(result.status, 'NEEDS_REVIEW');
    assert.equal(result.userApproved, false);
    assert.match(result.failureReason || '', /نووسەری سەرچاوە/);
    assert.match(result.failureReason || '', /ساڵی چاپ/);
  });
});
