export interface KurdishJournalDefinition {
  id: string;
  nameKu: string;
  nameEn: string;
  university: string;
  issn: string;
}

export interface KurdishJournalArticle {
  id: string;
  title: string;
  doi?: string;
  authors: string[];
  publicationYear: number;
  journalName: string;
  university: string;
  abstract?: string;
  source: 'kurdish_journal';
  url?: string;
}

export const KURDISH_UNIVERSITY_JOURNALS: ReadonlyArray<KurdishJournalDefinition> = [
  { id: 'zanco_sci', nameKu: 'گۆڤاری زانکۆی سەلاحەدین بۆ زانستە پەتی و کردارییەکان', nameEn: 'Zanco Journal of Pure and Applied Sciences', university: 'Salahaddin University-Erbil', issn: '2218-0230' },
  { id: 'zanco_hum', nameKu: 'گۆڤاری زانکۆی سەلاحەدین بۆ زانستە مرۆڤایەتییەکان', nameEn: 'Zanco Journal of Humanity Sciences', university: 'Salahaddin University-Erbil', issn: '2218-0222' },
  { id: 'koya_aro', nameKu: 'گۆڤاری زانستیی ئارۆ — زانکۆی کۆیە', nameEn: 'ARO-The Scientific Journal of Koya University', university: 'Koya University', issn: '2410-9355' },
  { id: 'duhok_jud', nameKu: 'گۆڤاری زانکۆی دهۆک', nameEn: 'Journal of University of Duhok', university: 'University of Duhok', issn: '1812-7568' },
  { id: 'spu_kjar', nameKu: 'گۆڤاری کوردستان بۆ لێکۆڵینەوەی کرداری (KJAR)', nameEn: 'Kurdistan Journal of Applied Research', university: 'Sulaimani Polytechnic University', issn: '2411-7684' },
  { id: 'sulaimani_jsmc', nameKu: 'گۆڤاری کۆلێژی پزیشکیی زانکۆی سلێمانی', nameEn: 'Journal of Sulaimani Medical College', university: 'University of Sulaimani', issn: '2218-0265' },
  { id: 'garmian_passer', nameKu: 'گۆڤاری پاسەر — زانکۆی گەرمیان', nameEn: 'Passer Journal of Basic and Applied Sciences', university: 'University of Garmian', issn: '2706-5944' },
  { id: 'lfu_qalaai', nameKu: 'گۆڤاری زانستیی قەڵای زانست', nameEn: 'Qalaai Zanist Scientific Journal', university: 'Lebanese French University-Erbil', issn: '2518-6558' },
  { id: 'kurdish_studies', nameKu: 'گۆڤاری نێودەوڵەتیی لێکۆڵینەوە کوردییەکان', nameEn: 'Kurdish Studies', university: 'Transnational Press / International Kurdish Studies', issn: '2051-4883' },
  { id: 'soran_jsu', nameKu: 'گۆڤاری زانکۆی سۆران', nameEn: 'Twejer / Soran University Journal', university: 'Soran University', issn: '2617-0752' }
];

const CROSSREF_HEADERS = {
  'User-Agent': 'Mam-Professor-Academic-Platform/1.0 (mailto:research@mam-library.org)',
  Accept: 'application/json'
};

