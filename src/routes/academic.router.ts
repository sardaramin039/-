import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { validateRequest } from '../middleware/validate.middleware';
import { AuthRequest, requireAuth } from '../middleware/auth';
import { academicSearchService, AcademicPaper } from '../services/academic-search.service';
import { mergeAndRankAcademicPapers } from '../services/academic-books-theses.helper';
import { vectorStoreService } from '../services/vector-store.service';
import { runAll40ArchivesDiagnostics } from '../server/services/archive-diagnostics.service';
import { KURDISH_UNIVERSITY_JOURNALS, searchKurdishUniversityJournals } from '../server/services/kurdish-academic-journals.service';
import { enrichDiscoverySourcesWithOpenAccessExcerpts } from '../server/services/scholarly-excerpt-enrichment.service';

export const academicRouter = Router();

const searchSchema = z.object({
  query: z.object({
    q: z.string().trim().min(2).max(500),
    limit: z.string().regex(/^\d{1,2}$/).optional(),
  }),
});

const vectorSearchSchema = z.object({
  body: z.object({
    query: z.string().trim().min(2).max(5000),
    limit: z.number().int().min(1).max(50).optional(),
  }).strict(),
});

const vectorIndexSchema = z.object({
  body: z.object({
    title: z.string().trim().min(3).max(500),
    content: z.string().trim().min(20).max(2_000_000),
    author: z.string().trim().max(300).optional(),
    year: z.number().int().min(1000).max(2100).optional(),
  }).strict(),
});

const enrichExcerptsSchema = z.object({
  body: z.object({
    topic: z.string().trim().min(2).max(500),
    sources: z.array(z.object({
      id: z.string().trim().min(1).max(120),
      title: z.string().trim().min(2).max(500),
      doi: z.string().trim().max(200).optional(),
      url: z.string().trim().max(500).optional(),
      openAlexId: z.string().trim().max(120).optional(),
      provider: z.string().trim().max(60).optional(),
    })).min(1).max(8),
  }).strict(),
});

// گەڕانی فرە-ناوەندی لەناو هەموو داتابەیسە جیهانییەکان بە Zod Validation
academicRouter.get(
  '/search',
  validateRequest(searchSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = (req.query['q'] as string) || '';
      const limit = parseInt((req.query['limit'] as string) || '10', 10);

      const [openAlexResults, crossrefResults, booksThesesResults] = await Promise.all([
        academicSearchService.searchOpenAlex(query, limit),
        academicSearchService.searchCrossRef(query, limit),
        typeof academicSearchService.searchBooksAndTheses === 'function'
          ? academicSearchService.searchBooksAndTheses(query, Math.min(limit, 8)).catch((): AcademicPaper[] => [])
          : Promise.resolve<AcademicPaper[]>([]),
      ]);
      const extraBooks = openAlexResults.length === 0 && booksThesesResults.length === 0 && typeof academicSearchService.searchOpenLibrary === 'function'
        ? await academicSearchService.searchOpenLibrary(query, Math.min(limit, 5)).catch((): AcademicPaper[] => [])
        : [];
      const merged = mergeAndRankAcademicPapers(
        [...booksThesesResults, ...openAlexResults, ...crossrefResults, ...extraBooks],
        query,
        Math.max(limit * 2, 16)
      );

      res.json({
        success: true,
        query,
        count: merged.length,
        results: merged,
      });
    } catch (error) {
      next(error);
    }
  }
);

// گەڕانی تایبەتمەند بە کتێبە ئەکادیمییەکان، تێزەکانی دکتۆرا و نامەکانی ماستەر
academicRouter.get(
  '/books-theses',
  validateRequest(searchSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = (req.query['q'] as string) || '';
      const limit = parseInt((req.query['limit'] as string) || '8', 10);
      const results = await academicSearchService.searchBooksAndTheses(query, limit);
      res.json({ success: true, query, count: results.length, results });
    } catch (error) {
      next(error);
    }
  }
);

// گەڕان تەنها لە OpenAlex
academicRouter.get(
  '/openalex',
  validateRequest(searchSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = (req.query['q'] as string) || '';
      const limit = parseInt((req.query['limit'] as string) || '10', 10);
      const results = await academicSearchService.searchOpenAlex(query, limit);
      res.json({ success: true, query, count: results.length, results });
    } catch (error) {
      next(error);
    }
  }
);

