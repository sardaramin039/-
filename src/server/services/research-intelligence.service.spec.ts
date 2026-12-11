import { afterEach, describe, expect, it } from 'vitest';
import { researchIntelligenceService } from './research-intelligence.service';
import { sourceVerificationService } from './source-verification.service';

const originalFetch = globalThis.fetch;
const originalGeminiKey = process.env['GEMINI_API_KEY'];

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalGeminiKey === undefined) delete process.env['GEMINI_API_KEY'];
  else process.env['GEMINI_API_KEY'] = originalGeminiKey;
});

function response(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

describe('research intelligence discovery', () => {
  it('uses Gemini Search Grounding discovery when Gemini API keys are configured', async () => {
    const { geminiSourcesService } = await import('./gemini-sources.service');
    const originalDiscover = geminiSourcesService.discoverAcademicSources.bind(geminiSourcesService);
    process.env['GEMINI_API_KEY'] = 'AIzaSyDummyKeyForUnitTestingOnly1234567890';

    geminiSourcesService.discoverAcademicSources = async () => ({
      success: true,
      query: 'کاریگەریی فێربوون',
      discoveredSources: [
        {
          id: 'GEMINI-GROUNDED-1',
          title: 'Gemini Discovered Academic Study',
          authors: [],
          year: 'n.d.',
          journalOrPublisher: '',
          doi: '10.1000/example',
          url: 'https://doi.org/10.1000/example',
          sourceType: 'report',
          citationAPA: '',
          citationHarvard: '',
          citationMLA: '',
          relevanceExplanation: 'Gemini grounded candidate',
          verificationStatus: 'retrieved-not-verified'
        },
        {
          id: 'GEMINI-GROUNDED-2',
          title: 'Gemini Discovered University Source',
          authors: [],
          year: 'n.d.',
          journalOrPublisher: '',
          url: 'https://example.edu/research',
          sourceType: 'report',
          citationAPA: '',
          citationHarvard: '',
          citationMLA: '',
          relevanceExplanation: 'Gemini grounded candidate',
          verificationStatus: 'retrieved-not-verified'
        }
      ],
      thematicSummary: 'Academic source discovery summary',
      suggestedKeywords: ['learning', 'education'],
      provider: 'Google Gemini Search Grounding'
    });

    try {
      const result = await researchIntelligenceService.discover(
        'کاریگەریی فێربوون',
        'دەروونناسی'
      );

      expect(result.providers).toContain('Google Gemini Search Grounding');
      expect(result.sources).toHaveLength(2);
      expect(result.sources[0]?.url).toBe('https://doi.org/10.1000/example');
      expect(result.sources[0]?.title).toBe('Gemini Discovered Academic Study');
      expect(result.sources[0]?.verificationStatus).toBe('retrieved-not-verified');
      expect(result.sources[0]?.authors).toEqual([]);
      expect(result.sources[0]?.year).toBe('n.d.');
    } finally {
      geminiSourcesService.discoverAcademicSources = originalDiscover;
    }
  });
});


import { academicSearchService } from '../../services/academic-search.service';

describe('research intelligence source deduplication', () => {
  it('keeps same-title records when authors match but publication years differ', async () => {
    delete process.env['GEMINI_API_KEY'];
    const originalFetch = globalThis.fetch;
    const originalSearchAll = academicSearchService.searchAll;
    academicSearchService.searchAll = async () => [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.includes('semanticscholar.org')) return response({});
      return response({
        data: [
          { paperId: 'P-2023', title: 'Same Study', authors: [{ name: 'Researcher' }], year: 2023, abstract: 'Evidence one' },
          { paperId: 'P-2024', title: 'Same Study', authors: [{ name: 'Researcher' }], year: 2024, abstract: 'Evidence two' }
        ]
      });
    }) as typeof fetch;

    try {
      const result = await researchIntelligenceService.discover('topic', 'discipline');

      expect(result.sources).toHaveLength(2);
      expect(result.sources.map(source => source.year)).toEqual(['2023', '2024']);
    } finally {
      globalThis.fetch = originalFetch;
      academicSearchService.searchAll = originalSearchAll;
    }
  });
});

