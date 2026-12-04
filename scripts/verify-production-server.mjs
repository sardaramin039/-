import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

async function reservePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const address = probe.address();
  if (!address || typeof address === 'string') throw new Error('Could not reserve a local TCP port.');
  const port = address.port;
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

const port = await reservePort();
const child = spawn(process.execPath, ['scripts/start-production.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, NODE_ENV: 'production', PORT: String(port) },
  stdio: ['ignore', 'pipe', 'pipe']
});

let logs = '';
child.stdout.setEncoding('utf8');
child.stderr.setEncoding('utf8');
child.stdout.on('data', chunk => { logs += chunk; });
child.stderr.on('data', chunk => { logs += chunk; });

const childExit = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
const baseUrl = `http://127.0.0.1:${port}`;

async function request(path, init) {
  const response = await fetch(new URL(path, baseUrl), init);
  return response;
}

async function waitForHealth() {
  const deadline = Date.now() + 30_000;
  let lastError = 'server did not become ready';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Production server exited before health check. ${logs}`);
    }
    try {
      const response = await request('/api/health');
      if (response.ok) return response;
      lastError = `health endpoint returned HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Production server did not become ready: ${lastError}. ${logs}`);
}

try {
  const health = await waitForHealth();
  const healthBody = await health.json();
  assert.deepEqual(healthBody, { status: 'healthy', runtime: 'production-ssr' });

  const home = await request('/');
  assert.equal(home.status, 200, `home route failed: HTTP ${home.status}. ${logs}`);
  const html = await home.text();
  assert.match(home.headers.get('content-type') || '', /text\/html/u);
  assert.match(html, /<html[\s>]/iu);

  const privatePdf = await request('/api/codebase-pdf');
  assert.equal(privatePdf.status, 401, 'codebase PDF must reject unauthenticated requests');

  const privateWord = await request('/api/codebase-word');
  assert.equal(privateWord.status, 401, 'codebase Word export must reject unauthenticated requests');

  const regenerate = await request('/api/codebase-pdf/regenerate', { method: 'POST' });
  assert.equal(regenerate.status, 401, 'codebase regeneration must reject unauthenticated requests');

  const retiredStorage = await request('/api/local-storage/save', { method: 'POST' });
  assert.equal(retiredStorage.status, 410, 'legacy local filesystem endpoint must remain disabled');

  const protectedAiRequests = [
    ['/api/ai-tools/execute', 'POST'],
    ['/api/multi-agent/orchestrate', 'POST'],
    ['/api/chatgpt-sources/discover-sources', 'POST'],
    ['/api/library/ocr', 'POST'],
    ['/api/rag/extract-pdf', 'POST'],
    ['/api/generate_embedding', 'POST'],
    ['/api/gemini/smart-generate', 'POST'],
    ['/api/gemini/audio-viva', 'POST'],
    ['/api/writing/grounded_generate', 'POST'],
    ['/api/plagiarism_check', 'POST']
  ];

  for (const [path, method] of protectedAiRequests) {
    const response = await request(path, { method });
    assert.equal(response.status, 401, `protected AI route must reject anonymous access: ${method} ${path}`);
  }

  const keyStatus = await request('/api/gemini/key-status');
  assert.equal(keyStatus.status, 401, 'Gemini key status must reject anonymous access');

  const modelDiscovery = await request('/api/gemini/models');
  assert.equal(modelDiscovery.status, 401, 'Gemini model discovery must reject anonymous access');

  console.log('Production SSR smoke check passed: runtime startup, health/HTML, protected exports, retired local storage, and anonymous AI-route denial.');
} finally {
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  await Promise.race([
    childExit,
    new Promise(resolve => setTimeout(resolve, 5_000))
  ]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}
