export interface RetryOptions {
  /** Maximum number of retry attempts after the initial try (default: 2 -> 3 total tries). */
  retries?: number;

  /** Initial backoff delay in milliseconds (default: 500ms). */
  baseDelayMs?: number;

  /** Maximum backoff cap in milliseconds (default: 4000ms). */
  maxDelayMs?: number;

  /** Optional AbortSignal to cancel waiting between retries. */
  signal?: AbortSignal;

  /** Custom predicate to decide whether an error is retryable. */
  shouldRetry?: (error: unknown, attempt: number) => boolean;
}

const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

export function isTransientError(error: unknown): boolean {
  if (!error) {
    return false;
  }

  if (error instanceof DOMException && error.name === 'AbortError') {
    return false;
  }

  const msg = error instanceof Error ? error.message : String(error);

  if (/abort|cancel|401|403|unauthorized|forbidden|invalid api key/i.test(msg)) {
    return false;
  }

  return /network|fetch|econnreset|etimedout|timeout|socket|eai_again|502|503|504|429|rate limit|temporar/i.test(msg);
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function withRetry<T>(operation: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const retries = Math.max(0, options.retries ?? 2);
  const baseDelayMs = options.baseDelayMs ?? 500;
  const maxDelayMs = options.maxDelayMs ?? 4_000;
  const shouldRetry = options.shouldRetry ?? isTransientError;

  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;

      if (attempt >= retries || options.signal?.aborted || !shouldRetry(error, attempt)) {
        throw error;
      }

      const jitter = Math.floor(Math.random() * 180);
      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt + jitter);
      await sleepWithAbort(delay, options.signal);
    }
  }

  throw lastError;
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  options: Omit<RetryOptions, 'signal'> = {},
): Promise<Response> {
  const retries = Math.max(0, options.retries ?? 2);
  const baseDelayMs = options.baseDelayMs ?? 450;
  const maxDelayMs = options.maxDelayMs ?? 3_500;
  const signal = init?.signal ?? undefined;

  let lastResponse: Response | undefined;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(input, init);
      lastResponse = response;

      if (!RETRYABLE_HTTP_STATUSES.has(response.status) || attempt >= retries || signal?.aborted) {
        return response;
      }
    } catch (error) {
      lastError = error;

      if (attempt >= retries || signal?.aborted || !isTransientError(error)) {
        throw error;
      }
    }

    const jitter = Math.floor(Math.random() * 160);
    const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt + jitter);
    await sleepWithAbort(delay, signal);
  }

  if (lastResponse) {
    return lastResponse;
  }

  throw lastError;
}
