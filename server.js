import 'dotenv/config';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

// 1. Immediately create root proxy in /app so control-plane build & lint ALWAYS find scripts
try {
  fs.writeFileSync('/app/package.json', JSON.stringify({
    name: 'academic-thesis-app-root',
    private: true,
    packageManager: 'npm@10.9.9',
    scripts: {
      build: 'cd /app/applet && npm run build',
      lint: 'cd /app/applet && npm run lint',
      dev: 'cd /app/applet && npm run dev',
      start: 'cd /app/applet && npm start'
    }
  }, null, 2) + '\n');
} catch {}

// Keep project strictly npm-only by removing any stray non-npm lockfiles if host bootstrap creates them
for (const dir of [process.cwd(), '/app']) {
  try {
    for (const entry of fs.readdirSync(dir)) {
      if (entry !== 'package-lock.json' && (/\.(?:lock|lockb)$/i.test(entry) || /^bunfig\.toml$/i.test(entry))) {
        fs.rmSync(path.join(dir, entry), { force: true });
      }
    }
  } catch {}
}

const parseCliFlag = (flagName) => {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flagName && args[i + 1]) return args[i + 1];
    if (arg.startsWith(`${flagName}=`)) return arg.slice(flagName.length + 1);
  }
  return '';
};

const parsedPort = Number(parseCliFlag('--port') || process.env.PORT || 3000);
const PUBLIC_PORT = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000;
const PUBLIC_HOST = parseCliFlag('--host') || process.env.HOST || '0.0.0.0';
const NG_PORT = 4200;
const API_PORT = 4301;
const STORAGE_ROOT = path.join(process.cwd(), 'local_workspace_data');
const PROJECTS_ROOT = path.join(STORAGE_ROOT, 'projects');
const LIBRARY_ROOT = path.join(STORAGE_ROOT, 'library');
const MAX_LOCAL_STORAGE_BODY_BYTES = 20 * 1024 * 1024;

for (const dir of [STORAGE_ROOT, PROJECTS_ROOT, LIBRARY_ROOT]) {
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
}

let ngReady = false;
let apiReady = false;
let isShuttingDown = false;
let childrenStarted = false;
let ngProc = null;
let apiProc = null;
let listenAttempts = 0;

const ngCliPath = './node_modules/@angular/cli/bin/ng.js';
const tsxCliPath = './node_modules/tsx/dist/cli.mjs';
const localApiPath = './src/server/local-api.ts';
const hasAngular = fs.existsSync(ngCliPath) && fs.existsSync('./angular.json');
const hasLocalApi = fs.existsSync(tsxCliPath) && fs.existsSync(localApiPath);

const killChildGroup = (proc, signal = 'SIGTERM') => {
  if (!proc || proc.killed) return;
  const pid = proc.pid;
  if (!pid) return;
  try {
    process.kill(-pid, signal);
  } catch {
    try { proc.kill(signal); } catch {}
  }
};

const findStaleInternalPids = () => {
  const pids = [];
  try {
    const entries = fs.readdirSync('/proc', { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^\d+$/.test(entry.name)) continue;
      const pid = Number(entry.name);
      if (pid <= 1 || pid === process.pid || pid === process.ppid) continue;
      let cmdline = '';
      try {
        cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ');
      } catch {
        continue;
      }
      const isStaleNg =
        (cmdline.includes('ng.js') || cmdline.includes('ng serve')) &&
        cmdline.includes(`--port ${NG_PORT}`);
      const isStaleApi = cmdline.includes('src/server/local-api.ts');
      if (isStaleNg || isStaleApi) {
        pids.push(pid);
      }
    }
  } catch {}
  return pids;
};

const isPortInUse = (port) => new Promise((resolve) => {
  const sock = net.createConnection({ port, host: '127.0.0.1' });
  sock.setTimeout(350, () => { sock.destroy(); resolve(false); });
  sock.on('connect', () => { sock.destroy(); resolve(true); });
  sock.on('error', () => { sock.destroy(); resolve(false); });
});

const cleanupStaleInternalChildrenAndWait = async () => {
  const stalePids = findStaleInternalPids();
  for (const pid of stalePids) {
    try { process.kill(pid, 'SIGTERM'); } catch {}
  }

  const deadline = Date.now() + 3500;
  let escalatedKill = false;
  while (Date.now() < deadline) {
    const remainingPids = findStaleInternalPids();
    const [ngOpen, apiOpen] = await Promise.all([isPortInUse(NG_PORT), isPortInUse(API_PORT)]);
    if (remainingPids.length === 0 && !ngOpen && !apiOpen) return;

    if (!escalatedKill && Date.now() > deadline - 1800) {
      escalatedKill = true;
      for (const pid of remainingPids) {
        try { process.kill(pid, 'SIGKILL'); } catch {}
      }
    }
    await new Promise((r) => setTimeout(r, 120));
  }
};

