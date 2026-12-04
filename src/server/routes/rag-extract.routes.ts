import { Router } from 'express';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';
import { requireAuth } from '../../middleware/auth';

const MAX_PDF_BYTES = Math.floor(3.6 * 1024 * 1024);

const extractPdfSchema = z.object({
  fileName: z.string().trim().min(1).max(255).default('document.pdf'),
  mimeType: z.literal('application/pdf').default('application/pdf'),
  base64: z.string().trim().min(16).max(5_000_000),
});

const embeddingSchema = z.object({
  text: z.string().trim().min(1).max(10_000),
});

export function createRagExtractRouter(getGeminiClient: () => GoogleGenAI): Router {
  const router = Router();

  /**
   * POST /api/rag/extract-pdf
   * Extracts clean readable text from an uploaded PDF (up to 3.5 MiB) via server-side Gemini multimodal API.
   */
  router.post('/rag/extract-pdf', requireAuth, async (req, res) => {
    try {
      const parsed = extractPdfSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'داتای فایلی PDF نادروستە یان لە سنووری ڕێگەپێدراو زیاترە.',
        });
        return;
      }

      const { fileName, base64 } = parsed.data;
      const decoded = Buffer.from(base64, 'base64');

      if (decoded.length === 0 || decoded.length > MAX_PDF_BYTES) {
        res.status(413).json({
          success: false,
          error: 'قەبارەی PDF لە سنووری ٣.٥ مێگابایت زیاترە.',
        });
        return;
      }

      // Verify PDF magic header (%PDF-)
      if (decoded.subarray(0, 5).toString('ascii') !== '%PDF-') {
        res.status(400).json({
          success: false,
          error: 'فایلەکە فایلی ستانداردی PDF نییە.',
        });
        return;
      }

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: 'application/pdf',
                data: base64,
              },
            },
            {
              text: 'تەواوی دەقی ناو ئەم فایلی PDFـە بە وردی، ڕێکوپێکی و بەبێ کورتکردنەوە یان دەستکاریی ناوەڕۆک دەربهێنە و تەنها دەقەکە بگەڕێنەرەوە. لە سەرەتای هەر لاپەڕەیەکدا نیشانەی [[PAGE:1]] و [[PAGE:2]] و هتد دابنێ، و پەرەگرافەکان و پەراوێزەکان بپارێزە.',
            },
          ],
        },
      });

      const extractedText = (response?.text || '').trim();
      if (!extractedText) {
        res.status(422).json({
          success: false,
          error: 'نەتوانرا دەقی خوێنراو لەم فایلی PDFـە دەربهێنرێت.',
        });
        return;
      }

      res.json({
        success: true,
        fileName,
        text: extractedText,
        charCount: extractedText.length,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'هەڵە لە خوێندنەوەی PDF لە سێرڤەر.';
      console.error('[RAG Extract PDF] Error:', message);
      res.status(500).json({
        success: false,
        error: message,
      });
    }
  });

  /**
   * POST /api/generate_embedding
   * Generates a 768-dim semantic vector embedding using server-side Gemini Embeddings API.
   */
  router.post('/generate_embedding', requireAuth, async (req, res) => {
    try {
      const parsed = embeddingSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          error: 'دەقی گونجاو بۆ دروستکردنی ڤێکتەر پێویستە.',
        });
        return;
      }

      const inputText = parsed.data.text.slice(0, 4000);
      const ai = getGeminiClient();
      const models = [
        process.env['GEMINI_EMBEDDING_MODEL'] || 'gemini-embedding-2',
        'gemini-embedding-2-preview',
        'text-embedding-004',
      ].filter((v, i, a) => a.indexOf(v) === i);

      let lastErr: unknown = null;
      for (const model of models) {
        try {
          const result = await ai.models.embedContent({
            model,
            contents: inputText,
            config: { outputDimensionality: 768 },
          });
          const values = result?.embeddings?.[0]?.values;
          if (Array.isArray(values) && values.length > 0) {
            res.json({ success: true, model, embedding: values });
            return;
          }
        } catch (err: unknown) {
          lastErr = err;
        }
      }

      const message = lastErr instanceof Error ? lastErr.message : 'Embedding generation failed';
      console.error('[Generate Embedding] Error:', message);
      res.status(500).json({ success: false, error: message, embedding: [] });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Embedding failed';
      console.error('[Generate Embedding] Error:', message);
      res.status(500).json({ success: false, error: message, embedding: [] });
    }
  });

  return router;
}
