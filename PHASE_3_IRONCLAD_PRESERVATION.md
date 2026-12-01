# Phase 3 Ironclad Preservation Contract

This repository enforces architectural, linguistic, and anti-hallucination preservation guarantees across all automated builds and release gates:

1. **Workspace UI Preservation**: `src/app/app.html` and `src/app/app.ts` maintain the dual-window RTL Kurdish academic thesis studio without deleting existing source modules.
2. **Modular File Discipline**: Every source file under `src/` (`.ts`, `.html`, `.css`, `.js`, `.mjs`) stays at or below 500 lines (`node scripts/verify-file-line-limits.mjs`).
3. **Zero-Hallucination Citation Integrity**: DOI/ISBN/ISSN identifiers are validated before external verification; unverified or synthetic citations are never marked verified, and Viva Defense rehearsals are tagged `AUTOMATED_REHEARSAL_ONLY`.
4. **npm-Only Reproducibility**: Only `npm` and `node` are used across scripts, lockfiles (`package-lock.json` v3), and GitHub Actions workflows.
5. **Continuous Verification**: Every release passes `npm run typecheck`, `npm run lint`, `npm run test`, `node scripts/verify-file-line-limits.mjs`, `node scripts/anti-hallucination-audit.mjs`, `node scripts/phase-3-preservation-gate.mjs`, `node scripts/release-readiness-check.mjs`, and `npm run build`.