let scheduleNgPortCheck = () => {};

const startChildServices = async () => {
  if (childrenStarted || isShuttingDown) return;
  childrenStarted = true;
  await cleanupStaleInternalChildrenAndWait();
  if (isShuttingDown) return;

  if (hasAngular) {
    let checkingNg = false;
    const checkPort = () => {
      if (isShuttingDown || ngReady || checkingNg) return;
      if (!ngProc || ngProc.killed || ngProc.exitCode !== null) return;
      checkingNg = true;
      const sock = net.createConnection({ port: NG_PORT, host: '127.0.0.1' });
      sock.setTimeout(1500, () => sock.destroy());
      sock.on('connect', () => {
        checkingNg = false;
        sock.destroy();
        if (ngProc && !ngProc.killed && ngProc.exitCode === null) {
          ngReady = true;
          console.log(`[Server] Angular dev server is ready on 127.0.0.1:${NG_PORT}`);
        } else if (!isShuttingDown) {
          setTimeout(checkPort, 500);
        }
      });
      sock.on('error', () => {
        checkingNg = false;
        sock.destroy();
        if (!isShuttingDown && !ngReady) setTimeout(checkPort, 800);
      });
    };
    scheduleNgPortCheck = () => {
      if (!isShuttingDown && !ngReady) setTimeout(checkPort, 500);
    };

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
          detached: true,
          stdio: ['ignore', 'inherit', 'inherit'],
          env: { ...process.env, NG_CLI_ANALYTICS: 'false' }
        }
      );

      ngProc.on('exit', (code) => {
        ngReady = false;
        if (!isShuttingDown && code !== 0) {
          setTimeout(() => {
            startAngular();
            checkPort();
          }, 2000);
        }
      });
    };

    startAngular();
    checkPort();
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
            setTimeout(checkApiPort, 500);
          }
        });
      });
      healthRequest.setTimeout(1000, () => {
        healthRequest.destroy();
      });
      healthRequest.on('error', () => {
        checkingApi = false;
        apiReady = false;
        if (!isShuttingDown) setTimeout(checkApiPort, 500);
      });
    };

    const startLocalApi = () => {
      if (isShuttingDown) return;
      apiProc = spawn(
        process.execPath,
        [tsxCliPath, localApiPath],
        {
          detached: true,
          stdio: ['pipe', 'inherit', 'inherit'],
          env: { ...process.env, MAM_API_PORT: String(API_PORT), MAM_PARENT_GUARD: '1' }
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
    checkApiPort();
  } else {
    console.error('[Local API] TypeScript API runner or src/server/local-api.ts is missing; Gemini writing will return 503.');
  }
};

const cleanup = () => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  killChildGroup(ngProc, 'SIGTERM');
  killChildGroup(apiProc, 'SIGTERM');
  try { server.close(); } catch {}
  setTimeout(() => {
    killChildGroup(ngProc, 'SIGKILL');
    killChildGroup(apiProc, 'SIGKILL');
    process.exit(0);
  }, 250).unref();
};
process.on('SIGTERM', cleanup);
process.on('SIGINT', cleanup);
process.on('SIGHUP', cleanup);

