import { Injectable, inject } from '@angular/core';
import { CloudWorkspaceSyncService } from './cloud-workspace-sync.service';

export type GatewayAcademicLevel = 'school' | 'bachelor' | 'master' | 'phd';

export interface SubSectionWritePayload {
  thesisTitle: string;
  level: GatewayAcademicLevel;
  discipline?: string;
  lockedTerminology?: string[];
  chapterTitle?: string;
  chapterObjective?: string;
  sectionTitle?: string;
  subSection: {
    code: string;
    title: string;
    targetWords: number;
    microTopicsToCover: string[];
    transitionFromPreviousGoal: string;
    transitionToNextGoal: string;
  };
  previousClosingParagraph?: string;
  cumulativeChapterMemory?: string[];
  nextSubSectionTitle?: string;
  verifiedLibrarySourcesText?: string;
  academicControls?: {
    customSourcesEnabled?: boolean;
    customSourcesList?: string;
    customOutlineEnabled?: boolean;
    customOutlineText?: string;
    dialecticModeEnabled?: boolean;
    writerCriticReviewerEnabled?: boolean;
    styleMimicryEnabled?: boolean;
    styleReferenceSample?: string;
    comparativeModeEnabled?: boolean;
    comparativeSourceOne?: string;
    comparativeSourceTwo?: string;
    comparativeAxis?: string;
  };
  citationStyle?: string;
  initialFootnoteNumber?: number;
}

export interface WriteStreamOptions {
  signal?: AbortSignal;
  onStatus?: (message: string) => void;
  onStreamUpdate?: (markdown: string, wordCount: number, step: string) => void;
  directFallback?: (signal: AbortSignal) => Promise<string>;
}

export interface WriteSubSectionOutcome {
  text: string;
  bibliography: string;
  evidenceReport?: Record<string, unknown>;
  mode: 'stream' | 'write' | 'direct';
}

type TaggedError = Error & { code?: string; status?: number };
const KEY_MISSING_CODES = new Set(['GEMINI_API_KEY_MISSING', 'GEMINI_KEY_REJECTED', 'GEMINI_API_UNAVAILABLE']);

@Injectable({ providedIn: 'root' })
export class UnifiedWritingGatewayService {
  private readonly cloudSync = inject(CloudWorkspaceSyncService);
  private activeController: AbortController | null = null;

  mapAcademicLevel(label: string): GatewayAcademicLevel {
    const n = (label || '').trim().toLowerCase();
    if (n.includes('قوتابخان') || n === 'school') return 'school';
    if (n.includes('زانکۆ') || n.includes('بەکالۆریۆس') || n === 'bachelor') return 'bachelor';
    if (n.includes('ماستەر') || n === 'master') return 'master';
    return 'phd';
  }

  abort(): void {
    this.activeController?.abort();
    this.activeController = null;
  }

