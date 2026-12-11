import { Injectable, inject } from '@angular/core';
import {
  RagStorageHybridService,
  PersistedRagChunk,
  PersistedRagDocSummary,
} from './rag-storage-hybrid.service';
import { offsetExtractedPageMarkers, splitPdfIntoSizedBatches } from './pdf-splitter.helper';

export type IndexedSourceChunk = PersistedRagChunk;
export type SourceDocumentSummary = PersistedRagDocSummary;

export interface RagDocumentLatencyMetric {
  fileName: string;
  chunkCount: number;
  pageCount?: number;
  charCount: number;
  hasEmbeddings: boolean;
  latencyMs: number;
  status: 'optimal' | 'slow' | 'empty';
}

export interface RagCitationCandidate {
  id: string;
  fileName: string;
  surname: string;
  year: string;
  pageNumber: string;
  sectionLabel?: string;
  excerpt: string;
  sourceOrigin: 'rag_library' | 'chapter_ledger';
}

const DOCX_XML_TARGETS = new Set(['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml']);
const MAX_PDF_BYTES = Math.floor(3.5 * 1024 * 1024);
const PAGE_MARKER_RX = /^\[\[PAGE:(\d+)\]\]$/;
const INLINE_PAGE_RX = /^(?:\[?\s*(?:page|p\.|لاپەڕە|ل\.?)\s*(\d+)\s*\]?)$/i;
const HEADING_RX = /^#{1,4}\s+(.+)$/;

interface ParsedChunkSeed {
  text: string;
  pageNumber?: number;
  sectionLabel?: string;
}

@Injectable({ providedIn: 'root' })
export class SourceRagPipelineService {
  private readonly hybridStore = inject(RagStorageHybridService);
  private readonly MAX_CHUNKS_PER_QUERY = 10;
  private readonly CHUNK_SIZE = 1200;
  private readonly CHUNK_OVERLAP = 200;
  private activeProjectId = 'default_project';
  private indexedChunks: IndexedSourceChunk[] = [];
  private documents: SourceDocumentSummary[] = [];

  getDocuments(): SourceDocumentSummary[] {
    return [...this.documents];
  }

  getIndexedChunks(): IndexedSourceChunk[] {
    return [...this.indexedChunks];
  }

  async setActiveProject(projectId: string): Promise<SourceDocumentSummary[]> {
    const cleanId = (projectId || 'default_project').trim() || 'default_project';
    this.activeProjectId = cleanId;
    const persisted = await this.hybridStore.loadProjectIndex(cleanId);
    if (persisted) {
      this.documents = Array.isArray(persisted.documents) ? [...persisted.documents] : [];
      this.indexedChunks = Array.isArray(persisted.chunks) ? [...persisted.chunks] : [];
    } else {
      this.documents = [];
      this.indexedChunks = [];
    }
    return this.getDocuments();
  }

  clearAllSources(): void {
    this.indexedChunks = [];
    this.documents = [];
    void this.hybridStore.deleteProjectIndex(this.activeProjectId);
  }

  removeDocument(fileName: string): void {
    this.indexedChunks = this.indexedChunks.filter((c) => c.fileName !== fileName);
    this.documents = this.documents.filter((d) => d.fileName !== fileName);
    void this.persistCurrentProject();
  }

