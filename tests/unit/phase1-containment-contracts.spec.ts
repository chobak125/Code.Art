import { describe, expect, it } from 'vitest';
import { buildIsolatedPublishDockerArgs } from '~/lib/.server/deployments/publish-executor';
import { resolveCodexPermissionPolicy } from '~/lib/desktop/codex-permission-policy';
import { buildCodexExecArgs } from '~/lib/desktop/codex-protocol';
import {
  browserVerificationAllowsCompletion,
  readLegacyBrowserVerification,
  type BrowserVerificationState,
} from '~/lib/orchestrator/browser-verification';

describe('Phase 1 containment contracts', () => {
  it.each<[BrowserVerificationState, boolean]>([
    ['passed', true],
    ['failed', false],
    ['unavailable', false],
    ['not-run', false],
    ['not-required', false],
  ])('VER-01: preview-required completion handles %s fail-closed', (state, expected) => {
    expect(browserVerificationAllowsCompletion(state, true)).toBe(expected);
  });

  it('VER-01: supports legacy booleans without mapping missing required evidence to passed', () => {
    expect(readLegacyBrowserVerification(true, true)).toBe('passed');
    expect(readLegacyBrowserVerification(false, true)).toBe('failed');
    expect(readLegacyBrowserVerification(undefined, true)).toBe('unavailable');

    // Phase 13 — the legacy `not-required` vocabulary normalizes to `not-run`.
    expect(readLegacyBrowserVerification(undefined, false)).toBe('not-run');
    expect(readLegacyBrowserVerification('not-required', false)).toBe('not-run');
  });

  it.each(['win32', 'linux'] as const)('SEC-03: %s uses the same safe Codex policy', () => {
    const buildPolicy = resolveCodexPermissionPolicy('build');
    const discussPolicy = resolveCodexPermissionPolicy('discuss');
    expect(buildPolicy).toEqual({
      sandbox: 'workspace-write',
      approvalPolicy: 'automatic-review',
      dangerousBypass: false,
    });
    expect(discussPolicy).toEqual({ sandbox: 'read-only', approvalPolicy: 'never', dangerousBypass: false });
    expect(buildCodexExecArgs({ chatMode: 'build', useStdin: true })).not.toContain(
      '--dangerously-bypass-approvals-and-sandbox',
    );
    expect(buildCodexExecArgs({ chatMode: 'build', useStdin: true })).toContain('--approve-for-me');
    expect(buildCodexExecArgs({ chatMode: 'build', useStdin: true })).not.toContain('danger-full-access');
  });

  it('SEC-02: isolated publish args expose only explicit non-secret environment', () => {
    const args = buildIsolatedPublishDockerArgs('C:\\snapshot', ['npm', 'run', 'build'], {
      CODEART_SANDBOX_IMAGE: 'codeart-sandbox:test',
    });

    const joined = args.join(' ');
    expect(joined).toContain('--rm');
    expect(joined).toContain('no-new-privileges:true');
    expect(joined).toContain('CI=true');
    expect(joined).not.toContain('SESSION_SECRET');
    expect(joined).not.toContain('DATABASE_URL');
    expect(joined).not.toContain('OPENAI_API_KEY');
  });
});
