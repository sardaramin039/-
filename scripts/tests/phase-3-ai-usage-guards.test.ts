import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  getAiRequestCredits,
  getAiRequestLimits,
  isAiPath,
  requiresAuthenticatedAiAccess,
  validateAiRequestShape
} from '../../src/server/policies/ai-request-policy';

const read = (path: string): string => readFileSync(path, 'utf8');

test('AI route classifier covers writing, research, OCR and agent execution paths', () => {
  const aiPaths = [
    '/gemini/write-subsection',
    '/deep_research_agent',
    '/multi_agent_pipeline',
    '/multi-agent/orchestrate',
    '/scholarly-evidence/grounded_generate',
    '/library/ocr',
    '/ai-tools/execute',
    '/multi-agent/orchestrate',
    '/chatgpt-sources/discover-sources',
    '/rag/extract-pdf',
    '/generate_embedding',
    '/ai_peer_review',
    '/academic_consultation',
    '/mind_map_generator',
    '/plagiarism_check',
    '/writing/grounded_generate'
  ];
  for (const path of aiPaths) assert.equal(isAiPath(path), true, path);
  assert.equal(isAiPath('/usage/quota'), false);
  assert.equal(isAiPath('/health'), false);
});

test('AI route cost tiers classify expensive, generation and utility calls', () => {
  assert.equal(getAiRequestCredits('/deep_research_agent'), 5);
  assert.equal(getAiRequestCredits('/multi-agent/orchestrate'), 5);
  assert.equal(getAiRequestCredits('/gemini/write-subsection'), 3);
  assert.equal(getAiRequestCredits('/library/ocr'), 5);
  assert.equal(getAiRequestCredits('/gemini/models'), 1);
  assert.equal(getAiRequestCredits('/deep_research_agent', { prompt: 'x'.repeat(100_000) }), 7);
  assert.equal(getAiRequestCredits('/library/ocr', { image: 'x'.repeat(1_500_000) }), 10);
});

test('high-cost AI routes require verified identity while bounded Gemini writing routes keep guest quota', () => {
  const protectedPaths = [
    '/ai-tools/execute',
    '/multi-agent/orchestrate',
    '/chatgpt-sources/discover-sources',
    '/library/ocr',
    '/rag/extract-pdf',
    '/generate_embedding',
    '/gemini/smart-generate',
    '/gemini/audio-viva',
    '/deep_research_agent',
    '/multi_agent_pipeline',
    '/writing/grounded_generate',
    '/plagiarism_check'
  ];
  for (const path of protectedPaths) {
    assert.equal(isAiPath(path), true, path);
    assert.equal(requiresAuthenticatedAiAccess(path), true, path);
  }

  const guestPaths = [
    '/gemini/blueprint',
    '/gemini/write-subsection',
    '/gemini/stream-subsection',
    '/gemini/verify-draft',
    '/gemini/conclusion'
  ];
  for (const path of guestPaths) {
    assert.equal(isAiPath(path), true, path);
    assert.equal(requiresAuthenticatedAiAccess(path), false, path);
  }

  // Statistical calculations are deterministic and do not call a model/provider.
  assert.equal(isAiPath('/research-methods-lab/run'), false);
});

test('AI output-token policy has a hard ceiling and validates top-level and nested configs', () => {
  const previous = process.env['AI_MAX_OUTPUT_TOKENS'];
  process.env['AI_MAX_OUTPUT_TOKENS'] = '64';
  try {
    assert.equal(getAiRequestLimits().maxOutputTokens, 64);
    process.env['AI_MAX_OUTPUT_TOKENS'] = '999999';
    assert.equal(getAiRequestLimits().maxOutputTokens, 16_384);
    process.env['AI_MAX_OUTPUT_TOKENS'] = '64';
    assert.equal(validateAiRequestShape('/gemini/smart-generate', { maxOutputTokens: 65 }) !== null, true);
    assert.equal(validateAiRequestShape('/gemini/smart-generate', { thinkingBudgetTokens: 65 }) !== null, true);
    assert.equal(validateAiRequestShape('/gemini/smart-generate', { config: { maxOutputTokens: 65 } }) !== null, true);
    assert.equal(validateAiRequestShape('/gemini/smart-generate', {
      generationConfig: { thinkingConfig: { thinkingBudget: 65 } }
    }) !== null, true);
    assert.equal(validateAiRequestShape('/gemini/smart-generate', {
      maxOutputTokens: 64,
      thinkingBudgetTokens: 63,
      config: { maxOutputTokens: 32 }
    }), null);
  } finally {
    if (previous === undefined) delete process.env['AI_MAX_OUTPUT_TOKENS'];
    else process.env['AI_MAX_OUTPUT_TOKENS'] = previous;
  }
});

