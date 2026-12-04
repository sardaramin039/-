# Phase 11 — Live Deployment Verification

## Scope

Phase 11 validates the deployed application, not a mocked provider or a local test server. The verifier is deliberately split into two modes:

- **Safe smoke mode** checks the live page, security headers, same-origin CORS, server-side Gemini configuration, and the real \`POST /api/gemini/verify-draft\` validation guard. Its POST body is intentionally invalid, so it must be rejected before OpenAlex or full-text provider lookup.
- **Opt-in evidence mode** sends a purpose-built test claim and DOI through the live evidence pipeline. It requires an exact-text match backed by a full-text source and verified source identity.

The verifier never prints API keys, response bodies, or the supplied test draft.

## Deployment discovery result

At the Phase 11 start, the repository does not identify a deployment target or contain a deploy workflow/configuration for Firebase Hosting, Vercel, Netlify, Docker, or another named provider. The existing \`scripts/build-deployment.mjs\` runs an Angular production build; it does not deploy the app. The release-verification workflow is not a deployment workflow.

Therefore, a successful CI build is not evidence that a live application exists. The live checks remain blocked until the actual deployed HTTPS URL is supplied and reachable.

## Server configuration required

Set these values in the hosting provider's private environment/secrets configuration. Do not commit them to Git and do not paste API keys into chat.

| Variable | Requirement |
| --- | --- |
| \`GEMINI_API_KEY\` or \`MAM_GEMINI_API_KEYS\` | At least one valid server-side Gemini key. |
| \`APP_URL\` or \`ALLOWED_ORIGINS\` | The exact public HTTPS origin, for example \`https://app.example.com\`. \`ALLOWED_ORIGINS\` may contain comma-separated origins. |
| \`NODE_ENV\` | Set to \`production\` in production. |
| \`TRUST_PROXY\` | Set to \`true\` only when the trusted hosting reverse proxy terminates TLS and forwards the original protocol/host. |

The server's CORS middleware requires an explicit production origin allowlist. Configure the actual hostname before testing.

## Safe smoke verification

From the repository root, set the deployed app's public URL and run:

### PowerShell

\`\`\`powershell
$env:MAM_PRODUCTION_URL = "https://your-deployed-app.example"
node scripts/verify-live-deployment.mjs
\`\`\`

### Bash

\`\`\`bash
MAM_PRODUCTION_URL="https://your-deployed-app.example" node scripts/verify-live-deployment.mjs
\`\`\`

Expected checks:

1. Root page returns HTTP 200 and HTML.
2. Security headers include CSP, nosniff, Referrer-Policy, and HSTS on HTTPS.
3. Same-origin CORS preflight for the evidence endpoint succeeds.
4. \`GET /api/gemini/key-status\` confirms server-side configuration without displaying key material.
5. An empty \`verify-draft\` request returns HTTP 400 with \`INVALID_DRAFT_EVIDENCE_REQUEST\`, proving the live route and its input guard are present.

This mode does not write a manuscript or call an external evidence provider.

## Opt-in live evidence verification

Only use a synthetic test draft, not a private thesis or unpublished manuscript. Select a DOI for an open-access article whose full text is available through Europe PMC, then copy one complete factual sentence from that article into the test draft. The sentence must be an actual match, not a paraphrase.

### PowerShell

\`\`\`powershell
$env:MAM_PRODUCTION_URL = "https://your-deployed-app.example"
$env:MAM_LIVE_EVIDENCE = "1"
$env:MAM_EVIDENCE_TOPIC = "The article's research topic"
$env:MAM_EVIDENCE_DOI = "10.xxxx/example-doi"
$env:MAM_EVIDENCE_DRAFT = "Paste one complete sentence from the article's accessible full text here."
node scripts/verify-live-deployment.mjs
\`\`\`

The sentence must be between 45 and 500 characters and contain 6–60 words so the claim extractor will consider it. The evidence request uses the selected DOI only; it does not run Gemini text generation. It calls the configured OpenAlex, Europe PMC full-text, and Crossref evidence path.

A successful live evidence check requires a \`verified\` or \`partial\` report, at least one inserted exact-text citation, and at least one identity-verified source. A \`no_verified_evidence\` result is a real failed verification, not a pass.

## Interpreting failures

- **Gemini not configured / HTTP 503:** configure a valid server-side \`GEMINI_API_KEY\` or \`MAM_GEMINI_API_KEYS\`, then restart/redeploy.
- **CORS preflight fails:** correct \`APP_URL\` or \`ALLOWED_ORIGINS\`; when TLS ends at a trusted reverse proxy, review \`TRUST_PROXY\`.
- **The evidence endpoint is 404:** the deployed server is stale or is not running the server entry point that mounts the Gemini router.
- **No exact-text citation:** verify the DOI, open-access full-text availability, and that the supplied sentence is copied accurately from that article.
- **Provider timeout/unavailable:** record the provider failure and retry only after checking provider availability; never convert an unavailable result into a verified citation.

## Current completion boundary

The script and runbook are preparation for live verification. They do not claim that a deployment was found, that a browser session was run, or that live providers were contacted. Phase 11 can be marked complete only after the safe smoke checks and the opt-in evidence test have been executed against the actual deployed URL and their outputs reviewed.
