import '@angular/compiler';
import assert from 'node:assert/strict';
import { createServer, type AddressInfo } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Injector, runInInjectionContext } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import express from 'express';
import { from } from 'rxjs';
import test from 'node:test';

import { DraftEvidenceAuditService } from '../../src/app/services/draft-evidence-audit.service.ts';
import { createGeminiEvolutionRouter } from '../../src/server/routes/gemini-evolution.routes.ts';

const claim = 'The expanded intervention analysis found a measurable increase in student engagement across participating secondary schools.';
const openAlexWork = {
  id: 'https://openalex.org/W123456789',
  doi: 'https://doi.org/10.1000/example-study',
  title: 'A Controlled Educational Intervention',
  publication_year: 2021,
  authorships: [{ author: { display_name: 'Jane Researcher' } }],
  best_oa_location: { is_oa: true, landing_page_url: 'https://example.org/article' },
  ids: { pmid: '123456', pmcid: 'PMC123456' }
};

function crossrefResponse(): Response {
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

function installProviderNetworkMock(): () => void {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://api.openalex.org/works?')) {
      return new Response(JSON.stringify({ results: [openAlexWork] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    if (url.startsWith('https://www.ebi.ac.uk/')) {
      if (url.includes('/search?')) {
        return new Response(JSON.stringify({
          resultList: { result: [{ pmcid: 'PMC123456', isOpenAccess: 'Y' }] }
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('/PMC123456/fullTextXML')) {
        return new Response(
          `<article><body><sec><p>Introduction. ${claim} Further methodological details follow.</p></sec></body></article>`,
          { status: 200, headers: { 'content-type': 'application/xml' } }
        );
      }
    }
    if (url.includes('api.crossref.org/works/')) return crossrefResponse();
    return originalFetch(input, init);
  }) as typeof fetch;
  return () => { globalThis.fetch = originalFetch; };
}

async function startEvidenceApi() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/gemini', createGeminiEvolutionRouter());

  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) =>
      server.close(error => error ? reject(error) : resolve())
    )
  };
}

test('final expanded manuscript travels through Angular audit client and real verify-draft API', async () => {
  const restoreFetch = installProviderNetworkMock();
  const api = await startEvidenceApi();
  const originalFetch = globalThis.fetch;
  const httpClientAdapter = {
    post: (path: string, body: unknown) => from((async () => {
      const response = await originalFetch(new URL(path, api.baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const payload = await response.json() as Record<string, unknown>;
      if (!response.ok) throw new Error(String(payload['error'] || response.status));
      return payload;
    })())
  } as unknown as HttpClient;
  const injector = Injector.create({
    providers: [{ provide: HttpClient, useValue: httpClientAdapter }]
  });

  try {
    const auditService = runInInjectionContext(injector, () => new DraftEvidenceAuditService());
    const session = auditService.createSession(4);
    const finalExpandedDraft = [
      '## Evidence-based learning',
      'The original streamed draft introduced the topic and defined the study population.',
      'Expanded analysis added the following research claim after the stream had completed:',
      claim
    ].join('\n\n');

    const outcome = await auditService.audit(session, {
      topic: 'Educational intervention and student engagement',
      draftMarkdown: finalExpandedDraft,
      citationStyle: 'chicago'
    });

    assert.equal(outcome.report.status, 'verified');
    assert.equal(outcome.report.totalClaimCount, 1);
    assert.equal(outcome.report.auditedClaimCount, 1);
    assert.equal(outcome.report.verifiedClaimCount, 1);
    assert.equal(outcome.report.citations?.length, 1);
    assert.ok(outcome.markdown.includes(`${claim}<sup>(٥)</sup>`));
    assert.ok(outcome.bibliographyMarkdown.includes('https://doi.org/10.1000/example-study'));

    assert.equal(session.nextFootnoteNumber, 5);
    assert.equal(session.references.size, 1);
    const combinedBibliography = auditService.combineBibliography('## Existing bibliography', session);
    assert.ok(combinedBibliography.includes('## Existing bibliography'));
    assert.ok(combinedBibliography.includes('Jane Researcher (2021)'));
    assert.ok(combinedBibliography.includes('https://doi.org/10.1000/example-study'));
  } finally {
    injector.destroy();
    await api.close();
    restoreFetch();
  }
});

test('verify-draft API rejects empty and oversized requests before evidence lookup', async () => {
  const api = await startEvidenceApi();
  try {
    const empty = await fetch(`${api.baseUrl}/api/gemini/verify-draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: '', draftMarkdown: '' })
    });
    assert.equal(empty.status, 400);
    assert.equal((await empty.json() as { code: string }).code, 'INVALID_DRAFT_EVIDENCE_REQUEST');

    const oversized = await fetch(`${api.baseUrl}/api/gemini/verify-draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'test', draftMarkdown: 'x'.repeat(100_001) })
    });
    assert.equal(oversized.status, 400);
    assert.equal((await oversized.json() as { code: string }).code, 'INVALID_DRAFT_EVIDENCE_REQUEST');
  } finally {
    await api.close();
  }
});

test('production branch writer audits after expansion and persists audited Markdown', async () => {
  const source = await readFile(
    new URL('../../src/app/services/branch-writing-engine.service.ts', import.meta.url),
    'utf8'
  );
  const expansion = source.indexOf('while (words < targetWords * 0.90');
  const finalAudit = source.indexOf('this.draftEvidenceAudit.audit(evidenceAuditSession');
  const persistAuditedDraft = source.indexOf('branch.content = branchContent;', finalAudit);
  const deferredServerAudit = source.indexOf('deferEvidenceAudit: true');
  const bibliographyMerge = source.indexOf('this.draftEvidenceAudit.combineBibliography(');

  assert.ok(expansion >= 0, 'Branch writer must retain its post-stream expansion stage');
  assert.ok(finalAudit > expansion, 'Evidence audit must run after client-side expansion');
  assert.ok(persistAuditedDraft > finalAudit, 'Only the audited final draft may be persisted to the branch');
  assert.ok(deferredServerAudit >= 0, 'Streaming request must defer evidence audit to avoid auditing a partial draft');
  assert.ok(bibliographyMerge > finalAudit, 'Final verified references must be merged into the manuscript bibliography');
});
