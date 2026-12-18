import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Phase 15 — follow-up: build stuck-state regressions.
 *
 * Source-level contract tests for the two client bugs that left the UI frozen
 * on "در حال آماده‌سازی..." after a cancelled or failed build turn:
 * the build banner was never cleared on the error/cancel path, and the
 * stream-recovery polling loop ran silently for up to ten minutes.
 */

const read = (path: string) => readFileSync(path, 'utf8');

describe('Phase 15 build stuck-state contracts', () => {
  describe('Chat.client.tsx build banner lifecycle', () => {
    it('skips the post-build quality gate when the turn was cancelled', () => {
      const source = read('app/components/chat/Chat.client.tsx');

      expect(source).toContain('const wasCancelled = result.exitCode === 130;');
      expect(source).toContain("if (effectiveMode === 'build' && !wasCancelled) {");
      expect(source).toContain('const wasCancelledDesktop = result.exitCode === 130;');
      expect(source).toContain("if (effectiveMode === 'build' && !wasCancelledDesktop) {");
    });

    it('clears the build banner on every build error path', () => {
      const source = read('app/components/chat/Chat.client.tsx');

      // Both the web-codex and desktop-codex catch blocks must clear the banner.
      const cleared = source.match(/A failed\/disconnected build must never leave/g) ?? [];

      expect(cleared.length).toBeGreaterThanOrEqual(2);
      expect(source).toMatch(/toast\.error\(errText\);[\s\S]{0,200}?clearBuildStage\(\);/);
    });
  });

  describe('codex-client.ts stream recovery', () => {
    it('emits a progress event before the silent recovery polling loop', () => {
      const source = read('app/lib/desktop/codex-client.ts');

      expect(source).toContain("label: 'stream-recovery'");
      expect(source).toContain('ارتباط استریم قطع شد؛ در حال بازیابی وضعیت اجرا از سرور...');

      // The feedback event must fire before the bounded polling loop starts.
      const feedbackIndex = source.indexOf("label: 'stream-recovery'");
      const loopIndex = source.indexOf('for (let attempt = 0; attempt < 1200');

      expect(feedbackIndex).toBeGreaterThan(-1);
      expect(loopIndex).toBeGreaterThan(feedbackIndex);
    });
  });

  describe('Chat.client.tsx auto-heal infrastructure guard', () => {
    it('does not dispatch auto-heal when only the browser audit is unavailable', () => {
      const source = read('app/components/chat/Chat.client.tsx');

      expect(source).toContain("if (audit.staticPassed && audit.browserState === 'unavailable') {");

      // The guard must sit before the heal dispatch decision (call site, not import).
      const guardIndex = source.indexOf("if (audit.staticPassed && audit.browserState === 'unavailable') {");
      const healIndex = source.indexOf('evaluateAutoHealAttempt(autoHealStateRef.current');

      expect(guardIndex).toBeGreaterThan(-1);
      expect(healIndex).toBeGreaterThan(guardIndex);
    });
  });
});
