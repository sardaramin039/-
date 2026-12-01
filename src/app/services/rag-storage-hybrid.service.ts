import { Injectable } from '@angular/core';

export interface PersistedRagChunk {
  id: string;
  fileName: string;
  chunkIndex: number;
  pageNumber?: number;
  sectionLabel?: string;
  text: string;
  embedding: number[];
}

export interface PersistedRagDocSummary {
  fileName: string;
  charCount: number;
  chunkCount: number;
  pageCount?: number;
  preview: string;
}

export interface PersistedRagProjectRecord {
  projectId: string;
  updatedAt: string;
  documents: PersistedRagDocSummary[];
  chunks: PersistedRagChunk[];
}

export interface HybridRankedChunk {
  chunk: PersistedRagChunk;
  hybridScore: number;
  vectorScore: number;
  bm25Score: number;
}

const RAG_DB_NAME = 'MAM_RAG_INDEX_DB';
const RAG_DB_VERSION = 1;
const RAG_STORE_NAME = 'rag_projects';
const BM25_K1 = 1.5;
const BM25_B = 0.75;

const STOP_WORDS = new Set([
  'لە', 'بۆ', 'بە', 'و', 'کە', 'ئەم', 'ئەو', 'یان', 'لەسەر', 'دەبێت', 'هەیە', 'نییە', 'تەنها', 'وەک',
  'the', 'and', 'for', 'that', 'with', 'from', 'this', 'are', 'was', 'were', 'have', 'has', 'not',
  'في', 'من', 'على', 'إلى', 'عن', 'أن', 'التي', 'الذي', 'هذا', 'هذه'
]);

@Injectable({ providedIn: 'root' })
export class RagStorageHybridService {
  normalizeForSearch(raw: string): string {
    return (raw || '')
      .toLowerCase()
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  tokenize(raw: string): string[] {
    const normalized = this.normalizeForSearch(raw);
    if (!normalized) return [];
    return normalized
      .split(' ')
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  }

  rankHybrid(
    query: string,
    queryEmbedding: number[],
    chunks: PersistedRagChunk[],
    topK: number
  ): HybridRankedChunk[] {
    if (chunks.length === 0) return [];

    const queryTokens = this.tokenize(query);
    const normalizedQuery = this.normalizeForSearch(query);
    const tokenizedDocs = chunks.map((c) => this.tokenize(c.text));
    const docCount = tokenizedDocs.length;
    const avgDocLen = tokenizedDocs.reduce((sum, toks) => sum + toks.length, 0) / Math.max(1, docCount);

    const docFreq = new Map<string, number>();
    for (const toks of tokenizedDocs) {
      const unique = new Set(toks);
      for (const term of unique) {
        docFreq.set(term, (docFreq.get(term) || 0) + 1);
      }
    }

    const rawBm25: number[] = [];
    const rawVector: number[] = [];
    let maxBm25 = 0;
    let hasVectors = false;

    for (let i = 0; i < chunks.length; i++) {
      const toks = tokenizedDocs[i];
      const docLen = Math.max(1, toks.length);
      const tfMap = new Map<string, number>();
      for (const tok of toks) tfMap.set(tok, (tfMap.get(tok) || 0) + 1);

      let bm25 = 0;
      for (const qTerm of queryTokens) {
        const tf = tfMap.get(qTerm) || 0;
        if (tf === 0) continue;
        const df = docFreq.get(qTerm) || 0;
        const idf = Math.log(1 + (docCount - df + 0.5) / (df + 0.5));
        bm25 += idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * (1 - BM25_B + BM25_B * (docLen / Math.max(1, avgDocLen)))));
      }

      if (normalizedQuery.length >= 6 && this.normalizeForSearch(chunks[i].text).includes(normalizedQuery)) {
        bm25 += 1.5;
      }

      rawBm25.push(bm25);
      if (bm25 > maxBm25) maxBm25 = bm25;

      const vec =
        queryEmbedding.length > 0 && chunks[i].embedding.length > 0
          ? Math.max(0, this.cosineSimilarity(queryEmbedding, chunks[i].embedding))
          : 0;
      if (vec > 0) hasVectors = true;
      rawVector.push(vec);
    }

    return chunks
      .map((chunk, idx) => {
        const bm25Norm = maxBm25 > 0 ? rawBm25[idx] / maxBm25 : 0;
        const vectorScore = rawVector[idx];
        const hybridScore = hasVectors ? 0.65 * vectorScore + 0.35 * bm25Norm : bm25Norm;
        return { chunk, hybridScore, vectorScore, bm25Score: bm25Norm };
      })
      .sort((a, b) => b.hybridScore - a.hybridScore)
      .slice(0, topK);
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    const len = Math.min(a.length, b.length);
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < len; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    const denom = Math.sqrt(normA) * Math.sqrt(normB);
    return denom > 0 ? dot / denom : 0;
  }

  async loadProjectIndex(projectId: string): Promise<PersistedRagProjectRecord | null> {
    if (!projectId || typeof indexedDB === 'undefined') return null;
    try {
      const db = await this.openDb();
      return await new Promise<PersistedRagProjectRecord | null>((resolve) => {
        const tx = db.transaction(RAG_STORE_NAME, 'readonly');
        const req = tx.objectStore(RAG_STORE_NAME).get(projectId);
        req.onsuccess = () => resolve((req.result as PersistedRagProjectRecord) || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async saveProjectIndex(
    projectId: string,
    documents: PersistedRagDocSummary[],
    chunks: PersistedRagChunk[]
  ): Promise<void> {
    if (!projectId || typeof indexedDB === 'undefined') return;
    try {
      const db = await this.openDb();
      const record: PersistedRagProjectRecord = {
        projectId,
        updatedAt: new Date().toISOString(),
        documents,
        chunks,
      };
      await new Promise<void>((resolve) => {
        const tx = db.transaction(RAG_STORE_NAME, 'readwrite');
        tx.objectStore(RAG_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore IndexedDB quota/private-mode errors gracefully
    }
  }

  async deleteProjectIndex(projectId: string): Promise<void> {
    if (!projectId || typeof indexedDB === 'undefined') return;
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(RAG_STORE_NAME, 'readwrite');
        tx.objectStore(RAG_STORE_NAME).delete(projectId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore cleanup errors gracefully
    }
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(RAG_DB_NAME, RAG_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RAG_STORE_NAME)) {
          db.createObjectStore(RAG_STORE_NAME, { keyPath: 'projectId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
}
