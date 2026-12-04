import test from 'node:test';
import assert from 'node:assert/strict';
import { integrateDraftEvidence } from '../../src/server/services/draft-evidence-integration.service.ts';

const claim = 'A controlled educational intervention improved student engagement.';
const draft = `### Evidence-based learning\n\n${claim}`;

const openAlexWork = {
  id: 'https://openalex.org/W123456789',
  doi: 'https://doi.org/10.1000/example-study',
  title: 'A Controlled Educational Intervention',
  publication_year: 2021,
  authorships: [{ author: { display_name: 'Jane Researcher' } }],
  best_oa_location: {
    is_oa: true,
    landing_page_url: 'https://example.org/article'
  },
  ids: {
    pmid: '123456',
    pmcid: 'PMC123456'
  }
};

function crossrefResponse() {
  return new Response(JSON.stringify({
    message: {
      title: ['A Controlled Educational Intervention'],
      author: [{ given: 'Jane', family: 'Researcher' }],
      publisher: 'Example Academic Press',
      'container-title': ['Journal of Evidence-Based Learning'],
      DOI: '10.1000/example-study',
      created: { 'date-parts': [[2021, 2, 1]] },
      URL: 'https://doi.org/10.1000/example-study'
    }
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

function installEvidenceNetworkMock(fullText: string): () => void {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('https://api.openalex.org/works?')) {
      return new Response(JSON.stringify({ results: [openAlexWork] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (url.startsWith('https://api.openalex.org/works/W123456789')) {
      return new Response(JSON.stringify({
        id: openAlexWork.id,
        doi: openAlexWork.doi,
        title: openAlexWork.title,
        publication_year: openAlexWork.publication_year,
        authorships: openAlexWork.authorships,
        primary_location: { source: { display_name: 'Journal of Evidence-Based Learning' } },
        ids: openAlexWork.ids
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('esummary.fcgi')) {
      return new Response(JSON.stringify({
        result: {
          '123456': {
            uid: '123456',
            title: openAlexWork.title,
            pubdate: '2021 Feb',
            authors: [{ name: 'Jane Researcher' }],
            fulljournalname: 'Journal of Evidence-Based Learning'
          }
        }
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.startsWith('https://www.ebi.ac.uk/')) {
      if (url.includes('/search?')) {
        return new Response(JSON.stringify({
          resultList: { result: [{
            pmcid: 'PMC123456',
            pmid: '123456',
            title: openAlexWork.title,
            authorString: 'Jane Researcher',
            pubYear: '2021',
            journalInfo: { journal: { title: 'Journal of Evidence-Based Learning' } },
            isOpenAccess: 'Y'
          }] }
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/PMC123456/fullTextXML')) {
        return new Response(
          `<article><body><sec><p>${fullText}</p><p>Methods and results are described in the full article.</p></sec></body></article>`,
          { status: 200, headers: { 'content-type': 'application/xml' } }
        );
      }
    }
    if (url.includes('api.crossref.org/works/')) return crossrefResponse();
    throw new Error(`Unexpected evidence lookup URL: ${url}`);
  }) as typeof fetch;

  return () => { globalThis.fetch = previousFetch; };
}

test('adds a citation only when the exact draft claim is present in server-retrieved full text', async () => {
  const restore = installEvidenceNetworkMock(
    `Introduction. ${claim} Further methodological details follow.`
  );
  try {
    const result = await integrateDraftEvidence({
      topic: 'Educational intervention and student engagement',
      draftMarkdown: draft,
      citationStyle: 'apa'
    });

    assert.equal(result.report.status, 'verified');
    assert.equal(result.report.attemptedClaimCount, 1);
    assert.equal(result.report.verifiedClaimCount, 1);
    assert.equal(result.report.exactTextMatchCoveragePercentage, 100);
    assert.equal(result.report.citations.length, 1);
    assert.ok(result.markdown.includes(`${claim} (Researcher، 2021)`));
    assert.ok(!result.markdown.includes('{{CITE:oa_1}}'));
    assert.ok(result.bibliographyMarkdown.includes('https://doi.org/10.1000/example-study'));
  } finally {
    restore();
  }
});

test('does not add a citation when the retrieved full text does not contain the draft claim', async () => {
  const restore = installEvidenceNetworkMock(
    'Introduction. A different study examined unrelated marine biology outcomes. Methods and results follow.'
  );
  try {
    const result = await integrateDraftEvidence({
      topic: 'Educational intervention and student engagement',
      draftMarkdown: draft,
      citationStyle: 'chicago'
    });

    assert.equal(result.report.status, 'no_verified_evidence');
    assert.equal(result.report.verifiedClaimCount, 0);
    assert.equal(result.report.citations.length, 0);
    assert.equal(result.bibliographyMarkdown, '');
    assert.ok(!result.markdown.includes('<sup>'));
    assert.ok(!result.markdown.includes('{{CITE:oa_1}}'));
    assert.ok(result.markdown.includes('هیچ ڕستەیەک'));
  } finally {
    restore();
  }
});

test('reports claims outside the ten-claim audit limit as not audited', async () => {
  const claims = Array.from({ length: 11 }, (_, index) =>
    `The controlled educational intervention improved student engagement in participating schools for outcome ${index + 1}.`
  );
  const restore = installEvidenceNetworkMock(
    `Introduction. ${claims.join(' ')} Methods and results are described in the full article.`
  );

  try {
    const result = await integrateDraftEvidence({
      topic: 'Educational intervention and student engagement',
      draftMarkdown: `### Evidence-based learning\n\n${claims.join(' ')}`,
      citationStyle: 'apa'
    });

    assert.equal(result.report.totalClaimCount, 11);
    assert.equal(result.report.auditedClaimCount, 10);
    assert.equal(result.report.notAuditedClaimCount, 1);
    assert.equal(result.report.status, 'partial');
    assert.equal(result.report.verifiedClaimCount, 1);
    assert.ok(result.report.message.includes('1 ڕستە'));
  } finally {
    restore();
  }
});

test('respects a locked user source list and does not perform general OpenAlex discovery without a DOI', async () => {
  const previousFetch = globalThis.fetch;
  let openAlexSearchCalls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith('https://api.openalex.org/works?')) {
      openAlexSearchCalls++;
      return new Response(JSON.stringify({ results: [openAlexWork] }), { status: 200 });
    }
    throw new Error(`Unexpected network request: ${url}`);
  }) as typeof fetch;

  try {
    const result = await integrateDraftEvidence({
      topic: 'Educational intervention and student engagement',
      draftMarkdown: draft,
      customSourcesOnly: true,
      customSourcesText: 'Jane Researcher (2021). A Controlled Educational Intervention. Example Academic Press.'
    });

    assert.equal(openAlexSearchCalls, 0);
    assert.equal(result.report.status, 'no_verified_evidence');
    assert.equal(result.report.verifiedClaimCount, 0);
    assert.ok(result.report.message.includes('DOI'));
    assert.equal(result.bibliographyMarkdown, '');
  } finally {
    globalThis.fetch = previousFetch;
  }
});
