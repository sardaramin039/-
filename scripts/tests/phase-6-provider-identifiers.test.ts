import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeDoi,
  normalizeIsbn,
  normalizeIssn,
  normalizePmid,
  normalizePmcid,
  normalizeOpenAlexId,
  AcademicIdentifierValidationError
} from '../../src/helpers/academic-identifiers.ts';
import {
  AcademicProviderError,
  requestProviderJson
} from '../../src/helpers/academic-provider-http.ts';
import {
  resolveDoiWithCrossref,
  lookupIsbnWithOpenLibrary,
  lookupIssnWithCrossref,
  lookupPmidWithNcbi,
  lookupPmcidWithEuropePmc,
  lookupOpenAlexWork
} from '../../src/helpers/academic-provider-adapters.ts';
import { resolveSourceIdentity } from '../../src/server/services/source-identity-verification.service.ts';
import { SourceVerificationService } from '../../src/server/services/source-verification.service.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function jsonResponse(value: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders }
  });
}

function installFetch(handler: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>): void {
  globalThis.fetch = handler as typeof fetch;
}

test('canonical academic identifiers normalize accepted forms and reject malformed forms', () => {
  assert.equal(normalizeDoi(' DOI: https://dx.doi.org/10.1000/AbC.Test. '), '10.1000/abc.test');
  assert.equal(normalizeIsbn('0-306-40615-2'), '0306406152');
  assert.equal(normalizeIsbn('978-0-306-40615-7'), '9780306406157');
  assert.equal(normalizeIssn('0378 5955'), '0378-5955');
  assert.equal(normalizePmid('PMID: 12345'), '12345');
  assert.equal(normalizePmid('https://pubmed.ncbi.nlm.nih.gov/12345/'), '12345');
  assert.equal(normalizePmcid('pmc123456'), 'PMC123456');
  assert.equal(normalizePmcid('https://pmc.ncbi.nlm.nih.gov/articles/PMC123456/'), 'PMC123456');
  assert.equal(normalizeOpenAlexId('https://openalex.org/w123456'), 'W123456');

  assert.throws(() => normalizeDoi('not-a-doi'), AcademicIdentifierValidationError);
  assert.throws(() => normalizeIsbn('978-ABC-0-30640615-7'), AcademicIdentifierValidationError);
  assert.throws(() => normalizeIsbn('978-0-306-40615-8'), AcademicIdentifierValidationError);
  assert.throws(() => normalizeIssn('0378-5954'), AcademicIdentifierValidationError);
  assert.throws(() => normalizePmid('PMID:12A45'), AcademicIdentifierValidationError);
  assert.throws(() => normalizePmcid('PMC-123456'), AcademicIdentifierValidationError);
  assert.throws(() => normalizeOpenAlexId('https://example.org/W123456'), AcademicIdentifierValidationError);
});

test('provider HTTP transport retries a transient status once and succeeds', async () => {
  let calls = 0;
  const delays: number[] = [];
  const result = await requestProviderJson<{ ready: boolean }>(
    'Crossref',
    'https://api.crossref.org/test',
    {
      maxRetries: 1,
      fetcher: async () => {
        calls++;
        return calls === 1
          ? jsonResponse({ error: 'busy' }, 503, { 'retry-after': '0' })
          : jsonResponse({ ready: true });
      },
      sleep: async milliseconds => { delays.push(milliseconds); }
    }
  );

  assert.deepEqual(result, { ready: true });
  assert.equal(calls, 2);
  assert.equal(delays.length, 1);
});

test('provider HTTP transport exposes provider-specific 404 errors without retrying', async () => {
  let calls = 0;
  await assert.rejects(
    requestProviderJson('OpenAlex', 'https://api.openalex.org/works/W404', {
      fetcher: async () => {
        calls++;
        return jsonResponse({ error: 'not found' }, 404);
      },
      sleep: async () => undefined
    }),
    (error: unknown) => {
      assert.ok(error instanceof AcademicProviderError);
      assert.equal(error.provider, 'OpenAlex');
      assert.equal(error.code, 'NOT_FOUND');
      assert.equal(error.status, 404);
      assert.equal(error.attempts, 1);
      assert.equal(error.retryable, false);
      return true;
    }
  );
  assert.equal(calls, 1);
});

