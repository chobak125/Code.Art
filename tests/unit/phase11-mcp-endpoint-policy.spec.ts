import { describe, expect, it } from 'vitest';
import {
  MCP_ALLOWED_PORTS,
  checkMcpEndpointUrl,
  isPrivateOrLoopbackHost,
  resolveMcpEndpointPolicy,
} from '~/lib/services/mcpEndpointPolicy';

/**
 * Phase 11 — the MCP endpoint policy.
 *
 * The MCP configuration used to accept any URL for the `sse` and
 * `streamable-http` transports, which made it a server-side request forgery
 * primitive. These tests pin the new behaviour.
 */

describe('MCP endpoint policy', () => {
  it('rejects a URL that is not a URL at all', () => {
    expect(checkMcpEndpointUrl('not a url')).toMatchObject({
      allowed: false,
      violation: 'invalid_url',
    });
  });

  it('rejects a non-HTTP scheme', () => {
    expect(checkMcpEndpointUrl('file:///etc/passwd')).toMatchObject({
      allowed: false,
      violation: 'scheme_not_allowed',
    });

    expect(checkMcpEndpointUrl('ftp://example.com')).toMatchObject({
      allowed: false,
      violation: 'scheme_not_allowed',
    });
  });

  it('rejects credentials embedded in the URL', () => {
    expect(checkMcpEndpointUrl('https://user:pass@api.browser-use.com/v3/mcp')).toMatchObject({
      allowed: false,
      violation: 'credentials_in_url',
    });
  });

  it('rejects the cloud metadata endpoint', () => {
    expect(checkMcpEndpointUrl('http://169.254.169.254/latest/meta-data/')).toMatchObject({
      allowed: false,
      violation: 'private_address',
    });
  });

  it('rejects a private RFC1918 address', () => {
    expect(checkMcpEndpointUrl('https://10.0.0.5/mcp')).toMatchObject({
      allowed: false,
      violation: 'private_address',
    });

    expect(checkMcpEndpointUrl('https://192.168.1.1/mcp')).toMatchObject({
      allowed: false,
      violation: 'private_address',
    });

    expect(checkMcpEndpointUrl('https://172.16.4.4/mcp')).toMatchObject({
      allowed: false,
      violation: 'private_address',
    });
  });

  it('rejects loopback and container-internal names', () => {
    expect(checkMcpEndpointUrl('http://localhost:5432/mcp')).toMatchObject({
      allowed: false,
      violation: 'private_address',
    });

    expect(checkMcpEndpointUrl('http://host.docker.internal:11434/mcp')).toMatchObject({
      allowed: false,
      violation: 'private_address',
    });
  });

  it('rejects a public host that is not in the allowlist', () => {
    expect(checkMcpEndpointUrl('https://evil.example.com/mcp')).toMatchObject({
      allowed: false,
      violation: 'host_not_allowed',
    });
  });

  it('rejects a port outside the allowlist', () => {
    expect(checkMcpEndpointUrl('https://api.browser-use.com:22/mcp')).toMatchObject({
      allowed: false,
      violation: 'port_not_allowed',
    });
  });

  it('accepts an allowlisted host on an allowlisted port', () => {
    expect(checkMcpEndpointUrl('https://api.browser-use.com/v3/mcp')).toMatchObject({ allowed: true });
    expect(checkMcpEndpointUrl('https://mcp.deepwiki.com/mcp')).toMatchObject({ allowed: true });
  });

  it('accepts an operator-provided host', () => {
    expect(
      checkMcpEndpointUrl('https://mcp.internal-corp.example.com/mcp', {
        allowedHosts: ['mcp.internal-corp.example.com'],
      }),
    ).toMatchObject({ allowed: true });
  });

  it('allows loopback only when it is explicitly enabled', () => {
    expect(checkMcpEndpointUrl('http://localhost:1234/mcp')).toMatchObject({ allowed: false });

    expect(
      checkMcpEndpointUrl('http://localhost:1234/mcp', {
        allowLoopback: true,
        allowedHosts: ['localhost'],
      }),
    ).toMatchObject({ allowed: true });
  });

  it('detects private and loopback hosts independently of the policy', () => {
    expect(isPrivateOrLoopbackHost('127.0.0.1')).toBe(true);
    expect(isPrivateOrLoopbackHost('10.1.2.3')).toBe(true);
    expect(isPrivateOrLoopbackHost('169.254.169.254')).toBe(true);
    expect(isPrivateOrLoopbackHost('100.64.0.1')).toBe(true);
    expect(isPrivateOrLoopbackHost('fd00::1')).toBe(true);
    expect(isPrivateOrLoopbackHost('fe80::1')).toBe(true);
    expect(isPrivateOrLoopbackHost('mcp.internal')).toBe(true);
    expect(isPrivateOrLoopbackHost('api.browser-use.com')).toBe(false);
  });

  it('exposes a bounded, explicit port allowlist', () => {
    expect(MCP_ALLOWED_PORTS).toContain(443);
    expect(MCP_ALLOWED_PORTS).not.toContain(22);
    expect(MCP_ALLOWED_PORTS).not.toContain(5432);
  });

  it('resolves a policy that always contains the product integrations', () => {
    const { allowedHosts } = resolveMcpEndpointPolicy();

    expect(allowedHosts.has('api.browser-use.com')).toBe(true);
    expect(allowedHosts.has('mcp.deepwiki.com')).toBe(true);
  });
});
