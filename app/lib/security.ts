import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { checkIpRateLimit, getTrustedClientIP, rateLimitResponse } from '~/lib/.server/api/rate-limit';
import { canonicalErrorResponse } from '~/lib/common/canonical-error';

/**
 * IP-only rate limit check.
 *
 * The canonical limiter lives in `~/lib/.server/api/rate-limit` and also
 * evaluates owner/model/run budgets. This wrapper runs before the route body
 * is parsed, so only the client address is known at this point; the routes
 * that know the owner, model and run id call `checkScopedRateLimit`
 * themselves.
 */
export function checkRateLimit(
  request: Request,
  endpoint: string,
  context?: unknown,
): { allowed: boolean; resetTime?: number; unavailable?: boolean } {
  const decision = checkIpRateLimit(request, endpoint, context);

  return {
    allowed: decision.allowed,
    resetTime: decision.resetTime,
    unavailable: decision.unavailable,
  };
}

export { getTrustedClientIP };

/**
 * Applies the standard security headers to an already-built response.
 *
 * Used for the responses this module generates itself (rate limit, auth
 * rejection) so they carry exactly the same headers as a route response.
 */
function withSecurityHeaders(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  applySecurityHeaders(headers, request);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * Security headers middleware
 */
const CORS_METHODS = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS';
const CORS_HEADERS = 'Content-Type, Authorization, X-Requested-With, X-CodeArt-Client';

export function createSecurityHeaders(request?: Request) {
  const allowedOrigin = request ? getAllowedOrigin(request) : undefined;

  return {
    // Prevent clickjacking
    'X-Frame-Options': 'DENY',

    // Prevent MIME type sniffing
    'X-Content-Type-Options': 'nosniff',

    // Enable XSS protection
    'X-XSS-Protection': '1; mode=block',

    // Content Security Policy - restrict to same origin and trusted sources
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'", // Allow inline scripts for React
      "style-src 'self' 'unsafe-inline'", // Allow inline styles
      "img-src 'self' data: https: blob:", // Allow images from same origin, data URLs, and HTTPS
      "font-src 'self' data:", // Allow fonts from same origin and data URLs
      "connect-src 'self' https://api.github.com https://api.netlify.com", // Allow connections to GitHub and Netlify APIs
      "frame-src 'none'", // Prevent iframe embedding
      "object-src 'none'", // Prevent object embedding
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),

    // Referrer Policy
    'Referrer-Policy': 'strict-origin-when-cross-origin',

    // Permissions Policy (formerly Feature Policy)
    'Permissions-Policy': ['camera=()', 'microphone=()', 'geolocation=()', 'payment=()'].join(', '),

    ...(request?.headers.has('origin') ? { Vary: 'Origin' } : {}),
    ...(allowedOrigin
      ? {
          'Access-Control-Allow-Origin': allowedOrigin,
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': CORS_METHODS,
          'Access-Control-Allow-Headers': CORS_HEADERS,
          'Access-Control-Expose-Headers': 'Retry-After, X-RateLimit-Reset',
          'Access-Control-Max-Age': '600',
        }
      : {}),

    // HSTS (HTTP Strict Transport Security) - only in production
    ...(process.env.NODE_ENV === 'production'
      ? {
          'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
        }
      : {}),
  };
}

function getAllowedOrigin(request: Request): string | undefined {
  const originHeader = request.headers.get('origin');

  if (!originHeader || originHeader === 'null') {
    return undefined;
  }

  let origin: string;

  try {
    origin = new URL(originHeader).origin;
  } catch {
    return undefined;
  }

  try {
    if (origin === new URL(request.url).origin) {
      return origin;
    }
  } catch {
    /* ignore malformed request URL */
  }

  // Allow Electron desktop clients or local loopback origins in development/desktop mode
  const isElectronClient = request.headers.get('x-codeart-client')?.toLowerCase() === 'electron';

  if (
    (isElectronClient || process.env.NODE_ENV === 'development') &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)
  ) {
    return origin;
  }

  const configuredOrigins = [
    process.env.VITE_PUBLIC_APP_URL,
    ...(process.env.ALLOW_CORS_ORIGINS?.split(',').map((s) => s.trim()) ?? []),
  ];

  const allowedOrigins = configuredOrigins.flatMap((value) => {
    if (!value) {
      return [];
    }

    try {
      return [new URL(value).origin];
    } catch {
      return [];
    }
  });

  return allowedOrigins.includes(origin) ? origin : undefined;
}

