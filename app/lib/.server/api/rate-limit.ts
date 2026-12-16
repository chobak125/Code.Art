/**
 * Canonical rate limiting for CodeArt.
 *
 * Phase 11 replaces the single IP-only limiter that lived inside
 * `app/lib/security.ts`. The old limiter keyed on `ip + endpoint` only, so:
 *
 *  - several users behind one NAT shared (and exhausted) each other's budget;
 *  - a single owner could run unlimited parallel runs against one model;
 *  - the Plan route opted out entirely (`rateLimit: false`), so plan
 *    generation was completely unbounded.
 *
 * The limiter now evaluates four independent dimensions and rejects as soon
 * as any of them is exhausted:
 *
 *  - `ip`    — coarse abuse control per client address;
 *  - `owner` — the authenticated owner (or the workspace owner key);
 *  - `model` — per selected model, so one expensive model cannot be drained;
 *  - `run`   — per canonical run id, so a single run cannot loop forever.
 *
 * Every dimension is derived server-side. The client never chooses its own
 * identity: the owner key comes from the session, the model comes from the
 * validated request body, and the run id is the canonical run id assigned by
 * the execution core.
 */

import { canonicalErrorResponse } from '~/lib/common/canonical-error';

export type RateLimitDimension = 'ip' | 'owner' | 'model' | 'run';

export interface RateLimitRule {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitDecision {
  allowed: boolean;

  /** The dimension that was exhausted, when the request is rejected. */
  dimension?: RateLimitDimension;
  limit?: number;
  remaining?: number;
  resetTime?: number;

  /** Set when the limiter cannot identify the caller at all. */
  unavailable?: boolean;
}

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

/**
 * Endpoint budgets.
 *
 * `null` means the dimension is not applicable to that endpoint. The generic
 * `/api/*` fallback only constrains the IP; every endpoint that reaches a
 * provider must also declare an owner budget.
 */
const ENDPOINT_LIMITS: Record<string, Partial<Record<RateLimitDimension, RateLimitRule>>> = {
  '/api/chat': {
    ip: { windowMs: 60_000, maxRequests: 60 },
    owner: { windowMs: 60_000, maxRequests: 60 },
    model: { windowMs: 60_000, maxRequests: 30 },
    run: { windowMs: 60_000, maxRequests: 20 },
  },
  '/api/llmcall': {
    ip: { windowMs: 60_000, maxRequests: 30 },
    owner: { windowMs: 60_000, maxRequests: 30 },
  },
  '/api/plan': {
    ip: { windowMs: 60_000, maxRequests: 20 },
    owner: { windowMs: 60_000, maxRequests: 20 },
    model: { windowMs: 60_000, maxRequests: 10 },
  },
  '/api/clarify': {
    ip: { windowMs: 60_000, maxRequests: 40 },
    owner: { windowMs: 60_000, maxRequests: 20 },
  },
  '/api/suggestions': {
    ip: { windowMs: 60_000, maxRequests: 40 },
    owner: { windowMs: 60_000, maxRequests: 20 },
  },
  '/api/models': {
    ip: { windowMs: 60_000, maxRequests: 60 },
    owner: { windowMs: 60_000, maxRequests: 30 },
  },
  '/api/codex/chat': {
    ip: { windowMs: 60_000, maxRequests: 30 },
    owner: { windowMs: 60_000, maxRequests: 30 },
    model: { windowMs: 60_000, maxRequests: 20 },
    run: { windowMs: 60_000, maxRequests: 20 },
  },
};

/** Generic fallback for endpoints without an explicit budget. */
const FALLBACK_LIMITS: Partial<Record<RateLimitDimension, RateLimitRule>> = {
  ip: { windowMs: 15 * 60_000, maxRequests: 100 },
};

/** Prefix budgets inherited from the previous limiter. */
const PREFIX_LIMITS: Array<{ prefix: string; rule: RateLimitRule }> = [
  { prefix: '/api/github-', rule: { windowMs: 60_000, maxRequests: 30 } },
  { prefix: '/api/netlify-', rule: { windowMs: 60_000, maxRequests: 20 } },
];

function resolveRule(endpoint: string, dimension: RateLimitDimension): RateLimitRule | undefined {
  const exact = ENDPOINT_LIMITS[endpoint]?.[dimension];

  if (exact) {
    return exact;
  }

  if (dimension === 'ip') {
    const prefix = PREFIX_LIMITS.find((entry) => endpoint.startsWith(entry.prefix));

    if (prefix) {
      return prefix.rule;
    }
  }

  return FALLBACK_LIMITS[dimension];
}

function pruneExpiredEntries(now: number) {
  if (rateLimitStore.size <= 500) {
    return;
  }

  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetTime <= now) {
      rateLimitStore.delete(key);
    }
  }
}

function consume(key: string, rule: RateLimitRule, now: number): RateLimitDecision {
  const existing = rateLimitStore.get(key);

  const entry: RateLimitEntry =
    existing && existing.resetTime > now ? existing : { count: 0, resetTime: now + rule.windowMs };

  if (entry.count >= rule.maxRequests) {
    return {
      allowed: false,
      limit: rule.maxRequests,
      remaining: 0,
      resetTime: entry.resetTime,
    };
  }

  entry.count += 1;
  rateLimitStore.set(key, entry);

  return {
    allowed: true,
    limit: rule.maxRequests,
    remaining: Math.max(0, rule.maxRequests - entry.count),
    resetTime: entry.resetTime,
  };
}

