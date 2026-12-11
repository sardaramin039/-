import { Router } from 'express';
import { GeminiCoreEngine } from '../../lib/gemini/CoreEngine';
import { getGeminiClient } from '../services/gemini.service';
import { apiConfigService } from '../services/api-config.service';
import {
  DEFAULT_GEMINI_PRIMARY_MODEL,
  normalizeGeminiModel,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';

export function getWritingFailure(error: unknown): { status: number; code: string; message: string } {
  const err = error as { status?: number; statusCode?: number; code?: string | number; message?: string };
  const status = Number(err?.status ?? err?.statusCode);
  const detail = String(err?.message || '').toLowerCase();

  if (status === 429 || detail.includes('429') || detail.includes('quota') || detail.includes('resource_exhausted')) {
    return { status: 429, code: 'GEMINI_QUOTA_EXCEEDED', message: 'کۆتای Gemini تەواو بوو. کلیلێکی تر زیاد بکە یان دوای چەند خولەکێک دووبارە هەوڵ بدەرەوە.' };
  }
  if (status === 401 || status === 403 || detail.includes('api key not valid') || detail.includes('permission_denied') || detail.includes('unauthorized')) {
    return { status: 503, code: 'GEMINI_KEY_REJECTED', message: 'کلیلی Gemini ڕەتکرایەوە یان مۆڵەتی پێویستی نییە. لە Secrets ـی سێرڤەر کلیلی دروست دابنێ و سێرڤەرەکە نوێ بکەرەوە.' };
  }
  if (status === 503 || detail.includes('unavailable') || detail.includes('overloaded')) {
    return { status: 503, code: 'GEMINI_UNAVAILABLE', message: 'خزمەتگوزاری Gemini بەردەست نییە. کەمێک چاوەڕێ بکە و دووبارە هەوڵ بدەرەوە.' };
  }

  const configuredKeys = apiConfigService.getApiKeys();
  let safeDetail = String(err?.message || '');
  for (const key of configuredKeys) safeDetail = safeDetail.split(key).join('[redacted]');
  safeDetail = safeDetail.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]').slice(0, 240);
  return {
    status: 502,
    code: typeof err?.code === 'string' && /^[A-Z0-9_]+$/.test(err.code) ? err.code : 'GEMINI_GENERATION_FAILED',
    message: safeDetail
      ? `نووسینی Gemini سەرکەوتوو نەبوو: ${safeDetail}`
      : 'نووسینی Gemini سەرکەوتوو نەبوو؛ هیچ دەقێک وەرنەگیرا.'
  };
}

export function getResponseText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const record = value as { rawText?: unknown; text?: unknown; content?: unknown };
  const text = record.rawText ?? record.text ?? record.content;
  if (typeof text === 'string') return text;
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

