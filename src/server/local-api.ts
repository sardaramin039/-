import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { mountSharedApiRouters } from './mount-app-routers';
import { promptSanitizerMiddleware, securityHeadersMiddleware } from './middleware/security.middleware';
import { rateLimiterMiddleware } from './middleware/rate-limiter.middleware';
import { configureRateLimitStoreFromEnv } from './middleware/postgres-rate-limit-store';
import { optionalAuth } from '../middleware/auth';
import { apiConfigService } from './services/api-config.service';
import { setupGeminiLiveWebSocket } from './services/gemini-live.service';

configureRateLimitStoreFromEnv();

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
setupGeminiLiveWebSocket(wss);
const port = Number(process.env['MAM_API_PORT'] || 4301);

app.disable('x-powered-by');
app.use(securityHeadersMiddleware);
app.use('/api/library/ocr', optionalAuth, express.json({ limit: '12mb' }));
app.use(express.json({ limit: '5mb' }));
app.use('/api', promptSanitizerMiddleware);
app.use('/api', rateLimiterMiddleware);
app.get('/health', (_req, res) => {
  res.json({
    service: 'mam-profisor-local-gemini-api',
    ready: true,
    geminiConfigured: apiConfigService.getApiKeys().length > 0
  });
});

mountSharedApiRouters(app);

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

if (process.env['MAM_PARENT_GUARD'] === '1') {
  process.stdin.resume();
  const shutdownOnParentExit = () => {
    try {
      server.close(() => process.exit(0));
    } catch {
      process.exit(0);
    }
    setTimeout(() => process.exit(0), 200).unref();
  };
  process.stdin.on('end', shutdownOnParentExit);
  process.stdin.on('close', shutdownOnParentExit);
}

server.on('error', (error: NodeJS.ErrnoException) => {
  console.error(`[Local API] Server failed to bind 127.0.0.1:${port}:`, error.message);
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[Local API] Gemini writing API listening on 127.0.0.1:${port}`);
});
