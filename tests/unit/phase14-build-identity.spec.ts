import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCodexOrchestratedPrompt } from '~/lib/desktop/codex-protocol';
import { serializeCanonicalRequest } from '~/lib/orchestrator/canonical-request-contract';
import {
  extractUserPaletteHexes,
  generateDesignDirection,
  peekDesignDirection,
  renderDesignDirectionBlock,
  resetDesignDirection,
  resolveDesignDirectionForProject,
} from '~/lib/orchestrator/design-direction';
import { MAX_DISCOVERY_ROUNDS, shouldAskDiscoveryQuestions } from '~/lib/orchestrator/smart-discovery';
import { getDomainStarterFiles, detectProjectDomain } from '~/lib/templates/domain-starter-library';
import { buildClarifyLlmPrompt, parseDynamicDiscoveryJson } from '~/routes/api.clarify';

/**
 * Phase 14 — build output quality identity:
 * domain-aware starter library, locked per-project design direction injected
 * through the shared canonical serializer (identical for API and both Codex
 * engines), and the two-round clarification ceiling.
 */

function makeLocalStorage() {
  const map = new Map<string, string>();

  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
}

describe('domain detection', () => {
  it('classifies bilingual domain signals', () => {
    expect(detectProjectDomain('یک فروشگاه آنلاین با سبد خرید و پرداخت بساز')).toBe('ecommerce');
    expect(detectProjectDomain('داشبورد مدیریت اشتراک و KPI می‌خوام')).toBe('saas_dashboard');
    expect(detectProjectDomain('سیستم رزرو نوبت کلینیک با تقویم')).toBe('booking_app');
    expect(detectProjectDomain('وبلاگ شخصی با انتشار مقاله و دسته‌بندی')).toBe('content_platform');
    expect(detectProjectDomain('Build an ecommerce store with cart and checkout')).toBe('ecommerce');
    expect(detectProjectDomain('a portfolio site for a photographer with projects')).toBe('portfolio');
  });

  it('falls back to general for ambiguous prompts', () => {
    expect(detectProjectDomain('سلام')).toBe('general');
    expect(detectProjectDomain('یک ابزار کوچک بساز')).toBe('general');
    expect(detectProjectDomain('')).toBe('general');
  });

  it('resolves ties toward the more literal domain', () => {
    // Store words dominate over landing-page support words.
    expect(detectProjectDomain('فروشگاه آنلاین با صفحه فرود محصول')).toBe('ecommerce');
  });
});

describe('domain starter library', () => {
  it('returns a domain-shaped shell with the shared infrastructure', () => {
    const files = getDomainStarterFiles({ domain: 'ecommerce', rtl: true, title: 'فروشگاه من' });
    const paths = files.map((f) => f.path);

    expect(paths).toContain('package.json');
    expect(paths).toContain('src/App.tsx');
    expect(paths.some((p) => p.startsWith('src/domain/'))).toBe(true);

    const app = files.find((f) => f.path === 'src/App.tsx')!;

    expect(app.content).toContain('Cart');
    expect(files.every((f) => f.content.length > 0)).toBe(true);
  });

  it('keeps the general starter App for the general domain', () => {
    const files = getDomainStarterFiles({ domain: 'general', rtl: false, title: 'My App' });
    const paths = files.map((f) => f.path);

    expect(paths).toContain('src/App.tsx');
    expect(paths.some((p) => p.startsWith('src/domain/'))).toBe(false);
  });

  it('never ships the same shell for two different domains', () => {
    const shop = getDomainStarterFiles({ domain: 'ecommerce', rtl: true, title: 'x' });
    const dash = getDomainStarterFiles({ domain: 'saas_dashboard', rtl: true, title: 'x' });
    const shopApp = shop.find((f) => f.path === 'src/App.tsx')!.content;
    const dashApp = dash.find((f) => f.path === 'src/App.tsx')!.content;

    expect(shopApp).not.toBe(dashApp);
  });
});

