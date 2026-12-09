import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadPlanWorkspaceContext } from './plan-workspace-context';

describe('plan workspace read-only context', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('reads only the authenticated owner workspace without secrets or mutation', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'codeart-plan-context-'));
    roots.push(root);

    const ownerWorkspace = path.join(root, 'owner-a', 'project-1');
    const otherWorkspace = path.join(root, 'owner-b', 'project-1');
    await mkdir(path.join(ownerWorkspace, 'src', 'components'), { recursive: true });
    await mkdir(otherWorkspace, { recursive: true });

    const buttonPath = path.join(ownerWorkspace, 'src', 'components', 'Button.tsx');
    await writeFile(buttonPath, 'export const Button = () => <button>Save</button>;', 'utf8');
    await writeFile(path.join(ownerWorkspace, 'package.json'), '{"dependencies":{"react":"latest"}}', 'utf8');
    await writeFile(path.join(ownerWorkspace, '.env'), 'PRIVATE_KEY=secret', 'utf8');
    await writeFile(path.join(otherWorkspace, 'other-owner.txt'), 'must-not-leak', 'utf8');

    const before = await stat(buttonPath);

    const context = await loadPlanWorkspaceContext({
      ownerKey: 'owner-a',
      workspaceId: 'project-1',
      prompt: 'Change the Button label',
      env: { CODEART_WORKSPACES_DIR: root } as never,
    });

    const after = await stat(buttonPath);

    expect(context?.files.map((file) => file.path)).toContain('src/components/Button.tsx');
    expect(context?.files.map((file) => file.path)).toContain('package.json');
    expect(context?.files.map((file) => file.path)).not.toContain('.env');
    expect(JSON.stringify(context)).not.toContain('must-not-leak');
    expect(await readFile(buttonPath, 'utf8')).toContain('Save');
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });

  it('uses a bounded client snapshot only when the authenticated server workspace is empty', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'codeart-plan-context-empty-'));
    roots.push(root);

    const fallback = {
      version: 1 as const,
      files: [{ path: 'src/App.tsx', content: 'export function App() { return null }' }],
      truncated: false,
    };

    await expect(
      loadPlanWorkspaceContext({
        ownerKey: 'owner-a',
        workspaceId: 'browser-only',
        prompt: 'Plan an edit',
        clientFallback: fallback,
        env: { CODEART_WORKSPACES_DIR: root } as never,
      }),
    ).resolves.toEqual(fallback);
  });
});