describe('research intelligence verification flow', () => {
  it('verifies discovered candidates when no source records are provided', async () => {
    const originalDiscover = researchIntelligenceService.discover;
    const originalVerify = sourceVerificationService.verifySources;

    researchIntelligenceService.discover = async () => ({
      query: 'topic discipline',
      sources: [{
        id: 'S-DISC-1',
        title: 'Discovered Study',
        authors: ['Researcher'],
        year: '2025',
        sourceType: 'OpenAlex',
        url: 'https://openalex.org/W1',
        snippet: '',
        confidenceScore: 70,
        peerReviewed: false
      }],
      total: 1,
      providers: ['OpenAlex'],
      verificationPolicy: 'verified-only'
    });

    let verifiedInput: any[] = [];
    sourceVerificationService.verifySources = async (sources: any[]) => {
      verifiedInput = sources;
      return {
        verifiedSources: [{
          sourceId: 'S-DISC-1',
          sourceTitle: 'Discovered Study',
          author: 'Researcher',
          publisher: 'Journal',
          integrityScore: 80,
          trustLevel: 'C',
          existenceVerified: true,
          identityStatus: 'verified',
          evidenceStatus: 'not_available',
          citationEligible: false,
          metadataAccuracy: 100,
          peerReviewed: false,
          rejectedAsFabricated: false,
          kurdishVerificationDetails: 'verified identity'
        }],
        citationEligibleSources: [],
        rejectedSources: [],
        unverifiedSources: [],
        allReports: [],
        rejectedSourcesCount: 0
      };
    };

    const ai = {
      models: {
        generateContent: async () => ({ text: '{}' })
      }
    } as any;

    try {
      const result = await researchIntelligenceService.execute({
        topic: 'topic',
        discipline: 'discipline'
      }, () => ai);

      expect(verifiedInput).toHaveLength(1);
      expect(verifiedInput[0]?.id).toBe('S-DISC-1');
      expect(result.sourceVerification.received).toBe(1);
      expect(result.sourceVerification.identityVerified).toBe(1);
    } finally {
      researchIntelligenceService.discover = originalDiscover;
      sourceVerificationService.verifySources = originalVerify;
    }
  });
});


describe('research intelligence resilience', () => {
  it('keeps the audit usable when one AI analysis module fails', async () => {
    const originalDiscover = researchIntelligenceService.discover;
    const originalVerify = sourceVerificationService.verifySources;

    researchIntelligenceService.discover = async () => ({
      query: 'topic discipline',
      sources: [],
      total: 0,
      providers: [],
      verificationPolicy: 'verified-only'
    });

    sourceVerificationService.verifySources = async () => ({
      verifiedSources: [{
        sourceId: 'S-EVID-1',
        sourceTitle: 'Evidence Study',
        author: 'Researcher',
        publisher: 'Journal',
        integrityScore: 80,
        trustLevel: 'C',
        existenceVerified: true,
        identityStatus: 'verified',
        evidenceStatus: 'not_available',
        citationEligible: false,
        metadataAccuracy: 100,
        peerReviewed: false,
        rejectedAsFabricated: false,
        kurdishVerificationDetails: 'verified identity'
      }],
      citationEligibleSources: [],
      rejectedSources: [],
      unverifiedSources: [],
      allReports: [{
        sourceId: 'S-EVID-1',
        sourceTitle: 'Evidence Study',
        author: 'Researcher',
        publisher: 'Journal',
        integrityScore: 80,
        trustLevel: 'C',
        existenceVerified: true,
        identityStatus: 'verified',
        evidenceStatus: 'not_available',
        citationEligible: false,
        metadataAccuracy: 100,
        peerReviewed: false,
        rejectedAsFabricated: false,
        kurdishVerificationDetails: 'verified identity'
      }],
      rejectedSourcesCount: 0
    });

    let callCount = 0;
    const ai = {
      models: {
        generateContent: async () => {
          callCount++;
          if (callCount === 2) throw new Error('forced methodology failure');
          return { text: '{}' };
        }
      }
    } as any;

    try {
      const result = await researchIntelligenceService.execute({
        topic: 'topic',
        discipline: 'discipline'
      }, () => ai);

      expect(result.analysisStatus.planner).toBe('ok');
      expect(result.analysisStatus.methodology).toBe('degraded');
      expect(result.analysisStatus.factCheck).toBe('ok');
      expect(result.analysisStatus.consistency).toBe('ok');
      expect(result.methodology.status).toBe('review');
    } finally {
      researchIntelligenceService.discover = originalDiscover;
      sourceVerificationService.verifySources = originalVerify;
    }
  });
});