describe('design direction generation', () => {
  it('is deterministic for the same prompt, domain and seed', () => {
    const input = { prompt: 'فروشگاه آنلاین کفش', domain: 'ecommerce' as const, seed: 'chat-1' };
    const a = generateDesignDirection(input);
    const b = generateDesignDirection(input);

    expect({ ...a, createdAt: '' }).toEqual({ ...b, createdAt: '' });
  });

  it('lets explicit user swatches override the generated palette', () => {
    const direction = generateDesignDirection({
      prompt: 'یک وبلاگ سفر',
      domain: 'content_platform',
      userPaletteHexes: ['#123456', '#abcdef'],
    });

    expect(direction.palette.colors.primary).toBe('#123456');
    expect(direction.palette.colors.accent).toBe('#abcdef');
  });

  it('renders a locked block carrying the domain structure directive', () => {
    const direction = generateDesignDirection({ prompt: 'داشبورد مالی', domain: 'saas_dashboard', seed: 'p1' });
    const block = renderDesignDirectionBlock(direction);

    expect(block).toContain('<design_direction locked="true">');
    expect(block).toContain('</design_direction>');
    expect(block).toContain('Project domain: dashboard/admin product');
    expect(block).toContain(direction.palette.colors.primary);
    expect(block.length).toBeLessThan(4000);
  });

  it('extracts up to three lowercase hex swatches from the enriched prompt', () => {
    const hexes = extractUserPaletteHexes('سبک: #AABBCC با له #00ff00 و #ffffff و #123456');

    expect(hexes).toEqual(['#aabbcc', '#00ff00', '#ffffff']);
  });
});

describe('design direction project lock', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeLocalStorage());
  });

  it('locks the first direction and reuses it on later turns', () => {
    const first = resolveDesignDirectionForProject({
      projectKey: 'chat-a',
      prompt: 'یک فروشگاه آنلاین کتاب با دسته‌بندی موضوعی و سبد خرید بساز تا مشتریان بتوانند راحت خرید کنند.',
    });
    const second = resolveDesignDirectionForProject({
      projectKey: 'chat-a',
      prompt: 'حالا صفحه پرداخت را اضافه کن',
    });

    expect(second.layout.id).toBe(first.layout.id);
    expect(second.palette.name).toBe(first.palette.name);
    expect(second.createdAt).toBe(first.createdAt);
  });

  it('keeps separate entries per project', () => {
    const storage = makeLocalStorage();
    vi.stubGlobal('localStorage', storage);

    resolveDesignDirectionForProject({ projectKey: 'chat-a', prompt: 'وبلاگ سفر آنلاین با مقالات متنوع' });
    resolveDesignDirectionForProject({ projectKey: 'chat-b', prompt: 'وبلاگ سفر آنلاین با مقالات متنوع' });

    const c = resolveDesignDirectionForProject({ projectKey: 'chat-c', prompt: 'سیستم رزرو عکاسی' });

    const raw = storage.getItem('codeart.designDirection.v1');
    const store = raw ? JSON.parse(raw) : {};

    expect(Object.keys(store)).toHaveLength(3);
    expect(c.domain).toBe('booking_app');

    // Each locked entry resolves back independently.
    expect(peekDesignDirection('chat-a')?.domain).toBe('content_platform');
    expect(peekDesignDirection('chat-c')).toBeDefined();
  });

  it('upgrades once when a weak short prompt is followed by a detailed one', () => {
    resolveDesignDirectionForProject({ projectKey: 'chat-w', prompt: 'فروشگاه' });

    const raw = localStorage.getItem('codeart.designDirection.v1');
    const store = raw ? (JSON.parse(raw) as Record<string, { sourcePromptLength: number }>) : {};

    expect(store['chat-w'].sourcePromptLength).toBeLessThan(60);

    resolveDesignDirectionForProject({
      projectKey: 'chat-w',
      prompt: 'یک فروشگاه آنلاین لوازم جانبی موبایل با فیلتر قیمت، سبد خرید کامل و checkout امن نیاز دارم.',
    });

    const upgradedRaw = localStorage.getItem('codeart.designDirection.v1');
    const upgraded = upgradedRaw ? (JSON.parse(upgradedRaw) as Record<string, { sourcePromptLength: number }>) : {};

    expect(upgraded['chat-w'].sourcePromptLength).toBeGreaterThanOrEqual(60);
  });

  it('peek never generates and reset forgets the locked identity', () => {
    expect(peekDesignDirection('chat-missing')).toBeUndefined();

    resolveDesignDirectionForProject({ projectKey: 'chat-r', prompt: 'داشبورد فروش' });
    expect(peekDesignDirection('chat-r')?.domain).toBe('saas_dashboard');

    resetDesignDirection('chat-r');
    expect(peekDesignDirection('chat-r')).toBeUndefined();
  });
});

