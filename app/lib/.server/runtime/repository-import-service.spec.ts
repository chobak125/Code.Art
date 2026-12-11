import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  beginRepositoryImportUpload,
  cleanupRepositoryImportUploads,
  finalizeRepositoryImportUpload,
  importRepository,
  listRepositoryWorkspaces,
  readRepositoryImportManifest,
  rollbackRepositoryWorkspace,
  writeRepositoryImportChunk,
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

  it('assembles chunked uploads on disk before atomically importing binary content', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const env = { CODEART_WORKSPACES_DIR: root };
    const uploadId = 'upload-chunk-test-123456';
    const binary = Buffer.from([0, 1, 2, 255, 4, 5]);

    await beginRepositoryImportUpload({
      ownerKey: 'owner',
      uploadId,
      workspaceId: 'chunked',
      source: 'folder',
      sourceName: 'chunked-folder',
      env,
      files: [{ relativePath: 'assets/icon.bin', size: binary.byteLength, encoding: 'base64' }],
    });
    await writeRepositoryImportChunk({
      ownerKey: 'owner',
      uploadId,
      relativePath: 'assets/icon.bin',
      chunkIndex: 1,
      totalChunks: 2,
      contentBase64: Buffer.from([255, 4, 5]).toString('base64'),
      env,
    });
    await writeRepositoryImportChunk({
      ownerKey: 'owner',
      uploadId,
      relativePath: 'assets/icon.bin',
      chunkIndex: 0,
      totalChunks: 2,
      contentBase64: Buffer.from([0, 1, 2]).toString('base64'),
      env,
    });

    await finalizeRepositoryImportUpload('owner', uploadId, env);
    expect([...(await fs.readFile(path.join(root, 'owner', 'chunked', 'assets/icon.bin')))]).toEqual([...binary]);
  });

  it('rejects a finalize when a declared chunk is missing', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const env = { CODEART_WORKSPACES_DIR: root };
    const uploadId = 'upload-missing-test-123456';

    await beginRepositoryImportUpload({
      ownerKey: 'owner',
      uploadId,
      workspaceId: 'missing-chunk',
      source: 'zip',
      sourceName: 'missing',
      env,
      files: [{ relativePath: 'file.txt', size: 3, encoding: 'base64' }],
    });
    await writeRepositoryImportChunk({
      ownerKey: 'owner',
      uploadId,
      relativePath: 'file.txt',
      chunkIndex: 0,
      totalChunks: 2,
      contentBase64: Buffer.from('abc').toString('base64'),
      env,
    });

    await expect(finalizeRepositoryImportUpload('owner', uploadId, env)).rejects.toThrow();
    await expect(fs.access(path.join(root, 'owner', 'missing-chunk'))).rejects.toThrow();
  });

  it('rejects undeclared files, changing chunk counts and conflicting retries', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const env = { CODEART_WORKSPACES_DIR: root };
    const uploadId = 'upload-retry-test-123456';
    await beginRepositoryImportUpload({
      ownerKey: 'owner',
      uploadId,
      workspaceId: 'retry',
      source: 'folder',
      sourceName: 'retry',
      env,
      files: [{ relativePath: 'file.txt', size: 2, encoding: 'base64' }],
    });

    const chunk = {
      ownerKey: 'owner',
      uploadId,
      relativePath: 'file.txt',
      chunkIndex: 0,
      totalChunks: 2,
      contentBase64: Buffer.from('a').toString('base64'),
      env,
    };

    await expect(writeRepositoryImportChunk({ ...chunk, relativePath: 'other.txt' })).rejects.toThrow(/metadata/);
    await writeRepositoryImportChunk(chunk);
    await expect(writeRepositoryImportChunk(chunk)).resolves.toBeUndefined();
    await expect(writeRepositoryImportChunk({ ...chunk, totalChunks: 1 })).rejects.toThrow(/تغییر/);
    await expect(
      writeRepositoryImportChunk({ ...chunk, contentBase64: Buffer.from('b').toString('base64') }),
    ).rejects.toThrow(/متفاوت/);
    await writeRepositoryImportChunk({
      ...chunk,
      chunkIndex: 1,
      contentBase64: Buffer.from('b').toString('base64'),
    });
    await finalizeRepositoryImportUpload('owner', uploadId, env);
    expect(await fs.readFile(path.join(root, 'owner', 'retry', 'file.txt'), 'utf8')).toBe('ab');
  });

  it('cleans up expired disk-staged uploads without touching active uploads', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-'));
    roots.push(root);

    const env = { CODEART_WORKSPACES_DIR: root };
    const expiredUploadId = 'upload-expired-test-123456';
    const activeUploadId = 'upload-active-test-123456';

    for (const uploadId of [expiredUploadId, activeUploadId]) {
      await beginRepositoryImportUpload({
        ownerKey: 'owner',
        uploadId,
        workspaceId: uploadId,
        source: 'folder',
        sourceName: uploadId,
        env,
        files: [{ relativePath: 'file.txt', size: 1, encoding: 'base64' }],
      });
    }

    const uploadsRoot = path.join(root, 'owner', '.codeart', 'repository-import-uploads');
    const expiredPath = path.join(uploadsRoot, expiredUploadId);
    const oldDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await fs.utimes(expiredPath, oldDate, oldDate);

    await expect(cleanupRepositoryImportUploads('owner', env, 24 * 60 * 60 * 1000)).resolves.toBe(1);
    await expect(fs.access(expiredPath)).rejects.toThrow();
    await expect(fs.access(path.join(uploadsRoot, activeUploadId, 'metadata.json'))).resolves.toBeUndefined();
  });
});
