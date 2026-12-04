export interface SourceIdentityInput {
  id?: string;
  sourceId?: string;
  title: string;
  author?: string;
  authors?: string[];
  year?: string | number;
  doi?: string;
  crossrefId?: string;
  isbn?: string;
  issn?: string;
  pmid?: string;
  pmcid?: string;
  openAlexId?: string;
  semanticScholarId?: string;
  publisher?: string;
  journal?: string;
  containerTitle?: string;
  publicationTitle?: string;
}

export interface ProviderRecord {
  kind: string;
  provider: string;
  identifier: string;
  title: string;
  authors: string[];
  year: string;
  journal: string;
  publisher: string;
  doi?: string;
  pmid?: string;
  pmcid?: string;
  isbn?: string;
  issn?: string;
  openAlexId?: string;
}

export interface MatchDecision {
  matched: boolean;
  score: number;
  threshold: number;
  details: string;
}

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function tokens(value: string): Set<string> {
  return new Set(normalizeText(value).split(' ').filter(token => token.length > 2));
}

function similarity(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap++;
  return overlap / Math.max(a.size, b.size);
}

function authorSimilarity(input: string[], external: string[]): number {
  const a = new Set(input.flatMap(value => [...tokens(value)]));
  const b = new Set(external.flatMap(value => [...tokens(value)]));
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const token of a) if (b.has(token)) overlap++;
  return overlap / a.size;
}

export function sourceAuthors(source: SourceIdentityInput): string[] {
  if (Array.isArray(source.authors)) {
    return source.authors.map(value => String(value || '').trim()).filter(Boolean);
  }
  return source.author
    ? source.author.split(/[,;،]+/u).map(value => value.trim()).filter(Boolean)
    : [];
}

export function sourceYear(source: SourceIdentityInput): string {
  const match = String(source.year ?? '').match(/\b(?:18|19|20|21)\d{2}\b/u);
  return match?.[0] || '';
}

function normalizedYear(value: string): string {
  const match = String(value || '').match(/\b(?:18|19|20|21)\d{2}\b/u);
  return match?.[0] || '';
}

const TITLE_THRESHOLDS: Record<string, number> = {
  DOI: 0.82,
  ISBN: 0.78,
  ISSN: 0.85,
  PMID: 0.82,
  PMCID: 0.82,
  OpenAlex: 0.82,
  CrossrefMetadata: 0.84
};
const AUTHOR_THRESHOLD = 0.5;

/** Deterministic match thresholds; scores here are metadata similarity, not source quality. */
export function evaluateSourceIdentityMatch(
  source: SourceIdentityInput,
  record: ProviderRecord
): MatchDecision {
  const kind = record.kind;
  const sourceTitle = kind === 'ISSN'
    ? String(source.journal || source.containerTitle || source.publicationTitle || '').trim()
    : source.title;
  if (!sourceTitle) {
    return {
      matched: false,
      score: 0,
      threshold: TITLE_THRESHOLDS[kind] || 0.82,
      details: 'Journal title is required to verify an ISSN against a source record.'
    };
  }

  const titleScore = similarity(sourceTitle, record.title);
  const titleThreshold = TITLE_THRESHOLDS[kind] || 0.82;
  const checks: number[] = [titleScore];
  let matched = titleScore >= titleThreshold;
  const reasons: string[] = [
    'title ' + Math.round(titleScore * 100) + '% (minimum ' + Math.round(titleThreshold * 100) + '%)'
  ];

  const inputAuthors = sourceAuthors(source);
  if (kind !== 'ISSN' && inputAuthors.length) {
    const authorsScore = authorSimilarity(inputAuthors, record.authors);
    checks.push(authorsScore);
    const authorsMatched = authorsScore >= AUTHOR_THRESHOLD;
    matched = matched && authorsMatched;
    reasons.push(
      'authors ' + Math.round(authorsScore * 100) + '% (minimum ' +
      Math.round(AUTHOR_THRESHOLD * 100) + '%)'
    );
  }

  const year = sourceYear(source);
  const externalYear = normalizedYear(record.year);
  if (kind !== 'ISSN' && year) {
    const yearMatched = Boolean(externalYear) && Math.abs(Number(year) - Number(externalYear)) <= 1;
    checks.push(Number(yearMatched));
    matched = matched && yearMatched;
    reasons.push('year ' + (yearMatched ? 'matched' : 'mismatch'));
  }

  if (kind === 'ISSN') {
    const sourcePublisher = normalizeText(source.publisher || '');
    const recordPublisher = normalizeText(record.publisher || '');
    if (sourcePublisher && recordPublisher) {
      const publisherMatched = sourcePublisher === recordPublisher;
      checks.push(Number(publisherMatched));
      matched = matched && publisherMatched;
      reasons.push('publisher ' + (publisherMatched ? 'matched' : 'mismatch'));
    }
  }

  return {
    matched,
    score: checks.reduce((sum, value) => sum + value, 0) / checks.length,
    threshold: titleThreshold,
    details: reasons.join('; ')
  };
}