test('provider HTTP transport retries timeout/network failures but keeps a bounded attempt count', async () => {
  let calls = 0;
  const result = await requestProviderJson<{ value: number }>(
    'NCBI PubMed',
    'https://eutils.ncbi.nlm.nih.gov/test',
    {
      maxRetries: 1,
      fetcher: async () => {
        calls++;
        if (calls === 1) throw new DOMException('request timed out', 'TimeoutError');
        return jsonResponse({ value: 7 });
      },
      sleep: async () => undefined
    }
  );
  assert.deepEqual(result, { value: 7 });
  assert.equal(calls, 2);

  await assert.rejects(
    requestProviderJson('Europe PMC', 'https://www.ebi.ac.uk/test', {
      maxRetries: 0,
      fetcher: async () => { throw new Error('connection reset'); },
      sleep: async () => undefined
    }),
    (error: unknown) => {
      assert.ok(error instanceof AcademicProviderError);
      assert.equal(error.provider, 'Europe PMC');
      assert.equal(error.code, 'NETWORK_ERROR');
      assert.equal(error.attempts, 1);
      return true;
    }
  );
});

test('provider HTTP transport rejects invalid JSON content types and oversized streamed bodies', async () => {
  await assert.rejects(
    requestProviderJson('Crossref', 'https://api.crossref.org/html', {
      fetcher: async () => new Response('<html/>', {
        status: 200,
        headers: { 'content-type': 'text/html' }
      })
    }),
    (error: unknown) => error instanceof AcademicProviderError && error.code === 'INVALID_RESPONSE'
  );

  await assert.rejects(
    requestProviderJson('OpenLibrary', 'https://openlibrary.org/large', {
      maxRetries: 0,
      maxResponseBytes: 16,
      fetcher: async () => jsonResponse({ payload: 'x'.repeat(100) })
    }),
    (error: unknown) => error instanceof AcademicProviderError && error.code === 'RESPONSE_TOO_LARGE'
  );
});

test('Crossref DOI adapter verifies the returned DOI and prefers publication year over deposit year', async () => {
  installFetch(async (input) => {
    assert.match(String(input), /\/works\/doi\/10\.1000%2Fabc/u);
    return jsonResponse({
      message: {
        DOI: '10.1000/ABC',
        title: ['A Valid Academic Study'],
        author: [{ given: 'Ada', family: 'Lovelace' }],
        publisher: 'Example Press',
        'container-title': ['Journal of Example Studies'],
        'published-online': { 'date-parts': [[2024, 2, 1]] },
        created: { 'date-parts': [[2026, 11, 1]] },
        URL: 'https://doi.org/10.1000/ABC'
      }
    });
  });

  const result = await resolveDoiWithCrossref('DOI: 10.1000/ABC');
  assert.equal(result.doi, '10.1000/abc');
  assert.equal(result.publishedYear, '2024');
  assert.equal(result.authors[0], 'Ada Lovelace');
});

test('Open Library ISBN and Crossref ISSN adapters return records only for the exact requested identifiers', async () => {
  installFetch(async (input) => {
    const url = String(input);
    if (url.includes('openlibrary.org/search.json')) {
      assert.match(url, /isbn%3A0306406152/u);
      return jsonResponse({
        docs: [{
          key: '/books/OL123M',
          title: 'A Book of Research',
          isbn: ['0306406152', '9780306406157'],
          author_name: ['Ada Lovelace'],
          publisher: ['Example Press'],
          publish_date: ['2020'],
          first_publish_year: 2020,
          number_of_pages_median: 240,
          cover_i: 12345
        }]
      });
    }
    if (url.includes('api.crossref.org/journals/0378-5955')) {
      return jsonResponse({
        message: {
          ISSN: ['0378-5955'],
          title: 'Journal of Example Studies',
          publisher: 'Example Press'
        }
      });
    }
    throw new Error('Unexpected URL: ' + url);
  });

  const book = await lookupIsbnWithOpenLibrary('0-306-40615-2');
  assert.equal(book.isbn, '0306406152');
  assert.equal(book.title, 'A Book of Research');

  const journal = await lookupIssnWithCrossref('0378 5955');
  assert.equal(journal.issn, '0378-5955');
  assert.equal(journal.journalTitle, 'Journal of Example Studies');
});

