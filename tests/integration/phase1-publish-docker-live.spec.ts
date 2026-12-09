import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DockerPublishBuildExecutor } from '~/lib/.server/deployments/publish-executor';
import { publishWorkspaceApp } from '~/lib/.server/deployments/publish-manager';

const RUN_LIVE = process.env.CODEART_TEST_DOCKER_LIVE === '1';

describe.skipIf(!RUN_LIVE)('Phase 1 live isolated publish acceptance', () => {
  let root: string;
  let publishRoot: string;
  let workspacesRoot: string;
  const ownerKey = 'phase1-publish-owner';
  const workspaceId = 'phase1-publish-workspace';

  beforeAll(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'codeart-publish-live-'));
    publishRoot = path.join(root, 'published');
    workspacesRoot = path.join(root, 'workspaces');
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('builds a real static artifact in the hardened production sandbox without host secrets', async () => {
    const workspace = path.join(workspacesRoot, ownerKey, workspaceId);
    await mkdir(workspace, { recursive: true });
    await writeFile(path.join(workspace, '.env'), 'SECRET_CANARY=workspace-secret', 'utf8');
    await writeFile(path.join(root, 'outside-secret.txt'), 'host-secret', 'utf8');
    await writeFile(
      path.join(workspace, 'package.json'),
      JSON.stringify({
        name: 'phase1-live-publish',
        private: true,
        scripts: {
          build: "node -e \"const fs=require('fs'); if(process.env.SECRET_CANARY||process.env.OPENAI_API_KEY) process.exit(9); fs.mkdirSync('dist',{recursive:true}); fs.writeFileSync('dist/index.html','<html><body><main>isolated publish</main></body></html>'); fs.writeFileSync('dist/app.js','console.log(1)')\"",
        },
      }),
      'utf8',
    );

    const deployed = await publishWorkspaceApp({
      ownerKey,
      workspaceId,
      requestedSlug: 'phase1-live-publish',
      env: {
        CODEART_PUBLISH_ROOT: publishRoot,
        CODEART_PUBLISH_DOMAIN: 'apps.test',
        CODEART_WORKSPACES_DIR: workspacesRoot,
        CODEART_SANDBOX_IMAGE: 'codeart-sandbox:latest',
        SECRET_CANARY: 'host-process-secret',
        OPENAI_API_KEY: 'must-not-leak',
      },
    });

    expect(deployed.status).toBe('live');
    expect(await readFile(path.join(publishRoot, deployed.slug, 'index.html'), 'utf8')).toContain('isolated publish');
    await expect(access(path.join(publishRoot, deployed.slug, '.env'))).rejects.toThrow();
  }, 180_000);

  it('force-removes a timed-out container and preserves the previous live release', async () => {
    const executor = new DockerPublishBuildExecutor();
    const snapshot = await mkdtemp(path.join(root, 'timeout-snapshot-'));
    const timedOut = await executor.run(
      snapshot,
      ['node', '-e', 'setTimeout(() => {}, 60000)'],
      1_200,
      { CODEART_SANDBOX_IMAGE: 'codeart-sandbox:latest' },
    );
    expect(timedOut.exitCode).toBe(124);
    expect(timedOut.log).toContain('Timeout');

    const workspace = path.join(workspacesRoot, ownerKey, workspaceId);
    await writeFile(
      path.join(workspace, 'package.json'),
      JSON.stringify({
        name: 'phase1-live-publish',
        private: true,
        scripts: { build: "node -e \"process.exit(7)\"" },
      }),
      'utf8',
    );
    await expect(
      publishWorkspaceApp({
        ownerKey,
        workspaceId,
        env: {
          CODEART_PUBLISH_ROOT: publishRoot,
          CODEART_PUBLISH_DOMAIN: 'apps.test',
          CODEART_WORKSPACES_DIR: workspacesRoot,
          CODEART_SANDBOX_IMAGE: 'codeart-sandbox:latest',
        },
      }),
    ).rejects.toThrow(/بیلد پروژه/);
    expect(await readFile(path.join(publishRoot, 'phase1-live-publish', 'index.html'), 'utf8')).toContain(
      'isolated publish',
    );
  }, 180_000);
});