  async writeSubSection(
    payload: SubSectionWritePayload,
    options: WriteStreamOptions = {}
  ): Promise<WriteSubSectionOutcome> {
    this.abort();
    const controller = new AbortController();
    this.activeController = controller;
    const onExtAbort = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) controller.abort();
      else options.signal.addEventListener('abort', onExtAbort, { once: true });
    }
    try {
      for (const attempt of ['stream', 'write'] as const) {
        try {
          return attempt === 'stream'
            ? await this.streamViaServer(payload, controller.signal, options)
            : await this.writeViaServer(payload, controller.signal);
        } catch (err: unknown) {
          if (this.isAbort(err, controller.signal) || this.isQuotaExceeded(err)) throw err;
          if (this.isKeyUnavailable(err) && options.directFallback) {
            return { text: (await options.directFallback(controller.signal)).trim(), bibliography: '', mode: 'direct' };
          }
          if (attempt === 'write') throw err;
        }
      }
      throw new Error('نووسین سەرکەوتوو نەبوو.');
    } finally {
      options.signal?.removeEventListener('abort', onExtAbort);
      if (this.activeController === controller) this.activeController = null;
    }
  }

  private async streamViaServer(
    payload: SubSectionWritePayload,
    signal: AbortSignal,
    options: WriteStreamOptions
  ): Promise<WriteSubSectionOutcome> {
    const baseHeaders = await this.cloudSync.getRequestHeaders(true);
    const res = await fetch('/api/gemini/stream-subsection', {
      method: 'POST',
      headers: { ...baseHeaders, Accept: 'text/event-stream' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) throw await this.toHttpError(res);
    if (!(res.headers.get('content-type') || '').toLowerCase().includes('text/event-stream') || !res.body) {
      throw new Error('SSE_UNAVAILABLE');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '', latest = '', bibliography = '';
    let evidenceReport: Record<string, unknown> | undefined;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';

      for (const frame of frames) {
        const line = frame.split('\n').find((l) => l.startsWith('data:'));
        const raw = line ? line.slice(5).trim() : '';
        if (!raw || raw === '[DONE]') continue;
        let evt: Record<string, unknown>;
        try { evt = JSON.parse(raw) as Record<string, unknown>; } catch { continue; }

        const status = String(evt['status'] || '');
        if (status === 'started' && typeof evt['message'] === 'string') {
          options.onStatus?.(evt['message']);
        } else if (status === 'chunk' && typeof evt['markdown'] === 'string') {
          latest = evt['markdown'];
          const wc = Number(evt['wordCount']) || latest.trim().split(/\s+/).filter(Boolean).length;
          options.onStreamUpdate?.(latest, wc, String(evt['step'] || ''));
        } else if (status === 'completed') {
          const finalText = String(evt['text'] || evt['content'] || latest || '').trim();
          bibliography = typeof evt['bibliography'] === 'string' ? evt['bibliography'] : '';
          evidenceReport = evt['evidenceReport'] && typeof evt['evidenceReport'] === 'object'
            ? evt['evidenceReport'] as Record<string, unknown>
            : undefined;
          if (finalText) return { text: finalText, bibliography, evidenceReport, mode: 'stream' };
        } else if (status === 'error') {
          throw this.tagError(String(evt['error'] || 'هەڵە لە پەخشی نووسین.'), String(evt['code'] || 'STREAM_ERROR'), 503);
        }
      }
    }

    if (latest.trim()) return { text: latest.trim(), bibliography, evidenceReport, mode: 'stream' };
    throw new Error('SSE_EMPTY_RESPONSE');
  }

  private async writeViaServer(payload: SubSectionWritePayload, signal: AbortSignal): Promise<WriteSubSectionOutcome> {
    const headers = await this.cloudSync.getRequestHeaders(true);
    const res = await fetch('/api/gemini/write-subsection', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) throw await this.toHttpError(res);
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const text = String(data['text'] || data['content'] || '').trim();
    if (!text) throw new Error('سێرڤەر دەقی بەتاڵی گەڕاندەوە.');
    return {
      text,
      bibliography: typeof data['bibliography'] === 'string' ? data['bibliography'] : '',
      evidenceReport: data['evidenceReport'] && typeof data['evidenceReport'] === 'object'
        ? data['evidenceReport'] as Record<string, unknown>
        : undefined,
      mode: 'write'
    };
  }

  private async toHttpError(res: Response): Promise<TaggedError> {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const msg = typeof data['error'] === 'string' ? data['error'] : `HTTP ${res.status}`;
    return this.tagError(msg, typeof data['code'] === 'string' ? data['code'] : undefined, res.status);
  }

  private tagError(message: string, code?: string, status?: number): TaggedError {
    return Object.assign(new Error(message), { code, status });
  }

  private isQuotaExceeded(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as TaggedError;
    return e.status === 429 || e.code === 'DAILY_WORD_QUOTA_EXCEEDED';
  }

  private isKeyUnavailable(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false;
    const e = err as TaggedError;
    return (!!e.code && KEY_MISSING_CODES.has(e.code)) || e.status === 503 || e.status === 502 || e.status === 504 || e.name === 'TypeError';
  }

  private isAbort(err: unknown, signal: AbortSignal): boolean {
    return signal.aborted || (err instanceof Error && err.name === 'AbortError');
  }
}
