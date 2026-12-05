import { safeStorage } from 'electron';
import { store } from './store';

const VAULT_PREFIX = 'vault:v1:';

function encryptString(plain: string): string {
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const buf = safeStorage.encryptString(plain);
      return `enc:${Buffer.from(buf).toString('base64')}`;
    }
  } catch {
    /* fallback below when OS keyring is unavailable in headless/CI */
  }

  return `plain:${Buffer.from(plain, 'utf8').toString('base64')}`;
}

function decryptString(encoded: string): string | null {
  if (encoded.startsWith('enc:')) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        const buf = Buffer.from(encoded.slice(4), 'base64');
        return safeStorage.decryptString(buf);
      }
    } catch {
      return null;
    }
  }

  if (encoded.startsWith('plain:')) {
    return Buffer.from(encoded.slice(6), 'base64').toString('utf8');
  }

  return null;
}

export function saveVaultSecret(key: string, value: string | null): void {
  const fullKey = `${VAULT_PREFIX}${key}`;

  if (value === null || value === '') {
    store.delete(fullKey);
    return;
  }

  store.set(fullKey, encryptString(value));
}

export function readVaultSecret(key: string): string | null {
  const raw = store.get(`${VAULT_PREFIX}${key}`);

  if (typeof raw !== 'string') {
    return null;
  }

  return decryptString(raw);
}

export function saveLocalApiKeys(apiKeys: Record<string, string>): void {
  saveVaultSecret('apiKeysJson', JSON.stringify(apiKeys));
}

export function readLocalApiKeys(): Record<string, string> {
  const raw = readVaultSecret('apiKeysJson');

  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}
