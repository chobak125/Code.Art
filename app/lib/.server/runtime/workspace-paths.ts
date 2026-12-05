import { promises as fs, realpathSync } from 'node:fs';
import path from 'node:path';
import type { RuntimeEnv } from '~/lib/.server/db/client';

export const CONTAINER_WORKDIR = '/home/project';

export function resolveRuntimeEnvVar(key: string, env?: RuntimeEnv): string | undefined {
  return env?.[key] ?? process.env[key];
}

export function getWorkspacesRootDir(env?: RuntimeEnv): string {
  const configured = resolveRuntimeEnvVar('CODEART_WORKSPACES_DIR', env)?.trim();

  return path.resolve(configured || path.join(process.cwd(), 'data', 'workspaces'));
}

export function sanitizeIdSegment(raw: string, fallback = 'default'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 72);

  return cleaned || fallback;
}

export function getWorkspaceHostDir(ownerKey: string, workspaceId: string, env?: RuntimeEnv): string {
  const root = getWorkspacesRootDir(env);
  const safeOwner = sanitizeIdSegment(ownerKey, 'local');
  const safeWs = sanitizeIdSegment(workspaceId, 'default');

  return path.join(root, safeOwner, safeWs);
}

/**
 * Resolves the host bind source passed to `docker run -v` when the orchestrator
 * runs inside a container itself (`CODEART_WORKSPACES_HOST_DIR` points to the host path).
 */
export function getWorkspaceDockerBindSource(ownerKey: string, workspaceId: string, env?: RuntimeEnv): string {
  const hostRoot = resolveRuntimeEnvVar('CODEART_WORKSPACES_HOST_DIR', env)?.trim();

  if (!hostRoot) {
    return path.resolve(getWorkspaceHostDir(ownerKey, workspaceId, env));
  }

  const safeOwner = sanitizeIdSegment(ownerKey, 'local');
  const safeWs = sanitizeIdSegment(workspaceId, 'default');

  return `${hostRoot.replace(/[\\/]+$/, '')}/${safeOwner}/${safeWs}`;
}

/**
 * Resolves a project-relative or `/home/project/...` path strictly inside `workspaceRoot`,
 * blocking path traversal and escaping via existing symlinks.
 */
export function resolveSafeWorkspacePath(
  workspaceRoot: string,
  requestedPath = '',
): {
  hostPath: string;
  relativePosix: string;
  containerPath: string;
} {
  const normalizedInput = String(requestedPath || '')
    .replace(/\0/g, '')
    .replace(/\\/g, '/')
    .trim();

  if (requestedPath.includes('\0')) {
    throw new Error('مسیر فایل شامل کاراکتر غیرمجاز است.');
  }

  let rel = normalizedInput;

  if (rel === CONTAINER_WORKDIR || rel === `${CONTAINER_WORKDIR}/`) {
    rel = '';
  } else if (rel.startsWith(`${CONTAINER_WORKDIR}/`)) {
    rel = rel.slice(CONTAINER_WORKDIR.length + 1);
  } else if (rel.startsWith('/')) {
    rel = rel.replace(/^\/+/, '');
  }

  if (rel === '.' || rel === './') {
    rel = '';
  }

  const rootResolved = path.resolve(workspaceRoot);
  const hostPath = rel ? path.resolve(rootResolved, rel) : rootResolved;

  if (hostPath !== rootResolved && !hostPath.startsWith(rootResolved + path.sep)) {
    throw new Error(`دسترسی خارج از محدوده پروژه مجاز نیست: ${requestedPath}`);
  }

  // Symlink escape defense: verify nearest existing ancestor realpath stays within root realpath
  let rootReal = rootResolved;

  try {
    rootReal = realpathSync(rootResolved);
  } catch {
    rootReal = rootResolved;
  }

  let probe = hostPath;

  while (probe && probe !== path.dirname(probe)) {
    try {
      const probeReal = realpathSync(probe);

      if (probeReal !== rootReal && !probeReal.startsWith(rootReal + path.sep)) {
        throw new Error(`مسیر از طریق پیوند نمادین (Symlink) از پروژه خارج شده است: ${requestedPath}`);
      }

      break;
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;

      if (code !== 'ENOENT') {
        throw error;
      }

      if (probe === rootResolved) {
        break;
      }

      probe = path.dirname(probe);
    }
  }

  const computedRel = path.relative(rootResolved, hostPath).replace(/\\/g, '/');

  return {
    hostPath,
    relativePosix: computedRel,
    containerPath: computedRel ? `${CONTAINER_WORKDIR}/${computedRel}` : CONTAINER_WORKDIR,
  };
}

export async function computeDirectorySizeBytes(dir: string, stopAtBytes?: number): Promise<number> {
  let total = 0;

  let entries;

  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isSymbolicLink()) {
      continue;
    }

    if (entry.isDirectory()) {
      total += await computeDirectorySizeBytes(fullPath, stopAtBytes ? stopAtBytes - total : undefined);
    } else if (entry.isFile()) {
      try {
        const stat = await fs.stat(fullPath);
        total += stat.size;
      } catch {
        /* ignore transient file */
      }
    }

    if (stopAtBytes !== undefined && total > stopAtBytes) {
      return total;
    }
  }

  return total;
}
