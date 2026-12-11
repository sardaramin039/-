import {
  cleanFullText,
  readHtmlText,
  resolveOpenAccessPmcId,
  resolveOpenAlexHtmlUrl,
  type FullTextEnrichmentSource
} from './full-text-evidence.service';

export interface DiscoveryExcerptInput {
  id: string;
  title: string;
  doi?: string;
  url?: string;
  openAlexId?: string;
  pmid?: string;
  pmcid?: string;
  provider?: string;
}

export interface DiscoveryExcerptResult {
  id: string;
  excerpt?: string;
  evidenceUrl?: string;
  isOpenAccessFullText: boolean;
}

function tokenizeTopic(topic: string): string[] {
  return Array.from(
    new Set(
      (topic || '')
        .normalize('NFKC')
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  ).slice(0, 20);
}

function selectTopicAlignedExcerpt(fullText: string, topicTokens: string[], maxChars = 750): string {
  const units = (fullText || '')
    .split(/(?<=[.!?؟؛…])\s+/u)
    .map((u) => u.replace(/\s+/g, ' ').trim())
    .filter((u) => u.length >= 45 && u.length <= 420);

  if (units.length === 0) return '';

  const scored = units.map((unit, idx) => {
    const lower = unit.toLocaleLowerCase();
    let score = 0;
    for (const token of topicTokens) {
      if (lower.includes(token)) score += token.length >= 6 ? 3 : 2;
    }
    if (/\b(?:method|result|finding|conclu|analy|data|evidence|study|demonstrat|indicat)\w*\b/i.test(lower)) {
      score += 2;
    }
    if (/^(?:copyright|license|acknowledg|funding|conflict of interest|correspondence|author contributions)/i.test(lower)) {
      score -= 6;
    }
    return { unit, idx, score };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const picked: Array<{ idx: number; unit: string }> = [];
  let charTotal = 0;

  for (const candidate of scored) {
    if (candidate.score <= 0 && picked.length > 0) break;
    if (charTotal + candidate.unit.length + 3 > maxChars) continue;
    picked.push({ idx: candidate.idx, unit: candidate.unit });
    charTotal += candidate.unit.length + 3;
    if (picked.length >= 4) break;
  }

  if (picked.length === 0) {
    return units.slice(0, 3).join(' ').slice(0, maxChars).trim();
  }

  picked.sort((a, b) => a.idx - b.idx);
  return picked.map((p) => p.unit).join(' … ').slice(0, maxChars).trim();
}

function inferOpenAlexWorkId(input: DiscoveryExcerptInput): string {
  const raw = String(input.openAlexId || input.url || '').trim();
  const m = raw.match(/(?:openalex\.org\/|^)(W\d{4,14})\b/i);
  return m ? m[1].toUpperCase() : '';
}

async function resolveDoiToOpenAlexId(doi?: string): Promise<string> {
  const cleanDoi = String(doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim();
  if (!/^10\.\d{4,9}\//u.test(cleanDoi)) return '';
  try {
    const res = await fetch(
      `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(cleanDoi)}?select=id`,
      { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4000) }
    );
    if (!res.ok) return '';
    const data = (await res.json()) as { id?: string };
    const m = String(data.id || '').match(/(W\d{4,14})\b/i);
    return m ? m[1].toUpperCase() : '';
  } catch {
    return '';
  }
}

export async function enrichDiscoverySourcesWithOpenAccessExcerpts(
  topic: string,
  sources: DiscoveryExcerptInput[]
): Promise<DiscoveryExcerptResult[]> {
  if (!Array.isArray(sources) || sources.length === 0) return [];
  const topicTokens = tokenizeTopic(topic);
  const limited = sources.slice(0, 6);

  return Promise.all(
    limited.map(async (src): Promise<DiscoveryExcerptResult> => {
      try {
        const enrichmentSource: FullTextEnrichmentSource = {
          id: src.id,
          title: src.title,
          url: src.url,
          pmid: src.pmid,
          pmcid: src.pmcid,
          openAlexId: inferOpenAlexWorkId(src) || (await resolveDoiToOpenAlexId(src.doi)),
          sourceType: src.provider === 'doaj' ? 'DOAJ' : 'OpenAlex'
        };

        const pmcid = await resolveOpenAccessPmcId(enrichmentSource);
        if (pmcid) {
          const xmlUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/${encodeURIComponent(pmcid)}/fullTextXML`;
          const xmlRes = await fetch(xmlUrl, {
            headers: { Accept: 'application/xml,text/xml' },
            signal: AbortSignal.timeout(5500)
          });
          if (xmlRes.ok) {
            const excerpt = selectTopicAlignedExcerpt(cleanFullText(await xmlRes.text()), topicTokens);
            if (excerpt.length >= 80) {
              return { id: src.id, excerpt, evidenceUrl: xmlUrl, isOpenAccessFullText: true };
            }
          }
        }

        const oaHtmlUrl = (await resolveOpenAlexHtmlUrl(enrichmentSource)) ||
          (src.url && /^https:\/\//i.test(src.url) && !/doi\.org\//i.test(src.url) ? src.url : '');
        if (oaHtmlUrl) {
          const htmlText = await readHtmlText(oaHtmlUrl);
          if (htmlText) {
            const excerpt = selectTopicAlignedExcerpt(htmlText, topicTokens);
            if (excerpt.length >= 80) {
              return { id: src.id, excerpt, evidenceUrl: oaHtmlUrl, isOpenAccessFullText: true };
            }
          }
        }
      } catch {
        // Gracefully degrade to bibliographic abstract without blocking generation.
      }
      return { id: src.id, isOpenAccessFullText: false };
    })
  );
}
