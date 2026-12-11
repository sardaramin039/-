import 'dotenv/config';
import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { setupGeminiLiveWebSocket } from './server/services/gemini-live.service';
import { mountSharedApiRouters } from './server/mount-app-routers';
import { rateLimiterMiddleware } from './server/middleware/rate-limiter.middleware';
import { configureRateLimitStoreFromEnv } from './server/middleware/postgres-rate-limit-store';
import { securityHeadersMiddleware, promptSanitizerMiddleware } from './server/middleware/security.middleware';
import { optionalAuth } from './middleware/auth';

configureRateLimitStoreFromEnv();

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
setupGeminiLiveWebSocket(wss);

// Only trust a reverse proxy when explicitly configured by the deployment.
// This prevents clients from spoofing proxy-derived values such as their IP.
app.set('trust proxy', process.env['TRUST_PROXY'] === 'true');
app.disable('x-powered-by');

// Security headers & strict CORS enforcement middleware
app.use(securityHeadersMiddleware);

// Academic requests can be larger than Express's default 100 KB, but keep a hard upper bound.
// OCR accepts a bounded 8 MiB decoded image; parse this one route before the general 5 MiB JSON limit.
app.use('/api/library/ocr', optionalAuth, express.json({ limit: '12mb' }));
app.use(express.json({ limit: '5mb' }));

// Prompt injection protection middleware
app.use('/api', promptSanitizerMiddleware);

// Simple in-memory rate limiter middleware
app.use('/api', rateLimiterMiddleware);

const angularApp = new AngularNodeAppEngine({
  allowedHosts: ['localhost', '127.0.0.1', '0.0.0.0', '*.run.app', '*.google.com', '*.usercontent.goog']
});

mountSharedApiRouters(app);

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

// Fallback to index.html for client-side routing on GET requests
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api')) {
    return res.sendFile(join(browserDistFolder, 'index.html'));
  }
  next();
});


/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 */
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

if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 3000;
  server.listen(port, () => {
    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI or Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
export { app, server };
export default app;