function applySecurityHeaders(headers: Headers, request: Request) {
  Object.entries(createSecurityHeaders(request)).forEach(([name, value]) => {
    if (name.toLowerCase() !== 'vary') {
      headers.set(name, value);
      return;
    }

    const currentVary = headers.get('Vary');

    if (!currentVary) {
      headers.set('Vary', value);
      return;
    }

    const varyValues = currentVary.split(',').map((item) => item.trim().toLowerCase());

    if (!varyValues.includes('*') && !varyValues.includes(value.toLowerCase())) {
      headers.append('Vary', value);
    }
  });
}

/**
 * Validate API key format (basic validation)
 */
export function validateApiKeyFormat(apiKey: string, provider: string): boolean {
  if (!apiKey || typeof apiKey !== 'string') {
    return false;
  }

  // Basic length checks for different providers
  const minLengths: Record<string, number> = {
    anthropic: 50,
    openai: 50,
    groq: 50,
    google: 30,
    github: 30,
    netlify: 30,
  };

  const minLength = minLengths[provider.toLowerCase()] || 20;

  return apiKey.length >= minLength && !apiKey.includes('your_') && !apiKey.includes('here');
}

/**
 * Sanitize error messages to prevent information leakage
 */
export function sanitizeErrorMessage(error: unknown, isDevelopment = false): string {
  if (isDevelopment) {
    // In development, show full error details
    return error instanceof Error ? error.message : String(error);
  }

  // In production, show generic messages to prevent information leakage
  if (error instanceof Error) {
    // Check for sensitive information in error messages
    if (error.message.includes('API key') || error.message.includes('token') || error.message.includes('secret')) {
      return 'Authentication failed';
    }

    if (error.message.includes('rate limit') || error.message.includes('429')) {
      return 'Rate limit exceeded. Please try again later.';
    }
  }

  return 'An unexpected error occurred';
}

/**
 * Security wrapper for API routes.
 *
 * Phase 11 makes `requireAuth` a real gate instead of an inert option. Before
 * this change the option existed on the type but was never read anywhere, so a
 * route could declare `requireAuth: true` and remain completely open. The
 * wrapper now resolves the session itself and rejects anonymous callers with
 * the canonical 401 envelope.
 */
