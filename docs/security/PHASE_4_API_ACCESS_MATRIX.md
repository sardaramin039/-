# Phase 4 — API access matrix

This document records the access policy after reviewing the production SSR mounts, local API mounts, and route handlers.

## Global enforcement order

Both API entry points apply the same security sequence before route handlers:
1. General API burst limiter.
2. Optional Firebase identity resolution. No Authorization header means guest; a malformed or invalid supplied Bearer token is rejected with HTTP 401.
3. Authenticated burst limiter.
4. AI request classification, authentication gate, request-shape/token/body-size validation, and daily credit quota.
5. Route-specific authentication and role authorization.

The production SSR entry uses the same sequence with the prompt sanitizer and security headers already registered. The OCR-specific body parser is intentionally protected by requireAuth before parsing its larger body limit.

## AI access classes

### Guest-allowed AI actions

Only these five routes intentionally permit guest generation. They still consume the Phase 3 guest daily credits, IP burst limit, and request/output limits:
- POST /api/gemini/blueprint
- POST /api/gemini/write-subsection
- POST /api/gemini/stream-subsection
- POST /api/gemini/verify-draft
- POST /api/gemini/conclusion

The two subsection routes additionally reserve daily word quota before provider invocation.

### Firebase-authenticated AI actions

All other classified AI POST routes default to requiring a verified Firebase UID before their handler runs. Covered endpoint groups include:
- Gemini premium and multimodal: smart generation, context cache, generic stream, embeddings, token counting, cache refresh, grounded supports, remote file polling, audio dictation, and audio viva.
- AI Tools execution and /api/agents agent execution.
- Multi-Agent orchestration and Academic Platform operations.
- ChatGPT academic source discovery and reference organization.
- Library semantic search, library OCR, and library synchronization.
- Both RAG PDF extraction implementations, RAG indexing/retrieval, and embedding generation.
- Grounded evidence generation, plagiarism checking, deep research, academic rigor analysis, methodology construction, research intelligence, advanced academic tools, peer review, literature-gap analysis, and Harvard academic review.

The route classifier is shared by the rate limiter and daily quota middleware. Newly classified AI routes are authenticated by default unless explicitly added to the small guest allow-list.

## Role-specific operations

| Operation | Required access |
|---|---|
| Gemini key-status diagnostics | Firebase authenticated; admin or professor |
| Gemini model discovery | Firebase authenticated |
| External integration testing | Firebase authenticated; admin or professor |
| Library synchronization | Firebase authenticated; admin or professor |
| Library admin statistics | Firebase authenticated; admin or professor |
| Academic Platform telemetry | Firebase authenticated; admin or professor |
| Codebase PDF/Word export | Firebase authenticated; admin, professor, or editor |
| Editorial decisions and waivers | Firebase authenticated; editorial role where the operation changes a decision |
| Workspace and project state | Firebase authenticated |
| Research memory, decision ledger, control plane, version history | Firebase authenticated |
| Manuscript assembly and publication/defense workflow state | Firebase authenticated |

The shared requireRole middleware checks that a verified req.user.uid exists before evaluating claims. A missing identity returns 401; an insufficient role returns 403. Client-supplied role headers are not used.

## Public/read-only routes and deterministic tools

Public catalog/status and documentation reads remain public where they do not expose user-owned data or perform AI generation. The Research Methods Lab is deterministic statistical/methodology computation; it is not counted as an AI-provider request. It remains subject to the general API burst limiter and strict payload/schema validation.

## Deliberate boundaries

- GET quota snapshots can be queried by authenticated users or by guests under their IP identity; reading quota does not consume credits.
- GET model diagnostics and model discovery are rate-limited; key-status itself is privileged.
- Protected workspace and publication routes require identity even when they do not consume AI credits.
- Static policy checks cannot prove Firebase custom claims or Firestore rules are configured correctly in the live deployment. Production rollout still requires verification using real student, researcher, professor, admin, editor, invalid-token, and expired-token identities.
