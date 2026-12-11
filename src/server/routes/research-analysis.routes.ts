import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { GoogleGenAI } from '@google/genai';
import { SYSTEM_PROMPT_ANALYZE_RIGOR } from '../../prompts/system-prompts';
import { robustParseJson } from '../utils/json-repair';
import { multiAgentOrchestratorService } from '../services/multi-agent-orchestrator.service';
import { researchIntelligenceService } from '../services/research-intelligence.service';
import { validateRequest } from '../../middleware/validate.middleware';
import {
  academicRigorSchema,
  academicConsultationSchema,
  methodologySchema,
  multiAgentPipelineSchema,
  researchIntelligenceSchema
} from '../utils/academic-analysis.schemas';
import {
  DEFAULT_GEMINI_PRIMARY_MODEL,
  sanitizeGeminiConfigForModel
} from '../../lib/gemini/gemini-model-config.helper';

export function createResearchAnalysisRouter(getGeminiClient: () => GoogleGenAI): Router {
  const router = Router();
  router.use(['/analyze_academic_rigor', '/academic_consultation', '/construct_methodology', '/multi_agent_pipeline', '/research_intelligence'], requireAuth);

  /**
   * Academic Rigor & Four-Module Analysis Endpoint
   */
  router.post('/analyze_academic_rigor', validateRequest(academicRigorSchema), async (req, res) => {
    try {
      const { title, content, discipline, theoreticalFramework, academicStyle } = req.body;
      if (!content || typeof content !== 'string' || !content.trim()) {
        res.json({
          academicScore: null,
          clarityScore: null,
          methodologyScore: null,
          critiqueSummary: 'ناوەڕۆکی بەش داخڵ نەکراوە؛ تکایە دەق بنووسە بۆ هەڵسەنگاندن.'
        });
        return;
      }

      const ai = getGeminiClient();
      const systemPrompt = SYSTEM_PROMPT_ANALYZE_RIGOR;
      const userPrompt = `پێشکەشکردنی هەڵسەنگاندنێکی ئەکادیمی زۆر قووڵ، ڕاستگۆ و بێ لایەن بۆ ئەم دەقە:
ناونیشانی کار: "${title || 'تێزی گشتی'}"
کایەی زانستی: "${discipline || 'گشتی'}"
چوارچێوەی تیۆری دیاریکراو: "${theoreticalFramework || 'critical_theory'}"
شێوازی سەرچاوەهێنانەوەی زانستی: "${academicStyle || 'harvard'}"

دەق بۆ شیکردنەوە:
"${content}"

تکایە داتاکان بخەرە سەر تەواوترین پێکهاتەی JSON بە زمانی کوردیی نووسراوی فەرمی (سۆرانی پێوەر).`;

      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_PRIMARY_MODEL,
        contents: userPrompt,
        config: sanitizeGeminiConfigForModel(DEFAULT_GEMINI_PRIMARY_MODEL, {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          temperature: 0.3
        })
      });

      res.json(robustParseJson(response.text || ''));
    } catch (error) {
      console.error('Analyze academic rigor error:', error);
      const reqTitle = req.body.title || 'کارێکی ئەکادیمی';
      const reqContent = req.body.content || '';
      
      const fallbackResponse: {
        success: boolean;
        status: 'degraded';
        isFallback: boolean;
        academicScore: number | null;
        toneEvaluation: string;
        citationSuggestions: string;
        plagiarismSimilarity: number | null;
        vocabularyComplexity: string;
        sentencesReform: string[];
        honestyCapExplanation: string;
        requiredHumanActions: string[];
        fallacies: string[];
        hedgingChecks: string[];
        theoreticalConsistency: { frameworkUsed: string; status: string; notes: string };
        crossReferenceStatus: { citationCount: number | null; matchedCount: number | null; mismatches: string[] };
      } = {
        success: false,
        status: 'degraded',
        isFallback: true,
        academicScore: null,
        toneEvaluation: 'هەڵسەنگاندنی خۆکار بەهۆی نەبوونی خزمەتگوزاریی ژیریی دەستکرد بەردەست نییە.',
        citationSuggestions: 'هیچ citation ی نوێ بە شێوەی ئۆفلاین دروست نەکراوە؛ سەرچاوەکان دەبێت بە شێوەی دەرەکی پشتڕاست بکرێنەوە.',
        plagiarismSimilarity: null,
        vocabularyComplexity: 'نەپشکنراو',
        sentencesReform: [],
        honestyCapExplanation: 'سیستەم نمرە، ڕێژەی هاوشێوەیی یان پەیوەندییە تیۆرییەکان لە کاتی نەبوونی AI خەملاندن ناکات.',
        requiredHumanActions: [
          'پێداچوونەوەی دەقی سەرەکی و دیاریکردنی خاڵە پێویستەکان بە شێوەی مرۆیی',
          'پشتڕاستکردنەوەی citation و بەڵگەکان لە سەرچاوە دەرەکییەکان'
        ],
        fallacies: [],
        hedgingChecks: [],
        theoreticalConsistency: {
          frameworkUsed: reqContent ? (req.body.theoreticalFramework || 'critical_theory') : 'critical_theory',
          status: 'not_verified',
          notes: 'هیچ پشتڕاستکردنەوەی تیۆری لە offline fallback ـدا نەکراوە.'
        },
        crossReferenceStatus: {
          citationCount: null,
          matchedCount: null,
          mismatches: []
        }
      };
      res.status(503).json(fallbackResponse);
    }
  });

  /**
   * Academic Consultation Assistant Endpoint
   */
  router.post('/academic_consultation', validateRequest(academicConsultationSchema), async (req, res) => {
    try {
      const { userQuestion, discipline, academicLevel, currentThesisContext } = req.body;
      if (!userQuestion) {
        res.status(400).json({ error: 'پرسیاری توێژەر پێویستە' });
        return;
      }

      const ai = getGeminiClient();
      const userPrompt = `وەک ڕاوێژکارێکی ئەکادیمی و بێلایەن، ڕێننمایی زانستی زۆر قووڵ بۆ ئەم پرسیارەی توێژەر بنووسە:
پرسیاری توێژەر: "${userQuestion}"
کایەی زانستی: "${discipline || 'گشتی'}"
ئاستی زانستی: "${academicLevel || 'ماستەر'}"
پاشخانی کارەکە: "${(currentThesisContext || '').slice(0, 500)}"

تکایە بە شێوازی JSON وەڵام بدەرەوە:
{
  "advisorResponse": "پێشنیار و وەڵامی زانستی زۆر قووڵ بە کوردیی سۆرانی",
  "methodologicalSteps": ["هەنگاوی یەکەم", "هەنگاوی دووەم"],
  "recommendedReadings": [],
}`;

      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_PRIMARY_MODEL,
        contents: userPrompt,
        config: sanitizeGeminiConfigForModel(DEFAULT_GEMINI_PRIMARY_MODEL, {
          responseMimeType: 'application/json',
          temperature: 0.3
        })
      });

      res.json(robustParseJson(response.text || ''));
    } catch (err) {
      console.error('Academic consultation error:', err);
      res.status(500).json({ error: 'کێشەیەک لە ڕاوێژکاریی ئەکادیمی ڕوویدا' });
    }
  });

  /**
   * Methodology Construction Endpoint
   */
  router.post('/construct_methodology', validateRequest(methodologySchema), async (req, res) => {
    try {
      const { title, discipline, researchType, sampleSize } = req.body;
      const ai = getGeminiClient();
      const userPrompt = `مێتۆدۆلۆژیای زانستیی بونیاد بنێ بۆ ئەم توێژینەوەیە:
ناونیشان: "${title}"
کایە: "${discipline}"
جۆری توێژینەوە: "${researchType || 'چۆنایەتی و چەندایەتی'}"
قەبارەی نموونە: "${sampleSize || 'دیارینەکراو'}"

تکایە بە JSON وەڵام بدەرەوە:
{
  "methodologyText": "دەقی چڕی مێتۆدۆلۆژیا بە کوردیی سۆرانی",
  "dataCollectionTools": ["کەرەستەی کۆکردنەوەی داتای ١", "کەرەستەی ٢"],
  "validityReliabilitySteps": ["هەنگاوی سەلماندنی دروستی و بەها"]
}`;

      const response = await ai.models.generateContent({
        model: DEFAULT_GEMINI_PRIMARY_MODEL,
        contents: userPrompt,
        config: sanitizeGeminiConfigForModel(DEFAULT_GEMINI_PRIMARY_MODEL, {
          responseMimeType: 'application/json',
          temperature: 0.3
        })
      });

      res.json(robustParseJson(response.text || ''));
    } catch (err) {
      console.error('Construct methodology error:', err);
      res.status(500).json({ error: 'کێشەیەک لە بونیادنانی مێتۆدۆلۆژی ڕوویدا' });
    }
  });

  /**
   * Real Sequential Multi-Agent Pipeline Execution Endpoint
   */
  router.post('/multi_agent_pipeline', validateRequest(multiAgentPipelineSchema), async (req, res) => {
    try {
      const { topic, discipline = 'گشتی', draftText = '', rawSources = [], citationStyle = 'APA7' } = req.body || {};

      if (!topic || typeof topic !== 'string' || topic.trim().length < 2) {
        res.status(400).json({ error: 'بابەتی توێژینەوە پێویستە.' });
        return;
      }

      const result = await multiAgentOrchestratorService.executePipeline(
        {
          topic: topic.trim().slice(0, 500),
          discipline: typeof discipline === 'string' ? discipline.trim().slice(0, 200) : 'گشتی',
          draftText: typeof draftText === 'string' ? draftText.slice(0, 250000) : '',
          rawSources: Array.isArray(rawSources) ? rawSources.slice(0, 100) : [],
          citationStyle
        },
        getGeminiClient
      );

      res.json({
        success: true,
        pipeline: result,
        integrityPolicy: {
          citations: 'verified-only',
          unverifiedClaims: 'blocked',
          exportGate: result.qaGateResult?.exportBlocked === true ? 'blocked' : 'review-required'
        }
      });
    } catch (err: unknown) {
      console.error('Multi-agent pipeline error:', err);
      res.status(500).json({ error: 'کێشەیەک لە ڕاکێشانی پڕۆسەی Multi-Agent دا ڕوویدا.' });
    }
  });


  /**
   * Research Intelligence Hub: Planner + Discovery + Claim Audit + Methodology + Consistency
   */
  router.post('/research_intelligence', validateRequest(researchIntelligenceSchema), async (req, res) => {
    try {
      const result = await researchIntelligenceService.execute(req.body, getGeminiClient);
      res.json({
        success: true,
        result,
        integrityPolicy: {
          discovery: 'real-index-results-only',
          citations: 'never fabricated',
          factCheck: 'review aid; unsupported claims remain unsupported',
          methodology: 'missing inputs reduce score',
          consistency: 'reported conflicts require researcher review'
        }
      });
    } catch (err: unknown) {
      console.error('Research intelligence error:', err);
      res.status(500).json({ error: 'کێشەیەک لە Research Intelligence ـدا ڕوویدا.' });
    }
  });

  return router;
}
