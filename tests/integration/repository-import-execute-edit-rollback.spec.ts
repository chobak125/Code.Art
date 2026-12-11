import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  beginRepositoryImportUpload,
  cleanupRepositoryWorkspace,
  finalizeRepositoryImportUpload,
  readRepositoryImportManifest,
  rollbackRepositoryWorkspace,
  writeRepositoryImportChunk,
} from '~/lib/.server/runtime/repository-import-service';
import { dockerOrchestrator } from '~/lib/.server/runtime/docker-orchestrator';

const execFileAsync = promisify(execFile);
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('repository import → execute → edit → verify → rollback', () => {
  it('runs a fixed imported fixture through the complete local lifecycle', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'codeart-import-e2e-'));
    roots.push(root);

    const env = { CODEART_WORKSPACES_DIR: root };
    const ownerKey = 'integration-owner';
    const workspaceId = 'integration-repository';
    const uploadId = 'upload-integration-123456';
    const verificationScript = [
      "import { readFile } from 'node:fs/promises';",
      "const source = await readFile(new URL('./src/message.txt', import.meta.url), 'utf8');",
      'if (source.trim() !== process.env.EXPECTED_MESSAGE) process.exit(2);',
      "console.log('verification passed');",
    ].join('\n');

    const files = [
      { relativePath: 'package.json', content: '{"type":"module"}\n', encoding: 'utf8' as const },
      { relativePath: 'src/message.txt', content: 'before edit\n', encoding: 'utf8' as const },
      { relativePath: 'verify.mjs', content: verificationScript, encoding: 'utf8' as const },
    ].map((file) => ({ ...file, size: Buffer.byteLength(file.content) }));

    await beginRepositoryImportUpload({
      ownerKey,
      uploadId,
      workspaceId,
      source: 'folder',
      sourceName: 'fixed-integration-fixture',
      files,
      env,
    });

    for (const file of files) {
      await writeRepositoryImportChunk({
        ownerKey,
        uploadId,
        relativePath: file.relativePath,
        chunkIndex: 0,
        totalChunks: 1,
        contentBase64: Buffer.from(file.content).toString('base64'),
        env,
      });
    }

    const imported = await finalizeRepositoryImportUpload(ownerKey, uploadId, env);
    const workspaceDir = path.join(root, ownerKey, workspaceId);

    expect(imported.manifest.fileCount).toBe(3);
    expect(await fs.readFile(path.join(workspaceDir, 'src/message.txt'), 'utf8')).toBe('before edit\n');

    const run = async (expectedMessage: string) => {
      const result = await execFileAsync(process.execPath, ['verify.mjs'], {
        cwd: workspaceDir,
        env: { ...process.env, EXPECTED_MESSAGE: expectedMessage },
      });

      expect(result.stdout).toContain('verification passed');
    };

    await run('before edit');

    await dockerOrchestrator.fsWriteFile(ownerKey, workspaceId, 'src/message.txt', 'after edit\n', false, env);
    await run('after edit');

    const edited = await readRepositoryImportManifest(ownerKey, workspaceId, env);
    expect(edited?.sourceName).toBe('fixed-integration-fixture');
    expect(await fs.readFile(path.join(workspaceDir, 'src/message.txt'), 'utf8')).toBe('after edit\n');

    await beginRepositoryImportUpload({
      ownerKey,
      uploadId: `${uploadId}-next`,
      workspaceId,
      source: 'folder',
      sourceName: 'edited-generation',
      files: [
        {
          relativePath: 'src/message.txt',
          encoding: 'utf8',
          size: Buffer.byteLength('second generation\n'),
        },
      ],
      env,
    });
    await writeRepositoryImportChunk({
      ownerKey,
      uploadId: `${uploadId}-next`,
      relativePath: 'src/message.txt',
      chunkIndex: 0,
      totalChunks: 1,
      contentBase64: Buffer.from('second generation\n').toString('base64'),
      env,
    });
    await finalizeRepositoryImportUpload(ownerKey, `${uploadId}-next`, env);

    expect(await fs.readFile(path.join(workspaceDir, 'src/message.txt'), 'utf8')).toBe('second generation\n');

    const restored = await rollbackRepositoryWorkspace(ownerKey, workspaceId, env);
    expect(restored.sourceName).toBe('fixed-integration-fixture');
    expect(await fs.readFile(path.join(workspaceDir, 'src/message.txt'), 'utf8')).toBe('after edit\n');
    await run('after edit');

    await cleanupRepositoryWorkspace(ownerKey, workspaceId, env);
    await expect(fs.access(workspaceDir)).rejects.toThrow();
    await expect(readRepositoryImportManifest(ownerKey, workspaceId, env)).resolves.toBeNull();
  });
});
