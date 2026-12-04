import 'dotenv/config';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import { spawn } from 'node:child_process';

if (process.env.NODE_ENV === 'production') {
  throw new Error('server.js is development-only. Build the application and use npm start for production.');
}

const PUBLIC_PORT = Number.parseInt(process.env.PORT || '3000', 10);
const NG_PORT = 4200;
const API_PORT = 4301;

let ngReady = false;
let apiReady = false;
let isShuttingDown = false;
let ngProc = null;
let apiProc = null;

const ngCliPath = './node_modules/@angular/cli/bin/ng.js';
const tsxCliPath = './node_modules/tsx/dist/cli.mjs';
const localApiPath = './src/server/local-api.ts';
const hasAngular = fs.existsSync(ngCliPath) && fs.existsSync('./angular.json');
const hasLocalApi = fs.existsSync(tsxCliPath) && fs.existsSync(localApiPath);

if (hasAngular) {
  let checkingNg = false;
  const checkPort = () => {
    if (isShuttingDown || ngReady || checkingNg) return;
    checkingNg = true;
    const sock = net.createConnection({ port: NG_PORT, host: '127.0.0.1' });
    sock.setTimeout(1500, () => sock.destroy());
    sock.on('connect', () => {
      ngReady = true;
      checkingNg = false;
      sock.destroy();
      console.log(`[Server] Angular dev server is ready on 127.0.0.1:${NG_PORT}`);
    });
    sock.on('error', () => {
      checkingNg = false;
      sock.destroy();
      if (!isShuttingDown && !ngReady) setTimeout(checkPort, 1000);
    });
  };
  checkPort();

  const startAngular = () => {
    if (isShuttingDown) return;
    ngProc = spawn(
      process.execPath,
      [
        '--max-old-space-size=1152',
        ngCliPath,
        'serve',
        '--configuration', 'development',
        '--port', String(NG_PORT),
        '--host', '127.0.0.1',
        '--live-reload=false',
        '--hmr=false'
      ],
      {
        stdio: 'inherit',
        env: { ...process.env, NG_CLI_ANALYTICS: 'false' }
      }
    );

    ngProc.on('exit', (code) => {
      ngReady = false;
      if (!isShuttingDown && code !== 0) {
        setTimeout(() => {
          startAngular();
          checkPort();
        }, 4000);
      }
    });
  };

  startAngular();
}

if (hasLocalApi) {
  let checkingApi = false;
  const checkApiPort = () => {
    if (isShuttingDown || apiReady || checkingApi) return;
    checkingApi = true;
    const healthRequest = http.get(`http://127.0.0.1:${API_PORT}/health`, (response) => {
      let payload = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { payload += chunk; });
      response.on('end', () => {
        checkingApi = false;
        try {
          const health = JSON.parse(payload);
          apiReady = response.statusCode === 200 && health.service === 'mam-profisor-local-gemini-api' && health.ready === true;
        } catch {
          apiReady = false;
        }
        if (apiReady) {
          console.log(`[Server] Local API is ready on 127.0.0.1:${API_PORT}`);
        } else if (!isShuttingDown) {
          setTimeout(checkApiPort, 600);
        }
      });
    });
    healthRequest.setTimeout(1000, () => {
      healthRequest.destroy();
    });
    healthRequest.on('error', () => {
      checkingApi = false;
      apiReady = false;
      if (!isShuttingDown) setTimeout(checkApiPort, 600);
    });
  };
  checkApiPort();

  const startLocalApi = () => {
    if (isShuttingDown) return;
    apiProc = spawn(
      process.execPath,
      [tsxCliPath, localApiPath],
      {
        stdio: 'inherit',
        env: { ...process.env, MAM_API_PORT: String(API_PORT) }
      }
    );
    apiProc.on('error', (error) => {
      apiReady = false;
      console.error('[Local API] Failed to start the Gemini API process:', error.message);
    });
    apiProc.on('exit', (code) => {
      apiReady = false;
      if (!isShuttingDown) {
        console.error(`[Local API] Gemini API process exited (${code ?? 'unknown'}); restarting.`);
        setTimeout(() => {
          startLocalApi();
          checkApiPort();
        }, 1500);
      }
    });
  };

  startLocalApi();
} else {
  console.error('[Local API] TypeScript API runner or src/server/local-api.ts is missing; Gemini writing will return 503.');
}

const cleanup = () => {
  isShuttingDown = true;
  try { ngProc?.kill('SIGTERM'); } catch {}
  try { apiProc?.kill('SIGTERM'); } catch {}
  process.exit(0);
};
process.on('SIGTERM', cleanup);
process.on('SIGINT', cleanup);

