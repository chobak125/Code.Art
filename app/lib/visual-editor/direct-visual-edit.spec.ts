import { describe, expect, it } from 'vitest';
import { applyDirectVisualEditsToFiles, mergeTailwindClasses } from './direct-visual-edit';
import { buildCodexExecArgs } from '~/lib/desktop/codex-protocol';

describe('Wave 2: Direct Zero-Credit Visual Edits & Vision Loop', () => {
  it('merges Tailwind classes while replacing conflicting utilities in the same family', () => {
    const merged = mergeTailwindClasses('px-4 py-2 bg-blue-500 text-sm rounded-md', [
      'bg-[#10b981]',
      'text-[18px]',
      'rounded-[16px]',
    ]);
    expect(merged).toContain('px-4');
    expect(merged).toContain('bg-[#10b981]');
    expect(merged).not.toContain('bg-blue-500');
    expect(merged).toContain('text-[18px]');
    expect(merged).not.toContain('text-sm');
    expect(merged).toContain('rounded-[16px]');
    expect(merged).not.toContain('rounded-md');
  });

  it('mutates JSX text and Tailwind styles directly via exact data-ca-loc source location', () => {
    const files = {
      '/home/project/src/App.tsx': [
        'export function App() {',
        '  return (',
        '    <button className="px-4 py-2 bg-blue-500 text-white">رزرو نوبت</button>',
        '  );',
        '}',
      ].join('\n'),
    };

    const res = applyDirectVisualEditsToFiles(
      files,
      {
        tagName: 'button',
        originalText: 'رزرو نوبت',
        sourceLoc: 'src/App.tsx:3:5',
      },
      [
        { property: 'textContent', value: 'رزرو آنلاین فوری' },
        { property: 'background-color', value: '#059669' },
      ],
    );

    expect(res.ok).toBe(true);
    expect(res.nextContent).toContain('bg-[#059669]');
    expect(res.nextContent).not.toContain('bg-blue-500');
    expect(res.nextContent).toContain('>رزرو آنلاین فوری</button>');
  });

  it('falls back cleanly to tag + text/class matching when sourceLoc is absent', () => {
    const files = {
      '/home/project/src/Hero.tsx': '<section><h1 className="text-3xl font-bold">سالن زیبایی رز</h1></section>',
    };

    const res = applyDirectVisualEditsToFiles(
      files,
      {
        tagName: 'h1',
        className: 'text-3xl font-bold',
        originalText: 'سالن زیبایی رز',
      },
      [{ property: 'textContent', value: 'سالن زیبایی لوکس رز' }],
    );

    expect(res.ok).toBe(true);
    expect(res.nextContent).toContain('سالن زیبایی لوکس رز');
  });

  it('cleanly merges styles into shadcn cn(...) and template literal className without duplicate attributes', () => {
    const files = {
      '/home/project/src/Card.tsx':
        'export const Card = () => <div className={cn("p-4 rounded-lg", active && "border")}>کارت رزرو</div>;',
    };

    const res = applyDirectVisualEditsToFiles(
      files,
      { tagName: 'div', originalText: 'کارت رزرو', sourceLoc: 'src/Card.tsx:1:27' },
      [{ property: 'background-color', value: '#0f172a' }],
    );

    expect(res.ok).toBe(true);
    expect(res.nextContent).toContain('cn("p-4 rounded-lg", active && "border", "bg-[#0f172a]")');
    expect((res.nextContent?.match(/className=/g) || []).length).toBe(1);
  });

  it('attaches --image flags to buildCodexExecArgs for Vision Self-Heal and strips raw auto model', () => {
    const args = buildCodexExecArgs({
      model: 'auto',
      useStdin: true,
      workspaceDir: '/tmp/ws',
      imagePaths: ['/tmp/ws/.codeart/audit/desktop.jpg', '/tmp/ws/.codeart/audit/mobile.jpg'],
    });

    expect(args).not.toContain('--model');
    expect(args).toContain('--image');
    expect(args).toContain('/tmp/ws/.codeart/audit/desktop.jpg');
    expect(args).toContain('/tmp/ws/.codeart/audit/mobile.jpg');
  });
});
