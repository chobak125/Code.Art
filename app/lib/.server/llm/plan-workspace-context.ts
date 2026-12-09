import { readWorkspaceFilesSnapshot } from '~/lib/.server/codex/server-codex';
import type { RuntimeEnv } from '~/lib/.server/db/client';
import { getWorkspaceHostDir } from '~/lib/.server/runtime/workspace-paths';
import { buildPlanWorkspaceContext, type PlanWorkspaceContext } from '~/lib/common/project-context';

export async function loadPlanWorkspaceContext(input: {
  ownerKey: string;
  workspaceId: string;
  prompt: string;
  clientFallback?: PlanWorkspaceContext;
  env?: RuntimeEnv;
}): Promise<PlanWorkspaceContext | undefined> {
  const workspaceDir = getWorkspaceHostDir(input.ownerKey, input.workspaceId, input.env);
  const serverSnapshot = await readWorkspaceFilesSnapshot(workspaceDir).catch(() => []);

  if (serverSnapshot.length === 0) {
    return input.clientFallback?.files.length ? input.clientFallback : undefined;
  }

  const snapshotMap = Object.fromEntries(
    serverSnapshot.map((file) => [
      `/home/project/${file.relativePath}`,
      { type: 'file' as const, content: file.content, isBinary: file.isBinary },
    ]),
  );

  return buildPlanWorkspaceContext(snapshotMap, input.prompt);
}