const server = http.createServer((req, res) => {
  if (req.url && req.url.startsWith('/__mam_ready__')) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ ready: ngReady && apiReady, ngReady, apiReady }));
    return;
  }

  if (req.url && !req.url.startsWith('/api/codebase-pdf/info') && (req.url.startsWith('/api/codebase-pdf') || req.url.startsWith('/mam-professor-codebase.pdf'))) {
    handleCodebasePdfRequest(req, res);
    return;
  }

  if (req.url && (req.url.startsWith('/api/codebase-word') || req.url.startsWith('/mam-professor-codebase.doc'))) {
    handleCodebaseWordRequest(req, res);
    return;
  }

  if (req.url && req.url.startsWith('/api/local-storage/')) {
    handleLocalStorageRequest(req, res);
    return;
  }

  if (req.url && (req.url === '/api' || req.url.startsWith('/api/') || req.url.startsWith('/api?'))) {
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
        const h = { ...pRes.headers };
        delete h['x-frame-options'];
        delete h['content-security-policy'];
        h['access-control-allow-origin'] = '*';
        res.writeHead(pRes.statusCode || 200, h);
        pRes.pipe(res, { end: true });
      }
    );

    proxy.on('error', () => {
      ngReady = false;
      scheduleNgPortCheck();
      if (res.headersSent) {
        res.end();
        return;
      }
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Angular workspace is starting. Retry shortly.');
    });

    req.pipe(proxy, { end: true });
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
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
  const pathname = (req.url || '').split('?')[0];
  const isLiveSocket = pathname === '/api/live' || pathname === '/api/gemini-live' || pathname === '/live';
  const targetPort = isLiveSocket ? API_PORT : NG_PORT;
  const targetReady = isLiveSocket ? (hasLocalApi && apiReady) : (hasAngular && ngReady);

  if (!targetReady) {
    socket.destroy();
    return;
  }
  const proxySock = net.connect(targetPort, '127.0.0.1', () => {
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

const collectAllCodebaseFiles = (rootDir) => {
  const validExts = new Set(['.ts', '.html', '.css', '.json', '.mjs', '.js', '.md', '.sql']);
  const ignoredDirs = new Set(['node_modules', '.git', '.angular', 'dist', 'coverage', '.cache', 'tmp', 'public', 'local_workspace_data']);
  const priority = [
    'package.json',
    'angular.json',
    'tsconfig.json',
    'tsconfig.app.json',
    'server.js',
    'src/main.ts',
    'src/server.ts',
    'src/main.server.ts',
    'src/app/app.ts',
    'src/app/app.html',
    'src/app/app.routes.ts',
    'src/app/app.config.ts'
  ];

  const files = [];
  const seen = new Set();

  for (const pf of priority) {
    const full = path.join(rootDir, pf);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        files.push(pf);
        seen.add(pf);
      }
    } catch {}
  }

  const discovered = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.postcssrc.json') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name)) {
          walk(fullPath);
        }
      } else if (entry.isFile()) {
        const lowerName = entry.name.toLowerCase();
        const isLockfile =
          lowerName === 'package-lock.json' ||
          lowerName === 'npm-shrinkwrap.json' ||
          lowerName.endsWith('-lock.json') ||
          lowerName.endsWith('.lock') ||
          lowerName.endsWith('.lockb');
        const ext = path.extname(entry.name).toLowerCase();
        if (validExts.has(ext) && !isLockfile) {
          const rel = path.relative(rootDir, fullPath);
          if (!seen.has(rel)) {
            seen.add(rel);
            discovered.push(rel);
          }
        }
      }
    }
  };

  walk(rootDir);
  discovered.sort();
  return [...files, ...discovered];
};

const escapeHtmlForWord = (str) =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const buildCodebaseWordDocument = () => {
  const rootDir = process.cwd();
  const files = collectAllCodebaseFiles(rootDir);
  let totalLines = 0;

  const fileBlocks = [];
  const tocItems = [];

  files.forEach((relPath, index) => {
    const fullPath = path.join(rootDir, relPath);
    let content = '';
    try {
      content = fs.readFileSync(fullPath, 'utf8');
    } catch {
      return;
    }
    const lines = content.split(/\r?\n/);
    totalLines += lines.length;

    tocItems.push(
      `<li style="font-size:10.5pt;line-height:1.6;direction:ltr;text-align:left;font-family:Consolas,'Courier New',monospace;">` +
      `<strong>[${index + 1}] ${escapeHtmlForWord(relPath)}</strong> <span style="color:#475569;">(${lines.length} دێڕ)</span></li>`
    );

    const numberedCode = lines
      .map((line, i) => `${String(i + 1).padStart(4, ' ')} | ${escapeHtmlForWord(line)}`)
      .join('\n');

    fileBlocks.push(
      `<div style="page-break-before:always;margin-bottom:24px;direction:ltr;text-align:left;">` +
      `<div style="background:#0f172a;color:#38bdf8;padding:10px 14px;border-left:5px solid #10b981;font-family:Consolas,'Courier New',monospace;font-size:11pt;font-weight:bold;">` +
      `FILE [${index + 1} / ${files.length}]: ${escapeHtmlForWord(relPath)} (${lines.length} lines)` +
      `</div>` +
      `<pre style="background:#f8fafc;color:#0f172a;border:1px solid #cbd5e1;padding:12px;font-family:Consolas,'Courier New',monospace;font-size:8.5pt;line-height:1.45;white-space:pre-wrap;word-wrap:break-word;margin-top:0;">${numberedCode}</pre>` +
      `</div>`
    );
  });

  const docHtml =
    `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" lang="ku" dir="rtl">` +
    `<head><meta charset="utf-8"><title>تەواوی کۆدەکانی ئەپی مام پڕۆفیسۆر (Word)</title>` +
    `<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->` +
    `<style>` +
    `@page { size: A4; margin: 1.8cm 1.8cm 1.8cm 1.8cm; }` +
    `body { font-family: "Vazirmatn", "Traditional Arabic", "Segoe UI", sans-serif; color: #0f172a; }` +
    `</style></head><body>` +
    `<div style="text-align:center;padding:45px 30px;border:4px double #065f46;border-radius:12px;margin-bottom:30px;direction:rtl;">` +
    `<h1 style="font-size:26pt;color:#065f46;margin-bottom:10px;">پلاتفۆرمی ئەکادیمیی مام پڕۆفیسۆر</h1>` +
    `<h2 style="font-size:16pt;color:#1e293b;margin-top:0;">ئەرشیفی تەواوی کۆدەکانی ئەپڵیکەیشن (Complete Source Codebase)</h2>` +
    `<p style="font-size:12pt;color:#334155;margin-top:20px;">کۆی گشتیی فایلەکان: <strong>${files.length} فایل</strong> | کۆی گشتیی دێڕەکان: <strong>${totalLines} دێڕ</strong></p>` +
    `<p style="font-size:11pt;color:#64748b;">بەرواری هەناردەکردن بە فایلی Word (.doc): ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC</p>` +
    `</div>` +
    `<div style="page-break-before:always;direction:rtl;">` +
    `<h2 style="color:#065f46;border-bottom:2px solid #065f46;padding-bottom:6px;">پێڕستی سەرجەم فایلەکانی پڕۆژە (${files.length} فایل)</h2>` +
    `<ul style="direction:ltr;text-align:left;">${tocItems.join('')}</ul>` +
    `</div>` +
    fileBlocks.join('') +
    `</body></html>`;

  return { docHtml, filesCount: files.length, totalLines };
};

