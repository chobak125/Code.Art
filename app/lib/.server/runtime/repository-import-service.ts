import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { getWorkspaceHostDir } from './workspace-paths';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import {
  isRepositoryImportIgnored,
  normalizeRepositoryRelativePath,
  REPOSITORY_IMPORT_LIMITS,
  type RepositoryImportFile,
  type RepositoryImportManifest,
  type RepositoryImportSource,
} from '~/lib/orchestrator/repository-import-contract';

export interface RepositoryImportInput {
  ownerKey: string;
  workspaceId: string;
  source: RepositoryImportSource;
  sourceName: string;
  files: RepositoryImportFile[];
  env?: RuntimeEnv;
}

export interface RepositoryImportResult {
  manifest: RepositoryImportManifest;
  replacedWorkspace: boolean;
}

export interface RepositoryWorkspaceSummary {
  workspaceId: string;
  source: RepositoryImportSource;
  sourceName: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
  manifestRevision: string;
  hasRollback: boolean;
}

const MANIFEST_PATH = '.codeart/repository-import.json';
const ROLLBACK_DIR = '.codeart/rollback';
const UPLOADS_DIR = '.codeart/repository-import-uploads';
const UPLOAD_TTL_MS = 24 * 60 * 60 * 1000;

export interface RepositoryImportUploadFile {
  relativePath: string;
  size: number;
  encoding: 'utf8' | 'base64';
}

export interface RepositoryImportUploadInput {
  ownerKey: string;
  uploadId: string;
  workspaceId: string;
  source: RepositoryImportSource;
  sourceName: string;
  files: RepositoryImportUploadFile[];
  env?: RuntimeEnv;
}

function safeWorkspaceId(workspaceId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(workspaceId)) {
    throw new Error('شناسه workspace نامعتبر است.');
  }

  return workspaceId;
}

function safeUploadId(uploadId: string): string {
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(uploadId)) {
    throw new Error('شناسه upload نامعتبر است.');
  }

  return uploadId;
}

function getUploadDir(ownerKey: string, uploadId: string, env?: RuntimeEnv): string {
  return path.join(path.dirname(getWorkspaceHostDir(ownerKey, 'default', env)), UPLOADS_DIR, safeUploadId(uploadId));
}

function getUploadsRoot(ownerKey: string, env?: RuntimeEnv): string {
  return path.join(path.dirname(getWorkspaceHostDir(ownerKey, 'default', env)), UPLOADS_DIR);
}

function uploadFileKey(relativePath: string): string {
  return createHash('sha256').update(relativePath).digest('hex');
}

function getManifestRevision(manifest: RepositoryImportManifest): string {
  return createHash('sha256')
    .update(manifest.files.map((file) => `${file.relativePath}:${file.revision}`).join('|'))
    .digest('hex');
}

function decodeFile(file: RepositoryImportFile): Buffer {
  if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > REPOSITORY_IMPORT_LIMITS.maxFileBytes) {
    throw new Error(`اندازه فایل نامعتبر یا بیش از سقف مجاز است: ${file.relativePath}`);
  }

  const bytes = file.encoding === 'base64' ? Buffer.from(file.content, 'base64') : Buffer.from(file.content, 'utf8');

  if (bytes.byteLength !== file.size) {
    throw new Error(`اندازه اعلام‌شده با محتوای فایل یکسان نیست: ${file.relativePath}`);
  }

  return bytes;
}

async function removeIfExists(target: string): Promise<void> {
  await fs.rm(target, { recursive: true, force: true }).catch(() => undefined);
}

