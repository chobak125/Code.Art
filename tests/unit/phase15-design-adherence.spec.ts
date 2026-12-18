import { describe, expect, it } from 'vitest';
import { generateDesignDirection, hexToHslTriple } from '~/lib/orchestrator/design-direction';
import { getCodeArtShadcnStarterFiles } from '~/lib/templates/codeart-shadcn-starter';
import {
  formatStaticAuditForAutoHeal,
  runStaticCodeAudit,
  type StaticAuditCode,
} from '~/lib/quality/static-code-audit';
import { runUnifiedPostBuildAudit } from '~/lib/orchestrator/unified-build-pipeline';

/**
 * Phase 15 — the design adherence gate.
 *
 * Before this phase the static audit only caught *correctness* problems, so a
 * build that rendered a hard-coded `#0f172a`, styled with `style={{…}}` and
 * re-implemented `<button>` instead of using the shipped primitive still passed
 * the gate. Those are exactly the habits that make generated products look
 * generic, and the locked identity in the prompt had no enforcement behind it.
 *
 * These tests pin the four new codes, the exemptions that keep the gate from
 * becoming noise, and the policy that only the un-applied palette is blocking:
 * component-level style drift is advisory (warning) so a build completes in a
 * single fast pass instead of triggering a full silent rewrite of every screen.
 */

const DESIGN_CODES: StaticAuditCode[] = [
  'off-token-color',
  'inline-style-override',
  'reimplemented-ui-primitive',
  'identity-not-applied',
];

const direction = generateDesignDirection({
  prompt: 'یک سامانه رزرو نوبت کلینیک با تقویم و پیامک یادآوری',
  seed: 'phase15-design-audit',
});

/** Every case here runs with the identity locked; the no-identity control calls the audit directly. */
function audit(files: Record<string, string>, scopePaths?: string[]) {
  return runStaticCodeAudit(files, { direction, scopePaths });
}

function codesOf(result: ReturnType<typeof audit>): StaticAuditCode[] {
  return result.issues.map((issue) => issue.code);
}

