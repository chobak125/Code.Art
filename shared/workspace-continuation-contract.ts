export const WORKSPACE_CONTINUATION_VERSION = 1 as const;

export interface WorkspaceFileRevision {
  relativePath: string;
  revision: string;
  size: number;
  isBinary: boolean;
}

export interface WorkspaceManifest {
  version: typeof WORKSPACE_CONTINUATION_VERSION;
  complete: boolean;
  files: WorkspaceFileRevision[];
}

export interface WorkspaceContinuationBinding {
  version: typeof WORKSPACE_CONTINUATION_VERSION;
  localWorkspaceDir: string;
  serverWorkspaceId: string;
  baseManifest: WorkspaceManifest;
  updatedAt: string;
}

export interface WorkspaceContinuationFile {
  relativePath: string;
  content: string;
  isBinary: boolean;
}

export interface WorkspaceContinuationSnapshot {
  manifest: WorkspaceManifest;
  files: WorkspaceContinuationFile[];
}

export function normalizeWorkspaceRelativePath(relativePath: string): string {
  const normalized = String(relativePath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();

  const segments = normalized.split('/');

  if (
    !normalized ||
    relativePath.includes('\0') ||
    /^[a-zA-Z]:/.test(normalized) ||
    segments.some((segment) => !segment || segment === '.' || segment === '..')
  ) {
    throw new Error(`مسیر نسبی پروژه نامعتبر است: ${relativePath || '(empty)'}`);
  }

  return normalized;
}

export interface WorkspaceConflict {
  relativePath: string;
  baseRevision: string | null;
  localRevision: string | null;
  serverRevision: string | null;
  reason: 'both-modified' | 'delete-modify';
}

export interface WorkspaceContinuationPlan {
  conflicts: WorkspaceConflict[];
  localChanged: string[];
  serverChanged: string[];
}

function toRevisionMap(manifest?: WorkspaceManifest | null): Map<string, string> {
  return new Map((manifest?.files ?? []).map((file) => [file.relativePath, file.revision]));
}

export function createWorkspaceManifest(files: WorkspaceFileRevision[], complete = true): WorkspaceManifest {
  return {
    version: WORKSPACE_CONTINUATION_VERSION,
    complete,
    files: [...files]
      .filter((file) => file.relativePath && file.revision)
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
  };
}

export function planWorkspaceContinuation(input: {
  base?: WorkspaceManifest | null;
  local: WorkspaceManifest;
  server: WorkspaceManifest;
}): WorkspaceContinuationPlan {
  const base = toRevisionMap(input.base);
  const local = toRevisionMap(input.local);
  const server = toRevisionMap(input.server);
  const paths = new Set([...base.keys(), ...local.keys(), ...server.keys()]);
  const conflicts: WorkspaceConflict[] = [];
  const localChanged: string[] = [];
  const serverChanged: string[] = [];

  for (const relativePath of [...paths].sort()) {
    const baseRevision = base.get(relativePath) ?? null;
    const localRevision = local.get(relativePath) ?? null;
    const serverRevision = server.get(relativePath) ?? null;
    const localDidChange = localRevision !== baseRevision && (localRevision !== null || input.local.complete);
    const serverDidChange = serverRevision !== baseRevision && (serverRevision !== null || input.server.complete);

    if (localDidChange) {
      localChanged.push(relativePath);
    }

    if (serverDidChange) {
      serverChanged.push(relativePath);
    }

    if (localDidChange && serverDidChange && localRevision !== serverRevision) {
      conflicts.push({
        relativePath,
        baseRevision,
        localRevision,
        serverRevision,
        reason: localRevision === null || serverRevision === null ? 'delete-modify' : 'both-modified',
      });
    }
  }

  return { conflicts, localChanged, serverChanged };
}

export function isSecretWorkspacePath(relativePath: string): boolean {
  let normalized: string;

  try {
    normalized = normalizeWorkspaceRelativePath(relativePath);
  } catch {
    return true;
  }

  const baseName = normalized.split('/').pop()?.toLowerCase() ?? '';

  return (
    baseName === '.env' ||
    baseName.startsWith('.env.') ||
    /\.(?:pem|key|p12|pfx)$/i.test(baseName) ||
    normalized === '.codeart/continuation.json'
  );
}
