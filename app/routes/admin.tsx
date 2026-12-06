import { useStore } from '@nanostores/react';
import { useEffect, useState } from 'react';
import type { MetaFunction } from 'react-router';
import { toast } from 'react-toastify';
import { Header } from '~/components/header/Header';
import { authStore, refreshAuthSession, type ClientUser } from '~/lib/stores/auth';

export const meta: MetaFunction = () => [{ title: 'پنل مدیریت | CodeArt' }];

interface AdminPlanRow {
  id: string;
  slug: string;
  name_fa: string;
  description_fa: string;
  price_rials: number | string;
  monthly_credits: number;
  duration_days: number;
  is_active: boolean;
  features_json: string[];
  sort_order: number;
}

interface ServerProviderKeyItem {
  provider: string;
  envVarName: string;
  configured: boolean;
  source: 'database' | 'env' | 'none';
  maskedPreview: string | null;
  updatedAt: string | null;
}

interface AdminOverviewData {
  users: ClientUser[];
  plans: AdminPlanRow[];
  providerKeys: ServerProviderKeyItem[];
  stats: {
    totalUsers: number;
    totalChats: number;
    totalTokens: number;
    totalPaidRials: number;
  };
  recentUsage: Array<{
    id: string;
    email: string | null;
    provider: string;
    model: string;
    total_tokens: number;
    credit_cost: number;
    billed_mode: string;
    created_at: string;
  }>;
}

