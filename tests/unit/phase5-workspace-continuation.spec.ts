import { describe, expect, it } from 'vitest';
import {
  createWorkspaceManifest,
  isSecretWorkspacePath,
  normalizeWorkspaceRelativePath,
  planWorkspaceContinuation,
} from '~/lib/orchestrator/workspace-continuation-contract';

const manifest = (entries: Array<[string, string]>) =>
  createWorkspaceManifest(
    entries.map(([relativePath, revision]) => ({ relativePath, revision, size: 1, isBinary: false })),
  );

describe('Phase 5 workspace continuation contract', () => {
  it('allows one-sided changes and identifies files to transfer', () => {
    const result = planWorkspaceContinuation({
      base: manifest([['src/app.ts', 'a']]),
      local: manifest([['src/app.ts', 'b']]),
      server: manifest([
        ['src/app.ts', 'a'],
        ['README.md', 'r'],
      ]),
    });

    expect(result.conflicts).toEqual([]);
    expect(result.localChanged).toEqual(['src/app.ts']);
    expect(result.serverChanged).toEqual(['README.md']);
  });

  it('blocks divergent edits and delete/modify races', () => {
    const edited = planWorkspaceContinuation({
      base: manifest([['src/app.ts', 'a']]),
      local: manifest([['src/app.ts', 'local']]),
      server: manifest([['src/app.ts', 'server']]),
    });
    const deleted = planWorkspaceContinuation({
      base: manifest([['src/app.ts', 'a']]),
      local: manifest([]),
      server: manifest([['src/app.ts', 'server']]),
    });

    expect(edited.conflicts[0]).toMatchObject({ relativePath: 'src/app.ts', reason: 'both-modified' });
    expect(deleted.conflicts[0]).toMatchObject({ relativePath: 'src/app.ts', reason: 'delete-modify' });
  });

  it('excludes environment, credential, key, and internal continuation files', () => {
    expect(
      ['.env', '.env.local', 'certs/server.pem', 'private.key', '.codeart/continuation.json'].every(
        isSecretWorkspacePath,
      ),
    ).toBe(true);
    expect(isSecretWorkspacePath('src/app.ts')).toBe(false);
    expect(isSecretWorkspacePath('src/../.env')).toBe(true);
    expect(() => normalizeWorkspaceRelativePath('../outside.txt')).toThrow('مسیر نسبی پروژه نامعتبر است');
  });
});
