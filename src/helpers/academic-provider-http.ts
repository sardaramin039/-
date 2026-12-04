export type AcademicProviderName = 'Crossref' | 'OpenLibrary' | 'NCBI PubMed' | 'Europe PMC' | 'OpenAlex';

export type AcademicProviderErrorCode =
  | 'INVALID_IDENTIFIER'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'ACCESS_DENIED'
  | 'INVALID_REQUEST'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'UPSTREAM_ERROR'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'RESPONSE_TOO_LARGE';

export class AcademicProviderError extends Error {
  constructor(
    public readonly provider: AcademicProviderName,
    public readonly code: AcademicProviderErrorCode,
    message: string,
    public readonly options: {
      status?: number;
      attempts: number;
      retryable: boolean;
    }
  ) {
    super(message);
    this.name = 'AcademicProviderError';
  }

  get status(): number | undefined {
    return this.options.status;
  }

  get attempts(): number {
    return this.options.attempts;
  }

  get retryable(): boolean {
    return this.options.retryable;
  }
}

export interface ProviderJsonRequestOptions {
  timeoutMs?: number;
  maxRetries?: number;
  maxResponseBytes?: number;
  headers?: HeadersInit;
  fetcher?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
}

const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

function errorCodeForStatus(status: number): AcademicProviderErrorCode {
  if (status === 404 || status === 410) return 'NOT_FOUND';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 401 || status === 403) return 'ACCESS_DENIED';
  if (status === 400 || status === 422) return 'INVALID_REQUEST';
  if (status >= 500) return 'UPSTREAM_ERROR';
  return 'HTTP_ERROR';
}

function retryDelay(response: Response | undefined, attempt: number): number {
  const retryAfter = response?.headers.get('retry-after')?.trim();
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const requested = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(requested) && requested > 0) {
      return Math.min(1000, Math.round(requested));
    }
  }
  return Math.min(500, 150 * attempt);
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: string; message?: string };
  return candidate.name === 'TimeoutError' ||
    candidate.name === 'AbortError' ||
    /timed? ?out|timeout|aborted/iu.test(candidate.message || '');
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    throw new AcademicProviderError(
      'Crossref',
      'INVALID_RESPONSE',
      'Provider returned an empty response body.',
      { status: response.status, attempts: 1, retryable: false }
    );
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (!result.value) continue;
      totalBytes += result.value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error('PROVIDER_RESPONSE_TOO_LARGE');
      }
      chunks.push(result.value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

/** Bounded JSON transport shared by academic provider adapters. */
export async function requestProviderJson<T>(
  provider: AcademicProviderName,
  url: string,
  options: ProviderJsonRequestOptions = {}
): Promise<T> {
  const timeoutMs = Math.max(250, Math.min(15000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
  const maxRetries = Math.max(0, Math.min(2, Math.floor(options.maxRetries ?? 1)));
  const maxResponseBytes = Math.max(
    1,
    Math.min(5 * 1024 * 1024, options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES)
  );
  const fetcher = options.fetcher || globalThis.fetch;
  const sleep = options.sleep || ((milliseconds: number) =>
    new Promise<void>(resolve => setTimeout(resolve, milliseconds)));

  if (typeof fetcher !== 'function') {
    throw new AcademicProviderError(provider, 'NETWORK_ERROR', provider + ' transport is unavailable.', {
      attempts: 0,
      retryable: false
    });
  }

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    let response: Response | undefined;
    try {
      response = await fetcher(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mam-Professor-Academic-Platform/1.0',
          ...Object.fromEntries(new Headers(options.headers).entries())
        },
        signal: AbortSignal.timeout(timeoutMs)
      });

      if (!response.ok) {
        const retryable = RETRYABLE_HTTP_STATUSES.has(response.status);
        const error = new AcademicProviderError(
          provider,
          errorCodeForStatus(response.status),
          provider + ' returned HTTP ' + response.status + '.',
          { status: response.status, attempts: attempt, retryable }
        );
        if (!retryable || attempt > maxRetries) throw error;
        await response.body?.cancel().catch(() => undefined);
        await sleep(retryDelay(response, attempt));
        continue;
      }

      const contentType = response.headers.get('content-type') || '';
      if (!/(?:application|text)\/(?:[a-z0-9.+-]+\+)?json(?:;|$)/iu.test(contentType.trim())) {
        await response.body?.cancel().catch(() => undefined);
        throw new AcademicProviderError(
          provider,
          'INVALID_RESPONSE',
          provider + ' returned a non-JSON response.',
          { status: response.status, attempts: attempt, retryable: false }
        );
      }

      const declaredLength = Number(response.headers.get('content-length') || 0);
      if (declaredLength > maxResponseBytes) {
        await response.body?.cancel().catch(() => undefined);
        throw new AcademicProviderError(
          provider,
          'RESPONSE_TOO_LARGE',
          provider + ' response exceeded the configured size limit.',
          { status: response.status, attempts: attempt, retryable: false }
        );
      }

      let body: string;
      try {
        body = await readBoundedBody(response, maxResponseBytes);
      } catch (error) {
        if (error instanceof AcademicProviderError) throw error;
        if (error instanceof Error && error.message === 'PROVIDER_RESPONSE_TOO_LARGE') {
          throw new AcademicProviderError(
            provider,
            'RESPONSE_TOO_LARGE',
            provider + ' response exceeded the configured size limit.',
            { status: response.status, attempts: attempt, retryable: false }
          );
        }
        throw error;
      }

      try {
        return JSON.parse(body) as T;
      } catch {
        throw new AcademicProviderError(
          provider,
          'INVALID_RESPONSE',
          provider + ' returned malformed JSON.',
          { status: response.status, attempts: attempt, retryable: false }
        );
      }
    } catch (error) {
      if (error instanceof AcademicProviderError) {
        if (!error.retryable || attempt > maxRetries) throw error;
        await sleep(retryDelay(response, attempt));
        continue;
      }

      const timedOut = isTimeoutError(error);
      const code: AcademicProviderErrorCode = timedOut ? 'TIMEOUT' : 'NETWORK_ERROR';
      if (attempt > maxRetries) {
        throw new AcademicProviderError(
          provider,
          code,
          provider + ' request failed: ' + (timedOut ? 'timeout' : 'network error') + '.',
          { attempts: attempt, retryable: true }
        );
      }
      await sleep(Math.min(500, 150 * attempt));
    }
  }

  throw new AcademicProviderError(
    provider,
    'NETWORK_ERROR',
    provider + ' request did not complete.',
    { attempts: maxRetries + 1, retryable: false }
  );
}
