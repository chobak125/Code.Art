import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildPublicDeployUrl,
  checkDomainForOnDemandTls,
  normalizeCustomDomain,
  normalizeDeploySlug,
  publishWorkspaceApp,
  rollbackWorkspaceApp,
  unpublishWorkspaceApp,
} from './publish-manager';

describe('Wave 3: 1-Click Publish, Custom Domain & On-Demand SSL', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('normalizes slugs, custom domains, and builds correct public URLs', () => {
    expect(normalizeDeploySlug('  My Salon App!! ')).toBe('my-salon-app');
    expect(normalizeCustomDomain('https://Booking.Example.IR/path')).toBe('booking.example.ir');
    expect(normalizeCustomDomain('not a domain')).toBeNull();

    expect(
      buildPublicDeployUrl({
        slug: 'salon',
        publishBaseDomain: 'codeart.app',
      }),
    ).toBe('https://salon.codeart.app');

    expect(
      buildPublicDeployUrl({
        slug: 'salon',
        customDomain: 'booking.mybrand.ir',
        domainStatus: 'ssl_active',
        publishBaseDomain: 'codeart.app',
      }),
    ).toBe('https://booking.mybrand.ir');

    expect(() => buildPublicDeployUrl({ slug: 'salon', requestOrigin: 'http://localhost:5173' })).toThrow(
      /CODEART_PUBLISH_DOMAIN/,
    );
  });

  it('publishes static workspace files, authorizes subdomain for On-Demand TLS, and unpublishes cleanly', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-pub-test-'));
    tempDirs.push(tmp);

    const publishRoot = path.join(tmp, 'published');
    const workspacesRoot = path.join(tmp, 'workspaces');

    const env = {
      CODEART_PUBLISH_ROOT: publishRoot,
      CODEART_PUBLISH_DOMAIN: 'codeart.ir',
      CODEART_WORKSPACES_DIR: workspacesRoot,
    };

    const deployed = await publishWorkspaceApp({
      ownerKey: 'owner-test-1',
      workspaceId: 'ws-salon',
      requestedSlug: 'rose-salon',
      filesSnapshot: [{ relativePath: 'index.html', content: '<html><body><h1>Rose Salon</h1></body></html>' }],
      requestOrigin: 'http://localhost:5173',
      env,
    });

    expect(deployed.slug).toBe('rose-salon');
    expect(deployed.status).toBe('live');
    expect(deployed.version).toBe(1);
    expect(deployed.releaseId).toMatch(/^rose-salon-v1-/);
    expect(deployed.artifactManifest?.files).toContain('index.html');
    expect(deployed.publicUrl).toBe('https://rose-salon.codeart.ir');

    const indexHtml = await fs.readFile(path.join(publishRoot, 'rose-salon', 'index.html'), 'utf8');
    expect(indexHtml).toContain('Rose Salon');

    // Cross-tenant security check: another owner MUST NOT overwrite or delete owner-test-1's live slug
    await expect(
      publishWorkspaceApp({
        ownerKey: 'owner-attacker-2',
        workspaceId: 'ws-evil',
        requestedSlug: 'rose-salon',
        filesSnapshot: [{ relativePath: 'index.html', content: '<html><body>Hacked</body></html>' }],
        requestOrigin: 'http://localhost:5173',
        env,
      }),
    ).rejects.toThrow(/قبلاً توسط کاربر دیگری/);

    const intactHtml = await fs.readFile(path.join(publishRoot, 'rose-salon', 'index.html'), 'utf8');
    expect(intactHtml).toContain('Rose Salon');

    // Republish v2 then rollback to v1
    const deployedV2 = await publishWorkspaceApp({
      ownerKey: 'owner-test-1',
      workspaceId: 'ws-salon',
      filesSnapshot: [{ relativePath: 'index.html', content: '<html><body><h1>Rose Salon v2</h1></body></html>' }],
      requestOrigin: 'http://localhost:5173',
      env,
    });
    expect(deployedV2.version).toBe(2);
    expect(deployedV2.releaseId).toMatch(/^rose-salon-v2-/);

    const rolledBack = await rollbackWorkspaceApp({
      ownerKey: 'owner-test-1',
      workspaceId: 'ws-salon',
      requestOrigin: 'http://localhost:5173',
      env,
    });
    expect(rolledBack.version).toBe(1);

    const restoredHtml = await fs.readFile(path.join(publishRoot, 'rose-salon', 'index.html'), 'utf8');
    expect(restoredHtml).toContain('<h1>Rose Salon</h1>');
    expect(rolledBack.releaseId).toBe(deployed.releaseId);

    expect(await checkDomainForOnDemandTls('rose-salon.codeart.ir', env)).toBe(true);
    expect(await checkDomainForOnDemandTls('unknown-app.codeart.ir', env)).toBe(false);

    const removed = await unpublishWorkspaceApp({
      ownerKey: 'owner-test-1',
      workspaceId: 'ws-salon',
      env,
    });
    expect(removed).toBe(true);
    expect(await checkDomainForOnDemandTls('rose-salon.codeart.ir', env)).toBe(false);
  });

  it('builds from an isolated snapshot, excludes secrets/source, and cleans the snapshot', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-pub-isolation-'));
    tempDirs.push(tmp);

    const publishRoot = path.join(tmp, 'published');
    const workspacesRoot = path.join(tmp, 'workspaces');
    const workspace = path.join(workspacesRoot, 'owner-secure', 'ws-secure');
    await fs.mkdir(path.join(workspace, 'src'), { recursive: true });
    await fs.writeFile(path.join(workspace, 'package.json'), JSON.stringify({ scripts: { build: 'build' } }));
    await fs.writeFile(path.join(workspace, '.env'), 'SECRET_CANARY=do-not-publish');
    await fs.writeFile(path.join(workspace, 'src', 'private.ts'), 'export const secret = "source-canary";');

    const seenSnapshots: string[] = [];

    const executor = {
      async run(snapshotDir: string, command: string[]) {
        seenSnapshots.push(snapshotDir);
        expect(snapshotDir).not.toBe(workspace);
        await expect(fs.access(path.join(snapshotDir, '.env'))).rejects.toThrow();

        if (command.includes('build')) {
          await fs.mkdir(path.join(snapshotDir, 'dist'), { recursive: true });
          await fs.writeFile(path.join(snapshotDir, 'dist', 'index.html'), '<html>safe</html>');
          await fs.writeFile(path.join(snapshotDir, 'dist', 'server.pem'), 'SECRET_CANARY');
          await fs.writeFile(path.join(snapshotDir, 'dist', 'app.js'), 'console.log("ok")');
        }

        return { exitCode: 0, log: 'ok' };
      },
    };

    await publishWorkspaceApp({
      ownerKey: 'owner-secure',
      workspaceId: 'ws-secure',
      requestedSlug: 'secure-app',
      env: {
        CODEART_PUBLISH_ROOT: publishRoot,
        CODEART_PUBLISH_DOMAIN: 'apps.test',
        CODEART_WORKSPACES_DIR: workspacesRoot,
      },
      buildExecutor: executor,
    });

    expect(await fs.readFile(path.join(publishRoot, 'secure-app', 'index.html'), 'utf8')).toContain('safe');
    await expect(fs.access(path.join(publishRoot, 'secure-app', 'server.pem'))).rejects.toThrow();
    await expect(fs.access(path.join(publishRoot, 'secure-app', 'src', 'private.ts'))).rejects.toThrow();

    for (const snapshot of seenSnapshots) {
      await expect(fs.access(snapshot)).rejects.toThrow();
    }
  });

  it('does not promote a release when the staged health gate fails', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-pub-health-'));
    tempDirs.push(tmp);

    const env = {
      CODEART_PUBLISH_ROOT: path.join(tmp, 'published'),
      CODEART_PUBLISH_DOMAIN: 'apps.test',
      CODEART_WORKSPACES_DIR: path.join(tmp, 'workspaces'),
    };

    const first = await publishWorkspaceApp({
      ownerKey: 'owner-health',
      workspaceId: 'ws-health',
      requestedSlug: 'health-app',
      filesSnapshot: [{ relativePath: 'index.html', content: '<h1>stable</h1>' }],
      env,
    });

    await expect(
      publishWorkspaceApp({
        ownerKey: 'owner-health',
        workspaceId: 'ws-health',
        filesSnapshot: [{ relativePath: 'index.html', content: '<h1>broken</h1>' }],
        env,
        healthCheck: async () => false,
      }),
    ).rejects.toThrow(/بررسی سلامت release/);

    const current = await fs.readFile(path.join(env.CODEART_PUBLISH_ROOT, 'health-app', 'index.html'), 'utf8');
    expect(current).toContain('stable');
    expect(first.version).toBe(1);
  });
});
