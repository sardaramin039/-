import { PDFDocument } from 'pdf-lib';

export interface PdfBatchSlice {
  bytes: Uint8Array;
  startPage: number;
  endPage: number;
  totalPages: number;
}

export async function splitPdfIntoSizedBatches(
  pdfBytes: Uint8Array,
  maxBatchBytes = Math.floor(2.6 * 1024 * 1024)
): Promise<PdfBatchSlice[]> {
  const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  if (totalPages === 0) return [];

  if (pdfBytes.byteLength <= maxBatchBytes) {
    return [{ bytes: pdfBytes, startPage: 1, endPage: totalPages, totalPages }];
  }

  const estPagesPerBatch = Math.max(
    1,
    Math.min(18, Math.floor((totalPages * maxBatchBytes) / (pdfBytes.byteLength * 1.25)))
  );

  const slices: PdfBatchSlice[] = [];
  let cursor = 0;

  while (cursor < totalPages) {
    let span = Math.min(estPagesPerBatch, totalPages - cursor);
    let savedBytes: Uint8Array | null = null;

    while (span >= 1) {
      const subDoc = await PDFDocument.create();
      const indices = Array.from({ length: span }, (_, idx) => cursor + idx);
      const copied = await subDoc.copyPages(srcDoc, indices);
      copied.forEach((p) => subDoc.addPage(p));
      const candidate = await subDoc.save();
      if (candidate.byteLength <= maxBatchBytes || span === 1) {
        savedBytes = candidate;
        break;
      }
      span = Math.max(1, Math.floor(span / 2));
    }

    if (savedBytes) {
      slices.push({
        bytes: savedBytes,
        startPage: cursor + 1,
        endPage: cursor + span,
        totalPages,
      });
    }
    cursor += span;
  }

  return slices;
}

export function offsetExtractedPageMarkers(markedText: string, zeroBasedPageOffset: number): string {
  const clean = (markedText || '').trim();
  if (!clean) return '';
  if (!/\[\[PAGE:\d+\]\]/.test(clean)) {
    return `[[PAGE:${zeroBasedPageOffset + 1}]]\n${clean}`;
  }
  return clean.replace(/\[\[PAGE:(\d+)\]\]/g, (_m, nStr: string) => {
    const localNum = Number(nStr) || 1;
    return `[[PAGE:${zeroBasedPageOffset + localNum}]]`;
  });
}