/**
 * Extracts the trusted client address.
 *
 * A caller-supplied forwarding header is never trusted unless an operator has
 * explicitly configured a proxy to overwrite it.
 */
export function getTrustedClientIP(request: Request, context?: unknown): string | undefined {
  const runtimeContext = context as
    { clientAddress?: string; cloudflare?: { ctx?: { waitUntil?: unknown } } } | undefined;

  const adapterClientAddress = runtimeContext?.clientAddress;

  if (adapterClientAddress) {
    return normalizeIpAddress(adapterClientAddress);
  }

  const cloudflare = runtimeContext?.cloudflare;

  if (cloudflare?.ctx && typeof cloudflare.ctx.waitUntil === 'function') {
    return normalizeIpAddress(request.headers.get('cf-connecting-ip'));
  }

  if (process.env.BUG_REPORT_TRUSTED_IP_HEADER === 'x-real-ip') {
    return normalizeIpAddress(request.headers.get('x-real-ip'));
  }

  return undefined;
}

function normalizeIpAddress(value: string | null): string | undefined {
  const address = value?.trim();

  if (!address || address.includes(',')) {
    return undefined;
  }

  const ipv4 = address.split('.');

  if (ipv4.length === 4 && ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) >= 0 && Number(part) <= 255)) {
    return address;
  }

  try {
    return new URL(`http://[${address}]/`).hostname.slice(1, -1);
  } catch {
    return undefined;
  }
}

/**
 * IP-only check. Kept for the security wrapper, which runs before the route
 * body is parsed and therefore does not know the owner, model or run yet.
 */
export function checkIpRateLimit(request: Request, endpoint: string, context?: unknown): RateLimitDecision {
  const clientIP = getTrustedClientIP(request, context);

  if (!clientIP) {
    return { allowed: false, unavailable: true };
  }

  const rule = resolveRule(endpoint, 'ip');

  if (!rule) {
    return { allowed: true };
  }

  const now = Date.now();

  pruneExpiredEntries(now);

  const decision = consume(`${clientIP}|ip|${endpoint}`, rule, now);

  return decision.allowed ? decision : { ...decision, dimension: 'ip' };
}

export interface ScopedRateLimitInput {
  endpoint: string;

  /** The authenticated owner key. */
  ownerKey?: string;

  /** The requested model, if the route knows one. */
  model?: string;

  /** The canonical run id, if the route knows one. */
  runId?: string;

  /** The trusted client address, if known. */
  ip?: string;
}

/**
 * Owner/model/run scoped check.
 *
 * Unlike the IP check, a missing identity is not fatal: only the dimensions
 * that can actually be identified are evaluated. The caller is responsible for
 * rejecting anonymous callers earlier when authentication is required.
 */
export function checkScopedRateLimit(input: ScopedRateLimitInput): RateLimitDecision {
  const now = Date.now();

  pruneExpiredEntries(now);

  const identities: Array<{ dimension: RateLimitDimension; value: string }> = [];

  if (input.ownerKey) {
    identities.push({ dimension: 'owner', value: input.ownerKey });
  }

  /*
   * The model and run budgets are scoped by the owner when one is known.
   *
   * Without the owner prefix the model budget was global: one owner running
   * ten plans against `gpt-5.5` exhausted the budget for *every* other owner
   * on the same model, which is exactly the shared-pool starvation the
   * per-owner budget exists to prevent.
   */
  if (input.model) {
    identities.push({ dimension: 'model', value: `${input.ownerKey ?? 'anonymous'}:${input.model}` });
  }

  if (input.runId) {
    identities.push({ dimension: 'run', value: `${input.ownerKey ?? 'anonymous'}:${input.runId}` });
  }

  if (input.ip) {
    identities.push({ dimension: 'ip', value: input.ip });
  }

  for (const identity of identities) {
    const rule = resolveRule(input.endpoint, identity.dimension);

    if (!rule) {
      continue;
    }

    const decision = consume(`${identity.value}|${identity.dimension}|${input.endpoint}`, rule, now);

    if (!decision.allowed) {
      return { ...decision, dimension: identity.dimension };
    }
  }

  return { allowed: true };
}

/**
 * The canonical 429 response. Every transport returns the same body so the
 * client can pick the "wait and retry" affordance without parsing prose.
 */
export function rateLimitResponse(decision: RateLimitDecision): Response {
  const retryAfterSeconds = Math.max(1, Math.ceil(((decision.resetTime ?? Date.now()) - Date.now()) / 1000));

  const response = canonicalErrorResponse({
    code: 'rate_limited',
    message: 'سقف تعداد درخواست تکمیل شده است. لطفاً کمی بعد دوباره تلاش کنید.',
    action: 'wait',
  });

  response.headers.set('Retry-After', retryAfterSeconds.toString());

  if (decision.resetTime) {
    response.headers.set('X-RateLimit-Reset', decision.resetTime.toString());
  }

  if (decision.limit !== undefined) {
    response.headers.set('X-RateLimit-Limit', decision.limit.toString());
  }

  if (decision.remaining !== undefined) {
    response.headers.set('X-RateLimit-Remaining', decision.remaining.toString());
  }

  return response;
}

/** Test seam: clears every recorded budget. */
export function resetRateLimitStore() {
  rateLimitStore.clear();
}
