import axios from 'axios';
import type { AcademicPaper } from './academic-search.service';

const EUROPE_PMC_BASE_URL = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const USER_AGENT = 'Mam-Professor-Academic-Platform/1.0 (mailto:research@mam-library.org)';

function stableFallbackId(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * گەڕانی پاڵپشت لە Europe PMC کاتێک OpenAlex یان Crossref سنووردار دەکرێن (401/403/429)
 */
export async function searchEuropePmcFallback(
  normalizedQuery: string,
  safeLimit: number,
  targetSource: 'openalex' | 'crossref'
): Promise<AcademicPaper[]> {
  try {
    const response = await axios.get(EUROPE_PMC_BASE_URL, {
      params: {
        query: normalizedQuery,
        format: 'json',
        pageSize: safeLimit,
        resultType: 'core',
      },
      headers: { 'User-Agent': USER_AGENT },
      timeout: 8000,
    });

    const results = response.data?.resultList?.result;
    if (!Array.isArray(results)) return [];

    return results
      .map((item: any): AcademicPaper => {
        const title = String(item?.title || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const doi = typeof item?.doi === 'string' && item.doi.trim() ? item.doi.trim() : undefined;
        const pmid = typeof item?.pmid === 'string' && item.pmid.trim() ? item.pmid.trim() : undefined;
        const authors = Array.isArray(item?.authorList?.author)
          ? item.authorList.author
              .map((a: any) => String(a?.fullName || `${a?.firstName || ''} ${a?.lastName || ''}`).trim())
              .filter(Boolean)
          : typeof item?.authorString === 'string'
            ? item.authorString.split(',').map((a: string) => a.trim()).filter(Boolean)
            : [];
        const year = Number(item?.pubYear);
        const cleanAbstract = typeof item?.abstractText === 'string'
          ? item.abstractText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 320)
          : typeof item?.journalTitle === 'string' && item.journalTitle.trim()
            ? `Published in ${item.journalTitle.trim()}`
            : undefined;
        return {
          id: doi || pmid || String(item?.id || `epmc:${stableFallbackId(title)}`),
          title,
          doi,
          authors,
          publicationYear: Number.isInteger(year) && year > 1500 ? year : 0,
          abstract: cleanAbstract,
          source: targetSource,
          url: doi
            ? `https://doi.org/${doi}`
            : pmid
              ? `https://europepmc.org/article/MED/${pmid}`
              : undefined,
        };
      })
      .filter((paper: AcademicPaper) => Boolean(paper.title && paper.id));
  } catch {
    return [];
  }
}
