import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, type AuthRequest } from '../../middleware/auth';
import { GoogleGenAI } from '@google/genai';
import { vectorStoreService } from '../../services/vector-store.service';
import { sourceVerificationService } from '../services/source-verification.service';

const indexSchema = z.object({
  title: z.string().trim().min(3).max(500),
  content: z.string().trim().max(2_000_000).default(''),
  author: z.string().trim().max(300).optional(),
  year: z.coerce.number().int().min(1000).max(2100).optional(),
  documentId: z.string().trim().max(200).optional(),
  doi: z.string().trim().max(500).optional(),
  crossrefId: z.string().trim().max(500).optional(),
  isbn: z.string().trim().max(50).optional(),
  issn: z.string().trim().max(20).optional(),
  pmid: z.string().trim().max(40).optional(),
  pmcid: z.string().trim().max(40).optional(),
  openAlexId: z.string().trim().max(200).optional(),
  journal: z.string().trim().max(500).optional(),
  publisher: z.string().trim().max(500).optional(),
  pages: z.array(z.object({
    pageNumber: z.coerce.number().int().min(1).max(100_000),
    text: z.string().trim().min(1).max(100_000)
  }).strict()).max(5000).optional()
}).strict();

const retrieveSchema = z.object({
  query: z.string().trim().min(2).max(5000),
  documentId: z.string().trim().max(200).optional(),
  verifiedOnly: z.boolean().default(false),
  limit: z.coerce.number().int().min(1).max(20).default(5)
}).strict();

const MAX_PDF_BYTES = Math.floor(3.6 * 1024 * 1024);

const extractPdfSchema = z.object({
  fileName: z.string().trim().min(1).max(255).default('document.pdf'),
  mimeType: z.literal('application/pdf').default('application/pdf'),
  base64: z.string().trim().min(16).max(5_000_000)
}).strict();

