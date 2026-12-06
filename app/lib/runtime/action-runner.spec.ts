import type { WebContainer } from '@webcontainer/api';
import { describe, expect, it, vi } from 'vitest';
import { ActionRunner, sanitizeContainerShellCommand } from './action-runner';
import type { BoltShell } from '~/utils/shell';

describe('ActionRunner file actions', () => {
  it('marks a file action failed when creating its directory fails', async () => {
    const webcontainer = {
      workdir: '/project',
      fs: {
        mkdir: vi.fn().mockRejectedValue(new Error('filesystem unavailable')),
        writeFile: vi.fn(),
      },
    } as unknown as WebContainer;

    const runner = new ActionRunner(Promise.resolve(webcontainer), () => ({}) as BoltShell);

    const action = {
      artifactId: 'artifact-1',
      messageId: 'message-1',
      actionId: 'action-1',
      action: { type: 'file' as const, filePath: 'src/App.tsx', content: 'export default function App() {}' },
    };

    runner.addAction(action);
    await runner.runAction(action);

    expect(runner.actions.get()['action-1']).toMatchObject({ status: 'failed', error: 'Action failed' });
    expect(webcontainer.fs.writeFile).not.toHaveBeenCalled();
  });

  it('marks a file action failed when writing the file fails', async () => {
    const webcontainer = {
      workdir: '/project',
      fs: {
        mkdir: vi.fn().mockResolvedValue(undefined),
        writeFile: vi.fn().mockRejectedValue(new Error('disk full')),
      },
    } as unknown as WebContainer;

    const runner = new ActionRunner(Promise.resolve(webcontainer), () => ({}) as BoltShell);

    const action = {
      artifactId: 'artifact-1',
      messageId: 'message-1',
      actionId: 'action-2',
      action: { type: 'file' as const, filePath: 'src/App.tsx', content: 'export default function App() {}' },
    };

    runner.addAction(action);
    await runner.runAction(action);

    expect(runner.actions.get()['action-2']).toMatchObject({ status: 'failed', error: 'Action failed' });
    expect(webcontainer.fs.writeFile).toHaveBeenCalledWith('src/App.tsx', 'export default function App() {}');
  });
});

describe('ActionRunner cancellation', () => {
  it('does not start an outgoing server after cancellation while its shell was initializing', async () => {
    vi.useFakeTimers();

    try {
      let ready!: () => void;

      const shellReady = new Promise<void>((resolve) => {
        ready = resolve;
      });

      const executeCommand = vi.fn();

      const runner = new ActionRunner(
        Promise.resolve({} as WebContainer),
        () => ({ ready: () => shellReady, executeCommand, terminal: {}, process: {} }) as unknown as BoltShell,
      );
      const action = {
        artifactId: 'old-project',
        messageId: 'old-message',
        actionId: 'old-server',
        action: { type: 'start' as const, content: 'npm run dev' },
      };

      runner.addAction(action);

      const running = runner.runAction(action);
      await Promise.resolve();
      runner.abortAllActions();
      ready();
      await vi.advanceTimersByTimeAsync(2000);
      await running;

      expect(executeCommand).not.toHaveBeenCalled();
      expect(runner.actions.get()['old-server'].status).toBe('aborted');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ActionRunner shell sanitization and validation', () => {
  it('strips Windows host and redundant /home/project cd prefixes', () => {
    expect(sanitizeContainerShellCommand('cd "D:\\Code.Art\\data\\workspaces\\1" && npm run build')).toBe(
      'npm run build',
    );
    expect(sanitizeContainerShellCommand('cd "/home/project" && npm install --no-audit --no-fund')).toBe(
      'npm install --no-audit --no-fund',
    );
  });

  it('creates missing cd directory without duplicating the trailing && chain', async () => {
    const readdir = vi.fn().mockRejectedValue(new Error('ENOENT'));
    const executeCommand = vi.fn().mockResolvedValue({ output: '', exitCode: 0 });

    const runner = new ActionRunner(
      Promise.resolve({ workdir: '/home/project', fs: { readdir } } as unknown as WebContainer),
      () =>
        ({
          ready: vi.fn().mockResolvedValue(undefined),
          executeCommand,
          terminal: {},
          process: {},
        }) as unknown as BoltShell,
    );

    const action = {
      artifactId: 'setup',
      messageId: 'm1',
      actionId: 'a1',
      action: { type: 'shell' as const, content: 'cd "apps/web" && npm install' },
    };
    runner.addAction(action);
    await runner.runAction(action);

    expect(executeCommand).toHaveBeenCalledWith(
      expect.any(String),
      'mkdir -p apps/web && cd apps/web && npm install',
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });

  it('auto-installs missing dependencies on vite not found before retrying start', async () => {
    const executeCommand = vi
      .fn()
      .mockResolvedValueOnce({ output: 'sh: vite: not found', exitCode: 127 })
      .mockResolvedValueOnce({ output: 'added 50 packages', exitCode: 0 })
      .mockResolvedValueOnce({ output: 'VITE ready', exitCode: 0 });

    const webcontainer = {
      workdir: '/home/project',
      fs: {
        readFile: vi.fn().mockResolvedValue('{}'),
        readdir: vi.fn().mockResolvedValue(['package.json']),
      },
    } as unknown as WebContainer;

    const runner = new ActionRunner(
      Promise.resolve(webcontainer),
      () =>
        ({
          ready: vi.fn().mockResolvedValue(undefined),
          executeCommand,
          terminal: {},
          process: {},
        }) as unknown as BoltShell,
    );

    const action = {
      artifactId: 'setup',
      messageId: 'm1',
      actionId: 'start-1',
      action: { type: 'start' as const, content: 'cd "/home/project" && npm run dev' },
    };
    runner.addAction(action);
    await runner.runAction(action);

    expect(executeCommand).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      'npm run dev',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(executeCommand).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      'npm install --no-audit --no-fund',
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(executeCommand).toHaveBeenNthCalledWith(
      3,
      expect.any(String),
      'npm run dev',
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });
});
