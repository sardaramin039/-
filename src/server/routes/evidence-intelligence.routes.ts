import { Router, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { requireAuth } from '../../middleware/auth';
import { z } from 'zod';
import { evidenceGroundingService } from '../services/evidence-grounding.service';
import { enrichSourcesWithFullText, type FullTextEnrichmentSource } from '../services/full-text-evidence.service';
import { sourceVerificationService } from '../services/source-verification.service';

const evidenceChunkSchema = z.object({
  sourceId: z.string().trim().min(1).max(200),
  sourceTitle: z.string().trim().min(1).max(1000),
  author: z.string().trim().max(500).optional(),
  authors: z.array(z.string().trim().max(500)).max(50).optional(),
  year: z.union([z.string().trim(), z.number()]).optional(),
  journal: z.string().trim().max(500).optional(),
  containerTitle: z.string().trim().max(500).optional(),
  claimText: z.string().trim().min(1).max(10_000),
  // Kept only for request compatibility. Caller-supplied text is never treated as verified evidence.
  chunkText: z.string().trim().min(10).max(100_000).optional(),
  evidenceType: z.enum(['abstract', 'snippet', 'full-text']).default('snippet'),
  provenance: z.enum([
    'server-verified-fulltext',
    'user-supplied-content',
    'unknown'
  ]).default('unknown'),
  sourceType: z.enum(['PubMed', 'Europe PMC', 'OpenAlex', 'DOAJ']).optional(),
  url: z.string().url().max(2048).optional(),
  pmid: z.string().trim().regex(/^\d{1,12}$/u).optional(),
  pmcid: z.string().trim().regex(/^PMC\d{1,10}$/iu).optional(),
  openAlexId: z.string().trim().regex(/^(?:https:\/\/openalex\.org\/)?W\d+$/iu).optional(),
  doi: z.string().trim().max(500).optional(),
  crossrefId: z.string().trim().max(500).optional(),
  isbn: z.string().trim().max(32).optional(),
  issn: z.string().trim().max(32).optional(),
  publisher: z.string().trim().max(500).optional(),
  pageNumber: z.union([z.string(), z.number()]).optional()
}).strict();

const groundedGenerationSchema = z.object({
  topic: z.string().trim().min(1).max(500),
  prompt: z.string().trim().min(1).max(20_000),
  // Bound outbound source lookups and per-request memory use.
  evidenceChunks: z.array(evidenceChunkSchema).min(1).max(10)
}).strict();

function toSourceCandidate(chunk: z.infer<typeof evidenceChunkSchema>) {
  return {
    id: chunk.sourceId,
    sourceId: chunk.sourceId,
    title: chunk.sourceTitle,
    author: chunk.author,
    authors: chunk.authors,
    year: chunk.year,
    journal: chunk.journal,
    containerTitle: chunk.containerTitle,
    claimText: chunk.claimText,
    sourceType: chunk.sourceType,
    url: chunk.url,
    pmid: chunk.pmid,
    pmcid: chunk.pmcid,
    openAlexId: chunk.openAlexId,
    doi: chunk.doi,
    crossrefId: chunk.crossrefId,
    isbn: chunk.isbn,
    issn: chunk.issn,
    publisher: chunk.publisher,
    pageNumber: chunk.pageNumber
  };
}

export function createEvidenceIntelligenceRouter(
  getGeminiClient: () => GoogleGenAI
): Router {
  const router = Router();
  router.use(requireAuth);

  router.post('/grounded_generate', async (req, res: Response): Promise<void> => {
    const parsed = groundedGenerationSchema.safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({
        error: 'داتای Evidence Intelligence نادروستە.',
        details: parsed.error.issues
      });
      return;
    }

    try {
      // Retrieve open full text on the server, independently for each claim/source pair.
      // Never promote the request's chunkText or provenance flag to trusted evidence.
      type EvidenceSourceCandidate = ReturnType<typeof toSourceCandidate> & FullTextEnrichmentSource;
      const sourceCandidates: EvidenceSourceCandidate[] =
        parsed.data.evidenceChunks.map(toSourceCandidate);
      const enrichedSources = await Promise.all(sourceCandidates.map(async (source) => {
        const [enriched] = await enrichSourcesWithFullText([source], [source.claimText]);
        return enriched ?? source;
      }));

      const verified = await sourceVerificationService.verifySources(
        enrichedSources,
        getGeminiClient
      );

      const groundedChunks = parsed.data.evidenceChunks.flatMap((chunk, index) => {
        const enriched = enrichedSources[index];
        // SourceVerificationService preserves input order in allReports. Pair by index
        // so duplicate caller-controlled source IDs cannot reuse another claim's report.
        const report = verified.allReports[index];
        const matchedServerEvidence = Boolean(
          report &&
          report.sourceId === chunk.sourceId &&
          report.citationEligible === true &&
          report.identityStatus === 'verified' &&
          report.evidenceStatus === 'verified' &&
          report.evidenceType === 'full-text' &&
          report.evidenceProvenance === 'server-verified-fulltext' &&
          report.evidenceText === enriched?.evidenceText &&
          report.verifiedClaimText === enriched?.claimText &&
          report.evidenceUrl === enriched?.evidenceUrl &&
          Boolean(report.evidenceText?.trim()) &&
          Boolean(report.evidenceUrl?.trim())
        );

        if (!matchedServerEvidence || !report?.evidenceText) return [];

        return [{
          sourceId: report.sourceId,
          sourceTitle: report.sourceTitle,
          chunkText: report.evidenceText,
          author: report.author,
          year: report.year,
          pageNumber: report.pageNumber != null ? String(report.pageNumber) : undefined,
          evidenceType: 'full-text' as const,
          provenance: 'server-verified-fulltext' as const,
          verificationStatus: 'verified' as const
        }];
      });

      const result = await evidenceGroundingService.generateGroundedContent(
        parsed.data.topic,
        parsed.data.prompt,
        groundedChunks,
        getGeminiClient
      );

      res.json({
        success: true,
        ...result,
        sourceVerification: {
          identityVerifiedSources: verified.verifiedSources,
          citationEligibleSources: verified.citationEligibleSources,
          unverifiedSources: verified.unverifiedSources,
          rejectedSources: verified.rejectedSources
        }
      });
    } catch (error) {
      console.error('Evidence Intelligence route error:', error);
      res.status(500).json({
        error: 'نەتوانرا Evidence Intelligence بە شێوەیەکی پارێزراو جێبەجێ بکرێت.'
      });
    }
  });

  return router;
}
