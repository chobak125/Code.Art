/**
 * Canonical error taxonomy for CodeArt.
 *
 * Every transport (API, Web Codex, Desktop Codex) and every auxiliary route
 * (plan, clarify, suggestions, MCP, models) must report failures with the same
 * vocabulary. Before this module the same condition produced a bare
 * `{ error: '...' }` body in one route, a `NO_CLARIFICATION` sentinel in another
 * and a full `ApiErrorBody` in a third — the client could not tell "the model
 * failed" from "nothing to clarify" from "you are rate limited".
 *
 * The taxonomy is intentionally transport-neutral and lives in `app/lib/common`
 * so both the server routes and the browser client can import it without
 * pulling server-only code into the bundle.
 */

/** Stable, machine-readable failure codes. */
export const CANONICAL_ERROR_CODES = [
  'invalid_request',
  'unauthorized',
  'forbidden',
  'missing_api_key',
  'rate_limited',
  'timeout',
  'aborted',
  'provider_unavailable',
  'capability_unavailable',
  'database_unavailable',
  'database_migration_failed',
  'verification_failed',
  'token_limit_exceeded',
  'upstream_error',
  'internal_error',
] as const;

export type CanonicalErrorCode = (typeof CANONICAL_ERROR_CODES)[number];

/**
 * The origin of a failure. These are the four auxiliary engines the product
 * exposes; every response body must carry one so the UI can attribute the
 * failure without guessing from the message text.
 */
export const CANONICAL_ERROR_SOURCES = ['api', 'codex-ai', 'llm-ai', 'codex-light', 'context-synthesizer'] as const;

export type CanonicalErrorSource = (typeof CANONICAL_ERROR_SOURCES)[number];

/**
 * What the client should do about a failure. The client uses this to pick the
 * right affordance instead of matching on message text.
 */
export const CANONICAL_ERROR_ACTIONS = ['retry', 'login', 'configure', 'wait', 'none'] as const;

export type CanonicalErrorAction = (typeof CANONICAL_ERROR_ACTIONS)[number];

export interface CanonicalErrorBody {
  ok: false;
  error: true;
  code: CanonicalErrorCode;
  source: CanonicalErrorSource;
  message: string;
  status: number;
  isRetryable: boolean;
  action: CanonicalErrorAction;
}

/** Default HTTP status for each code. Kept in one table so transports agree. */
export const CANONICAL_ERROR_STATUS: Record<CanonicalErrorCode, number> = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden: 403,
  missing_api_key: 401,
  rate_limited: 429,
  timeout: 408,
  aborted: 499,
  provider_unavailable: 503,
  capability_unavailable: 503,
  database_unavailable: 503,
  database_migration_failed: 503,
  verification_failed: 422,
  token_limit_exceeded: 400,
  upstream_error: 502,
  internal_error: 500,
};

const RETRYABLE_CODES = new Set<CanonicalErrorCode>([
  'rate_limited',
  'timeout',
  'provider_unavailable',
  'upstream_error',
  'internal_error',
]);

/**
 * The action the client should take. Derived from the code so the mapping can
 * never drift between two transports.
 */
export function canonicalErrorAction(code: CanonicalErrorCode): CanonicalErrorAction {
  switch (code) {
    case 'rate_limited':
    case 'timeout':
    case 'provider_unavailable':
    case 'upstream_error':
      return 'wait';
    case 'unauthorized':
      /*
       * The caller is not signed in — the client must offer "sign in", not
       * "configure a key".
       */
      return 'login';
    case 'missing_api_key':
      /* The caller is signed in, but the provider credential is missing. */
      return 'configure';
    case 'capability_unavailable':
    case 'database_unavailable':
    case 'database_migration_failed':
    case 'verification_failed':
      return 'retry';
    case 'aborted':
    case 'forbidden':
    case 'invalid_request':
    case 'token_limit_exceeded':
      return 'none';
    default:
      return 'retry';
  }
}

export function isRetryableCanonicalError(code: CanonicalErrorCode): boolean {
  return RETRYABLE_CODES.has(code);
}

export interface CanonicalErrorInput {
  code: CanonicalErrorCode;
  message: string;
  source?: CanonicalErrorSource;
  status?: number;
  isRetryable?: boolean;
  action?: CanonicalErrorAction;
}

/** Builds the canonical error body for a failure. */
export function buildCanonicalError(input: CanonicalErrorInput): CanonicalErrorBody {
  const status = input.status ?? CANONICAL_ERROR_STATUS[input.code] ?? 500;

  return {
    ok: false,
    error: true,
    code: input.code,
    source: input.source ?? 'api',
    message: input.message,
    status,
    isRetryable: input.isRetryable ?? isRetryableCanonicalError(input.code),
    action: input.action ?? canonicalErrorAction(input.code),
  };
}

/**
 * Serializes the canonical error body as a JSON response with its status.
 *
 * The response is built with `new Response(...)` rather than
 * `Response.json(...)` on purpose: `Response.json` produces a response whose
 * headers are *immutable*, and the rate-limit path needs to add `Retry-After`
 * and `X-RateLimit-Reset` to the same response afterwards. On an immutable
 * response that `headers.set` throws and the caller loses the headers.
 */
export function canonicalErrorResponse(input: CanonicalErrorInput): Response {
  const body = buildCanonicalError(input);

  return new Response(JSON.stringify(body), {
    status: body.status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Normalizes an unknown thrown value into the taxonomy.
 *
 * Provider SDKs phrase the same condition differently ("abort", "timeout",
 * "401"). The mapping is intentionally narrow: it recognises the conditions
 * the product must distinguish (timeout, abort, rate limit, missing
 * credential) and falls back to `upstream_error` for everything else.
 */
export function classifyError(error: unknown): { code: CanonicalErrorCode; message: string } {
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'RequestAbortedError') {
      return { code: 'aborted', message: 'درخواست توسط کاربر لغو شد.' };
    }

    if (error.name === 'TimeoutError') {
      return { code: 'timeout', message: 'پاسخ‌گویی سرویس بیش از حد طول کشید.' };
    }

    const text = `${error.message} ${error.cause instanceof Error ? error.cause.message : ''}`.toLowerCase();

    if (/\b(abort(ed)?|cancell?ed)\b/.test(text) && !/timeout/.test(text)) {
      return { code: 'aborted', message: 'درخواست توسط کاربر لغو شد.' };
    }

    if (/timeout|timed out|etimedout/.test(text)) {
      return { code: 'timeout', message: 'پاسخ‌گویی سرویس بیش از حد طول کشید.' };
    }

    if (/rate.?limit|too many requests|\b429\b/.test(text)) {
      return { code: 'rate_limited', message: 'سقف تعداد درخواست سرویس تکمیل شده است.' };
    }

    if (/api key|unauthorized|authentication|invalid.*key/.test(text)) {
      return { code: 'missing_api_key', message: 'کلید API معتبر نیست یا تنظیم نشده است.' };
    }
  }

  return { code: 'upstream_error', message: 'ارتباط با سرویس ارائه‌دهنده با خطا مواجه شد.' };
}