describe('claim to evidence linking', () => {
  it('links claims only to sources with evidence and never marks them verified', async () => {
    const originalDiscover = researchIntelligenceService.discover;
    const originalVerify = sourceVerificationService.verifySources;

    researchIntelligenceService.discover = async () => ({
      query: 'topic discipline',
      sources: [{
        id: 'S-EVID-1',
        title: 'Evidence Study',
        authors: ['Researcher'],
        year: '2025',
        sourceType: 'OpenAlex',
        url: 'https://openalex.org/W1',
        snippet: '',
        evidenceText: 'peer tutoring improves academic achievement among students',
        evidenceType: 'abstract',
        evidenceUrl: 'https://example.org/evidence',
        confidenceScore: 70,
        peerReviewed: false
      }],
      total: 1,
      providers: ['OpenAlex'],
      verificationPolicy: 'verified-only'
    });

    sourceVerificationService.verifySources = async () => ({
      verifiedSources: [{
        sourceId: 'S-EVID-1',
        sourceTitle: 'Evidence Study',
        author: 'Researcher',
        publisher: 'Journal',
        integrityScore: 80,
        trustLevel: 'C',
        existenceVerified: true,
        identityStatus: 'verified',
        evidenceStatus: 'not_available',
        citationEligible: false,
        metadataAccuracy: 100,
        peerReviewed: false,
        rejectedAsFabricated: false,
        kurdishVerificationDetails: 'verified identity'
      }],
      citationEligibleSources: [],
      rejectedSources: [],
      unverifiedSources: [],
      allReports: [{
        sourceId: 'S-EVID-1',
        sourceTitle: 'Evidence Study',
        author: 'Researcher',
        publisher: 'Journal',
        integrityScore: 80,
        trustLevel: 'C',
        existenceVerified: true,
        identityStatus: 'verified',
        evidenceStatus: 'not_available',
        citationEligible: false,
        metadataAccuracy: 100,
        peerReviewed: false,
        rejectedAsFabricated: false,
        kurdishVerificationDetails: 'verified identity'
      }],
      rejectedSourcesCount: 0
    });

    const ai = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            claims: [{
              claim: 'peer tutoring improves academic achievement among students'
            }]
          })
        })
      }
    } as any;

    try {
      const result = await researchIntelligenceService.execute({
        topic: 'topic',
        discipline: 'discipline',
        draftText: 'peer tutoring improves academic achievement among students'
      }, () => ai);

      expect(result.evidenceLinks).toHaveLength(1);
      expect(result.evidenceLinks[0]?.sourceId).toBe('S-EVID-1');
      expect(result.evidenceLinks[0]?.overlapScore).toBeGreaterThanOrEqual(70);
      expect(result.evidenceLinks[0]?.verificationStatus).toBe('unverified');
      expect(result.evidenceLinks[0]?.claimCitationEligible).toBe(false);
      expect(result.evidenceLinks[0]?.evidenceUrl).toBe('https://example.org/evidence');
      expect(result.evidenceLinks[0]?.evidenceType).toBe('abstract');
      expect(result.evidenceLinks[0]?.provider).toBe('OpenAlex');
      expect(result.evidenceLinks[0]?.evidenceProvenance).toBe('unknown');
      expect(result.evidenceLinks[0]?.evidenceFingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(result.sourceVerification.citationEligible).toBe(0);
    } finally {
      researchIntelligenceService.discover = originalDiscover;
      sourceVerificationService.verifySources = originalVerify;
    }
  });
});


