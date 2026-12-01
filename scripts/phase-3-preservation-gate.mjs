import { existsSync, readFileSync } from 'node:fs';

const requiredPaths = [
  'src/app/app.html',
  'src/app/app.ts',
  'src/server.ts',
  'server.js',
  'PHASE_3_IRONCLAD_PRESERVATION.md',
  'public/manifest.webmanifest',
  'public/sw.js',
  'src/app/services/academic-suite-bridge.service.ts',
  'src/app/services/cloud-workspace-sync.service.ts',
  'src/server/services/usage-quota.service.ts'
];

const failures = [];

for (const target of requiredPaths) {
  if (!existsSync(target)) {
    failures.push(`Missing preserved asset: ${target}`);
  }
}

if (existsSync('src/app/app.html')) {
  const appHtml = readFileSync('src/app/app.html', 'utf8');
  if (!appHtml.includes('dir="rtl"')) {
    failures.push('src/app/app.html must preserve dir="rtl" workspace layout');
  }
}

if (existsSync('src/app/services/academic-suite-bridge.service.ts')) {
  const bridge = readFileSync('src/app/services/academic-suite-bridge.service.ts', 'utf8');
  if (!bridge.includes('AUTOMATED_REHEARSAL_ONLY')) {
    failures.push('academic-suite-bridge.service.ts must preserve AUTOMATED_REHEARSAL_ONLY tagging');
  }
}

if (failures.length > 0) {
  console.error('Phase 3 preservation gate failed:');
  for (const failure of failures) {
    console.error('- ' + failure);
  }
  process.exit(1);
}

console.log(`Phase 3 preservation gate passed: ${requiredPaths.length} protected assets and invariants verified.`);
