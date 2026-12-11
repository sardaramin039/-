import { Router, Response } from 'express';
import type { AuthRequest } from '../../middleware/auth';
import { z } from 'zod';
import { geminiSourcesService } from '../services/gemini-sources.service';
import { apiConfigService } from '../services/api-config.service';
import { DEFAULT_GEMINI_PRIMARY_MODEL } from '../../lib/gemini/gemini-model-config.helper';

const discoverSourcesSchema = z.object({
  query: z.string().trim().min(1).max(2000),
  discipline: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(25).default(8),
  timeframe: z.string().trim().max(100).optional()
}).strict();

const organizeReferencesSchema = z.object({
  topic: z.string().trim().min(1).max(2000),
  discipline: z.string().trim().max(200).optional(),
  rawReferences: z.string().max(100_000).default(''),
  citationStyle: z.enum(['apa', 'harvard', 'mla', 'chicago']).default('harvard'),
  language: z.enum(['ckb', 'en', 'ar']).default('ckb')
}).strict();

export function createGeminiAcademicSourcesRouter(): Router {
  const router = Router();

  router.post('/discover-sources', async (req: AuthRequest, res: Response) => {
    const parsed = discoverSourcesSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'داتای گەڕانی سەرچاوەکان نادروستە.',
        issues: parsed.error.issues
      });
      return;
    }

    try {
      const result = await geminiSourcesService.discoverAcademicSources({
        query: parsed.data.query ?? '',
        discipline: parsed.data.discipline,
        limit: parsed.data.limit,
        timeframe: parsed.data.timeframe
      });
      res.json(result);
    } catch (error: unknown) {
      console.error('[Gemini discover-sources error]:', error);
      res.status(500).json({
        error: 'کێشەیەک لە پەیوەندی بە خزمەتگوزاریی سەرچاوەکانی Gemini ڕوویدا.'
      });
    }
  });

  router.post('/organize-references', async (req: AuthRequest, res: Response) => {
    const parsed = organizeReferencesSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'داتای ڕێکخستنی سەرچاوەکان نادروستە.',
        issues: parsed.error.issues
      });
      return;
    }

    try {
      const result = await geminiSourcesService.organizeAndFormatReferences({
        topic: parsed.data.topic ?? '',
        discipline: parsed.data.discipline,
        rawReferences: parsed.data.rawReferences,
        citationStyle: parsed.data.citationStyle,
        language: parsed.data.language
      });
      res.json(result);
    } catch (error: unknown) {
      console.error('[Gemini organize-references error]:', error);
      res.status(500).json({
        error: 'کێشەیەک لە ڕێکخستنی سەرچاوەکان بە Gemini ڕوویدا.'
      });
    }
  });

  router.get('/status', (_req: AuthRequest, res: Response) => {
    const keys = apiConfigService.getApiKeys();
    const isConfigured = keys.length > 0;
    res.json({
      service: 'Gemini Academic Source Discovery',
      mode: isConfigured ? 'Google Gemini + Search Grounding' : 'Free academic indexes',
      model: isConfigured ? DEFAULT_GEMINI_PRIMARY_MODEL : 'free',
      isConfigured,
      hasKey: isConfigured,
      capabilities: [
        'دۆزینەوەی سەرچاوەی ئەکادیمی بە Gemini',
        'ڕێکخستنی بەیبلۆگرافی بە Gemini',
        'ئامادەکردنی ئاماژەدانی ناو دەق'
      ]
    });
  });

  return router;
}