export async function importRepository(input: RepositoryImportInput): Promise<RepositoryImportResult> {
  const workspaceId = safeWorkspaceId(input.workspaceId);
  const workspaceDir = path.resolve(getWorkspaceHostDir(input.ownerKey, workspaceId, input.env));
  const parentDir = path.dirname(workspaceDir);
  const stagingDir = path.join(parentDir, `.staging-${workspaceId}-${randomUUID()}`);
  const backupDir = path.join(parentDir, ROLLBACK_DIR, workspaceId, `${Date.now()}-${randomUUID()}`);
  const seenPaths = new Set<string>();
  const manifestFiles: RepositoryImportManifest['files'] = [];

  let totalBytes = 0;
  let committed = false;

  if (input.files.length > REPOSITORY_IMPORT_LIMITS.maxFiles) {
    throw new Error(`تعداد فایل‌های repository از سقف مجاز (${REPOSITORY_IMPORT_LIMITS.maxFiles}) بیشتر است.`);
  }

  await fs.mkdir(parentDir, { recursive: true });
  await removeIfExists(stagingDir);
  await fs.mkdir(stagingDir, { recursive: true });

  try {
    for (const file of input.files) {
      const relativePath = normalizeRepositoryRelativePath(file.relativePath);

      if (isRepositoryImportIgnored(relativePath)) {
        continue;
      }

      if (seenPaths.has(relativePath)) {
        throw new Error(`مسیر فایل تکراری است: ${relativePath}`);
      }

      seenPaths.add(relativePath);

      const bytes = decodeFile({ ...file, relativePath });
      totalBytes += bytes.byteLength;

      if (totalBytes > REPOSITORY_IMPORT_LIMITS.maxTotalBytes) {
        throw new Error(`حجم کل repository از سقف مجاز (${REPOSITORY_IMPORT_LIMITS.maxTotalBytes} بایت) بیشتر است.`);
      }

      const target = path.resolve(stagingDir, relativePath);

      if (target !== stagingDir && !target.startsWith(stagingDir + path.sep)) {
        throw new Error(`مسیر فایل خارج از staging است: ${relativePath}`);
      }

      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, bytes, { flag: 'wx' });
      manifestFiles.push({
        relativePath,
        size: bytes.byteLength,
        revision: createHash('sha256').update(bytes).digest('hex'),
        encoding: file.encoding,
      });
    }

    if (manifestFiles.length === 0) {
      throw new Error('repository باید حداقل یک فایل مجاز داشته باشد.');
    }

    manifestFiles.sort((a, b) => a.relativePath.localeCompare(b.relativePath));

    const manifest: RepositoryImportManifest = {
      version: 1,
      workspaceId,
      source: input.source,
      sourceName: input.sourceName.slice(0, 300),
      createdAt: new Date().toISOString(),
      fileCount: manifestFiles.length,
      totalBytes,
      files: manifestFiles,
    };

    const manifestTarget = path.join(stagingDir, MANIFEST_PATH);
    await fs.mkdir(path.dirname(manifestTarget), { recursive: true });
    await fs.writeFile(manifestTarget, JSON.stringify(manifest, null, 2), 'utf8');

    const existing = await fs.stat(workspaceDir).catch(() => null);

    if (existing) {
      await fs.mkdir(path.dirname(backupDir), { recursive: true });
      await fs.rename(workspaceDir, backupDir);
    }

    try {
      await fs.rename(stagingDir, workspaceDir);
      committed = true;
    } catch (error) {
      if (existing) {
        await fs.rename(backupDir, workspaceDir).catch(() => undefined);
      }

      throw error;
    }

    return { manifest, replacedWorkspace: Boolean(existing) };
  } finally {
    if (!committed) {
      await removeIfExists(stagingDir);
    }

    if (!committed) {
      await removeIfExists(backupDir);
    }
  }
}

export async function beginRepositoryImportUpload(input: RepositoryImportUploadInput): Promise<void> {
  await cleanupRepositoryImportUploads(input.ownerKey, input.env);

  const uploadDir = getUploadDir(input.ownerKey, input.uploadId, input.env);

  const normalizedFiles = input.files.map((file) => ({
    ...file,
    relativePath: normalizeRepositoryRelativePath(file.relativePath),
  }));

  const unique = new Set(normalizedFiles.map((file) => file.relativePath));

  if (
    unique.size !== normalizedFiles.length ||
    normalizedFiles.length === 0 ||
    normalizedFiles.length > REPOSITORY_IMPORT_LIMITS.maxFiles
  ) {
    throw new Error('فهرست فایل‌های upload نامعتبر یا تکراری است.');
  }

  const totalBytes = normalizedFiles.reduce((sum, file) => sum + file.size, 0);

  if (
    normalizedFiles.some(
      (file) => !Number.isSafeInteger(file.size) || file.size < 0 || file.size > REPOSITORY_IMPORT_LIMITS.maxFileBytes,
    ) ||
    totalBytes > REPOSITORY_IMPORT_LIMITS.maxTotalBytes
  ) {
    throw new Error('حجم فایل‌های upload از سقف مجاز بیشتر است.');
  }

  await fs.rm(uploadDir, { recursive: true, force: true });
  await fs.mkdir(uploadDir, { recursive: true });
  await fs.writeFile(
    path.join(uploadDir, 'metadata.json'),
    JSON.stringify({
      workspaceId: safeWorkspaceId(input.workspaceId),
      source: input.source,
      sourceName: input.sourceName.slice(0, 300),
      files: normalizedFiles,
    }),
    'utf8',
  );
}

