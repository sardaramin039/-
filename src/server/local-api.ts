import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { createGeminiEvolutionRouter } from './routes/gemini-evolution.routes';
import { createGeminiAcademicSourcesRouter } from './routes/gemini-sources.routes';
import { createAiToolsRouter } from './ai-tools-routes';
import { createExternalApiRouter } from './routes/external-api-routes';
import { createLibraryRouter } from './library-routes';
import { createAcademicRouter } from './routes/academic.routes';
import { createThesisWritingRouter } from './routes/thesis-writing.routes';
import { createEvaluationReviewRouter } from './routes/evaluation-review.routes';
import { createAcademicPlatformRouter } from './routes/academic-platform.routes';
import { createMultiAgentRouter } from './routes/multi-agent.routes';
import { createRagRouter } from './routes/rag.routes';
import { createRagExtractRouter } from './routes/rag-extract.routes';
import { createResearchProjectStateRouter } from './routes/research-project-state.routes';
import { createPlagiarismRouter } from './routes/plagiarism.routes';
import { createAcademicSearchIntegrationsRouter } from './routes/academic-search-integrations.routes';
import { createDefenseRehearsalRouter } from './routes/defense-rehearsal.routes';
import { createEvidenceIntelligenceRouter } from './routes/evidence-intelligence.routes';
import { academicRouter as modularAcademicRouter } from '../routes/academic.router';
import { geminiApiKeyCheckMiddleware, promptSanitizerMiddleware } from './middleware/security.middleware';
import { authenticatedRateLimiterMiddleware } from './middleware/rate-limiter.middleware';
import { optionalAuth, requireAuth } from '../middleware/auth';
import { apiConfigService } from './services/api-config.service';
import { getGeminiClient } from './services/gemini.service';
import { setupGeminiLiveWebSocket } from './services/gemini-live.service';
import { createUsageQuotaRouter, usageQuotaWriteMiddleware } from './services/usage-quota.service';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
setupGeminiLiveWebSocket(wss);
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
app.use('/api', optionalAuth);
app.use('/api/usage', createUsageQuotaRouter());
app.use('/api/workspace', requireAuth, createResearchProjectStateRouter(getGeminiClient));
app.use('/api/defense-rehearsal', requireAuth, createDefenseRehearsalRouter());
app.use('/api/scholarly', modularAcademicRouter);
app.use(
  '/api/scholarly-evidence',
  promptSanitizerMiddleware,
  authenticatedRateLimiterMiddleware,
  geminiApiKeyCheckMiddleware,
  createEvidenceIntelligenceRouter(getGeminiClient)
);
app.use('/api/gemini/generate', authenticatedRateLimiterMiddleware, geminiApiKeyCheckMiddleware);
app.use('/api/gemini/stream', authenticatedRateLimiterMiddleware, geminiApiKeyCheckMiddleware);
app.use('/api/gemini/write-subsection', usageQuotaWriteMiddleware, geminiApiKeyCheckMiddleware);
app.use('/api/gemini/stream-subsection', usageQuotaWriteMiddleware, geminiApiKeyCheckMiddleware);
app.use('/api/gemini/verify-draft', authenticatedRateLimiterMiddleware, geminiApiKeyCheckMiddleware);
app.use('/api/gemini', createGeminiEvolutionRouter());
app.use('/api/gemini-sources', createGeminiAcademicSourcesRouter());
app.use('/api/ai-tools', createAiToolsRouter(getGeminiClient));
app.use('/api/external-integrations', createExternalApiRouter());
app.use('/api/library', createLibraryRouter(getGeminiClient));
app.use('/api/platform', createAcademicPlatformRouter(getGeminiClient));
app.use('/api/multi-agent', createMultiAgentRouter(getGeminiClient));
app.use('/api/writing', createEvidenceIntelligenceRouter(getGeminiClient));
app.use('/api/rag', createRagRouter(getGeminiClient));
app.use('/api', createAcademicRouter(getGeminiClient));
app.use('/api', createThesisWritingRouter(getGeminiClient));
app.use('/api', createEvaluationReviewRouter(getGeminiClient));
app.use('/api', createRagExtractRouter(getGeminiClient));
app.use('/api', createPlagiarismRouter(getGeminiClient));
app.use('/api', createAcademicSearchIntegrationsRouter(getGeminiClient));

server.on('upgrade', (req, socket, head) => {
  const pathname = (req.url || '').split('?')[0];
  if (pathname === '/api/live' || pathname === '/api/gemini-live' || pathname === '/live') {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
    return;
  }
  socket.destroy();
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[Local API] Gemini writing API listening on 127.0.0.1:${port}`);
});