describe('off-token-color', () => {
  it('flags a hard-coded hex literal inside a screen', () => {
    const result = audit({
      'src/App.tsx': `export function App() {
  const accent = '#0f172a';

  return <div style={{ background: accent }}>سامانه</div>;
}`,
    });

    const issue = result.issues.find((item) => item.code === 'off-token-color');

    expect(issue).toBeDefined();
    expect(issue?.severity).toBe('warning');
    expect(issue?.filePath).toBe('src/App.tsx');
    expect(issue?.line).toBe(2);
    expect(issue?.message).toContain('hard-coded hex color literal');
    expect(issue?.message).toContain(direction.palette.name);

    /* Component-level drift is advisory so the build still passes in one pass. */
    expect(result.passed).toBe(true);
  });

  it('flags Tailwind arbitrary color values in a class list', () => {
    const result = audit({
      'src/Panel.tsx': `export const Panel = () => (
  <div className="bg-[#0f172a] p-4">
    <span className="text-[rgb(15,23,42)]">مقدار</span>
  </div>
);`,
    });

    expect(result.issues.filter((issue) => issue.code === 'off-token-color')).toHaveLength(2);
    expect(result.issues.some((issue) => issue.message.includes('Tailwind arbitrary color value'))).toBe(true);
  });

  it('flags rgb(), rgba() and hsl() literals', () => {
    const result = audit({
      'src/chart.ts': `export const series = [
  { fill: 'rgba(15, 23, 42, 0.6)' },
  { stroke: 'rgb(255 99 132)' },
  { stop: 'hsl(220 30% 20%)' },
];`,
    });

    expect(result.issues.filter((issue) => issue.code === 'off-token-color')).toHaveLength(3);
  });

  it('flags a named CSS color used as a design value', () => {
    const result = audit({
      'src/lib/chart-series.ts': `export const SERIES = [
  { name: 'فروش', color: 'tomato' },
];`,
    });

    expect(codesOf(result)).toContain('off-token-color');
    expect(result.issues[0].message).toContain('named CSS color');
  });

  it('never flags the token layer, where defining values is the required pattern', () => {
    /* Deliberately uses a committed, non-stock palette so only the exemption is under test. */
    const result = audit({
      'src/index.css': ':root {\n  --primary: 262 60% 52%;\n  --brand: #0f172a;\n}',
      'src/lib/theme.ts': `export const BRAND = '#0f172a';`,
    });

    expect(result.issues).toEqual([]);
    expect(result.passed).toBe(true);
  });

  it('leaves the design-system primitives themselves alone', () => {
    const result = audit({
      'src/components/ui/button.tsx': `export const Button = () => <button className="bg-[#0f172a]" />;`,
    });

    expect(codesOf(result)).not.toContain('off-token-color');
  });

  it('honours a documented codeart-keep-color opt-out and nothing else', () => {
    const withReason = audit({
      'src/App.tsx': `export function App() {
  // codeart-keep-color: chart series must be read from JS by the canvas renderer
  const ok = '#0f172a';
  const bad = '#111827';

  return <div style={{ color: ok, background: bad }} />;
}`,
    });

    const lines = withReason.issues.filter((issue) => issue.code === 'off-token-color').map((issue) => issue.line);

    expect(lines).toEqual([4]);

    /* A marker without a reason must not become a silent escape hatch. */
    const reasonless = audit({
      'src/App.tsx': `export function App() {
  // codeart-keep-color:
  const bad = '#0f172a';

  return <div />;
}`,
    });

    expect(codesOf(reasonless)).toContain('off-token-color');
  });

  it('reports one finding per line instead of one per pattern', () => {
    const result = audit({
      'src/App.tsx': `export const pair = { from: '#0f172a', to: '#111827' };`,
    });

    expect(result.issues.filter((issue) => issue.code === 'off-token-color')).toHaveLength(1);
  });

  it('only inspects the files this turn touched', () => {
    const files = {
      'src/App.tsx': `export const old = '#0f172a';`,
      'src/New.tsx': `export const fresh = '#111827';`,
    };

    const scoped = audit(files, ['/home/project/src/New.tsx']);

    expect(scoped.issues.map((issue) => issue.filePath)).toEqual(['src/New.tsx']);

    /* An unrelated edit must not demand a visual refactor of the whole project. */
    expect(audit(files, ['src/App.tsx']).issues.map((issue) => issue.filePath)).toEqual(['src/App.tsx']);
    expect(audit(files).issues).toHaveLength(2);
  });

  it('stays silent when no identity was locked, so the gate cannot be widened by accident', () => {
    const files = {
      'src/App.tsx': `export const anything = '#0f172a';`,
      'src/index.css': ':root {\n  --primary: 221.2 83.2% 53.3%;\n}',
    };

    const result = runStaticCodeAudit(files);

    expect(codesOf(result).filter((code) => DESIGN_CODES.includes(code))).toEqual([]);
    expect(result.passed).toBe(true);
  });
});

describe('inline-style-override', () => {
  it('flags static design values written inline, including bare numbers', () => {
    const result = audit({
      'src/App.tsx': `export function App() {
  return (
    <div>
      <section style={{ gap: '1rem' }} />
      <section style={{ marginTop: 24 }} />
      <section style={{ fontSize: '13px', borderTopLeftRadius: '9999px' }} />
    </div>
  );
}`,
    });

    expect(result.issues.filter((issue) => issue.code === 'inline-style-override').map((issue) => issue.line)).toEqual([
      4, 5, 6,
    ]);
  });

  it('allows computed and non-design values', () => {
    const result = audit({
      'src/App.tsx': `export function App({ spacing, progress }: { spacing: string; progress: number }) {
  return (
    <div
      style={{ gap: spacing, width: \`\${progress}%\`, transform: 'translateY(8px)', zIndex: 50 }}
    />
  );
}`,
    });

    expect(codesOf(result)).not.toContain('inline-style-override');
  });

  it('applies to jsx and skips plain modules and css files', () => {
    const result = audit({
      'src/lib/styles.ts': `export const card = { padding: '1rem' };`,
      'src/features/panel.css': `.panel {\n  padding: 16px;\n}`,
    });

    expect(codesOf(result)).not.toContain('inline-style-override');
  });
});