describe('strict citation evidence gate', () => {
  it('allows citation eligibility only for server-verified full text', async () => {
    const originalDiscover = researchIntelligenceService.discover;
    const originalVerify = sourceVerificationService.verifySources;

    researchIntelligenceService.discover = async () => ({
      query: 'topic discipline',
      sources: [{
        id: 'S-FULL-1',
        title: 'Full Text Study',
        authors: ['Researcher'],
        year: '2025',
        sourceType: 'OpenAlex',
        url: 'https://example.org/full',
        snippet: '',
        evidenceText: 'peer tutoring improves academic achievement among students',
        evidenceType: 'full-text',
        evidenceProvenance: 'server-verified-fulltext',
        evidenceUrl: 'https://example.org/full',
        confidenceScore: 90,
        peerReviewed: false
      }],
      total: 1,
      providers: ['OpenAlex'],
      verificationPolicy: 'verified-only'
    });

    sourceVerificationService.verifySources = async () => ({
      verifiedSources: [{
        sourceId: 'S-FULL-1',
        sourceTitle: 'Full Text Study',
        author: 'Researcher',
        publisher: 'Journal',
        integrityScore: 90,
        trustLevel: 'C',
        existenceVerified: true,
        identityStatus: 'verified',
        evidenceStatus: 'verified',
        citationEligible: true,
        evidenceType: 'full-text',
        evidenceProvenance: 'server-verified-fulltext',
        metadataAccuracy: 100,
        peerReviewed: false,
        rejectedAsFabricated: false,
        kurdishVerificationDetails: 'verified full text'
      }],
      citationEligibleSources: [{
        sourceId: 'S-FULL-1',
        sourceTitle: 'Full Text Study',
        author: 'Researcher',
        publisher: 'Journal',
        integrityScore: 90,
        trustLevel: 'C',
        existenceVerified: true,
        identityStatus: 'verified',
        evidenceStatus: 'verified',
        citationEligible: true,
        evidenceType: 'full-text',
        evidenceProvenance: 'server-verified-fulltext',
        metadataAccuracy: 100,
        peerReviewed: false,
        rejectedAsFabricated: false,
        kurdishVerificationDetails: 'verified full text'
      }],
      rejectedSources: [],
      unverifiedSources: [],
      allReports: [{
        sourceId: 'S-FULL-1',
        sourceTitle: 'Full Text Study',
        author: 'Researcher',
        publisher: 'Journal',
        integrityScore: 90,
        trustLevel: 'C',
        existenceVerified: true,
        identityStatus: 'verified',
        evidenceStatus: 'verified',
        citationEligible: true,
        evidenceType: 'full-text',
        evidenceProvenance: 'server-verified-fulltext',
        metadataAccuracy: 100,
        peerReviewed: false,
        rejectedAsFabricated: false,
        kurdishVerificationDetails: 'verified full text'
      }],
      rejectedSourcesCount: 0
    });

    const ai = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            claims: [{
              claim: 'peer tutoring improves academic achievement among students'
            }]
          })
        })
      }
    } as any;

    try {
      const result = await researchIntelligenceService.execute({
        topic: 'topic',
        discipline: 'discipline',
        draftText: 'peer tutoring improves academic achievement among students'
      }, () => ai);

      expect(result.evidenceLinks[0]?.claimCitationEligible).toBe(true);
      expect(result.evidenceLinks[0]?.evidenceType).toBe('full-text');
      expect(result.evidenceLinks[0]?.evidenceProvenance).toBe('server-verified-fulltext');
    } finally {
      researchIntelligenceService.discover = originalDiscover;
      sourceVerificationService.verifySources = originalVerify;
    }
  });
});
