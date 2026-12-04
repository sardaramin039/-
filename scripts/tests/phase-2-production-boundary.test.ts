import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(path, 'utf8');

test('npm exposes distinct development and production entry points', () => {
  const manifest = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  assert.equal(manifest.scripts.dev, 'node scripts/start-development.mjs');
  assert.equal(manifest.scripts.start, 'node scripts/start-production.mjs');
  assert.match(read('scripts/start-development.mjs'), /NODE_ENV: 'development'/u);
  assert.match(read('scripts/start-production.mjs'), /NODE_ENV: 'production'/u);
  assert.match(read('scripts/start-production.mjs'), /dist\/app\/server\/server\.mjs/u);
});

test('development wrapper is not allowed to run in production and has no arbitrary file mutation', () => {
  const source = read('server.js');
  assert.match(source, /process\.env\.NODE_ENV === 'production'/u);
  assert.doesNotMatch(source, /writeFileSync\(['"]\/app\/package\.json/u);
  assert.doesNotMatch(source, /fs\.rmSync\(/u);
  assert.doesNotMatch(source, /handleLocalStorageRequest|handleCodebasePdfRequest|handleCodebaseWordRequest/u);
  assert.match(source, /LOCAL_STORAGE_ENDPOINT_REMOVED/u);
  assert.doesNotMatch(source, /access-control-allow-origin['"]\s*:\s*['"]\*/u);
  assert.doesNotMatch(source, /delete headers\[['"]content-security-policy['"]\]/u);
});

test('production build emits the Angular SSR server while development stays browser-only', () => {
  const workspace = JSON.parse(read('angular.json')) as {
    projects: { app: { architect: { build: { options: Record<string, unknown>; configurations: Record<string, Record<string, unknown>> } } } };
  };
  const build = workspace.projects.app.architect.build;
  const production = build.configurations.production;
  const development = build.configurations.development;
  assert.equal(production.server, 'src/main.server.ts');
  assert.equal(production.outputMode, 'server');
  assert.deepEqual(production.ssr, { entry: 'src/server.ts' });
  assert.equal('server' in development, false);
  assert.equal('ssr' in development, false);
  const publicAssets = (build.options.assets as Array<Record<string, unknown>>).find(asset => asset.input === 'public');
  assert.ok(publicAssets);
  assert.deepEqual(publicAssets.ignore, ['mam-professor-codebase.pdf', 'mam-professor-codebase.doc']);
});

test('Angular SSR registers the declared server routes', () => {
  const source = read('src/app/app.config.server.ts');
  assert.match(source, /provideServerRendering\(withRoutes\(serverRoutes\)\)/u);
  assert.match(source, /from '\.\/app\.routes\.server'/u);
});

test('codebase exports require Firebase authentication and an editorial role in both servers', () => {
  const productionServer = read('src/server.ts');
  const localApi = read('src/server/local-api.ts');
  const accessGate = /app\.use\(\[['"]\/api\/codebase-pdf['"],\s*['"]\/api\/codebase-word['"]\],\s*requireAuth,\s*requireCodebaseExportAccess\)/u;
  assert.match(productionServer, accessGate);
  assert.match(localApi, accessGate);
  assert.match(read('src/server/middleware/codebase-export-auth.middleware.ts'), /requireEditorialRole/u);
});

test('generated codebase PDF stays outside public assets and built browser output', () => {
  const generator = read('scripts/generate_codebase_pdf.py');
  const route = read('src/server/routes/codebase-pdf.routes.ts');
  assert.match(generator, /private_exports/u);
  assert.doesNotMatch(generator, /dist\/app\/browser|os\.path\.join\(root, "public"\)/u);
  assert.match(route, /join\(process\.cwd\(\), 'private_exports', 'mam-professor-codebase\.pdf'\)/u);
  assert.doesNotMatch(route, /join\(process\.cwd\(\), 'public'/u);
  assert.equal(existsSync('public/mam-professor-codebase.pdf'), false);
  assert.equal(existsSync('public/mam-professor-codebase.doc'), false);
  assert.match(read('.gitignore'), /^private_exports\/$/mu);
});

test('legacy local filesystem API is retired in both runtimes', () => {
  assert.match(read('server.js'), /LOCAL_STORAGE_ENDPOINT_REMOVED/u);
  assert.match(read('src/server.ts'), /app\.all\('\/api\/local-storage\/\*'/u);
  assert.doesNotMatch(read('server.js'), /local_workspace_data|PROJECTS_ROOT|LIBRARY_ROOT/u);
});