test('PubMed, Europe PMC, and OpenAlex adapters normalize and verify provider identifiers', async () => {
  installFetch(async input => {
    const url = String(input);
    if (url.includes('esummary.fcgi')) {
      return jsonResponse({
        result: {
          '12345': {
            uid: '12345',
            title: 'Peer Tutoring Improves Student Learning',
            pubdate: '2024 Jan',
            authors: [{ name: 'Ada Lovelace' }],
            fulljournalname: 'Journal of Learning Research'
          }
        }
      });
    }
    if (url.includes('/europepmc/webservices/rest/search')) {
      return jsonResponse({
        resultList: {
          result: [{
            pmcid: 'PMC123456',
            pmid: '12345',
            title: 'Peer Tutoring Improves Student Learning',
            authorString: 'Ada Lovelace',
            pubYear: '2024',
            journalInfo: { journal: { title: 'Journal of Learning Research' } }
          }]
        }
      });
    }
    if (url.includes('api.openalex.org/works/W123456')) {
      return jsonResponse({
        id: 'https://openalex.org/W123456',
        title: 'Peer Tutoring Improves Student Learning',
        publication_year: 2024,
        authorships: [{ author: { display_name: 'Ada Lovelace' } }],
        primary_location: { source: { display_name: 'Journal of Learning Research' } },
        ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/12345/', pmcid: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC123456/' }
      });
    }
    throw new Error('Unexpected URL: ' + url);
  });

  const pubmed = await lookupPmidWithNcbi('PMID:12345');
  const pmc = await lookupPmcidWithEuropePmc('pmc123456');
  const openAlex = await lookupOpenAlexWork('https://openalex.org/W123456');
  assert.equal(pubmed.pmid, '12345');
  assert.equal(pmc.pmcid, 'PMC123456');
  assert.equal(pmc.pmid, '12345');
  assert.equal(openAlex.openAlexId, 'W123456');
  assert.equal(openAlex.pmid, '12345');
  assert.equal(openAlex.pmcid, 'PMC123456');
});

test('source identity accepts matching PMID and OpenAlex records and returns provider match receipts', async () => {
  installFetch(async input => {
    const url = String(input);
    if (url.includes('esummary.fcgi')) {
      return jsonResponse({
        result: {
          '12345': {
            uid: '12345',
            title: 'Peer Tutoring Improves Student Learning',
            pubdate: '2024 Jan',
            authors: [{ name: 'Ada Lovelace' }],
            fulljournalname: 'Journal of Learning Research'
          }
        }
      });
    }
    if (url.includes('api.openalex.org/works/W123456')) {
      return jsonResponse({
        id: 'https://openalex.org/W123456',
        title: 'Peer Tutoring Improves Student Learning',
        publication_year: 2024,
        authorships: [{ author: { display_name: 'Ada Lovelace' } }],
        primary_location: { source: { display_name: 'Journal of Learning Research' } }
      });
    }
    throw new Error('Unexpected URL: ' + url);
  });

  const decision = await resolveSourceIdentity({
    title: 'Peer Tutoring Improves Student Learning',
    authors: ['Ada Lovelace'],
    year: '2024',
    pmid: '12345',
    openAlexId: 'W123456'
  });

  assert.equal(decision.status, 'verified');
  assert.equal(decision.matchScore, 100);
  assert.equal(decision.matchThreshold, 82);
  assert.equal(decision.provider, 'NCBI PubMed + OpenAlex');
});

