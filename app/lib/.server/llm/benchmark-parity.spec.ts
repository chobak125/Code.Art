import { describe, expect, it, vi } from 'vitest';
import { parseNanoClassifierVerdict, routeTaskHybrid } from './hybrid-model-router';
import {
  buildWebSearchDecisionPrompt,
  parseWebSearchDecisionJson,
  runAiDrivenWebResearch,
} from './unified-web-research';
import { getProductArchitectMandate } from '~/lib/common/prompts/product-architect';
import { buildCodexOrchestratedPrompt } from '~/lib/desktop/codex-protocol';
import { AUTO_MODEL_ID } from '~/lib/modules/llm/model-router';
import { buildPlanGenerationPrompt, parseMarkdownPlanResponse } from '~/lib/orchestrator/plan-protocol';

describe('Lovable & Cursor Benchmark Parity — Behavioral Suite', () => {
  describe('1. Unified Execution & Verification Contract across Codex CLI & API', () => {
    it('injects INSPECT -> PLAN -> IMPLEMENT -> VERIFY -> COMPLETE into Codex build prompts', () => {
      const prompt = buildCodexOrchestratedPrompt({
        chatMode: 'build',
        userPrompt: 'یک فرم رزرو ساده بساز',
        existingFilePaths: ['src/App.tsx'],
        hasCliWebBridge: true,
      });

      expect(prompt).toContain('INSPECT → PLAN → IMPLEMENT → VERIFY → COMPLETE');
      expect(prompt).toContain('MANDATORY VERIFICATION GATE');
      expect(prompt).toContain('$CODEART_WEB_TOOL');
    });

    it('preserves small-edit scope and refuses fake external integrations', () => {
      const mandate = getProductArchitectMandate({ isPersian: true });

      const prompt = buildCodexOrchestratedPrompt({
        chatMode: 'build',
        userPrompt: 'فقط متن دکمه ثبت را به ادامه تغییر بده',
        existingFilePaths: ['src/components/SignupButton.tsx'],
      });

      expect(mandate).toContain('A small edit must remain surgical');
      expect(mandate).toContain('Never present mock data or a simulated integration as completed live functionality');
      expect(mandate).not.toContain('Treat every short or terse user prompt as a product brief to expand');
      expect(prompt).toContain('change only the smallest relevant surface');
      expect(prompt).toContain('preserve unaffected behavior');
    });

    it('omits web search instructions when webSearchEnabled is false', () => {
      const prompt = buildCodexOrchestratedPrompt({
        chatMode: 'build',
        userPrompt: 'رنگ دکمه را عوض کن',
        existingFilePaths: ['src/App.tsx'],
        hasCliWebBridge: false,
      });

      expect(prompt).not.toContain('WEB RESEARCH ON DEMAND');
    });
  });

  describe('2. Adaptive Planning (Zero Rigid 7-Section Boilerplate)', () => {
    it('scales plan instructions adaptively without forcing fixed benchmark/DB sections', () => {
      const prompt = buildPlanGenerationPrompt({ userPrompt: 'یه ماشین حساب علمی بساز' });
      expect(prompt).toContain('ADAPTIVE PLANNING PRINCIPLES');
      expect(prompt).not.toContain('## تحلیل بنچ‌مارک‌ها و منطق محصول');
      expect(prompt).toContain(
        'Only include database tables, auth, or backend endpoints if the requested app actually needs persistence',
      );
    });

    it('accepts concise focused plans while still rejecting commentary stubs', () => {
      const concisePlan = [
        '# اصلاح رنگ و فونت دکمه اصلی',
        '',
        '## تغییرات فایل‌ها',
        '- `src/components/Button.tsx`: تغییر کلاس پس‌زمینه به سبز زمردی و افزودن حالت hover.',
        '- `src/App.tsx`: بررسی کنتراست در حالت تاریک و روشن.',
      ].join('\n');

      const parsed = parseMarkdownPlanResponse(concisePlan, 'رنگ دکمه رو سبز کن');
      expect(parsed).not.toBeNull();
      expect(parsed?.title).toBe('اصلاح رنگ و فونت دکمه اصلی');

      const stub = 'در حال بررسی فایل‌ها هستم تا پلن را آماده کنم...';
      expect(parseMarkdownPlanResponse(stub, 'رنگ دکمه رو سبز کن')).toBeNull();
    });
  });

  describe('3. AI-Driven Web Search (Zero Brittle Keyword Regexes)', () => {
    it('runs zero searches when AI decides live search is unnecessary', async () => {
      const onSearchQuery = vi.fn();

      const result = await runAiDrivenWebResearch({
        userPrompt: 'رنگ دکمه ثبت نام را آبی کن',
        decideWithAi: async () => '{"shouldSearch":false,"queries":[]}',
        onSearchQuery,
      });

      expect(result).toBeUndefined();
      expect(onSearchQuery).not.toHaveBeenCalled();
    });

    it('parses valid AI search decisions cleanly and rejects malformed output', () => {
      expect(
        parseWebSearchDecisionJson(
          '{"shouldSearch":true,"queries":["Fresha salon booking features","Booksy scheduling"]}',
        ),
      ).toEqual({
        shouldSearch: true,
        queries: ['Fresha salon booking features', 'Booksy scheduling'],
      });
      expect(parseWebSearchDecisionJson('not json at all')).toEqual({ shouldSearch: false, queries: [] });
      expect(buildWebSearchDecisionPrompt('تست')).toContain('Return ONLY valid JSON');
    });
  });

  describe('4. 3-Layer Hybrid Model Router (Role + Nano-Classifier + Auto-Escalation)', () => {
    const models = ['gpt-5.6-luna', 'gpt-6.1-sol'];

    it('Layer 1: routes greenfield builds and auxiliary roles in 0ms without calling Nano-Classifier', async () => {
      const nanoSpy = vi.fn(async () => 'light' as const);

      const greenfield = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'یه سیستم مدیریت مطب بساز',
        chatMode: 'build',
        existingFileCount: 0,
        nanoClassifier: nanoSpy,
      });
      expect(greenfield.tier).toBe('strong');
      expect(greenfield.model).toBe('gpt-6.1-sol');
      expect(nanoSpy).not.toHaveBeenCalled();

      const aux = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'suggest next steps',
        chatMode: 'build',
        existingFileCount: 10,
        explicitTaskKind: 'suggestions',
        nanoClassifier: nanoSpy,
      });
      expect(aux.tier).toBe('light');
      expect(aux.model).toBe('gpt-5.6-luna');
      expect(nanoSpy).not.toHaveBeenCalled();
    });

    it('Layer 2: invokes Nano-Classifier on ambiguous mid-project edits and falls back safely on timeout', async () => {
      const lightDecision = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'متن هدر رو کمی دوستانه‌تر کن',
        chatMode: 'build',
        existingFileCount: 15,
        nanoClassifier: async () => 'light',
      });
      expect(lightDecision.model).toBe('gpt-5.6-luna');
      expect(lightDecision.reason).toBe('nano-classifier-light');

      const strongDecision = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'سیستم امتیازدهی و فیلتر پیشرفته اضافه کن',
        chatMode: 'build',
        existingFileCount: 15,
        nanoClassifier: async () => 'strong',
      });
      expect(strongDecision.model).toBe('gpt-6.1-sol');
      expect(strongDecision.reason).toBe('nano-classifier-strong');

      // Timeout fallback must never hang
      const fallbackDecision = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: 'رنگ دکمه رو سبز کن',
        chatMode: 'build',
        existingFileCount: 15,
        classifierTimeoutMs: 25,
        nanoClassifier: async () => new Promise(() => undefined),
      });
      expect(fallbackDecision.model).toBe('gpt-5.6-luna');
      expect(parseNanoClassifierVerdict('STRONG')).toBe('strong');
      expect(parseNanoClassifierVerdict('light')).toBe('light');
      expect(parseNanoClassifierVerdict('maybe')).toBeNull();
    });

    it('Layer 3: unconditionally escalates to strong model on auto-heal attempt 2+', async () => {
      const nanoSpy = vi.fn(async () => 'light' as const);

      const escalated = await routeTaskHybrid({
        requestedModel: AUTO_MODEL_ID,
        availableModels: models,
        prompt: '[CODEART SILENT AUTO-HEAL — ATTEMPT 2/3]',
        chatMode: 'build',
        existingFileCount: 12,
        isAutoHeal: true,
        autoHealAttempt: 2,
        nanoClassifier: nanoSpy,
      });

      expect(escalated.model).toBe('gpt-6.1-sol');
      expect(escalated.reason).toBe('auto-heal-escalation');
      expect(nanoSpy).not.toHaveBeenCalled();
    });
  });
});
