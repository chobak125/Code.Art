import { useEffect, useState } from 'react';
import type { MetaFunction } from 'react-router';
import { useSearchParams } from 'react-router';
import { Header } from '~/components/header/Header';
import { refreshAuthSession } from '~/lib/stores/auth';

export const meta: MetaFunction = () => [{ title: 'نتیجه پرداخت | CodeArt' }];

interface VerifyState {
  loading: boolean;
  status?: 'paid' | 'failed' | 'already_paid';
  refId?: string | null;
  creditsAdded?: number;
  newBalance?: number;
  message?: string;
}

export default function BillingVerifyPage() {
  const [searchParams] = useSearchParams();
  const authority = searchParams.get('Authority');
  const status = searchParams.get('Status');
  const isSandbox = searchParams.get('sandbox') === '1';

  const [state, setState] = useState<VerifyState>({ loading: true });

  useEffect(() => {
    if (!authority) {
      setState({ loading: false, status: 'failed', message: 'کد رهگیری پرداخت در آدرس بازگشتی یافت نشد.' });
      return;
    }

    fetch('/api/billing/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authority, status }),
    })
      .then(async (res) => {
        const data = (await res.json()) as any;

        if (!res.ok || data.error) {
          setState({
            loading: false,
            status: 'failed',
            message: data.message || 'تایید تراکنش ناموفق بود.',
          });
          return;
        }

        await refreshAuthSession(true);
        setState({
          loading: false,
          status: data.status,
          refId: data.refId,
          creditsAdded: data.creditsAdded,
          newBalance: data.newBalance,
          message: data.messageFa,
        });
      })
      .catch(() => {
        setState({ loading: false, status: 'failed', message: 'خطا در ارتباط با سرور برای تایید پرداخت.' });
      });
  }, [authority, status]);

  const isSuccess = state.status === 'paid' || state.status === 'already_paid';

  return (
    <div className="min-h-screen flex flex-col bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary">
      <Header />
      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-7 text-center space-y-5">
          {state.loading ? (
            <div className="py-8 text-bolt-elements-textSecondary">در حال استعلام و تایید نهایی تراکنش...</div>
          ) : (
            <>
              <div
                className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center ${
                  isSuccess ? 'bg-green-500/15 text-green-500' : 'bg-red-500/15 text-red-500'
                }`}
              >
                <span className={isSuccess ? 'i-ph:check-bold text-3xl' : 'i-ph:x-bold text-3xl'} />
              </div>

              <h1 className="text-xl font-bold">{isSuccess ? 'پرداخت موفق' : 'پرداخت ناموفق'}</h1>
              <p className="text-sm text-bolt-elements-textSecondary">{state.message}</p>

              {isSandbox && (
                <div className="text-xs px-3 py-2 rounded-lg bg-blue-500/10 text-blue-500">
                  این پرداخت در حالت شبیه‌ساز آزمایشی (Sandbox) انجام شده است.
                </div>
              )}

              {state.refId && (
                <div className="text-xs text-bolt-elements-textSecondary">
                  کد پیگیری:{' '}
                  <span className="font-mono" dir="ltr">
                    {state.refId}
                  </span>
                </div>
              )}

              {typeof state.newBalance === 'number' && (
                <div className="text-sm font-semibold text-amber-500">
                  موجودی فعلی حساب: {state.newBalance.toLocaleString('fa-IR')} اعتبار
                </div>
              )}

              <div className="flex items-center justify-center gap-3 pt-2">
                <a
                  href="/"
                  className="px-4 py-2 rounded-xl bg-accent-500 hover:bg-accent-600 text-white text-sm font-medium"
                >
                  بازگشت به محیط ساخت برنامه
                </a>
                <a
                  href="/billing"
                  className="px-4 py-2 rounded-xl border border-bolt-elements-borderColor text-sm hover:bg-bolt-elements-background-depth-3"
                >
                  مشاهده صورتحساب
                </a>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
