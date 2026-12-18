import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkIpRateLimit,
  checkScopedRateLimit,
  getTrustedClientIP,
  rateLimitResponse,
  resetRateLimitStore,
} from '~/lib/.server/api/rate-limit';
import {
  CANONICAL_ERROR_CODES,
  CANONICAL_ERROR_SOURCES,
  buildCanonicalError,
  canonicalErrorAction,
  canonicalErrorResponse,
  classifyError,
  isRetryableCanonicalError,
} from '~/lib/common/canonical-error';

/**
 * Phase 11 — canonical error taxonomy and canonical rate limiting.
 */

describe('canonical error taxonomy', () => {
  it('exposes a stable, closed set of error codes', () => {
    expect(CANONICAL_ERROR_CODES).toContain('rate_limited');
    expect(CANONICAL_ERROR_CODES).toContain('timeout');
    expect(CANONICAL_ERROR_CODES).toContain('aborted');
    expect(CANONICAL_ERROR_CODES).toContain('missing_api_key');
    expect(CANONICAL_ERROR_CODES).toContain('database_unavailable');
    expect(CANONICAL_ERROR_CODES).toContain('verification_failed');
  });

  it('exposes the canonical auxiliary engine sources', () => {
    for (const source of ['codex-ai', 'llm-ai', 'codex-light', 'context-synthesizer']) {
      expect(CANONICAL_ERROR_SOURCES).toContain(source);
    }
  });

  it('gives every code a defined, semantically correct HTTP status', () => {
    const expected: Record<string, number> = {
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

    for (const code of CANONICAL_ERROR_CODES) {
      expect(buildCanonicalError({ code, message: 'x' }).status, code).toBe(expected[code]);
    }
  });

  it('gives the client distinguishable statuses for the conditions it must act on differently', () => {
    const statusOf = (code: (typeof CANONICAL_ERROR_CODES)[number]) =>
      buildCanonicalError({ code, message: 'x' }).status;

    // The client must be able to tell these apart without parsing prose.
    expect(statusOf('rate_limited')).not.toBe(statusOf('timeout'));
    expect(statusOf('timeout')).not.toBe(statusOf('aborted'));
    expect(statusOf('database_unavailable')).not.toBe(statusOf('verification_failed'));
  });

  it('tells a missing credential apart from an unauthenticated caller by code', () => {
    expect(buildCanonicalError({ code: 'missing_api_key', message: 'x' }).code).not.toBe(
      buildCanonicalError({ code: 'unauthorized', message: 'x' }).code,
    );

    // Both are 401, but the client acts on the code, not the status.
    expect(buildCanonicalError({ code: 'missing_api_key', message: 'x' }).action).toBe('configure');
    expect(buildCanonicalError({ code: 'unauthorized', message: 'x' }).action).toBe('login');
  });

  it('derives the client action from the code rather than the message', () => {
    expect(canonicalErrorAction('rate_limited')).toBe('wait');
    expect(canonicalErrorAction('timeout')).toBe('wait');
    expect(canonicalErrorAction('unauthorized')).toBe('login');
    expect(canonicalErrorAction('missing_api_key')).toBe('configure');
    expect(canonicalErrorAction('database_unavailable')).toBe('retry');
    expect(canonicalErrorAction('aborted')).toBe('none');
  });

  it('marks only transient failures as retryable', () => {
    expect(isRetryableCanonicalError('rate_limited')).toBe(true);
    expect(isRetryableCanonicalError('timeout')).toBe(true);
    expect(isRetryableCanonicalError('provider_unavailable')).toBe(true);
    expect(isRetryableCanonicalError('unauthorized')).toBe(false);
    expect(isRetryableCanonicalError('invalid_request')).toBe(false);
  });

  it('produces the same body shape for every transport', () => {
    const body = buildCanonicalError({ code: 'timeout', message: 'too slow', source: 'codex-ai' });

    expect(body).toEqual({
      ok: false,
      error: true,
      code: 'timeout',
      source: 'codex-ai',
      message: 'too slow',
      status: 408,
      isRetryable: true,
      action: 'wait',
    });
  });

  it('serializes the canonical envelope with the matching status', async () => {
    const response = canonicalErrorResponse({ code: 'rate_limited', message: 'slow down' });

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: true,
      code: 'rate_limited',
      action: 'wait',
      isRetryable: true,
    });
  });

  it('distinguishes a timeout from an abort', () => {
    const timeout = classifyError(Object.assign(new Error('boom'), { name: 'TimeoutError' }));
    const abort = classifyError(Object.assign(new Error('boom'), { name: 'AbortError' }));

    expect(timeout.code).toBe('timeout');
    expect(abort.code).toBe('aborted');
  });

  it('classifies a provider rate limit and a missing credential', () => {
    expect(classifyError(new Error('429 Too Many Requests')).code).toBe('rate_limited');
    expect(classifyError(new Error('Incorrect API key provided')).code).toBe('missing_api_key');
  });

  it('falls back to an upstream error for an unknown failure', () => {
    expect(classifyError(new Error('something odd')).code).toBe('upstream_error');
  });

  it('never forwards the provider message in the classification result', () => {
    const classified = classifyError(new Error('failed to fetch https://api.example.com/v1?key=sk-secret'));

    expect(classified.message).not.toContain('sk-secret');
  });
});

