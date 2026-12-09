import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { computeDirectorySizeBytes, resolveSafeWorkspacePath } from './workspace-paths';
import {
  createWorkspaceManifest,
  isSecretWorkspacePath,
  normalizeWorkspaceRelativePath,
  planWorkspaceContinuation,
  type WorkspaceContinuationFile,
  type WorkspaceContinuationSnapshot,
  type WorkspaceFileRevision,
  type WorkspaceManifest,
} from '~/lib/orchestrator/workspace-continuation-contract';

const IGNORED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.vite', '.cache', '.turbo']);
const MAX_FILES = 250;
const MAX_TOTAL_BYTES = 3 * 1024 * 1024;
const MAX_FILE_BYTES = 512 * 1024;

function revisionForBuffer(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export async function readWorkspaceContinuationSnapshot(workspaceDir: string): Promise<WorkspaceContinuationSnapshot> {
  const root = path.resolve(workspaceDir);
  const files: WorkspaceContinuationFile[] = [];
  const revisions: WorkspaceFileRevision[] = [];

  let totalBytes = 0;
  let complete = true;

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);

    for (const entry of entries) {
      if (files.length >= MAX_FILES || totalBytes >= MAX_TOTAL_BYTES) {
        complete = false;
        return;
      }

      if (entry.isSymbolicLink() || IGNORED_DIRS.has(entry.name)) {
        continue;
      }

      const absolutePath = path.join(dir, entry.name);
      const relativePath = path.relative(root, absolutePath).replace(/\\/g, '/');

      if (entry.isDirectory()) {
        await walk(absolutePath);
        continue;
      }

      if (!entry.isFile() || isSecretWorkspacePath(relativePath)) {
        continue;
      }

      const stat = await fs.stat(absolutePath).catch(() => null);

      if (!stat) {
        continue;
      }

      if (stat.size > MAX_FILE_BYTES || totalBytes + stat.size > MAX_TOTAL_BYTES) {
        complete = false;
        continue;
      }

      const buffer = Buffer.from(await fs.readFile(absolutePath));
      const isBinary = buffer.includes(0);
      totalBytes += buffer.byteLength;
      files.push({
        relativePath,
        content: isBinary ? buffer.toString('base64') : buffer.toString('utf8'),
        isBinary,
      });
      revisions.push({
        relativePath,
        revision: revisionForBuffer(buffer),
        size: buffer.byteLength,
        isBinary,
      });
    }
  }

  await walk(root);

  return { files, manifest: createWorkspaceManifest(revisions, complete) };
}

export function validateContinuationSnapshot(snapshot: WorkspaceContinuationSnapshot): WorkspaceContinuationSnapshot {
  const seenPaths = new Set<string>();

  const revisions = snapshot.files.map((file) => {
    const relativePath = normalizeWorkspaceRelativePath(file.relativePath);

    if (isSecretWorkspacePath(relativePath)) {
      throw new Error(`فایل غیرمجاز در همگام‌سازی: ${file.relativePath || '(empty)'}`);
    }

    if (seenPaths.has(relativePath)) {
      throw new Error(`مسیر تکراری در snapshot همگام‌سازی: ${relativePath}`);
    }

    seenPaths.add(relativePath);

    const buffer = Buffer.from(file.content, file.isBinary ? 'base64' : 'utf8');

    if (buffer.byteLength > MAX_FILE_BYTES) {
      throw new Error(`فایل برای همگام‌سازی بیش از حد بزرگ است: ${file.relativePath}`);
    }

    return {
      relativePath,
      revision: revisionForBuffer(buffer),
      size: buffer.byteLength,
      isBinary: file.isBinary,
    };
  });

  const totalBytes = revisions.reduce((sum, file) => sum + file.size, 0);

  if (revisions.length > MAX_FILES || totalBytes > MAX_TOTAL_BYTES) {
    throw new Error('حجم snapshot همگام‌سازی بیش از حد مجاز است.');
  }

  return {
    files: snapshot.files.map((file, index) => ({ ...file, relativePath: revisions[index].relativePath })),
    manifest: createWorkspaceManifest(revisions, Boolean(snapshot.manifest.complete)),
  };
}

export async function pushWorkspaceContinuation(input: {
  workspaceDir: string;
  baseManifest?: WorkspaceManifest | null;
  localSnapshot: WorkspaceContinuationSnapshot;
  maxWorkspaceBytes?: number;
}): Promise<{ snapshot: WorkspaceContinuationSnapshot; appliedPaths: string[] }> {
  const localSnapshot = validateContinuationSnapshot(input.localSnapshot);
  const serverSnapshot = await readWorkspaceContinuationSnapshot(input.workspaceDir);

  const plan = planWorkspaceContinuation({
    base: input.baseManifest,
    local: localSnapshot.manifest,
    server: serverSnapshot.manifest,
  });

  if (plan.conflicts.length > 0) {
    const error = new Error('تغییرات محلی و سرور با هم تعارض دارند؛ هیچ فایلی بازنویسی نشد.');
    Object.assign(error, { code: 'WORKSPACE_CONFLICT', conflicts: plan.conflicts });
    throw error;
  }

  const localFiles = new Map(localSnapshot.files.map((file) => [file.relativePath, file]));
  const appliedPaths: string[] = [];
  const backups = new Map<string, Buffer | null>();

  let projectedSize = await computeDirectorySizeBytes(input.workspaceDir);

  for (const relativePath of plan.localChanged) {
    const target = resolveSafeWorkspacePath(input.workspaceDir, relativePath).hostPath;
    const existing = await fs.readFile(target).catch(() => null);
    backups.set(target, existing);
    projectedSize -= existing?.byteLength ?? 0;

    const file = localFiles.get(relativePath);

    if (file) {
      projectedSize += Buffer.from(file.content, file.isBinary ? 'base64' : 'utf8').byteLength;
    }
  }

  if (input.maxWorkspaceBytes !== undefined && projectedSize > input.maxWorkspaceBytes) {
    throw new Error('همگام‌سازی از سقف فضای مجاز پروژه عبور می‌کند؛ هیچ فایلی تغییر نکرد.');
  }

  try {
    for (const relativePath of plan.localChanged) {
      const file = localFiles.get(relativePath);
      const target = resolveSafeWorkspacePath(input.workspaceDir, relativePath).hostPath;

      if (!file) {
        if (localSnapshot.manifest.complete) {
          await fs.rm(target, { force: true });
          appliedPaths.push(relativePath);
        }

        continue;
      }

      const buffer = Buffer.from(file.content, file.isBinary ? 'base64' : 'utf8');
      await fs.mkdir(path.dirname(target), { recursive: true });

      const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(temp, buffer);
      await fs.rename(temp, target).catch(async () => {
        await fs.rm(target, { force: true });
        await fs.rename(temp, target);
      });
      appliedPaths.push(relativePath);
    }
  } catch (error) {
    await Promise.all(
      [...backups.entries()].map(async ([target, content]) => {
        if (content === null) {
          await fs.rm(target, { force: true });
        } else {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.writeFile(target, content);
        }
      }),
    );
    throw error;
  }

  return { snapshot: await readWorkspaceContinuationSnapshot(input.workspaceDir), appliedPaths };
}