export async function writeRepositoryImportChunk(input: {
  ownerKey: string;
  uploadId: string;
  relativePath: string;
  chunkIndex: number;
  totalChunks: number;
  contentBase64: string;
  env?: RuntimeEnv;
}): Promise<void> {
  const relativePath = normalizeRepositoryRelativePath(input.relativePath);

  if (
    !Number.isInteger(input.chunkIndex) ||
    input.chunkIndex < 0 ||
    !Number.isInteger(input.totalChunks) ||
    input.totalChunks < 1 ||
    input.chunkIndex >= input.totalChunks
  ) {
    throw new Error('شماره chunk نامعتبر است.');
  }

  const bytes = Buffer.from(input.contentBase64, 'base64');
  const uploadDir = getUploadDir(input.ownerKey, input.uploadId, input.env);

  const metadata = JSON.parse(await fs.readFile(path.join(uploadDir, 'metadata.json'), 'utf8')) as {
    files: RepositoryImportUploadFile[];
  };

  const declared = metadata.files.find((file) => file.relativePath === relativePath);

  if (!declared) {
    throw new Error(`فایل در metadata upload اعلام نشده است: ${relativePath}`);
  }

  if (
    bytes.byteLength > 4 * 1024 * 1024 ||
    bytes.byteLength > declared.size ||
    input.totalChunks > Math.max(1, Math.min(1024, declared.size))
  ) {
    throw new Error('اندازه chunk از سقف مجاز بیشتر است.');
  }

  const key = uploadFileKey(relativePath);
  const fileDir = path.join(uploadDir, 'chunks', key);

  const existingMetaRaw = await fs
    .readFile(path.join(fileDir, 'meta.json'), 'utf8')
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        return null;
      }

      throw error;
    });

  const existingMeta = existingMetaRaw ? (JSON.parse(existingMetaRaw) as { totalChunks: number }) : null;

  if (existingMeta && existingMeta.totalChunks !== input.totalChunks) {
    throw new Error(`تعداد chunkهای فایل تغییر کرده است: ${relativePath}`);
  }

  await fs.mkdir(fileDir, { recursive: true });

  const partPath = path.join(fileDir, `${input.chunkIndex}.part`);

  const existingPart = await fs.readFile(partPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      return null;
    }

    throw error;
  });

  if (
    existingPart &&
    (existingPart.byteLength !== bytes.byteLength || existingPart.some((byte, index) => byte !== bytes[index]))
  ) {
    throw new Error(`ارسال دوباره chunk با محتوای متفاوت مجاز نیست: ${relativePath}`);
  }

  if (!existingPart) {
    await fs.writeFile(partPath, bytes, { flag: 'wx' });
  }

  await fs.writeFile(path.join(fileDir, 'meta.json'), JSON.stringify({ relativePath, totalChunks: input.totalChunks }));
}

export async function cleanupRepositoryImportUploads(
  ownerKey: string,
  env?: RuntimeEnv,
  maxAgeMs = UPLOAD_TTL_MS,
): Promise<number> {
  const uploadsRoot = getUploadsRoot(ownerKey, env);
  const entries = await fs.readdir(uploadsRoot, { withFileTypes: true }).catch(() => []);
  const cutoff = Date.now() - maxAgeMs;

  let removed = 0;

  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }

    const uploadDir = path.join(uploadsRoot, entry.name);
    const stats = await fs.stat(uploadDir).catch(() => null);

    if (stats && stats.mtimeMs < cutoff) {
      await fs.rm(uploadDir, { recursive: true, force: true });
      removed += 1;
    }
  }

  return removed;
}

export async function finalizeRepositoryImportUpload(
  ownerKey: string,
  uploadId: string,
  env?: RuntimeEnv,
): Promise<RepositoryImportResult> {
  const uploadDir = getUploadDir(ownerKey, uploadId, env);
  const metadataPath = path.join(uploadDir, 'metadata.json');

  const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8')) as {
    workspaceId: string;
    source: RepositoryImportSource;
    sourceName: string;

    files: RepositoryImportUploadFile[];
  };

  if (
    !metadata.workspaceId ||
    !Array.isArray(metadata.files) ||
    metadata.files.length === 0 ||
    metadata.files.length > REPOSITORY_IMPORT_LIMITS.maxFiles
  ) {
    throw new Error('metadata upload نامعتبر است.');
  }

  const files: RepositoryImportFile[] = [];

  try {
    for (const file of metadata.files) {
      const fileDir = path.join(uploadDir, 'chunks', uploadFileKey(file.relativePath));

      const chunkMeta = JSON.parse(await fs.readFile(path.join(fileDir, 'meta.json'), 'utf8')) as {
        relativePath: string;
        totalChunks: number;
      };

      if (
        chunkMeta.relativePath !== file.relativePath ||
        !Number.isInteger(chunkMeta.totalChunks) ||
        chunkMeta.totalChunks < 1
      ) {
        throw new Error(`metadata chunkهای فایل نامعتبر است: ${file.relativePath}`);
      }

      const chunks: Buffer[] = [];

      for (let index = 0; index < chunkMeta.totalChunks; index++) {
        chunks.push(await fs.readFile(path.join(fileDir, `${index}.part`)));
      }

      const bytes = Buffer.concat(chunks);

      if (bytes.byteLength !== file.size) {
        throw new Error(`chunkهای فایل کامل نیستند: ${file.relativePath}`);
      }

      files.push({
        relativePath: file.relativePath,
        content: bytes.toString('base64'),
        encoding: 'base64',
        size: bytes.byteLength,
      });
    }

    return await importRepository({
      ownerKey,
      workspaceId: metadata.workspaceId,
      source: metadata.source,
      sourceName: metadata.sourceName,
      files,
      env,
    });
  } finally {
    await fs.rm(uploadDir, { recursive: true, force: true });
  }
}

