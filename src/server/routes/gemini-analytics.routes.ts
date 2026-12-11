import { Router } from 'express';
import { Type, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { getGeminiClient } from '../services/gemini.service';
import { getWritingFailure } from './gemini-evolution-multimodal.routes';
import {
  getOrderedModelFallbackChain,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';
import { manuscriptEditorialService } from '../services/manuscript-editorial.service';

export interface GeneratedAbstractPayload {
  kurdishAbstract: string;
  englishAbstract: string;
  keywordsKurdish: string[];
  keywordsEnglish: string[];
  methodologyHighlight: string;
  notes?: string;
}

export interface DocumentComparisonAiReport {
  executiveSummary: string;
  stylisticDifferences: string[];
  contentDifferences: string[];
  sharedThemes: string[];
  methodologicalComparison: string;
}

function extractTextFromResponse(response: {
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

async function generateStructuredJson<T>(
  contents: string,
  systemInstruction: string,
  responseSchema: Record<string, unknown>,
  emptyErrorMsg: string
): Promise<T> {
  const models = getOrderedModelFallbackChain();
  let lastError: unknown;
  for (const model of models) {
    try {
      const ai = getGeminiClient();
      const config = sanitizeGeminiConfigForModel(model, {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 8192
      });
      const response = await ai.models.generateContent({ model, contents, config });
      const rawText = extractTextFromResponse(response as Parameters<typeof extractTextFromResponse>[0]);
      if (rawText) {
        const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        return JSON.parse(cleaned) as T;
      }
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error(emptyErrorMsg);
}

export function registerGeminiAnalyticsRoutes(router: Router): void {
  router.post('/generate-abstract', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        projectTitle?: string;
        subject?: string;
        researchMethod?: string;
        academicLevel?: string;
        writingType?: string;
        contentSummary?: string;
        languageMode?: 'bilingual' | 'kurdish' | 'english';
      };

      const projectTitle = String(body.projectTitle || '').trim().slice(0, 400);
      const subject = String(body.subject || '').trim().slice(0, 240);
      const researchMethod = String(body.researchMethod || '').trim().slice(0, 240);
      const academicLevel = String(body.academicLevel || 'ماستەر').trim().slice(0, 80);
      const writingType = String(body.writingType || 'توێژینەوەی زانستی').trim().slice(0, 80);
      const contentSummary = String(body.contentSummary || '').trim().slice(0, 24_000);
      const languageMode = body.languageMode || 'bilingual';

      if (!projectTitle && !contentSummary) {
        res.status(400).json({
          success: false,
          error: 'پێویستە لانیکەم ناونیشانی پڕۆژە یان پوختەی ناوەڕۆک بنێردرێت.'
        });
        return;
      }

      const contents = [
        `تۆ سەرنووسەرێکی ئەکادیمیی باڵایت. لەسەر بنەمای ئەم زانیارییانەی پڕۆژە، پوختەیەکی توێژینەوەی ئەکادیمی (Research Abstract) بە پێکهاتەی IMRaD (ئامانج، میتۆدۆلۆژیا، دەرئەنجامە سەرەکییەکان/ئاراستەی شیکاری، و بایەخی زانستی) ئامادە بکە.`,
        `یاسای زانستیی پۆڵایین: هیچ ژمارە، ڕێژەی ئاماری، تاقیکردنەوە یان سەرچاوەیەک دروست مەکە کە لە زانیارییەکانی خوارەوەدا نەهاتبێت. ئەگەر ناوەڕۆکی کورتە نەدرابێت، پوختەکە وەک چوارچێوەی توێژینەوە بنووسە و لە خانەی notes بە تێبینییەکی کوردی ئاماژەی پێ بدە.`,
        `ناونیشانی پڕۆژە: ${projectTitle || 'دیاری نەکراوە'}`,
        `بابەت و بوار: ${subject || 'دیاری نەکراوە'}`,
        `جۆری نووسین و ئاست: ${writingType} (${academicLevel})`,
        `میتۆدی توێژینەوە: ${researchMethod || 'میتۆدی شیکاری'}`,
        `دۆخی زمان: ${languageMode}`,
        `پوختەی ناوەڕۆک و بەشەکان:\n${contentSummary || 'تەنها ناونیشان و بوار بەردەستن.'}`
      ].join('\n\n');

      const abstract = await generateStructuredJson<GeneratedAbstractPayload>(
        contents,
        'تۆ سەرنووسەرێکی ئەکادیمی باڵای کوردیت (سۆرانیی پێوەر). وەڵامەکەت تەنها بە شێوازی JSON بێت بەبێ زیادەڕەوی یان هەڵبەستنی زانیاری.',
        {
          type: Type.OBJECT,
          properties: {
            kurdishAbstract: { type: Type.STRING },
            englishAbstract: { type: Type.STRING },
            keywordsKurdish: { type: Type.ARRAY, items: { type: Type.STRING } },
            keywordsEnglish: { type: Type.ARRAY, items: { type: Type.STRING } },
            methodologyHighlight: { type: Type.STRING },
            notes: { type: Type.STRING }
          },
          required: [
            'kurdishAbstract',
            'englishAbstract',
            'keywordsKurdish',
            'keywordsEnglish',
            'methodologyHighlight'
          ]
        },
        'Gemini بەتاڵ وەڵامی دایەوە لە کاتی دروستکردنی پوختە.'
      );
      res.json({ success: true, abstract });
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  router.post('/compare-documents', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        doc1Name?: string;
        doc1Text?: string;
        doc2Name?: string;
        doc2Text?: string;
        focusAxis?: string;
      };

      const doc1Name = String(body.doc1Name || 'بەڵگەنامەی یەکەم').trim().slice(0, 160);
      const doc2Name = String(body.doc2Name || 'بەڵگەنامەی دووەم').trim().slice(0, 160);
      const doc1Text = String(body.doc1Text || '').trim().slice(0, 35_000);
      const doc2Text = String(body.doc2Text || '').trim().slice(0, 35_000);
      const focusAxis = String(body.focusAxis || '').trim().slice(0, 500);

      if (!doc1Text || !doc2Text) {
        res.status(400).json({
          success: false,
          error: 'پێویستە دەقی هەردوو بەڵگەنامەی یەکەم و دووەم بنێردرێت بۆ شیکاریی بەراوردکاری.'
        });
        return;
      }

      const contents = [
        `شیکارییەکی زانستیی وردی بەراوردکاریی نێوان ئەم دوو بەڵگەنامەیە بکە لە ڕووی شێوازناسی (Style, Tone, Syntax) و ناوەڕۆکەوە (Arguments, Evidence, Concepts).`,
        focusAxis ? `تەوەری داواکراوی بەراوردکاری: ${focusAxis}` : '',
        `--- بەڵگەنامەی یەکەم (${doc1Name}) ---\n${doc1Text}`,
        `--- بەڵگەنامەی دووەم (${doc2Name}) ---\n${doc2Text}`
      ].filter(Boolean).join('\n\n');

      const analysis = await generateStructuredJson<DocumentComparisonAiReport>(
        contents,
        'تۆ شیکارێکی ئەکادیمیی کوردیت (سۆرانیی پێوەر). هەموو خاڵەکان بە بەڵگەی دەقی ڕاستەقینەی هەردوو بەڵگەنامە بنووسە بەبێ هیچ ژمارە یان زانیارییەکی هەڵبەستراو.',
        {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            stylisticDifferences: { type: Type.ARRAY, items: { type: Type.STRING } },
            contentDifferences: { type: Type.ARRAY, items: { type: Type.STRING } },
            sharedThemes: { type: Type.ARRAY, items: { type: Type.STRING } },
            methodologicalComparison: { type: Type.STRING }
          },
          required: [
            'executiveSummary',
            'stylisticDifferences',
            'contentDifferences',
            'sharedThemes',
            'methodologicalComparison'
          ]
        },
        'Gemini وەڵامی بەتاڵی گەڕاندەوە لە کاتی شیکاریی بەراوردکاریدا.'
      );
      res.json({ success: true, analysis });
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  const manuscriptCheckSchema = z.object({
    useAi: z.boolean().optional().default(true),
    chapters: z.array(z.object({
      id: z.number().int().min(0).max(10000),
      title: z.string().max(1000).default(''),
      content: z.string().max(120_000).default('')
    })).min(1).max(60)
  });

  router.post('/manuscript-language-check', async (req, res) => {
    try {
      const parsed = manuscriptCheckSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'تکایە لیستی بەشە نووسراوەکانی دەستنووس بە شێوەیەکی دروست بنێرە.'
        });
        return;
      }
      const audit = await manuscriptEditorialService.checkManuscriptSpellingAndGrammar(
        parsed.data.chapters,
        parsed.data.useAi,
        getGeminiClient
      );
      res.json({ success: true, ...audit });
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  const harvardRestructureSchema = z.object({
    title: z.string().max(1000).default(''),
    content: z.string().min(1).max(85_000),
    subject: z.string().max(400).optional(),
    academicLevel: z.string().max(120).optional(),
    citationStyle: z.string().max(120).optional()
  });

  router.post('/harvard-restructure', async (req, res) => {
    try {
      const parsed = harvardRestructureSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'تکایە دەقی بەش و ناونیشان بە دروستی بنێرە بۆ ڕێکخستنەوەی هارڤارد.'
        });
        return;
      }
      const result = await manuscriptEditorialService.restructureChapterHarvardSorani(
        parsed.data,
        getGeminiClient
      );
      res.json({ success: true, ...result });
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  const enrichChapterSchema = z.object({
    title: z.string().max(1000).default(''),
    content: z.string().min(1).max(85_000),
    subject: z.string().max(400).optional(),
    academicLevel: z.string().max(120).optional(),
    citationStyle: z.string().max(120).optional(),
    sources: z.array(z.object({
      id: z.string().min(1).max(64),
      title: z.string().min(4).max(1000),
      authors: z.array(z.string().max(240)).max(20).default([]),
      year: z.string().max(32).default('n.d.'),
      venue: z.string().max(400).default(''),
      doi: z.string().max(256).optional(),
      isbn: z.string().max(64).optional(),
      url: z.string().max(1000).optional(),
      abstractSnippet: z.string().max(1500).optional(),
      fullTextExcerpt: z.string().max(2500).optional(),
      provider: z.string().max(64).optional()
    })).max(16)
  });

  router.post('/enrich-chapter', async (req, res) => {
    try {
      const parsed = enrichChapterSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'زانیاریی بەش یان لیستی سەرچاوەکان ناتەواوە.'
        });
        return;
      }
      const result = await manuscriptEditorialService.enrichChapterWithResearchAndSources(
        parsed.data,
        getGeminiClient
      );
      res.json({ success: result.accepted, ...result });
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });

  const paraphraseSchema = z.object({
    sentence: z.string().min(10).max(2500),
    matchedSnippet: z.string().max(2500).default(''),
    sourceLabel: z.string().max(400).default(''),
    academicLevel: z.string().max(100).default('دکتۆرا')
  });

  router.post('/paraphrase-academic', async (req, res) => {
    try {
      const parsed = paraphraseSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ success: false, error: 'دەقی ڕستە بۆ داڕشتنەوە ناتەواوە.' });
        return;
      }
      const { sentence, matchedSnippet, sourceLabel, academicLevel } = parsed.data;
      const prompt = [
        `تۆ سەرنووسەری باڵای ئەکادیمیت (ئاستی ${academicLevel}). ئەم ڕستەیە بە شێوازێکی تەواو ڕەسەن و ئەکادیمی بە زمانی کوردیی سۆرانیی پێوەر دابڕێژەرەوە (Paraphrase) بۆ ئەوەی لێکچوونی وشەیی لەگەڵ سەرچاوە بنەڕەتییەکە نەمێنێت، بەبێ گۆڕینی مانای زانستی و بەبێ سڕینەوەی ژمارەی پەراوێز یان سەرچاوە.`,
        'یاسا: تەنها یەک ڕستە یان پەرەگرافی داڕێژراو بگەڕێنەرەوە بەبێ پێشەکی.',
        sourceLabel ? `سەرچاوە: ${sourceLabel}` : '',
        matchedSnippet ? `دەقی هاوشێوەی ناو سەرچاوە:\n${matchedSnippet}` : '',
        `ڕستەی ئێستای توێژەر:\n${sentence}`
      ].filter(Boolean).join('\n\n');

      let lastErr: unknown;
      for (const model of getOrderedModelFallbackChain()) {
        try {
          const ai = getGeminiClient();
          const config = sanitizeGeminiConfigForModel(model, {
            systemInstruction: 'داڕێژەرەوەی ئەکادیمیی سۆرانیت؛ مانای ڕاستەقینە بپارێزە و هیچ زانیارییەکی نوێ مەخەرە ناوەوە.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            maxOutputTokens: 1024
          });
          const resp = await ai.models.generateContent({ model, contents: prompt, config });
          const text = extractTextFromResponse(resp as Parameters<typeof extractTextFromResponse>[0]);
          if (text) {
            res.json({ success: true, paraphrased: text, modelUsed: model });
            return;
          }
        } catch (err) {
          lastErr = err;
        }
      }
      throw lastErr || new Error('نەتوانرا داڕشتنەوە ئەنجام بدرێت.');
    } catch (err: unknown) {
      const failure = getWritingFailure(err);
      res.status(failure.status).json({ success: false, code: failure.code, error: failure.message });
    }
  });
}
