import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ModelInfo } from '~/lib/modules/llm/types';

export interface CodexQuotaWindow {
  usedPercent: number;
  remainingPercent: number;
  windowSeconds: number;
  resetAfterSeconds?: number;
  resetAt?: number;
}

export interface CodexQuotaInfo {
  planType?: string;
  allowed: boolean;
  limitReached: boolean;
  primaryWindow?: CodexQuotaWindow;
  secondaryWindow?: CodexQuotaWindow;
  fetchedAt: string;
}

interface CodexAuthCredentials {
  accessToken: string;
  accountId?: string;
}

const CODEX_CACHE_TTL_MS = 25_000;
const telemetryCache = new Map<string, { expiresAt: number; quota: CodexQuotaInfo | null; models: ModelInfo[] }>();

export function invalidateCodexTelemetryCache(codexHome?: string): void {
  if (codexHome) {
    telemetryCache.delete(path.resolve(codexHome));
  } else {
    telemetryCache.clear();
  }
}

export function buildCodexFallbackModels(): ModelInfo[] {
  return [
    { name: 'codex-auto', label: 'Codex CLI (مدل پیش‌فرض سیستم)', provider: 'CodexCLI', maxTokenAllowed: 272000 },
    { name: 'gpt-6.2-sol', label: 'GPT-6.2-Sol', provider: 'CodexCLI', maxTokenAllowed: 500000 },
    { name: 'gpt-6.2-astra', label: 'GPT-6.2-Astra', provider: 'CodexCLI', maxTokenAllowed: 272000 },
    { name: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', provider: 'CodexCLI', maxTokenAllowed: 500000 },
    { name: 'gpt-6.1-sol', label: 'GPT-6.1-Sol', provider: 'CodexCLI', maxTokenAllowed: 500000 },
    { name: 'gpt-6-astra', label: 'GPT-6-Astra', provider: 'CodexCLI', maxTokenAllowed: 272000 },
    { name: 'gpt-6-sol', label: 'GPT-6-Sol', provider: 'CodexCLI', maxTokenAllowed: 272000 },
    { name: 'gpt-5.3-codex', label: 'GPT-5.3 Codex', provider: 'CodexCLI', maxTokenAllowed: 272000 },
    { name: 'gpt-5-codex', label: 'GPT-5 Codex', provider: 'CodexCLI', maxTokenAllowed: 272000 },
    { name: 'o3', label: 'o3 Codex', provider: 'CodexCLI', maxTokenAllowed: 200000 },
  ];
}

export function parseCodexUsagePayload(raw: Record<string, unknown>): CodexQuotaInfo {
  const rateLimit = (raw.rate_limit as Record<string, unknown> | undefined) || {};

  const parseWindow = (w: unknown): CodexQuotaWindow | undefined => {
    if (!w || typeof w !== 'object') {
      return undefined;
    }

    const obj = w as Record<string, unknown>;
    const used = Math.max(0, Math.min(100, Number(obj.used_percent ?? 0)));

    return {
      usedPercent: used,
      remainingPercent: Math.max(0, 100 - used),
      windowSeconds: Number(obj.limit_window_seconds ?? 0),
      resetAfterSeconds: typeof obj.reset_after_seconds === 'number' ? obj.reset_after_seconds : undefined,
      resetAt: typeof obj.reset_at === 'number' ? obj.reset_at : undefined,
    };
  };

  return {
    planType: typeof raw.plan_type === 'string' ? raw.plan_type : undefined,
    allowed: rateLimit.allowed !== false,
    limitReached: Boolean(rateLimit.limit_reached),
    primaryWindow: parseWindow(rateLimit.primary_window),
    secondaryWindow: parseWindow(rateLimit.secondary_window),
    fetchedAt: new Date().toISOString(),
  };
}

export function parseCodexModelsPayload(raw: Record<string, unknown>): ModelInfo[] {
  const arr = Array.isArray(raw.models) ? raw.models : [];
  const models: ModelInfo[] = [];

  for (const item of arr) {
    if (!item || typeof item !== 'object') {
      continue;
    }

    const obj = item as Record<string, unknown>;
    const slug = typeof obj.slug === 'string' ? obj.slug.trim() : '';

    if (!slug) {
      continue;
    }

    const visibility = typeof obj.visibility === 'string' ? obj.visibility : 'list';

    if (visibility === 'hide') {
      continue;
    }

    const displayName =
      typeof obj.display_name === 'string' && obj.display_name.trim() ? obj.display_name.trim() : slug;

    const contextWindow = Number(obj.context_window) || 272000;

    models.push({
      name: slug,
      label: displayName,
      provider: 'CodexCLI',
      maxTokenAllowed: contextWindow,
    });
  }

  if (models.length === 0) {
    return buildCodexFallbackModels();
  }

  return [
    {
      name: 'codex-auto',
      label: 'Codex CLI (مدل پیش‌فرض حساب)',
      provider: 'CodexCLI',
      maxTokenAllowed: models[0].maxTokenAllowed,
    },
    ...models.filter((m) => m.name !== 'codex-auto'),
  ];
}

async function readCodexCredentials(codexHome: string): Promise<CodexAuthCredentials | null> {
  try {
    const raw = await fs.readFile(path.join(codexHome, 'auth.json'), 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const tokens = parsed.tokens as Record<string, unknown> | undefined;

    const accessToken =
      (tokens && typeof tokens.access_token === 'string' && tokens.access_token) ||
      (typeof parsed.access_token === 'string' && parsed.access_token) ||
      '';

    if (!accessToken) {
      return null;
    }

    const accountId = tokens && typeof tokens.account_id === 'string' ? tokens.account_id : undefined;

    return { accessToken, accountId };
  } catch {
    return null;
  }
}

async function readCachedModelsFromDisk(codexHome: string): Promise<ModelInfo[] | null> {
  const candidates = [
    path.join(codexHome, 'models_cache.json'),
    path.join(os.homedir(), '.codex', 'models_cache.json'),
  ];

  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const list = parseCodexModelsPayload(parsed);

      if (list.length > 1) {
        return list;
      }
    } catch {
      /* try next candidate */
    }
  }

  return null;
}