describe('reimplemented-ui-primitive', () => {
  const primitives = {
    'src/components/ui/button.tsx': `export const Button = ({ children }: { children: React.ReactNode }) => <button>{children}</button>;`,
    'src/components/ui/input.tsx': `export const Input = (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />;`,
  };

  it('fires only when the project actually ships the primitive', () => {
    const screen = { 'src/App.tsx': `export const App = () => <button onClick={() => {}}>ثبت</button>;` };

    expect(codesOf(audit(screen))).not.toContain('reimplemented-ui-primitive');
    expect(codesOf(audit({ ...primitives, ...screen }))).toContain('reimplemented-ui-primitive');
  });

  it('points at the import that should have been used', () => {
    const result = audit({
      ...primitives,
      'src/App.tsx': `export const App = () => (
  <form>
    <button type="submit" onClick={() => {}}>ثبت</button>
    <input value="" onChange={() => {}} />
  </form>
);`,
    });

    const found = result.issues.filter((issue) => issue.code === 'reimplemented-ui-primitive');

    /* A native submit button is still a re-implementation: `<Button>` takes the same prop. */
    expect(found.map((issue) => issue.message)).toEqual([
      expect.stringContaining('@/components/ui/button'),
      expect.stringContaining('@/components/ui/input'),
    ]);
    expect(found[0].message).toContain('<Button />');
  });

  it('exempts native controls that have no primitive equivalent', () => {
    const result = audit({
      ...primitives,
      'src/App.tsx': `export const App = () => (
  <form>
    <input type="hidden" name="csrf" value="x" />
    <input type="file" onChange={() => {}} />
    <input type="checkbox" onChange={() => {}} />
    <input type="range" onChange={() => {}} />
    <a href="/docs">راهنما</a>
    <div role="presentation" />
  </form>
);`,
    });

    expect(codesOf(result)).not.toContain('reimplemented-ui-primitive');
  });

  it('treats a markup string inside a module as markup, not a component', () => {
    const result = audit({
      ...primitives,
      'src/lib/email-template.ts': `export const row = '<button>پرداخت</button>';`,
    });

    expect(codesOf(result)).not.toContain('reimplemented-ui-primitive');
  });
});

/** The untouched scaffold stylesheet: the identity gate has to catch what we ship. */
const scaffoldCss = getCodeArtShadcnStarterFiles({ rtl: true, title: 'سامانه رزرو' }).find(
  (file) => file.path === 'src/index.css',
)!.content;

describe('identity-not-applied', () => {
  it('catches the real shipped scaffold while it still carries the stock palette', () => {
    const result = audit({
      'src/index.css': scaffoldCss,
      'src/App.tsx': `export const App = () => <main className="bg-background text-foreground" />;`,
    });

    const issue = result.issues.find((item) => item.code === 'identity-not-applied');

    expect(issue?.filePath).toBe('src/index.css');
    expect(issue?.message).toContain('--primary');
    expect(issue?.message).toContain('--background');
    expect(issue?.message).toContain(direction.palette.name);
    expect(result.passed).toBe(false);
  });

  it('is satisfied once the locked identity is written as token triples', () => {
    const primary = hexToHslTriple(direction.palette.colors.primary);
    const background = hexToHslTriple(direction.palette.colors.background);

    expect(primary).toBeDefined();
    expect(background).toBeDefined();

    const applied = scaffoldCss
      .replace('--primary: 221.2 83.2% 53.3%;', `--primary: ${primary};`)
      .replace('--background: 210 40% 98%;', `--background: ${background};`);

    const result = audit({
      'src/index.css': applied,
      'src/App.tsx': `export const App = () => <main className="bg-background text-primary" />;`,
    });

    expect(codesOf(result)).toEqual([]);
    expect(result.passed).toBe(true);
  });

  it('is out of scope when this turn did not touch the token layer', () => {
    const result = audit(
      {
        'src/index.css': scaffoldCss,
        'src/features/Calendar.tsx': `export const Calendar = () => <div className="bg-card" />;`,
      },
      ['src/features/Calendar.tsx'],
    );

    expect(codesOf(result)).toEqual([]);
  });
});