  async extractText(file: File, onProgress?: (msg: string) => void): Promise<string> {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'txt' || ext === 'md') return this.extractPlainTextWithPages(await file.text());
    if (ext === 'docx') return this.extractDocxText(file);
    if (ext === 'pdf') return this.extractPdfViaServer(file, onProgress);
    throw new Error(`جۆری فایلی ".${ext}" پشتگیری ناکرێت. تکایە .docx، .pdf، .txt یان .md باربکە.`);
  }

  async ingestFile(file: File, onProgress?: (msg: string) => void): Promise<SourceDocumentSummary> {
    const rawMarkedText = await this.extractText(file, onProgress);
    const cleanPreviewText = rawMarkedText.replace(/\[\[PAGE:\d+\]\]/g, '').trim();
    if (!cleanPreviewText) throw new Error(`نەتوانرا دەقی خوێنراو لە "${file.name}" دەربهێنرێت.`);

    this.indexedChunks = this.indexedChunks.filter((c) => c.fileName !== file.name);
    this.documents = this.documents.filter((d) => d.fileName !== file.name);

    const seeds = this.chunkMarkedText(rawMarkedText);
    const created: IndexedSourceChunk[] = [];
    let maxPage = 0;

    for (let i = 0; i < seeds.length; i++) {
      const seed = seeds[i];
      if (seed.pageNumber && seed.pageNumber > maxPage) maxPage = seed.pageNumber;
      created.push({
        id: `${file.name}::${i}`,
        fileName: file.name,
        chunkIndex: i,
        pageNumber: seed.pageNumber,
        sectionLabel: seed.sectionLabel,
        text: seed.text,
        embedding: await this.embedText(seed.text),
      });
    }

    this.indexedChunks.push(...created);
    const summary: SourceDocumentSummary = {
      fileName: file.name,
      charCount: cleanPreviewText.length,
      chunkCount: created.length,
      pageCount: maxPage > 0 ? maxPage : undefined,
      preview: cleanPreviewText.slice(0, 180),
    };
    this.documents.push(summary);
    await this.persistCurrentProject();
    return summary;
  }

  async retrieveRelevantContext(query: string, topK = 6): Promise<string> {
    if (this.indexedChunks.length === 0 || !query.trim()) return '';
    const limit = Math.max(1, Math.min(topK, this.MAX_CHUNKS_PER_QUERY));
    const queryEmbedding = await this.embedText(query);
    const ranked = this.hybridStore.rankHybrid(query, queryEmbedding, this.indexedChunks, limit);

    return ranked
      .map((item, idx) => {
        const pageTag = item.chunk.pageNumber ? ` | لاپەڕە ${item.chunk.pageNumber}` : '';
        const sectionTag = item.chunk.sectionLabel ? ` | بەش: ${item.chunk.sectionLabel}` : '';
        return `[سەرچاوە #${idx + 1}: ${item.chunk.fileName}${pageTag} | بڕگەی ${item.chunk.chunkIndex + 1}${sectionTag}]\n${item.chunk.text}`;
      })
      .join('\n\n---\n\n');
  }

  benchmarkDocumentLatencies(): RagDocumentLatencyMetric[] {
    const now = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    return this.documents.map((doc) => {
      const docChunks = this.indexedChunks.filter((c) => c.fileName === doc.fileName);
      if (docChunks.length === 0) {
        return { fileName: doc.fileName, chunkCount: 0, pageCount: doc.pageCount, charCount: doc.charCount, hasEmbeddings: false, latencyMs: 0, status: 'empty' };
      }
      const probeText = doc.preview.slice(0, 80) || doc.fileName;
      const sampleEmbedding = docChunks.find((c) => c.embedding.length > 0)?.embedding || [];
      const started = now();
      this.hybridStore.rankHybrid(probeText, sampleEmbedding, docChunks, Math.min(3, docChunks.length));
      const latencyMs = Math.max(0.1, Number((now() - started).toFixed(2)));
      return {
        fileName: doc.fileName,
        chunkCount: docChunks.length,
        pageCount: doc.pageCount,
        charCount: doc.charCount,
        hasEmbeddings: sampleEmbedding.length > 0,
        latencyMs,
        status: latencyMs <= 45 ? 'optimal' : 'slow'
      };
    });
  }

  getCitationCandidates(): RagCitationCandidate[] {
    const candidates: RagCitationCandidate[] = [];
    for (const doc of this.documents) {
      const base = doc.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const yearMatch = base.match(/\b(1[89]\d{2}|20\d{2})\b/);
      const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
      const surnameRaw = base.replace(/\b(1[89]\d{2}|20\d{2})\b/g, '').trim().split(/\s+/)[0] || base || 'Source';
      const docChunks = this.indexedChunks.filter((c) => c.fileName === doc.fileName);
      if (docChunks.length === 0) {
        candidates.push({
          id: `${doc.fileName}::doc`,
          fileName: doc.fileName,
          surname: surnameRaw,
          year,
          pageNumber: '1',
          excerpt: doc.preview.slice(0, 160),
          sourceOrigin: 'rag_library'
        });
        continue;
      }
      for (const chunk of docChunks.slice(0, 8)) {
        candidates.push({
          id: chunk.id,
          fileName: doc.fileName,
          surname: surnameRaw,
          year,
          pageNumber: String(chunk.pageNumber || chunk.chunkIndex + 1),
          sectionLabel: chunk.sectionLabel,
          excerpt: chunk.text.slice(0, 180).trim(),
          sourceOrigin: 'rag_library'
        });
      }
    }
    return candidates;
  }

  private async persistCurrentProject(): Promise<void> {
    if (this.documents.length === 0 && this.indexedChunks.length === 0) {
      await this.hybridStore.deleteProjectIndex(this.activeProjectId);
      return;
    }
    await this.hybridStore.saveProjectIndex(this.activeProjectId, this.documents, this.indexedChunks);
  }

  private extractPlainTextWithPages(raw: string): string {
    if (!raw.includes('\f')) return this.normalizeText(raw);
    const pages = raw.split('\f');
    return this.normalizeText(
      pages.map((p, idx) => `[[PAGE:${idx + 1}]]\n${p.trim()}`).join('\n\n')
    );
  }

  private async extractDocxText(file: File): Promise<string> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const xmlFiles = await this.readZipEntries(bytes, DOCX_XML_TARGETS);
    const parser = new DOMParser();
    const parts: string[] = [];
    let currentPage = 1;
    let emittedPage = false;

    for (const key of ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml']) {
      const xml = xmlFiles.get(key);
      if (!xml) continue;
      const doc = parser.parseFromString(xml, 'application/xml');
      for (const p of Array.from(doc.getElementsByTagName('w:p'))) {
        if (key === 'word/document.xml') {
          const hasPageBreak =
            Array.from(p.getElementsByTagName('w:br')).some((b) => b.getAttribute('w:type') === 'page') ||
            p.getElementsByTagName('w:lastRenderedPageBreak').length > 0;
          if (!emittedPage) { parts.push(`[[PAGE:${currentPage}]]`); emittedPage = true; }
          else if (hasPageBreak) { currentPage += 1; parts.push(`[[PAGE:${currentPage}]]`); }
        }
        const line = Array.from(p.getElementsByTagName('w:t')).map((n) => n.textContent || '').join('').trim();
        if (!line) continue;
        const styleVal = p.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') || '';
        parts.push(/^heading/i.test(styleVal) ? `## ${line}` : line);
      }
    }
    return this.normalizeText(parts.join('\n'));
  }

  private async readZipEntries(bytes: Uint8Array, targets: Set<string>): Promise<Map<string, string>> {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocdOffset = -1;
    for (let pos = bytes.length - 22; pos >= Math.max(0, bytes.length - 65557); pos--) {
      if (view.getUint32(pos, true) === 0x06054b50) { eocdOffset = pos; break; }
    }
    if (eocdOffset < 0) throw new Error('فایلی .docx تێکچووە یان پێکهاتەی ZIPی دروست نییە.');

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    let offset = view.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder('utf-8');
    const results = new Map<string, string>();

    for (let i = 0; i < totalEntries && offset + 46 <= bytes.length; i++) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      const method = view.getUint16(offset + 10, true);
      const compSize = view.getUint32(offset + 20, true);
      const nameLen = view.getUint16(offset + 28, true);
      const extraLen = view.getUint16(offset + 30, true);
      const commentLen = view.getUint16(offset + 32, true);
      const localOffset = view.getUint32(offset + 42, true);
      const entryName = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
      offset += 46 + nameLen + extraLen + commentLen;

      if (!targets.has(entryName) || localOffset + 30 > bytes.length) continue;
      if (view.getUint32(localOffset, true) !== 0x04034b50) continue;

      const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true);
      const compressed = bytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) results.set(entryName, decoder.decode(compressed));
      else if (method === 8) results.set(entryName, decoder.decode(await this.inflateRaw(compressed)));
    }
    return results;
  }

  private async inflateRaw(data: Uint8Array): Promise<Uint8Array> {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('وێبگەڕەکەت پشتگیری لە DecompressionStream ناکات بۆ خوێندنەوەی .docx.');
    }
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  private async extractPdfViaServer(file: File, onProgress?: (msg: string) => void): Promise<string> {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    if (rawBytes.byteLength <= MAX_PDF_BYTES) {
      return this.requestPdfOcrBatch(file.name, rawBytes);
    }

    onProgress?.(`⏳ فایلی "${file.name}" گەورەترە لە ٣.٥ مێگابایت؛ خەریکی دابەشکردنی خۆکار بە لاپەڕە...`);
    const batches = await splitPdfIntoSizedBatches(rawBytes);
    if (batches.length === 0) {
      throw new Error('نەتوانرا لاپەڕەکانی فایلی PDF بخوێندرێنەوە.');
    }

    const batchTexts: string[] = [];
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i];
      if (b.bytes.byteLength > MAX_PDF_BYTES) {
        throw new Error(`لاپەڕەی ${b.startPage} لە "${file.name}" زۆر گەورەیە بۆ ناردن (زیاتر لە ٣.٥ مێگابایت).`);
      }
      onProgress?.(
        `⏳ خوێندنەوەی OCRـی کوردی: پارچەی ${i + 1} لە ${batches.length} (لاپەڕە ${b.startPage}–${b.endPage} لە کۆی ${b.totalPages})...`
      );
      const batchName = `${file.name} (p.${b.startPage}-${b.endPage})`;
      const rawBatchText = await this.requestPdfOcrBatch(batchName, b.bytes);
      batchTexts.push(offsetExtractedPageMarkers(rawBatchText, b.startPage - 1));
    }

    return this.normalizeText(batchTexts.filter(Boolean).join('\n\n'));
  }

  private async requestPdfOcrBatch(fileName: string, pdfBytes: Uint8Array): Promise<string> {
    const base64 = this.uint8ArrayToBase64(pdfBytes);
    const res = await fetch('/api/rag/extract-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName, mimeType: 'application/pdf', base64 }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || typeof data?.text !== 'string') {
      throw new Error(data?.error || 'نەتوانرا دەق لە فایلی PDF دەربهێنرێت.');
    }
    return this.normalizeText(data.text);
  }

  private async embedText(text: string): Promise<number[]> {
    try {
      const res = await fetch('/api/generate_embedding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 4000) }),
      });
      if (!res.ok) return [];
      const data = await res.json().catch(() => ({}));
      return Array.isArray(data?.embedding) ? data.embedding : [];
    } catch {
      return [];
    }
  }

  private chunkMarkedText(markedText: string): ParsedChunkSeed[] {
    const lines = markedText.split('\n');
    const blocks: Array<{ text: string; pageNumber?: number; sectionLabel?: string }> = [];
    let currentPage: number | undefined;
    let currentSection: string | undefined;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const pm = line.match(PAGE_MARKER_RX) || line.match(INLINE_PAGE_RX);
      if (pm) { currentPage = Number(pm[1]); continue; }
      const hm = line.match(HEADING_RX);
      if (hm) { currentSection = hm[1].trim().slice(0, 90); }
      blocks.push({ text: line, pageNumber: currentPage, sectionLabel: currentSection });
    }

    const chunks: ParsedChunkSeed[] = [];
    let buf = '';
    let bufPage: number | undefined;
    let bufSection: string | undefined;

    for (const blk of blocks) {
      if (buf && buf.length + blk.text.length + 1 > this.CHUNK_SIZE) {
        chunks.push({ text: buf.trim(), pageNumber: bufPage, sectionLabel: bufSection });
        const overlap = buf.slice(Math.max(0, buf.length - this.CHUNK_OVERLAP)).trim();
        buf = overlap ? `${overlap}\n${blk.text}` : blk.text;
        bufPage = blk.pageNumber ?? bufPage;
        bufSection = blk.sectionLabel ?? bufSection;
      } else {
        if (!buf) { bufPage = blk.pageNumber; bufSection = blk.sectionLabel; }
        buf = buf ? `${buf}\n${blk.text}` : blk.text;
      }
    }
    if (buf.trim()) chunks.push({ text: buf.trim(), pageNumber: bufPage, sectionLabel: bufSection });
    return chunks;
  }

  private normalizeText(raw: string): string {
    return raw.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  }

  private uint8ArrayToBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
  }
}
