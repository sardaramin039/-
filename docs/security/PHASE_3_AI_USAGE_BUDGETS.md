# Phase 3 — AI usage budgets and spend guards

## Purpose

This phase introduces application-level controls for bursts, daily AI request volume, generation output size, and daily generated-word allowances. These controls reduce accidental or abusive provider use. They are not a provider invoice meter and do not replace billing limits configured in Google Cloud.

## Default application budgets

| Control | Default | Configuration |
|---|---:|---|
| Authenticated AI request credits | 180 credits / UTC day | `AI_DAILY_CREDITS_AUTH` |
| Guest AI request credits | 24 credits / UTC day per observed IP | `AI_DAILY_CREDITS_GUEST` |
| Normal generation action | 3 credits | Policy code |
| High-cost research / multi-agent action | 5 credits | Policy code |
| Other classified AI action | 1 credit | Policy code |
| Large non-OCR AI payload | +1 credit per additional 50 KB after the first 50 KB | Policy code |
| Large OCR payload | +5 credits per additional MB after the first MB | Policy code |
| Burst limit for AI requests | 20 / minute / IP | Rate limiter code |
| Authenticated burst limit | 30 / minute / UID | Rate limiter code |
| Default daily authenticated word limit | 30,000 words | `DAILY_WORD_QUOTA_AUTH` |
| Default daily guest word limit | 8,000 words | `DAILY_WORD_QUOTA_GUEST` |
| Maximum configurable daily authenticated word quota | 100,000 words | Hard-coded safety ceiling |
| Maximum configurable daily guest word quota | 25,000 words | Hard-coded safety ceiling |
| Default word reservation per generation | 1,500 words | `DAILY_WORD_QUOTA_RESERVE_WORDS` |
| Maximum word reservation per generation | 5,000 words | `DAILY_WORD_QUOTA_MAX_REQUEST_WORDS` |
| Default output-token ceiling | 8,192 tokens | `AI_MAX_OUTPUT_TOKENS` |
| Absolute configurable output-token ceiling | 16,384 tokens | Hard-coded safety ceiling |
| Key attempts per provider call | 2 | `GEMINI_MAX_KEY_ATTEMPTS` (hard-capped at 3) |
| Total provider calls in the wrapped Gemini client | 4 | `GEMINI_MAX_TOTAL_ATTEMPTS` (hard-capped at 6) |
| Model fallback attempts | 2 | `GEMINI_MAX_MODEL_ATTEMPTS` (hard-capped at 3) |
| Retries per key | 1 | `GEMINI_RETRY_ATTEMPTS_PER_KEY` (hard-capped at 2) |

All daily windows reset at 00:00 UTC. The guest quota is keyed to the server-observed request IP; a caller-provided session header is not accepted as the quota identity. Request credits also scale with serialized request size: normal AI payloads add one credit for every additional 50 KB beyond the first 50 KB, while OCR payloads add five credits for every additional MB beyond the first MB. Deployments behind a reverse proxy must configure Express proxy trust correctly so `req.ip` is derived only from trusted proxy headers. Never enable broad proxy trust when requests can reach the Node server directly.

## Enforcement

- A shared AI endpoint policy classifies AI routes and assigns application credits, including additional credits for large text and OCR payloads.
- `GET /api/usage/ai-quota` returns the current daily AI credit usage without consuming credits; the existing `GET /api/usage/quota` remains the word-quota view.
- Production and local API entry points apply optional authentication, authenticated burst limiting, and daily AI credit reservation before API route handlers.
- The production daily AI credit store uses Firestore transactions with a bounded read/write timeout. In production, quota-store failure returns HTTP 503 rather than silently permitting a request.
- Daily quota documents contain an `expireAt` timestamp 30 days after the relevant UTC reset. Configure Firestore TTL on the `expireAt` field for both `ai_request_quotas` and `usage_quotas`; merely writing this field does not delete documents unless the TTL policy is enabled.
- The word quota reserves a conservative estimate before the two principal subsection-writing endpoints invoke Gemini, then settles it against observed output. Failed provider requests retain the reservation conservatively because the provider may already have processed and billed the request.
- Gemini clients, CoreEngine, and AutoEvolutionEngine clamp output tokens and limit retry/key-rotation behavior. Invalid/malformed requests do not trigger broad retry loops.
- AI request bodies are measured before provider invocation; configurable byte limits apply to normal AI requests and OCR requests.

## Important limitations

1. **Credits are not USD or token billing.** They are relative application units. They do not know the actual prompt tokens, cached tokens, model-specific price, image/audio processing, web-search charges, or provider-side billing outcome.
2. **Google Cloud billing controls remain necessary.** Configure provider quotas and billing alerts/budgets in the Google Cloud project independently. This repository cannot guarantee zero charges if a provider key is enabled and billing is active.
3. **Word quota coverage is intentionally narrower.** The existing daily word quota is applied to `/api/gemini/write-subsection` and `/api/gemini/stream-subsection`. The new request-credit middleware covers all route patterns classified by the shared policy, but the endpoint inventory should continue to be reviewed as routes evolve.
4. **Burst limits are process-local.** They reduce bursts on each server instance but are not a distributed rate limiter. Durable daily quotas are the cross-instance control.
5. **Production requires working Firestore access.** If Firestore is unavailable, generation requests are denied with 503. Deployment must configure Firebase Admin credentials, project ID, database access, and Firestore security/retention appropriately.
6. **No live production deployment was exercised by the repository CI.** CI can prove build and test behavior in its runner; production secret, Firestore, reverse-proxy, and provider billing behavior must be verified in the real deployment environment.

## Required environment configuration

Set only where appropriate in the deployment secret/configuration store; never commit API keys:

```dotenv
AI_DAILY_CREDITS_AUTH=180
AI_DAILY_CREDITS_GUEST=24
AI_MAX_OUTPUT_TOKENS=8192
GEMINI_MAX_TOTAL_ATTEMPTS=4
AI_MAX_REQUEST_BYTES=1500000
AI_MAX_OCR_REQUEST_BYTES=10000000
DAILY_WORD_QUOTA_AUTH=30000
DAILY_WORD_QUOTA_GUEST=8000
DAILY_WORD_QUOTA_RESERVE_WORDS=1500
DAILY_WORD_QUOTA_MAX_REQUEST_WORDS=5000
GEMINI_MAX_KEY_ATTEMPTS=2
GEMINI_MAX_MODEL_ATTEMPTS=2
GEMINI_RETRY_ATTEMPTS_PER_KEY=1
```

Do not treat these example values as a paid-plan promise or provider quota. They are server-side application defaults that administrators can tune within the enforced ceilings.
