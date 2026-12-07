import { afterEach, describe, expect, it, vi } from 'vitest';
import { getTemplates, selectStarterTemplate } from './selectStarterTemplate';

describe('getTemplates', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('instructs the model to implement the original request after importing a template', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify([
            { name: 'package.json', path: 'package.json', content: '{"scripts":{"dev":"vite"}}' },
            { name: 'prompt', path: '.bolt/prompt', content: 'Keep the starter structure.' },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const result = await getTemplates('Vite React', 'Kanban board');

    expect(result?.userMessage).toContain('Do not stop after a plan');
    expect(result?.userMessage).toContain('ask whether to proceed');
    expect(result?.userMessage).toContain('install dependencies if needed, start the app, and run relevant checks');
    expect(result?.userMessage).toContain('Keep the starter structure.');
    expect(result?.assistantMessage).toContain('<boltArtifact id="imported-files"');
    expect(result?.setupMessage).toContain('<boltArtifact id="project-setup"');
    expect(result?.setupMessage).toContain('<boltAction type="shell">npm install --no-audit --no-fund</boltAction>');
    expect(result?.setupMessage).toContain('<boltAction type="start">npm run dev</boltAction>');
  });
});

describe('selectStarterTemplate', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['Find food near 26003', 'Find food near 26003 using browser use', 'Explain how React hooks work'])(
    'does not initialize a project for the information request %s',
    async (message) => {
      expect((await selectStarterTemplate({ message })).template).toBe('blank');
    },
  );

  it('keeps a starter when research is part of a build request', async () => {
    expect(
      (await selectStarterTemplate({ message: 'Research local restaurants and build a React food finder' })).template,
    ).toBe('Vite React');
  });

  it.each([
    ['Make a React kanban board', 'Vite React'],
    ['Make a hello world blog using Astro', 'Basic Astro'],
  ])('selects the explicitly requested framework for %s without a model call', async (message, template) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await selectStarterTemplate({
      message,
      model: 'free-model',
      provider: { name: 'OpenRouter', staticModels: [] },
    });

    expect(result.template).toBe(template);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('selects CodeArt Shadcn Starter for Persian and generic web app prompts without network calls', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const persianResult = await selectStarterTemplate({
      message: 'یه پنل میخوام که بهم سیگنال ترید فیوچرز و اسپات بده',
    });
    expect(persianResult.template).toBe('CodeArt Shadcn Starter');

    const englishResult = await selectStarterTemplate({
      message: 'Build an analytics dashboard with charts and filters',
    });
    expect(englishResult.template).toBe('CodeArt Shadcn Starter');

    const tpl = await getTemplates('CodeArt Shadcn Starter', 'پنل ترید');
    expect(tpl?.files.some((f) => f.path === 'src/components/ui/switch.tsx')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('treats Persian information questions as blank when no build intent is present', async () => {
    const res = await selectStarterTemplate({ message: 'توضیح بده هوک useEffect در ری‌اکت چطور کار میکنه' });
    expect(res.template).toBe('blank');
  });
});