test('AI payload size is bounded before provider invocation', () => {
  const previous = process.env['AI_MAX_REQUEST_BYTES'];
  process.env['AI_MAX_REQUEST_BYTES'] = '32';
  try {
    assert.equal(validateAiRequestShape('/gemini/smart-generate', { prompt: 'x'.repeat(128) }) !== null, true);
    assert.equal(validateAiRequestShape('/gemini/smart-generate', { prompt: 'brief' }), null);
  } finally {
    if (previous === undefined) delete process.env['AI_MAX_REQUEST_BYTES'];
    else process.env['AI_MAX_REQUEST_BYTES'] = previous;
  }
});

test('both production and local API stacks apply the same durable AI quota middleware', () => {
  const production = read('src/server.ts');
  const local = read('src/server/local-api.ts');
  assert.match(production, /authenticatedRateLimiterMiddleware,\s*aiRequestQuotaMiddleware/u);
  assert.match(local, /rateLimiterMiddleware,\s*optionalAuth,\s*authenticatedRateLimiterMiddleware,\s*aiRequestQuotaMiddleware/u);
  assert.match(read('src/server/middleware/rate-limiter.middleware.ts'), /isAiPath\(req\.path\)/u);
});

test('durable AI request quota uses Firestore transaction and fails closed in production', () => {
  const source = read('src/server/services/ai-request-quota.service.ts');
  assert.match(source, /adminDb\.runTransaction/u);
  assert.match(source, /AI_QUOTA_STORE_UNAVAILABLE/u);
  assert.match(source, /AI_QUOTA_PERSISTENCE_UNAVAILABLE/u);
  assert.match(source, /withTimeout\(adminDb\.runTransaction/u);
  assert.match(source, /expireAt/u);
  assert.match(source, /NODE_ENV/u);
  assert.match(source, /ip:\$\{/u);
  assert.doesNotMatch(source, /req\.header\(['"]x-mam-session/iu);
});

test('word quota is reserved before generation and uses atomic Firestore transactions', () => {
  const source = read('src/server/services/usage-quota.service.ts');
  assert.match(source, /reserveWords\(/u);
  assert.match(source, /adminDb\.runTransaction/u);
  assert.match(source, /WORD_QUOTA_STORE_UNAVAILABLE/u);
  assert.match(source, /res\.once\('finish'/u);
  assert.match(source, /expireAt/u);
  assert.doesNotMatch(source, /req\.header\(['"]x-mam-session/iu);
});

test('all Gemini generation engines enforce bounded output tokens and key retries', () => {
  const clientPool = read('src/server/services/gemini.service.ts');
  const coreEngine = read('src/lib/gemini/CoreEngine.ts');
  const evolutionEngine = read('src/server/services/GeminiAutoEvolutionEngine.ts');

  for (const [name, source] of [
    ['Gemini client pool', clientPool],
    ['Gemini CoreEngine', coreEngine],
    ['AutoEvolutionEngine', evolutionEngine]
  ] as const) {
    assert.match(source, /getAiRequestLimits\(\)\.maxOutputTokens/u, name);
    assert.match(source, /GEMINI_MAX_KEY_ATTEMPTS/u, name);
    assert.doesNotMatch(source, /65536/u, name);
    assert.doesNotMatch(source, /Math\.max\(requestedMaxOutputTokens, thinkingBudget \+ 4096\)/u, name);
  }
  assert.match(coreEngine, /boundedAiAttempts/u);
  assert.match(evolutionEngine, /boundedAttemptCount/u);
  assert.match(clientPool, /GEMINI_MAX_TOTAL_ATTEMPTS/u);
});

test('AI quota can be inspected without consuming credits', () => {
  const service = read('src/server/services/ai-request-quota.service.ts');
  const router = read('src/server/services/usage-quota.service.ts');
  assert.match(service, /async getSnapshot\(/u);
  assert.match(router, /router\.get\('\/ai-quota'/u);
  assert.match(router, /aiRequestQuotaService\.getSnapshot\(req\)/u);
});

test('no request path may silently charge guest usage to a caller-provided session identifier', () => {
  const wordQuota = read('src/server/services/usage-quota.service.ts');
  const aiQuota = read('src/server/services/ai-request-quota.service.ts');
  assert.match(wordQuota, /req\.ip/u);
  assert.match(aiQuota, /req\.ip/u);
  assert.doesNotMatch(wordQuota, /header\(['"]x-mam-session['"]\)/iu);
  assert.doesNotMatch(aiQuota, /header\(['"]x-mam-session['"]\)/iu);
});
