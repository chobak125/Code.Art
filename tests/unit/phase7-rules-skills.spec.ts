import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteRuleOrSkill, listRulesAndSkills, upsertRuleOrSkill } from '~/lib/.server/rules-skills/store';
import {
  buildCodexOrchestratedPrompt,
  extractCodexProgressFromJsonLine,
  formatCodexConversationContext,
} from '~/lib/desktop/codex-protocol';
import {
  BUILTIN_RULE_SKILL_TEMPLATES,
  compileRulesAndSkillsPrompt,
  isSkillTriggered,
  toRuleSkillSlug,
  type RuleSkillItem,
} from '~/lib/rules-skills/types';

describe('Phase 7 Lovable-style Rules & Skills System', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('compiles account-wide and project-specific rules plus active/on-demand skills accurately', () => {
    const items: RuleSkillItem[] = [
      {
        id: 'r-account',
        kind: 'rule',
        scope: 'account',
        projectId: null,
        name: 'قانون فارسی RTL',
        slug: 'rtl-rule',
        description: '',
        content: 'همیشه فارسی و راست‌به‌چپ بنویس.',
        enabled: true,
        alwaysApply: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'r-other-proj',
        kind: 'rule',
        scope: 'project',
        projectId: 'proj-B',
        name: 'قانون پروژه دیگر',
        slug: 'other-rule',
        description: '',
        content: 'نباید در پروژه A دیده شود.',
        enabled: true,
        alwaysApply: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 's-trading',
        kind: 'skill',
        scope: 'project',
        projectId: 'proj-A',
        name: 'سیگنال ترید',
        slug: 'trading-signal',
        description: 'طراحی پنل اسپات و فیوچرز',
        content: 'نمایش TP/SL و اهرم با چیدمان صرافی.',
        enabled: true,
        alwaysApply: false,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 's-disabled',
        kind: 'skill',
        scope: 'account',
        projectId: null,
        name: 'مهارت خاموش',
        slug: 'disabled-skill',
        description: 'نباید ظاهر شود',
        content: 'خاموش است',
        enabled: false,
        alwaysApply: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];

    expect(isSkillTriggered(items[2], 'با /trading-signal یک پنل بساز')).toBe(true);
    expect(isSkillTriggered(items[2], 'سلام چطوری')).toBe(false);

    const compiledWithTrigger = compileRulesAndSkillsPrompt({
      items,
      projectId: 'proj-A',
      userMessage: 'لطفا با /trading-signal پنل بساز',
    });

    expect(compiledWithTrigger).toContain('قانون فارسی RTL');
    expect(compiledWithTrigger).toContain('نمایش TP/SL و اهرم');
    expect(compiledWithTrigger).not.toContain('نباید در پروژه A دیده شود');
    expect(compiledWithTrigger).not.toContain('مهارت خاموش');

    const compiledDirectoryOnly = compileRulesAndSkillsPrompt({
      items,
      projectId: 'proj-A',
      userMessage: 'یک صفحه ساده بساز',
    });

    expect(compiledDirectoryOnly).toContain('/trading-signal');
    expect(compiledDirectoryOnly).not.toContain('نمایش TP/SL و اهرم');
  });

  it('persists, promotes between project and account scope, and deletes rules/skills locally', async () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'codeart-rules-'));
    tempDirs.push(tmpDir);

    const env = { CODEART_RULES_DIR: tmpDir };

    const created = await upsertRuleOrSkill(
      'user-1',
      {
        kind: 'skill',
        scope: 'project',
        projectId: 'proj-1',
        name: 'مهارت فروشگاه',
        description: 'سبد خرید و تسویه',
        content: 'از Zustand برای سبد خرید استفاده کن.',
        alwaysApply: false,
      },
      env,
    );

    expect(created.scope).toBe('project');
    expect(created.projectId).toBe('proj-1');
    expect(toRuleSkillSlug('My Skill 1!')).toBe('my-skill-1');
    expect(BUILTIN_RULE_SKILL_TEMPLATES.length).toBeGreaterThanOrEqual(6);

    const listProj1 = await listRulesAndSkills('user-1', 'proj-1', env);
    expect(listProj1).toHaveLength(1);

    // Promote to account-wide so proj-2 also receives it
    await upsertRuleOrSkill(
      'user-1',
      {
        id: created.id,
        kind: 'skill',
        scope: 'account',
        name: created.name,
        description: created.description,
        content: created.content,
        alwaysApply: false,
      },
      env,
    );

    const listProj2 = await listRulesAndSkills('user-1', 'proj-2', env);
    expect(listProj2).toHaveLength(1);
    expect(listProj2[0].scope).toBe('account');

    expect(await deleteRuleOrSkill('user-1', created.id, env)).toBe(true);
    expect(await listRulesAndSkills('user-1', 'proj-2', env)).toHaveLength(0);
  });

  it('preserves Discuss mode conversation history when switching to Codex Build/Agent mode', () => {
    const history = formatCodexConversationContext([
      {
        role: 'user',
        text: '[Model: gpt-5.6-luna]\n\n[Provider: CodexCLI]\n\nفقط سیگنال - هدف lbank - وب اپ موبایل PWA',
      },
      { role: 'assistant', text: 'ساختار PWA موبایلی با LBank Futures و تایم‌فریم‌های 4h/1h/15m/5m طراحی شد.' },
    ]);

    expect(history).not.toContain('[Model:');
    expect(history).toContain('lbank');
    expect(history).toContain('4h/1h/15m/5m');

    const prompt = buildCodexOrchestratedPrompt({
      chatMode: 'build',
      userPrompt: 'خب کار رو شروع کن',
      conversationTurns: [
        { role: 'user', text: 'پنل سیگنال LBank Futures بساز' },
        { role: 'assistant', text: 'طراحی تایید شد.' },
      ],
      rulesAndSkillsPrompt: '<codeart_rules_and_skills>RTL Rule</codeart_rules_and_skills>',
      existingFilePaths: [],
    });

    expect(prompt).toContain('<conversation_history>');
    expect(prompt).toContain('LBank Futures');
    expect(prompt).toContain('<codeart_rules_and_skills>');
    expect(prompt).toContain('execute them IMMEDIATELY');
    expect(prompt).toContain('NEVER launch persistent dev/watch servers');
    expect(prompt).toContain('خب کار رو شروع کن');

    expect(extractCodexProgressFromJsonLine(JSON.stringify({ type: 'turn.started' }))).toMatchObject({
      label: 'codex-turn',
      status: 'in-progress',
    });

    expect(
      extractCodexProgressFromJsonLine(
        JSON.stringify({
          type: 'item.completed',
          item: { id: 'f1', type: 'file_change', changes: [{ path: 'src/App.tsx', kind: 'add' }] },
        }),
      ),
    ).toMatchObject({
      label: 'codex-file-f1',
      status: 'complete',
      fileChanged: true,
    });

    expect(
      extractCodexProgressFromJsonLine(
        JSON.stringify({
          type: 'item.started',
          item: { id: 'c1', type: 'command_execution', command: 'npm run build' },
        }),
      ),
    ).toMatchObject({
      label: 'codex-cmd-c1',
      status: 'in-progress',
    });
  });
});
