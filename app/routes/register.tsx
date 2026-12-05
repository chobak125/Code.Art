import { useState } from 'react';
import type { MetaFunction } from 'react-router';
import { useNavigate } from 'react-router';
import { toast } from 'react-toastify';
import { CodeArtLogo } from '~/components/ui/CodeArtLogo';
import { getClientHeaders, refreshAuthSession } from '~/lib/stores/auth';

export const meta: MetaFunction = () => [{ title: 'ثبت‌نام | CodeArt' }];

export default function RegisterPage() {
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getClientHeaders(),
        },
        body: JSON.stringify({
          name,
          email,
          password,
          clientType: typeof window !== 'undefined' && /Electron/i.test(navigator.userAgent) ? 'desktop' : 'web',
        }),
      });

      const data = (await response.json()) as { error?: boolean; message?: string };

      if (!response.ok || data.error) {
        setError(data.message || 'ثبت‌نام ناموفق بود.');
        return;
      }

      await refreshAuthSession(true);
      toast.success('حساب شما ایجاد شد و اعتبار هدیه خوش‌آمدگویی به حسابتان واریز شد');
      navigate('/');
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
          <h1 className="text-xl font-bold text-bolt-elements-textPrimary mt-2">ایجاد حساب کاربری جدید</h1>
          <p className="text-sm text-bolt-elements-textSecondary">
            پس از ثبت‌نام، اعتبار هدیه رایگان برای شروع ساخت اپلیکیشن دریافت می‌کنید.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-500">{error}</div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-bolt-elements-textPrimary">نام و نام خانوادگی</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: علی محمدی"
              className="w-full px-3.5 py-2.5 rounded-lg bg-bolt-elements-background-depth-1 border border-bolt-elements-borderColor text-bolt-elements-textPrimary focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
          </div>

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
            <label className="block text-sm font-medium text-bolt-elements-textPrimary">
              رمز عبور (حداقل ۶ کاراکتر)
            </label>
            <input
              type="password"
              required
              minLength={6}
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
            {submitting ? 'در حال ثبت‌نام...' : 'ثبت‌نام و دریافت اعتبار هدیه'}
          </button>
        </form>

        <div className="flex items-center justify-between text-sm pt-2 border-t border-bolt-elements-borderColor">
          <span className="text-bolt-elements-textSecondary">قبلاً ثبت‌نام کرده‌اید؟</span>
          <a href="/login" className="text-accent-500 hover:underline font-medium">
            ورود به حساب
          </a>
        </div>
      </div>
    </div>
  );
}
