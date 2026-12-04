export type AcademicIdentifierKind = 'DOI' | 'ISBN' | 'ISSN' | 'PMID' | 'PMCID' | 'OpenAlex';

export class AcademicIdentifierValidationError extends Error {
  public readonly code = 'INVALID_IDENTIFIER';

  constructor(
    public readonly identifierKind: AcademicIdentifierKind,
    message: string
  ) {
    super(message);
    this.name = 'AcademicIdentifierValidationError';
  }
}

function invalid(kind: AcademicIdentifierKind, value: unknown): never {
  const printable = String(value ?? '').trim().slice(0, 120) || '(empty)';
  throw new AcademicIdentifierValidationError(
    kind,
    `Invalid ${kind} identifier: ${printable}`
  );
}

function extractIdentifierUrl(
  value: string,
  hosts: string[],
  kind: AcademicIdentifierKind
): string {
  try {
    const url = new URL(value);
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      !hosts.includes(url.hostname.toLowerCase()) ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    ) {
      return invalid(kind, value);
    }
    return decodeURIComponent(url.pathname.replace(/^\\/+|\\/+$/gu, ''));
  } catch {
    return invalid(kind, value);
  }
}

/** Canonical DOI in lower case; accepts DOI labels and doi.org resolver URLs. */
export function normalizeDoi(value: string): string {
  let candidate = String(value ?? '').trim().normalize('NFKC');
  if (/^https?:\\/\\//iu.test(candidate)) {
    candidate = extractIdentifierUrl(candidate, ['doi.org', 'dx.doi.org'], 'DOI');
  } else {
    candidate = candidate.replace(/^doi\\s*:\\s*/iu, '');
  }

  candidate = candidate.replace(/[.,;]+$/u, '').trim().toLowerCase();
  if (
    candidate.length > 2048 ||
    /[\\s\\u0000-\\u001f\\u007f]/u.test(candidate) ||
    !/^10\\.\\d{4,9}\\/[^\\s]+$/u.test(candidate)
  ) {
    return invalid('DOI', value);
  }
  return candidate;
}

function compactSerialIdentifier(value: string, kind: 'ISBN' | 'ISSN'): string {
  const normalized = String(value ?? '')
    .trim()
    .normalize('NFKC')
    .replace(/[‐‑‒–—−]/gu, '-')
    .replace(new RegExp(`^${kind}\\\\s*:\\\\s*`, 'iu'), '');
  if (!/^[0-9xX\\s-]+$/u.test(normalized)) return invalid(kind, value);
  return normalized.replace(/[\\s-]/gu, '').toUpperCase();
}

export function normalizeIsbn(value: string): string {
  const isbn = compactSerialIdentifier(value, 'ISBN');
  const validShape = /^\\d{9}[\\dX]$/u.test(isbn) || /^\\d{13}$/u.test(isbn);
  if (!validShape || (isbn.length === 13 && !/^97[89]/u.test(isbn))) {
    return invalid('ISBN', value);
  }

  if (isbn.length === 10) {
    const checksum = isbn.split('').reduce((sum, char, index) =>
      sum + (char === 'X' ? 10 : Number(char)) * (10 - index), 0);
    if (checksum % 11 !== 0) return invalid('ISBN', value);
  } else {
    const weighted = isbn.slice(0, 12).split('').reduce((sum, char, index) =>
      sum + Number(char) * (index % 2 === 0 ? 1 : 3), 0);
    if (Number(isbn[12]) !== (10 - weighted % 10) % 10) return invalid('ISBN', value);
  }
  return isbn;
}

export function normalizeIssn(value: string): string {
  const compact = compactSerialIdentifier(value, 'ISSN');
  if (!/^\\d{7}[\\dX]$/u.test(compact)) return invalid('ISSN', value);

  const weighted = compact.slice(0, 7).split('').reduce(
    (sum, digit, index) => sum + Number(digit) * (8 - index), 0
  );
  const remainder = weighted % 11;
  const expected = remainder === 0 ? '0' : remainder === 1 ? 'X' : String(11 - remainder);
  if (compact[7] !== expected) return invalid('ISSN', value);
  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}

export function normalizePmid(value: string): string {
  let candidate = String(value ?? '').trim().normalize('NFKC');
  if (/^https?:\\/\\//iu.test(candidate)) {
    candidate = extractIdentifierUrl(candidate, ['pubmed.ncbi.nlm.nih.gov'], 'PMID')
      .replace(/\\/$/u, '');
  } else {
    candidate = candidate.replace(/^PMID\\s*:\\s*/iu, '');
  }
  if (!/^\\d{1,12}$/u.test(candidate)) return invalid('PMID', value);
  return candidate;
}

export function normalizePmcid(value: string): string {
  let candidate = String(value ?? '').trim().normalize('NFKC');
  if (/^https?:\\/\\//iu.test(candidate)) {
    const path = extractIdentifierUrl(
      candidate,
      ['pmc.ncbi.nlm.nih.gov', 'www.ncbi.nlm.nih.gov'],
      'PMCID'
    );
    const match = path.match(/(?:articles\\/)?(PMC\\d{1,10})$/iu);
    candidate = match?.[1] || '';
  } else {
    candidate = candidate.replace(/^PMCID\\s*:\\s*/iu, '');
  }
  if (!/^PMC\\d{1,10}$/iu.test(candidate)) return invalid('PMCID', value);
  return candidate.toUpperCase();
}

export function normalizeOpenAlexId(value: string): string {
  let candidate = String(value ?? '').trim().normalize('NFKC');
  if (/^https?:\\/\\//iu.test(candidate)) {
    candidate = extractIdentifierUrl(candidate, ['openalex.org', 'www.openalex.org'], 'OpenAlex');
  }
  if (!/^W\\d+$/iu.test(candidate)) return invalid('OpenAlex', value);
  return candidate.toUpperCase();
}
