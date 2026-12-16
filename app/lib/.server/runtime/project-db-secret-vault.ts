import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { resolveEnvVar, type RuntimeEnv } from '~/lib/.server/db/client';

/**
 * Server-side secret vault for isolated project databases.
 *
 * Phase 7 rule: "secret فقط server-side vault/runtime env باشد." Nothing in
 * this module may be imported from a browser bundle. Every helper here is
 * server-only by construction — it depends on `node:crypto` and on the
 * server env resolver.
 *
 * Two layers of protection:
 *
 * 1. **At rest** — secrets are encrypted with AES-256-GCM using a key derived
 *    from the server secret. The plaintext never touches the database.
 * 2. **In transit** — the runtime token is only ever handed out in its
 *    plaintext form to the isolated runtime bridge, and the stored copy is a
 *    SHA-256 hash for constant-time comparison.
 */

const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const HASH_ENCODING = 'hex';
const TOKEN_BYTES = 32;

export interface SealedSecret {
  /** Base64 payload of `iv:authTag:ciphertext`. */
  encrypted: string;

  /** SHA-256 of the plaintext, hex encoded. */
  hash: string;
}

export class SecretVaultUnavailableError extends Error {
  constructor(message = 'Project database secret vault is not configured on this server.') {
    super(message);
    this.name = 'SecretVaultUnavailableError';
  }
}

export class SecretDecryptionError extends Error {
  constructor(message = 'Stored project database secret could not be decrypted.') {
    super(message);
    this.name = 'SecretDecryptionError';
  }
}

function resolveVaultSecret(env?: RuntimeEnv): string | undefined {
  const raw =
    resolveEnvVar('CODEART_DB_SECRET_KEY', env)?.trim() ||
    resolveEnvVar('CODEART_SECRET_KEY', env)?.trim() ||
    resolveEnvVar('SESSION_SECRET', env)?.trim() ||
    '';

  return raw.length >= 16 ? raw : undefined;
}

function deriveKey(secret: string): Buffer {
  return createHash('sha256').update(`codeart:project-db:v1:${secret}`).digest();
}

export function isSecretVaultConfigured(env?: RuntimeEnv): boolean {
  return Boolean(resolveVaultSecret(env));
}

/** Encrypts a secret for storage. Throws when the vault is not configured. */
export function sealSecret(plaintext: string, env?: RuntimeEnv): SealedSecret {
  const secret = resolveVaultSecret(env);

  if (!secret) {
    throw new SecretVaultUnavailableError();
  }

  const iv = Buffer.from(randomBytes(12));
  const cipher = createCipheriv(ENCRYPTION_ALGORITHM, deriveKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = Buffer.from(cipher.getAuthTag());

  return {
    encrypted: [iv.toString('base64'), authTag.toString('base64'), ciphertext.toString('base64')].join(':'),
    hash: hashSecret(plaintext),
  };
}

/**
 * Decrypts a stored secret.
 *
 * A failure here is never silent: an instance whose secret cannot be read is
 * unusable, and the caller must report `blocked`/`unavailable` rather than
 * pretending the database works.
 */
export function openSecret(sealed: SealedSecret | { encrypted: string }, env?: RuntimeEnv): string {
  const secret = resolveVaultSecret(env);

  if (!secret) {
    throw new SecretVaultUnavailableError();
  }

  const parts = String(sealed.encrypted ?? '').split(':');

  if (parts.length !== 3) {
    throw new SecretDecryptionError('Stored project database secret has an unexpected format.');
  }

  const [ivRaw, authTagRaw, ciphertextRaw] = parts;

  try {
    const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, deriveKey(secret), Buffer.from(ivRaw, 'base64'));
    decipher.setAuthTag(Buffer.from(authTagRaw, 'base64'));

    return Buffer.concat([decipher.update(Buffer.from(ciphertextRaw, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    throw new SecretDecryptionError();
  }
}

export function hashSecret(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest(HASH_ENCODING);
}

/** Constant-time comparison of a candidate token against a stored hash. */
export function verifySecretHash(candidate: string, expectedHash: string): boolean {
  if (!candidate || !expectedHash) {
    return false;
  }

  const actual = Buffer.from(hashSecret(candidate), HASH_ENCODING);
  const expected = Buffer.from(expectedHash, HASH_ENCODING);

  if (actual.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(actual, expected);
}

export function generateRuntimeToken(): string {
  return Buffer.from(randomBytes(TOKEN_BYTES)).toString('base64url');
}

export function generateDatabasePassword(): string {
  return Buffer.from(randomBytes(TOKEN_BYTES)).toString('base64url');
}
