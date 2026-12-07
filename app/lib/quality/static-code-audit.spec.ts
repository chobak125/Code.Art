import { describe, expect, it } from 'vitest';
import { formatStaticAuditForAutoHeal, runStaticCodeAudit } from './static-code-audit';

describe('static-code-audit', () => {
  it('catches @ts-nocheck, unwired buttons, and fake coming-soon toasts (lbank regression)', () => {
    const result = runStaticCodeAudit({
      '/home/project/src/App.tsx': `// @ts-nocheck
import { Moon } from 'lucide-react';
export default function App() {
  const notify = () => alert('تنظیمات استراتژی در نسخه بعدی فعال می‌شود');
  return (
    <div>
      <button className="icon-btn"><Moon size={18} /></button>
      <button onClick={notify}>تنظیمات</button>
    </div>
  );
}`,
    });

    expect(result.passed).toBe(false);
    expect(result.issues.some((i) => i.code === 'ts-suppression')).toBe(true);
    expect(result.issues.some((i) => i.code === 'unwired-control')).toBe(true);
    expect(result.issues.some((i) => i.code === 'placeholder-text')).toBe(true);

    const formatted = formatStaticAuditForAutoHeal(result);
    expect(formatted).toContain('Static Quality Gate');
    expect(formatted).toContain('src/App.tsx');
  });

  it('passes clean modular TypeScript React components with wired controls', () => {
    const result = runStaticCodeAudit({
      'src/App.tsx': `import { useState } from 'react';
import { Header } from './components/Header';
export default function App() {
  const [dark, setDark] = useState(true);
  return (
    <div>
      <Header dark={dark} onToggle={() => setDark((d) => !d)} />
      <button type="button" onClick={() => setDark((d) => !d)}>Toggle</button>
    </div>
  );
}`,
      'src/components/Header.tsx': `export function Header({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  return <button onClick={onToggle}>{dark ? 'تاریک' : 'روشن'}</button>;
}`,
    });

    expect(result.passed).toBe(true);
    expect(result.issues).toHaveLength(0);
  });
});