describe('canonical pipeline parity for the design direction block', () => {
  const request = { version: 1 as const, prompt: 'فروشگاه بساز', mode: 'build' as const };
  const block = renderDesignDirectionBlock(generateDesignDirection({ prompt: 'فروشگاه بساز', seed: 'k' }));

  it('injects the block between the architect mandate and rules/skills', () => {
    const prompt = serializeCanonicalRequest({
      request,
      context: { architectMandate: 'MANDATE', designDirection: block, rulesAndSkillsPrompt: 'RULES' },
    });

    const text = prompt.replace(/\s+/g, ' ');

    expect(text).toContain('<design_direction locked="true">');
    expect(text.indexOf('MANDATE')).toBeLessThan(text.indexOf('<design_direction'));
    expect(text.indexOf('<design_direction')).toBeLessThan(text.indexOf('RULES'));
  });

  it('omits the block entirely when absent (backward compatible)', () => {
    const prompt = serializeCanonicalRequest({ request, context: { architectMandate: 'MANDATE' } });

    expect(prompt).not.toContain('design_direction');
  });

  it('builds the block into the Codex orchestrated prompt for build mode only', () => {
    const build = buildCodexOrchestratedPrompt({
      chatMode: 'build',
      userPrompt: 'فروشگاه بساز',
      designDirectionBlock: block,
    });
    const discuss = buildCodexOrchestratedPrompt({
      chatMode: 'discuss',
      userPrompt: 'فروشگاه بساز',
      designDirectionBlock: block,
    });

    expect(build).toContain('<design_direction locked="true">');
    expect(discuss).not.toContain('<design_direction');
  });
});

describe('multi-round clarification', () => {
  it('caps discovery at MAX_DISCOVERY_ROUNDS', () => {
    expect(MAX_DISCOVERY_ROUNDS).toBe(2);
    expect(shouldAskDiscoveryQuestions('یک سیستم مدیریت موجودی بساز', 'build', 1)).toBe(true);
    expect(shouldAskDiscoveryQuestions('یک سیستم مدیریت موجودی بساز', 'build', 2)).toBe(true);
    expect(shouldAskDiscoveryQuestions('یک سیستم مدیریت موجودی بساز', 'build', 3)).toBe(false);
  });

  it('switches to final-round instructions on the last round only', () => {
    const round1 = buildClarifyLlmPrompt('اپ مدیریت پارکینگ', undefined, { discoveryRound: 1 });
    const round2 = buildClarifyLlmPrompt('اپ مدیریت پارکینگ', undefined, { discoveryRound: 2 });

    expect(round1).not.toContain('LAST ROUND');
    expect(round2).toContain('LAST ROUND');
    expect(round2).toContain('At most 2 questions');
    expect(round2).toContain('needsClarification: false');
  });

  it('defaults to round one for legacy callers', () => {
    const legacy = buildClarifyLlmPrompt('اپ مدیریت پارکینگ');

    expect(legacy).not.toContain('LAST ROUND');
  });

  it('still validates final-round answers through the shared parser', () => {
    const plan = parseDynamicDiscoveryJson(
      JSON.stringify({
        intent: 'ambiguous',
        needsClarification: true,
        understanding: 'درخواست ثبت‌نام دوره فهمیدم.',
        questions: [
          {
            id: 'q1',
            question: 'ساختار پرداخت چطور باشد؟',
            options: ['آنلاین', 'حضوری'],
          },
        ],
      }),
    );

    expect(plan?.questions[0].question).toContain('پرداخت');
  });
});
