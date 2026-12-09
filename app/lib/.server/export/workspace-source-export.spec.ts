import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { buildWorkspaceSourceExport } from './workspace-source-export';

describe('Phase 6 server-owned source export', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
  });

  it('exports only safe workspace files and records immutable manifest metadata', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-export-'));
    roots.push(root);

    const workspace = path.join(root, 'owner', 'workspace');
    await fs.mkdir(path.join(workspace, 'src'), { recursive: true });
    await fs.writeFile(path.join(workspace, 'src', 'App.tsx'), 'export default 1;', 'utf8');
    await fs.writeFile(path.join(workspace, 'README.md'), '# safe', 'utf8');
    await fs.writeFile(path.join(workspace, '.env'), 'TOKEN=secret', 'utf8');
    await fs.mkdir(path.join(workspace, 'node_modules', 'pkg'), { recursive: true });
    await fs.writeFile(path.join(workspace, 'node_modules', 'pkg', 'index.js'), 'private', 'utf8');
    await fs.writeFile(path.join(workspace, 'private.pem'), 'private-key', 'utf8');

    const result = await buildWorkspaceSourceExport({
      ownerKey: 'owner',
      workspaceId: 'workspace',
      env: { CODEART_WORKSPACES_DIR: root },
    });

    const zip = await JSZip.loadAsync(result.archive);
    const names = Object.keys(zip.files);
    const manifest = JSON.parse(await zip.file('CODEART_EXPORT_MANIFEST.json')!.async('string'));

    expect(names).toContain('src/App.tsx');
    expect(names).toContain('README.md');
    expect(names).toContain('CODEART_EXPORT_MANIFEST.json');
    expect(names).not.toContain('.env');
    expect(names).not.toContain('private.pem');
    expect(names.some((name) => name.includes('node_modules'))).toBe(false);
    expect(manifest.sourceRevision).toBe(result.sourceRevision);
    expect(manifest.archiveId).toBe(result.archiveId);
    expect(manifest.fileCount).toBe(2);
    expect(result.excludedCount).toBeGreaterThanOrEqual(3);
  });

  it('fails explicitly for an empty or missing workspace', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-export-empty-'));
    roots.push(root);

    await expect(
      buildWorkspaceSourceExport({
        ownerKey: 'owner',
        workspaceId: 'missing',
        env: { CODEART_WORKSPACES_DIR: root },
      }),
    ).rejects.toThrow('حداقل یک فایل مجاز');
  });
});