export function withSecurity<T extends (args: ActionFunctionArgs | LoaderFunctionArgs) => Promise<Response>>(
  handler: T,
  options: {
    requireAuth?: boolean;
    rateLimit?: boolean;
    allowedMethods?: string[];
  } = {},
) {
  return async (args: ActionFunctionArgs | LoaderFunctionArgs): Promise<Response> => {
    const { request } = args;
    const url = new URL(request.url);
    const endpoint = url.pathname;

    if (request.method === 'OPTIONS') {
      const headers = createSecurityHeaders(request);
      const requestedMethod = request.headers.get('access-control-request-method');
      const origin = request.headers.get('origin');

      const allowed =
        !origin ||
        (Boolean(headers['Access-Control-Allow-Origin']) &&
          (!requestedMethod || CORS_METHODS.split(', ').includes(requestedMethod)));

      return new Response(null, { status: allowed ? 204 : 403, headers });
    }

    if (request.headers.has('origin') && !getAllowedOrigin(request)) {
      return new Response('Origin not allowed', {
        status: 403,
        headers: createSecurityHeaders(request),
      });
    }

    // Check allowed methods
    if (options.allowedMethods && !options.allowedMethods.includes(request.method)) {
      return new Response('Method not allowed', {
        status: 405,
        headers: createSecurityHeaders(request),
      });
    }

    // Apply rate limiting
    if (options.rateLimit !== false) {
      const rateLimitResult = checkIpRateLimit(request, endpoint, args.context);

      if (rateLimitResult.unavailable) {
        return withSecurityHeaders(
          canonicalErrorResponse({
            code: 'provider_unavailable',
            message: 'محدودسازی نرخ درخواست به پیکربندی آدرس شبکه نیاز دارد.',
            action: 'retry',
          }),
          request,
        );
      }

      if (!rateLimitResult.allowed) {
        return withSecurityHeaders(rateLimitResponse(rateLimitResult), request);
      }
    }

    /*
     * `requireAuth` is enforced here, not merely accepted. A route that
     * declares it must reject anonymous callers before the handler runs.
     *
     * The session module is imported lazily: it pulls in the database client,
     * and the security wrapper is also used by routes that never touch auth.
     */
    if (options.requireAuth === true) {
      const env = (args.context as { cloudflare?: { env?: unknown } } | undefined)?.cloudflare?.env;

      const { getSessionFromRequest } = await import('~/lib/.server/auth/session');

      const session = await getSessionFromRequest(request, env as never);

      if (!session) {
        return withSecurityHeaders(
          canonicalErrorResponse({
            code: 'unauthorized',
            message: 'برای دسترسی به این بخش ابتدا وارد حساب کاربری خود شوید.',
            action: 'login',
          }),
          request,
        );
      }
    }

    try {
      // Execute the handler
      const response = await handler(args);

      // Add security headers to response
      const responseHeaders = new Headers(response.headers);
      applySecurityHeaders(responseHeaders, request);

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    } catch (error) {
      /*
       * `throw new Response(...)` is React Router's control-flow idiom for
       * "stop here with this response". Several routes use it for 400s, and this
       * catch used to swallow every one of them into a 500 — the route's chosen
       * status was silently discarded.
       *
       * Checked FIRST, before the ApiError shape test. A Response also carries a
       * numeric `status` and an object `body`, so it matches that shape too, and
       * serializing its body would turn the response into a stream of `{}`.
       */
      if (error instanceof Response) {
        const responseHeaders = new Headers(error.headers);
        applySecurityHeaders(responseHeaders, request);

        return new Response(error.body, {
          status: error.status,
          statusText: error.statusText,
          headers: responseHeaders,
        });
      }

      /*
       * A route that rejected the request on purpose carries its own status,
       * retryability and message. Collapsing those into 500 is how a malformed
       * request ends up presented to the user as a server fault, and it is what
       * made the client fall back to its generic "Request Failed" alert.
       *
       * Checked structurally rather than by importing ApiError, so this module
       * stays dependency-free for the routes that use it as a rate limiter.
       */
      if (isTypedApiError(error)) {
        return new Response(JSON.stringify(error.body), {
          status: error.status,
          headers: {
            ...createSecurityHeaders(request),
            'Content-Type': 'application/json',
          },
        });
      }

      console.error('Security-wrapped handler error:', error);

      const errorMessage = sanitizeErrorMessage(error, process.env.NODE_ENV === 'development');

      return new Response(
        JSON.stringify({
          error: true,
          message: errorMessage,
        }),
        {
          status: 500,
          headers: {
            ...createSecurityHeaders(request),
            'Content-Type': 'application/json',
          },
        },
      );
    }
  };
}

/**
 * Structural check for an ApiError.
 *
 * Deliberately avoids importing the class: security.ts is imported by routes
 * that have no business pulling in the model-facing error module, and this keeps
 * the check cheap and cycle-free.
 *
 * Note this tests the *shape*, not `name`. Subclasses set their own name
 * (`ValidationError`, `PayloadTooLargeError`, `RequestTimeoutError`), so a
 * `name === 'ApiError'` test would reject exactly the errors carrying the most
 * precise status — the ones it exists to preserve. `body` + numeric `status` is
 * what actually distinguishes them, since a plain Error has neither.
 */
function isTypedApiError(error: unknown): error is { status: number; body: unknown } {
  return (
    typeof error === 'object' &&
    error !== null &&
    'body' in error &&
    'status' in error &&
    typeof (error as { status?: unknown }).status === 'number' &&
    typeof (error as { body?: unknown }).body === 'object' &&
    (error as { body?: unknown }).body !== null
  );
}