export function registerGeminiAuxiliaryRoutes(router: Router): void {
  router.post('/stream', async (req, res) => {
    try {
      const { prompt, systemInstruction = '', model = DEFAULT_GEMINI_PRIMARY_MODEL } = req.body;
      if (!prompt) {
        res.status(400).json({ success: false, error: 'دەقی داواکراو پێویستە.' });
        return;
      }
      const targetModel = normalizeGeminiModel(model);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const ai = getGeminiClient();
      const responseStream = await ai.models.generateContentStream({
        model: targetModel,
        contents: prompt,
        config: systemInstruction
          ? sanitizeGeminiConfigForModel(targetModel, { systemInstruction })
          : undefined
      });

      for await (const chunk of responseStream) {
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }
      res.write('data: [DONE]\n\n');
      res.end();
    } catch (err: any) {
      console.error('Gemini stream error:', err);
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: err?.message || 'Streaming failed' });
      } else {
        res.write(`data: ${JSON.stringify({ error: err?.message || 'Streaming failed' })}\n\n`);
        res.end();
      }
    }
  });

  router.post('/generate_embedding', async (req, res) => {
    try {
      const { text } = req.body;
      if (!text) {
        res.status(400).json({ success: false, error: 'دەق پێویستە.' });
        return;
      }
      const ai = getGeminiClient();
      const response = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: text,
        config: { outputDimensionality: 768 }
      });
      res.json({ success: true, embedding: response.embeddings?.[0]?.values || [] });
    } catch (err: any) {
      console.error('Embedding generation error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Embedding failed' });
    }
  });

  router.post('/count-tokens', async (req, res) => {
    try {
      const { contents, model } = req.body;
      if (!contents) {
        res.status(400).json({ success: false, error: 'contents is required.' });
        return;
      }
      const coreEngine = GeminiCoreEngine.getInstance();
      const totalTokens = await coreEngine.countTokens(contents, model);
      res.json({ success: true, totalTokens });
    } catch (err: any) {
      console.error('Count tokens error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Count tokens failed' });
    }
  });

  router.post('/cache-refresh', async (req, res) => {
    try {
      const { cacheName, ttlSeconds = 7200 } = req.body;
      if (!cacheName) {
        res.status(400).json({ success: false, error: 'cacheName is required.' });
        return;
      }
      const coreEngine = GeminiCoreEngine.getInstance();
      const updated = await coreEngine.refreshContextCache(cacheName, ttlSeconds);
      res.json({ success: updated });
    } catch (err: any) {
      console.error('Cache refresh error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Cache refresh failed' });
    }
  });

  router.post('/grounded-supports', async (req, res) => {
    try {
      const { prompt, systemInstruction } = req.body;
      if (!prompt) {
        res.status(400).json({ success: false, error: 'prompt is required.' });
        return;
      }
      const coreEngine = GeminiCoreEngine.getInstance();
      const result = await coreEngine.generate<any>({
        mode: 'search_grounded',
        prompt,
        systemInstruction: systemInstruction || 'پسپۆڕی شیکاری و دۆزینەوەی سەرچاوەی ئەکادیمی',
        returnGroundingSupports: true
      });
      res.json({ success: true, result });
    } catch (err: any) {
      console.error('Grounding supports error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Grounding supports failed' });
    }
  });

  router.post('/poll-file', async (req, res) => {
    try {
      const { fileName, maxWaitMs = 120000 } = req.body;
      if (!fileName) {
        res.status(400).json({ success: false, error: 'fileName is required.' });
        return;
      }
      const coreEngine = GeminiCoreEngine.getInstance();
      const isActive = await coreEngine.pollFileUntilActive(fileName, maxWaitMs);
      res.json({ success: isActive, state: 'ACTIVE' });
    } catch (err: any) {
      console.error('File poll error:', err);
      res.status(500).json({ success: false, error: err?.message || 'File polling failed' });
    }
  });

  router.post('/audio-dictation', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm;codecs=opus', academicContext = '' } = req.body;
      if (!audioBase64) {
        res.status(400).json({ success: false, error: 'audioBase64 is required.' });
        return;
      }
      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_PRIMARY_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: audioBase64 } },
              {
                text: `تۆ تایپکەر و ڕستەبڕی پسپۆڕی دەقی ئەکادیمیی کوردیت. گوێ لەم تۆمارە دەنگییە بگرە و بە تەواوی دەقەکەی بکە بە زمانی کوردیی فەرمی، زانستی، پاراو و ڕێنووس-ستاندارد.
ڕێساکان:
١. هیچ وشەیەک مەپەڕێنە.
٢. پیتەکان پاک بکەرەوە (ک، ی، ە).
٣. خاڵبەندیی دروست دابنێ.
${academicContext ? `پاشخانی بەشەکە: ${academicContext}` : ''}
تەنها دەقە وەرگێڕدراوەکە بنووسە بێ هیچ قسەیەکی زیادە.`
              }
            ]
          }
        ],
        config: sanitizeGeminiConfigForModel(DEFAULT_GEMINI_PRIMARY_MODEL, { temperature: 0.1 })
      });

      res.json({ success: true, transcript: response.text?.trim() || '' });
    } catch (err: any) {
      console.error('Audio dictation error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Audio dictation failed' });
    }
  });

  router.post('/audio-viva', async (req, res) => {
    try {
      const {
        audioBase64,
        mimeType = 'audio/webm;codecs=opus',
        questionText,
        examinerRole,
        scoringCriteria = []
      } = req.body;

      if (!audioBase64 || !questionText) {
        res.status(400).json({ success: false, error: 'audioBase64 and questionText are required.' });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_PRIMARY_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType, data: audioBase64 } },
              {
                text: `تۆ ئەندامی لێژنەی تاوتوێکردنی تێزی ئەکادیمیت (${examinerRole || 'ناوبژیوانی لێژنە'}).
پرسیارەکە ئەمە بوو: "${questionText}"
پێوەرەکانی نمرەدان: ${scoringCriteria.join('، ')}

گوێ لە وەڵامە دەنگییەکەی توێژەر بگرە لەم فایلە دەنگییەدا و بە شێوازی JSON هەڵسەنگاندنی بکە بەم پێکهاتەیە:
{
  "transcript": "دەقی ئەوەی توێژەر لە دەنگەکەدا بە کوردی وتی",
  "grade": 88,
  "decisionStatus": "پەسەندکرا بە ئەنجامی نایاب",
  "critique": "ڕاڤەی لێژنە لەسەر وەڵامە دەنگییەکە و ئاستی زانستیی وەڵامەکە بە کوردییەکی زۆر بەرز",
  "recommendations": ["تێبینی و پێشنیاری کردەیی یەکەم", "تێبینی دووەم"]
}`
              }
            ]
          }
        ],
        config: sanitizeGeminiConfigForModel(DEFAULT_GEMINI_PRIMARY_MODEL, {
          responseMimeType: 'application/json',
          temperature: 0.2
        })
      });

      res.json({ success: true, evaluation: JSON.parse(response.text || '{}') });
    } catch (err: any) {
      console.error('Audio viva evaluation error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Audio viva evaluation failed' });
    }
  });
}