describe('adherence findings reach the auto-heal loop', () => {
  it('routes only the blocking palette error to the repair turn', () => {
    const violating = audit({
      'src/index.css': scaffoldCss,
      'src/App.tsx': `export const App = () => <button className="bg-[#0f172a]" onClick={() => {}}>ثبت</button>;`,
    });

    const formatted = formatStaticAuditForAutoHeal(violating);

    expect(formatted).toContain('Design adherence rules (mandatory):');
    expect(formatted).toContain('[ERROR / identity-not-applied] src/index.css');

    /* The advisory component drift must never enter the heal prompt. */
    expect(formatted).not.toContain('off-token-color');
  });

  it('keeps the structural prompt unchanged for a purely structural finding', () => {
    const result = runStaticCodeAudit({
      'src/App.tsx': `export const App = () => <button>ثبت</button>;`,
    });

    expect(codesOf(result)).toContain('unwired-control');
    expect(formatStaticAuditForAutoHeal(result)).not.toContain('Design adherence rules');
  });

  it('treats component-level style drift as advisory but an untouched palette as blocking', async () => {
    const files = {
      'index.html': '<!doctype html><html><body><div id="root"></div></body></html>',
      'src/App.tsx': `export const App = () => <div style={{ gap: '1rem' }} />;`,
    };

    const enforced = await runUnifiedPostBuildAudit({
      files,
      designDirection: direction,
      changedPaths: ['src/App.tsx'],
    });
    const legacy = await runUnifiedPostBuildAudit({ files });

    expect(enforced.staticPassed).toBe(true);
    expect(enforced.diagnosticPrompt).not.toContain('inline-style-override');
    expect(legacy.staticPassed).toBe(true);
  });

  it('reserves blocking for the un-applied palette while component drift stays advisory', () => {
    const withStockPalette = audit({
      'src/index.css': ':root {\n  --primary: 221.2 83.2% 53.3%;\n}',
      'src/components/ui/button.tsx': `export const Button = () => <button />;`,
      'src/App.tsx': `export const App = () => <button style={{ marginTop: 8 }} onClick={() => {}} className="bg-[#0f172a]" />;`,
    });

    const design = withStockPalette.issues.filter((issue) => DESIGN_CODES.includes(issue.code));
    const componentDrift = design.filter((issue) => issue.code !== 'identity-not-applied');
    const identity = design.filter((issue) => issue.code === 'identity-not-applied');

    expect(componentDrift.length).toBeGreaterThan(0);
    expect(componentDrift.every((issue) => issue.severity === 'warning')).toBe(true);
    expect(identity.every((issue) => issue.severity === 'error')).toBe(true);

    /* The blocking identity error still fails the gate. */
    expect(withStockPalette.passed).toBe(false);

    /* The same component drift over a committed palette is advisory and passes. */
    const driftOnly = audit({
      'src/index.css': ':root {\n  --primary: 262 60% 52%;\n  --background: 220 20% 98%;\n}',
      'src/components/ui/button.tsx': `export const Button = () => <button />;`,
      'src/App.tsx': `export const App = () => <button style={{ marginTop: 8 }} onClick={() => {}} className="bg-[#0f172a]" />;`,
    });

    expect(driftOnly.passed).toBe(true);
  });
});
