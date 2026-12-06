import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { ensureDatabaseReady, isDatabaseConfigured, resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';
import { PROVIDER_LIST } from '~/utils/constants';

export interface ServerProviderKeyStatus {
  provider: string;
  envVarName: string;
  configured: boolean;
  source: 'database' | 'env' | 'none';
  maskedPreview: string | null;
  updatedAt: string | null;
}

const CACHE_TTL_MS = 10_000;

let cachedDbEnvOverrides: { expiresAt: number; envMap: Record<string, string> } | null = null;

export function invalidateServerProviderKeyCache(): void {
  cachedDbEnvOverrides = null;
}

function deriveEncryptionKey(env?: RuntimeEnv): Buffer {
  const secret =
    resolveEnvVar('CODEART_ENCRYPTION_KEY', env) ||
    resolveEnvVar('SESSION_SECRET', env) ||
    resolveEnvVar('CODEART_SESSION_SECRET', env) ||
    'codeart-dev-session-secret';

  return createHash('sha256').update(`codeart-server-keys:${secret}`).digest();
}

export function encryptServerApiKey(plaintext: string, env?: RuntimeEnv): string {
  const key = deriveEncryptionKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${Buffer.from(iv).toString('base64')}.${Buffer.from(tag).toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptServerApiKey(payload: string, env?: RuntimeEnv): string | null {
  try {
    const [ivB64, tagB64, dataB64] = payload.split('.');

    if (!ivB64 || !tagB64 || !dataB64) {
      return null;
    }

    const key = deriveEncryptionKey(env);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));

    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);

    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();

  if (trimmed.length <= 8) {
    return '••••••';
  }

  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function resolveProviderApiTokenEnvVar(providerName: string): string | null {
  const match = PROVIDER_LIST.find((p) => p.name.toLowerCase() === providerName.trim().toLowerCase());

  return match?.config.apiTokenKey ?? null;
}

export function getSupportedServerKeyProviders(): Array<{ name: string; envVarName: string }> {
  const list: Array<{ name: string; envVarName: string }> = [];

  for (const p of PROVIDER_LIST) {
    if (p.config.apiTokenKey) {
      list.push({ name: p.name, envVarName: p.config.apiTokenKey });
    }
  }

  return list;
}

export async function upsertServerProviderKey(
  input: {
    provider: string;
    apiKey: string;
    adminUserId: string;
  },
  env?: RuntimeEnv,
): Promise<void> {
  const envVarName = resolveProviderApiTokenEnvVar(input.provider);

  if (!envVarName) {
    throw new Error(`ارائه‌دهنده «${input.provider}» کلید API پشتیبانی‌شده ندارد.`);
  }

  const trimmedKey = input.apiKey.trim();

  if (!trimmedKey || trimmedKey.length < 6) {
    throw new Error('کلید API نامعتبر یا بیش از حد کوتاه است.');
  }

  const providerMatch = PROVIDER_LIST.find((p) => p.name.toLowerCase() === input.provider.trim().toLowerCase());
  const canonicalProvider = providerMatch?.name || input.provider.trim();

  const db = await ensureDatabaseReady(env);
  const encryptedKey = encryptServerApiKey(trimmedKey, env);

  await db.query(
    `INSERT INTO server_provider_keys (provider, env_var_name, encrypted_key, updated_by, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (provider)
     DO UPDATE SET env_var_name = EXCLUDED.env_var_name,
                   encrypted_key = EXCLUDED.encrypted_key,
                   updated_by = EXCLUDED.updated_by,
                   updated_at = NOW()`,
    [canonicalProvider, envVarName, encryptedKey, input.adminUserId],
  );

  invalidateServerProviderKeyCache();
}

export async function deleteServerProviderKey(provider: string, env?: RuntimeEnv): Promise<void> {
  const db = await ensureDatabaseReady(env);
  await db.query(`DELETE FROM server_provider_keys WHERE LOWER(provider) = LOWER($1)`, [provider.trim()]);
  invalidateServerProviderKeyCache();
}

export async function listServerProviderKeyStatuses(env?: RuntimeEnv): Promise<ServerProviderKeyStatus[]> {
  const supported = getSupportedServerKeyProviders();

  const dbRowsByProvider = new Map<
    string,
    { encrypted_key: string; env_var_name: string; updated_at: Date | string }
  >();

  if (isDatabaseConfigured(env)) {
    try {
      const db = await ensureDatabaseReady(env);

      const res = await db.query<{
        provider: string;
        env_var_name: string;
        encrypted_key: string;
        updated_at: Date | string;
      }>(`SELECT provider, env_var_name, encrypted_key, updated_at FROM server_provider_keys`);

      for (const row of res.rows) {
        dbRowsByProvider.set(row.provider, row);
      }
    } catch {
      /* fallback cleanly if mocked/unavailable */
    }
  }

  return supported.map(({ name, envVarName }) => {
    const dbRow = dbRowsByProvider.get(name);

    if (dbRow) {
      const decrypted = decryptServerApiKey(dbRow.encrypted_key, env);

      if (decrypted) {
        return {
          provider: name,
          envVarName,
          configured: true,
          source: 'database' as const,
          maskedPreview: maskApiKey(decrypted),
          updatedAt: new Date(dbRow.updated_at).toISOString(),
        };
      }
    }

    const envVal = resolveEnvVar(envVarName, env)?.trim();

    const hasEnvVal = Boolean(envVal && envVal.length > 6 && !envVal.includes('your_') && !envVal.includes('_here'));

    if (hasEnvVal && envVal) {
      return {
        provider: name,
        envVarName,
        configured: true,
        source: 'env' as const,
        maskedPreview: maskApiKey(envVal),
        updatedAt: null,
      };
    }

    return {
      provider: name,
      envVarName,
      configured: false,
      source: 'none' as const,
      maskedPreview: null,
      updatedAt: null,
    };
  });
}

export async function getEffectiveServerEnvWithDbKeys(baseEnv?: RuntimeEnv): Promise<Record<string, string>> {
  const merged: Record<string, string> = {};

  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') {
      merged[k] = v;
    }
  }

  if (baseEnv) {
    for (const [k, v] of Object.entries(baseEnv)) {
      if (typeof v === 'string') {
        merged[k] = v;
      }
    }
  }

  if (!isDatabaseConfigured(baseEnv)) {
    return merged;
  }

  if (cachedDbEnvOverrides && cachedDbEnvOverrides.expiresAt > Date.now()) {
    return { ...merged, ...cachedDbEnvOverrides.envMap };
  }

  try {
    const db = await ensureDatabaseReady(baseEnv);

    const res = await db.query<{ env_var_name: string; encrypted_key: string }>(
      `SELECT env_var_name, encrypted_key FROM server_provider_keys`,
    );

    const dbEnvMap: Record<string, string> = {};

    for (const row of res.rows) {
      const decrypted = decryptServerApiKey(row.encrypted_key, baseEnv);

      if (decrypted) {
        dbEnvMap[row.env_var_name] = decrypted;
      }
    }

    cachedDbEnvOverrides = {
      expiresAt: Date.now() + CACHE_TTL_MS,
      envMap: dbEnvMap,
    };

    return { ...merged, ...dbEnvMap };
  } catch {
    return merged;
  }
}
