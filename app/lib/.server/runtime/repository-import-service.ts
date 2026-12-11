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

function safeWorkspaceId(workspaceId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(workspaceId)) {
    throw new Error('شناسه workspace نامعتبر است.');
  }

  return workspaceId;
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
