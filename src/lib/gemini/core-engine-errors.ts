export interface GeminiErrorDiagnosis {
  isQuotaOrAuthError: boolean;
  isEmptyOrThinkingError: boolean;
  errorStatus: number;
  errorMessage: string;
}

export function diagnoseGeminiStreamError(err: unknown): GeminiErrorDiagnosis {
  const errorMessage = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const errorStatus = Number(
    (err as { status?: number; statusCode?: number; code?: number })?.status ??
    (err as { statusCode?: number })?.statusCode ??
    (err as { code?: number })?.code
  );
  const emptyResponse = errorMessage.includes('empty stream output');
  const isEmptyOrThinkingError = emptyResponse || errorMessage.includes('thinking');
  const isQuotaOrAuthError =
    errorStatus === 429 ||
    errorStatus === 403 ||
    errorStatus === 503 ||
    errorStatus === 400 ||
    errorStatus === 401 ||
    emptyResponse ||
    errorMessage.includes('429') ||
    errorMessage.includes('403') ||
    errorMessage.includes('503') ||
    errorMessage.includes('api key not valid') ||
    errorMessage.includes('invalid api key') ||
    errorMessage.includes('permission_denied') ||
    errorMessage.includes('quota') ||
    errorMessage.includes('resource_exhausted');

  return { isQuotaOrAuthError, isEmptyOrThinkingError, errorStatus, errorMessage };
}
