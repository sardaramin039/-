import { Injectable } from '@angular/core';

export interface ChapterRevisionSnapshot {
  id: string;
  projectId: string;
  partId: number;
  timestamp: string;
  reason: string;
  wordCount: number;
  content: string;
  sourcesLedger?: string;
}

export interface RevisionDiffSummary {
  previousWords: number;
  currentWords: number;
  wordDelta: number;
  addedLinesCount: number;
  removedLinesCount: number;
  sampleAddedLines: string[];
  sampleRemovedLines: string[];
}

const STORAGE_PREFIX = 'MAM_CHAPTER_REVISIONS_V1::';
const MAX_SNAPSHOTS_PER_CHAPTER = 15;

@Injectable({ providedIn: 'root' })
export class ChapterRevisionHistoryService {
  private memoryStore = new Map<string, ChapterRevisionSnapshot[]>();

  private key(projectId: string, partId: number): string {
    return `${STORAGE_PREFIX}${(projectId || 'default').trim()}::${partId}`;
  }

  listSnapshots(projectId: string, partId: number): ChapterRevisionSnapshot[] {
    const k = this.key(projectId, partId);
    const fromStorage = this.readStorage(k);
    if (fromStorage) {
      this.memoryStore.set(k, fromStorage);
      return [...fromStorage];
    }
    return [...(this.memoryStore.get(k) || [])];
  }

  saveSnapshot(
    projectId: string,
    partId: number,
    content: string,
    reason: string,
    sourcesLedger?: string
  ): ChapterRevisionSnapshot | null {
    const trimmed = (content || '').trim();
    if (!trimmed) return null;

    const existing = this.listSnapshots(projectId, partId);
    if (existing.length > 0 && existing[0].content === content) {
      return existing[0];
    }

    const snap: ChapterRevisionSnapshot = {
      id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      projectId,
      partId,
      timestamp: new Date().toISOString(),
      reason: reason || 'پاشەکەوتی دەستی',
      wordCount: trimmed.split(/\s+/).length,
      content,
      sourcesLedger
    };

    const next = [snap, ...existing].slice(0, MAX_SNAPSHOTS_PER_CHAPTER);
    const k = this.key(projectId, partId);
    this.memoryStore.set(k, next);
    this.writeStorage(k, next);
    return snap;
  }

  deleteSnapshot(projectId: string, partId: number, snapshotId: string): ChapterRevisionSnapshot[] {
    const next = this.listSnapshots(projectId, partId).filter((s) => s.id !== snapshotId);
    const k = this.key(projectId, partId);
    this.memoryStore.set(k, next);
    this.writeStorage(k, next);
    return next;
  }

  computeDiffSummary(previousText: string, currentText: string): RevisionDiffSummary {
    const prevWords = (previousText || '').trim() ? previousText.trim().split(/\s+/).length : 0;
    const currWords = (currentText || '').trim() ? currentText.trim().split(/\s+/).length : 0;
    const prevLines = (previousText || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const currLines = (currentText || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const prevSet = new Set(prevLines);
    const currSet = new Set(currLines);

    const added = currLines.filter((l) => !prevSet.has(l));
    const removed = prevLines.filter((l) => !currSet.has(l));

    return {
      previousWords: prevWords,
      currentWords: currWords,
      wordDelta: currWords - prevWords,
      addedLinesCount: added.length,
      removedLinesCount: removed.length,
      sampleAddedLines: added.slice(0, 3),
      sampleRemovedLines: removed.slice(0, 3)
    };
  }

  private readStorage(storageKey: string): ChapterRevisionSnapshot[] | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as ChapterRevisionSnapshot[]) : null;
    } catch {
      return null;
    }
  }

  private writeStorage(storageKey: string, list: ChapterRevisionSnapshot[]): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(storageKey, JSON.stringify(list));
    } catch {
      // Fall back silently to in-memory store if localStorage quota is full
    }
  }
}
