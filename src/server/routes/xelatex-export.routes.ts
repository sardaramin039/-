import { Router } from 'express';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';

const execFileAsync = promisify(execFile);

const compilePdfSchema = z.object({
  texSource: z.string().trim().min(40).max(1_500_000),
  fileName: z.string().trim().min(1).max(80).default('thesis'),
});

const UNSAFE_TEX_COMMANDS_RX = /\\(?:write18|openout|openin|immediate|catcode|input\s*\{\s*\/|include\s*\{\s*\/)/i;

export function sanitizeLatexPayload(texSource: string): { safe: boolean; reason?: string } {
  if (UNSAFE_TEX_COMMANDS_RX.test(texSource)) {
    return { safe: false, reason: 'سەرچاوەی LaTeX فەرمانی قەدەغەکراوی سیستەمی تێدایە.' };
  }
  return { safe: true };
}

export async function detectXelatexInstalled(): Promise<boolean> {
  try {
    await execFileAsync('xelatex', ['--version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export function createXelatexExportRouter(): Router {
  const router = Router();

  router.get('/export/xelatex-status', async (_req, res) => {
    const available = await detectXelatexInstalled();
    res.json({
      success: true,
      available,
      compiler: available ? 'xelatex' : null,
    });
  });

  router.post('/export/compile-pdf', async (req, res) => {
    const parsed = compilePdfSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: 'سەرچاوەی XeLaTeX نادروستە یان لە سنوور زیاترە.',
      });
      return;
    }

    const { texSource, fileName } = parsed.data;
    const securityCheck = sanitizeLatexPayload(texSource);
    if (!securityCheck.safe) {
      res.status(400).json({
        success: false,
        error: securityCheck.reason,
      });
      return;
    }

    const safeBase = fileName.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || 'thesis';
    const hasXelatex = await detectXelatexInstalled();
    if (!hasXelatex) {
      res.json({
        success: false,
        compilerAvailable: false,
        fallbackToPrint: true,
        message: 'کۆمپایلەری XeLaTeX لەسەر ئەم ڕاژەکارە دانەمەزراوە؛ فایلی چاپی RTL لە وێبگەڕەوە ئامادە دەکرێت.',
      });
      return;
    }

    let workDir = '';
    try {
      workDir = await mkdtemp(path.join(tmpdir(), 'mam-xelatex-'));
      const texPath = path.join(workDir, `${safeBase}.tex`);
      const pdfPath = path.join(workDir, `${safeBase}.pdf`);
      await writeFile(texPath, texSource, 'utf8');

      const args = [
        '-no-shell-escape',
        '-interaction=nonstopmode',
        '-halt-on-error',
        '-output-directory',
        workDir,
        texPath,
      ];

      await execFileAsync('xelatex', args, { timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
      await execFileAsync('xelatex', args, { timeout: 30000, maxBuffer: 4 * 1024 * 1024 });

      const pdfBuffer = await readFile(pdfPath);
      res.json({
        success: true,
        compilerAvailable: true,
        fileName: `${safeBase}.pdf`,
        base64: pdfBuffer.toString('base64'),
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'XeLaTeX compilation failed';
      console.warn('[XeLaTeX Compile] Failed:', msg);
      res.status(422).json({
        success: false,
        compilerAvailable: true,
        fallbackToPrint: true,
        error: 'هەڵە لە کۆمپایلکردنی XeLaTeX ڕوویدا؛ فایلی .tex یان چاپی وێبگەڕ بەکاربهێنە.',
      });
    } finally {
      if (workDir) {
        await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  });

  return router;
}
