import { Injectable, computed, signal } from '@angular/core';

export type ManuscriptJobType = 'auto_write' | 'auto_humanize';
export type ManuscriptJobStatus = 'running' | 'paused' | 'failed' | 'completed';

export interface ManuscriptJobRecord {
  jobId: string;
  projectId: string;
  jobType: ManuscriptJobType;
  status: ManuscriptJobStatus;
  totalParts: number;
  completedPartIds: number[];
  failedPartIds: number[];
  currentPartId: number | null;
  currentPartTitle: string;
  startedAt: string;
  updatedAt: string;
  lastError?: string;
}

const JOB_DB_NAME = 'MAM_JOB_QUEUE_DB';
const JOB_DB_VERSION = 1;
const JOB_STORE_NAME = 'manuscript_jobs';

@Injectable({ providedIn: 'root' })
export class ManuscriptJobQueueService {
  private activeProjectId = 'default_project';
  readonly activeJob = signal<ManuscriptJobRecord | null>(null);

  readonly pendingResumeJob = computed(() => {
    const job = this.activeJob();
    if (!job) return null;
    if (job.status === 'completed') return null;
    if (job.completedPartIds.length >= job.totalParts && job.failedPartIds.length === 0) return null;
    return job;
  });

  async loadForProject(projectId: string): Promise<ManuscriptJobRecord | null> {
    const cleanId = (projectId || 'default_project').trim() || 'default_project';
    this.activeProjectId = cleanId;
    const saved = await this.readFromIdb(cleanId);
    if (!saved) {
      this.activeJob.set(null);
      return null;
    }
    // If previous tab closed while running, mark as paused so user can cleanly resume
    const normalized: ManuscriptJobRecord =
      saved.status === 'running'
        ? { ...saved, status: 'paused', updatedAt: new Date().toISOString() }
        : saved;
    this.activeJob.set(normalized);
    if (normalized.status !== saved.status) {
      void this.writeToIdb(normalized);
    }
    return normalized;
  }

  startJob(
    projectId: string,
    jobType: ManuscriptJobType,
    parts: Array<{ id: number; title: string; status: string; content: string }>
  ): ManuscriptJobRecord {
    const cleanId = (projectId || this.activeProjectId || 'default_project').trim() || 'default_project';
    this.activeProjectId = cleanId;
    const completedPartIds = parts
      .filter((p) => (jobType === 'auto_humanize' ? p.status === 'humanized' : p.status === 'completed' || p.status === 'humanized'))
      .map((p) => p.id);
    const now = new Date().toISOString();
    const record: ManuscriptJobRecord = {
      jobId: `job_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: cleanId,
      jobType,
      status: 'running',
      totalParts: parts.length,
      completedPartIds,
      failedPartIds: [],
      currentPartId: null,
      currentPartTitle: '',
      startedAt: now,
      updatedAt: now,
    };
    this.activeJob.set(record);
    void this.writeToIdb(record);
    return record;
  }

  markPartStarted(partId: number, partTitle: string): void {
    const cur = this.activeJob();
    if (!cur) return;
    const next: ManuscriptJobRecord = {
      ...cur,
      status: 'running',
      currentPartId: partId,
      currentPartTitle: partTitle,
      updatedAt: new Date().toISOString(),
    };
    this.activeJob.set(next);
    void this.writeToIdb(next);
  }

  markPartCompleted(partId: number): void {
    const cur = this.activeJob();
    if (!cur) return;
    const completedPartIds = cur.completedPartIds.includes(partId)
      ? cur.completedPartIds
      : [...cur.completedPartIds, partId];
    const failedPartIds = cur.failedPartIds.filter((id) => id !== partId);
    const next: ManuscriptJobRecord = {
      ...cur,
      completedPartIds,
      failedPartIds,
      currentPartId: null,
      updatedAt: new Date().toISOString(),
    };
    this.activeJob.set(next);
    void this.writeToIdb(next);
  }

  markPartFailed(partId: number, errorMessage: string): void {
    const cur = this.activeJob();
    if (!cur) return;
    const failedPartIds = cur.failedPartIds.includes(partId)
      ? cur.failedPartIds
      : [...cur.failedPartIds, partId];
    const next: ManuscriptJobRecord = {
      ...cur,
      status: 'failed',
      failedPartIds,
      currentPartId: partId,
      lastError: errorMessage,
      updatedAt: new Date().toISOString(),
    };
    this.activeJob.set(next);
    void this.writeToIdb(next);
  }

  pauseJob(): void {
    const cur = this.activeJob();
    if (!cur || cur.status === 'completed') return;
    const next: ManuscriptJobRecord = {
      ...cur,
      status: 'paused',
      updatedAt: new Date().toISOString(),
    };
    this.activeJob.set(next);
    void this.writeToIdb(next);
  }

  completeJob(): void {
    const cur = this.activeJob();
    if (!cur) return;
    const next: ManuscriptJobRecord = {
      ...cur,
      status: cur.failedPartIds.length > 0 ? 'failed' : 'completed',
      currentPartId: null,
      updatedAt: new Date().toISOString(),
    };
    this.activeJob.set(next);
    void this.writeToIdb(next);
  }

  dismissJob(): void {
    const id = this.activeJob()?.projectId || this.activeProjectId;
    this.activeJob.set(null);
    void this.deleteFromIdb(id);
  }

  private async readFromIdb(projectId: string): Promise<ManuscriptJobRecord | null> {
    if (!projectId || typeof indexedDB === 'undefined') return null;
    try {
      const db = await this.openDb();
      return await new Promise<ManuscriptJobRecord | null>((resolve) => {
        const tx = db.transaction(JOB_STORE_NAME, 'readonly');
        const req = tx.objectStore(JOB_STORE_NAME).get(projectId);
        req.onsuccess = () => resolve((req.result as ManuscriptJobRecord) || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  private async writeToIdb(record: ManuscriptJobRecord): Promise<void> {
    if (!record.projectId || typeof indexedDB === 'undefined') return;
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(JOB_STORE_NAME, 'readwrite');
        tx.objectStore(JOB_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore IndexedDB quota/private-mode errors
    }
  }

  private async deleteFromIdb(projectId: string): Promise<void> {
    if (!projectId || typeof indexedDB === 'undefined') return;
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(JOB_STORE_NAME, 'readwrite');
        tx.objectStore(JOB_STORE_NAME).delete(projectId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // Ignore
    }
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(JOB_DB_NAME, JOB_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(JOB_STORE_NAME)) {
          db.createObjectStore(JOB_STORE_NAME, { keyPath: 'projectId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
}
