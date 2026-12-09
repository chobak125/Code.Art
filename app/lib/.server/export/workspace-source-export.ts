import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { getWorkspaceHostDir } from '~/lib/.server/runtime/workspace-paths';
import {
  isSecretWorkspacePath,
  normalizeWorkspaceRelativePath,
} from '~/lib/orchestrator/workspace-continuation-contract';

const MAX_FILES = 4000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 24 * 1024 * 1024;
const EXCLUDED_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.vite', '.cache', '.turbo']);
const SECRET_NAME = /(?:^|\/)(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx|crt|cer|jks)|id_rsa(?:\.pub)?)$/i;

export interface WorkspaceSourceExportResult {
  archive: Uint8Array;
  fileCount: number;
  totalBytes: number;
  excludedCount: number;
  sourceRevision: string;
  archiveId: string;
}

function isExcluded(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  const segments = normalized.split('/');

  return (
    SECRET_NAME.test(normalized) ||
    isSecretWorkspacePath(normalized) ||
    segments.some((segment) => EXCLUDED_DIRS.has(segment))
  );
}

function revisionFor(entries: Array<{ path: string; hash: string; size: number }>): string {
  return createHash('sha256')
    .update(entries.map((entry) => `${entry.path}\0${entry.hash}\0${entry.size}`).join('\n'))
    .digest('hex');
}

export async function buildWorkspaceSourceExport(input: {
  ownerKey: string;
  workspaceId: string;
  env?: RuntimeEnv;
}): Promise<WorkspaceSourceExportResult> {
  const root = path.resolve(getWorkspaceHostDir(input.ownerKey, input.workspaceId, input.env));
  const zip = new JSZip();
  const entries: Array<{ path: string; hash: string; size: number }> = [];

  let totalBytes = 0;
  let excludedCount = 0;

  async function walk(directory: string): Promise<void> {
    const dirEntries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);

    for (const entry of dirEntries) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).replace(/\\/g, '/');

      if (entry.isSymbolicLink() || isExcluded(relative)) {
        excludedCount++;
        continue;
      }

      if (entries.length >= MAX_FILES) {
        throw new Error('تعداد فایل‌های خروجی پروژه از سقف مجاز بیشتر است.');
      }

      if (entry.isDirectory()) {
        await walk(absolute);
        continue;
      }

      if (!entry.isFile()) {
        excludedCount++;
        continue;
      }

      const safeRelative = normalizeWorkspaceRelativePath(relative);
      const stat = await fs.stat(absolute);

      if (stat.size > MAX_FILE_BYTES || totalBytes + stat.size > MAX_TOTAL_BYTES) {
        throw new Error(`فایل خروجی بیش از سقف مجاز است: ${safeRelative}`);
      }

      const content = await fs.readFile(absolute);
      const hash = createHash('sha256').update(content).digest('hex');
      entries.push({ path: safeRelative, hash, size: content.byteLength });
      totalBytes += content.byteLength;
      zip.file(safeRelative, content);
    }
  }

  await walk(root);

  if (entries.length === 0) {
    throw new Error('برای خروجی گرفتن، پروژه باید حداقل یک فایل مجاز داشته باشد.');
  }

  entries.sort((a, b) => a.path.localeCompare(b.path));

  const sourceRevision = revisionFor(entries);
  const archiveId = randomUUID();

  zip.file(
    'CODEART_EXPORT_MANIFEST.json',
    JSON.stringify(
      {
        version: 1,
        archiveId,
        ownerScoped: true,
        workspaceId: input.workspaceId,
        sourceRevision,
        fileCount: entries.length,
        totalBytes,
        excludedCount,
        files: entries,
      },
      null,
      2,
    ),
  );

  const archive = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { archive, fileCount: entries.length, totalBytes, excludedCount, sourceRevision, archiveId };
}
