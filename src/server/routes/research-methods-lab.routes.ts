import { Router } from 'express';
import { ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { getGeminiClient } from '../services/gemini.service';
import {
  getOrderedModelFallbackChain,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';
import {
  researchStatisticsIntegrityService,
  type StatisticalInput
} from '../services/research-statistics-integrity.service';
import {
  researchMethodsLabService,
  type MethodsLabMode
} from '../services/research-methods-lab.service';

const methodsLabMode = z.enum([
  'prisma', 'power', 'claim_map', 'provenance', 'framework', 'risk_bias',
  'evidence_grade', 'methodology_gate', 'reporting_guideline'
]);
const requestSchema = z.object({
  mode: z.union([methodsLabMode, z.literal('statistics_integrity')]),
  payload: z.record(z.string(), z.unknown())
}).strict();

const powerPayloadSchema = z.object({
  design: z.enum(['two_group_t', 'correlation']),
  effect: z.number().finite(),
  alpha: z.number().finite(),
  power: z.number().finite(),
  mean1: z.number().finite(),
  mean2: z.number().finite(),
  sd1: z.number().finite(),
  sd2: z.number().finite(),
  n1: z.number().finite(),
  n2: z.number().finite()
}).strict();

const statisticalInputKeys = new Set([
  'sampleSize', 'eventCount', 'reportedPercent', 'pValue', 'alpha',
  'confidenceLevel', 'confidenceInterval', 'mean', 'standardDeviation',
  'sampleSize1', 'sampleSize2', 'mean1', 'mean2', 'standardDeviation1',
  'standardDeviation2', 'effectSize', 'targetPower', 'analysisType',
  'studyDesign', 'conclusion'
]);

function mapPowerInput(payload: z.infer<typeof powerPayloadSchema>): StatisticalInput {
  return {
    alpha: payload.alpha,
    targetPower: payload.power,
    effectSize: payload.effect,
    analysisType: payload.design,
    sampleSize1: payload.n1,
    sampleSize2: payload.n2,
    mean1: payload.mean1,
    mean2: payload.mean2,
    standardDeviation1: payload.sd1,
    standardDeviation2: payload.sd2
  };
}

function boundedPayload(payload: Record<string, unknown>): boolean {
  if (Object.keys(payload).length > 100) return false;
  try {
    return JSON.stringify(payload).length <= 250_000;
  } catch {
    return false;
  }
}

export function createResearchMethodsLabRouter(): Router {
  const router = Router();

  router.post('/run', (req, res): void => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = requestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'داتای Research Methods Lab نادروستە.',
        issues: parsed.error.issues
      });
      return;
    }
    const { mode, payload } = parsed.data;
    if (!boundedPayload(payload)) {
      res.status(413).json({ error: 'قەبارەی داتای شیکاری لە سنووری پارێزراو زیاترە.' });
      return;
    }

    if (mode === 'statistics_integrity') {
      const unknownKeys = Object.keys(payload).filter(key => !statisticalInputKeys.has(key));
      if (unknownKeys.length) {
        res.status(400).json({
          error: 'خانەی نەناسراو لە داتای Statistical Integrity هەیە.',
          unknownKeys
        });
        return;
      }
      const integrity = researchStatisticsIntegrityService.validate(payload as StatisticalInput);
      res.json({
        mode,
        result: {
          ...integrity,
          canProceed: integrity.valid,
          calculationBlocked: !integrity.valid
        },
        generatedAt: new Date().toISOString()
      });
      return;
    }

    if (mode === 'power') {
      const powerInput = powerPayloadSchema.safeParse(payload);
      if (!powerInput.success) {
        res.status(400).json({
          error: 'داتای Power & Effect Size نادروستە.',
          issues: powerInput.error.issues
        });
        return;
      }
      const integrity = researchStatisticsIntegrityService.validate(mapPowerInput(powerInput.data));
      if (!integrity.valid) {
        res.json({
          mode,
          result: {
            ...integrity,
            calculationBlocked: true,
            message: 'ژمێریاری پاوەر بلۆک کرا؛ سەرەتا هەڵە ئامارییەکان چاک بکە.'
          },
          generatedAt: new Date().toISOString()
        });
        return;
      }
    }

    const result = researchMethodsLabService.run(mode as MethodsLabMode, payload);
    res.json({ mode, result, generatedAt: new Date().toISOString() });
  });

  const interpretStatsSchema = z.object({
    tableTitle: z.string().max(400).default(''),
    stats: z.array(z.record(z.string(), z.unknown())).max(30).default([]),
    inferenceResults: z.array(z.record(z.string(), z.unknown())).max(30).default([])
  });

  router.post('/interpret-stats', async (req, res): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = interpretStatsSchema.safeParse(req.body ?? {});
    if (!parsed.success || (parsed.data.stats.length === 0 && parsed.data.inferenceResults.length === 0)) {
      res.status(400).json({
        success: false,
        error: 'داتای ئاماریی وەسفی یان ئینفرێنشاڵ بۆ شیکردنەوە نەنێردراوە.'
      });
      return;
    }

    const prompt = [
      'تۆ شارەزایەکی باڵای شیکاریی ئاماریی (SPSS) و توێژینەوەی زانستیت بە زمانی کوردیی سۆرانیی پێوەر.',
      'لەسەر بنەمای ئەم دەرئەنجامە حیسابکراوانە، پەرەگرافێکی ئەکادیمیی ڕەوان و فەرمی (٤ تا ٦ ڕستە) بنووسە بۆ لێکدانەوەی دەرئەنجامەکان لەناو بەشی شیکاریی داتادا.',
      'یاسای زانستیی توند: تەنها ئەو ژمارە، تێکڕا (Mean)، لادانی پێوانەیی (SD)، t، F، r، χ²، df و p-valueـانە بەکاربهێنە کە لە خوارەوە هاتوون و هیچ ژمارەیەکی تر دروست مەکە.',
      `ناونیشانی خشتە: ${parsed.data.tableTitle || 'شیکاریی ئاماریی داتای توێژینەوە'}`,
      `ئاماری وەسفی:\n${JSON.stringify(parsed.data.stats)}`,
      `تاقیکردنەوە ئینفرێنشاڵەکان:\n${JSON.stringify(parsed.data.inferenceResults)}`
    ].join('\n\n');

    let lastError: unknown;
    for (const model of getOrderedModelFallbackChain()) {
      try {
        const ai = getGeminiClient();
        const config = sanitizeGeminiConfigForModel(model, {
          systemInstruction: 'تۆ سەرنووسەر و ئامارزانی ئەکادیمیی سۆرانیت. تەنها لەسەر بنەمای ژمارە دراوەکان لێکدانەوە بنووسە.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          maxOutputTokens: 2048
        });
        const response = await ai.models.generateContent({ model, contents: prompt, config });
        const text = (response.text || '').trim();
        if (text) {
          res.json({ success: true, interpretation: text, modelUsed: model });
          return;
        }
      } catch (err) {
        lastError = err;
      }
    }

    const msg = lastError instanceof Error ? lastError.message : 'نەتوانرا لێکدانەوەی ئاماری بە AI دروست بکرێت.';
    res.status(502).json({ success: false, error: msg });
  });

  return router;
}
