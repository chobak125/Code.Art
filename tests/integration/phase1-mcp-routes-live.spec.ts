import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSession } from '~/lib/.server/auth/session';
import { registerUser } from '~/lib/.server/auth/users';
import { resetDbBackend } from '~/lib/.server/db/client';
import { MCPService } from '~/lib/services/mcpService';
import { loader as checkMcp } from '~/routes/api.mcp-check';
import { action as updateMcp } from '~/routes/api.mcp-update-config';

const PG_URL = process.env.CODEART_TEST_PG_URL;

describe.skipIf(!PG_URL)('Phase 1 live authenticated MCP route acceptance', () => {
  const env = { DATABASE_URL: PG_URL, SESSION_SECRET: 'mcp-live-session-secret' };
  let aliceId = '';
  let bobId = '';
  let aliceToken = '';
  let bobToken = '';

  beforeAll(async () => {
    await resetDbBackend();
    const alice = await registerUser({ email: `mcp-alice-${Date.now()}@example.com`, password: 'Password123!', name: 'Alice MCP' }, env);
    const bob = await registerUser({ email: `mcp-bob-${Date.now()}@example.com`, password: 'Password123!', name: 'Bob MCP' }, env);
    aliceId = alice.id;
    bobId = bob.id;
    aliceToken = (await createSession(alice.id, 'web', env)).token;
    bobToken = (await createSession(bob.id, 'web', env)).token;
  });

  afterAll(async () => {
    await Promise.all([
      MCPService.disposeScope(`${aliceId}:project-a`),
      MCPService.disposeScope(`${bobId}:project-b`),
    ]);
    await resetDbBackend();
  });

  const args = (request: Request) => ({ request, context: { cloudflare: { env } }, params: {} }) as any;
  const authenticated = (url: string, token: string, init?: RequestInit) =>
    new Request(url, { ...init, headers: { ...(init?.headers || {}), Cookie: `codeart_session=${encodeURIComponent(token)}` } });

  it('rejects unauthenticated and unscoped access', async () => {
    expect((await checkMcp(args(new Request('http://codeart.test/api/mcp-check?projectId=project-a')))).status).toBe(401);
    expect((await checkMcp(args(authenticated('http://codeart.test/api/mcp-check', aliceToken)))).status).toBe(400);
  });

  it('scopes empty configuration independently to real authenticated users/projects', async () => {
    const aliceResponse = await updateMcp(args(authenticated('http://codeart.test/api/mcp-update-config?projectId=project-a', aliceToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mcpServers: {} }),
    })));
    const bobResponse = await updateMcp(args(authenticated('http://codeart.test/api/mcp-update-config?projectId=project-b', bobToken, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mcpServers: {} }),
    })));
    expect(aliceResponse.status).toBe(200);
    expect(bobResponse.status).toBe(200);
    expect(MCPService.getInstance(`${aliceId}:project-a`)).not.toBe(MCPService.getInstance(`${bobId}:project-b`));
  });

  it('rejects stdio without an explicit allowlist and rejects cwd/env overrides', async () => {
    for (const config of [
      { type: 'stdio', command: 'node', args: ['server.js'] },
      { type: 'stdio', command: 'node', args: ['server.js'], cwd: 'C:/outside', env: { SECRET: 'x' } },
    ]) {
      const response = await updateMcp(args(authenticated('http://codeart.test/api/mcp-update-config?projectId=project-a', aliceToken, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mcpServers: { local: config } }),
      })));
      expect(response.status).toBe(200);
      const body = await response.json() as { local?: { status?: string; client?: unknown; error?: string } };
      expect(body.local).toMatchObject({ status: 'unavailable', client: null });
      expect(body.local?.error).toMatch(/stdio transport is disabled|stdio cwd and env overrides are not permitted/i);
    }
  });
});