const server = http.createServer((req, res) => {
  if (req.url && req.url.startsWith('/__mam_ready__')) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ready: ngReady && apiReady, ngReady, apiReady }));
    return;
  }

  if (req.url && req.url.startsWith('/api/local-storage/')) {
    res.writeHead(410, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ success: false, code: 'LOCAL_STORAGE_ENDPOINT_REMOVED' }));
    return;
  }

  if (
    req.url &&
    (req.url.startsWith('/api/codebase-pdf') ||
      req.url.startsWith('/api/codebase-word') ||
      req.url.startsWith('/api/gemini/') ||
      req.url.startsWith('/api/rag/') ||
      req.url.startsWith('/api/generate_embedding') ||
      req.url.startsWith('/api/usage/') ||
      req.url.startsWith('/api/workspace') ||
      req.url.startsWith('/api/plagiarism_check') ||
      req.url.startsWith('/api/defense-rehearsal') ||
      req.url.startsWith('/api/doi_resolver') ||
      req.url.startsWith('/api/isbn_lookup') ||
      req.url.startsWith('/api/issn_lookup') ||
      req.url.startsWith('/api/scholarly'))
  ) {
    if (!hasLocalApi || !apiReady) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        success: false,
        code: 'GEMINI_API_UNAVAILABLE',
        error: 'سێرڤەری نووسینی Gemini ئامادە نییە. سێرڤەری ناوخۆیی نوێ بکەرەوە و دووبارە هەوڵ بدەرەوە.'
      }));
      return;
    }

    const apiProxy = http.request(
      {
        hostname: '127.0.0.1',
        port: API_PORT,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${API_PORT}` }
      },
      (apiRes) => {
        res.writeHead(apiRes.statusCode || 502, {
          ...apiRes.headers,
          'Cache-Control': 'no-store'
        });
        apiRes.pipe(res, { end: true });
      }
    );
    apiProxy.on('error', () => {
      if (res.headersSent) {
        res.end();
        return;
      }
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        success: false,
        code: 'GEMINI_API_UNAVAILABLE',
        error: 'پەیوەندی بە سێرڤەری نووسینی Gemini پچڕا. دووبارە هەوڵ بدەرەوە.'
      }));
    });
    req.pipe(apiProxy, { end: true });
    return;
  }

  if (hasAngular && ngReady) {
    const proxy = http.request(
      {
        hostname: '127.0.0.1',
        port: NG_PORT,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${NG_PORT}` }
      },
      (pRes) => {
        const headers = { ...pRes.headers };
        delete headers['access-control-allow-origin'];
        res.writeHead(pRes.statusCode || 200, headers);
        pRes.pipe(res, { end: true });
      }
    );

    proxy.on('error', () => {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Angular workspace is starting. Retry shortly.');
    });

    req.pipe(proxy, { end: true });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(
    '<!DOCTYPE html><html lang="ckb" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="refresh" content="2"><title>مام پڕۆفیسۆر — ئامادەکردنی سێرڤەر</title>' +
    '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;text-align:center}.card{padding:24px 32px;border:1px solid #334155;border-radius:16px;background:#1e293b;max-width:420px}h1{font-size:18px;margin:0 0 8px;color:#34d399}p{font-size:14px;margin:0;color:#cbd5e1}</style>' +
    '</head><body><div class="card"><h1>مام پڕۆفیسۆر</h1><p>سێرڤەر و ڕووکاری ئەکادیمی لە ئامادەبووندان، پەڕەکە خۆکارانە نوێ دەبێتەوە...</p></div></body></html>'
  );
});

server.on('upgrade', (req, socket, head) => {
  if (!hasAngular || !ngReady) {
    socket.destroy();
    return;
  }
  const proxySock = net.connect(NG_PORT, '127.0.0.1', () => {
    proxySock.write(
      `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n` +
      Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n') +
      '\r\n\r\n'
    );
    proxySock.write(head);
    socket.pipe(proxySock).pipe(socket);
  });
  proxySock.on('error', () => socket.destroy());
});

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    http.get('http://127.0.0.1:3000/__mam_ready__', { timeout: 2000 }, (res) => {
      if (res.statusCode === 200) {
        console.log('[Server] Port 3000 already in use by a live Mam Professor instance; skipping duplicate startup.');
        process.exit(0);
      }
      console.error('[Server] Port 3000 is occupied by another process.');
      process.exit(1);
    }).on('error', () => {
      console.error('[Server] Port 3000 is occupied by another process.');
      process.exit(1);
    });
    return;
  }
  throw error;
});

if (!Number.isInteger(PUBLIC_PORT) || PUBLIC_PORT < 1 || PUBLIC_PORT > 65535) {
  throw new Error(`Invalid PORT value: ${process.env.PORT}`);
}

server.listen(PUBLIC_PORT, '0.0.0.0', () => {
  console.log(`[Server] Live on port ${PUBLIC_PORT}`);
});
