#!/usr/bin/env node
/**
 * Phase 11: safe live-deployment verification.
 *
 * Default mode performs read-only checks and an intentionally invalid request
 * that must be rejected before any external evidence-provider lookup.
 * Set MAM_LIVE_EVIDENCE=1 only when deliberately exercising OpenAlex,
 * Europe PMC full text, and Crossref against a known open-access DOI.
 */

const baseInput = process.env.MAM_PRODUCTION_URL?.trim();
if (!baseInput) {
  console.error('MISSING MAM_PRODUCTION_URL. Example: MAM_PRODUCTION_URL=https://your-app.example node scripts/verify-live-deployment.mjs');
  process.exit(2);
}

let base;
try {
  base = new URL(baseInput);
} catch {
  console.error('INVALID MAM_PRODUCTION_URL. Supply an absolute URL.');
  process.exit(2);
}

if (base.username || base.password || base.search || base.hash) {
  console.error('MAM_PRODUCTION_URL must not contain credentials, a query string, or a fragment.');
  process.exit(2);
}

const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(base.hostname);
if (base.protocol !== 'https:' && !(base.protocol === 'http:' && isLoopback)) {
  console.error('HTTPS is required. HTTP is permitted only for localhost/loopback testing.');
  process.exit(2);
}

const basePath = base.pathname.replace(/\/+$/u, '');
const endpoint = (path) => new URL(\`\${basePath}\${path}\`, base.origin);
const timeoutMs = Math.min(60_000, Math.max(3_000, Number(process.env.MAM_SMOKE_TIMEOUT_MS) || 15_000));
const failures = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, init = {}) {
  const response = await fetch(endpoint(path), {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs)
  });
  const body = await response.text();
  let json = null;
  if (body) {
    try {
      json = JSON.parse(body);
    } catch {
      // Text is retained only in memory; it is never printed by this script.
    }
  }
  return { response, body, json };
}

async function check(name, operation) {
  try {
    await operation();
    console.log(\`PASS \${name}\`);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown verification error';
    failures.push(name);
    console.error(\`FAIL \${name}: \${message}\`);
  }
}

await check('Production page and security headers', async () => {
  const { response, body } = await request('/', {
    headers: { Accept: 'text/html' }
  });
  assert(response.status === 200, \`Expected HTTP 200, received \${response.status}.\`);
  assert(/<html[\s>]/iu.test(body), 'The root response does not look like an HTML application page.');
  assert(response.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options is missing or incorrect.');
  assert(Boolean(response.headers.get('content-security-policy')), 'Content-Security-Policy is missing.');
  assert(response.headers.get('referrer-policy') === 'strict-origin-when-cross-origin', 'Referrer-Policy is missing or incorrect.');
  if (base.protocol === 'https:') {
    assert(Boolean(response.headers.get('strict-transport-security')), 'Strict-Transport-Security is missing on HTTPS.');
  }
});

await check('Same-origin CORS preflight', async () => {
  const { response } = await request('/api/gemini/verify-draft', {
    method: 'OPTIONS',
    headers: {
      Origin: base.origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type'
    }
  });
  assert(response.status === 204, \`Expected HTTP 204, received \${response.status}.\`);
  assert(response.headers.get('access-control-allow-origin') === base.origin, 'The server did not allow the configured application origin.');
  assert((response.headers.get('access-control-allow-methods') || '').toUpperCase().includes('POST'), 'CORS does not allow POST.');
});

await check('Gemini server configuration status (without exposing keys)', async () => {
  const { response, json } = await request('/api/gemini/key-status', {
    headers: { Accept: 'application/json' }
  });
  assert(response.status === 200, \`Expected HTTP 200, received \${response.status}.\`);
  assert(json && json.success === true, 'The key-status endpoint did not return a successful JSON response.');
  assert(json.configured === true, 'No valid server-side Gemini API key is configured.');
});

await check('verify-draft route rejects invalid input before provider lookup', async () => {
  const { response, json } = await request('/api/gemini/verify-draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ topic: '', draftMarkdown: '' })
  });
  assert(response.status === 400, \`Expected HTTP 400 for an empty draft, received \${response.status}.\`);
  assert(json?.code === 'INVALID_DRAFT_EVIDENCE_REQUEST', 'The request was not rejected by the expected validation guard.');
});

if (process.env.MAM_LIVE_EVIDENCE === '1') {
  await check('Live OpenAlex / Europe PMC / Crossref evidence verification', async () => {
    const topic = process.env.MAM_EVIDENCE_TOPIC?.trim() || '';
    const draftMarkdown = process.env.MAM_EVIDENCE_DRAFT || '';
    const doi = (process.env.MAM_EVIDENCE_DOI || '').trim();
    assert(topic.length > 0 && topic.length <= 500, 'Set MAM_EVIDENCE_TOPIC (1–500 characters).');
    assert(draftMarkdown.trim().length > 0 && draftMarkdown.length <= 100_000, 'Set MAM_EVIDENCE_DRAFT (1–100000 characters).');
    assert(/^10\.\d{4,9}\/\S+$/iu.test(doi), 'Set MAM_EVIDENCE_DOI to a valid DOI for an open-access full-text article.');

    const { response, json } = await request('/api/gemini/verify-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        topic,
        draftMarkdown,
        citationStyle: process.env.MAM_EVIDENCE_CITATION_STYLE || 'chicago',
        customSourcesOnly: true,
        customSourcesText: doi,
        initialFootnoteNumber: 0
      })
    });
    assert(response.status === 200, \`Expected HTTP 200, received \${response.status}.\`);
    assert(json?.success === true, 'The live evidence endpoint did not return success.');
    const report = json.evidenceReport;
    assert(report && ['verified', 'partial'].includes(report.status), \`Evidence status was "\${report?.status || 'missing'}"; a verified exact-text match is required.\`);
    assert(Array.isArray(report.citations) && report.citations.length > 0, 'No exact-text citation was verified.');
    assert(Number(report.identityVerifiedSourceCount) > 0, 'No source identity was verified.');
    console.log(\`INFO verified citations=\${report.citations.length}; candidate sources=\${report.candidateSourceCount}; identity-verified sources=\${report.identityVerifiedSourceCount}.\`);
  });
} else {
  console.log('SKIP live-provider exercise (set MAM_LIVE_EVIDENCE=1 to opt in; this sends the supplied test text to the configured evidence service).');
}

if (failures.length > 0) {
  console.error(\`\n\${failures.length} verification check(s) failed: \${failures.join(', ')}.\`);
  process.exitCode = 1;
} else {
  console.log('\nAll selected Phase 11 checks passed.');
}
