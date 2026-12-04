import {
  resolveDoiWithCrossref,
  lookupIsbnWithOpenLibrary,
  lookupIssnWithCrossref,
  lookupPmidWithNcbi,
  lookupPmcidWithEuropePmc,
  lookupOpenAlexWork,
  type PubMedIdentityRecord,
  type EuropePmcIdentityRecord,
  type OpenAlexIdentityRecord
} from './academic-provider-adapters';

export { AcademicProviderError } from './academic-provider-http';
export { AcademicIdentifierValidationError } from './academic-identifiers';
export {
  normalizeDoi,
  normalizeIsbn,
  normalizeIssn,
  normalizePmid,
  normalizePmcid,
  normalizeOpenAlexId
} from './academic-identifiers';
export type {
  PubMedIdentityRecord,
  EuropePmcIdentityRecord,
  OpenAlexIdentityRecord
} from './academic-provider-adapters';
export interface ZoteroItem {
  key: string;
  itemType: string;
  title: string;
  creators: { firstName?: string; lastName?: string; name?: string }[];
  publicationTitle?: string;
  date?: string;
  doi?: string;
  url?: string;
}

export interface MendeleyDocument {
  id: string;
  title: string;
  authors: { first_name?: string; last_name?: string }[];
  year?: number;
  source?: string;
  doi?: string;
}

export interface OrcidProfile {
  orcidId: string;
  creditName: string;
  biography?: string;
  institution?: string;
  publications: {
    title: string;
    journal?: string;
    year?: string;
    doi?: string;
  }[];
}

export interface GoogleScholarMetadata {
  title: string;
  snippet: string;
  link: string;
  authors: string[];
  publicationYear: string;
  citedByCount: number;
  versionsCount: number;
}

export interface DoiResolutionResult {
  doi: string;
  title: string;
  authors: string[];
  publisher: string;
  journal: string;
  publishedYear: string;
  volume?: string;
  issue?: string;
  page?: string;
  url: string;
  citationFormattedAPA: string;
}

export interface IsbnLookupResult {
  isbn: string;
  title: string;
  authors: string[];
  publisher: string;
  publishDate: string;
  pages?: number;
  coverUrl?: string;
  description?: string;
}

export interface IssnLookupResult {
  issn: string;
  journalTitle: string;
  publisher: string;
  country: string;
  quartile: 'Q1' | 'Q2' | 'Q3' | 'Q4' | null;
  impactFactor: number | null;
  openAccess: boolean | null;
  subjects: string[];
}

export interface ResearchTimelineNode {
  id: string;
  phase: string;
  yearOrDuration: string;
  title: string;
  description: string;
  deliverables: string[];
  status: 'تەواوکراو' | 'لە کاردایە' | 'داهاتوو';
}

export interface MindMapNode {
  id: string;
  label: string;
  details?: string;
  children?: MindMapNode[];
}

export interface ResearchOutline {
  title: string;
  abstractSummary: string;
  chapters: {
    chapterNumber: number;
    chapterTitle: string;
    subsections: string[];
    estimatedWordCount: number;
  }[];
}

export interface AcademicTableData {
  title: string;
  headers: string[];
  rows: string[][];
  markdownTable: string;
  latexTable: string;
}

export interface AcademicFigureData {
  title: string;
  type: 'bar' | 'line' | 'pie' | 'concept_flow';
  svgMarkup: string;
  caption: string;
}

export interface JournalMetricsResult {
  journalName: string;
  issn?: string;
  quartile: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  impactFactor: number;
  hIndex: number;
  scope: string;
  acceptanceRatePercentage: number;
  averageReviewWeeks: number;
  matchScorePercentage: number;
}

export interface AuthorHIndexResult {
  authorName: string;
  orcid?: string;
  hIndex: number;
  totalCitations: number;
  i10Index: number;
  topPublications: { title: string; year: string; citations: number }[];
}

export interface WritingTemplateItem {
  id: string;
  type: 'proposal' | 'abstract' | 'dissertation' | 'grant' | 'literature_review';
  titleKurdish: string;
  titleEnglish: string;
  structureSections: { heading: string; placeholderGuide: string }[];
}

/** Provider-backed identifier lookups with shared validation and transport policy. */
export async function resolveDoi(doi: string): Promise<DoiResolutionResult> {
  return resolveDoiWithCrossref(doi);
}

export async function lookupIsbn(isbn: string): Promise<IsbnLookupResult> {
  return lookupIsbnWithOpenLibrary(isbn);
}

export async function lookupIssn(issn: string): Promise<IssnLookupResult> {
  return lookupIssnWithCrossref(issn);
}

export async function lookupPmid(pmid: string): Promise<PubMedIdentityRecord> {
  return lookupPmidWithNcbi(pmid);
}

export async function lookupPmcid(pmcid: string): Promise<EuropePmcIdentityRecord> {
  return lookupPmcidWithEuropePmc(pmcid);
}

export async function lookupOpenAlexId(id: string): Promise<OpenAlexIdentityRecord> {
  return lookupOpenAlexWork(id);
}

/**
 * Deduplicate references array
 */
export function removeDuplicateReferences(references: string[]): { uniqueReferences: string[]; duplicatesRemovedCount: number } {
  const seen = new Set<string>();
  const uniqueReferences: string[] = [];
  let duplicatesRemovedCount = 0;

  for (const ref of references) {
    const normalized = ref.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
    if (normalized.length > 5 && seen.has(normalized)) {
      duplicatesRemovedCount++;
    } else {
      if (normalized.length > 5) seen.add(normalized);
      uniqueReferences.push(ref.trim());
    }
  }

  return { uniqueReferences, duplicatesRemovedCount };
}
