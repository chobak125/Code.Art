export const REPOSITORY_IMPORT_VERSION = 1 as const;

export const REPOSITORY_IMPORT_LIMITS = {
  maxFiles: 4_000,
  maxFileBytes: 16 * 1024 * 1024,
  maxTotalBytes: 512 * 1024 * 1024,
  maxPathBytes: 1_024,
} as const;

export type RepositoryImportSource = 'folder' | 'zip' | 'git';

export interface RepositoryImportFile {
  relativePath: string;
  content: string;
  encoding: 'utf8' | 'base64';
  size: number;
}

export interface RepositoryImportManifestFile {
  relativePath: string;
  size: number;
  revision: string;
  encoding: 'utf8' | 'base64';
}

export interface RepositoryImportManifest {
  version: typeof REPOSITORY_IMPORT_VERSION;
  workspaceId: string;
  source: RepositoryImportSource;
  sourceName: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
  files: RepositoryImportManifestFile[];
}

export function normalizeRepositoryRelativePath(relativePath: string): string {
  const raw = String(relativePath || '');

  if (raw.includes('\0')) {
    throw new Error('مسیر فایل شامل کاراکتر غیرمجاز است.');
  }

  const normalized = raw.replace(/\\/g, '/').trim();
  const segments = normalized.split('/');

  if (
    !normalized ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:\//.test(normalized) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`مسیر نسبی repository نامعتبر است: ${relativePath || '(empty)'}`);
  }

  if (new TextEncoder().encode(normalized).byteLength > REPOSITORY_IMPORT_LIMITS.maxPathBytes) {
    throw new Error(`مسیر فایل بیش از سقف مجاز است: ${normalized}`);
  }

  return normalized;
}

export function isRepositoryImportIgnored(relativePath: string): boolean {
  const segments = relativePath.split('/');
  const basename = segments.at(-1)?.toLowerCase() || '';

  return (
    segments.some((segment) => segment === '.git' || segment === 'node_modules') ||
    basename === '.ds_store' ||
    basename.endsWith('.log')
  );
}