async function searchKurdishJournalsInOpenAlex(
  cleanQuery: string,
  issnMap: Map<string, KurdishJournalDefinition>,
  safeLimit: number
): Promise<KurdishJournalArticle[]> {
  try {
    const issnPipe = Array.from(issnMap.keys()).join('|');
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(cleanQuery)}&filter=${encodeURIComponent(`primary_location.source.issn:${issnPipe}`)}&per-page=${safeLimit}&mailto=${encodeURIComponent('research@mam-library.org')}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5500) });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => ({}))) as { results?: any[] };
    const out: KurdishJournalArticle[] = [];
    for (const item of Array.isArray(json.results) ? json.results : []) {
      const title = String(item?.display_name || item?.title || '').trim();
      if (title.length < 5) continue;
      const doi = typeof item?.doi === 'string' ? item.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim() : '';
      const issns: string[] = Array.isArray(item?.primary_location?.source?.issn) ? item.primary_location.source.issn : [];
      const matchedDef = issns.map((s) => issnMap.get(String(s).toLowerCase())).find(Boolean);
      const journalName = matchedDef?.nameEn || String(item?.primary_location?.source?.display_name || 'Kurdish University Journal').trim();
      const university = matchedDef?.university || 'Kurdistan Academic Press';
      const authors = Array.isArray(item?.authorships)
        ? item.authorships.map((a: any) => String(a?.author?.display_name || '').trim()).filter(Boolean).slice(0, 4)
        : [];
      out.push({
        id: doi || String(item?.id || `ku_oa_${out.length + 1}`),
        title,
        doi: doi || undefined,
        authors,
        publicationYear: Number.isInteger(item?.publication_year) ? item.publication_year : 0,
        journalName,
        university,
        abstract: `Published in ${journalName} (${university})`,
        source: 'kurdish_journal',
        url: item?.doi || item?.id || undefined
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function searchKurdishUniversityJournals(query: string, limit = 6): Promise<KurdishJournalArticle[]> {
  const cleanQuery = (query || '').normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, 260);
  if (cleanQuery.length < 2) return [];
  const safeLimit = Math.max(1, Math.min(15, Math.floor(limit || 6)));
  const issnMap = new Map(KURDISH_UNIVERSITY_JOURNALS.map((j) => [j.issn.toLowerCase(), j]));
  const issnFilter = KURDISH_UNIVERSITY_JOURNALS.map((j) => `issn:${j.issn}`).join(',');

  const parseItems = (items: any[]): KurdishJournalArticle[] => {
    const out: KurdishJournalArticle[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      const title = String(item?.title?.[0] || '').trim();
      const doi = typeof item?.DOI === 'string' ? item.DOI.trim() : '';
      if (!title || title.length < 5) continue;
      const dedupeKey = (doi || title.toLowerCase()).slice(0, 120);
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const matchedIssn = (Array.isArray(item?.ISSN) ? item.ISSN : [])
        .map((v: unknown) => String(v || '').toLowerCase())
        .find((v: string) => issnMap.has(v));
      const matchedDef = matchedIssn ? issnMap.get(matchedIssn) : undefined;
      const journalName = matchedDef?.nameEn || String(item?.['container-title']?.[0] || 'Kurdish University Journal').trim();
      const university = matchedDef?.university || String(item?.publisher || 'Kurdistan Academic Press').trim();
      const year =
        item?.published?.['date-parts']?.[0]?.[0] ??
        item?.issued?.['date-parts']?.[0]?.[0] ??
        item?.['published-print']?.['date-parts']?.[0]?.[0] ??
        item?.created?.['date-parts']?.[0]?.[0] ??
        0;
      const authors = Array.isArray(item?.author)
        ? item.author.map((a: any) => `${a?.given || ''} ${a?.family || ''}`.trim()).filter(Boolean).slice(0, 4)
        : [];
      const cleanAbstract = typeof item?.abstract === 'string'
        ? item.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 520)
        : `Published in ${journalName} (${university})`;

      out.push({
        id: doi || `ku_journal_${out.length + 1}`,
        title,
        doi: doi || undefined,
        authors,
        publicationYear: Number.isInteger(year) ? year : 0,
        journalName,
        university,
        abstract: cleanAbstract,
        source: 'kurdish_journal',
        url: item?.URL || (doi ? `https://doi.org/${doi}` : undefined)
      });
    }
    return out;
  };

  try {
    const mailto = 'research@mam-library.org';
    const primaryUrl = `https://api.crossref.org/works?query=${encodeURIComponent(cleanQuery)}&filter=${encodeURIComponent(issnFilter)}&rows=${safeLimit}&mailto=${encodeURIComponent(mailto)}`;
    const res1 = await fetch(primaryUrl, { headers: CROSSREF_HEADERS, signal: AbortSignal.timeout(7000) });
    const primary = res1.ok
      ? parseItems(((await res1.json().catch(() => ({}))) as { message?: { items?: any[] } })?.message?.items || [])
      : [];
    if (primary.length >= Math.min(3, safeLimit)) return primary.slice(0, safeLimit);

    const fallbackUrl = `https://api.crossref.org/works?query=${encodeURIComponent(`${cleanQuery} kurdistan kurdish university`)}&filter=${encodeURIComponent(issnFilter)}&rows=${safeLimit}&mailto=${encodeURIComponent(mailto)}`;
    const [res2, openAlexKurdish] = await Promise.all([
      fetch(fallbackUrl, { headers: CROSSREF_HEADERS, signal: AbortSignal.timeout(6000) }).catch(() => null),
      searchKurdishJournalsInOpenAlex(cleanQuery, issnMap, safeLimit)
    ]);
    const cr2 = res2 && res2.ok
      ? parseItems(((await res2.json().catch(() => ({}))) as { message?: { items?: any[] } })?.message?.items || [])
      : [];
    const combined = [...primary, ...cr2, ...openAlexKurdish];
    const unique = new Map(combined.map((a) => [(a.doi || a.title.toLowerCase()), a]));
    return Array.from(unique.values()).slice(0, safeLimit);
  } catch {
    return [];
  }
}
