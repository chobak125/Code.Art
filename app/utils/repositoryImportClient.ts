import { getApiBaseUrl, getClientHeaders } from '~/lib/stores/auth';

export interface RepositoryImportClientFile {
  relativePath: string;
  bytes: Uint8Array;
}

export function detectRepositoryRootPrefix(paths: string[]): string {
  if (paths.length === 0) {
    return '';
  }

  const firstSegment = `${paths[0].split('/')[0]}/`;

  return paths.every((entry) => entry.startsWith(firstSegment)) ? firstSegment : '';
}

export function normalizeImportedPath(relativePath: string, rootPrefix = ''): string {
  const path = rootPrefix && relativePath.startsWith(rootPrefix) ? relativePath.slice(rootPrefix.length) : relativePath;
  const normalized = path.replace(/\\/g, '/');

  if (
    normalized.startsWith('/') ||
    /^[a-zA-Z]:\//.test(normalized) ||
    normalized.split('/').some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`Unsafe repository file path: ${relativePath}`);
  }

  return normalized;
}

export interface RepositoryImportClientResult {
  manifest: {
    workspaceId: string;
    source: 'folder' | 'zip' | 'git';
    sourceName: string;
    fileCount: number;
    totalBytes: number;
    files: Array<{ relativePath: string; size: number; revision: string; encoding: 'utf8' | 'base64' }>;
  };
  replacedWorkspace: boolean;
}

export interface RepositoryWorkspaceSummary {
  workspaceId: string;
  source: 'folder' | 'zip' | 'git';
  sourceName: string;
  createdAt: string;
  fileCount: number;
  totalBytes: number;
  manifestRevision: string;
  hasRollback: boolean;
}

export async function listRepositoryWorkspaces(): Promise<RepositoryWorkspaceSummary[]> {
  const response = await fetch(`${getApiBaseUrl()}/api/repository-import`, {
    credentials: 'same-origin',
    headers: getClientHeaders(),
  });
  const body = (await response.json().catch(() => ({}))) as {
    workspaces?: RepositoryWorkspaceSummary[];
    message?: string;
  };

  if (!response.ok) {
    throw new Error(body.message || `Workspace listing failed (${response.status})`);
  }

  return body.workspaces || [];
}

export async function manageRepositoryWorkspace(action: 'rollback' | 'cleanup', workspaceId: string): Promise<void> {
  const response = await fetch(`${getApiBaseUrl()}/api/repository-import`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
    body: JSON.stringify({ action, workspaceId }),
  });

  const body = (await response.json().catch(() => ({}))) as { message?: string };

  if (!response.ok) {
    throw new Error(body.message || `Workspace ${action} failed (${response.status})`);
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';

  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }

  return btoa(binary);
}

function isText(bytes: Uint8Array): boolean {
  const sample = bytes.subarray(0, Math.min(bytes.length, 1024));

  return !sample.some((byte) => byte === 0 || (byte < 32 && byte !== 9 && byte !== 10 && byte !== 13));
}

function createWorkspaceId(): string {
  if (typeof localStorage !== 'undefined') {
    const activeId = localStorage.getItem('codeart.activeRepositoryWorkspaceId');

    if (activeId) {
      return activeId;
    }
  }

  return `repo-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

export async function importRepositoryFiles(input: {
  source: 'folder' | 'zip' | 'git';
  sourceName: string;
  files: RepositoryImportClientFile[];
  workspaceId?: string;
}): Promise<RepositoryImportClientResult> {
  const files = await Promise.all(
    input.files.map(async ({ relativePath, bytes }) => {
      const text = isText(bytes);

      return {
        relativePath,
        content: text ? new TextDecoder().decode(bytes) : bytesToBase64(bytes),
        encoding: text ? ('utf8' as const) : ('base64' as const),
        size: bytes.byteLength,
      };
    }),
  );

  const workspaceId = input.workspaceId || createWorkspaceId();
  const uploadId = `upload-${crypto.randomUUID().replace(/-/g, '')}`;

  const request = async (body: unknown) => {
    const response = await fetch(`${getApiBaseUrl()}/api/repository-import`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...getClientHeaders() },
      body: JSON.stringify(body),
    });

    const bodyResult = (await response.json().catch(() => ({}))) as RepositoryImportClientResult & { message?: string };

    if (!response.ok) {
      throw new Error(bodyResult.message || `Repository import failed (${response.status})`);
    }

    return bodyResult;
  };

  await request({
    action: 'begin-upload',
    uploadId,
    workspaceId,
    source: input.source,
    sourceName: input.sourceName,
    files: files.map(({ relativePath, size, encoding }) => ({ relativePath, size, encoding })),
  });

  const chunkBytes = 4 * 1024 * 1024;

  for (const file of files) {
    const bytes =
      file.encoding === 'base64'
        ? Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0))
        : new TextEncoder().encode(file.content);

    const totalChunks = Math.max(1, Math.ceil(bytes.byteLength / chunkBytes));

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
      const chunk = bytes.subarray(chunkIndex * chunkBytes, Math.min(bytes.byteLength, (chunkIndex + 1) * chunkBytes));
      await request({
        action: 'upload-chunk',
        uploadId,
        relativePath: file.relativePath,
        chunkIndex,
        totalChunks,
        contentBase64: bytesToBase64(chunk),
      });
    }
  }

  const body = await request({ action: 'finalize-upload', uploadId });

  return body;
}
