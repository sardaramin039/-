import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import {
  getOrderedModelFallbackChain,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';
import { auditAndFixSoraniSpellingAndGrammar } from '../../lib/gemini/kurdish-orthography.helper';

export interface ManuscriptChapterInput {
  id: number;
  title: string;
  content: string;
}

export interface ChapterLanguageAuditResult {
  id: number;
  title: string;
  updatedTitle: string;
  updatedContent: string;
  spellingFixes: number;
  grammarFixes: number;
  punctuationFixes: number;
  totalFixes: number;
  aiRefined: boolean;
  appliedNotes: string[];
}

export interface ManuscriptLanguageAuditResponse {
  checkedChaptersCount: number;
  affectedChaptersCount: number;
  totalFixes: number;
  aiRefinedChaptersCount: number;
  chapters: ChapterLanguageAuditResult[];
}

export interface HarvardRestructureInput {
  title: string;
  content: string;
  subject?: string;
  academicLevel?: string;
  citationStyle?: string;
}

export interface HarvardRestructureResponse {
  accepted: boolean;
  restructuredContent: string;
  structuralChanges: string[];
  academicSummary: string;
  warning?: string;
}

export interface GroundedSourcePayload {
  id: string;
  title: string;
  authors: string[];
  year: string;
  venue: string;
  doi?: string;
  isbn?: string;
  url?: string;
  abstractSnippet?: string;
  fullTextExcerpt?: string;
  sourceType?: string;
  university?: string;
  provider?: string;
}

export interface EnrichChapterInput {
  title: string;
  content: string;
  subject?: string;
  academicLevel?: string;
  citationStyle?: string;
  sources: GroundedSourcePayload[];
}

export interface EnrichChapterResponse {
  accepted: boolean;
  status: 'enriched' | 'no_sources' | 'rejected_integrity' | 'error';
  enrichedContent: string;
  addedExamplesSummary: string[];
  usedSourceIds: string[];
  warning?: string;
}

function countOccurrences(text: string, fragment: string): number {
  if (!fragment) return 0;
  let count = 0;
  let offset = 0;
  while (offset <= text.length) {
    const idx = text.indexOf(fragment, offset);
    if (idx < 0) break;
    count += 1;
    offset = idx + fragment.length;
  }
  return count;
}

function extractProtectedTokens(text: string): string[] {
  const patterns = [
    /\{\{\s*(?:CITE|CITATION|REF)[^{}]*\}\}/giu,
    /\[\^[^\]\n]+\]/gu,
    /\[(?:[0-9٠-٩۰-۹]+(?:\s*[,;،–-]\s*[0-9٠-٩۰-۹]+)*)\]/gu,
    /\)[0-9٠-٩۰-۹]{1,3}(?=[\s.,،؛:!؟«»\n]|$)/gu,
    /\([^()\n]{1,160}\b(?:19|20)\d{2}[a-z]?\)/giu,
    /\b10\.\d{4,9}\/[^\s<>"')]+/giu,
    /https?:\/\/[^\s<>"')]+/giu,
    /\bISBN(?:-1[03])?:?\s*[0-9X-]{10,20}\b/giu,
    /\bISSN:?\s*[0-9X-]{8,10}\b/giu,
    /\b(?:19|20)\d{2}[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\d|3[01])\b/gu,
    /[0-9٠-٩۰-۹]+(?:[.,٫٬][0-9٠-٩۰-۹]+)?[ \t]*[%٪]/gu
  ];
  return patterns.flatMap((rx) => Array.from(text.matchAll(rx), (m) => m[0]));
}

export function protectedTokensPreservedExactly(original: string, candidate: string): boolean {
  const all = new Set([...extractProtectedTokens(original), ...extractProtectedTokens(candidate)]);
  return Array.from(all).every((tok) => countOccurrences(candidate, tok) === countOccurrences(original, tok));
}

export function preExistingTokensRetained(original: string, candidate: string): boolean {
  const orig = new Set(extractProtectedTokens(original));
  return Array.from(orig).every((tok) => countOccurrences(candidate, tok) >= countOccurrences(original, tok));
}

function extractJsonText(response: {
  text?: string;
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
}): string {
  const direct = response.text?.trim();
  if (direct) return direct;
  const parts = response.candidates?.[0]?.content?.parts || [];
  return parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
}

async function runStructuredGemini<T>(
  getGeminiClient: () => GoogleGenAI,
  contents: string,
  systemInstruction: string,
  responseSchema: Record<string, unknown>,
  temperature = 0.2
): Promise<T> {
  const models = getOrderedModelFallbackChain();
  let lastErr: unknown;
  for (const model of models) {
    try {
      const ai = getGeminiClient();
      const config = sanitizeGeminiConfigForModel(model, {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema,
        temperature,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 8192
      });
      const res = await ai.models.generateContent({ model, contents, config });
      const raw = extractJsonText(res as Parameters<typeof extractJsonText>[0]);
      if (raw) {
        const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        return JSON.parse(cleaned) as T;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('مۆدێلەکان وەڵامیان نەدایەوە.');
}

export class ManuscriptEditorialService {
  async checkManuscriptSpellingAndGrammar(
    chapters: ManuscriptChapterInput[],
    useAi: boolean,
    getGeminiClient: () => GoogleGenAI
  ): Promise<ManuscriptLanguageAuditResponse> {
    const results: ChapterLanguageAuditResult[] = [];
    let affectedChaptersCount = 0;
    let totalFixes = 0;
    let aiRefinedChaptersCount = 0;

    for (const ch of chapters) {
      const titleAudit = auditAndFixSoraniSpellingAndGrammar(ch.title || '');
      const contentAudit = auditAndFixSoraniSpellingAndGrammar(ch.content || '');
      let finalContent = contentAudit.text;
      let aiRefined = false;
      let extraGrammarFixes = 0;
      const notes = [...contentAudit.appliedNotes];

      if (useAi && finalContent.trim().length >= 40 && finalContent.length <= 45_000) {
        try {
          const payload = await runStructuredGemini<{
            correctedText?: string;
            grammarCorrectionsCount?: number;
            highlights?: string[];
          }>(
            getGeminiClient,
            [
              'تەنها هەڵەی ڕێنووسی و ڕێزمانیی کوردی سۆرانیی پێوەر (پیت، پاشگر و پێشگری لکێنراو، ڕێکەوتنی بکەر و کردار، خاڵبەندی) لەم دەقەدا چاک بکە.',
              'هەموو ژمارەی پەراوێز ([1] / [١] یان (دەق)١)، سەرچاوەی ناو کەوانە، DOI، URL، ژمارە، بەروار، و ناونیشانەکان (###) وەک خۆیان بپارێزە و هیچ زانیارییەکی نوێ زیاد مەکە.',
              `بەشی #${ch.id} (${titleAudit.text}):\n${finalContent}`
            ].join('\n\n'),
            'تۆ پشکنەرێکی باڵای ڕێنووس و ڕێزمانی سۆرانیی ئەکادیمیت. وەڵام تەنها JSON بێت.',
            {
              type: Type.OBJECT,
              properties: {
                correctedText: { type: Type.STRING },
                grammarCorrectionsCount: { type: Type.NUMBER },
                highlights: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: ['correctedText']
            },
            0.15
          );
          const candidate = (payload.correctedText || '').trim();
          if (
            candidate.length >= Math.floor(finalContent.length * 0.78) &&
            protectedTokensPreservedExactly(finalContent, candidate)
          ) {
            if (candidate !== finalContent) {
              const postPass = auditAndFixSoraniSpellingAndGrammar(candidate);
              if (protectedTokensPreservedExactly(finalContent, postPass.text)) {
                finalContent = postPass.text;
                aiRefined = true;
                aiRefinedChaptersCount += 1;
                extraGrammarFixes = Math.max(1, Number(payload.grammarCorrectionsCount) || 1);
                for (const h of payload.highlights || []) {
                  if (typeof h === 'string' && h.trim()) notes.push(h.trim().slice(0, 120));
                }
              }
            }
          }
        } catch {
          // Keeps deterministic Sorani fixes if AI call fails or times out.
        }
      }

      const chapterFixes = titleAudit.totalFixes + contentAudit.totalFixes + extraGrammarFixes;
      const changed = titleAudit.text !== (ch.title || '') || finalContent !== (ch.content || '');
      if (changed) affectedChaptersCount += 1;
      totalFixes += chapterFixes;

      results.push({
        id: ch.id,
        title: ch.title,
        updatedTitle: titleAudit.text,
        updatedContent: finalContent,
        spellingFixes: titleAudit.spellingFixes + contentAudit.spellingFixes,
        grammarFixes: titleAudit.grammarFixes + contentAudit.grammarFixes + extraGrammarFixes,
        punctuationFixes: titleAudit.punctuationFixes + contentAudit.punctuationFixes,
        totalFixes: chapterFixes,
        aiRefined,
        appliedNotes: Array.from(new Set(notes)).slice(0, 10)
      });
    }

    return {
      checkedChaptersCount: chapters.length,
      affectedChaptersCount,
      totalFixes,
      aiRefinedChaptersCount,
      chapters: results
    };
  }

  async restructureChapterHarvardSorani(
    input: HarvardRestructureInput,
    getGeminiClient: () => GoogleGenAI
  ): Promise<HarvardRestructureResponse> {
    const raw = (input.content || '').trim();
    if (!raw || raw.length > 85_000) {
      return {
        accepted: false,
        restructuredContent: input.content || '',
        structuralChanges: [],
        academicSummary: '',
        warning: !raw ? 'دەقی بەشەکە بەتاڵە.' : 'قەبارەی دەق لە سنووری ٨٥٬٠٠٠ پیت زیاترە.'
      };
    }

    const baseClean = auditAndFixSoraniSpellingAndGrammar(raw);
    const baseline = protectedTokensPreservedExactly(raw, baseClean.text) ? baseClean.text : raw;

    const prompt = [
      `تۆ پرۆفیسۆر و سەرنووسەری باڵای زمانی کوردی (سۆرانیی پێوەر)یت و شارەزای ستانداردی ڕێکخستن و ڕەوانبێژیی ئەکادیمیی زانکۆی هارڤاردیت.`,
      `دەقی بەشی «${input.title || 'بەش'}» (بوار: ${input.subject || 'ئەکادیمی'} | ئاست: ${input.academicLevel || 'دکتۆرا'} | شێوازی ژێدەر: ${input.citationStyle || 'Harvard'}) بەم پێوەرانەی خوارەوە دابڕێژەرەوە:`,
      '١. ڕستەسازیی سۆرانیی پێوەر و ڕەوان: لادانی درێژدادڕی، ڕێکخستنی پێکهاتەی بکەر-بەرکار-کردار، تێپەڕاندنی هەڵەی لکاندن (بەپێی، لەسەر، لەگەڵ، پاشگری -دا)، و هاوتەریبیی کاتی کردارەکان.',
      '٢. ڕەوانبێژیی ئەکادیمیی هارڤارد: هەر پەرەگرافێک دەبێت بە ڕستەی تەوەرەی ڕوون (Topic Sentence / Claim) دەست پێ بکات، بە بەڵگە و شیکردنەوەی میتۆدی بەهێز بکرێت، زمانێکی بابەتی و بێلایەن بەکاربهێنێت (بەبێ «من/ئێمە» و کلیشەی دووبارە)، و بە گواستنەوەی لۆژیکی ببەسترێتەوە.',
      '٣. یاسای پۆڵایینی پاراستن: هەرگیز هیچ هێمای پەراوێز ([1]، [١] یان (دەقی وەرگیراو)١)، سەرچاوەی ناو کەوانە ((Author, 2022))، DOI، ISBN، URL، بەروار، ژمارە، ڕێژەی سەدی، ناونیشانەکان (###)، و خشتەکان مەگۆڕە و مەسڕەوە. هیچ سەرچاوە یان ژمارەیەکی نوێ دروست مەکە.',
      `دەق:\n${baseline}`
    ].join('\n\n');

    const payload = await runStructuredGemini<{
      restructuredText?: string;
      structuralChanges?: string[];
      academicSummary?: string;
    }>(
      getGeminiClient,
      prompt,
      'تۆ داڕێژەری باڵای ڕستەسازی و ڕەوانبێژیی ئەکادیمیی کوردییت بەپێی ستانداردی هارڤارد. تەنها JSON بگەڕێنەرەوە.',
      {
        type: Type.OBJECT,
        properties: {
          restructuredText: { type: Type.STRING },
          structuralChanges: { type: Type.ARRAY, items: { type: Type.STRING } },
          academicSummary: { type: Type.STRING }
        },
        required: ['restructuredText', 'structuralChanges', 'academicSummary']
      },
      0.25
    );

    const candidateRaw = (payload.restructuredText || '').trim();
    if (!candidateRaw || candidateRaw.length < Math.floor(baseline.length * 0.65)) {
      return {
        accepted: false,
        restructuredContent: raw,
        structuralChanges: [],
        academicSummary: '',
        warning: '⚠️ ڕێکخستنەوەی هارڤارد ڕەتکرایەوە چونکە قەبارەی دەق زۆر کەم کرایەوە؛ دەقە ڕەسەنەکە پارێزرا.'
      };
    }

    if (!protectedTokensPreservedExactly(baseline, candidateRaw)) {
      return {
        accepted: false,
        restructuredContent: raw,
        structuralChanges: [],
        academicSummary: '',
        warning: '⚠️ ڕێکخستنەوەی هارڤارد ڕەتکرایەوە چونکە هێمای سەرچاوە، پەراوێز، ژمارە یان DOI لە دەقەدا گۆڕابوو.'
      };
    }

    const polished = auditAndFixSoraniSpellingAndGrammar(candidateRaw);
    const finalContent = protectedTokensPreservedExactly(baseline, polished.text) ? polished.text : candidateRaw;
    return {
      accepted: true,
      restructuredContent: finalContent,
      structuralChanges: (payload.structuralChanges || []).filter((s) => typeof s === 'string' && s.trim()).slice(0, 8),
      academicSummary: (payload.academicSummary || 'دەقەکە بەپێی ڕستەسازی و ڕەوانبێژیی ئەکادیمیی هارڤارد ڕێکخرایەوە.').trim()
    };
  }

  async enrichChapterWithResearchAndSources(
    input: EnrichChapterInput,
    getGeminiClient: () => GoogleGenAI
  ): Promise<EnrichChapterResponse> {
    const raw = (input.content || '').trim();
    const sources = (input.sources || []).filter((s) => s && typeof s.id === 'string' && typeof s.title === 'string' && s.title.trim().length >= 4);
    if (!raw) {
      return {
        accepted: false,
        status: 'error',
        enrichedContent: '',
        addedExamplesSummary: [],
        usedSourceIds: [],
        warning: 'بەشەکە هێشتا دەقی تێدا نییە بۆ دەوڵەمەندکردن.'
      };
    }
    if (sources.length === 0) {
      return {
        accepted: false,
        status: 'no_sources',
        enrichedContent: raw,
        addedExamplesSummary: [],
        usedSourceIds: [],
        warning: 'هیچ سەرچاوەیەکی پشتڕاستکراوی نوێ (OpenAlex/Crossref/Google Books/RAG) نەدۆزرایەوە؛ بۆ پاراستنی ڕاستگۆیی زانستی هیچ سەرچاوەیەک دروست نەکرا.'
      };
    }

    const validIdMap = new Map(sources.map((s) => [s.id.trim().toUpperCase(), s.id.trim()]));
    const formattedSources = sources.map((s) => {
      const kind = s.sourceType === 'dissertation' ? '[تێزی دکتۆرا]' : s.sourceType === 'thesis' ? '[نامەی ماستەر]' : s.sourceType === 'book' ? '[کتێبی ئەکادیمی]' : '[سەرچاوەی زانستی]';
      const meta = `${kind} ${(s.authors || []).join(', ') || 'Scholarly Author'} (${s.year || 'n.d.'}). "${s.title}". ${s.university || s.venue || ''}${s.doi ? `. DOI: ${s.doi}` : ''}${s.isbn ? `. ISBN: ${s.isbn}` : ''}`;
      const bodyEvidence = s.fullTextExcerpt || s.abstractSnippet || '';
      return `[${s.id}] ${meta}${bodyEvidence ? `\n   بەڵگەی دەقی: ${bodyEvidence.slice(0, 550)}` : ''}`;
    }).join('\n');

    const prompt = [
      `تۆ توێژەر و سەرنووسەرێکی باڵای ئەکادیمیت (ئاستی ${input.academicLevel || 'دکتۆرا'}).`,
      `ئەرکی تۆ دەوڵەمەندکردنی بەشی «${input.title}»ـە بە زیادکردنی **نموونەی لێکۆڵینەوەی پراکتیکی/میتۆدی** و **بەڵگەی ورد و فرەلایەن** بە پێشینەدان بە **کتێبە زانستییەکان، تێزەکانی دکتۆرا و نامەکانی ماستەر** تەنها لەم لیستە ڕاستەقینەیەی خوارەوە:`,
      `سەرچاوە پشتڕاستکراوە بەردەستەکان:\n${formattedSources}`,
      'یاسای توند و نەگۆڕ:',
      '١. هیچ سەرچاوە، نووسەر، ساڵ، DOI، ISBN یان ئامارێک لە دەرەوەی لیستی سەرەوە مەهێنە و هەوڵ بدە زۆرترین سەرچاوەی جۆراوجۆر لە کتێب و تێزەکانی دکتۆرا و ماستەری سەرەوە تێکەڵ بکەیت.',
      '٢. بۆ هەر دەقێکی وەرگیراو، وتە، یان بەڵگەی لێکۆڵینەوە کە لە سەرچاوەکانەوە دەیهێنیت، بە ناچاری بیخەرە ناو کەوانە و ڕاستەوخۆ کۆدی سەرچاوەکەی پێوە بلکێنە وەک `(دارا دوو داری دیت)[SRC_1]` (تەنها IDی دروستی ناو لیستەکە وەک `[SRC_1]` بەکاربهێنە، تا سیستەم بیکات بە `(دارا دوو داری دیت)١`).',
      '٣. هەموو دەقی پێشوو، ناونیشانە لاوەکییەکان (###)، پەراوێزە کۆنەکان ([1]، [١]، (دەق)١)، خشتەکان، و ژمارە ڕەسەنەکان بپارێزە و نەیانفەوتێنە.',
      `دەقی ئێستای بەش:\n${raw}`
    ].join('\n\n');

    const payload = await runStructuredGemini<{
      enrichedText?: string;
      addedExamplesSummary?: string[];
    }>(
      getGeminiClient,
      prompt,
      'تۆ سەرنووسەری توێژینەوەی زانستیت بە سۆرانیی پێوەر. تەنها نموونە و بەڵگە لە سەرچاوە پێدراوەکان تێکەڵی دەقەکە بکە و وەڵام بە JSON بدەرەوە.',
      {
        type: Type.OBJECT,
        properties: {
          enrichedText: { type: Type.STRING },
          addedExamplesSummary: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ['enrichedText', 'addedExamplesSummary']
      },
      0.25
    );

    const candidateRaw = (payload.enrichedText || '').trim();
    if (!candidateRaw || candidateRaw.length < Math.floor(raw.length * 0.85)) {
      return {
        accepted: false,
        status: 'rejected_integrity',
        enrichedContent: raw,
        addedExamplesSummary: [],
        usedSourceIds: [],
        warning: '⚠️ دەستکاریکردنەکە ڕەتکرایەوە چونکە قەبارەی دەقی پێشوو کەم کرایەوە.'
      };
    }

    if (!preExistingTokensRetained(raw, candidateRaw)) {
      return {
        accepted: false,
        status: 'rejected_integrity',
        enrichedContent: raw,
        addedExamplesSummary: [],
        usedSourceIds: [],
        warning: '⚠️ دەستکاریکردنەکە ڕەتکرایەوە چونکە بەشێک لە ژمارە یان پەراوێزە پێشووەکانی تێدا سڕابووەوە.'
      };
    }

    const usedIds = new Set<string>();
    const splitGrouped = candidateRaw.replace(/\[((?:(?:SRC|USR)_\d+(?:\s*[,،;]\s*)?)+)\]/gi, (m, inner: string) => {
      const tokens = inner.match(/(?:SRC|USR)_\d+/gi);
      return tokens && tokens.length > 1 ? tokens.map((t) => `[${t}]`).join(' ') : m;
    });
    const sanitizedTags = splitGrouped.replace(/\[((?:SRC|USR)_\d+)\]/gi, (_full, rawId: string) => {
      const canonical = validIdMap.get(rawId.toUpperCase());
      if (!canonical) return '';
      usedIds.add(canonical);
      return `[${canonical}]`;
    });

    const polished = auditAndFixSoraniSpellingAndGrammar(sanitizedTags);
    const finalContent = preExistingTokensRetained(raw, polished.text) ? polished.text : sanitizedTags;

    return {
      accepted: true,
      status: 'enriched',
      enrichedContent: finalContent,
      addedExamplesSummary: (payload.addedExamplesSummary || []).filter((s) => typeof s === 'string' && s.trim()).slice(0, 8),
      usedSourceIds: Array.from(usedIds)
    };
  }
}

export const manuscriptEditorialService = new ManuscriptEditorialService();
