import { Router } from 'express';
import { existsSync, statSync, createReadStream, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';

const execAsync = promisify(exec);

function countSourceFiles(dir: string): number {
  let count = 0;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) count += countSourceFiles(full);
      else if (entry.isFile()) count += 1;
    }
  } catch {}
  return count;
}

function estimatePdfPageCount(pdfPath: string): number | null {
  try {
    if (!existsSync(pdfPath)) return null;
    const raw = readFileSync(pdfPath).toString('latin1');
    const matches = raw.match(/\/Count\s+(\d+)/g) || [];
    let maxCount = 0;
    for (const m of matches) {
      const n = Number(m.replace(/[^\d]/g, ''));
      if (Number.isFinite(n) && n > maxCount) maxCount = n;
    }
    return maxCount > 0 ? maxCount : null;
  } catch {
    return null;
  }
}

export function createCodebasePdfRouter(): Router {
  const router = Router();
  const pdfPath = join(process.cwd(), 'public', 'mam-professor-codebase.pdf');
  const wordPath = join(process.cwd(), 'public', 'mam-professor-codebase.doc');
  const scriptPath = join(process.cwd(), 'scripts', 'generate_codebase_pdf.py');

  router.get('/codebase-pdf/info', (_req, res) => {
    const fileCount = countSourceFiles(join(process.cwd(), 'src'));
    const pageCount = estimatePdfPageCount(pdfPath);
    const stats = existsSync(pdfPath) ? statSync(pdfPath) : null;
    res.json({
      success: true,
      fileCount,
      pageCount,
      pdfAvailable: existsSync(pdfPath),
      wordAvailable: existsSync(wordPath),
      sizeBytes: stats ? stats.size : 0
    });
  });

  // Trigger regeneration of the codebase PDF with latest files
  router.post('/codebase-pdf/regenerate', async (_req, res) => {
    try {
      await execAsync(`python3 ${scriptPath}`);
      const stats = existsSync(pdfPath) ? statSync(pdfPath) : null;
      res.json({
        success: true,
        sizeBytes: stats ? stats.size : 0,
        sizeMB: stats ? (stats.size / 1024 / 1024).toFixed(2) : '0',
        message: 'فایلی PDFـی کۆدەکان بە سەرکەوتوویی بە دوایین گۆڕانکارییەکان نوێکرایەوە.'
      });
    } catch (err: any) {
      res.status(500).json({
        success: false,
        error: err?.message || 'هەڵە ڕوویدا لە دروستکردنەوەی فایلی PDF'
      });
    }
  });

  // Download the codebase PDF directly with mobile-friendly attachment headers
  router.get('/codebase-pdf', async (_req, res) => {
    try {
      if (!existsSync(pdfPath)) {
        await execAsync(`python3 ${scriptPath}`);
      }

      if (!existsSync(pdfPath)) {
        res.status(404).json({ error: 'فایلی PDF نەدۆزرایەوە.' });
        return;
      }

      const stats = statSync(pdfPath);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="mam-professor-codebase.pdf"');
      res.setHeader('Content-Length', stats.size);
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');

      createReadStream(pdfPath).pipe(res);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'هەڵە لە هەناردەکردنی فایلی PDF' });
    }
  });

  // Download the complete codebase as a Word (.doc) document
  router.get('/codebase-word', (_req, res) => {
    if (existsSync(wordPath)) {
      const stats = statSync(wordPath);
      res.setHeader('Content-Type', 'application/msword; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="mam-professor-codebase.doc"');
      res.setHeader('Content-Length', stats.size);
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      createReadStream(wordPath).pipe(res);
      return;
    }
    res.status(404).json({ error: 'فایلی Word نەدۆزرایەوە.' });
  });

  return router;
}
