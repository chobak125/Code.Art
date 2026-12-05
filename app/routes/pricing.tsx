import { useStore } from '@nanostores/react';
import { useEffect, useState } from 'react';
import type { MetaFunction } from 'react-router';
import { useNavigate } from 'react-router';
import { toast } from 'react-toastify';
import { Header } from '~/components/header/Header';
import { authStore, refreshAuthSession } from '~/lib/stores/auth';

export const meta: MetaFunction = () => [{ title: 'تعرفه‌ها و خرید اعتبار | CodeArt' }];

interface PlanItem {
  id: string;
  slug: string;
  nameFa: string;
  descriptionFa: string;
  priceRials: number;
  monthlyCredits: number;
  durationDays: number;
  features: string[];
}

interface TopupPack {
  id: string;
  credits: number;
  priceRials: number;
  labelFa: string;
}

export default function PricingPage() {
  const auth = useStore(authStore);
  const navigate = useNavigate();

  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [topupPacks, setTopupPacks] = useState<TopupPack[]>([]);
  const [databaseConfigured, setDatabaseConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [buyingSlug, setBuyingSlug] = useState<string | null>(null);

  useEffect(() => {
    void refreshAuthSession();

    fetch('/api/billing/plans')
      .then((res) => res.json())
      .then((data: any) => {
        setDatabaseConfigured(Boolean(data.databaseConfigured));
        setPlans(data.plans || []);
        setTopupPacks(data.topupPacks || []);
      })
      .catch(() => {
        toast.error('خطا در دریافت لیست پلن‌ها');
      })
      .finally(() => setLoading(false));
  }, []);

  const handleCheckout = async (payload: { planSlug?: string; topupPackId?: string }, key: string) => {
    if (!auth.authenticated) {
      toast.info('برای خرید اشتراک یا بسته اعتبار ابتدا وارد حساب کاربری خود شوید');
      navigate('/login?redirect=/pricing');

      return;
    }

    setBuyingSlug(key);

    try {
      const response = await fetch('/api/billing/checkout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as {
        error?: boolean;
        message?: string;
        paymentUrl?: string;
      };

      if (!response.ok || data.error || !data.paymentUrl) {
        toast.error(data.message || 'خطا در شروع پرداخت');
        return;
      }

      window.location.href = data.paymentUrl;
    } catch {
      toast.error('ارتباط با درگاه پرداخت برقرار نشد');
    } finally {
      setBuyingSlug(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary">
      <Header />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-10 space-y-10 overflow-y-auto">
        <div className="text-center space-y-3">
          <h1 className="text-3xl font-bold">تعرفه‌ها، اشتراک و بسته‌های اعتبار CodeArt</h1>
          <p className="text-bolt-elements-textSecondary max-w-2xl mx-auto text-sm sm:text-base">
            پروژه‌های وب و فول‌استک خود را بدون نیاز به تنظیم پیچیده کلیدهای API خارجی بسازید. فقط به اندازه مصرف واقعی
            اعتبار بپردازید.
          </p>
        </div>

        {!databaseConfigured && !loading && (
          <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/10 text-sm text-amber-600 dark:text-amber-300 text-center">
            سیستم پرداخت و حساب کاربری زمانی فعال می‌شود که اتصال پایگاه داده PostgreSQL در سرور پیکربندی شده باشد.
          </div>
        )}

        {auth.user?.role === 'admin' && (
          <div className="p-4 rounded-xl border border-purple-500/30 bg-purple-500/10 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-purple-600 dark:text-purple-300">
              شما با نقش <strong>مدیر سیستم</strong> وارد شده‌اید؛ دسترسی شما به تمام ابزارهای ساخت اپلیکیشن بدون نیاز
              به خرید اعتبار باز است.
            </div>
            <a
              href="/admin"
              className="px-3.5 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-medium"
            >
              رفتن به پنل مدیریت
            </a>
          </div>
        )}

        {loading ? (
          <div className="text-center py-12 text-bolt-elements-textSecondary">در حال بارگذاری تعرفه‌ها...</div>
        ) : (
          <>
            <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {plans.map((plan) => {
                const tomans = Math.round(plan.priceRials / 10);
                const isPro = plan.slug === 'pro';

                return (
                  <div
                    key={plan.id}
                    className={`rounded-2xl border p-6 flex flex-col justify-between bg-bolt-elements-background-depth-2 ${
                      isPro
                        ? 'border-accent-500 shadow-lg ring-1 ring-accent-500/30'
                        : 'border-bolt-elements-borderColor'
                    }`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-xl font-bold">{plan.nameFa}</h2>
                        {isPro && (
                          <span className="px-2.5 py-0.5 text-xs rounded-full bg-accent-500/15 text-accent-500 font-medium">
                            پیشنهاد ویژه
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-bolt-elements-textSecondary">{plan.descriptionFa}</p>
                      <div className="pt-2">
                        {tomans === 0 ? (
                          <div className="text-2xl font-extrabold text-green-500">رایگان</div>
                        ) : (
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-2xl font-extrabold">{tomans.toLocaleString('fa-IR')}</span>
                            <span className="text-sm text-bolt-elements-textSecondary">تومان / ماه</span>
                          </div>
                        )}
                        <div className="text-xs text-bolt-elements-textTertiary mt-1">
                          شامل {plan.monthlyCredits.toLocaleString('fa-IR')} اعتبار ماهانه
                        </div>
                      </div>
                      <ul className="space-y-2 pt-3 border-t border-bolt-elements-borderColor text-sm">
                        {plan.features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="i-ph:check-circle-fill text-green-500 text-base shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="pt-6">
                      {plan.priceRials === 0 ? (
                        <a
                          href={auth.authenticated ? '/' : '/register'}
                          className="block w-full text-center py-2.5 px-4 rounded-xl border border-bolt-elements-borderColor hover:bg-bolt-elements-background-depth-3 font-medium transition-colors"
                        >
                          {auth.authenticated ? 'شروع ساخت برنامه' : 'ثبت‌نام رایگان'}
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled={buyingSlug !== null}
                          onClick={() => handleCheckout({ planSlug: plan.slug }, plan.slug)}
                          className="w-full py-2.5 px-4 rounded-xl bg-accent-500 hover:bg-accent-600 disabled:opacity-60 text-white font-semibold transition-colors"
                        >
                          {buyingSlug === plan.slug ? 'در حال انتقال به درگاه...' : 'خرید اشتراک از طریق زرین‌پال'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-bold">بسته‌های شارژ اعتبار اضافی</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {topupPacks.map((pack) => {
                  const tomans = Math.round(pack.priceRials / 10);

                  return (
                    <div
                      key={pack.id}
                      className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 flex items-center justify-between gap-4"
                    >
                      <div>
                        <div className="font-semibold">{pack.labelFa}</div>
                        <div className="text-sm text-bolt-elements-textSecondary mt-1">
                          {tomans.toLocaleString('fa-IR')} تومان
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={buyingSlug !== null}
                        onClick={() => handleCheckout({ topupPackId: pack.id }, pack.id)}
                        className="px-4 py-2 rounded-lg border border-accent-500 text-accent-500 hover:bg-accent-500 hover:text-white text-sm font-medium transition-colors"
                      >
                        {buyingSlug === pack.id ? '...' : 'خرید'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
