import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAiPath, requiresAuthenticatedAiAccess } from '../../src/server/policies/ai-request-policy';

const read = (path: string): string => readFileSync(path, 'utf8');

test('production and local runtimes apply authentication, burst limiting and daily AI quota before route mounts', () => {
  const production = read('src/server.ts');
  const local = read('src/server/local-api.ts');
  assert.ok(production.indexOf("app.use('/api', optionalAuth, authenticatedRateLimiterMiddleware, aiRequestQuotaMiddleware)") <
    production.indexOf("app.use('/api/gemini', createGeminiEvolutionRouter())"));
  assert.ok(local.indexOf("app.use('/api', rateLimiterMiddleware, optionalAuth, authenticatedRateLimiterMiddleware, aiRequestQuotaMiddleware)") <
    local.indexOf("app.use('/api/gemini', createGeminiEvolutionRouter())"));
});

test('AI quota inventory covers all expensive generation, OCR, agent and research endpoints', () => {
  const protectedPaths = [
    '/gemini/smart-generate',
    '/gemini/context-cache',
    '/gemini/cache-refresh',
    '/gemini/audio-viva',
    '/gemini/audio-dictation',
    '/ai-tools/execute',
    '/multi-agent/orchestrate',
    '/agents/run',
    '/platform/multi-agent-orchestrate',
    '/chatgpt-sources/discover-sources',
    '/library/ocr',
    '/library/search',
    '/rag/extract-pdf',
    '/generate_embedding',
    '/deep_research_agent',
    '/multi_agent_pipeline',
    '/analyze_academic_rigor',
    '/academic_consultation',
    '/construct_methodology',
    '/research_intelligence',
    '/research_timeline',
    '/mind_map_generator',
    '/auto_outline_generator',
    '/table_figure_generator',
    '/simulate_viva',
    '/ai_integrity_audit',
    '/anonymize_data',
    '/harvard_quality_audit',
    '/ai_peer_review',
    '/analyze_literature_gap',
    '/harvard_academic_review',
    '/plagiarism_check',
    '/writing/grounded_generate',
    '/citation_format',
    '/fact_check',
    '/kurdish_language_refine',
    '/export_report',
    '/external-integrations/test-provider'
  ];

  for (const path of protectedPaths) {
    assert.equal(isAiPath(path), true, path);
    assert.equal(requiresAuthenticatedAiAccess(path), true, path);
  }
});

test('guest access is limited to the five bounded Gemini writing actions', () => {
  const allowed = [
    '/gemini/blueprint',
    '/gemini/write-subsection',
    '/gemini/stream-subsection',
    '/gemini/verify-draft',
    '/gemini/conclusion'
  ];
  for (const path of allowed) {
    assert.equal(isAiPath(path), true, path);
    assert.equal(requiresAuthenticatedAiAccess(path), false, path);
  }
  assert.equal(isAiPath('/research-methods-lab/run'), false);
});

test('central daily AI quota rejects unauthenticated access to protected AI actions', () => {
  const source = read('src/server/services/ai-request-quota.service.ts');
  assert.match(source, /requiresAuthenticatedAiAccess\(req\.path\)/u);
  assert.match(source, /AI_AUTHENTICATION_REQUIRED/u);
  assert.match(source, /status\(401\)/u);
});

test('large OCR request is authenticated before the larger JSON parser is invoked', () => {
  const source = read('src/server.ts');
  assert.ok(source.indexOf("app.use('/api/library/ocr', requireAuth, express.json({ limit: '12mb' }))") >= 0);
  assert.match(read('src/server/library-routes.ts'), /router\.post\('\/ocr', requireAuth,/u);
  assert.match(read('src/server/routes/rag.routes.ts'), /router\.post\('\/extract-pdf', requireAuth,/u);
  const ragExtract = read('src/server/routes/rag-extract.routes.ts');
  assert.match(ragExtract, /router\.post\('\/rag\/extract-pdf', requireAuth,/u);
  assert.match(ragExtract, /router\.post\('\/generate_embedding', requireAuth,/u);
});

test('AI tools, ChatGPT source operations, grounded evidence and multi-agent execution require authentication', () => {
  assert.match(read('src/server/ai-tools-routes.ts'), /router\.post\('\/execute', requireAuth,/u);
  const sources = read('src/server/routes/academic-source-chatgpt.routes.ts');
  assert.match(sources, /router\.post\('\/discover-sources', requireAuth,/u);
  assert.match(sources, /router\.post\('\/organize-references', requireAuth,/u);
  assert.match(read('src/server/routes/evidence-intelligence.routes.ts'), /router\.use\(requireAuth\)/u);
  assert.match(read('src/server/routes/multi-agent.routes.ts'), /router\.post\('\/orchestrate', requireAuth,/u);
});

test('Gemini premium endpoints require identity and key diagnostics are restricted to privileged roles', () => {
  const source = read('src/server/routes/gemini-evolution.routes.ts');
  assert.match(source, /router\.use\(\[/u);
  assert.match(source, /'\/smart-generate'/u);
  assert.match(source, /'\/context-cache'/u);
  assert.match(source, /'\/audio-viva'/u);
  assert.match(source, /router\.get\('\/key-status', requireAuth, requireRole\('admin', 'professor'\)/u);
  assert.match(source, /router\.get\('\/models', requireAuth/u);
});

test('optional authentication never downgrades a supplied invalid bearer token to guest access', () => {
  const source = read('src/middleware/auth.ts');
  assert.match(source, /Invalid token signature or expired session/u);
  assert.match(source, /Invalid authorization scheme/u);
  assert.match(source, /if \(req\.user\?\.uid\)/u);
  assert.doesNotMatch(source, /Ignore token decode errors for optional auth/u);
});

test('administrative and editorial routes keep server-side role checks', () => {
  const external = read('src/server/routes/external-api-routes.ts');
  assert.match(external, /requireRole\('admin', 'professor'\)/u);
  assert.match(read('src/server/middleware/rbac.middleware.ts'), /if \(!req\.user\?\.uid\)/u);
  assert.match(read('src/server/middleware/codebase-export-auth.middleware.ts'), /requireEditorialRole/u);
  assert.match(read('src/server/routes/academic-platform.routes.ts'), /router\.use\(requireAuth\)/u);
});

test('quota and authentication middleware do not weaken existing request size validation', () => {
  const policy = read('src/server/policies/ai-request-policy.ts');
  assert.match(policy, /AI_MAX_REQUEST_BYTES/u);
  assert.match(policy, /AI_MAX_OCR_REQUEST_BYTES/u);
  assert.match(policy, /maxOutputTokens/u);
  assert.match(policy, /GUEST_ALLOWED_AI_PATHS/u);
});
