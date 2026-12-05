import { useStore } from '@nanostores/react';
import { useEffect, useState } from 'react';
import type { MetaFunction } from 'react-router';
import { toast } from 'react-toastify';
import { Header } from '~/components/header/Header';
import { openDatabase } from '~/lib/persistence/db';
import { syncLocalIndexedDbChatsToServer } from '~/lib/persistence/serverPersistence';
import { authStore, refreshAuthSession } from '~/lib/stores/auth';

export const meta: MetaFunction = () => [{ title: 'صورتحساب و اعتبار | CodeArt' }];

interface BillingSummaryData {
  ledger: Array<{
    id: string;
    amount: number;
    balance_after: number;
    kind: string;
    description: string;
    created_at: string;
  }>;
  usageLogs: Array<{
    id: string;
    provider: string;
    model: string;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    credit_cost: number;
    billed_mode: string;
    created_at: string;
  }>;
  orders: Array<{
    id: string;
    order_type: string;
    amount_rials: number | string;
    credits_amount: number;
    status: string;
    ref_id: string | null;
    created_at: string;
  }>;
}

export default function BillingPage() {
  const auth = useStore(authStore);
  const [summary, setSummary] = useState<BillingSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingLocal, setSyncingLocal] = useState(false);

  const loadData = async () => {
    setLoading(true);

    const current = await refreshAuthSession(true);

    if (!current.authenticated) {
      setLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/billing/summary', { credentials: 'same-origin' });

      if (response.ok) {
        setSummary((await response.json()) as BillingSummaryData);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleSyncLocalChats = async () => {
    setSyncingLocal(true);

    try {
      const localDb = await openDatabase();

      if (!localDb) {
        toast.info('گفتگوی محلی در مرورگر یافت نشد');
        return;
      }

      const count = await syncLocalIndexedDbChatsToServer(localDb);

      if (count === 0) {
        toast.info('گفتگوی محلی جدیدی برای انتقال وجود نداشت');
      } else {
        toast.success(`${count} گفتگوی محلی با موفقیت به حساب ابری شما منتقل شد`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'خطا در همگام‌سازی گفتگوهای محلی');
    } finally {
      setSyncingLocal(false);
    }
  };

  const billedModeLabel = (mode: string) => {
    switch (mode) {
      case 'admin_exempt':
        return 'دسترسی مدیر (رایگان)';
      case 'byok':
        return 'کلید API شخصی';
      case 'credits':
        return 'کسر از اعتبار';
      default:
        return mode;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary">
      <Header />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8 space-y-8 overflow-y-auto">
        {loading ? (
          <div className="text-center py-12 text-bolt-elements-textSecondary">در حال بارگذاری اطلاعات حساب...</div>
        ) : !auth.authenticated || !auth.user ? (
          <div className="max-w-md mx-auto rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-8 text-center space-y-4">
            <h1 className="text-xl font-bold">ورود به حساب کاربری</h1>
            <p className="text-sm text-bolt-elements-textSecondary">
              برای مشاهده موجودی اعتبار، تاریخچه مصرف و تراکنش‌ها وارد حساب کاربری خود شوید.
            </p>
            <a
              href="/login?redirect=/billing"
              className="inline-block px-5 py-2.5 rounded-xl bg-accent-500 hover:bg-accent-600 text-white font-medium"
            >
              ورود / ثبت‌نام
            </a>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-1">
                <div className="text-xs text-bolt-elements-textSecondary">حساب کاربری</div>
                <div className="text-lg font-bold">{auth.user.name}</div>
                <div className="text-xs text-bolt-elements-textTertiary" dir="ltr">
                  {auth.user.email}
                </div>
              </div>

              <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-1">
                <div className="text-xs text-bolt-elements-textSecondary">موجودی اعتبار</div>
                <div className="text-2xl font-extrabold text-amber-500">
                  {auth.user.role === 'admin'
                    ? 'نامحدود (مدیر سیستم)'
                    : `${auth.user.creditBalance.toLocaleString('fa-IR')} اعتبار`}
                </div>
                <a href="/pricing" className="text-xs text-accent-500 hover:underline inline-block mt-1">
                  ارتقای پلن یا خرید اعتبار بیشتر ←
                </a>
              </div>

              <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-xs text-bolt-elements-textSecondary">پلن فعال</div>
                  <div className="text-base font-semibold mt-1">
                    {auth.user.role === 'admin'
                      ? 'دسترسی کامل مدیر سیستم'
                      : auth.subscription?.planNameFa || 'شروع (رایگان)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSyncLocalChats}
                  disabled={syncingLocal}
                  className="text-xs px-3 py-1.5 rounded-lg border border-bolt-elements-borderColor hover:bg-bolt-elements-background-depth-3 transition-colors"
                >
                  {syncingLocal ? 'در حال انتقال...' : 'انتقال گفتگوهای محلی مرورگر به حساب ابری'}
                </button>
              </div>
            </div>

            <section className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-4">
              <h2 className="text-lg font-bold">تراکنش‌های اعتبار</h2>
              {!summary || summary.ledger.length === 0 ? (
                <p className="text-sm text-bolt-elements-textSecondary">هنوز تراکنشی ثبت نشده است.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-start">
                    <thead>
                      <tr className="border-b border-bolt-elements-borderColor text-bolt-elements-textSecondary">
                        <th className="py-2 px-3 text-start">شرح</th>
                        <th className="py-2 px-3 text-start">تغییر</th>
                        <th className="py-2 px-3 text-start">مانده</th>
                        <th className="py-2 px-3 text-start">تاریخ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.ledger.map((row) => (
                        <tr key={row.id} className="border-b border-bolt-elements-borderColor/50">
                          <td className="py-2 px-3">{row.description}</td>
                          <td
                            className={`py-2 px-3 font-medium ${row.amount >= 0 ? 'text-green-500' : 'text-red-500'}`}
                            dir="ltr"
                          >
                            {row.amount >= 0 ? `+${row.amount}` : row.amount}
                          </td>
                          <td className="py-2 px-3">{row.balance_after.toLocaleString('fa-IR')}</td>
                          <td className="py-2 px-3 text-xs text-bolt-elements-textSecondary">
                            {new Date(row.created_at).toLocaleString('fa-IR')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-4">
              <h2 className="text-lg font-bold">گزارش مصرف هوش مصنوعی</h2>
              {!summary || summary.usageLogs.length === 0 ? (
                <p className="text-sm text-bolt-elements-textSecondary">هنوز مصرفی ثبت نشده است.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-start">
                    <thead>
                      <tr className="border-b border-bolt-elements-borderColor text-bolt-elements-textSecondary">
                        <th className="py-2 px-3 text-start">مدل</th>
                        <th className="py-2 px-3 text-start">توکن کل</th>
                        <th className="py-2 px-3 text-start">اعتبار مصرفی</th>
                        <th className="py-2 px-3 text-start">نوع محاسبه</th>
                        <th className="py-2 px-3 text-start">زمان</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.usageLogs.map((log) => (
                        <tr key={log.id} className="border-b border-bolt-elements-borderColor/50">
                          <td className="py-2 px-3 font-mono text-xs" dir="ltr">
                            {log.provider} / {log.model}
                          </td>
                          <td className="py-2 px-3">{log.total_tokens.toLocaleString('fa-IR')}</td>
                          <td className="py-2 px-3">{log.credit_cost.toLocaleString('fa-IR')}</td>
                          <td className="py-2 px-3 text-xs">{billedModeLabel(log.billed_mode)}</td>
                          <td className="py-2 px-3 text-xs text-bolt-elements-textSecondary">
                            {new Date(log.created_at).toLocaleString('fa-IR')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
