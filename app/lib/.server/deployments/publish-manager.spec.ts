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

    expect(
      buildPublicDeployUrl({
        slug: 'salon',
        requestOrigin: 'http://localhost:5173',
      }),
    ).toBe('http://localhost:5173/app/salon/');
  });

  it('publishes static workspace files, authorizes subdomain for On-Demand TLS, and unpublishes cleanly', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-pub-test-'));
    tempDirs.push(tmp);

    const publishRoot = path.join(tmp, 'published');
    const workspacesRoot = path.join(tmp, 'workspaces');

    const env = {
      CODEART_PUBLISH_ROOT: publishRoot,
      CODEART_PUBLISH_DOMAIN: 'codeart.ir',
      CODEART_WORKSPACES_ROOT: workspacesRoot,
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
});