// گەڕان تەنها لە Crossref
academicRouter.get(
  '/crossref',
  validateRequest(searchSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = (req.query['q'] as string) || '';
      const limit = parseInt((req.query['limit'] as string) || '10', 10);
      const results = await academicSearchService.searchCrossRef(query, limit);
      res.json({ success: true, query, count: results.length, results });
    } catch (error) {
      next(error);
    }
  }
);

// گەڕان تەنها لە Google Books
academicRouter.get(
  '/google-books',
  validateRequest(searchSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = (req.query['q'] as string) || '';
      const limit = parseInt((req.query['limit'] as string) || '5', 10);
      const results = await academicSearchService.searchGoogleBooks(query, limit);
      res.json({ success: true, query, count: results.length, results });
    } catch (error) {
      next(error);
    }
  }
);

// گەڕانی ڤێکتەری لە بەڵگەنامە باوەڕپێکراوەکان
academicRouter.post(
  '/vector/search',
  requireAuth,
  validateRequest(vectorSearchSchema),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const { query, limit } = req.body as { query?: string; limit?: number };
      const userId = req.user?.uid;
      if (!query) {
        res.status(400).json({ success: false, error: 'دیاریکردنی query پێویستە.' });
        return;
      }
      if (!userId) { res.status(401).json({ success: false, error: 'Unauthorized' }); return; }
      const results = await vectorStoreService.searchSimilarDocuments(query, userId, limit || 5);
      res.json({ success: true, count: results.length, results });
    } catch (error) {
      next(error);
    }
  }
);

// ئیندێکسکردنی بەڵگەنامەی نوێ لە کۆگای ڤێکتەر
academicRouter.post(
  '/vector/index',
  requireAuth,
  validateRequest(vectorIndexSchema),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.uid;
      if (!userId) { res.status(401).json({ success: false, error: 'Unauthorized' }); return; }
      const { title, content, author, year } = req.body as {
        title?: string;
        content?: string;
        author?: string;
        year?: number;
      };
      if (!title || !content) {
        res.status(400).json({
          success: false,
          error: 'دیاریکردنی title و content پێویستە.',
        });
        return;
      }
      const indexed = await vectorStoreService.indexDocument({
        title,
        content,
        author,
        year,
        userId,
      });
      res.json({ success: true, document: indexed });
    } catch (error) {
      next(error);
    }
  }
);

// گەڕانی ڕاستەوخۆ لە گۆڤارە زانکۆییە کوردستانییەکان (سەلاحەدین، کۆیە، دهۆک، سلێمانی، گەرمیان...)
academicRouter.get(
  '/kurdish-journals',
  validateRequest(searchSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = (req.query['q'] as string) || '';
      const limit = parseInt((req.query['limit'] as string) || '6', 10);
      const results = await searchKurdishUniversityJournals(query, limit);
      res.json({
        success: true,
        query,
        indexedJournalsCount: KURDISH_UNIVERSITY_JOURNALS.length,
        count: results.length,
        results,
      });
    } catch (error) {
      next(error);
    }
  }
);

// پشکنینی ڕاستەوخۆی ٤٠ ئەرشیفی زانستی و خێرایی وەڵامدانەوەیان
academicRouter.get(
  '/archives-diagnostics',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const report = await runAll40ArchivesDiagnostics();
      res.json({ success: true, report });
    } catch (error) {
      next(error);
    }
  }
);

// پشکنینی دۆخی تەندروستی و بەردەستبوونی APIـە ئەکادیمییەکان (Crossref, OpenAlex, Google Books)
academicRouter.post(
  '/enrich-excerpts',
  validateRequest(enrichExcerptsSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { topic, sources } = req.body as {
        topic: string;
        sources: Array<{ id: string; title: string; doi?: string; url?: string; openAlexId?: string; provider?: string }>;
      };
      const enriched = await enrichDiscoverySourcesWithOpenAccessExcerpts(topic, sources);
      res.json({ success: true, count: enriched.filter((e) => e.isOpenAccessFullText).length, enriched });
    } catch (error) {
      next(error);
    }
  }
);

academicRouter.get(
  '/apis-health',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const health = await academicSearchService.checkApisHealth();
      res.json({ success: true, health });
    } catch (error) {
      next(error);
    }
  }
);

