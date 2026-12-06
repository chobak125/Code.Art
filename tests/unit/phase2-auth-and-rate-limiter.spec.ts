import { describe, expect, it } from 'vitest';
import { generateOpaqueToken, hashPassword, hashSessionToken, verifyPassword } from '~/lib/.server/auth/password';
import { resolvePlatformPolicy } from '~/lib/.server/auth/platform-policy';
import { extractSessionTokenFromRequest, type AuthSessionContext } from '~/lib/.server/auth/session';
import { SlidingWindowRateLimiter } from '~/lib/.server/security/rate-limiter';

describe('Phase 2 Auth Password, Session & Policy', () => {
  it('hashes and verifies passwords with unique random salts', () => {
    const hashA = hashPassword('SuperSecret123');
    const hashB = hashPassword('SuperSecret123');

    expect(hashA).not.toBe(hashB);
    expect(verifyPassword('SuperSecret123', hashA)).toBe(true);
    expect(verifyPassword('WrongPassword', hashA)).toBe(false);
    expect(() => hashPassword('123')).toThrow();
  });

  it('extracts Bearer token with precedence over session cookie', () => {
    const token = generateOpaqueToken(24);

    const req = new Request('http://localhost/api/auth/me', {
      headers: {
        Authorization: `Bearer ${token}`,
        Cookie: 'codeart_session=cookie-token',
      },
    });

    expect(extractSessionTokenFromRequest(req)).toEqual({ token, source: 'bearer' });

    const reqCookieOnly = new Request('http://localhost/api/auth/me', {
      headers: {
        Cookie: 'other=1; codeart_session=cookie%2Dtoken',
      },
    });

    expect(extractSessionTokenFromRequest(reqCookieOnly)).toEqual({
      token: 'cookie-token',
      source: 'cookie',
    });

    expect(hashSessionToken('abc', 'sec1')).not.toBe(hashSessionToken('abc', 'sec2'));
  });

  it('enforces Web BYOK restriction for regular users while allowing Admin and Desktop sessions', () => {
    const env = { DATABASE_URL: 'postgres://u:p@localhost:5432/db', CODEART_BILLING_MODE: 'credits' };

    const regularUserSession: AuthSessionContext = {
      sessionId: 's1',
      clientType: 'web',
      user: {
        id: 'u1',
        email: 'user@example.com',
        name: 'کاربر',
        role: 'user',
        creditBalance: 100,
        isActive: true,
        createdAt: new Date().toISOString(),
      },
    };

    const webUserPolicy = resolvePlatformPolicy(
      regularUserSession,
      new Request('http://localhost/api/chat', {
        headers: { 'X-CodeArt-Client': 'electron' },
      }),
      env,
    );

    expect(webUserPolicy.billingEnforced).toBe(true);
    expect(webUserPolicy.canUsePersonalApiKeys).toBe(true);
    expect(webUserPolicy.creditsExempt).toBe(false);

    const lockedWebPolicy = resolvePlatformPolicy(
      { ...regularUserSession, clientType: 'web' },
      new Request('http://localhost/api/chat'),
      { ...env, CODEART_ALLOW_WEB_BYOK: 'false' },
    );
    expect(lockedWebPolicy.canUsePersonalApiKeys).toBe(false);

    const spoofedUnauthReq = resolvePlatformPolicy(
      null,
      new Request('http://localhost/api/chat', {
        headers: { 'X-CodeArt-Client': 'electron' },
      }),
      env,
    );
    expect(spoofedUnauthReq.canUsePersonalApiKeys).toBe(false);

    const adminPolicy = resolvePlatformPolicy(
      { ...regularUserSession, user: { ...regularUserSession.user, role: 'admin' } },
      new Request('http://localhost/api/chat'),
      env,
    );
    expect(adminPolicy.isAdmin).toBe(true);
    expect(adminPolicy.canUsePersonalApiKeys).toBe(true);
    expect(adminPolicy.creditsExempt).toBe(true);

    const desktopSessionPolicy = resolvePlatformPolicy(
      { ...regularUserSession, clientType: 'desktop' },
      new Request('http://localhost/api/chat'),
      env,
    );
    expect(desktopSessionPolicy.canUsePersonalApiKeys).toBe(true);
  });

  it('rate limits requests inside sliding window and recovers after window expiry', () => {
    const limiter = new SlidingWindowRateLimiter();
    const rule = { windowMs: 60_000, maxRequests: 3 };

    expect(limiter.check('ip1', rule, 1000).allowed).toBe(true);
    expect(limiter.check('ip1', rule, 2000).allowed).toBe(true);
    expect(limiter.check('ip1', rule, 3000).allowed).toBe(true);

    const blocked = limiter.check('ip1', rule, 4000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    expect(limiter.check('ip2', rule, 4000).allowed).toBe(true);
    expect(limiter.check('ip1', rule, 62_000).allowed).toBe(true);
  });
});