const handleCodebasePdfRequest = (req, res) => {
  const pdfPath = path.join(process.cwd(), 'public', 'mam-professor-codebase.pdf');
  const scriptPath = path.join(process.cwd(), 'scripts', 'generate_codebase_pdf.py');

  const servePdfFile = () => {
    if (!fs.existsSync(pdfPath)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ ok: false, error: 'فایلی PDF نەدۆزرایەوە' }));
      return;
    }
    const stats = fs.statSync(pdfPath);
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="mam-professor-codebase.pdf"',
      'Content-Length': stats.size,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Access-Control-Allow-Origin': '*'
    });
    fs.createReadStream(pdfPath).pipe(res);
  };

  if (req.method === 'POST' || (req.url && req.url.includes('regenerate')) || !fs.existsSync(pdfPath)) {
    const py = spawn('python3', [scriptPath], { cwd: process.cwd() });
    py.on('close', () => {
      if (req.method === 'POST') {
        const stats = fs.existsSync(pdfPath) ? fs.statSync(pdfPath) : null;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({
          ok: true,
          success: true,
          sizeBytes: stats ? stats.size : 0,
          sizeMB: stats ? (stats.size / 1024 / 1024).toFixed(2) : '0'
        }));
      } else {
        servePdfFile();
      }
    });
    py.on('error', () => servePdfFile());
    return;
  }

  servePdfFile();
};

const handleCodebaseWordRequest = (req, res) => {
  try {
    const { docHtml, filesCount, totalLines } = buildCodebaseWordDocument();
    if (req.url && req.url.includes('meta=1')) {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(JSON.stringify({ ok: true, filesCount, totalLines }));
      return;
    }

    const buffer = Buffer.from('\ufeff' + docHtml, 'utf8');
    try {
      const pubDir = path.join(process.cwd(), 'public');
      fs.mkdirSync(pubDir, { recursive: true });
      fs.writeFileSync(path.join(pubDir, 'mam-professor-codebase.doc'), buffer);
    } catch {}

    res.writeHead(200, {
      'Content-Type': 'application/msword; charset=utf-8',
      'Content-Disposition': 'attachment; filename="mam-professor-codebase.doc"',
      'Content-Length': buffer.length,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(buffer);
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ok: false, error: err?.message || 'هەڵە لە دروستکردنی فایلی Word' }));
  }
};