test('source identity rejects a valid identifier when provider metadata conflicts with the submitted title', async () => {
  installFetch(async () => jsonResponse({
    result: {
      '12345': {
        uid: '12345',
        title: 'A Completely Different Article',
        pubdate: '2024 Jan',
        authors: [{ name: 'Ada Lovelace' }]
      }
    }
  }));

  const decision = await resolveSourceIdentity({
    title: 'Peer Tutoring Improves Student Learning',
    authors: ['Ada Lovelace'],
    year: '2024',
    pmid: '12345'
  });
  assert.equal(decision.status, 'rejected');
  assert.equal(decision.rejectedAsFabricated, false);
  assert.ok((decision.matchScore ?? 100) < 82);
});

test('source identity reports provider outages as unverified instead of fabricated', async () => {
  installFetch(async () => { throw new DOMException('timed out', 'TimeoutError'); });

  const decision = await resolveSourceIdentity({
    title: 'Peer Tutoring Improves Student Learning',
    pmid: '12345'
  });

  assert.equal(decision.status, 'unverified');
  assert.equal(decision.rejectedAsFabricated, false);
  assert.equal(decision.providerErrorCode, 'TIMEOUT');
});

test('ISSN verification requires journal context and does not compare against an article title', async () => {
  installFetch(async () => jsonResponse({
    message: {
      ISSN: ['0378-5955'],
      title: 'Journal of Example Studies',
      publisher: 'Example Press'
    }
  }));

  const withoutJournal = await resolveSourceIdentity({
    title: 'An article with a different title',
    issn: '0378-5955'
  });
  assert.equal(withoutJournal.status, 'unverified');
  assert.equal(withoutJournal.rejectedAsFabricated, false);

  const withJournal = await resolveSourceIdentity({
    title: 'An article with a different title',
    journal: 'Journal of Example Studies',
    publisher: 'Example Press',
    issn: '0378-5955'
  });
  assert.equal(withJournal.status, 'verified');
  assert.equal(withJournal.metadataAccuracy, 100);
});

test('multiple submitted identifiers must all resolve and agree before identity is verified', async () => {
  installFetch(async input => {
    const url = String(input);
    if (url.includes('esummary.fcgi')) {
      return jsonResponse({
        result: {
          '12345': {
            uid: '12345',
            title: 'Peer Tutoring Improves Student Learning',
            pubdate: '2024 Jan',
            authors: [{ name: 'Ada Lovelace' }]
          }
        }
      });
    }
    if (url.includes('openalex.org/works/W999999')) {
      return jsonResponse({ error: 'not found' }, 404);
    }
    throw new Error('Unexpected URL: ' + url);
  });

  const decision = await resolveSourceIdentity({
    title: 'Peer Tutoring Improves Student Learning',
    authors: ['Ada Lovelace'],
    year: '2024',
    pmid: '12345',
    openAlexId: 'W999999'
  });
  assert.equal(decision.status, 'rejected');
  assert.equal(decision.providerErrorCode, 'NOT_FOUND');
});

test('source verification caps external work at 20 sources and retains deferred records as unverified', async () => {
  let providerCalls = 0;
  installFetch(async () => {
    providerCalls++;
    return jsonResponse({ error: 'not found' }, 404);
  });

  const sources = Array.from({ length: 21 }, (_, index) => ({
    id: 'SRC-' + index,
    title: 'Academic study ' + index,
    pmid: String(100000 + index)
  }));
  const service = new SourceVerificationService();
  const result = await service.verifySources(sources, () => ({} as never));

  assert.equal(providerCalls, 20);
  assert.equal(result.allReports.length, 21);
  assert.equal(result.allReports[20]?.identityStatus, 'unverified');
  assert.equal(result.allReports[20]?.providerErrorCode, 'VERIFICATION_BATCH_LIMIT');
  assert.equal(result.unverifiedSources.length, 1);
});
