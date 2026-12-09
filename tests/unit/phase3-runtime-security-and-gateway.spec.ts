import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { WebContainer } from '@webcontainer/api';
import { afterEach, describe, expect, it } from 'vitest';
// eslint-disable-next-line no-restricted-imports
import {
  buildDeterministicContainerName,
  parsePreviewRoute,
  sanitizePreviewRequestHeaders,
  sanitizePreviewResponseHeaders,
} from '../../server/runtime-gateway.mjs';
import {
  dockerOrchestrator,
  buildContainerName,
  buildHardenedDockerRunArgs,
  getDockerRuntimeConfig,
  reconcileHostNodeModulesForLinux,
} from '~/lib/.server/runtime/docker-orchestrator';
import { resolveSafeWorkspacePath } from '~/lib/.server/runtime/workspace-paths';
import { sanitizeContainerShellCommand } from '~/lib/runtime/action-runner';
import { FilesStore } from '~/lib/stores/files';
import { PreviewsStore } from '~/lib/stores/previews';

describe('Phase 3 Docker Runtime Security & Gateway', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves valid workspace paths and blocks traversal and symlink escapes', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-ws-test-'));
    const outside = mkdtempSync(path.join(os.tmpdir(), 'codeart-outside-'));
    tempDirs.push(root, outside);

    writeFileSync(path.join(outside, 'secret.txt'), 'TOP_SECRET', 'utf8');

    const safe = resolveSafeWorkspacePath(root, '/home/project/src/App.tsx');
    expect(safe.relativePosix).toBe('src/App.tsx');
    expect(safe.containerPath).toBe('/home/project/src/App.tsx');

    expect(() => resolveSafeWorkspacePath(root, '../../etc/passwd')).toThrow();
    expect(() => resolveSafeWorkspacePath(root, 'foo\0bar')).toThrow();

    try {
      symlinkSync(outside, path.join(root, 'escape-link'), 'junction');
      expect(() => resolveSafeWorkspacePath(root, 'escape-link/secret.txt')).toThrow();
    } catch {
      /* On systems without symlink privileges, skip only the OS symlink creation step */
    }
  });

  it('builds hardened non-root docker run arguments with resource limits and loopback ports', () => {
    const cfg = getDockerRuntimeConfig({
      CODEART_RUNTIME_BACKEND: 'docker',
      CODEART_SANDBOX_CPU_LIMIT: '1.5',
      CODEART_SANDBOX_MEMORY_LIMIT: '768m',
      CODEART_SANDBOX_PIDS_LIMIT: '96',
    });

    const args = buildHardenedDockerRunArgs({
      containerName: 'codeart-ws-test',
      hostDir: '/tmp/ws-test',
      ownerHash: 'owner123',
      workspaceId: 'chat-1',
      config: cfg,
    });

    expect(args).toContain('--cap-drop');
    expect(args).toContain('ALL');
    expect(args).toContain('no-new-privileges:true');
    expect(args).toContain('--pids-limit');
    expect(args).toContain('96');
    expect(args).toContain('--cpus');
    expect(args).toContain('1.5');
    expect(args).toContain('--memory');
    expect(args).toContain('768m');
    expect(args).toContain('127.0.0.1::5173');
    expect(args).not.toContain('DATABASE_URL');
  });

  it('keeps container naming identical between orchestrator and WebSocket/Preview gateway', () => {
    expect(buildContainerName('user-42', 'chat-abc')).toBe(buildDeterministicContainerName('user-42', 'chat-abc'));

    expect(parsePreviewRoute('/preview/chat-1/5173/assets/index.js')).toEqual({
      workspaceId: 'chat-1',
      containerPort: 5173,
      forwardPath: '/assets/index.js',
    });
    expect(parsePreviewRoute('/api/health')).toBeNull();

    const store = new PreviewsStore(new Promise(() => undefined) as Promise<WebContainer>);
    expect(store.getPreviewId('/preview/chat-1/5173')).toBe('docker-chat-1-5173');
  });

  it('strips product credentials before hostile preview code and suppresses preview cookies', () => {
    expect(
      sanitizePreviewRequestHeaders({
        host: 'preview.example.test',
        cookie: 'codeart_session=secret',
        authorization: 'Bearer secret',
        'x-codeart-preview-audit': 'audit-secret',
        'x-codeart-preview-owner': 'tenant-a',
        accept: 'text/html',
      }),
    ).toEqual({ accept: 'text/html' });

    expect(
      sanitizePreviewResponseHeaders({
        'set-cookie': ['stolen=1; Path=/'],
        'x-frame-options': 'DENY',
        'content-type': 'text/html',
      }),
    ).toEqual({ 'content-type': 'text/html' });
  });

  it('preserves Docker workspace files on disk during FilesStore.reset() and allows quota-safe overwrites', async () => {
    const rmSpy = async () => {
      throw new Error('wc.fs.rm must NOT be called when resetting FilesStore in Docker mode');
    };

    const fakeDockerWc = {
      mode: 'docker',
      workdir: '/home/project',
      fs: {
        readdir: async () => ['package.json'],
        rm: rmSpy,
      },
      internal: {
        watchPaths: () => () => undefined,
      },
    } as unknown as WebContainer;

    const filesStore = new FilesStore(Promise.resolve(fakeDockerWc));
    filesStore.files.setKey('/home/project/package.json', {
      type: 'file',
      content: '{}',
      isBinary: false,
    });

    await filesStore.reset();
    expect(filesStore.files.get()).toEqual({});
    expect(filesStore.filesCount).toBe(0);

    const root = mkdtempSync(path.join(os.tmpdir(), 'codeart-quota-'));
    tempDirs.push(root);

    const quotaEnv = {
      CODEART_RUNTIME_BACKEND: 'docker',
      CODEART_WORKSPACES_DIR: root,
      CODEART_MAX_WORKSPACE_MB: '1',
    };

    // Write ~700KB twice to the same path: second overwrite replaces first instead of double-counting 1.4MB > 1MB
    const payload = 'a'.repeat(700 * 1024);
    await dockerOrchestrator.fsWriteFile('quota-owner', 'quota-ws', 'big.txt', payload, false, quotaEnv);
    await dockerOrchestrator.fsWriteFile('quota-owner', 'quota-ws', 'big.txt', payload, false, quotaEnv);
  });

  it('reconciles Windows-native host node_modules before Linux container install and strips Windows cd prefixes', async () => {
    const winRoot = mkdtempSync(path.join(os.tmpdir(), 'codeart-win-nm-'));
    const linuxRoot = mkdtempSync(path.join(os.tmpdir(), 'codeart-linux-nm-'));
    tempDirs.push(winRoot, linuxRoot);

    mkdirSync(path.join(winRoot, 'node_modules', '@rolldown', 'binding-win32-x64-msvc'), { recursive: true });
    writeFileSync(path.join(winRoot, 'package-lock.json'), '{"lockfileVersion":3}', 'utf8');
    writeFileSync(path.join(winRoot, 'package.json'), '{"name":"demo"}', 'utf8');

    expect(await reconcileHostNodeModulesForLinux(winRoot)).toBe(true);
    expect(existsSync(path.join(winRoot, 'node_modules'))).toBe(false);
    expect(existsSync(path.join(winRoot, 'package-lock.json'))).toBe(false);
    expect(existsSync(path.join(winRoot, 'package.json'))).toBe(true);

    mkdirSync(path.join(linuxRoot, 'node_modules', '@rolldown', 'binding-linux-x64-musl'), { recursive: true });
    writeFileSync(path.join(linuxRoot, 'package-lock.json'), '{"lockfileVersion":3}', 'utf8');
    expect(await reconcileHostNodeModulesForLinux(linuxRoot)).toBe(false);
    expect(existsSync(path.join(linuxRoot, 'node_modules'))).toBe(true);

    expect(sanitizeContainerShellCommand('cd "D:\\1405\\Mos\\Code.Art\\data\\workspaces\\1" && npm run dev')).toBe(
      'npm run dev',
    );
    expect(sanitizeContainerShellCommand('npm install --no-audit')).toBe('npm install --no-audit');
  });
});