const handleLocalStorageRequest = (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const action = url.pathname.replace(/^\/api\/local-storage\//, '').split('/')[0];

  const respond = (payload, statusCode = 200) => {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify(payload));
  };

  const readBody = () => new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      size += chunk.length;
      if (size > MAX_LOCAL_STORAGE_BODY_BYTES) {
        rejected = true;
        reject(Object.assign(new Error('Request body too large'), { code: 'PAYLOAD_TOO_LARGE' }));
        return;
      }
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (rejected) return;
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });

  const projectFilePath = (projectId) => {
    const id = projectId === undefined || projectId === null || projectId === ''
      ? 'project'
      : projectId;
    if (
      typeof id !== 'string' ||
      id.length > 100 ||
      !/^[\p{L}\p{N}._-]+$/u.test(id) ||
      id === '.' ||
      id === '..'
    ) {
      return null;
    }
    return path.join(PROJECTS_ROOT, `${id}.json`);
  };

  const safeFilePath = (candidate) => {
    if (typeof candidate !== 'string' || !candidate) return null;
    if (path.isAbsolute(candidate) || candidate.includes('\0')) return null;
    const targetPath = path.resolve(STORAGE_ROOT, candidate);
    const relativePath = path.relative(STORAGE_ROOT, targetPath);
    if (!relativePath || relativePath.startsWith(`..${path.sep}`) || relativePath === '..' || path.isAbsolute(relativePath)) return null;
    const rootName = relativePath.split(path.sep)[0];
    return ['projects', 'library', 'backups'].includes(rootName) ? targetPath : null;
  };

  const listSnapshotFiles = (targetDir) => {
    try {
      return fs.readdirSync(targetDir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  };

  void (async () => {
    switch (action) {
      case 'save': {
        const payload = await readBody();
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          respond({ ok: false, error: 'Request body must be a JSON object' }, 400);
          return;
        }
        const targetPath = payload.path
          ? safeFilePath(payload.path)
          : projectFilePath(payload.projectId);
        if (!targetPath) {
          respond({ ok: false, error: 'Invalid or missing target path' }, 400);
          return;
        }
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, JSON.stringify(payload.data ?? payload, null, 2));
        respond({ ok: true, path: path.relative(process.cwd(), targetPath) });
        return;
      }
      case 'load': {
        const projectId = url.searchParams.get('projectId') || url.searchParams.get('name');
        const requestPath = url.searchParams.get('path');
        const targetPath = requestPath ? safeFilePath(requestPath) : projectFilePath(projectId);
        if (!targetPath) {
          respond({ ok: false, error: 'Invalid target path' }, 400);
          return;
        }
        if (!fs.existsSync(targetPath)) {
          respond({ ok: false, data: null, exists: false });
          return;
        }
        const raw = fs.readFileSync(targetPath, 'utf8');
        try {
          respond({ ok: true, data: JSON.parse(raw), exists: true, path: path.relative(process.cwd(), targetPath) });
        } catch {
          respond({ ok: true, data: raw, exists: true, path: path.relative(process.cwd(), targetPath) });
        }
        return;
      }
      case 'backup': {
        const backupDir = path.join(STORAGE_ROOT, 'backups');
        fs.mkdirSync(backupDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const snapshot = {
          generatedAt: new Date().toISOString(),
          projects: listSnapshotFiles(PROJECTS_ROOT),
          library: listSnapshotFiles(LIBRARY_ROOT),
          root: STORAGE_ROOT
        };
        const filePath = path.join(backupDir, `snapshot-${stamp}.json`);
        fs.writeFileSync(filePath, JSON.stringify(snapshot, null, 2));
        respond({ ok: true, path: path.relative(process.cwd(), filePath), backup: snapshot });
        return;
      }
      default:
        respond({ ok: false, error: 'Unknown local-storage action' }, 404);
    }
  })().catch((error) => {
    console.error('[LocalStorage] Request failed:', error);
    const invalidJson = error instanceof SyntaxError;
    const tooLarge = error?.code === 'PAYLOAD_TOO_LARGE';
    respond(
      {
        ok: false,
        error: invalidJson
          ? 'Invalid JSON request body'
          : tooLarge
            ? 'Request body exceeds the 20 MiB limit'
            : 'Local storage request failed'
      },
      invalidJson ? 400 : tooLarge ? 413 : 500
    );
  });
};

const listenWithRetry = () => {
  listenAttempts += 1;
  server.listen(PUBLIC_PORT, PUBLIC_HOST, () => {
    console.log(`[Server] Live on port ${PUBLIC_PORT} (${PUBLIC_HOST})`);
    startChildServices();
  });
};

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    if (listenAttempts < 8 && !isShuttingDown) {
      setTimeout(listenWithRetry, 500);
      return;
    }
    console.error(`[Server] Port ${PUBLIC_PORT} is occupied by another process.`);
    process.exit(1);
    return;
  }
  throw error;
});

listenWithRetry();
