export interface RateLimitRule {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

interface BucketEntry {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly _buckets = new Map<string, BucketEntry>();
  private readonly _maxBuckets: number;

  constructor(maxBuckets = 5000) {
    this._maxBuckets = maxBuckets;
  }

  check(key: string, rule: RateLimitRule, now = Date.now()): RateLimitResult {
    const windowStart = now - rule.windowMs;
    const entry = this._buckets.get(key);
    const activeTimestamps = entry ? entry.timestamps.filter((ts) => ts > windowStart) : [];

    if (activeTimestamps.length >= rule.maxRequests) {
      const oldestInWindow = activeTimestamps[0] ?? now;
      const resetAt = oldestInWindow + rule.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));

      this._buckets.set(key, { timestamps: activeTimestamps });

      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
        resetAt,
      };
    }

    activeTimestamps.push(now);
    this._buckets.set(key, { timestamps: activeTimestamps });

    if (this._buckets.size > this._maxBuckets) {
      this._prune(now, rule.windowMs);
    }

    return {
      allowed: true,
      remaining: Math.max(0, rule.maxRequests - activeTimestamps.length),
      retryAfterSeconds: 0,
      resetAt: now + rule.windowMs,
    };
  }

  clear(): void {
    this._buckets.clear();
  }

  private _prune(now: number, maxWindowMs: number): void {
    const cutoff = now - maxWindowMs;

    for (const [k, entry] of this._buckets.entries()) {
      const newest = entry.timestamps[entry.timestamps.length - 1] ?? 0;

      if (newest <= cutoff) {
        this._buckets.delete(k);
      }
    }
  }
}

export const AUTH_RATE_LIMITS: Record<'login' | 'register' | 'desktop_token' | 'billing', RateLimitRule> = {
  login: { windowMs: 10 * 60 * 1000, maxRequests: 20 },
  register: { windowMs: 60 * 60 * 1000, maxRequests: 10 },
  desktop_token: { windowMs: 10 * 60 * 1000, maxRequests: 15 },
  billing: { windowMs: 10 * 60 * 1000, maxRequests: 25 },
};

export const phase2RateLimiter = new SlidingWindowRateLimiter();

export function getClientKey(request: Request, fallback = 'local'): string {
  const forwarded = request.headers.get('x-forwarded-for');

  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();

    if (first) {
      return first;
    }
  }

  const realIp = request.headers.get('x-real-ip') || request.headers.get('cf-connecting-ip');

  return realIp?.trim() || fallback;
}
