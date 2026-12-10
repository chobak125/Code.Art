import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  decryptServerApiKey,
  encryptServerApiKey,
  maskApiKey,
  resolveProviderApiTokenEnvVar,
} from '~/lib/.server/billing/server-keys';
import { resetDbBackend, setDbBackendForTesting } from '~/lib/.server/db/client';
import type { DbBackend } from '~/lib/.server/db/types';
import { evaluateHealthStatus, evaluateReadinessStatus } from '~/lib/.server/health';
import {
  buildHardenedDockerRunArgs,
  filterSafeContainerEnv,
  getDockerRuntimeConfig,
} from '~/lib/.server/runtime/docker-orchestrator';
import { getWorkspaceDockerBindSource } from '~/lib/.server/runtime/workspace-paths';
import {
  estimateMessageUsdCost,
  extractModelPricingFromOpenAiLikeEntry,
  formatResetDurationFa,
  formatUsdCost,
} from '~/lib/billing/cost-format';

describe('Phase 6 Production Hardening, Proxy & Security Policies', () => {
  it('blocks dangerous host/secret env vars from entering user sandbox containers', () => {
    const filtered = filterSafeContainerEnv({
      PORT: 3000,
      DATABASE_URL: 'postgres://proj_u:pw@project-db:5432/appdb',
      DOCKER_HOST: 'tcp://docker-socket-proxy:2375',
      LD_PRELOAD: '/tmp/evil.so',
      LD_LIBRARY_PATH: '/tmp',
      NODE_OPTIONS: '--require /tmp/evil.js',
      SESSION_SECRET: 'super-secret',
      CODEART_SESSION_SECRET: 'super-secret',
      CODEART_ADMIN_PASSWORD: 'admin-password',
      PROJECT_DB_ADMIN_URL: 'postgres://postgres:root@project-db:5432/postgres',
      ZARINPAL_MERCHANT_ID: 'merchant-123',
      'INVALID-KEY': 'bad',
    });

    expect(filtered).toEqual({
      PORT: '3000',
      DATABASE_URL: 'postgres://proj_u:pw@project-db:5432/appdb',
    });
  });

  it('resolves containerized host bind mount paths and bind IP quotas cleanly', () => {
    const bindSource = getWorkspaceDockerBindSource('user_42', 'proj_7', {
      CODEART_WORKSPACES_HOST_DIR: '/srv/codeart/data/workspaces/',
    });
    expect(bindSource).toBe('/srv/codeart/data/workspaces/user_42/proj_7');

    const config = getDockerRuntimeConfig({
      CODEART_RUNTIME_BACKEND: 'docker',
      CODEART_SANDBOX_NETWORK: 'codeart_sandbox',
      CODEART_SANDBOX_BIND_IP: '127.0.0.1',
    });
    const args = buildHardenedDockerRunArgs({
      containerName: 'codeart-ws-test',
      hostDir: bindSource,
      ownerHash: 'abc123',
      workspaceId: 'proj_7',
      config,
    });

    expect(args).toContain('--cap-drop');
    expect(args).toContain('ALL');
    expect(args).toContain('no-new-privileges:true');
    expect(args).toContain('codeart_sandbox');
    expect(args).toContain('/srv/codeart/data/workspaces/user_42/proj_7:/home/project');
    expect(args).toContain('127.0.0.1::5173');
  });

  it('evaluates health endpoint cleanly across unconfigured, healthy, and failing DB states', async () => {
    setDbBackendForTesting(null);

    const localHealth = await evaluateHealthStatus({ CODEART_RUNTIME_BACKEND: 'docker' });
    expect(localHealth.httpStatus).toBe(200);
    expect(localHealth.report.status).toBe('healthy');
    expect(localHealth.report.database).toBe('not_configured');
    expect(localHealth.report.runtimeBackend).toBe('docker');

    const okBackend: DbBackend = {
      query: async <T = Record<string, unknown>>() => ({ rows: [{ ok: 1 } as unknown as T], rowCount: 1 }),
      withTransaction: async (fn) => fn(okBackend),
      close: async () => undefined,
    };
    setDbBackendForTesting(okBackend);

    const pgHealthy = await evaluateHealthStatus({ CODEART_RUNTIME_BACKEND: 'docker' });
    expect(pgHealthy.httpStatus).toBe(200);
    expect(pgHealthy.report.database).toBe('connected');

    const badBackend: DbBackend = {
      query: async () => {
        throw new Error('pg down');
      },
      withTransaction: async (fn) => fn(badBackend),
      close: async () => undefined,
    };
    setDbBackendForTesting(badBackend);

    const pgDown = await evaluateHealthStatus({});
    expect(pgDown.httpStatus).toBe(503);
    expect(pgDown.report.status).toBe('degraded');
    expect(pgDown.report.database).toBe('error');

    await resetDbBackend();
  });

  it('keeps production readiness fail-closed when persistence is not configured', async () => {
    setDbBackendForTesting(null);

    const notReady = await evaluateReadinessStatus({ CODEART_RUNTIME_BACKEND: 'docker' });
    expect(notReady.httpStatus).toBe(503);
    expect(notReady.report.status).toBe('degraded');
    expect(notReady.report.migrations).toBe('not_configured');

    const localReady = await evaluateReadinessStatus({
      CODEART_RUNTIME_BACKEND: 'docker',
      CODEART_ALLOW_UNCONFIGURED_DB: 'true',
    });
    expect(localReady.httpStatus).toBe(200);
    expect(localReady.report.status).toBe('healthy');

    await resetDbBackend();
  });

  it('applies production security headers & Electron CORS without setting X-Frame-Options on previews', async () => {
    const serverMod = await import('../../server/index.mjs');

    const captureRes = () => {
      const headers: Record<string, string> = {};
      return {
        statusCode: 200,
        headers,
        ended: false,
        setHeader(k: string, v: string) {
          headers[k.toLowerCase()] = v;
        },
        end() {
          this.ended = true;
        },
      };
    };

    const appRes = captureRes();
    serverMod.applySecurityHeaders({ url: '/chat/123' }, appRes);
    expect(appRes.headers['x-content-type-options']).toBe('nosniff');
    expect(appRes.headers['x-frame-options']).toBe('SAMEORIGIN');

    const previewRes = captureRes();
    serverMod.applySecurityHeaders({ url: '/preview/default/5173/' }, previewRes);
    expect(previewRes.headers['x-content-type-options']).toBe('nosniff');
    expect(previewRes.headers['x-frame-options']).toBeUndefined();

    const corsRes = captureRes();

    const handledPreflight = serverMod.handleDesktopCors(
      {
        url: '/api/auth/me',
        method: 'OPTIONS',
        headers: { 'x-codeart-client': 'electron', origin: 'http://localhost:5173' },
      },
      corsRes,
    );
    expect(handledPreflight).toBe(true);
    expect(corsRes.statusCode).toBe(204);
    expect(corsRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('includes hardened docker-compose.production.yml, reverse proxy configs, DEPLOY.md, and clean branding', () => {
    const root = process.cwd();
    const prodCompose = readFileSync(path.join(root, 'docker-compose.production.yml'), 'utf8');
    const nginxConf = readFileSync(path.join(root, 'deploy', 'nginx', 'codeart.conf'), 'utf8');
    const caddyConf = readFileSync(path.join(root, 'deploy', 'caddy', 'Caddyfile.example'), 'utf8');
    const envExample = readFileSync(path.join(root, '.env.example'), 'utf8');

    const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      author?: { name?: string; email?: string };
    };

    expect(prodCompose).toContain('docker-socket-proxy');
    expect(prodCompose).toContain("enable_icc: 'false'");
    expect(prodCompose).toContain('internal: true');
    expect(prodCompose).toContain('DOCKER_HOST=tcp://docker-socket-proxy:2375');
    expect(nginxConf).toContain('proxy_buffering off');
    expect(nginxConf).toContain('Connection $connection_upgrade');
    expect(caddyConf).toContain('reverse_proxy app-prod:5173');
    expect(envExample).toContain('OPENAI_LIKE_API_KEY=your_openai_like_api_key_here');
    expect(envExample).not.toMatch(/OPENAI_LIKE_API_KEY=sk-[A-Za-z0-9]{10,}/);
    expect(pkg.author?.name).toBe('CodeArt Team');

    const startLocalBat = readFileSync(path.join(root, 'Start-CodeArt-Local.bat'), 'utf8');
    const startPs1 = readFileSync(path.join(root, 'scripts', 'start-local.ps1'), 'utf8');
    const installSh = readFileSync(path.join(root, 'deploy', 'install-server.sh'), 'utf8');
    const sslOverlay = readFileSync(path.join(root, 'deploy', 'docker-compose.ssl.yml'), 'utf8');

    expect(startLocalBat).toContain('scripts\\start-local.ps1');
    expect(startPs1).toContain('Ensure-DockerRunning');
    expect(startPs1).toContain('Ensure-CodexCli');
    expect(startPs1).toContain('@openai/codex@latest');
    expect(installSh).toContain('docker-compose.production.yml');
    expect(sslOverlay).toContain('caddy:2-alpine');
  });

  it('encrypts, masks, and maps Admin UI server provider API keys securely', () => {
    const sampleKey = ['sk', 'proj', 'unitTestSecret987654321'].join('-');
    const env = { SESSION_SECRET: 'test-server-key-secret-32-chars' };

    const encrypted = encryptServerApiKey(sampleKey, env);
    expect(encrypted).not.toContain(sampleKey);
    expect(decryptServerApiKey(encrypted, env)).toBe(sampleKey);
    expect(decryptServerApiKey(encrypted, { SESSION_SECRET: 'wrong-secret' })).toBeNull();
    expect(maskApiKey(sampleKey)).toBe('sk-p••••4321');
    expect(resolveProviderApiTokenEnvVar('OpenAI')).toBe('OPENAI_API_KEY');
    expect(resolveProviderApiTokenEnvVar('OpenRouter')).toBe('OPEN_ROUTER_API_KEY');
  });

  it('extracts OpenAI-compatible USD pricing and formats per-message USD costs & reset durations', () => {
    // Per-token OpenRouter style -> scales to per-1M tokens
    expect(
      extractModelPricingFromOpenAiLikeEntry({
        id: 'openai/gpt-4o-mini',
        pricing: { prompt: '0.00000015', completion: '0.0000006' },
      }),
    ).toEqual({
      promptPerMillionUsd: 0.15,
      completionPerMillionUsd: 0.6,
    });

    // Direct per-1M proxy style
    expect(
      extractModelPricingFromOpenAiLikeEntry({
        id: 'custom/sonnet',
        input_price: 3,
        output_price: 15,
      }),
    ).toEqual({
      promptPerMillionUsd: 3,
      completionPerMillionUsd: 15,
    });

    const cost = estimateMessageUsdCost({
      provider: 'OpenAILike',
      model: 'custom/sonnet',
      promptTokens: 10_000,
      completionTokens: 2_000,
      pricing: { promptPerMillionUsd: 3, completionPerMillionUsd: 15 },
    });
    expect(cost).toBeCloseTo(0.06, 5);
    expect(formatUsdCost(0.0042)).toBe('$0.0042');
    expect(formatUsdCost(0.06)).toBe('$0.060');
    expect(formatUsdCost(1.5)).toBe('$1.50');

    expect(formatResetDurationFa(7500)).toContain('ساعت');
    expect(formatResetDurationFa(0)).toBe('به‌زودی');
  });
});