export async function fetchCodexAccountTelemetry(
  codexHome: string,
  versionString?: string,
): Promise<{ quota: CodexQuotaInfo | null; models: ModelInfo[] }> {
  const cacheKey = path.resolve(codexHome);
  const cached = telemetryCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return { quota: cached.quota, models: cached.models };
  }

  const creds = await readCodexCredentials(codexHome);
  const cliVerMatch = (versionString || '').match(/(\d+\.\d+\.\d+)/);
  const clientVersion = cliVerMatch?.[1] || '0.166.0';

  let quota: CodexQuotaInfo | null = null;
  let models: ModelInfo[] | null = null;

  if (creds) {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${creds.accessToken}`,
      'User-Agent': `codex-cli/${clientVersion}`,
      Accept: 'application/json',
    };

    if (creds.accountId) {
      headers['ChatGPT-Account-Id'] = creds.accountId;
    }

    const [usageResult, modelsResult] = await Promise.allSettled([
      fetch('https://chatgpt.com/backend-api/wham/usage', { headers, signal: AbortSignal.timeout(5000) }),
      fetch(`https://chatgpt.com/backend-api/codex/models?client_version=${encodeURIComponent(clientVersion)}`, {
        headers,
        signal: AbortSignal.timeout(5000),
      }),
    ]);

    if (usageResult.status === 'fulfilled' && usageResult.value.ok) {
      try {
        const json = (await usageResult.value.json()) as Record<string, unknown>;
        quota = parseCodexUsagePayload(json);
      } catch {
        /* ignore malformed usage JSON */
      }
    }

    if (modelsResult.status === 'fulfilled' && modelsResult.value.ok) {
      try {
        const json = (await modelsResult.value.json()) as Record<string, unknown>;
        models = parseCodexModelsPayload(json);
      } catch {
        /* ignore malformed models JSON */
      }
    }
  }

  if (!models) {
    models = (await readCachedModelsFromDisk(codexHome)) || buildCodexFallbackModels();
  }

  telemetryCache.set(cacheKey, {
    expiresAt: Date.now() + CODEX_CACHE_TTL_MS,
    quota,
    models,
  });

  return { quota, models };
}
