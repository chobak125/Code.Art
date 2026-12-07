import { describe, expect, it } from 'vitest';
import {
  CODEART_SHADCN_STARTER_NAME,
  detectIsPersianPrompt,
  getCodeArtShadcnStarterFiles,
} from './codeart-shadcn-starter';

describe('codeart-shadcn-starter', () => {
  it('detects Persian prompts reliably', () => {
    expect(detectIsPersianPrompt('یه پنل سیگنال ترید بساز')).toBe(true);
    expect(detectIsPersianPrompt('Build a crypto trading dashboard')).toBe(false);
  });

  it('provides a complete offline Vite + React + Tailwind + shadcn/ui + Recharts + RTL starter', () => {
    const files = getCodeArtShadcnStarterFiles({ rtl: true, title: 'پنل سیگنال' });
    const byPath = new Map(files.map((f) => [f.path, f.content]));

    expect(CODEART_SHADCN_STARTER_NAME).toBe('CodeArt Shadcn Starter');
    expect(byPath.has('package.json')).toBe(true);
    expect(byPath.has('tsconfig.json')).toBe(true);
    expect(byPath.has('vite.config.ts')).toBe(true);
    expect(byPath.has('tailwind.config.js')).toBe(true);
    expect(byPath.has('index.html')).toBe(true);
    expect(byPath.has('src/index.css')).toBe(true);
    expect(byPath.has('src/components/theme-provider.tsx')).toBe(true);
    expect(byPath.has('src/components/ui/button.tsx')).toBe(true);
    expect(byPath.has('src/components/ui/card.tsx')).toBe(true);
    expect(byPath.has('src/components/ui/switch.tsx')).toBe(true);
    expect(byPath.has('src/components/ui/tabs.tsx')).toBe(true);
    expect(byPath.has('src/components/ui/dialog.tsx')).toBe(true);
    expect(byPath.has('src/components/ui/sheet.tsx')).toBe(true);
    expect(byPath.has('src/components/ui/table.tsx')).toBe(true);

    const pkg = JSON.parse(byPath.get('package.json')!);
    expect(pkg.dependencies['lucide-react']).toBeTruthy();
    expect(pkg.dependencies.recharts).toBeTruthy();
    expect(pkg.dependencies.sonner).toBeTruthy();
    expect(pkg.scripts.dev).toContain('--host 0.0.0.0');

    const html = byPath.get('index.html')!;
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('lang="fa"');
    expect(html).toContain('Vazirmatn');

    // Starter must never ship @ts-nocheck
    for (const file of files) {
      expect(file.content).not.toContain('@ts-nocheck');
    }
  });
});
