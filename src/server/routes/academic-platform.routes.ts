import { Router, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { ExtendedAuthRequest, requireRole } from '../middleware/rbac.middleware';
import { requireAuth } from '../../middleware/auth';
import { claimEvidenceGraphService } from '../services/claim-evidence-graph.service';
import { sourceVerificationService } from '../services/source-verification.service';
import { enrichSourcesWithFullText } from '../services/full-text-evidence.service';
import { academicWritingEngineService } from '../services/academic-writing-engine.service';
import { academicReviewerService } from '../services/academic-reviewer.service';
import { academicQAGateService } from '../services/academic-qa-gate.service';
import { kurdishAcademicLanguageService } from '../services/kurdish-academic-language.service';
import { kurdishKnowledgeGraphService } from '../services/kurdish-knowledge-graph.service';
import { multiAgentOrchestratorService } from '../services/multi-agent-orchestrator.service';
import { observabilityService } from '../services/observability.service';
import { aiModelRouterService } from '../services/ai-model-router.service';
import { z } from 'zod';

const textField = (max: number) => z.string().trim().min(1).max(max);
const rawSourceArray = z.array(z.record(z.string(), z.unknown())).max(100);
const verificationSourceSchema = z.object({
  id: z.string().trim().max(200).optional(),
  sourceId: z.string().trim().max(200).optional(),
  title: z.string().trim().min(1).max(1000),
  author: z.string().max(500).optional(),
  year: z.union([z.string(), z.number()]).optional(),
  doi: z.string().max(500).optional(),
  crossrefId: z.string().max(500).optional(),
  isbn: z.string().max(32).optional(),
  issn: z.string().max(32).optional(),
  journal: z.string().max(500).optional(),
  containerTitle: z.string().max(500).optional(),
  publicationTitle: z.string().max(500).optional(),
  authors: z.array(z.string().max(500)).max(50).optional(),
  publisher: z.string().max(500).optional(),
  claimText: z.string().max(10_000).optional(),
  evidenceText: z.string().max(100_000).optional(),
  content: z.string().max(100_000).optional(),
  fullText: z.string().max(100_000).optional(),
  text: z.string().max(100_000).optional(),
  chunkText: z.string().max(100_000).optional(),
  pageNumber: z.union([z.string(), z.number()]).optional(),
  pmid: z.string().max(40).optional(),
  pmcid: z.string().max(40).optional(),
  openAlexId: z.string().max(200).optional(),
  sourceType: z.string().max(100).optional(),
  url: z.string().url().max(2000).optional(),
  evidenceUrl: z.string().url().max(2000).optional()
});
const verificationSourceArray = z.array(verificationSourceSchema).max(100);

const evidenceGraphSchema = z.object({ topic: textField(500), draftText: z.string().max(250_000).default(''), sources: verificationSourceArray.default([]) }).strict();
const sourceVerificationSchema = z.object({ sources: verificationSourceArray.default([]) }).strict();
const academicReviewSchema = z.object({
  draftText: textField(250_000),
  topic: textField(500),
  discipline: textField(200).optional(),
  verifiedSources: verificationSourceArray.default([])
}).strict();
const qaGateSchema = z.object({ documentText: textField(250_000), sources: verificationSourceArray.default([]) }).strict();
const kurdishLanguageSchema = z.object({ text: textField(250_000) }).strict();
const knowledgeGraphSchema = z.object({ query: textField(500) }).strict();
const argumentBuilderSchema = z.object({ topic: textField(500), discipline: textField(200) }).strict();
const orchestrationSchema = z.object({
  topic: textField(500),
  discipline: textField(200),
  draftText: z.string().max(250_000).default(''),
  rawSources: rawSourceArray.default([]),
  citationStyle: z.enum(['APA7', 'MLA9', 'ChicagoAD', 'ChicagoNB', 'Harvard', 'IEEE']).default('APA7')
}).strict();
const modelRouterSchema = z.object({ taskType: z.enum(['fast', 'reasoning', 'long_context', 'embedding']).default('fast'), textLength: z.coerce.number().int().min(0).max(1_000_000).default(0) }).strict();
async function verifySourcesWithServerEvidence(
  sources: Array<Record<string, unknown>>,
  getGeminiClient: () => GoogleGenAI
): Promise<Awaited<ReturnType<typeof sourceVerificationService.verifySources>>> {
  // Bound external full-text retrieval to avoid one request triggering an unbounded number of fetches.
  const candidates = sources.slice(0, 12);
  const enriched = await Promise.all(candidates.map(async source => {
    const claim = [
      source['claimText'], source['evidenceText'], source['chunkText'], source['text']
    ].find(value => typeof value === 'string' && value.trim().length >= 20);
    if (typeof claim !== 'string') return source;
    const [result] = await enrichSourcesWithFullText([source as never], [claim.slice(0, 2000)]);
    return result || source;
  }));

  return sourceVerificationService.verifySources(
    [...enriched, ...sources.slice(candidates.length)] as never[],
    getGeminiClient
  );
}



export function createAcademicPlatformRouter(getGeminiClient: () => GoogleGenAI): Router {
  const router = Router();

  // Every endpoint in this router is an academic AI/evidence operation or
  // privileged telemetry/configuration surface. Require a verified Firebase ID token first.
  router.use(requireAuth);

  // 1. Claim-Evidence Graph Engine
  router.post('/evidence-graph', async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const evidenceGraphSchemaParsed = evidenceGraphSchema.safeParse(req.body ?? {});
      if (!evidenceGraphSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ ئەم کارە نادروستە.', details: evidenceGraphSchemaParsed.error.issues });
        return;
      }
      const { topic, draftText, sources } = evidenceGraphSchemaParsed.data;
      const verification = await verifySourcesWithServerEvidence(
        (sources || []) as unknown as Array<Record<string, unknown>>,
        getGeminiClient
      );
      // The graph receives only server-verified full-text excerpts. Client flags and
      // caller-supplied full text never become evidence simply by being in this request.
      const graphSources = verification.allReports.map(report => {
        const eligible = report.citationEligible === true;
        const evidenceText = eligible ? String(report.evidenceText || '') : '';
        return {
          id: report.sourceId,
          sourceId: report.sourceId,
          title: report.sourceTitle,
          content: evidenceText,
          fullText: evidenceText,
          evidenceText,
          verificationStatus: report.identityStatus,
          identityStatus: report.identityStatus,
          evidenceStatus: report.evidenceStatus,
          evidenceType: report.evidenceType,
          evidenceProvenance: report.evidenceProvenance,
          trustLevel: report.trustLevel,
          rejectedAsFabricated: report.rejectedAsFabricated
        };
      });
      const graph = await claimEvidenceGraphService.buildGraph(
        topic || 'تێزی زانستی',
        draftText || '',
        graphSources,
        getGeminiClient
      );
      res.json({
        success: true,
        graph,
        sourceVerification: {
          citationEligibleSourceCount: verification.citationEligibleSources.length,
          identityVerifiedSourceCount: verification.verifiedSources.length,
          unverifiedSourceCount: verification.unverifiedSources.length
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای دروستکردنی گرافی بەڵگەکان' });
    }
  });

  // 2. Academic Source Verification 2.0
  router.post('/source-verification', async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const sourceVerificationSchemaParsed = sourceVerificationSchema.safeParse(req.body ?? {});
      if (!sourceVerificationSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ ئەم کارە نادروستە.', details: sourceVerificationSchemaParsed.error.issues });
        return;
      }
      const { sources } = sourceVerificationSchemaParsed.data;
      const result = await verifySourcesWithServerEvidence((sources || []) as Array<Record<string, unknown>>, getGeminiClient);
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای پشکنینی سەرچاوەکان' });
    }
  });

  // 3. Argument Architecture Generator
  router.post('/argument-builder', async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const argumentBuilderSchemaParsed = argumentBuilderSchema.safeParse(req.body ?? {});
      if (!argumentBuilderSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ دروستکردنی ئارگومێنت نادروستە.', details: argumentBuilderSchemaParsed.error.issues });
        return;
      }
      const { topic, discipline } = argumentBuilderSchemaParsed.data;
      const plan = await academicWritingEngineService.generateArgumentArchitecture(
        topic || 'بابەتی زانستی',
        discipline || 'توێژینەوەی گشتی',
        getGeminiClient
      );
      const generated = plan.status === 'generated';
      res.status(generated ? 200 : 503).json({
        success: generated,
        status: plan.status,
        plan
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای دروستکردنی ئارگومێنت' });
    }
  });

  // 4. Academic Reviewer Engine (AI Professor)
  router.post('/academic-review', async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const academicReviewSchemaParsed = academicReviewSchema.safeParse(req.body ?? {});
      if (!academicReviewSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ ئەم کارە نادروستە.', details: academicReviewSchemaParsed.error.issues });
        return;
      }
      const { draftText, topic, discipline, verifiedSources } = academicReviewSchemaParsed.data;
      const verification = await verifySourcesWithServerEvidence(
        (verifiedSources || []) as Array<Record<string, unknown>>,
        getGeminiClient
      );
      const report = await academicReviewerService.evaluateThesis(
        draftText || '',
        topic || 'تێز',
        getGeminiClient,
        {
          discipline,
          verifiedSources: verification.citationEligibleSources.map(source => ({
            sourceId: source.sourceId,
            sourceTitle: source.sourceTitle,
            author: source.author,
            year: source.year,
            publisher: source.publisher,
            doiOrIsbn: source.doiOrIsbn,
            verificationStatus: 'verified' as const
          }))
        }
      );
      const generated = report.status === 'generated';
      res.status(generated ? 200 : 503).json({
        success: generated,
        status: report.status,
        report,
        sourceVerification: {
          identityVerifiedSources: verification.verifiedSources,
          citationEligibleSources: verification.citationEligibleSources,
          unverifiedSources: verification.unverifiedSources,
          rejectedSources: verification.rejectedSources
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای هەڵسەنگاندنی ئەکادیمی' });
    }
  });

  // 5. Automated QA Gate
  router.post('/qa-gate', async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const qaGateSchemaParsed = qaGateSchema.safeParse(req.body ?? {});
      if (!qaGateSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ ئەم کارە نادروستە.', details: qaGateSchemaParsed.error.issues });
        return;
      }
      const { documentText, sources } = qaGateSchemaParsed.data;

      // Never trust a client-provided verification flag. Re-run authoritative
      // source verification on the server before allowing the QA gate to pass.
      const verification = await verifySourcesWithServerEvidence(
        (sources || []) as Array<Record<string, unknown>>,
        getGeminiClient
      );

      const qa = await academicQAGateService.runQAGate(
        documentText || '',
        verification.citationEligibleSources,
        getGeminiClient,
        {
          identityVerifiedSourceCount: verification.verifiedSources.length,
          citationEligibleSourceCount: verification.citationEligibleSources.length,
          sourceCount: sources.length
        }
      );

      res.json({
        success: true,
        qa,
        sourceVerification: {
          identityVerifiedSources: verification.verifiedSources,
          citationEligibleSources: verification.citationEligibleSources,
          unverifiedSources: verification.unverifiedSources,
          rejectedSources: verification.rejectedSources
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای ئامێری QA' });
    }
  });

  // 6. Kurdish Academic Language Engine
  router.post('/kurdish-language', async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const kurdishLanguageSchemaParsed = kurdishLanguageSchema.safeParse(req.body ?? {});
      if (!kurdishLanguageSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ ئەم کارە نادروستە.', details: kurdishLanguageSchemaParsed.error.issues });
        return;
      }
      const { text } = kurdishLanguageSchemaParsed.data;
      const analysis = await kurdishAcademicLanguageService.analyzeAndRefineLanguage(
        text || '',
        getGeminiClient
      );
      const generated = analysis.status === 'generated';
      res.status(generated ? 200 : 503).json({
        success: generated,
        status: analysis.status,
        analysis
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای شیکاری زمانی کوردی' });
    }
  });

  // 7. Kurdish Academic Knowledge Graph Search
  router.post('/kurdish-knowledge-graph', async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const knowledgeGraphSchemaParsed = knowledgeGraphSchema.safeParse(req.body ?? {});
      if (!knowledgeGraphSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ ئەم کارە نادروستە.', details: knowledgeGraphSchemaParsed.error.issues });
        return;
      }
      const { query } = knowledgeGraphSchemaParsed.data;
      const entries = await kurdishKnowledgeGraphService.searchKnowledgeGraph(query || '', getGeminiClient);
      res.json({ success: true, entries });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای گەڕانی فەرهەنگی ئەکادیمی' });
    }
  });

  // 8. Full Multi-Agent Orchestrator Pipeline
  router.post('/multi-agent-orchestrate', requireRole('student', 'researcher', 'professor', 'reviewer', 'admin'), async (req: ExtendedAuthRequest, res: Response): Promise<void> => {
    try {
      const orchestrationSchemaParsed = orchestrationSchema.safeParse(req.body ?? {});
      if (!orchestrationSchemaParsed.success) {
        res.status(400).json({ error: 'داتای ناردراو بۆ ئەم کارە نادروستە.', details: orchestrationSchemaParsed.error.issues });
        return;
      }
      const { topic, discipline, draftText, rawSources, citationStyle } = orchestrationSchemaParsed.data;
      const result = await multiAgentOrchestratorService.executePipeline(
        { topic, discipline, draftText, rawSources, citationStyle },
        getGeminiClient
      );
      res.json({ success: true, result });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'خەتای ئۆرکێستراکردنی بەشەکانی ژیریی دەستکرد' });
    }
  });

  // 9. Observability & Telemetry API
  router.get('/telemetry', requireRole('admin', 'professor'), (_req: ExtendedAuthRequest, res: Response): void => {
    const summary = observabilityService.getSummary();
    res.json({ success: true, telemetry: summary });
  });

  // 10. AI Model Router Config API
  router.post('/model-router', (req: ExtendedAuthRequest, res: Response): void => {
    const parsed = modelRouterSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'داتای model-router نادروستە.', details: parsed.error.issues });
      return;
    }
    const config = aiModelRouterService.selectModelForTask(parsed.data.taskType, parsed.data.textLength);
    res.json({ success: true, config });
  });

  return router;
}
