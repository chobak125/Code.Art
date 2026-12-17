import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getChatRequestFiles } from '~/lib/common/chatRequestFiles';
import { buildProjectContextMetadata, resolveProjectFileCount } from '~/lib/common/project-context';
import type { FileMap } from '~/lib/stores/files';

const repositoryPath = (relativePath: string) => fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));

describe('Phase 0 remediation gap characterization', () => {
  it('CTX-01: native-agent optimization preserves authoritative metadata separately', () => {
    const files: FileMap = {
      '/home/project/package.json': { type: 'file', content: '{"scripts":{"dev":"vite"}}', isBinary: false },
      '/home/project/src/App.tsx': { type: 'file', content: 'export function App() {}', isBinary: false },
      '/home/project/.env': { type: 'file', content: 'SECRET=redacted', isBinary: false, isLocked: true },
    };

    const reducedRequestFiles = getChatRequestFiles(files, true);
    const projectContext = buildProjectContextMetadata(files);

    expect(Object.keys(files)).toContain('/home/project/src/App.tsx');
    expect(Object.keys(reducedRequestFiles)).toEqual(['/home/project/.env']);
    expect(reducedRequestFiles).not.toHaveProperty('/home/project/package.json');
    expect(reducedRequestFiles).not.toHaveProperty('/home/project/src/App.tsx');
    expect(projectContext.paths).toEqual(expect.arrayContaining(['package.json', 'src/App.tsx']));
    expect(resolveProjectFileCount(projectContext, reducedRequestFiles)).toBe(2);
  });

  it('PLAN-01: the existing-project Plan route accepts bounded read-only workspace context', async () => {
    const source = await readFile(repositoryPath('app/routes/api.plan.ts'), 'utf8');

    expect(source).toMatch(/workspaceId:\s*z\./);
    expect(source).toContain('loadPlanWorkspaceContext');
    expect(source).toContain('This route is read-only. Do NOT run shell commands and do NOT modify files.');
    expect(source).not.toContain('Do NOT run shell commands and do NOT inspect local workspace files.');
  });

  it('VER-01: browser verification no longer defaults unavailable audits to success', async () => {
    const source = await readFile(repositoryPath('app/lib/orchestrator/unified-build-pipeline.ts'), 'utf8');

    // Phase 13 — the state vocabulary is passed/failed/unavailable/not-run.
    expect(source).toContain("let browserState: VerificationState = previewRequired ? 'unavailable' : 'not-run';");
    expect(source).toContain("const browserPassed = browserState === 'passed';");
    expect(source).toContain('browserVerificationAllowsCompletion(browserState, previewRequired)');
    expect(source).not.toContain('let browserPassed = true;');

    /*
     * Phase 13 — the preview requirement is resolved from plan criteria;
     * the blind `?? true` default is gone.
     */
    expect(source).toContain('resolvePreviewRequirement(');
    expect(source).not.toContain('input.previewRequired ?? true');
  });

  it('VER-03: completion uses a versioned criterion-specific evidence contract', async () => {
    const source = await readFile(repositoryPath('app/lib/.server/llm/agent-loop.ts'), 'utf8');

    expect(source).toContain('contractVersion: 2');
    expect(source).toContain('references unknown evidence');
    expect(source).not.toContain('evidence: progress.evidence }));');
  });
});
