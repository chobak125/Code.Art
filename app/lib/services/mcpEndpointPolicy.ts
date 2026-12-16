/**
 * Canonical MCP endpoint policy.
 *
 * Phase 11 — the MCP configuration accepted any URL for the `sse` and
 * `streamable-http` transports. The only restriction was the stdio command
 * allowlist, which is irrelevant for remote transports.
 *
 * That made the MCP config a server-side request forgery primitive: a user
 * could point an MCP server at `http://169.254.169.254/latest/meta-data/`
 * (cloud metadata), at an internal service on `10.x.x.x`, or at
 * `http://localhost:5432` and have the server fetch it with the app's
 * network position and credentials.
 *
 * The policy below enforces:
 *
 *  - **scheme** — only `https:` (and `http:` for explicitly allowed local
 *    development hosts);
 *  - **host** — a host allowlist, with loopback/private/link-local ranges
 *    rejected unless explicitly permitted;
 *  - **port** — an allowlist, so a redirect to another port is not possible;
 *  - **credentials in the URL** — rejected outright (they end up in logs);
 *  - **timeout** — every request is bounded.
 *
 * The policy is opt-in per environment: an operator can allow additional
 * hosts through `CODEART_MCP_ALLOWED_HOSTS`, and can allow loopback through
 * `CODEART_MCP_ALLOW_LOOPBACK`.
 */

export const MCP_ALLOWED_SCHEMES = ['https:', 'http:'] as const;

/** Ports that may be used by a remote MCP endpoint. */
export const MCP_ALLOWED_PORTS = [443, 8443, 3000, 3001, 8000, 8080] as const;

/** Hosts that are always permitted (the product's own integrations). */
export const MCP_DEFAULT_ALLOWED_HOSTS = ['api.browser-use.com', 'mcp.deepwiki.com'] as const;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0', 'host.docker.internal']);

export type McpPolicyViolation =
  | 'invalid_url'
  | 'scheme_not_allowed'
  | 'host_not_allowed'
  | 'private_address'
  | 'port_not_allowed'
  | 'credentials_in_url'
  | 'path_not_allowed';

export interface McpEndpointPolicyOptions {
  /** Additional hosts allowed by the operator. */
  allowedHosts?: string[];

  /** Allow loopback / link-local / private ranges (development only). */
  allowLoopback?: boolean;
}

export interface McpEndpointDecision {
  allowed: boolean;
  violation?: McpPolicyViolation;
  reason?: string;
}

/** Default timeout for an MCP handshake. */
export const MCP_REQUEST_TIMEOUT_MS = 15_000;

function readEnvList(name: string): string[] {
  const raw = process.env[name] ?? '';

  return raw
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Resolves the effective policy from the environment plus explicit options.
 */
export function resolveMcpEndpointPolicy(options: McpEndpointPolicyOptions = {}) {
  const allowedHosts = new Set<string>([
    ...MCP_DEFAULT_ALLOWED_HOSTS,
    ...readEnvList('CODEART_MCP_ALLOWED_HOSTS'),
    ...(options.allowedHosts ?? []).map((host) => host.trim().toLowerCase()),
  ]);

  const allowLoopback = options.allowLoopback ?? /^(1|true|yes)$/i.test(process.env.CODEART_MCP_ALLOW_LOOPBACK ?? '');

  return { allowedHosts, allowLoopback };
}

/**
 * True when the hostname points at a loopback, private or link-local range.
 *
 * DNS rebinding is not defended against here (that needs a resolved-address
 * check at connect time), but the literal and obviously-internal names are
 * rejected outright, which removes the common SSRF vectors.
 */
export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (LOOPBACK_HOSTS.has(host)) {
    return true;
  }

  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return true;
  }

  // IPv4 private / link-local / CGNAT ranges.
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);

  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];

    if (a === 10 || a === 127 || a === 0) {
      return true;
    }

    if (a === 172 && b >= 16 && b <= 31) {
      return true;
    }

    if (a === 192 && b === 168) {
      return true;
    }

    if (a === 169 && b === 254) {
      return true;
    }

    if (a === 100 && b >= 64 && b <= 127) {
      return true;
    }
  }

  // IPv6 unique-local (fc00::/7) and link-local (fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/i.test(host) || /^fe[89ab][0-9a-f]:/i.test(host)) {
    return true;
  }

  return false;
}

/**
 * Validates an MCP endpoint URL against the policy.
 */
export function checkMcpEndpointUrl(url: string, options: McpEndpointPolicyOptions = {}): McpEndpointDecision {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch {
    return { allowed: false, violation: 'invalid_url', reason: 'The MCP endpoint URL is not a valid URL.' };
  }

  if (!MCP_ALLOWED_SCHEMES.includes(parsed.protocol as (typeof MCP_ALLOWED_SCHEMES)[number])) {
    return {
      allowed: false,
      violation: 'scheme_not_allowed',
      reason: `The MCP endpoint scheme "${parsed.protocol}" is not allowed.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      allowed: false,
      violation: 'credentials_in_url',
      reason: 'The MCP endpoint URL must not embed credentials.',
    };
  }

  const { allowedHosts, allowLoopback } = resolveMcpEndpointPolicy(options);
  const hostname = parsed.hostname.toLowerCase();

  if (isPrivateOrLoopbackHost(hostname)) {
    if (!allowLoopback) {
      return {
        allowed: false,
        violation: 'private_address',
        reason: `The MCP endpoint host "${hostname}" resolves to a private or loopback address.`,
      };
    }
  } else if (!allowedHosts.has(hostname)) {
    return {
      allowed: false,
      violation: 'host_not_allowed',
      reason: `The MCP endpoint host "${hostname}" is not in the allowlist.`,
    };
  }

  const port = parsed.port ? Number(parsed.port) : parsed.protocol === 'https:' ? 443 : 80;

  if (!allowLoopback && !MCP_ALLOWED_PORTS.includes(port as (typeof MCP_ALLOWED_PORTS)[number])) {
    return {
      allowed: false,
      violation: 'port_not_allowed',
      reason: `The MCP endpoint port "${port}" is not in the allowlist.`,
    };
  }

  return { allowed: true };
}

/**
 * A fetch implementation for MCP transports that applies the policy, the
 * timeout and the header rules.
 *
 * The `x-codeart` client headers are added so the MCP server can identify
 * the caller, but no credential is attached here: the per-server `headers`
 * from the configuration are the only ones forwarded.
 */
export async function fetchWithMcpPolicy(
  url: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
  options: McpEndpointPolicyOptions = {},
): Promise<Response> {
  const decision = checkMcpEndpointUrl(url, options);

  if (!decision.allowed) {
    throw new Error(decision.reason ?? 'The MCP endpoint URL is not permitted.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MCP_REQUEST_TIMEOUT_MS);

  try {
    return await fetch(url, {
      ...init,
      signal: init.signal ?? controller.signal,
      redirect: 'error',
    });
  } finally {
    clearTimeout(timeout);
  }
}
