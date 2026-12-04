import 'dotenv/config';
import express from 'express';
import { createGeminiEvolutionRouter } from './routes/gemini-evolution.routes';
import { createRagRouter } from './routes/rag.routes';
import { createRagExtractRouter } from './routes/rag-extract.routes';
import { createResearchProjectStateRouter } from './routes/research-project-state.routes';
import { createPlagiarismRouter } from './routes/plagiarism.routes';
import { createAcademicSearchIntegrationsRouter } from './routes/academic-search-integrations.routes';
import { createDefenseRehearsalRouter } from './routes/defense-rehearsal.routes';
import { createEvidenceIntelligenceRouter } from './routes/evidence-intelligence.routes';
import { createCodebasePdfRouter } from './routes/codebase-pdf.routes';
import { requireCodebaseExportAccess } from './middleware/codebase-export-auth.middleware';
import { academicRouter as modularAcademicRouter } from '../routes/academic.router';
import { geminiApiKeyCheckMiddleware, promptSanitizerMiddleware } from './middleware/security.middleware';
import { rateLimiterMiddleware, authenticatedRateLimiterMiddleware } from './middleware/rate-limiter.middleware';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { apiConfigService } from './services/api-config.service';
import { getGeminiClient } from './services/gemini.service';
import { createUsageQuotaRouter, usageQuotaWriteMiddleware } from './services/usage-quota.service';
import { aiRequestQuotaMiddleware } from './services/ai-request-quota.service';

const app = express();
const port = Number(process.env['MAM_API_PORT'] || 4301);

app.disable('x-powered-by');
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      const isLocalOrigin =
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
      if (isLocalOrigin) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Mam-Session');
      }
    } catch {
      res.status(400).json({ success: false, error: 'Origin header is invalid.' });
      return;
    }
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});
app.use(express.json({ limit: '5mb' }));
app.get('/health', (_req, res) => {
  res.json({
    service: 'mam-profisor-local-gemini-api',
    ready: true,
    geminiConfigured: apiConfigService.getApiKeys().length > 0
  });
});
app.use('/api', optionalAuth, rateLimiterMiddleware, authenticatedRateLimiterMiddleware, aiRequestQuotaMiddleware);
app.use('/api/usage', createUsageQuotaRouter());
app.use('/api/workspace', requireAuth, createResearchProjectStateRouter(getGeminiClient));
app.use('/api/defense-rehearsal', requireAuth, createDefenseRehearsalRouter());
app.use(['/api/codebase-pdf', '/api/codebase-word'], requireAuth, requireCodebaseExportAccess);
app.use('/api', createCodebasePdfRouter());
app.use('/api/scholarly', modularAcademicRouter);
app.use(
  '/api/scholarly-evidence',
  promptSanitizerMiddleware,
  geminiApiKeyCheckMiddleware,
  createEvidenceIntelligenceRouter(getGeminiClient)
);
app.use('/api/gemini/write-subsection', geminiApiKeyCheckMiddleware, usageQuotaWriteMiddleware);
app.use('/api/gemini/stream-subsection', geminiApiKeyCheckMiddleware, usageQuotaWriteMiddleware);
app.use('/api/gemini/verify-draft', authenticatedRateLimiterMiddleware, geminiApiKeyCheckMiddleware);
app.use('/api/gemini', createGeminiEvolutionRouter());
app.use('/api/rag', createRagRouter(getGeminiClient));
app.use('/api', createRagExtractRouter(getGeminiClient));
app.use('/api', createPlagiarismRouter(getGeminiClient));
app.use('/api', createAcademicSearchIntegrationsRouter(getGeminiClient));

app.listen(port, '127.0.0.1', () => {
  console.log(`[Local API] Gemini writing API listening on 127.0.0.1:${port}`);
});
