# Phase 6 — Provider Adapters and Source Identity Policy

## Supported identifiers and provider authorities

| Identifier | Canonical form | Provider adapter | Identity check |
|---|---|---|---|
| DOI | Lower-case DOI name | Crossref works API | Exact returned DOI plus bibliographic metadata |
| ISBN-10 / ISBN-13 | Upper-case compact ISBN | Open Library Search API | Check digit, returned ISBN key, title and supplied author |
| ISSN | NNNN-NNNN | Crossref journals API | Check digit, exact returned ISSN, journal title and available publisher |
| PMID | Decimal PubMed ID | NCBI ESummary | Exact returned UID plus title and supplied author/year |
| PMCID | Upper-case PMC identifier | Europe PMC | Exact returned PMCID plus title and supplied author/year |
| OpenAlex Work ID | Upper-case W identifier | OpenAlex Works API | Exact returned Work ID plus title and supplied author/year |

Search-index metadata and full-text retrieval are separate concerns. An identity match does not prove peer review, source quality, open-access status, full-text availability, or claim entailment.

## Normalization

- DOI accepts a bare DOI, doi: label, or allow-listed DOI resolver URL. It rejects whitespace, malformed prefixes, oversized values, URL credentials, unexpected hosts, query strings, and fragments.
- ISBN accepts ISBN-10 and ISBN-13 with ordinary spaces or hyphens. It validates ISBN-10 modulo-11 and ISBN-13 alternating 1/3 weights. Invalid alphabetic characters are rejected rather than silently stripped.
- ISSN validates its modulo-11 check digit and is returned in canonical 4-4 form.
- PMID, PMCID and OpenAlex accept canonical IDs and supported official provider URLs; unexpected hosts and malformed paths are rejected.
- Identifier validation failure is a rejected input, not evidence that a source was fabricated.

## Provider transport policy

The shared provider JSON transport applies:
- Default timeout: 5 seconds; caller may select 250 ms–15 seconds.
- Default retries: one retry; hard maximum two retries.
- Retries only transient network/timeouts and HTTP 408, 425, 429, 500, 502, 503, and 504.
- Bounded delay, honoring a bounded Retry-After hint when present.
- JSON content-type and parse validation.
- Default response limit 2 MiB; configurable up to 5 MiB and enforced while streaming.
- Typed errors distinguish NOT_FOUND, RATE_LIMITED, ACCESS_DENIED, TIMEOUT, NETWORK_ERROR, UPSTREAM_ERROR, INVALID_RESPONSE, and RESPONSE_TOO_LARGE.

## Bibliographic match thresholds

| Source identity | Minimum title/journal similarity |
|---|---:|
| DOI | 82% |
| ISBN | 78% |
| ISSN | 85% |
| PMID | 82% |
| PMCID | 82% |
| OpenAlex | 82% |
| Crossref metadata fallback | 84% |

Where the input contains author names, at least 50% token overlap is required. Where the input contains a publication year, the external publication year must be within one year. ISSN is matched against the supplied journal/container/publication title, never the article title. A provider record found for an ISSN without journal context is retained as unverified rather than rejected.

All supplied identifiers must resolve and agree. A mismatch rejects the identity verification decision, but it is not labelled proof of fabrication. A provider outage or timeout yields unverified, not a false fabrication verdict. Absence from a single provider is not proof that an item does not exist elsewhere.

## Workload limit

A single source-verification call performs provider lookups for at most 20 source records, in batches of four source records at a time. Additional input records remain in the returned report with unverified status and VERIFICATION_BATCH_LIMIT diagnostics; they are not silently dropped or allowed to exceed the outbound request budget.

## Trust and academic integrity boundary

Identity verification only confirms that an authoritative provider record matches the submitted bibliographic identity under these deterministic thresholds. It does not set the source as peer-reviewed. Citation eligibility continues to require server-owned full text and evidence-level checks from the Phase 5 pipeline. No score in this phase is a journal impact factor, quality ranking, or academic merit score.
