import { randomUUID } from 'node:crypto';
import { generateOpaqueToken, hashSessionToken } from './password';
import { toPublicUser } from './users';
import { ensureDatabaseReady, isDatabaseConfigured, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import type { ClientType, PublicUser, SessionRow, UserRow } from '~/lib/.server/db/types';

export const SESSION_COOKIE_NAME = 'codeart_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export interface AuthSessionContext {
  sessionId: string;
  clientType: ClientType;
  user: PublicUser;
}

function parseCookieMap(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const out: Record<string, string> = {};

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');

    if (idx === -1) {
      continue;
    }

    const name = part.slice(0, idx).trim();
    const rawValue = part.slice(idx + 1).trim();

    if (name) {
      try {
        out[name] = decodeURIComponent(rawValue);
      } catch {
        out[name] = rawValue;
      }
    }
  }

  return out;
}

export function extractSessionTokenFromRequest(request: Request): {
  token: string | null;
  source: 'bearer' | 'cookie' | null;
} {
  const authHeader = request.headers.get('authorization');

  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();

    if (bearer) {
      return { token: bearer, source: 'bearer' };
    }
  }

  const cookies = parseCookieMap(request.headers.get('cookie'));
  const cookieToken = cookies[SESSION_COOKIE_NAME];

  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }

  return { token: null, source: null };
}

export function buildSessionCookieHeader(token: string, request: Request, maxAgeSeconds = SESSION_TTL_SECONDS): string {
  const url = new URL(request.url);
  const isHttps = url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';

  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];

  if (isHttps) {
    parts.push('Secure');
  }

  return parts.join('; ');
}

export function buildClearSessionCookieHeader(request: Request): string {
  return buildSessionCookieHeader('', request, 0);
}

function getSessionSecret(env?: RuntimeEnv): string | undefined {
  return resolveEnvVar('SESSION_SECRET', env) ?? resolveEnvVar('CODEART_SESSION_SECRET', env);
}

export async function createSession(
  userId: string,
  clientType: ClientType = 'web',
  env?: RuntimeEnv,
): Promise<{ token: string; sessionId: string; expiresAt: Date }> {
  const db = await ensureDatabaseReady(env);
  const secret = getSessionSecret(env);
  const token = generateOpaqueToken(32);
  const tokenHash = hashSessionToken(token, secret);
  const sessionId = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await db.query(
    `INSERT INTO sessions (id, token_hash, user_id, client_type, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [sessionId, tokenHash, userId, clientType, expiresAt.toISOString()],
  );

  return { token, sessionId, expiresAt };
}

export async function getSessionFromRequest(request: Request, env?: RuntimeEnv): Promise<AuthSessionContext | null> {
  if (!isDatabaseConfigured(env)) {
    return null;
  }

  const { token } = extractSessionTokenFromRequest(request);

  if (!token) {
    return null;
  }

  const db = await ensureDatabaseReady(env);
  const secret = getSessionSecret(env);
  const tokenHash = hashSessionToken(token, secret);

  const result = await db.query<
    UserRow & { session_id: string; session_client_type: ClientType; session_expires_at: Date | string }
  >(
    `SELECT u.*, s.id AS session_id, s.client_type AS session_client_type, s.expires_at AS session_expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.expires_at > NOW()
       AND u.is_active = TRUE
     LIMIT 1`,
    [tokenHash],
  );

  const row = result.rows[0];

  if (!row) {
    return null;
  }

  void db.query(`UPDATE sessions SET last_seen_at = NOW() WHERE id = $1`, [row.session_id]).catch(() => undefined);

  return {
    sessionId: row.session_id,
    clientType: row.session_client_type,
    user: toPublicUser(row),
  };
}

export async function revokeSessionFromRequest(request: Request, env?: RuntimeEnv): Promise<void> {
  if (!isDatabaseConfigured(env)) {
    return;
  }

  const { token } = extractSessionTokenFromRequest(request);

  if (!token) {
    return;
  }

  const db = await ensureDatabaseReady(env);
  const secret = getSessionSecret(env);
  const tokenHash = hashSessionToken(token, secret);

  await db.query<SessionRow>(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash]);
}

export async function requireAuthenticatedUser(request: Request, env?: RuntimeEnv): Promise<AuthSessionContext> {
  const session = await getSessionFromRequest(request, env);

  if (!session) {
    throw new Response(
      JSON.stringify({
        error: true,
        code: 'unauthorized',
        message: 'برای دسترسی به این بخش ابتدا وارد حساب کاربری خود شوید.',
        statusCode: 401,
      }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  return session;
}

export async function requireAdminUser(request: Request, env?: RuntimeEnv): Promise<AuthSessionContext> {
  const session = await requireAuthenticatedUser(request, env);

  if (session.user.role !== 'admin') {
    throw new Response(
      JSON.stringify({
        error: true,
        code: 'forbidden',
        message: 'این بخش فقط برای مدیر سیستم در دسترس است.',
        statusCode: 403,
      }),
      {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }

  return session;
}
