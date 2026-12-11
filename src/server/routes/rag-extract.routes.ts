import { Router } from 'express';
import { z } from 'zod';
import { GoogleGenAI } from '@google/genai';

const MAX_PDF_BYTES = Math.floor(3.6 * 1024 * 1024);

const extractPdfSchema = z.object({
  fileName: z.string().trim().min(1).max(255).default('document.pdf'),
  mimeType: z.literal('application/pdf').default('application/pdf'),
  base64: z.string().trim().min(16).max(5_000_000),
});

const embeddingSchema = z.object({
  text: z.string().trim().min(1).max(10_000),
});

export function sanitizeExtractedOcrText(raw: string): string {
  return (raw || '')
    .replace(/ك/g, 'ک')
    .replace(/[يى]/g, 'ی')
    .replace(/ة/g, 'ە')
    .replace(/ه\u200c/g, 'ە')
    .replace(/ھ/g, 'ه')
    .replace(/\u200d/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function splitExtractedPages(markedText: string): Array<{ pageNumber: number; text: string; charCount: number }> {
  const pages: Array<{ pageNumber: number; text: string; charCount: number }> = [];
  const markerRx = /\[\[PAGE:(\d+)\]\]/g;
  const matches = [...markedText.matchAll(markerRx)];
  if (matches.length === 0) {
    const clean = markedText.trim();
    return clean ? [{ pageNumber: 1, text: clean, charCount: clean.length }] : [];
  }
  for (let i = 0; i < matches.length; i++) {
    const pageNumber = Number(matches[i][1]) || i + 1;
    const start = (matches[i].index ?? 0) + matches[i][0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? markedText.length) : markedText.length;
    const text = markedText.slice(start, end).trim();
    if (text) pages.push({ pageNumber, text, charCount: text.length });
  }
  return pages;
}

export function createRagExtractRouter(getGeminiClient: () => GoogleGenAI): Router {
  const router = Router();

  /**
   * POST /api/rag/extract-pdf
   * Extracts clean Unicode Sorani/Arabic/English text via server-side Gemini multimodal OCR
   * with page-level [[PAGE:N]] boundaries and structured page metadata.
   */
  router.post('/rag/extract-pdf', async (req, res) => {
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
              text: [
                'ئەرکی تۆ خوێندنەوەی تەواو و OCRـی زانستیی ئەم فایلی PDFـەیە (بەتایبەتی کتێب و تێزە سکانکراوە کوردی/عەرەبی/ئینگلیزییەکان یان فۆنتە کۆنەکانی Ali-K / Rabar / Unikurd).',
                '١. هەموو لاپەڕەکان بە وردیی تەواو و بێ کورتکردنەوە یان هەڵبەستنی هیچ وشەیەک دەربهێنە و دەقی کوردی بکە بە ستانداردی خاوێنی Unicodeـی سۆرانی (ک، ی، ە، ڕ، ڵ، ڤ، گ، پ، چ، ژ، ۆ، ێ).',
                '٢. لە سەرەتای هەر لاپەڕەیەکدا نیشانەی [[PAGE:1]] و [[PAGE:2]] و هتد دابنێ؛ ئەگەر ژمارەی لاپەڕەی چاپکراو لەسەر پەڕەکە دیارە، هەمان ڕیزبەندیی لاپەڕەی ناو PDF بپارێزە.',
                '٣. سەردێڕەکان بە Markdown (## یان ###)، پەرەگرافەکان، پەراوێزەکانی خوارەوەی لاپەڕە و خشتەکان بە ڕێکی بپارێزە و تەنها دەقە دەرهێنراوەکە بگەڕێنەرەوە.',
              ].join('\n'),
            },
          ],
        },
      });

      const extractedText = sanitizeExtractedOcrText(response?.text || '');
      if (!extractedText) {
        res.status(422).json({
          success: false,
          error: 'نەتوانرا دەقی خوێنراو لەم فایلی PDFـە دەربهێنرێت.',
        });
        return;
      }

      const pages = splitExtractedPages(extractedText);
      const normalizedWithPages = pages.length > 0 && !/\[\[PAGE:\d+\]\]/.test(extractedText)
        ? pages.map((p) => `[[PAGE:${p.pageNumber}]]\n${p.text}`).join('\n\n')
        : extractedText;

      res.json({
        success: true,
        fileName,
        text: normalizedWithPages,
        charCount: normalizedWithPages.length,
        pageCount: pages.length,
        pages,
        ocrNormalized: true,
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
  router.post('/generate_embedding', async (req, res) => {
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
        'gemini-embedding-2',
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
