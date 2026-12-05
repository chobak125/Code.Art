import { useState } from 'react';
import type { MetaFunction } from 'react-router';
import { useNavigate, useSearchParams } from 'react-router';
import { toast } from 'react-toastify';
import { CodeArtLogo } from '~/components/ui/CodeArtLogo';
import { getClientHeaders, refreshAuthSession } from '~/lib/stores/auth';

export const meta: MetaFunction = () => [{ title: 'ورود به حساب | CodeArt' }];

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get('redirect') || '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getClientHeaders(),
        },
        body: JSON.stringify({
          email,
          password,
          clientType: typeof window !== 'undefined' && /Electron/i.test(navigator.userAgent) ? 'desktop' : 'web',
        }),
      });

      const data = (await response.json()) as { error?: boolean; message?: string };

      if (!response.ok || data.error) {
        setError(data.message || 'ورود ناموفق بود.');
        return;
      }

      await refreshAuthSession(true);
      toast.success('با موفقیت وارد شدید');
      navigate(redirectTo);
    } catch {
      setError('خطا در برقراری ارتباط با سرور.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-bolt-elements-background-depth-1 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-7 shadow-xl space-y-6">
        <div className="flex flex-col items-center text-center gap-2">
          <a href="/" aria-label="CodeArt">
            <CodeArtLogo />
          </a>
          <h1 className="text-xl font-bold text-bolt-elements-textPrimary mt-2">ورود به حساب کاربری CodeArt</h1>
          <p className="text-sm text-bolt-elements-textSecondary">
            برای دسترسی به پروژه‌های ابری، گفتگوها و اعتبار حساب خود وارد شوید.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-500">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-bolt-elements-textPrimary">ایمیل</label>
            <input
              type="email"
              required
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3.5 py-2.5 rounded-lg bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor text-bolt-elements-textPrimary focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-bolt-elements-textPrimary">رمز عبور</label>
            <input
              type="password"
              required
              dir="ltr"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3.5 py-2.5 rounded-lg bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor text-bolt-elements-textPrimary focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-accent-500 hover:bg-accent-600 disabled:opacity-60 text-white font-semibold transition-colors"
          >
            {submitting ? 'در حال ورود...' : 'ورود به حساب'}
          </button>
        </form>

        <div className="flex items-center justify-between text-sm pt-2 border-t border-bolt-elements-borderColor">
          <span className="text-bolt-elements-textSecondary">حساب کاربری ندارید؟</span>
          <a href="/register" className="text-accent-500 hover:underline font-medium">
            ایجاد حساب جدید
          </a>
        </div>

        <div className="text-center">
          <a href="/" className="text-xs text-bolt-elements-textTertiary hover:text-bolt-elements-textSecondary">
            بازگشت به محیط ساخت برنامه
          </a>
        </div>
      </div>
    </div>
  );
}
