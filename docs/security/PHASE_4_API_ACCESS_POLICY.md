# Phase 4 — API access coverage and authorization policy

## Access model

The server distinguishes bounded guest-generation endpoints from the rest of the AI API surface. A request is a guest only when no Authorization header is supplied. If a caller supplies a malformed or invalid Bearer token, optional authentication now rejects the request with HTTP 401 instead of silently downgrading it to guest access.

### Guest AI access

Guest requests are limited to these five Gemini actions:
- `POST /api/gemini/blueprint`
- `POST /api/gemini/write-subsection`
- `POST /api/gemini/stream-subsection`
- `POST /api/gemini/verify-draft`
- `POST /api/gemini/conclusion`

These requests continue to consume the Phase 3 guest daily credit budget, IP burst budget, request-size checks, and output-token limits. Subsection writing also consumes the daily word reservation.

### Authentication-required AI access

All other classified AI POST routes require a verified Firebase identity before the provider or service handler runs. This includes Gemini premium/multimodal actions, AI Tools, Agents, Multi-Agent, Platform, ChatGPT source actions, OCR/PDF extraction, embeddings, RAG, grounded evidence, plagiarism analysis, research analysis, peer review, and advanced academic tools.

The policy is enforced centrally in both production SSR and the local API entry point, after optional authentication and before AI route handlers. High-cost routes also have route-level `requireAuth` guards on the route modules where the handlers are defined. This provides defense in depth and keeps the route modules safe if they are mounted elsewhere later.

## Privileged operations

- Gemini API key status is restricted to authenticated admin or professor roles.
- Existing library synchronization and library admin statistics retain admin/professor checks.
- External integration diagnostics retain admin/professor checks. `requireRole` rejects a missing authenticated identity with HTTP 401 and rejects an insufficient role with HTTP 403.
- Codebase exports continue to require Firebase authentication and an editorial role.
- Workspace, research memory, decision ledger, research control, manuscript, publication submission, and defense-rehearsal state routes remain protected by authentication at their production/local mounts.

## OCR and request parsing

The production OCR route verifies Firebase authentication before invoking its expanded 12 MB JSON parser. The handler itself also requires authentication. Both RAG PDF extraction implementations and the embedding route require authentication. The shared AI quota policy includes these routes, so successful execution also consumes daily credits and is subject to payload-size limits.

## Non-AI deterministic tools

The Research Methods Lab route runs deterministic statistical/methodology calculations and does not invoke a model provider. It therefore remains outside the AI credit counter. It is still covered by the general API burst limiter and its input schemas/payload caps.

## CI acceptance

The Phase 4 suite adds an explicit route inventory and access matrix, checks runtime middleware order in both entry points, and verifies sensitive route-level guards, role gates, OCR parser ordering, guest allow-list boundaries, and invalid-token behavior.

Passing repository CI proves static policy coverage, typechecking, tests, production build, and SSR smoke behavior in the GitHub runner. It does not substitute for live Firebase identity/role integration tests in the deployment environment. Firestore and billing controls remain the operational dependencies documented in Phase 3.
