# Security Advisory Register (`mam-profisor`)

Last Updated: Phase 7 Production Hardening

## 1. Closed Advisories (Patched)

| Package | Advisory | Severity | Resolution |
| --- | --- | --- | --- |
| `drizzle-orm` | `GHSA-gpj5-g38j-94v9` | High | Upgraded to `^0.45.4` (SemVer-compatible minor update). |

## 2. Deferred SemVer-Major High Advisories

These advisories require SemVer-major upstream dependency upgrades that would violate repository stability constraints (`firebase` / `firebase-admin` / `zod` v4). Compensating controls are active in production.

| Package / Path | Advisory | Severity | Reason Deferred | Compensating Controls |
| --- | --- | --- | --- | --- |
| `firebase` -> `@firebase/firestore` -> `@grpc/grpc-js` | `GHSA-m9gg-hp2v-232j` | High | Upstream `firebase` 11.x pins `@grpc/grpc-js`; major `firebase` bump risks auth/firestore breaking changes. | Client-side `firebase` SDK is lazy-loaded only on explicit user sign-in/sync actions; Node SSR never uses browser gRPC paths; strict Content Security Policy & CORS allowlisting enforced. |
| `firebase-admin` -> `@google-cloud/firestore` -> `@grpc/grpc-js` | `GHSA-f596-whhp-79r4` | High | Transitive dependency of `firebase-admin@13.x`. | Only trusted Google/Firebase endpoints are contacted from the server; outbound credentials remain strictly server-side (`process.env`); input payloads are bounded (`5mb`/`12mb`) and schema-validated. |
| `zod` (`^3.24.2`) | `GHSA-mrhx-c7xc-m3w5` | High | Upstream resolution requires `zod@4.x` (breaking API changes across validators). | Express JSON body size limits (`5mb` general, `12mb` `/api/library/ocr`), `promptSanitizerMiddleware`, bounded string lengths (`slice` limits), and IP + authenticated UID rate limiters block untrusted oversized payloads before schema parsing. |

## 3. Tracked Moderate Advisories (SemVer-Major / Upstream Pinned)

| Package | Advisory | Severity | Status & Mitigations |
| --- | --- | --- | --- |
| `@angular/common` (`^20.3.32`) | `GHSA-jfgx-762w-99vr` | Moderate | Pinned to Angular 20 LTS (`@angular/core@20.3.32` parity); SSR host allowlist (`allowedHosts`) and `securityHeadersMiddleware` restrict origin/host exposure. |
| `uuid` (transitive) | `GHSA-w5hq-g745-h8pq` | Moderate | Transitive dependency; server session/rate-limit keys use bounded identifiers and do not rely on predictable UUID security guarantees. |

## 4. Operational Policy

- **Prohibited**: Never run `npm audit fix --force` or perform unplanned major framework bumps.
- **Verification**: Run `npm audit --omit=dev` on release checks to confirm zero `Critical` advisories and verify no unreviewed `High` advisories have been introduced.
