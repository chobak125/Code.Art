import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getChatRequestFiles } from '~/lib/common/chatRequestFiles';
import type { FileMap } from '~/lib/stores/files';

const repositoryPath = (relativePath: string) => fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));

describe('Phase 0 remediation gap characterization', () => {
  it('CTX-01: the native-agent optimization removes authoritative unlocked project paths', () => {
    const files: FileMap = {
      '/home/project/package.json': { type: 'file', content: '{"scripts":{"dev":"vite"}}', isBinary: false },
      '/home/project/src/App.tsx': { type: 'file', content: 'export function App() {}', isBinary: false },
      '/home/project/.env': { type: 'file', content: 'SECRET=redacted', isBinary: false, isLocked: true },
    };

    const reducedRequestFiles = getChatRequestFiles(files, true);

    expect(Object.keys(files)).toContain('/home/project/src/App.tsx');
    expect(Object.keys(reducedRequestFiles)).toEqual(['/home/project/.env']);
    expect(reducedRequestFiles).not.toHaveProperty('/home/project/package.json');
    expect(reducedRequestFiles).not.toHaveProperty('/home/project/src/App.tsx');
  });

  it('PLAN-01: the existing-project Plan route explicitly forbids workspace inspection', async () => {
    const source = await readFile(repositoryPath('app/routes/api.plan.ts'), 'utf8');

    expect(source).toContain('Do NOT run shell commands and do NOT inspect local workspace files.');
    expect(source).not.toMatch(/workspaceId:\s*z\./);
  });

  it('VER-01: browser verification starts passed and audit unavailability is swallowed', async () => {
    const source = await readFile(repositoryPath('app/lib/orchestrator/unified-build-pipeline.ts'), 'utf8');

    expect(source).toContain('let browserPassed = true;');
    expect(source).toMatch(/catch\s*\{\s*\/\/ Non-fatal if audit endpoint is unreachable[\s\S]*?\n\s*\}/);
    expect(source).toContain('const passed = staticResult.passed && browserPassed;');
  });

  it('VER-03: every completed criterion receives the same global evidence list', async () => {
    const source = await readFile(repositoryPath('app/lib/.server/llm/agent-loop.ts'), 'utf8');

    expect(source).toContain(
      'criteria: plannedCriteria.map((criterion) => ({ id: criterion.id, evidence: progress.evidence }))',
    );
  });
});