export default function AdminDashboardPage() {
  const auth = useStore(authStore);
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [creditInputs, setCreditInputs] = useState<Record<string, string>>({});

  const [planDrafts, setPlanDrafts] = useState<
    Record<
      string,
      { nameFa: string; descriptionFa: string; priceRials: string; monthlyCredits: string; isActive: boolean }
    >
  >({});
  const [newPlan, setNewPlan] = useState({
    slug: '',
    nameFa: '',
    descriptionFa: '',
    priceRials: '0',
    monthlyCredits: '500',
    durationDays: '30',
  });

  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [providerKeyInputs, setProviderKeyInputs] = useState<Record<string, string>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  const handleSaveProviderKey = async (provider: string) => {
    const keyVal = (providerKeyInputs[provider] || '').trim();

    if (keyVal.length < 6) {
      toast.error('لطفاً یک کلید API معتبر وارد کنید.');
      return;
    }

    setBusyProvider(provider);

    try {
      const res = await fetch('/api/admin/overview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'upsert_provider_key', provider, apiKey: keyVal }),
      });

      const body = (await res.json()) as { error?: boolean; message?: string; providerKeys?: ServerProviderKeyItem[] };

      if (!res.ok || body.error) {
        toast.error(body.message || 'خطا در ذخیره کلید سرور');
        return;
      }

      setProviderKeyInputs((prev) => ({ ...prev, [provider]: '' }));
      setData((prev) => (prev && body.providerKeys ? { ...prev, providerKeys: body.providerKeys } : prev));
      toast.success(`کلید API سرویس ${provider} روی سرور ذخیره و فعال شد.`);
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDeleteProviderKey = async (provider: string) => {
    setBusyProvider(provider);

    try {
      const res = await fetch('/api/admin/overview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_provider_key', provider }),
      });

      const body = (await res.json()) as { error?: boolean; message?: string; providerKeys?: ServerProviderKeyItem[] };

      if (!res.ok || body.error) {
        toast.error(body.message || 'خطا در حذف کلید سرور');
        return;
      }

      setData((prev) => (prev && body.providerKeys ? { ...prev, providerKeys: body.providerKeys } : prev));
      toast.info(`کلید ذخیره‌شده در پنل برای ${provider} حذف شد.`);
    } finally {
      setBusyProvider(null);
    }
  };

  const loadOverview = async () => {
    setLoading(true);

    const current = await refreshAuthSession(true);

    if (!current.authenticated || current.user?.role !== 'admin') {
      setLoading(false);
      return;
    }

    try {
      const response = await fetch('/api/admin/overview', { credentials: 'same-origin' });

      if (response.ok) {
        setData((await response.json()) as AdminOverviewData);
      }
    } catch {
      toast.error('خطا در دریافت اطلاعات پنل مدیریت');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
  }, []);

  const handleGrantCredits = async (userId: string) => {
    const raw = Number(creditInputs[userId] || '0');

    if (!Number.isInteger(raw) || raw === 0) {
      toast.error('لطفاً یک عدد صحیح غیرصفر وارد کنید');
      return;
    }

    setBusyUserId(userId);

    try {
      const res = await fetch('/api/admin/overview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'grant_credits',
          userId,
          deltaCredits: raw,
        }),
      });

      const body = (await res.json()) as { error?: boolean; message?: string };

      if (!res.ok || body.error) {
        toast.error(body.message || 'خطا در تغییر اعتبار');
        return;
      }

      toast.success('اعتبار کاربر با موفقیت بروزرسانی شد');
      setCreditInputs((prev) => ({ ...prev, [userId]: '' }));
      await loadOverview();
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleUserActive = async (user: ClientUser) => {
    setBusyUserId(user.id);

    try {
      const res = await fetch('/api/admin/overview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_user',
          userId: user.id,
          isActive: !user.isActive,
        }),
      });

      const body = (await res.json()) as { error?: boolean; message?: string };

      if (!res.ok || body.error) {
        toast.error(body.message || 'خطا در تغییر وضعیت کاربر');
        return;
      }

      toast.success('وضعیت حساب کاربر بروزرسانی شد');
      await loadOverview();
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSavePlan = async (plan: AdminPlanRow) => {
    const draft = planDrafts[plan.id];

    const payload = {
      action: 'upsert_plan' as const,
      id: plan.id,
      slug: plan.slug,
      nameFa: draft?.nameFa ?? plan.name_fa,
      descriptionFa: draft?.descriptionFa ?? plan.description_fa,
      priceRials: Number(draft?.priceRials ?? plan.price_rials),
      monthlyCredits: Number(draft?.monthlyCredits ?? plan.monthly_credits),
      durationDays: Number(plan.duration_days || 30),
      isActive: draft?.isActive ?? plan.is_active,
      features: Array.isArray(plan.features_json) ? plan.features_json : [],
      sortOrder: Number(plan.sort_order ?? 10),
    };

    setBusyPlanId(plan.id);

    try {
      const res = await fetch('/api/admin/overview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const body = (await res.json()) as { error?: boolean; message?: string };

      if (!res.ok || body.error) {
        toast.error(body.message || 'ذخیره تغییرات پلن ناموفق بود');
        return;
      }

      toast.success('پلن با موفقیت بروزرسانی شد');
      await loadOverview();
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyPlanId('new');

    try {
      const res = await fetch('/api/admin/overview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_plan',
          slug: newPlan.slug,
          nameFa: newPlan.nameFa,
          descriptionFa: newPlan.descriptionFa,
          priceRials: Number(newPlan.priceRials || 0),
          monthlyCredits: Number(newPlan.monthlyCredits || 0),
          durationDays: Number(newPlan.durationDays || 30),
          isActive: true,
          features: [`${Number(newPlan.monthlyCredits || 0).toLocaleString('fa-IR')} اعتبار ماهانه`],
          sortOrder: (data?.plans.length ?? 3) + 1,
        }),
      });

      const body = (await res.json()) as { error?: boolean; message?: string };

      if (!res.ok || body.error) {
        toast.error(body.message || 'ایجاد پلن جدید ناموفق بود');
        return;
      }

      toast.success('پلن جدید با موفقیت ایجاد شد');
      setNewPlan({
        slug: '',
        nameFa: '',
        descriptionFa: '',
        priceRials: '0',
        monthlyCredits: '500',
        durationDays: '30',
      });
      await loadOverview();
    } finally {
      setBusyPlanId(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-bolt-elements-background-depth-1 text-bolt-elements-textPrimary">
      <Header />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-8 space-y-8 overflow-y-auto">
        {loading ? (
          <div className="text-center py-12 text-bolt-elements-textSecondary">در حال بارگذاری پنل مدیریت...</div>
        ) : !auth.authenticated || auth.user?.role !== 'admin' ? (
          <div className="max-w-md mx-auto rounded-2xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-8 text-center space-y-4">
            <h1 className="text-xl font-bold">دسترسی محدود به مدیر سیستم</h1>
            <p className="text-sm text-bolt-elements-textSecondary">
              برای مشاهده این بخش باید با حساب کاربری مدیر (Admin) وارد شده باشید.
            </p>
            <div className="flex justify-center gap-3">
              <a href="/login?redirect=/admin" className="px-4 py-2 rounded-xl bg-accent-500 text-white text-sm">
                ورود با حساب مدیر
              </a>
              <a
                href="/"
                className="px-4 py-2 rounded-xl border border-bolt-elements-borderColor text-sm hover:bg-bolt-elements-background-depth-3"
              >
                بازگشت به صفحه اصلی
              </a>
            </div>
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold">داشبورد مدیریت پلتفرم CodeArt</h1>
                <p className="text-sm text-bolt-elements-textSecondary mt-1">
                  حساب مدیر سیستم دسترسی کامل و نامحدود به تمام ابزارهای ساخت اپلیکیشن در CodeArt دارد و مشمول کسر
                  اعتبار نیست.
                </p>
              </div>
              <a
                href="/"
                className="px-4 py-2 rounded-xl bg-accent-500 hover:bg-accent-600 text-white text-sm font-medium"
              >
                ورود به محیط ساخت برنامه
              </a>
            </div>

            {data && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5">
                    <div className="text-xs text-bolt-elements-textSecondary">کل کاربران</div>
                    <div className="text-2xl font-bold mt-1">{data.stats.totalUsers.toLocaleString('fa-IR')}</div>
                  </div>
                  <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5">
                    <div className="text-xs text-bolt-elements-textSecondary">کل پروژه‌ها و گفتگوها</div>
                    <div className="text-2xl font-bold mt-1">{data.stats.totalChats.toLocaleString('fa-IR')}</div>
                  </div>
                  <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5">
                    <div className="text-xs text-bolt-elements-textSecondary">مجموع توکن‌های مصرف‌شده</div>
                    <div className="text-2xl font-bold mt-1">{data.stats.totalTokens.toLocaleString('fa-IR')}</div>
                  </div>
                  <div className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5">
                    <div className="text-xs text-bolt-elements-textSecondary">فروش کل</div>
                    <div className="text-2xl font-bold mt-1">
                      {Math.round(data.stats.totalPaidRials / 10).toLocaleString('fa-IR')} تومان
                    </div>
                  </div>
                </div>

                <section className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-4">
                  <div>
                    <h2 className="text-lg font-bold">کلیدهای API سراسری سرور (برای کاربران اشتراکی و با اعتبار)</h2>
                    <p className="text-xs text-bolt-elements-textSecondary mt-1">
                      کلیدهایی که اینجا ثبت می‌کنید به‌صورت رمزنگاری‌شده در دیتابیس ذخیره می‌شوند و تمام کاربران دارای
                      اشتراک یا اعتبار بدون نیاز به کلید شخصی از آن‌ها استفاده خواهند کرد (در مقابل، کاربرانی که کلید
                      شخصی خودشان را در محیط چت وارد کنند بدون کسر اعتبار از کلید خودشان استفاده می‌کنند).
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(data.providerKeys || []).map((item) => (
                      <div
                        key={item.provider}
                        className="p-3.5 rounded-lg border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold text-sm">{item.provider}</div>
                            <div className="text-[11px] font-mono text-bolt-elements-textSecondary" dir="ltr">
                              {item.envVarName}
                            </div>
                          </div>
                          {item.source === 'database' ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-500">
                              فعال در پنل ادمین ({item.maskedPreview})
                            </span>
                          ) : item.source === 'env' ? (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-sky-500/15 text-sky-400">
                              فعال از فایل .env ({item.maskedPreview})
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-zinc-500/15 text-bolt-elements-textSecondary">
                              تنظیم نشده
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="password"
                            dir="ltr"
                            placeholder="کلید جدید API را وارد کنید..."
                            value={providerKeyInputs[item.provider] || ''}
                            onChange={(e) =>
                              setProviderKeyInputs((prev) => ({ ...prev, [item.provider]: e.target.value }))
                            }
                            className="flex-1 px-2.5 py-1.5 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 text-xs font-mono"
                          />
                          <button
                            type="button"
                            disabled={busyProvider === item.provider}
                            onClick={() => void handleSaveProviderKey(item.provider)}
                            className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-700 text-white text-xs font-medium disabled:opacity-50"
                          >
                            ذخیره
                          </button>
                          {item.source === 'database' && (
                            <button
                              type="button"
                              disabled={busyProvider === item.provider}
                              onClick={() => void handleDeleteProviderKey(item.provider)}
                              className="px-2.5 py-1.5 rounded border border-red-500/40 text-red-400 hover:bg-red-500/10 text-xs disabled:opacity-50"
                            >
                              حذف
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-4">
                  <h2 className="text-lg font-bold">مدیریت کاربران و اعتبار</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-start">
                      <thead>
                        <tr className="border-b border-bolt-elements-borderColor text-bolt-elements-textSecondary">
                          <th className="py-2 px-3 text-start">نام</th>
                          <th className="py-2 px-3 text-start">ایمیل</th>
                          <th className="py-2 px-3 text-start">نقش</th>
                          <th className="py-2 px-3 text-start">اعتبار</th>
                          <th className="py-2 px-3 text-start">تغییر اعتبار</th>
                          <th className="py-2 px-3 text-start">وضعیت</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.users.map((u) => (
                          <tr key={u.id} className="border-b border-bolt-elements-borderColor/50">
                            <td className="py-2.5 px-3 font-medium">{u.name}</td>
                            <td className="py-2.5 px-3 text-xs font-mono" dir="ltr">
                              {u.email}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-xs ${
                                  u.role === 'admin'
                                    ? 'bg-purple-500/15 text-purple-500'
                                    : 'bg-bolt-elements-background-depth-3 text-bolt-elements-textSecondary'
                                }`}
                              >
                                {u.role === 'admin' ? 'مدیر' : 'کاربر'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              {u.role === 'admin' ? 'نامحدود' : u.creditBalance.toLocaleString('fa-IR')}
                            </td>
                            <td className="py-2.5 px-3">
                              {u.role !== 'admin' && (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    dir="ltr"
                                    placeholder="+100"
                                    value={creditInputs[u.id] || ''}
                                    onChange={(e) => setCreditInputs((prev) => ({ ...prev, [u.id]: e.target.value }))}
                                    className="w-24 px-2 py-1 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={busyUserId === u.id}
                                    onClick={() => handleGrantCredits(u.id)}
                                    className="px-2.5 py-1 rounded bg-accent-500 hover:bg-accent-600 text-white text-xs"
                                  >
                                    اعمال
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {u.id !== auth.user?.id && (
                                <button
                                  type="button"
                                  disabled={busyUserId === u.id}
                                  onClick={() => handleToggleUserActive(u)}
                                  className={`px-2.5 py-1 rounded text-xs border ${
                                    u.isActive
                                      ? 'border-green-500/40 text-green-500 hover:bg-green-500/10'
                                      : 'border-red-500/40 text-red-500 hover:bg-red-500/10'
                                  }`}
                                >
                                  {u.isActive ? 'فعال' : 'غیرفعال'}
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-4">
                  <h2 className="text-lg font-bold">مدیریت پلن‌های اشتراک</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-start">
                      <thead>
                        <tr className="border-b border-bolt-elements-borderColor text-bolt-elements-textSecondary">
                          <th className="py-2 px-3 text-start">شناسه</th>
                          <th className="py-2 px-3 text-start">نام فارسی</th>
                          <th className="py-2 px-3 text-start">قیمت (ریال)</th>
                          <th className="py-2 px-3 text-start">اعتبار ماهانه</th>
                          <th className="py-2 px-3 text-start">وضعیت</th>
                          <th className="py-2 px-3 text-start">عملیات</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.plans.map((plan) => {
                          const draft = planDrafts[plan.id] || {
                            nameFa: plan.name_fa,
                            descriptionFa: plan.description_fa,
                            priceRials: String(plan.price_rials),
                            monthlyCredits: String(plan.monthly_credits),
                            isActive: plan.is_active,
                          };

                          return (
                            <tr key={plan.id} className="border-b border-bolt-elements-borderColor/50">
                              <td className="py-2.5 px-3 text-xs font-mono" dir="ltr">
                                {plan.slug}
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="text"
                                  value={draft.nameFa}
                                  onChange={(e) =>
                                    setPlanDrafts((prev) => ({
                                      ...prev,
                                      [plan.id]: { ...draft, nameFa: e.target.value },
                                    }))
                                  }
                                  className="w-36 px-2 py-1 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="number"
                                  dir="ltr"
                                  min={0}
                                  value={draft.priceRials}
                                  onChange={(e) =>
                                    setPlanDrafts((prev) => ({
                                      ...prev,
                                      [plan.id]: { ...draft, priceRials: e.target.value },
                                    }))
                                  }
                                  className="w-28 px-2 py-1 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <input
                                  type="number"
                                  dir="ltr"
                                  min={0}
                                  value={draft.monthlyCredits}
                                  onChange={(e) =>
                                    setPlanDrafts((prev) => ({
                                      ...prev,
                                      [plan.id]: { ...draft, monthlyCredits: e.target.value },
                                    }))
                                  }
                                  className="w-24 px-2 py-1 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                                />
                              </td>
                              <td className="py-2.5 px-3">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPlanDrafts((prev) => ({
                                      ...prev,
                                      [plan.id]: { ...draft, isActive: !draft.isActive },
                                    }))
                                  }
                                  className={`px-2.5 py-1 rounded text-xs border ${
                                    draft.isActive
                                      ? 'border-green-500/40 text-green-500'
                                      : 'border-amber-500/40 text-amber-500'
                                  }`}
                                >
                                  {draft.isActive ? 'فعال' : 'غیرفعال'}
                                </button>
                              </td>
                              <td className="py-2.5 px-3">
                                <button
                                  type="button"
                                  disabled={busyPlanId === plan.id}
                                  onClick={() => handleSavePlan(plan)}
                                  className="px-3 py-1 rounded bg-accent-500 hover:bg-accent-600 text-white text-xs"
                                >
                                  ذخیره
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <form
                    onSubmit={handleCreatePlan}
                    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-3 border-t border-bolt-elements-borderColor"
                  >
                    <input
                      type="text"
                      required
                      dir="ltr"
                      placeholder="slug (e.g. gold)"
                      value={newPlan.slug}
                      onChange={(e) => setNewPlan((p) => ({ ...p, slug: e.target.value }))}
                      className="px-2.5 py-1.5 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                    />
                    <input
                      type="text"
                      required
                      placeholder="نام فارسی پلن"
                      value={newPlan.nameFa}
                      onChange={(e) => setNewPlan((p) => ({ ...p, nameFa: e.target.value }))}
                      className="px-2.5 py-1.5 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                    />
                    <input
                      type="text"
                      required
                      placeholder="توضیح کوتاه پلن"
                      value={newPlan.descriptionFa}
                      onChange={(e) => setNewPlan((p) => ({ ...p, descriptionFa: e.target.value }))}
                      className="px-2.5 py-1.5 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                    />
                    <input
                      type="number"
                      required
                      min={0}
                      dir="ltr"
                      placeholder="قیمت (ریال)"
                      value={newPlan.priceRials}
                      onChange={(e) => setNewPlan((p) => ({ ...p, priceRials: e.target.value }))}
                      className="px-2.5 py-1.5 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                    />
                    <input
                      type="number"
                      required
                      min={0}
                      dir="ltr"
                      placeholder="اعتبار ماهانه"
                      value={newPlan.monthlyCredits}
                      onChange={(e) => setNewPlan((p) => ({ ...p, monthlyCredits: e.target.value }))}
                      className="px-2.5 py-1.5 rounded border border-bolt-elements-borderColor bg-bolt-elements-background-depth-1 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busyPlanId === 'new'}
                      className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-700 text-white text-xs font-medium"
                    >
                      افزودن پلن جدید
                    </button>
                  </form>
                </section>

                <section className="rounded-xl border border-bolt-elements-borderColor bg-bolt-elements-background-depth-2 p-5 space-y-4">
                  <h2 className="text-lg font-bold">آخرین درخواست‌های هوش مصنوعی</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-start">
                      <thead>
                        <tr className="border-b border-bolt-elements-borderColor text-bolt-elements-textSecondary">
                          <th className="py-2 px-3 text-start">کاربر</th>
                          <th className="py-2 px-3 text-start">مدل</th>
                          <th className="py-2 px-3 text-start">توکن کل</th>
                          <th className="py-2 px-3 text-start">اعتبار</th>
                          <th className="py-2 px-3 text-start">حالت</th>
                          <th className="py-2 px-3 text-start">زمان</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentUsage.map((log) => (
                          <tr key={log.id} className="border-b border-bolt-elements-borderColor/50">
                            <td className="py-2 px-3 text-xs font-mono" dir="ltr">
                              {log.email || '-'}
                            </td>
                            <td className="py-2 px-3 text-xs font-mono" dir="ltr">
                              {log.provider} / {log.model}
                            </td>
                            <td className="py-2 px-3">{log.total_tokens.toLocaleString('fa-IR')}</td>
                            <td className="py-2 px-3">{log.credit_cost.toLocaleString('fa-IR')}</td>
                            <td className="py-2 px-3 text-xs">{log.billed_mode}</td>
                            <td className="py-2 px-3 text-xs text-bolt-elements-textSecondary">
                              {new Date(log.created_at).toLocaleString('fa-IR')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
