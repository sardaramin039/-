/**
 * Gemini-assisted academic source tooling.
 * Bibliographic records originate from real academic indexes and Gemini Google Search Grounding;
 * Gemini may only organize, summarize, or format records grounded in retrieved sources or user input.
 */

import { GoogleGenAI } from '@google/genai';
import { academicSearchService, AcademicPaper } from '../../services/academic-search.service';
import { apiConfigService } from './api-config.service';
import { getGeminiClient } from './gemini.service';
import { robustParseJson } from '../utils/json-repair';
import {
  DEFAULT_GEMINI_PRIMARY_MODEL,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';

export interface AcademicSourceItem {
  id?: string;
  title: string;
  authors: string[];
  year: number | string;
  journalOrPublisher: string;
  doi?: string;
  openAlexId?: string;
  url?: string;
  sourceType: 'journal' | 'book' | 'conference' | 'thesis' | 'report';
  citationAPA: string;
  citationHarvard: string;
  citationMLA: string;
  relevanceExplanation: string;
  credibilityScore?: number;
  verificationStatus?: 'retrieved-not-verified' | 'verified';
}

export interface OrganizeReferencesRequest {
  topic: string;
  discipline?: string;
  rawReferences?: string;
  citationStyle?: 'apa' | 'harvard' | 'mla' | 'chicago';
  language?: 'ckb' | 'en' | 'ar';
}

export interface OrganizeReferencesResponse {
  success: boolean;
  topic: string;
  citationStyle: string;
  sortedReferences: AcademicSourceItem[];
  curatedBibliography: string;
  inTextCitationGuide: string;
  methodologyNotes: string;
  provider: string;
}

export interface DiscoverSourcesRequest {
  query: string;
  discipline?: string;
  limit?: number;
  timeframe?: string;
}

export interface DiscoverSourcesResponse {
  success: boolean;
  query: string;
  discoveredSources: AcademicSourceItem[];
  thematicSummary: string;
  suggestedKeywords: string[];
  provider: string;
}

function doiFromUrl(url: string): string | undefined {
  const match = url.match(/(?:doi\.org\/|doi:\s*)(10\.\d{4,9}\/[^\s?#]+)$/i);
  return match?.[1]?.replace(/[.)],;]+$/, '').trim();
}

function openAlexIdFromUrl(url: string): string | undefined {
  const match = url.match(/openalex\.org\/(W\d+)/i);
  return match?.[1];
}

function normalizedContains(haystack: string, needle: unknown): boolean {
  const value = String(needle ?? '').trim();
  return !value || haystack.includes(value.toLocaleLowerCase().normalize('NFKC'));
}

function isRawReferenceMatch(item: AcademicSourceItem, normalizedRaw: string): boolean {
  const authors = Array.isArray(item.authors) ? item.authors : [];
  const fields = [
    item.title,
    ...authors,
    item.year,
    item.doi,
    item.url,
    item.journalOrPublisher
  ];

  return fields
    .filter(value => String(value ?? '').trim())
    .every(value => normalizedContains(normalizedRaw, value));
}

function formatValidatedReference(item: AcademicSourceItem, style: string): string {
  const authors = (Array.isArray(item.authors) ? item.authors : []).filter(Boolean).join(', ');
  const year = String(item.year ?? 'n.d.');
  const title = String(item.title || '').trim();
  const container = String(item.journalOrPublisher || '').trim();
  const identifier = item.doi
    ? ` https://doi.org/${item.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')}`
    : item.url ? ` ${item.url}` : '';
  if (!title) return '';

  if (style === 'mla' || style === 'chicago') {
    return `${authors}. "${title}." ${container}${container ? ', ' : ''}${year}.${identifier}`.trim();
  }
  return `${authors} (${year}). ${title}.${container ? ` ${container}.` : ''}${identifier}`.trim();
}

function formatValidatedBibliography(items: AcademicSourceItem[], style: string): string {
  return items
    .map(item => formatValidatedReference(item, style))
    .filter(Boolean)
    .join('\n');
}

function surnameOf(author: string): string {
  const tokens = author.trim().split(/\s+/).filter(Boolean);
  return tokens[tokens.length - 1] || author.trim();
}

function formatInTextCitation(item: AcademicSourceItem, style: string): string {
  const authors = (Array.isArray(item.authors) ? item.authors : [])
    .map(surnameOf)
    .filter(Boolean);
  const year = String(item.year ?? 'n.d.');
  if (authors.length === 0) return '';
  const first = authors[0];

  if (style === 'mla') {
    if (authors.length === 1) return `(${first})`;
    if (authors.length === 2) return `(${first} and ${authors[1]})`;
    return `(${first} et al.)`;
  }

  if (authors.length === 2) {
    const joiner = style === 'apa' || style === 'chicago' ? ' & ' : ' and ';
    return `(${first}${joiner}${authors[1]}, ${year})`;
  }

  return authors.length > 2
    ? `(${first} et al., ${year})`
    : `(${first}, ${year})`;
}

function formatValidatedCitationGuide(items: AcademicSourceItem[], style: string): string {
  return items
    .map(item => {
      const citation = formatInTextCitation(item, style);
      return citation ? `- ${item.title}: ${citation}` : '';
    })
    .filter(Boolean)
    .join('\n');
}

function mapFreeAcademicRecord(record: AcademicPaper): AcademicSourceItem {
  const item: AcademicSourceItem = {
    id: record.id,
    title: record.title,
    authors: Array.isArray(record.authors) ? record.authors : [],
    year: record.publicationYear > 0 ? record.publicationYear : 'n.d.',
    journalOrPublisher: '',
    doi: record.doi,
    url: record.url,
    sourceType: record.isbn ? 'book' : 'report',
    credibilityScore: 0,
    citationAPA: '',
    citationHarvard: '',
    citationMLA: '',
    relevanceExplanation: 'سەرچاوەکە لە بنکەدراوە ئەکادیمییە خۆڕاییەکان وەرگیراوە؛ پێویستی بە verification ـی زیاتر هەیە.',
    verificationStatus: 'retrieved-not-verified'
  };
  item.citationAPA = formatValidatedReference(item, 'apa');
  item.citationHarvard = formatValidatedReference(item, 'harvard');
  item.citationMLA = formatValidatedReference(item, 'mla');
  return item;
}

function buildDeterministicReferences(rawReferences: string): AcademicSourceItem[] {
  const lines = rawReferences.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const records: Array<[string, string, string, string, string?]> = [];
  for (const line of lines) {
    const parts = line.split(';').map(part => part.trim()).filter(Boolean);
    if (parts.length >= 4 && parts.length <= 5) {
      records.push([parts[0], parts[1], parts[2], parts[3], parts[4]]);
    } else {
      records.push([line, '', 'n.d.', '', undefined]);
    }
  }
  return records.map((record, index) => {
    const [title, authorText, year, container, identifier] = record;
    const doi = identifier?.match(/10\.\d{4,9}\/[^\s]+/i)?.[0];
    const url = identifier && /^https?:\/\//i.test(identifier) ? identifier : undefined;
    const authors = authorText
      ? authorText.split(/\s*,\s*|\s+and\s+/i).map(author => author.trim()).filter(Boolean)
      : [];
    const item: AcademicSourceItem = {
      id: `GEMINI-RAW-${index + 1}`,
      title,
      authors,
      year,
      journalOrPublisher: container,
      doi,
      url,
      sourceType: 'report',
      citationAPA: '',
      citationHarvard: '',
      citationMLA: '',
      relevanceExplanation: 'ڕێکخستنەکە deterministic ـە و هیچ metadata ـی نوێی تێدا زیاد نەکراوە.',
      verificationStatus: 'retrieved-not-verified'
    };
    item.citationAPA = formatValidatedReference(item, 'apa');
    item.citationHarvard = formatValidatedReference(item, 'harvard');
    item.citationMLA = formatValidatedReference(item, 'mla');
    return item;
  });
}

export class GeminiSourcesService {
  constructor(private readonly clientFactory: () => GoogleGenAI = getGeminiClient) {}

  public isGeminiConfigured(): boolean {
    return apiConfigService.getApiKeys().length > 0;
  }

  public async discoverAcademicSources(
    request: DiscoverSourcesRequest
  ): Promise<DiscoverSourcesResponse> {
    const limit = Math.min(Math.max(request.limit || 8, 1), 15);
    const query = [request.query.trim(), request.discipline?.trim()].filter(Boolean).join(' ');

    const indexedRecords = await academicSearchService.searchAll(query, limit).catch((): AcademicPaper[] => []);
    const indexedSources = indexedRecords.map(mapFreeAcademicRecord);

    if (!this.isGeminiConfigured()) {
      return {
        success: true,
        query: request.query,
        discoveredSources: indexedSources,
        thematicSummary: indexedSources.length
          ? 'سەرچاوەکان لە بنکەدراوە ئەکادیمییەکان وەرگیراون؛ هەر یەکەیان پێویستی بە verification ـی جیاواز هەیە.'
          : 'هیچ سەرچاوەیەکی ڕاستەقینە لە بنکەدراوەکاندا نەدۆزرایەوە؛ هیچ سەرچاوەیەکی خەیاڵی دروست نەکرا.',
        suggestedKeywords: [],
        provider: 'Free academic indexes'
      };
    }

    try {
      const ai = this.clientFactory();
      const prompt = `بۆ ئەم پرسیاری توێژینەوەیە بە گەڕانی گووگڵ (Google Search Grounding) سەرچاوەی ئەکادیمی ڕاستەقینە بدۆزەرەوە:
پرسیار: ${query}
بوار: ${request.discipline || 'گشتی'}
سەرچاوە دۆزراوەکان لە بنکەدراوەکان: ${JSON.stringify(indexedSources.slice(0, 6).map(s => ({ title: s.title, year: s.year, doi: s.doi, url: s.url })))}

یاسا:
1. هیچ سەرچاوە، نووسەر، ساڵ، DOI یان بەستەرێک لە خۆتەوە دروست مەکە.
2. پوختەیەکی زانستی بە کوردی سۆرانی بنووسە و چەند کلیلەوشەیەکی توێژینەوە پێشنیار بکە.
وەڵام بە JSON:
{"thematicSummary": "...", "suggestedKeywords": ["..."]}`;

      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_PRIMARY_MODEL,
        contents: prompt,
        config: sanitizeGeminiConfigForModel(DEFAULT_GEMINI_PRIMARY_MODEL, {
          tools: [{ googleSearch: {} }],
          temperature: 0.1
        })
      });

      const groundingChunks = (
        response.candidates?.[0]?.groundingMetadata?.groundingChunks || []
      ) as Array<{ web?: { uri?: string; title?: string } }>;

      const seenUrls = new Set(
        indexedSources.map(s => s.url).filter((u): u is string => Boolean(u))
      );
      const groundedSources: AcademicSourceItem[] = [];

      for (const chunk of groundingChunks) {
        const url = String(chunk.web?.uri || '').trim();
        if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) continue;
        seenUrls.add(url);
        const doi = doiFromUrl(url);
        const openAlexId = openAlexIdFromUrl(url);
        const item: AcademicSourceItem = {
          id: `GEMINI-GROUNDED-${groundedSources.length + 1}`,
          title: String(chunk.web?.title || url).trim(),
          authors: [],
          year: 'n.d.',
          journalOrPublisher: '',
          doi,
          openAlexId,
          url,
          sourceType: 'report',
          credibilityScore: 0,
          citationAPA: '',
          citationHarvard: '',
          citationMLA: '',
          relevanceExplanation: 'سەرچاوەکە لە ڕێگەی Google Search Grounding ـی Gemini دۆزرایەوە؛ metadata ـەکە پێویستی بە Source Verification هەیە.',
          verificationStatus: 'retrieved-not-verified'
        };
        item.citationAPA = formatValidatedReference(item, 'apa');
        item.citationHarvard = formatValidatedReference(item, 'harvard');
        item.citationMLA = formatValidatedReference(item, 'mla');
        groundedSources.push(item);
        if (groundedSources.length >= limit) break;
      }

      const combinedSources = [...groundedSources, ...indexedSources].slice(0, limit);
      let thematicSummary = combinedSources.length
        ? 'سەرچاوەکان بە Google Gemini و Google Search Grounding لەگەڵ بنکەدراوە ئەکادیمییەکان دۆزرانەوە؛ هەر سەرچاوەیەک پێویستی بە verification ـی جیاواز هەیە.'
        : 'هیچ سەرچاوەیەکی پشتڕاستکراو نەدۆزرایەوە.';
      let suggestedKeywords: string[] = [];

      try {
        const parsed = robustParseJson(response.text || '{}') as {
          thematicSummary?: unknown;
          suggestedKeywords?: unknown;
        };
        if (typeof parsed.thematicSummary === 'string' && parsed.thematicSummary.trim()) {
          thematicSummary = parsed.thematicSummary.trim();
        }
        if (Array.isArray(parsed.suggestedKeywords)) {
          suggestedKeywords = parsed.suggestedKeywords
            .filter((value): value is string => typeof value === 'string' && Boolean(value.trim()))
            .slice(0, 12);
        }
      } catch {
        // Keep default summary if Gemini returned plain prose alongside grounding metadata
      }

      return {
        success: true,
        query: request.query,
        discoveredSources: combinedSources,
        thematicSummary,
        suggestedKeywords,
        provider: 'Google Gemini Search Grounding'
      };
    } catch {
      return {
        success: true,
        query: request.query,
        discoveredSources: indexedSources,
        thematicSummary: indexedSources.length
          ? 'سەرچاوەکان لە بنکەدراوە ئەکادیمییەکان وەرگیراون (Gemini کاتییانە بەردەست نەبوو).'
          : 'هیچ سەرچاوەیەک نەدۆزرایەوە.',
        suggestedKeywords: [],
        provider: 'Free academic indexes'
      };
    }
  }

  public async organizeAndFormatReferences(
    request: OrganizeReferencesRequest
  ): Promise<OrganizeReferencesResponse> {
    const rawReferences = (request.rawReferences || '').trim();
    const style = request.citationStyle || 'harvard';

    if (!rawReferences) {
      return {
        success: true,
        topic: request.topic,
        citationStyle: style,
        sortedReferences: [],
        curatedBibliography: '',
        inTextCitationGuide: '',
        methodologyNotes: 'هیچ سەرچاوەیەکی خام دابین نەکراوە؛ بۆ ڕێکخستن سەرچاوەی نوێ لە خۆتەوە دروست نەکرا.',
        provider: 'No-Language-Model'
      };
    }

    if (!this.isGeminiConfigured()) {
      const sortedReferences = buildDeterministicReferences(rawReferences).slice(0, 100);
      return {
        success: true,
        topic: request.topic,
        citationStyle: style,
        sortedReferences,
        curatedBibliography: formatValidatedBibliography(sortedReferences, style),
        inTextCitationGuide: formatValidatedCitationGuide(sortedReferences, style),
        methodologyNotes: 'ئەم ئەنجامە بە formatter ـی deterministic دروستکراوە و هیچ metadata ـی نوێی لە خۆوە زیاد نەکراوە.',
        provider: 'Free deterministic formatter'
      };
    }

    const systemPrompt = `تۆ تەنها ئامرازێکی ڕێکخستنی سەرچاوەیت بە Google Gemini.
یاسا:
١. تەنها ئەو سەرچاوانە ڕێکبخە کە لە rawReferences ـدا هەن.
٢. هیچ سەرچاوە، نووسەر، ساڵ، DOI، URL یان metadata ـی نوێ دروست مەکە.
٣. ئەگەر metadata ـی سەرچاوەیەک ناتەواوە، بە بەتاڵی بهێڵەرەوە؛ پڕی مەکە.
٤. وەڵام تەنها JSON بێت بە پێکهاتەی: {"sortedReferences":[{"title":"...","authors":["..."],"year":"...","journalOrPublisher":"...","doi":"...","url":"...","sourceType":"journal|book|conference|thesis|report"}],"methodologyNotes":"..."}.`;

    const userPrompt = JSON.stringify({
      topic: request.topic,
      discipline: request.discipline || 'گشتی',
      citationStyle: style,
      language: request.language || 'ckb',
      rawReferences
    });

    try {
      const ai = this.clientFactory();
      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_PRIMARY_MODEL,
        contents: userPrompt,
        config: sanitizeGeminiConfigForModel(DEFAULT_GEMINI_PRIMARY_MODEL, {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          temperature: 0.1
        })
      });

      const parsed = robustParseJson(response.text || '{}') as {
        sortedReferences?: AcademicSourceItem[];
        methodologyNotes?: string;
      };

      const normalizedRaw = rawReferences.toLocaleLowerCase().normalize('NFKC');
      const sortedReferences = Array.isArray(parsed.sortedReferences)
        ? parsed.sortedReferences
            .filter((item): item is AcademicSourceItem =>
              Boolean(
                item &&
                typeof item === 'object' &&
                typeof item.title === 'string' &&
                isRawReferenceMatch(item, normalizedRaw)
              )
            )
            .map(item => ({
              ...item,
              citationAPA: formatValidatedReference(item, 'apa'),
              citationHarvard: formatValidatedReference(item, 'harvard'),
              citationMLA: formatValidatedReference(item, 'mla'),
              verificationStatus: 'retrieved-not-verified' as const
            }))
            .slice(0, 100)
        : [];

      const finalReferences = sortedReferences.length > 0
        ? sortedReferences
        : buildDeterministicReferences(rawReferences).slice(0, 100);

      return {
        success: true,
        topic: request.topic,
        citationStyle: style,
        sortedReferences: finalReferences,
        curatedBibliography: formatValidatedBibliography(finalReferences, style),
        inTextCitationGuide: formatValidatedCitationGuide(finalReferences, style),
        methodologyNotes: [
          typeof parsed.methodologyNotes === 'string' ? parsed.methodologyNotes : '',
          'ئەم ئەنجامە formatting ـە بە Google Gemini؛ پشکنینی بوونی سەرچاوە دەبێت لە Source Verification ـدا جێبەجێ بکرێت.'
        ].filter(Boolean).join(' '),
        provider: sortedReferences.length > 0 ? 'Google Gemini Formatting Assistant' : 'Free deterministic formatter'
      };
    } catch {
      const sortedReferences = buildDeterministicReferences(rawReferences).slice(0, 100);
      return {
        success: true,
        topic: request.topic,
        citationStyle: style,
        sortedReferences,
        curatedBibliography: formatValidatedBibliography(sortedReferences, style),
        inTextCitationGuide: formatValidatedCitationGuide(sortedReferences, style),
        methodologyNotes: 'ئەم ئەنجامە بە formatter ـی deterministic دروستکراوە.',
        provider: 'Free deterministic formatter'
      };
    }
  }
}

export const geminiSourcesService = new GeminiSourcesService();