export function createRagRouter(_getGeminiClient: () => GoogleGenAI): Router {
  const router = Router();

  /**
   * POST /api/rag/extract-pdf
   * Extracts readable academic text from an uploaded PDF (up to 3.5 MiB) via getGeminiClient().
   */
  router.post('/extract-pdf', requireAuth, async (req, res) => {
    try {
      const parsed = extractPdfSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'داتای فایلی PDF نادروستە یان لە سنووری ڕێگەپێدراو زیاترە.'
        });
        return;
      }

      const { fileName, base64 } = parsed.data;
      const decoded = Buffer.from(base64, 'base64');
      if (decoded.length === 0 || decoded.length > MAX_PDF_BYTES) {
        res.status(413).json({
          success: false,
          error: 'قەبارەی فایلی PDF لە سنووری ٣.٥ مێگابایت زیاترە.'
        });
        return;
      }

      if (decoded.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(400).json({
          success: false,
          error: 'فایلەکە فایلی ستانداردی PDF نییە.'
        });
        return;
      }

      const ai = _getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType: 'application/pdf', data: base64 } },
            {
              text: 'تەواوی دەقی ناو ئەم فایلی PDFـە بە وردی و بەبێ کورتکردنەوە یان دەستکاریی ناوەڕۆک دەربهێنە و تەنها دەقە ڕەسەنەکە بگەڕێنەرەوە. پەرەگرافەکان و پەراوێزەکان بپارێزە.'
            }
          ]
        }
      });

      const extractedText = (response?.text || '').trim();
      if (!extractedText) {
        res.status(422).json({
          success: false,
          error: 'نەتوانرا دەقی خوێنراو لەم فایلی PDFـە دەربهێنرێت.'
        });
        return;
      }

      res.json({
        success: true,
        fileName,
        text: extractedText,
        charCount: extractedText.length
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'هەڵە لە خوێندنەوەی PDF لە سێرڤەر.';
      console.error('[RAG Extract PDF] Error:', message);
      res.status(500).json({ success: false, error: message });
    }
  });

  // RAG stores user-owned documents and embeddings; authenticate before protected routes execute.
  router.use(requireAuth);

  /**
   * POST /api/rag/index-document
   * Indexes caller-owned content into the private pgvector library.
   */
  router.post('/index-document', async (req: AuthRequest, res) => {
    try {
      const userId = req.user?.uid;
      if (!userId) {
        res.status(401).json({ error: 'ناسنامەی بەکارهێنەر نەدۆزرایەوە.' });
        return;
      }

      const parsed = indexSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'داتای بەڵگەنامە نادروستە.', issues: parsed.error.issues });
        return;
      }

      const {
        title, content, author, year, documentId, pages, doi, crossrefId,
        isbn, issn, pmid, pmcid, openAlexId, journal, publisher
      } = parsed.data;
      const verification = await sourceVerificationService.verifySources([{
        title: title.trim(),
        author: author?.trim(),
        year,
        doi,
        crossrefId,
        isbn,
        issn,
        pmid,
        pmcid,
        openAlexId,
        journal,
        publisher: publisher?.trim()
      }], _getGeminiClient);
      const parsedYear = year;
      if (!content.trim() && (!pages || pages.length === 0)) {
        res.status(400).json({ error: 'ناوەڕۆک یان پەڕەکانی بەڵگەنامەکە پێویستن.' });
        return;
      }

      const indexed = await vectorStoreService.indexDocument({
        title: title.trim(),
        content: content.trim(),
        author: typeof author === 'string' ? author.trim().slice(0, 300) : undefined,
        year: parsedYear,
        userId,
        documentId: typeof documentId === 'string' ? documentId.trim().slice(0, 200) : undefined,
        pages: pages as any,
        // Identity metadata verification does not verify caller-supplied document content.
        // Uploaded text remains unverified until the server retrieves and validates authoritative full text.
        verificationStatus: 'unverified'
      });

      res.status(201).json({
        id: indexed.id,
        title: indexed.title,
        retrievalStatus: indexed.retrievalStatus,
        verificationStatus: 'unverified',
        sourceIdentityStatus: verification.verifiedSources.length > 0 ? 'verified' : 'unverified',
        embeddingDimensions: indexed.embedding?.length || 0,
        documentId: indexed.documentId || indexed.id,
        chunkCount: indexed.chunkCount || 1,
        indexingStatus: indexed.retrievalStatus
      });
    } catch (err: unknown) {
      console.error('RAG document indexing error:', err);
      res.status(500).json({ error: 'نەتوانرا بەڵگەنامەکە بۆ RAG ئیندێکس بکرێت.' });
    }
  });

  /**
   * POST /api/rag/hybrid-retrieve
   *
   * Retrieves only from the real pgvector-backed library index or the
   * process-local cache of documents explicitly indexed by the caller.
   * Retrieval relevance is not source verification.
   */
  router.post('/hybrid-retrieve', async (req: AuthRequest, res) => {
    try {
      const parsed = retrieveSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: 'داتای retrieval نادروستە.', issues: parsed.error.issues });
        return;
      }
      const { query, documentId, verifiedOnly, limit } = parsed.data;
      const userId = req.user?.uid;
      if (!userId) {
        res.status(401).json({ error: 'ناسنامەی بەکارهێنەر نەدۆزرایەوە.' });
        return;
      }

      const safeLimit = Math.max(1, Math.min(20, Number.isFinite(Number(limit)) ? Math.round(Number(limit)) : 5));
      const results = await vectorStoreService.searchSimilarDocuments(query.trim(), userId, safeLimit, typeof documentId === 'string' ? documentId.trim() : undefined);

      const candidates = results
        .filter(result => !verifiedOnly || result.verificationStatus === 'verified')
        .map(result => ({
          chunkId: result.id,
          documentId: result.documentId || 'DOC-UNKNOWN',
          sourceId: result.id,
          sourceTitle: result.title,
          text: result.content,
          verificationStatus: result.verificationStatus || 'unverified',
          score: Math.max(0, Math.min(1, Number(result.score) || 0)),
          provenance: {
            author: result.author,
            year: result.year ? String(result.year) : undefined,
            pageStart: result.pageStart,
            pageEnd: result.pageEnd
          },
          retrievalStatus: result.retrievalStatus || 'in-memory-index'
        }));

      res.json({
        query: query.trim(),
        candidates,
        metrics: {
          lexicalMatchCount: candidates.filter(candidate => candidate.retrievalStatus === 'in-memory-index').length,
          semanticMatchCount: candidates.filter(candidate => candidate.retrievalStatus === 'persisted-vector').length,
          fusedCandidatesCount: candidates.length,
          rerankedCount: candidates.length,
          chunkCount: candidates.length > 0 ? new Set(candidates.map(candidate => candidate.documentId)).size : 0
        },
        retrievalStatus: candidates.length > 0 ? 'available' : 'no-matching-indexed-content',
        verificationPolicy: 'retrieval-relevance-does-not-imply-source-verification'
      });
    } catch (err: unknown) {
      console.error('RAG Hybrid Retrieve Error:', err);
      res.status(500).json({ error: 'کێشەیەک لە پرۆسەی گەڕانی RAG دروست بوو.' });
    }
  });

  return router;
}
