import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  importRepository,
  listRepositoryWorkspaces,
  readRepositoryImportManifest,
  rollbackRepositoryWorkspace,
} from './repository-import-service';

const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('repository import service', () => {
  it('preserves binary files and lockfiles in a new isolated workspace', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const packageJson = '{"scripts":{"dev":"vite"}}';
    const lockfile = 'lockfileVersion: 9';

    const result = await importRepository({
      ownerKey: 'owner',
      workspaceId: 'repo-one',
      source: 'folder',
      sourceName: 'repo-one',
      env: { CODEART_WORKSPACES_DIR: root },
      files: [
        { relativePath: 'package.json', content: packageJson, encoding: 'utf8', size: Buffer.byteLength(packageJson) },
        { relativePath: 'pnpm-lock.yaml', content: lockfile, encoding: 'utf8', size: Buffer.byteLength(lockfile) },
        {
          relativePath: 'public/logo.png',
          content: Buffer.from([0, 1, 2, 255]).toString('base64'),
          encoding: 'base64',
          size: 4,
        },
        { relativePath: 'node_modules/ignored.js', content: 'ignored', encoding: 'utf8', size: 7 },
      ],
    });

    const workspace = path.join(root, 'owner', 'repo-one');
    expect(result.manifest.fileCount).toBe(3);
    expect(await fs.readFile(path.join(workspace, 'pnpm-lock.yaml'), 'utf8')).toBe('lockfileVersion: 9');
    expect([...(await fs.readFile(path.join(workspace, 'public/logo.png')))]).toEqual([0, 1, 2, 255]);
    await expect(fs.access(path.join(workspace, 'node_modules'))).rejects.toThrow();
    await expect(
      readRepositoryImportManifest('owner', 'repo-one', { CODEART_WORKSPACES_DIR: root }),
    ).resolves.toMatchObject({
      workspaceId: 'repo-one',
      fileCount: 3,
    });
  });

  it('replaces an existing workspace atomically and keeps the new manifest complete', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const env = { CODEART_WORKSPACES_DIR: root };

    await importRepository({
      ownerKey: 'owner',
      workspaceId: 'switchable',
      source: 'folder',
      sourceName: 'first',
      env,
      files: [{ relativePath: 'old.txt', content: 'old', encoding: 'utf8', size: 3 }],
    });

    const result = await importRepository({
      ownerKey: 'owner',
      workspaceId: 'switchable',
      source: 'zip',
      sourceName: 'second',
      env,
      files: [{ relativePath: 'new.txt', content: 'new', encoding: 'utf8', size: 3 }],
    });

    const workspace = path.join(root, 'owner', 'switchable');
    expect(result.replacedWorkspace).toBe(true);
    await expect(fs.access(path.join(workspace, 'old.txt'))).rejects.toThrow();
    expect(await fs.readFile(path.join(workspace, 'new.txt'), 'utf8')).toBe('new');
  });

  it('rejects traversal, duplicate paths, and incorrect byte sizes before commit', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const base = {
      ownerKey: 'owner',
      workspaceId: 'invalid',
      source: 'folder' as const,
      sourceName: 'invalid',
      env: { CODEART_WORKSPACES_DIR: root },
    };

    await expect(
      importRepository({ ...base, files: [{ relativePath: '../escape', content: 'x', encoding: 'utf8', size: 1 }] }),
    ).rejects.toThrow();
    await expect(
      importRepository({
        ...base,
        files: [
          { relativePath: 'a.txt', content: 'x', encoding: 'utf8', size: 1 },
          { relativePath: 'a.txt', content: 'y', encoding: 'utf8', size: 1 },
        ],
      }),
    ).rejects.toThrow(/تکراری/);
    await expect(
      importRepository({ ...base, files: [{ relativePath: 'a.txt', content: 'x', encoding: 'utf8', size: 2 }] }),
    ).rejects.toThrow(/اندازه/);
    await expect(fs.access(path.join(root, 'owner', 'invalid'))).rejects.toThrow();
  });

  it('lists imported workspaces and restores the previous generation on rollback', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const env = { CODEART_WORKSPACES_DIR: root };

    await importRepository({
      ownerKey: 'owner',
      workspaceId: 'switchable',
      source: 'folder',
      sourceName: 'first',
      env,
      files: [{ relativePath: 'version.txt', content: 'first', encoding: 'utf8', size: 5 }],
    });
    await importRepository({
      ownerKey: 'owner',
      workspaceId: 'switchable',
      source: 'git',
      sourceName: 'second',
      env,
      files: [{ relativePath: 'version.txt', content: 'second', encoding: 'utf8', size: 6 }],
    });

    await expect(listRepositoryWorkspaces('owner', env)).resolves.toMatchObject([
      { workspaceId: 'switchable', source: 'git', sourceName: 'second', hasRollback: true },
    ]);

    const restored = await rollbackRepositoryWorkspace('owner', 'switchable', env);
    expect(restored.sourceName).toBe('first');
    expect(await fs.readFile(path.join(root, 'owner', 'switchable', 'version.txt'), 'utf8')).toBe('first');
  });
});
