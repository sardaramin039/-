export type ArchiveHealthStatus = 'online' | 'degraded' | 'rate_limited' | 'offline';

export interface ScholarlyArchiveDefinition {
  id: string;
  name: string;
  category: 'indexing' | 'open_access' | 'publisher' | 'library' | 'kurdish_regional';
  probeUrl: string;
}

export interface ArchiveDiagnosticResult {
  id: string;
  name: string;
  category: ScholarlyArchiveDefinition['category'];
  probeUrl: string;
  status: ArchiveHealthStatus;
  httpStatus: number | null;
  latencyMs: number;
  error?: string;
}

export interface ArchivesDiagnosticReport {
  totalArchives: number;
  onlineCount: number;
  degradedCount: number;
  rateLimitedCount: number;
  offlineCount: number;
  averageLatencyMs: number;
  optimized: boolean;
  checkedAt: string;
  archives: ArchiveDiagnosticResult[];
}

export const SCHOLARLY_ARCHIVES_40: ReadonlyArray<ScholarlyArchiveDefinition> = [
  { id: 'crossref', name: 'Crossref Metadata Registry', category: 'indexing', probeUrl: 'https://api.crossref.org/works?rows=1&mailto=research@mam-library.org' },
  { id: 'openalex', name: 'OpenAlex Scholarly Graph', category: 'indexing', probeUrl: 'https://api.openalex.org/works?per-page=1&mailto=research@mam-library.org' },
  { id: 'openlibrary', name: 'Open Library Books Archive', category: 'library', probeUrl: 'https://openlibrary.org/search.json?q=science&limit=1' },
  { id: 'googlebooks', name: 'Google Books Catalog', category: 'library', probeUrl: 'https://www.googleapis.com/books/v1/volumes?q=science&maxResults=1' },
  { id: 'pubmed', name: 'PubMed / NCBI E-Utilities', category: 'indexing', probeUrl: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/einfo.fcgi?retmode=json' },
  { id: 'europepmc', name: 'Europe PMC Life Sciences', category: 'open_access', probeUrl: 'https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=health&pageSize=1&format=json' },
  { id: 'arxiv', name: 'arXiv Preprint Archive', category: 'open_access', probeUrl: 'https://export.arxiv.org/api/query?search_query=all:ai&max_results=1' },
  { id: 'semanticscholar', name: 'Semantic Scholar Graph', category: 'indexing', probeUrl: 'https://api.semanticscholar.org/graph/v1/paper/search?query=linguistics&limit=1' },
  { id: 'doaj', name: 'DOAJ Open Access Journals', category: 'open_access', probeUrl: 'https://doaj.org/api/search/journals/education?pageSize=1' },
  { id: 'core', name: 'CORE Open Research Aggregator', category: 'open_access', probeUrl: 'https://core.ac.uk/' },
  { id: 'base', name: 'BASE Bielefeld Academic Search', category: 'indexing', probeUrl: 'https://www.base-search.net/' },
  { id: 'zenodo', name: 'Zenodo CERN Research Archive', category: 'open_access', probeUrl: 'https://zenodo.org/api/records?size=1' },
  { id: 'datacite', name: 'DataCite DOI Registry', category: 'indexing', probeUrl: 'https://api.datacite.org/dois?page[size]=1' },
  { id: 'orcid', name: 'ORCID Researcher Registry', category: 'indexing', probeUrl: 'https://pub.orcid.org/v3.0/expanded-search/?q=kurdish&rows=1' },
  { id: 'dblp', name: 'DBLP Computer Science Bibliography', category: 'indexing', probeUrl: 'https://dblp.org/search/publ/api?q=nlp&h=1&format=json' },
  { id: 'hal', name: 'HAL French Open Archive', category: 'open_access', probeUrl: 'https://api.archives-ouvertes.fr/search/?q=linguistics&rows=1&wt=json' },
  { id: 'doab', name: 'DOAB Open Access Books', category: 'open_access', probeUrl: 'https://directory.doabooks.org/' },
  { id: 'eric', name: 'ERIC Education Resources', category: 'indexing', probeUrl: 'https://api.ies.ed.gov/eric/?search=curriculum&rows=1&format=json' },
  { id: 'internet_archive', name: 'Internet Archive Scholar', category: 'library', probeUrl: 'https://archive.org/' },
  { id: 'hathitrust', name: 'HathiTrust Digital Library', category: 'library', probeUrl: 'https://www.hathitrust.org/' },
  { id: 'worldcat', name: 'WorldCat Global Library Catalog', category: 'library', probeUrl: 'https://www.worldcat.org/' },
  { id: 'loc', name: 'Library of Congress Catalog', category: 'library', probeUrl: 'https://www.loc.gov/' },
  { id: 'gallica', name: 'Gallica BnF Digital Archive', category: 'library', probeUrl: 'https://gallica.bnf.fr/' },
  { id: 'europeana', name: 'Europeana Cultural Heritage', category: 'library', probeUrl: 'https://www.europeana.eu/' },
  { id: 'wikidata', name: 'Wikidata Scholarly Entities', category: 'indexing', probeUrl: 'https://www.wikidata.org/w/api.php?action=wbsearchentities&search=kurdish&language=en&limit=1&format=json' },
  { id: 'jstor', name: 'JSTOR Humanities Archive', category: 'publisher', probeUrl: 'https://www.jstor.org/' },
  { id: 'springer', name: 'SpringerLink Academic Archive', category: 'publisher', probeUrl: 'https://link.springer.com/' },
  { id: 'sciencedirect', name: 'ScienceDirect / Elsevier', category: 'publisher', probeUrl: 'https://www.sciencedirect.com/' },
  { id: 'wiley', name: 'Wiley Online Library', category: 'publisher', probeUrl: 'https://onlinelibrary.wiley.com/' },
  { id: 'tandfonline', name: 'Taylor & Francis Online', category: 'publisher', probeUrl: 'https://www.tandfonline.com/' },
  { id: 'oxford_academic', name: 'Oxford University Press Academic', category: 'publisher', probeUrl: 'https://academic.oup.com/' },
  { id: 'cambridge_core', name: 'Cambridge Core Academic Archive', category: 'publisher', probeUrl: 'https://www.cambridge.org/core' },
  { id: 'sage', name: 'SAGE Academic Journals', category: 'publisher', probeUrl: 'https://journals.sagepub.com/' },
  { id: 'ieee_xplore', name: 'IEEE Xplore Digital Library', category: 'publisher', probeUrl: 'https://ieeexplore.ieee.org/' },
  { id: 'acm_dl', name: 'ACM Digital Library', category: 'publisher', probeUrl: 'https://dl.acm.org/' },
  { id: 'philpapers', name: 'PhilPapers Philosophy Archive', category: 'open_access', probeUrl: 'https://philpapers.org/' },
  { id: 'kurdish_wiki', name: 'ویکیپیدیای کوردی (سۆرانی)', category: 'kurdish_regional', probeUrl: 'https://ckb.wikipedia.org/w/api.php?action=query&meta=siteinfo&format=json' },
  { id: 'kurdipedia', name: 'ئەرشیفی کوردیپێدیا', category: 'kurdish_regional', probeUrl: 'https://www.kurdipedia.org/' },
  { id: 'suh_journal', name: 'گۆڤاری زانکۆی سەلاحەدین (Zanco)', category: 'kurdish_regional', probeUrl: 'https://zancojournals.su.edu.krd/' },
  { id: 'koya_journal', name: 'گۆڤاری زانکۆی کۆیە (ARO)', category: 'kurdish_regional', probeUrl: 'https://aro.koyauniversity.org/' }
];

const PROBE_TIMEOUT_MS = 2600;
const PROBE_CONCURRENCY = 10;

async function probeSingleArchive(def: ScholarlyArchiveDefinition): Promise<ArchiveDiagnosticResult> {
  const start = Date.now();
  const headers = {
    'User-Agent': 'Mam-Professor-Academic-Platform/1.0 (mailto:research@mam-library.org)',
    Accept: 'application/json, text/html;q=0.8, */*;q=0.5'
  };

  try {
    const method = def.probeUrl.includes('?') || def.probeUrl.includes('/api/') ? 'GET' : 'HEAD';
    let res = await fetch(def.probeUrl, {
      method,
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    });
    if (method === 'HEAD' && (res.status === 405 || res.status === 501)) {
      res = await fetch(def.probeUrl, {
        method: 'GET',
        headers,
        redirect: 'follow',
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
      });
    }

    const latencyMs = Math.max(1, Date.now() - start);
    if (res.status === 429) {
      return { id: def.id, name: def.name, category: def.category, probeUrl: def.probeUrl, status: 'rate_limited', httpStatus: 429, latencyMs, error: 'HTTP 429 (Rate Limited)' };
    }
    if (res.status >= 200 && res.status < 400) {
      return { id: def.id, name: def.name, category: def.category, probeUrl: def.probeUrl, status: latencyMs > 1800 ? 'degraded' : 'online', httpStatus: res.status, latencyMs };
    }
    if (res.status === 401 || res.status === 403) {
      return { id: def.id, name: def.name, category: def.category, probeUrl: def.probeUrl, status: 'degraded', httpStatus: res.status, latencyMs, error: `HTTP ${res.status} (Gateway Restricted)` };
    }
    return { id: def.id, name: def.name, category: def.category, probeUrl: def.probeUrl, status: 'offline', httpStatus: res.status, latencyMs, error: `HTTP ${res.status}` };
  } catch (err: unknown) {
    const latencyMs = Math.max(1, Date.now() - start);
    const msg = err instanceof Error ? err.message : 'Connection failed';
    return { id: def.id, name: def.name, category: def.category, probeUrl: def.probeUrl, status: 'offline', httpStatus: null, latencyMs, error: msg.slice(0, 100) };
  }
}

export async function runAll40ArchivesDiagnostics(): Promise<ArchivesDiagnosticReport> {
  const results: ArchiveDiagnosticResult[] = new Array(SCHOLARLY_ARCHIVES_40.length);
  let cursor = 0;

  const workers = Array.from({ length: PROBE_CONCURRENCY }, async () => {
    while (cursor < SCHOLARLY_ARCHIVES_40.length) {
      const idx = cursor++;
      results[idx] = await probeSingleArchive(SCHOLARLY_ARCHIVES_40[idx]);
    }
  });
  await Promise.all(workers);

  const onlineCount = results.filter((r) => r.status === 'online').length;
  const degradedCount = results.filter((r) => r.status === 'degraded').length;
  const rateLimitedCount = results.filter((r) => r.status === 'rate_limited').length;
  const offlineCount = results.filter((r) => r.status === 'offline').length;
  const reachable = results.filter((r) => r.status === 'online' || r.status === 'degraded');
  const averageLatencyMs = reachable.length
    ? Math.round(reachable.reduce((sum, r) => sum + r.latencyMs, 0) / reachable.length)
    : 0;

  return {
    totalArchives: results.length,
    onlineCount,
    degradedCount,
    rateLimitedCount,
    offlineCount,
    averageLatencyMs,
    optimized: onlineCount >= 10 && averageLatencyMs <= 1600,
    checkedAt: new Date().toISOString(),
    archives: results
  };
}