export async function readRepositoryImportManifest(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<RepositoryImportManifest | null> {
  const safeId = safeWorkspaceId(workspaceId);
  const root = path.resolve(getWorkspaceHostDir(ownerKey, safeId, env));
  const raw = await fs.readFile(path.join(root, MANIFEST_PATH), 'utf8').catch(() => null);

  if (!raw) {
    return null;
  }

  return JSON.parse(raw) as RepositoryImportManifest;
}

export async function listRepositoryWorkspaces(
  ownerKey: string,
  env?: RuntimeEnv,
): Promise<RepositoryWorkspaceSummary[]> {
  const ownerDir = path.dirname(getWorkspaceHostDir(ownerKey, 'default', env));
  const entries = await fs.readdir(ownerDir, { withFileTypes: true }).catch(() => []);
  const summaries: RepositoryWorkspaceSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) {
      continue;
    }

    const manifest = await readRepositoryImportManifest(ownerKey, entry.name, env);

    if (!manifest) {
      continue;
    }

    const rollbackRoot = path.join(
      path.dirname(getWorkspaceHostDir(ownerKey, entry.name, env)),
      ROLLBACK_DIR,
      entry.name,
    );

    const rollbackEntries = await fs.readdir(rollbackRoot).catch(() => []);

    summaries.push({
      workspaceId: manifest.workspaceId,
      source: manifest.source,
      sourceName: manifest.sourceName,
      createdAt: manifest.createdAt,
      fileCount: manifest.fileCount,
      totalBytes: manifest.totalBytes,
      manifestRevision: getManifestRevision(manifest),
      hasRollback: rollbackEntries.length > 0,
    });
  }

  return summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function rollbackRepositoryWorkspace(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<RepositoryImportManifest> {
  const safeId = safeWorkspaceId(workspaceId);
  const workspaceDir = path.resolve(getWorkspaceHostDir(ownerKey, safeId, env));
  const rollbackRoot = path.join(path.dirname(workspaceDir), ROLLBACK_DIR, safeId);

  const candidates = (await fs.readdir(rollbackRoot, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .reverse();

  const previousDir = candidates[0] ? path.join(rollbackRoot, candidates[0]) : null;

  if (!previousDir) {
    throw new Error('نسخه قبلی برای rollback این workspace وجود ندارد.');
  }

  const swapDir = path.join(path.dirname(workspaceDir), `.rollback-swap-${safeId}-${randomUUID()}`);
  await fs.rename(workspaceDir, swapDir);

  try {
    await fs.rename(previousDir, workspaceDir);
    await fs.rm(swapDir, { recursive: true, force: true });
  } catch (error) {
    await fs.rename(swapDir, workspaceDir).catch(() => undefined);
    throw error;
  }

  const manifest = await readRepositoryImportManifest(ownerKey, safeId, env);

  if (!manifest) {
    throw new Error('manifest نسخه rollback شده پیدا نشد.');
  }

  return manifest;
}

export async function cleanupRepositoryWorkspace(
  ownerKey: string,
  workspaceId: string,
  env?: RuntimeEnv,
): Promise<void> {
  const safeId = safeWorkspaceId(workspaceId);
  await fs.rm(path.resolve(getWorkspaceHostDir(ownerKey, safeId, env)), {
    recursive: true,
    force: true,
  });
  await fs.rm(path.join(path.dirname(getWorkspaceHostDir(ownerKey, safeId, env)), ROLLBACK_DIR, safeId), {
    recursive: true,
    force: true,
  });
}
