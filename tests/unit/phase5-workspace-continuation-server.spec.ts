import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  pushWorkspaceContinuation,
  readWorkspaceContinuationSnapshot,
} from '~/lib/.server/runtime/workspace-continuation';

describe('Phase 5 server workspace continuation', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  async function createWorkspace() {
    const root = await mkdtemp(path.join(os.tmpdir(), 'codeart-p5-sync-'));
    roots.push(root);
    await mkdir(path.join(root, 'src'), { recursive: true });
    await writeFile(path.join(root, 'src', 'app.ts'), 'base', 'utf8');

    return root;
  }

  it('applies local-only changes while preserving server-only files and excluding secrets', async () => {
    const root = await createWorkspace();
    const base = await readWorkspaceContinuationSnapshot(root);
    await writeFile(path.join(root, 'README.md'), 'server-only', 'utf8');

    const local = structuredClone(base);
    local.files[0].content = 'local-change';
    local.manifest.files[0].revision = '0'.repeat(64);
    local.files.push({ relativePath: '.env', content: 'SECRET=1', isBinary: false });
    local.manifest.files.push({ relativePath: '.env', revision: '1'.repeat(64), size: 8, isBinary: false });

    await expect(
      pushWorkspaceContinuation({ workspaceDir: root, baseManifest: base.manifest, localSnapshot: local }),
    ).rejects.toThrow('فایل غیرمجاز');
    local.files.pop();
    local.manifest.files.pop();

    const result = await pushWorkspaceContinuation({
      workspaceDir: root,
      baseManifest: base.manifest,
      localSnapshot: local,
    });

    expect(await readFile(path.join(root, 'src', 'app.ts'), 'utf8')).toBe('local-change');
    expect(await readFile(path.join(root, 'README.md'), 'utf8')).toBe('server-only');
    expect(result.appliedPaths).toEqual(['src/app.ts']);
  });

  it('detects divergent edits before writing any file', async () => {
    const root = await createWorkspace();
    const base = await readWorkspaceContinuationSnapshot(root);
    await writeFile(path.join(root, 'src', 'app.ts'), 'server-change', 'utf8');

    const local = structuredClone(base);
    local.files[0].content = 'local-change';

    await expect(
      pushWorkspaceContinuation({ workspaceDir: root, baseManifest: base.manifest, localSnapshot: local }),
    ).rejects.toMatchObject({
      code: 'WORKSPACE_CONFLICT',
    });
    expect(await readFile(path.join(root, 'src', 'app.ts'), 'utf8')).toBe('server-change');
  });

  it('rejects canonicalization bypasses and duplicate paths before writing', async () => {
    const root = await createWorkspace();
    const base = await readWorkspaceContinuationSnapshot(root);
    const invalid = structuredClone(base);
    invalid.files = [
      { relativePath: 'src/../.env', content: 'SECRET=1', isBinary: false },
      { relativePath: 'src/app.ts', content: 'one', isBinary: false },
      { relativePath: 'src/app.ts', content: 'two', isBinary: false },
    ];

    await expect(
      pushWorkspaceContinuation({ workspaceDir: root, baseManifest: base.manifest, localSnapshot: invalid }),
    ).rejects.toThrow();
    expect(await readFile(path.join(root, 'src', 'app.ts'), 'utf8')).toBe('base');
  });
});
