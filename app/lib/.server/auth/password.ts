import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const SCRYPT_COST = 16384;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELISM = 1;

export function hashPassword(password: string): string {
  if (!password || password.length < 6) {
    throw new Error('رمز عبور باید حداقل ۶ کاراکتر باشد');
  }

  const salt = Buffer.from(randomBytes(16)).toString('hex');

  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_COST,
    r: SCRYPT_BLOCK_SIZE,
    p: SCRYPT_PARALLELISM,
  });

  return `scrypt:${SCRYPT_COST}:${SCRYPT_BLOCK_SIZE}:${SCRYPT_PARALLELISM}:${salt}:${Buffer.from(derived).toString('hex')}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');

  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }

  const cost = Number(parts[1]);
  const blockSize = Number(parts[2]);
  const parallelism = Number(parts[3]);
  const salt = parts[4];
  const expectedHex = parts[5];

  if (!salt || !expectedHex || !Number.isFinite(cost) || !Number.isFinite(blockSize) || !Number.isFinite(parallelism)) {
    return false;
  }

  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: cost,
    r: blockSize,
    p: parallelism,
  });

  const expected = Buffer.from(expectedHex, 'hex');

  if (derived.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(derived, expected);
}

export function generateOpaqueToken(byteLength = 32): string {
  return Buffer.from(randomBytes(byteLength))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function hashSessionToken(token: string, secret?: string): string {
  const effectiveSecret = secret || process.env.SESSION_SECRET || 'codeart-dev-session-secret';

  return createHash('sha256').update(`${effectiveSecret}:${token}`).digest('hex');
}
