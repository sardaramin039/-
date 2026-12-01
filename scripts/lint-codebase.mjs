import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const errors = [];

function walkFiles(dir, extensions, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.angular', '.git'].includes(entry.name)) continue;
      walkFiles(full, extensions, acc);
    } else if (extensions.has(extname(entry.name).toLowerCase())) {
      acc.push(full);
    }
  }
  return acc;
}

function relativeImportExists(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier);
  const tsMapped = specifier.endsWith('.js')
    ? resolve(dirname(fromFile), specifier.slice(0, -3) + '.ts')
    : specifier.endsWith('.mjs')
    ? resolve(dirname(fromFile), specifier.slice(0, -4) + '.mts')
    : null;
  const candidates = [
    base,
    ...(tsMapped ? [tsMapped] : []),
    `${base}.ts`,
    `${base}.mts`,
    `${base}.js`,
    `${base}.mjs`,
    `${base}.json`,
    join(base, 'index.ts'),
    join(base, 'index.js')
  ];
  return candidates.some((c) => existsSync(c));
}

// 1. Node ESM syntax check on server.js and scripts/*.mjs
const jsTargets = [
  ...(existsSync(join(root, 'server.js')) ? [join(root, 'server.js')] : []),
  ...walkFiles(join(root, 'scripts'), new Set(['.mjs', '.js']))
];

for (const file of jsTargets) {
  const check = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (check.status !== 0) {
    errors.push(`Syntax error in ${relative(root, file)}: ${(check.stderr || '').trim()}`);
  }
}

// 2. Fast low-memory TypeScript AST syntax, relative import resolution, security & hygiene scan
const secretPattern = /\bAIza[0-9A-Za-z_-]{35}\b/;
const publicFirebaseConfigFiles = new Set(['src/app/firebase.ts', 'src/firebase-applet-config.json']);
const legacyAnimPattern = /from\s+['"]@angular\/(?:animations|platform-browser\/animations)/;
const zonePattern = /from\s+['"]zone\.js['"]|provideZoneChangeDetection\s*\(/;
const srcFiles = walkFiles(join(root, 'src'), new Set(['.ts', '.js', '.mjs', '.html']));

for (const file of srcFiles) {
  const rel = relative(root, file).replace(/\\/g, '/');
  const content = readFileSync(file, 'utf8');

  if (!publicFirebaseConfigFiles.has(rel) && secretPattern.test(content)) {
    errors.push(`Hardcoded API key detected in ${rel}`);
  }

  if (extname(file) === '.ts') {
    const sf = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true);
    const parseDiags = sf.parseDiagnostics || [];
    for (const diag of parseDiags) {
      const msg = ts.flattenDiagnosticMessageText(diag.messageText, '\n');
      errors.push(`TypeScript syntax error in ${rel}: ${msg}`);
    }

    for (const stmt of sf.statements) {
      if (
        (ts.isImportDeclaration(stmt) || ts.isExportDeclaration(stmt)) &&
        stmt.moduleSpecifier &&
        ts.isStringLiteral(stmt.moduleSpecifier)
      ) {
        const spec = stmt.moduleSpecifier.text;
        if (spec.startsWith('.') && !relativeImportExists(file, spec)) {
          errors.push(`Unresolved relative import "${spec}" in ${rel}`);
        }
      }
    }

    if (legacyAnimPattern.test(content)) {
      errors.push(`Forbidden legacy @angular/animations import in ${rel}`);
    }
    if (zonePattern.test(content)) {
      errors.push(`Forbidden zone.js reference in zoneless app: ${rel}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Codebase lint failed with ${errors.length} issue(s):`);
  for (const err of errors) {
    console.error('- ' + err);
  }
  process.exit(1);
}

console.log(`Codebase lint passed: ${jsTargets.length} Node scripts valid, ${srcFiles.length} source files syntax/import/hygiene verified.`);