describe('canonical rate limiting', () => {
  beforeEach(() => {
    resetRateLimitStore();
  });

  it('refuses to identify a caller without a trusted address', () => {
    const request = new Request('https://example.com/api/chat', {
      headers: { 'x-forwarded-for': '203.0.113.9' },
    });

    expect(checkIpRateLimit(request, '/api/chat')).toEqual({ allowed: false, unavailable: true });
  });

  it('never trusts a caller-supplied forwarding header', () => {
    const request = new Request('https://example.com/api/chat', {
      headers: { 'x-forwarded-for': '203.0.113.9', 'x-real-ip': '203.0.113.9' },
    });

    expect(getTrustedClientIP(request)).toBeUndefined();
  });

  /*
   * `react-router dev` passes the request handler no load context, so the
   * address can only come from the served host. Without this exemption every
   * wrapped API route answered 503 on a developer machine.
   */
  describe('local runtime address', () => {
    const nodeEnv = process.env.NODE_ENV;

    afterEach(() => {
      if (nodeEnv === undefined) {
        delete process.env.NODE_ENV;
        return;
      }

      process.env.NODE_ENV = nodeEnv;
    });

    it('identifies a loopback caller when the dev server reports no address', () => {
      process.env.NODE_ENV = 'development';

      expect(getTrustedClientIP(new Request('http://localhost:5173/api/clarify'))).toBe('127.0.0.1');
      expect(getTrustedClientIP(new Request('http://[::1]:5173/api/clarify'))).toBe('::1');
      expect(getTrustedClientIP(new Request('http://192.168.1.20:5173/api/clarify'))).toBe('192.168.1.20');
      expect(checkIpRateLimit(new Request('http://localhost:5173/api/chat'), '/api/chat').allowed).toBe(true);
    });

    it('does not treat a public host name as local just because the process is a dev one', () => {
      process.env.NODE_ENV = 'development';

      expect(getTrustedClientIP(new Request('https://codeart.example.com/api/chat'))).toBeUndefined();
    });

    it('keeps failing closed in production when no proxy address is configured', () => {
      process.env.NODE_ENV = 'production';

      expect(getTrustedClientIP(new Request('http://localhost:5173/api/clarify'))).toBeUndefined();
      expect(checkIpRateLimit(new Request('http://localhost:5173/api/chat'), '/api/chat')).toEqual({
        allowed: false,
        unavailable: true,
      });
    });
  });

  it('enforces the IP budget per endpoint', () => {
    const request = new Request('https://example.com/api/llmcall');
    const context = { clientAddress: '10.0.0.7' };

    for (let index = 0; index < 30; index++) {
      expect(checkIpRateLimit(request, '/api/llmcall', context).allowed).toBe(true);
    }

    const blocked = checkIpRateLimit(request, '/api/llmcall', context);

    expect(blocked.allowed).toBe(false);
    expect(blocked.dimension).toBe('ip');
  });

  it('enforces the owner budget independently of the IP budget', () => {
    // The Plan route used to opt out of rate limiting entirely.
    for (let index = 0; index < 20; index++) {
      expect(checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-a' }).allowed).toBe(true);
    }

    const blocked = checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-a' });

    expect(blocked.allowed).toBe(false);
    expect(blocked.dimension).toBe('owner');
  });

  it('does not let one owner exhaust another owner budget', () => {
    for (let index = 0; index < 10; index++) {
      checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-a', model: 'gpt-5.5' });
    }

    expect(checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-b', model: 'gpt-5.5' }).allowed).toBe(true);
  });

  it('enforces a separate budget per model', () => {
    for (let index = 0; index < 10; index++) {
      checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-a', model: 'gpt-5.5' });
    }

    expect(checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-a', model: 'gpt-5.4' }).allowed).toBe(true);
  });

  it('scopes the model budget by owner so one owner cannot starve another', () => {
    for (let index = 0; index < 10; index++) {
      checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-model-a', model: 'gpt-5.5' });
    }

    // owner-model-a has exhausted the model budget for `gpt-5.5`.
    expect(checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-model-a', model: 'gpt-5.5' }).allowed).toBe(
      false,
    );

    // A different owner is unaffected.
    expect(checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-model-b', model: 'gpt-5.5' }).allowed).toBe(
      true,
    );
  });

  it('enforces a separate budget per run', () => {
    for (let index = 0; index < 20; index++) {
      checkScopedRateLimit({ endpoint: '/api/chat', ownerKey: 'owner-a', runId: 'run-1' });
    }

    const blocked = checkScopedRateLimit({ endpoint: '/api/chat', ownerKey: 'owner-a', runId: 'run-1' });

    expect(blocked.allowed).toBe(false);
    expect(blocked.dimension).toBe('run');
  });

  it('returns the canonical rate-limit envelope with the retry headers', async () => {
    const decision = checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-c' });

    expect(decision.allowed).toBe(true);

    for (let index = 0; index < 20; index++) {
      checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-c' });
    }

    const blocked = checkScopedRateLimit({ endpoint: '/api/plan', ownerKey: 'owner-c' });
    const response = rateLimitResponse(blocked);

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBeTruthy();
    expect(response.headers.get('X-RateLimit-Reset')).toBeTruthy();

    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      code: 'rate_limited',
      action: 'wait',
      isRetryable: true,
    });
  });
});
