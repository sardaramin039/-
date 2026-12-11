import { describe, it, expect, vi, afterEach } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { existsSync } from 'node:fs';
import { AppWorkspaceHelpersService } from './app-workspace-helpers.service';
import { createCodebasePdfRouter } from '../../server/routes/codebase-pdf.routes';
import { mountSharedApiRouters } from '../../server/mount-app-routers';

describe('Step 4 Architecture, Routes, IDB & Codebase Metadata', () => {
  const activeServers: Server[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(
      activeServers.splice(0).map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.closeAllConnections?.();
            srv.close(() => resolve());
          })
      )
    );
  });

  async function startRouterApp(setup: (app: express.Express) => void): Promise<string> {
    const app = express();
    app.use(express.json());
    setup(app);
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    activeServers.push(server);
    const port = (server.address() as AddressInfo).port;
    return `http://127.0.0.1:${port}`;
  }

  it('returns dynamic source fileCount from GET /api/codebase-pdf/info', async () => {
    const baseUrl = await startRouterApp((app) => {
      app.use('/api', createCodebasePdfRouter());
    });
    const res = await fetch(`${baseUrl}/api/codebase-pdf/info`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; fileCount: number; pdfAvailable: boolean };
    expect(body.success).toBe(true);
    expect(body.fileCount).toBeGreaterThan(50);
  });

  it('returns 404 JSON instead of infinite redirect when codebase-word file is absent', async () => {
    const wordExists = existsSync('public/mam-professor-codebase.doc');
    const baseUrl = await startRouterApp((app) => {
      app.use('/api', createCodebasePdfRouter());
    });
    const res = await fetch(`${baseUrl}/api/codebase-word`, { redirect: 'manual' });
    await res.body?.cancel();
    if (!wordExists) {
      expect(res.status).toBe(404);
    } else {
      expect(res.status).toBe(200);
    }
  });

  it('mounts shared Express API routers identically including gemini key-status and protected workspace routes', async () => {
    const baseUrl = await startRouterApp((app) => {
      mountSharedApiRouters(app);
    });
    const [keyRes, wsRes, infoRes] = await Promise.all([
      fetch(`${baseUrl}/api/gemini/key-status`),
      fetch(`${baseUrl}/api/workspace`),
      fetch(`${baseUrl}/api/codebase-pdf/info`)
    ]);
    expect(keyRes.status).toBe(200);
    expect(wsRes.status).toBe(401);
    expect(infoRes.status).toBe(200);
  });

  it('fetches codebase metadata and server Gemini status via AppWorkspaceHelpersService', async () => {
    const helpers = new AppWorkspaceHelpersService();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ fileCount: 702, pageCount: 1850 }), { status: 200 })
    );
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ configured: true, keyCount: 3 }), { status: 200 })
    );

    const info = await helpers.fetchCodebaseInfo();
    const status = await helpers.fetchServerGeminiStatus();
    expect(info).toEqual({ fileCount: 702, pageCount: 1850 });
    expect(status).toEqual({ configured: true, keyCount: 3 });
  });

  it('awaits IndexedDB readwrite transaction completion and closes DB before reading archive list', async () => {
    const helpers = new AppWorkspaceHelpersService();
    const events: string[] = [];

    const tx = {
      oncomplete: null as null | (() => void),
      onerror: null as null | (() => void),
      onabort: null as null | (() => void),
      error: null,
      objectStore: () => ({
        put: () => {
          events.push('put');
          setTimeout(() => {
            events.push('tx.oncomplete');
            tx.oncomplete?.();
          }, 5);
        }
      })
    };

    const fakeDb = {
      transaction: () => tx,
      close: () => events.push('db.close')
    } as unknown as IDBDatabase;

    vi.spyOn(helpers, 'openIdb').mockResolvedValue(fakeDb);
    vi.spyOn(helpers, 'loadArchiveList').mockImplementation(async () => {
      events.push('loadArchiveList');
      return [];
    });

    await helpers.saveBookToIdb({
      id: 'proj_1',
      title: 'تێست',
      subject: 'ئەدەبی',
      writingType: 'کتێب',
      academicLevel: 'دکتۆرا',
      targetPages: 10,
      parts: [],
      updatedAt: '2026-01-01'
    });

    expect(events).toEqual(['put', 'tx.oncomplete', 'db.close', 'loadArchiveList']);
  });
});
