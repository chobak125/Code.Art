import type { StarterTemplateFile } from './codeart-shadcn-starter';

/**
 * Domain-specific application shells for the CodeArt starter system.
 *
 * Every builder returns ONLY the domain files (`src/App.tsx` + `src/domain/*`);
 * the shared infrastructure comes from `getCodeArtStarterBaseFiles`. Each shell
 * is a real, runnable, strictly-typed React app skeleton with every control
 * wired to working state — matching the CodeArt zero-dead-control mandate.
 * Generated code intentionally avoids backticks so it embeds cleanly here.
 */

export interface DomainShellOptions {
  rtl: boolean;
  title: string;
}

function shellFile(name: string, path: string, content: string): StarterTemplateFile {
  return { name, path, content };
}

/* ------------------------------------------------------------------ */
/*  SaaS Dashboard                                                      */
/* ------------------------------------------------------------------ */

export function buildSaasDashboardFiles(o: DomainShellOptions): StarterTemplateFile[] {
  const { rtl, title } = o;
  const locale = rtl ? 'fa-IR' : 'en-US';

  return [
    shellFile(
      'types.ts',
      'src/domain/types.ts',
      `export type PlanTier = 'starter' | 'growth' | 'enterprise';

export type AccountStatus = 'active' | 'trial' | 'churned';

export interface AccountRow {
  id: string;
  name: string;
  email: string;
  plan: PlanTier;
  status: AccountStatus;
  mrr: number;
  seats: number;
}

export interface RevenuePoint {
  month: string;
  revenue: number;
  expenses: number;
}
`,
    ),
    shellFile(
      'data.ts',
      'src/domain/data.ts',
      `import type { AccountRow, RevenuePoint } from './types';

export const accounts: AccountRow[] = [
  { id: 'a-1', name: '${rtl ? 'شرکت داده‌پرداز آریا' : 'Aria Data Processing'}', email: 'info@aria.example', plan: 'enterprise', status: 'active', mrr: ${rtl ? 48000000 : 48000}, seats: 42 },
  { id: 'a-2', name: '${rtl ? 'استودیو خلاقیت نگار' : 'Negar Creative Studio'}', email: 'hello@negar.example', plan: 'growth', status: 'active', mrr: ${rtl ? 12500000 : 12500}, seats: 14 },
  { id: 'a-3', name: '${rtl ? 'فناوری ابر سپید' : 'Spid Cloud Tech'}', email: 'ops@spid.example', plan: 'growth', status: 'trial', mrr: 0, seats: 6 },
  { id: 'a-4', name: '${rtl ? 'گروه توسعه پایدار' : 'Paya Development Group'}', email: 'contact@paya.example', plan: 'starter', status: 'churned', mrr: 0, seats: 3 },
  { id: 'a-5', name: '${rtl ? 'پارس هوش مصنوعی' : 'Pars AI Labs'}', email: 'team@parsai.example', plan: 'enterprise', status: 'active', mrr: ${rtl ? 96000000 : 96000}, seats: 88 },
  { id: 'a-6', name: '${rtl ? 'دفتر طراحی مهر' : 'Mehr Design Office'}', email: 'studio@mehr.example', plan: 'starter', status: 'trial', mrr: 0, seats: 2 },
];

export const revenueSeries: RevenuePoint[] = [
  { month: '${rtl ? 'فروردین' : 'Mar'}', revenue: ${rtl ? 145000000 : 145000}, expenses: ${rtl ? 92000000 : 92000} },
  { month: '${rtl ? 'اردیبهشت' : 'Apr'}', revenue: ${rtl ? 162000000 : 162000}, expenses: ${rtl ? 97000000 : 97000} },
  { month: '${rtl ? 'خرداد' : 'May'}', revenue: ${rtl ? 171000000 : 171000}, expenses: ${rtl ? 103000000 : 103000} },
  { month: '${rtl ? 'تیر' : 'Jun'}', revenue: ${rtl ? 189000000 : 189000}, expenses: ${rtl ? 108000000 : 108000} },
  { month: '${rtl ? 'مرداد' : 'Jul'}', revenue: ${rtl ? 204000000 : 204000}, expenses: ${rtl ? 116000000 : 116000} },
  { month: '${rtl ? 'شهریور' : 'Aug'}', revenue: ${rtl ? 228000000 : 228000}, expenses: ${rtl ? 121000000 : 121000} },
];
`,
    ),
    shellFile(
      'App.tsx',
      'src/App.tsx',
      `import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { LayoutDashboard, Moon, Search, Sun, TrendingUp, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useTheme } from '@/components/theme-provider';
import { accounts, revenueSeries } from '@/domain/data';
import type { AccountStatus } from '@/domain/types';

type ViewId = 'overview' | 'accounts' | 'reports';

const NAV_ITEMS: Array<{ id: ViewId; label: string }> = [
  { id: 'overview', label: '${rtl ? 'نمای کلی' : 'Overview'}' },
  { id: 'accounts', label: '${rtl ? 'مشتریان' : 'Accounts'}' },
  { id: 'reports', label: '${rtl ? 'گزارش مالی' : 'Reports'}' },
];

const STATUS_LABEL: Record<AccountStatus, { text: string; variant: 'success' | 'warning' | 'destructive' }> = {
  active: { text: '${rtl ? 'فعال' : 'Active'}', variant: 'success' },
  trial: { text: '${rtl ? 'آزمایشی' : 'Trial'}', variant: 'warning' },
  churned: { text: '${rtl ? 'لغو شده' : 'Churned'}', variant: 'destructive' },
};

function formatMoney(value: number): string {
  return value.toLocaleString('${locale}') + '${rtl ? ' تومان' : ' USD'}';
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [view, setView] = useState<ViewId>('overview');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountStatus>('all');

  const kpis = useMemo(() => {
    const active = accounts.filter((a) => a.status === 'active');
    const totalMrr = active.reduce((sum, a) => sum + a.mrr, 0);
    const totalSeats = active.reduce((sum, a) => sum + a.seats, 0);
    const churnRate = accounts.length === 0 ? 0 : accounts.filter((a) => a.status === 'churned').length / accounts.length;

    return [
      { label: '${rtl ? 'درآمد ماهانه' : 'Monthly Revenue'}', value: formatMoney(totalMrr), icon: TrendingUp },
      { label: '${rtl ? 'مشتریان فعال' : 'Active Accounts'}', value: String(active.length.toLocaleString('${locale}')), icon: Users },
      { label: '${rtl ? 'کاربران تحت پوشش' : 'Seats Covered'}', value: totalSeats.toLocaleString('${locale}'), icon: LayoutDashboard },
      { label: '${rtl ? 'نرخ ریزش' : 'Churn Rate'}', value: Math.round(churnRate * 100) + '%', icon: TrendingUp },
    ];
  }, []);

  const filteredAccounts = useMemo(() => {
    const q = query.trim().toLowerCase();

    return accounts.filter((a) => {
      const matchesStatus = statusFilter === 'all' || a.status === statusFilter;
      const matchesQuery = q === '' || a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q);

      return matchesStatus && matchesQuery;
    });
  }, [query, statusFilter]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="flex">
        <aside className="hidden w-56 shrink-0 border-e border-border p-4 md:block">
          <div className="mb-6 flex items-center gap-2 px-2">
            <span className="h-7 w-7 rounded-lg bg-primary" />
            <span className="text-sm font-bold">${title}</span>
          </div>
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={
                  'w-full rounded-lg px-3 py-2 text-start text-sm transition-colors ' +
                  (view === item.id ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground hover:bg-accent hover:text-foreground')
                }
              >
                {item.label}
              </button>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 flex-1 p-4 md:p-6">
          <header className="mb-6 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 md:hidden">
              {NAV_ITEMS.map((item) => (
                <Button key={item.id} size="sm" variant={view === item.id ? 'default' : 'outline'} onClick={() => setView(item.id)}>
                  {item.label}
                </Button>
              ))}
            </div>
            <h1 className="hidden text-lg font-bold md:block">{NAV_ITEMS.find((n) => n.id === view)?.label}</h1>
            <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </header>

          {view === 'overview' && (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {kpis.map((kpi) => (
                  <Card key={kpi.label}>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-xs font-medium text-muted-foreground">{kpi.label}</CardTitle>
                      <kpi.icon className="h-4 w-4 text-primary" />
                    </CardHeader>
                    <CardContent>
                      <div className="text-xl font-bold tabular-nums">{kpi.value}</div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>${rtl ? 'روند درآمد و هزینه' : 'Revenue vs Expenses'}</CardTitle>
                </CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={revenueSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border, #334155)" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} width={80} />
                      <Tooltip formatter={(value: unknown) => Number(value).toLocaleString('${locale}')} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          )}

          {view === 'accounts' && (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center gap-3 space-y-0">
                <CardTitle className="text-sm">${rtl ? 'لیست مشتریان' : 'Customer Accounts'}</CardTitle>
                <div className="relative ms-auto w-56">
                  <Search className="pointer-events-none absolute top-2.5 h-4 w-4 ltr:left-2.5 rtl:right-2.5 text-muted-foreground" />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="${rtl ? 'جستجوی نام یا ایمیل' : 'Search name or email'}" className="ps-8" />
                </div>
                <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | AccountStatus)}>
                  <option value="all">${rtl ? 'همه وضعیت‌ها' : 'All statuses'}</option>
                  <option value="active">${rtl ? 'فعال' : 'Active'}</option>
                  <option value="trial">${rtl ? 'آزمایشی' : 'Trial'}</option>
                  <option value="churned">${rtl ? 'لغو شده' : 'Churned'}</option>
                </Select>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>${rtl ? 'نام' : 'Name'}</TableHead>
                      <TableHead>${rtl ? 'اشتراک' : 'Plan'}</TableHead>
                      <TableHead>${rtl ? 'وضعیت' : 'Status'}</TableHead>
                      <TableHead>${rtl ? 'درآمد ماهانه' : 'MRR'}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredAccounts.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell>
                          <div className="font-medium">{a.name}</div>
                          <div className="text-xs text-muted-foreground">{a.email}</div>
                        </TableCell>
                        <TableCell className="capitalize">{a.plan}</TableCell>
                        <TableCell>
                          <Badge variant={STATUS_LABEL[a.status].variant}>{STATUS_LABEL[a.status].text}</Badge>
                        </TableCell>
                        <TableCell className="tabular-nums">{a.mrr === 0 ? '—' : formatMoney(a.mrr)}</TableCell>
                      </TableRow>
                    ))}
                    {filteredAccounts.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                          ${rtl ? 'موردی با این فیلترها یافت نشد.' : 'No accounts match the current filters.'}
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {view === 'reports' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>${rtl ? 'سود خالص تجمعی' : 'Cumulative Net Profit'}</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold tabular-nums text-primary">
                    {formatMoney(revenueSeries.reduce((sum, p) => sum + p.revenue - p.expenses, 0))}
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    ${rtl ? 'مجموع ۶ ماه اخیر؛ داده نمونه را با اتصال واقعی جایگزین کنید.' : 'Sum of the last 6 months; replace sample data with a live source.'}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>${rtl ? 'بیشترین درآمد ماهانه' : 'Best Month'}</CardTitle>
                </CardHeader>
                <CardContent>
                  {(() => {
                    const best = revenueSeries.reduce((acc, p) => (p.revenue > acc.revenue ? p : acc), revenueSeries[0]);

                    return (
                      <div>
                        <div className="text-3xl font-bold">{best.month}</div>
                        <div className="mt-2 text-sm text-muted-foreground tabular-nums">{formatMoney(best.revenue)}</div>
                      </div>
                    );
                  })()}
                </CardContent>
              </Card>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
`,
    ),
  ];
}

/* ------------------------------------------------------------------ */
/*  E-commerce                                                          */
/* ------------------------------------------------------------------ */

export function buildEcommerceFiles(o: DomainShellOptions): StarterTemplateFile[] {
  const { rtl, title } = o;
  const locale = rtl ? 'fa-IR' : 'en-US';

  return [
    shellFile(
      'types.ts',
      'src/domain/types.ts',
      `export type ProductCategory = 'digital' | 'hardware' | 'accessory' | 'service';

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  price: number;
  oldPrice?: number;
  rating: number;
  inStock: boolean;
}

export interface CartLine {
  product: Product;
  qty: number;
}
`,
    ),
    shellFile(
      'data.ts',
      'src/domain/data.ts',
      `import type { Product, ProductCategory } from './types';

export const products: Product[] = [
  { id: 'p-1', name: '${rtl ? 'هدفون بی‌سیم آکورد' : 'Akkord Wireless Headphones'}', category: 'hardware', price: ${rtl ? 4850000 : 485}, oldPrice: ${rtl ? 6200000 : 620}, rating: 4.7, inStock: true },
  { id: 'p-2', name: '${rtl ? 'میکروفون استودیویی نوا' : 'Nova Studio Mic'}', category: 'hardware', price: ${rtl ? 7320000 : 732}, rating: 4.5, inStock: true },
  { id: 'p-3', name: '${rtl ? 'کیبورد مکانیکی مهر' : 'Mehr Mechanical Keyboard'}', category: 'accessory', price: ${rtl ? 3180000 : 318}, oldPrice: ${rtl ? 3900000 : 390}, rating: 4.8, inStock: true },
  { id: 'p-4', name: '${rtl ? 'بسته طراحی رابط کاربری' : 'UI Design Toolkit'}', category: 'digital', price: ${rtl ? 1290000 : 129}, rating: 4.3, inStock: true },
  { id: 'p-5', name: '${rtl ? 'مشاوره راه‌اندازی فروشگاه' : 'Store Launch Consultation'}', category: 'service', price: ${rtl ? 2500000 : 250}, rating: 4.9, inStock: false },
  { id: 'p-6', name: '${rtl ? 'وب‌کم 4K دیدار' : 'Didar 4K Webcam'}', category: 'hardware', price: ${rtl ? 5600000 : 560}, rating: 4.2, inStock: true },
];

export const CATEGORY_LABEL: Record<ProductCategory, string> = {
  digital: '${rtl ? 'محصول دیجیتال' : 'Digital'}',
  hardware: '${rtl ? 'سخت‌افزار' : 'Hardware'}',
  accessory: '${rtl ? 'لوازم جانبی' : 'Accessories'}',
  service: '${rtl ? 'خدمات' : 'Services'}',
};
`,
    ),
    shellFile(
      'App.tsx',
      'src/App.tsx',
      `import { useMemo, useState } from 'react';
import { Moon, Search, ShoppingCart, Sun, Trash2, Plus, Minus } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { useTheme } from '@/components/theme-provider';
import { CATEGORY_LABEL, products } from '@/domain/data';
import type { CartLine, Product, ProductCategory } from '@/domain/types';

function formatPrice(value: number): string {
  return value.toLocaleString('${locale}') + '${rtl ? ' تومان' : ' USD'}';
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [category, setCategory] = useState<'all' | ProductCategory>('all');
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [cartOpen, setCartOpen] = useState(false);

  const visibleProducts = useMemo(() => {
    const q = query.trim().toLowerCase();

    return products.filter((p) => {
      const matchesCategory = category === 'all' || p.category === category;
      const matchesQuery = q === '' || p.name.toLowerCase().includes(q);

      return matchesCategory && matchesQuery;
    });
  }, [category, query]);

  const cartLines: CartLine[] = useMemo(() => {
    return Object.entries(cart)
      .map(([id, qty]) => {
        const product = products.find((p) => p.id === id);

        return product ? { product, qty } : null;
      })
      .filter((line): line is CartLine => line !== null);
  }, [cart]);

  const cartCount = cartLines.reduce((sum, l) => sum + l.qty, 0);
  const cartTotal = cartLines.reduce((sum, l) => sum + l.product.price * l.qty, 0);

  const addToCart = (product: Product) => {
    if (!product.inStock) {
      toast.error('${rtl ? 'این محصول ناموجود است.' : 'This product is out of stock.'}');
      return;
    }

    setCart((prev) => ({ ...prev, [product.id]: (prev[product.id] ?? 0) + 1 }));
    toast.success(product.name + ' ' + ('${rtl ? 'به سبد اضافه شد' : 'added to cart'}'));
  };

  const changeQty = (id: string, delta: number) => {
    setCart((prev) => {
      const next = (prev[id] ?? 0) + delta;

      if (next <= 0) {
        const { [id]: _removed, ...rest } = prev;

        return rest;
      }

      return { ...prev, [id]: next };
    });
  };

  const checkout = () => {
    setCart({});
    setCartOpen(false);
    toast.success('${rtl ? 'سفارش شما با موفقیت ثبت شد.' : 'Your order was placed successfully.'}');
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <span className="text-sm font-bold">${title}</span>
          <div className="relative mx-auto w-full max-w-sm">
            <Search className="pointer-events-none absolute top-2.5 h-4 w-4 ltr:left-2.5 rtl:right-2.5 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="${rtl ? 'جستجوی محصول' : 'Search products'}" className="ps-8" />
          </div>
          <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button size="icon" onClick={() => setCartOpen(true)} aria-label="${rtl ? 'سبد خرید' : 'Cart'}" className="relative">
            <ShoppingCart className="h-4 w-4" />
            {cartCount > 0 && (
              <span className="absolute -top-1.5 -end-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground">
                {cartCount}
              </span>
            )}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-5 flex flex-wrap gap-2">
          <Button size="sm" variant={category === 'all' ? 'default' : 'outline'} onClick={() => setCategory('all')}>
            ${rtl ? 'همه' : 'All'}
          </Button>
          {(Object.keys(CATEGORY_LABEL) as ProductCategory[]).map((c) => (
            <Button key={c} size="sm" variant={category === c ? 'default' : 'outline'} onClick={() => setCategory(c)}>
              {CATEGORY_LABEL[c]}
            </Button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visibleProducts.map((p) => (
            <Card key={p.id} className="flex flex-col">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm leading-6">{p.name}</CardTitle>
                  <Badge variant="secondary">{CATEGORY_LABEL[p.category]}</Badge>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold tabular-nums text-primary">{formatPrice(p.price)}</span>
                  {p.oldPrice !== undefined && (
                    <span className="text-xs text-muted-foreground line-through tabular-nums">{formatPrice(p.oldPrice)}</span>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  ${rtl ? 'امتیاز' : 'Rating'}: {p.rating.toFixed(1)} / 5.0
                  {!p.inStock && <Badge variant="destructive" className="ms-2">${rtl ? 'ناموجود' : 'Out of stock'}</Badge>}
                </div>
                <Button className="mt-auto w-full" onClick={() => addToCart(p)} disabled={!p.inStock}>
                  ${rtl ? 'افزودن به سبد' : 'Add to Cart'}
                </Button>
              </CardContent>
            </Card>
          ))}
          {visibleProducts.length === 0 && (
            <p className="col-span-full py-12 text-center text-sm text-muted-foreground">
              ${rtl ? 'محصولی با این مشخصات پیدا نشد.' : 'No products match the current filters.'}
            </p>
          )}
        </div>
      </main>

      <Sheet open={cartOpen} onOpenChange={setCartOpen} title="${rtl ? 'سبد خرید' : 'Shopping Cart'}">
        {cartLines.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">${rtl ? 'سبد خرید خالی است.' : 'Your cart is empty.'}</p>
        ) : (
          <div className="space-y-4">
            {cartLines.map((line) => (
              <div key={line.product.id} className="flex items-center gap-3 rounded-xl border border-border p-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{line.product.name}</div>
                  <div className="text-xs tabular-nums text-muted-foreground">{formatPrice(line.product.price)}</div>
                </div>
                <div className="flex items-center gap-1">
                  <Button size="icon" variant="outline" onClick={() => changeQty(line.product.id, -1)} aria-label="decrease">
                    <Minus className="h-3.5 w-3.5" />
                  </Button>
                  <span className="w-8 text-center text-sm tabular-nums">{line.qty}</span>
                  <Button size="icon" variant="outline" onClick={() => changeQty(line.product.id, 1)} aria-label="increase">
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
                <Button size="icon" variant="ghost" onClick={() => changeQty(line.product.id, -line.qty)} aria-label="${rtl ? 'حذف' : 'Remove'}">
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
            <div className="flex items-center justify-between border-t border-border pt-4">
              <span className="text-sm font-medium">${rtl ? 'مجموع' : 'Total'}</span>
              <span className="text-base font-bold tabular-nums text-primary">{formatPrice(cartTotal)}</span>
            </div>
            <Button className="w-full" onClick={checkout}>
              ${rtl ? 'ثبت سفارش و پرداخت' : 'Checkout'}
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
`,
    ),
  ];
}

/* ------------------------------------------------------------------ */
/*  Landing Page                                                        */
/* ------------------------------------------------------------------ */

export function buildLandingPageFiles(o: DomainShellOptions): StarterTemplateFile[] {
  const { rtl, title } = o;
  const locale = rtl ? 'fa-IR' : 'en-US';

  return [
    shellFile(
      'types.ts',
      'src/domain/types.ts',
      `export interface Feature {
  id: string;
  icon: string;
  title: string;
  description: string;
}

export interface PricingPlan {
  id: string;
  name: string;
  monthly: number;
  yearly: number;
  highlight?: boolean;
  perks: string[];
}

export interface FaqItem {
  q: string;
  a: string;
}
`,
    ),
    shellFile(
      'data.ts',
      'src/domain/data.ts',
      `import type { FaqItem, Feature, PricingPlan } from './types';

export const features: Feature[] = [
  { id: 'f-1', icon: 'Zap', title: '${rtl ? 'راه‌اندازی سریع' : 'Fast Setup'}', description: '${rtl ? 'در چند دقیقه پروژه خود را آماده بهره‌برداری کنید.' : 'Get your project production-ready in minutes.'}' },
  { id: 'f-2', icon: 'ShieldCheck', title: '${rtl ? 'امنیت پیش‌فرض' : 'Secure by Default'}', description: '${rtl ? 'احراز هویت، رمزنگاری و کنترل دسترسی از روز اول.' : 'Auth, encryption and access control from day one.'}' },
  { id: 'f-3', icon: 'BarChart3', title: '${rtl ? 'تحلیل هوشمند' : 'Smart Analytics'}', description: '${rtl ? 'داشبورد گزارش‌های زنده بدون کدنویسی اضافه.' : 'Live reporting dashboards with zero extra code.'}' },
  { id: 'f-4', icon: 'Sparkles', title: '${rtl ? 'رابط کاربری مدرن' : 'Modern UI'}', description: '${rtl ? 'طراحی واکنش‌گرا و دسترسی‌پذیر روی همه دستگاه‌ها.' : 'Responsive, accessible design on every device.'}' },
];

export const plans: PricingPlan[] = [
  { id: 'starter', name: '${rtl ? 'پایه' : 'Starter'}', monthly: ${rtl ? 290000 : 29}, yearly: ${rtl ? 2900000 : 290}, perks: ['${rtl ? '۳ پروژه فعال' : '3 active projects'}', '${rtl ? 'پشتیبانی ایمیلی' : 'Email support'}'] },
  { id: 'pro', name: '${rtl ? 'حرفه‌ای' : 'Pro'}', monthly: ${rtl ? 790000 : 79}, yearly: ${rtl ? 7900000 : 790}, highlight: true, perks: ['${rtl ? 'پروژه‌های نامحدود' : 'Unlimited projects'}', '${rtl ? 'تحلیل پیشرفته' : 'Advanced analytics'}', '${rtl ? 'پشتیبانی اولویت‌دار' : 'Priority support'}'] },
  { id: 'team', name: '${rtl ? 'تیمی' : 'Team'}', monthly: ${rtl ? 1990000 : 199}, yearly: ${rtl ? 19900000 : 1990}, perks: ['${rtl ? 'همکاری چند نفره' : 'Team collaboration'}', '${rtl ? 'کنترل دسترسی' : 'Access control'}', '${rtl ? 'SLA اختصاصی' : 'Dedicated SLA'}'] },
];

export const faqs: FaqItem[] = [
  { q: '${rtl ? 'آیا نسخه آزمایشی رایگان دارید؟' : 'Is there a free trial?'}', a: '${rtl ? 'بله، ۱۴ روز بدون نیاز به کارت بانکی.' : 'Yes — 14 days, no credit card required.'}' },
  { q: '${rtl ? 'چطور می‌توانم ارتقا دهم؟' : 'How do I upgrade?'}', a: '${rtl ? 'از پنل اشتراک در هر زمان می‌توانید طرح خود را تغییر دهید.' : 'Change your plan anytime from the subscription panel.'}' },
  { q: '${rtl ? 'پشتیبانی به چه صورت است؟' : 'What about support?'}', a: '${rtl ? 'پشتیبانی فارسی ۷ روز هفته از طریق چت و ایمیل.' : 'Support seven days a week via chat and email.'}' },
];
`,
    ),
    shellFile(
      'App.tsx',
      'src/App.tsx',
      `import { useState } from 'react';
import { BarChart3, ChevronDown, Moon, ShieldCheck, Sparkles, Sun, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useTheme } from '@/components/theme-provider';
import { faqs, features, plans } from '@/domain/data';

const ICONS: Record<string, typeof Zap> = { Zap, ShieldCheck, BarChart3, Sparkles };

function formatPrice(value: number): string {
  return value.toLocaleString('${locale}') + '${rtl ? ' تومان / ماه' : ' USD / mo'}';
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [yearly, setYearly] = useState(false);
  const [openFaq, setOpenFaq] = useState<string | null>(faqs[0]?.q ?? null);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <span className="text-sm font-bold">${title}</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button size="sm" onClick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' })}>
              ${rtl ? 'شروع رایگان' : 'Get Started'}
            </Button>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-4 py-20 text-center">
        <Badge variant="secondary" className="mb-4">${rtl ? 'نسخه ۱ منتشر شد' : 'Version 1 is live'}</Badge>
        <h1 className="mx-auto max-w-2xl text-4xl font-extrabold leading-tight md:text-5xl">
          ${rtl ? 'هر چیزی که برای رشد کسب‌وکار لازم دارید، یکجا.' : 'Everything you need to grow, in one place.'}
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm text-muted-foreground md:text-base">
          ${rtl ? 'ابزارهای ساده، گزارش‌های زنده و پشتیبانی واقعی — بدون پیچیدگی‌های بی‌مورد.' : 'Simple tools, live reports and real support — without unnecessary complexity.'}
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Button onClick={() => document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' })}>
            ${rtl ? 'مشاهده تعرفه‌ها' : 'See Pricing'}
          </Button>
          <Button variant="outline" onClick={() => document.getElementById('faq')?.scrollIntoView({ behavior: 'smooth' })}>
            ${rtl ? 'سوال‌های پرتکرار' : 'FAQ'}
          </Button>
        </div>
      </section>

      <section className="mx-auto grid max-w-5xl gap-4 px-4 pb-20 sm:grid-cols-2 lg:grid-cols-4">
        {features.map((f) => {
          const Icon = ICONS[f.icon] ?? Sparkles;

          return (
            <Card key={f.id}>
              <CardHeader>
                <Icon className="mb-2 h-5 w-5 text-primary" />
                <CardTitle className="text-sm">{f.title}</CardTitle>
                <CardDescription>{f.description}</CardDescription>
              </CardHeader>
            </Card>
          );
        })}
      </section>

      <section id="pricing" className="mx-auto max-w-5xl px-4 pb-20">
        <div className="mb-8 flex items-center justify-center gap-3">
          <span className="text-sm text-muted-foreground">${rtl ? 'پرداخت ماهانه' : 'Monthly'}</span>
          <Switch checked={yearly} onCheckedChange={setYearly} />
          <span className="text-sm">${rtl ? 'پرداخت سالانه (۲ ماه رایگان)' : 'Yearly (2 months free)'}</span>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {plans.map((plan) => (
            <Card key={plan.id} className={plan.highlight ? 'border-primary shadow-lg' : undefined}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{plan.name}</CardTitle>
                  {plan.highlight && <Badge>${rtl ? 'محبوب‌ترین' : 'Most Popular'}</Badge>}
                </div>
                <div className="pt-2 text-2xl font-bold tabular-nums">
                  {formatPrice(yearly ? Math.round(plan.yearly / 12) : plan.monthly)}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-2 text-sm text-muted-foreground">
                  {plan.perks.map((perk) => (
                    <li key={perk} className="flex items-center gap-2">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                      {perk}
                    </li>
                  ))}
                </ul>
                <Button className="w-full" variant={plan.highlight ? 'default' : 'outline'} onClick={() => toast(plan.name + ' ' + ('${rtl ? 'انتخاب شد' : 'selected'}'))}>
                  ${rtl ? 'انتخاب طرح' : 'Choose Plan'}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="faq" className="mx-auto max-w-3xl px-4 pb-24">
        <h2 className="mb-6 text-center text-2xl font-bold">${rtl ? 'سوالات پرتکرار' : 'Frequently Asked Questions'}</h2>
        <div className="space-y-3">
          {faqs.map((item) => (
            <Card key={item.q}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 p-5 text-start text-sm font-medium"
                onClick={() => setOpenFaq(openFaq === item.q ? null : item.q)}
              >
                {item.q}
                <ChevronDown className={'h-4 w-4 shrink-0 text-muted-foreground transition-transform ' + (openFaq === item.q ? 'rotate-180' : '')} />
              </button>
              {openFaq === item.q && (
                <CardContent className="pb-5 text-sm leading-6 text-muted-foreground">{item.a}</CardContent>
              )}
            </Card>
          ))}
        </div>
      </section>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground">
        ${rtl ? '© ۱۴۰۵ ' : '(c) 2026 '}${title} — ${rtl ? 'تمامی حقوق محفوظ است.' : 'All rights reserved.'}
      </footer>
    </div>
  );
}
`,
    ),
  ];
}

/* ------------------------------------------------------------------ */
/*  Portfolio                                                           */
/* ------------------------------------------------------------------ */

export function buildPortfolioFiles(o: DomainShellOptions): StarterTemplateFile[] {
  const { rtl, title } = o;

  return [
    shellFile(
      'types.ts',
      'src/domain/types.ts',
      `export interface ProjectItem {
  id: string;
  title: string;
  summary: string;
  tags: string[];
  year: number;
  link: string;
}

export interface SocialLink {
  id: string;
  label: string;
  url: string;
}
`,
    ),
    shellFile(
      'data.ts',
      'src/domain/data.ts',
      `import type { ProjectItem, SocialLink } from './types';

export const projects: ProjectItem[] = [
  { id: 'pr-1', title: '${rtl ? 'بازطراحی اپلیکیشن بانکداری' : 'Banking App Redesign'}', summary: '${rtl ? 'تجربه کاربری جدید برای ۲ میلیون کاربر فعال با تمرکز بر سادگی.' : 'A new UX for 2M active users with a focus on simplicity.'}', tags: ['${rtl ? 'رابط کاربری' : 'UX'}', 'Mobile'], year: 2025, link: 'https://example.com/1' },
  { id: 'pr-2', title: '${rtl ? 'سامانه مدیریت ناوگان' : 'Fleet Management System'}', summary: '${rtl ? 'ردیابی لحظه‌ای خودروها با نقشه و گزارش‌های عملیاتی.' : 'Real-time vehicle tracking with maps and ops reports.'}', tags: ['Web', 'IoT'], year: 2024, link: 'https://example.com/2' },
  { id: 'pr-3', title: '${rtl ? 'برندینگ کافه رُست' : 'Cafe Roast Branding'}', summary: '${rtl ? 'هویت بصری کامل از لوگو تا بسته‌بندی محصولات.' : 'Full visual identity from logo to packaging.'}', tags: ['${rtl ? 'برندینگ' : 'Branding'}'], year: 2024, link: 'https://example.com/3' },
  { id: 'pr-4', title: '${rtl ? 'داشبورد تحلیل ترافیک' : 'Traffic Analytics Dashboard'}', summary: '${rtl ? 'مصوری داده‌های بازدید با فیلترهای زمانی پیشرفته.' : 'Visitor data visualization with advanced time filters.'}', tags: ['Web', 'Data'], year: 2023, link: 'https://example.com/4' },
];

export const socialLinks: SocialLink[] = [
  { id: 'github', label: 'GitHub', url: 'https://github.com' },
  { id: 'linkedin', label: 'LinkedIn', url: 'https://linkedin.com' },
  { id: 'dribbble', label: 'Dribbble', url: 'https://dribbble.com' },
];
`,
    ),
    shellFile(
      'App.tsx',
      'src/App.tsx',
      `import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { ExternalLink, Mail, Moon, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/components/theme-provider';
import { projects, socialLinks } from '@/domain/data';

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', email: '', message: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const allTags = useMemo(() => Array.from(new Set(projects.flatMap((p) => p.tags))), []);

  const visibleProjects = activeTag === null ? projects : projects.filter((p) => p.tags.includes(activeTag));

  const submitContact = (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (form.name.trim().length < 2) {
      nextErrors.name = '${rtl ? 'نام خود را وارد کنید.' : 'Please enter your name.'}';
    }

    if (!/^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(form.email)) {
      nextErrors.email = '${rtl ? 'ایمیل معتبر نیست.' : 'Email address is not valid.'}';
    }

    if (form.message.trim().length < 10) {
      nextErrors.message = '${rtl ? 'پیام حداقل ۱۰ نویسه باشد.' : 'Message must be at least 10 characters.'}';
    }

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      return;
    }

    setForm({ name: '', email: '', message: '' });
    toast.success('${rtl ? 'پیام شما ارسال شد. به‌زودی پاسخ می‌دهم.' : 'Your message was sent. I will reply soon.'}');
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-4xl items-center justify-between px-4 py-6">
        <span className="text-base font-bold">${title}</span>
        <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </header>

      <section className="mx-auto max-w-4xl px-4 pb-14 pt-8">
        <h1 className="text-3xl font-extrabold leading-snug md:text-4xl">
          ${rtl ? 'طراح و توسعه‌دهنده‌ای که جزئیات برایش مهم است.' : 'A designer and developer who cares about details.'}
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-muted-foreground">
          ${rtl ? 'روی محصولات دیجیتال کار می‌کنم؛ از مفهوم تا اجرا. مجموعه‌ای از پروژه‌های منتخب من در پایین همین صفحه است.' : 'I work on digital products, from concept to launch. A selection of my recent work is below.'}
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {socialLinks.map((s) => (
            <a key={s.id} href={s.url} target="_blank" rel="noreferrer">
              <Button variant="outline" size="sm">
                {s.label}
                <ExternalLink className="ms-1.5 h-3.5 w-3.5" />
              </Button>
            </a>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-4 pb-14">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <Button size="sm" variant={activeTag === null ? 'default' : 'outline'} onClick={() => setActiveTag(null)}>
            ${rtl ? 'همه پروژه‌ها' : 'All Work'}
          </Button>
          {allTags.map((tag) => (
            <Button key={tag} size="sm" variant={activeTag === tag ? 'default' : 'outline'} onClick={() => setActiveTag(tag)}>
              {tag}
            </Button>
          ))}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {visibleProjects.map((p) => (
            <Card key={p.id} className="flex flex-col">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm">{p.title}</CardTitle>
                  <span className="text-xs tabular-nums text-muted-foreground">{p.year}</span>
                </div>
                <CardDescription className="leading-6">{p.summary}</CardDescription>
              </CardHeader>
              <CardContent className="mt-auto flex items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {p.tags.map((tag) => (
                    <Badge key={tag} variant="secondary">{tag}</Badge>
                  ))}
                </div>
                <a href={p.link} target="_blank" rel="noreferrer" className="text-xs font-medium text-primary hover:underline">
                  ${rtl ? 'مشاهده' : 'View'}
                </a>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="contact" className="mx-auto max-w-4xl px-4 pb-20">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4 text-primary" />
              ${rtl ? 'تماس با من' : 'Get in Touch'}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitContact} className="grid gap-4 sm:grid-cols-2" noValidate>
              <div>
                <Input
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="${rtl ? 'نام و نام خانوادگی' : 'Full name'}"
                  aria-invalid={errors.name !== undefined}
                />
                {errors.name && <p className="mt-1 text-xs text-destructive">{errors.name}</p>}
              </div>
              <div>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="email@example.com"
                  aria-invalid={errors.email !== undefined}
                />
                {errors.email && <p className="mt-1 text-xs text-destructive">{errors.email}</p>}
              </div>
              <div className="sm:col-span-2">
                <Input
                  value={form.message}
                  onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                  placeholder="${rtl ? 'پیام شما...' : 'Your message...'}"
                  aria-invalid={errors.message !== undefined}
                />
                {errors.message && <p className="mt-1 text-xs text-destructive">{errors.message}</p>}
              </div>
              <Button type="submit" className="sm:col-span-2">
                ${rtl ? 'ارسال پیام' : 'Send Message'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </section>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground">
        ${rtl ? '© ۱۴۰۵ ' : '(c) 2026 '}${title}
      </footer>
    </div>
  );
}
`,
    ),
  ];
}

/* ------------------------------------------------------------------ */
/*  Internal Tool (CRM / Task Manager)                                  */
/* ------------------------------------------------------------------ */

export function buildInternalToolFiles(o: DomainShellOptions): StarterTemplateFile[] {
  const { rtl, title } = o;
  const locale = rtl ? 'fa-IR' : 'en-US';

  return [
    shellFile(
      'types.ts',
      'src/domain/types.ts',
      `export type TicketStatus = 'open' | 'in_progress' | 'done';
export type TicketPriority = 'low' | 'normal' | 'high';

export interface Ticket {
  id: string;
  subject: string;
  requester: string;
  status: TicketStatus;
  priority: TicketPriority;
  createdAt: string;
  notes: string[];
}
`,
    ),
    shellFile(
      'data.ts',
      'src/domain/data.ts',
      `import type { Ticket } from './types';

export const initialTickets: Ticket[] = [
  { id: 't-101', subject: '${rtl ? 'خطا در صدور فاکتور نهایی' : 'Final invoice generation bug'}', requester: '${rtl ? 'واحد مالی' : 'Finance Team'}', status: 'open', priority: 'high', createdAt: '2026-01-12', notes: ['${rtl ? 'لاگ سرور بررسی شد' : 'Server logs reviewed'}'] },
  { id: 't-102', subject: '${rtl ? 'افزودن فیلتر تاریخ به گزارش‌ها' : 'Add date filter to reports'}', requester: '${rtl ? 'مدیر محصول' : 'Product Manager'}', status: 'in_progress', priority: 'normal', createdAt: '2026-01-10', notes: [] },
  { id: 't-103', subject: '${rtl ? 'درخواست دسترسی حسابدار' : 'Accountant access request'}', requester: '${rtl ? 'منابع انسانی' : 'HR Department'}', status: 'done', priority: 'low', createdAt: '2026-01-06', notes: ['${rtl ? 'دسترها اعطا شد' : 'Access granted'}'] },
  { id: 't-104', subject: '${rtl ? 'کندی بارگذاری لیست سفارش‌ها' : 'Order list loads slowly'}', requester: '${rtl ? 'پشتیبانی' : 'Support Desk'}', status: 'open', priority: 'normal', createdAt: '2026-01-14', notes: [] },
];
`,
    ),
    shellFile(
      'App.tsx',
      'src/App.tsx',
      `import { useMemo, useState } from 'react';
import { Moon, Plus, Search, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useTheme } from '@/components/theme-provider';
import { initialTickets } from '@/domain/data';
import type { Ticket, TicketPriority, TicketStatus } from '@/domain/types';

const STATUS_META: Record<TicketStatus, { label: string; variant: 'warning' | 'default' | 'success' }> = {
  open: { label: '${rtl ? 'باز' : 'Open'}', variant: 'warning' },
  in_progress: { label: '${rtl ? 'در حال انجام' : 'In Progress'}', variant: 'default' },
  done: { label: '${rtl ? 'انجام شده' : 'Done'}', variant: 'success' },
};

const PRIORITY_META: Record<TicketPriority, string> = {
  low: '${rtl ? 'کم' : 'Low'}',
  normal: '${rtl ? 'عادی' : 'Normal'}',
  high: '${rtl ? 'فوری' : 'High'}',
};

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [tickets, setTickets] = useState<Ticket[]>(initialTickets);
  const [selectedId, setSelectedId] = useState<string | null>(initialTickets[0]?.id ?? null);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TicketStatus>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState({ subject: '', requester: '', priority: 'normal' as TicketPriority });

  const visibleTickets = useMemo(() => {
    const q = query.trim().toLowerCase();

    return tickets.filter((t) => {
      const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
      const matchesQuery = q === '' || t.subject.toLowerCase().includes(q) || t.requester.toLowerCase().includes(q);

      return matchesStatus && matchesQuery;
    });
  }, [tickets, query, statusFilter]);

  const selected = tickets.find((t) => t.id === selectedId) ?? null;

  const changeStatus = (id: string, status: TicketStatus) => {
    setTickets((prev) => prev.map((t) => (t.id === id ? { ...t, status } : t)));
    toast.success('${rtl ? 'وضعیت به‌روزرسانی شد.' : 'Status updated.'}');
  };

  const addNote = (id: string, note: string) => {
    if (note.trim() === '') {
      return;
    }

    setTickets((prev) => prev.map((t) => (t.id === id ? { ...t, notes: [...t.notes, note.trim()] } : t)));
  };

  const createTicket = () => {
    if (draft.subject.trim().length < 3) {
      toast.error('${rtl ? 'موضوع تیکت حداقل ۳ نویسه باشد.' : 'Subject must be at least 3 characters.'}');
      return;
    }

    const id = 't-' + String(Math.round(Math.random() * 900) + 100);
    const ticket: Ticket = {
      id,
      subject: draft.subject.trim(),
      requester: draft.requester.trim() === '' ? '${rtl ? 'بدون درخواست‌کننده' : 'Unassigned'}' : draft.requester.trim(),
      status: 'open',
      priority: draft.priority,
      createdAt: new Date().toISOString().slice(0, 10),
      notes: [],
    };

    setTickets((prev) => [ticket, ...prev]);
    setSelectedId(id);
    setCreateOpen(false);
    setDraft({ subject: '', requester: '', priority: 'normal' });
    toast.success('${rtl ? 'تیکت جدید ساخته شد.' : 'Ticket created.'}');
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-bold">${title}</span>
          <Badge variant="secondary">{tickets.length.toLocaleString('${locale}')}</Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="me-1.5 h-4 w-4" />
            ${rtl ? 'تیکت جدید' : 'New Ticket'}
          </Button>
          <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      <div className="flex flex-col lg:flex-row">
        <aside className="border-b border-border p-4 lg:w-96 lg:border-b-0 lg:border-e">
          <div className="mb-3 flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-2.5 h-4 w-4 ltr:left-2.5 rtl:right-2.5 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="${rtl ? 'جستجو...' : 'Search...'}" className="ps-8" />
            </div>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | TicketStatus)}>
              <option value="all">${rtl ? 'همه' : 'All'}</option>
              <option value="open">${rtl ? 'باز' : 'Open'}</option>
              <option value="in_progress">${rtl ? 'در حال انجام' : 'In Progress'}</option>
              <option value="done">${rtl ? 'انجام شده' : 'Done'}</option>
            </Select>
          </div>

          <div className="space-y-2">
            {visibleTickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={
                  'w-full rounded-xl border p-3 text-start transition-colors ' +
                  (selectedId === t.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-accent')
                }
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{t.subject}</span>
                  <Badge variant={STATUS_META[t.status].variant}>{STATUS_META[t.status].label}</Badge>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {t.requester} · {t.id} · ${rtl ? 'اولویت' : 'Priority'}: {PRIORITY_META[t.priority]}
                </div>
              </button>
            ))}
            {visibleTickets.length === 0 && (
              <p className="py-8 text-center text-xs text-muted-foreground">${rtl ? 'تیکتی یافت نشد.' : 'No tickets found.'}</p>
            )}
          </div>
        </aside>

        <main className="min-w-0 flex-1 p-4">
          {selected ? (
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                <CardTitle className="text-base">{selected.subject}</CardTitle>
                <Select
                  value={selected.status}
                  onChange={(e) => changeStatus(selected.id, e.target.value as TicketStatus)}
                  aria-label="${rtl ? 'تغییر وضعیت' : 'Change status'}"
                >
                  <option value="open">${rtl ? 'باز' : 'Open'}</option>
                  <option value="in_progress">${rtl ? 'در حال انجام' : 'In Progress'}</option>
                  <option value="done">${rtl ? 'انجام شده' : 'Done'}</option>
                </Select>
              </CardHeader>
              <CardContent className="space-y-4">
                <dl className="grid gap-3 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-muted-foreground">${rtl ? 'شناسه' : 'ID'}</dt>
                    <dd className="mt-1 font-medium tabular-nums">{selected.id}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">${rtl ? 'ثبت‌کننده' : 'Requester'}</dt>
                    <dd className="mt-1 font-medium">{selected.requester}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">${rtl ? 'تاریخ' : 'Created'}</dt>
                    <dd className="mt-1 font-medium tabular-nums" dir="ltr">{selected.createdAt}</dd>
                  </div>
                </dl>

                <div>
                  <h3 className="mb-2 text-sm font-semibold">${rtl ? 'یادداشت‌ها' : 'Notes'}</h3>
                  <ul className="space-y-2">
                    {selected.notes.map((note, idx) => (
                      <li key={idx} className="rounded-lg border border-border bg-muted/40 p-2.5 text-sm">
                        {note}
                      </li>
                    ))}
                    {selected.notes.length === 0 && (
                      <li className="text-xs text-muted-foreground">${rtl ? 'هنوز یادداشتی ثبت نشده.' : 'No notes yet.'}</li>
                    )}
                  </ul>
                  <NoteForm onAdd={(text) => addNote(selected.id, text)} />
                </div>
              </CardContent>
            </Card>
          ) : (
            <p className="py-16 text-center text-sm text-muted-foreground">${rtl ? 'یک تیکت انتخاب کنید.' : 'Select a ticket to view details.'}</p>
          )}
        </main>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen} title="${rtl ? 'تیکت جدید' : 'New Ticket'}">
        <div className="space-y-3">
          <Input value={draft.subject} onChange={(e) => setDraft((d) => ({ ...d, subject: e.target.value }))} placeholder="${rtl ? 'موضوع' : 'Subject'}" />
          <Input value={draft.requester} onChange={(e) => setDraft((d) => ({ ...d, requester: e.target.value }))} placeholder="${rtl ? 'درخواست‌کننده' : 'Requester'}" />
          <Select value={draft.priority} onChange={(e) => setDraft((d) => ({ ...d, priority: e.target.value as TicketPriority }))} className="w-full">
            <option value="low">${rtl ? 'کم' : 'Low'}</option>
            <option value="normal">${rtl ? 'عادی' : 'Normal'}</option>
            <option value="high">${rtl ? 'فوری' : 'High'}</option>
          </Select>
          <Button className="w-full" onClick={createTicket}>${rtl ? 'ثبت تیکت' : 'Create Ticket'}</Button>
        </div>
      </Dialog>
    </div>
  );
}

function NoteForm({ onAdd }: { onAdd: (text: string) => void }) {
  const [text, setText] = useState('');

  return (
    <form
      className="mt-3 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onAdd(text);
        setText('');
      }}
    >
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="${rtl ? 'یادداشت جدید...' : 'Add a note...'}" />
      <Button type="submit" size="sm" disabled={text.trim() === ''}>
        ${rtl ? 'افزودن' : 'Add'}
      </Button>
    </form>
  );
}
`,
    ),
  ];
}

/* ------------------------------------------------------------------ */
/*  Booking / Scheduling                                                */
/* ------------------------------------------------------------------ */

export function buildBookingFiles(o: DomainShellOptions): StarterTemplateFile[] {
  const { rtl, title } = o;
  const locale = rtl ? 'fa-IR' : 'en-US';

  return [
    shellFile(
      'types.ts',
      'src/domain/types.ts',
      `export interface ServiceItem {
  id: string;
  name: string;
  durationMinutes: number;
  price: number;
}

export interface DaySlot {
  key: string;
  weekday: string;
  dayNumber: number;
  month: string;
}
`,
    ),
    shellFile(
      'data.ts',
      'src/domain/data.ts',
      `import type { ServiceItem } from './types';

export const services: ServiceItem[] = [
  { id: 's-1', name: '${rtl ? 'مشاوره تخصصی ۴۵ دقیقه‌ای' : 'Expert Consultation (45 min)'}', durationMinutes: 45, price: ${rtl ? 850000 : 85} },
  { id: 's-2', name: '${rtl ? 'ویزیت کوتاه ۲۰ دقیقه‌ای' : 'Quick Visit (20 min)'}', durationMinutes: 20, price: ${rtl ? 400000 : 40} },
  { id: 's-3', name: '${rtl ? 'جلسه جامع بررسی پروژه' : 'Full Project Review'}', durationMinutes: 90, price: ${rtl ? 1600000 : 160} },
];

export const timeSlots: string[] = ['09:00', '10:30', '12:00', '14:00', '15:30', '17:00'];

/** Deterministic pseudo-availability so the skeleton renders real disabled states. */
export function isSlotTaken(dayIndex: number, slotIndex: number): boolean {
  return (dayIndex * 7 + slotIndex * 3) % 5 === 0;
}
`,
    ),
    shellFile(
      'App.tsx',
      'src/App.tsx',
      `import { useMemo, useState } from 'react';
import { CalendarDays, Check, Moon, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/components/theme-provider';
import { isSlotTaken, services, timeSlots } from '@/domain/data';
import type { DaySlot } from '@/domain/types';

const WEEKDAYS: string[] = ['${rtl ? 'ش' : 'Sun'}', '${rtl ? 'ی' : 'Mon'}', '${rtl ? 'د' : 'Tue'}', '${rtl ? 'س' : 'Wed'}', '${rtl ? 'چ' : 'Thu'}', '${rtl ? 'پ' : 'Fri'}', '${rtl ? 'ج' : 'Sat'}'];

function buildDaySlots(): DaySlot[] {
  const months: string[] = ['${rtl ? 'ژانویه' : 'Jan'}', '${rtl ? 'فوریه' : 'Feb'}', '${rtl ? 'مارس' : 'Mar'}', '${rtl ? 'آوریل' : 'Apr'}', '${rtl ? 'مه' : 'May'}', '${rtl ? 'ژوئن' : 'Jun'}', '${rtl ? 'جولای' : 'Jul'}', '${rtl ? 'اوت' : 'Aug'}', '${rtl ? 'سپتامبر' : 'Sep'}', '${rtl ? 'اکتبر' : 'Oct'}', '${rtl ? 'نوامبر' : 'Nov'}', '${rtl ? 'دسامبر' : 'Dec'}'];
  const out: DaySlot[] = [];
  const now = new Date();

  for (let i = 1; i <= 14; i++) {
    const d = new Date(now.getTime() + i * 24 * 60 * 60 * 1000);

    out.push({
      key: d.toISOString().slice(0, 10),
      weekday: WEEKDAYS[d.getDay()],
      dayNumber: d.getDate(),
      month: months[d.getMonth()],
    });
  }

  return out;
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const days = useMemo(buildDaySlots, []);
  const [serviceId, setServiceId] = useState<string>(services[0].id);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [clientName, setClientName] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const service = services.find((s) => s.id === serviceId) ?? services[0];
  const selectedDayIndex = days.findIndex((d) => d.key === dayKey);

  const canContinue = dayKey !== null && slot !== null && clientName.trim().length >= 2;

  const confirmBooking = () => {
    setConfirmOpen(false);
    setDayKey(null);
    setSlot(null);
    setClientName('');
    toast.success('${rtl ? 'رزرو با موفقیت ثبت شد و پیامک تایید ارسال می‌شود.' : 'Booking confirmed. A confirmation message is on its way.'}');
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-bold">
          <CalendarDays className="h-4 w-4 text-primary" />
          ${title}
        </span>
        <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        <section>
          <h2 className="mb-3 text-sm font-semibold">${rtl ? '۱. انتخاب خدمت' : '1. Choose a Service'}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            {services.map((s) => (
              <Card
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => setServiceId(s.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    setServiceId(s.id);
                  }
                }}
                className={
                  'cursor-pointer transition-colors ' + (serviceId === s.id ? 'border-primary ring-1 ring-primary/40' : 'hover:border-primary/50')
                }
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm leading-6">{s.name}</CardTitle>
                  <CardDescription>
                    {s.durationMinutes} ${rtl ? 'دقیقه' : 'min'} · {s.price.toLocaleString('${locale}')} ${rtl ? 'تومان' : 'USD'}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold">${rtl ? '۲. انتخاب روز' : '2. Pick a Day'}</h2>
          <div className="flex gap-2 overflow-x-auto pb-2">
            {days.map((d) => (
              <button
                key={d.key}
                type="button"
                onClick={() => {
                  setDayKey(d.key);
                  setSlot(null);
                }}
                className={
                  'flex min-w-16 flex-col items-center rounded-xl border px-3 py-2 text-xs transition-colors ' +
                  (dayKey === d.key ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border hover:bg-accent')
                }
              >
                <span className="text-muted-foreground">{d.weekday}</span>
                <span className="mt-1 text-base font-bold tabular-nums" dir="ltr">{d.dayNumber}</span>
                <span className="text-muted-foreground">{d.month}</span>
              </button>
            ))}
          </div>
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold">${rtl ? '۳. انتخاب ساعت' : '3. Pick a Time'}</h2>
          {dayKey === null ? (
            <p className="text-xs text-muted-foreground">${rtl ? 'ابتدا یک روز انتخاب کنید.' : 'Select a day first.'}</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {timeSlots.map((t, idx) => {
                const taken = selectedDayIndex >= 0 && isSlotTaken(selectedDayIndex, idx);

                return (
                  <Button
                    key={t}
                    variant={slot === t ? 'default' : 'outline'}
                    disabled={taken}
                    onClick={() => setSlot(t)}
                    className="tabular-nums"
                    dir="ltr"
                  >
                    {t}
                  </Button>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold">${rtl ? '۴. مشخصات و تایید' : '4. Details & Confirm'}</h2>
          <Card>
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Input
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="${rtl ? 'نام و نام خانوادگی' : 'Your full name'}"
                className="sm:flex-1"
              />
              <Button disabled={!canContinue} onClick={() => setConfirmOpen(true)}>
                <Check className="me-1.5 h-4 w-4" />
                ${rtl ? 'ثبت رزرو' : 'Confirm Booking'}
              </Button>
            </CardContent>
          </Card>
        </section>
      </main>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen} title="${rtl ? 'تایید نهایی رزرو' : 'Confirm Your Booking'}">
        <div className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted-foreground">${rtl ? 'خدمت' : 'Service'}</span><span>{service.name}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">${rtl ? 'تاریخ' : 'Date'}</span><span dir="ltr">{dayKey ?? '—'}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">${rtl ? 'ساعت' : 'Time'}</span><span dir="ltr">{slot ?? '—'}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">${rtl ? 'هزینه' : 'Price'}</span><Badge variant="secondary">{service.price.toLocaleString('${locale}')} ${rtl ? 'تومان' : 'USD'}</Badge></div>
          <Button className="mt-3 w-full" onClick={confirmBooking}>${rtl ? 'ثبت نهایی' : 'Finalize'}</Button>
        </div>
      </Dialog>
    </div>
  );
}
`,
    ),
  ];
}

/* ------------------------------------------------------------------ */
/*  Content Platform (Blog / Magazine)                                  */
/* ------------------------------------------------------------------ */

export function buildContentPlatformFiles(o: DomainShellOptions): StarterTemplateFile[] {
  const { rtl, title } = o;
  const locale = rtl ? 'fa-IR' : 'en-US';

  return [
    shellFile(
      'types.ts',
      'src/domain/types.ts',
      `export interface Article {
  id: string;
  title: string;
  excerpt: string;
  body: string;
  author: string;
  tags: string[];
  publishedAt: string;
}
`,
    ),
    shellFile(
      'data.ts',
      'src/domain/data.ts',
      `import type { Article } from './types';

export const articles: Article[] = [
  {
    id: 'ar-1',
    title: '${rtl ? 'چرا معماری اطلاعات پایه هر محصول موفق است؟' : 'Why Information Architecture Is the Foundation of Great Products'}',
    excerpt: '${rtl ? 'ساختاردهی محتوا پیش از طراحی ظاهری اتفاق می‌افتد؛ جایی که بیشتر شکست‌ها ریشه دارند.' : 'Content structure happens before visual design; most product failures start here.'}',
    body: '${rtl ? 'معماری اطلاعات به ما می‌گوید هر محتوا کجا باشد، چگونه نام‌گذاری شود و کاربر چطور میان صفحات حرکت کند. وقتی این لایه سست باشد، بهترین طراحی بصری هم گیج‌کننده به نظر می‌رسد. سه اصل ساده: از هدف کاربر شروع کنید، سلسله‌مراتب را با فضای سفید بسازید، و نام‌ها را با زبان خود کاربران بنویسید.' : 'Information architecture decides where content lives, how it is named, and how users move between screens. When this layer is weak, even beautiful visuals feel confusing. Start from user goals, build hierarchy with whitespace, and name things in the users\u2019 own words.'}',
    author: '${rtl ? 'سارا محمدی' : 'Sara Mohammadi'}',
    tags: ['${rtl ? 'طراحی محصول' : 'Product Design'}', 'UX'],
    publishedAt: '2026-01-08',
  },
  {
    id: 'ar-2',
    title: '${rtl ? 'تایپوگرافی فارسی در رابط کاربری: پنج درس عملی' : 'Persian UI Typography: Five Practical Lessons'}',
    excerpt: '${rtl ? 'فاصله، نیم‌فاصله، وزن و خوانایی روی صفحه‌های کوچک — آنچه در عمل یاد گرفتیم.' : 'Spacing, ZWNJ, weight and legibility on small screens.'}',
    body: '${rtl ? 'متن فارسی به دلیل پیوستگی حروف به ارتفاع خط و فاصله‌گذاری دقیق‌تری نیاز دارد. استفاده نادرست از نیم‌فاصله می‌تواند خوانایی را نصف کند. برای بدنه متن ۱۶ تا ۱۸ نویسه و ارتفاع خط ۱.۸ نقطه شروع خوبی است.' : 'Persian text needs more forgiving line-height and letter spacing due to connected glyphs. Wrong ZWNJ usage halves legibility. Body copy at 16-18px with 1.8 line-height is a solid starting point.'}',
    author: '${rtl ? 'امیر رضایی' : 'Amir Rezaei'}',
    tags: ['${rtl ? 'تایپوگرافی' : 'Typography'}', '${rtl ? 'وب' : 'Web'}'],
    publishedAt: '2026-01-04',
  },
  {
    id: 'ar-3',
    title: '${rtl ? 'داده‌های نمونه را جدی بگیرید' : 'Take Your Sample Data Seriously'}',
    excerpt: '${rtl ? 'کیفیت داده نمونه، سرعت و جهت تصمیمات طراحی را تعیین می‌کند.' : 'Placeholder data quality shapes design decisions faster than anything else.'}',
    body: '${rtl ? 'اگر داده نمونه واقعی نباشد، طرح نهایی روی داده واقعی می‌شکند. طول متن‌ها، تعداد آیتم‌ها و حالت‌های خالی را از محیط واقعی وام بگیرید. این کار هزینه‌اش چند دقیقه است و از ریسک بازطراحی می‌کاهد.' : 'If placeholder data is unrealistic, the design breaks in production. Borrow real text lengths, item counts and empty states. It costs minutes and removes rework risk.'}',
    author: '${rtl ? 'نگار کاظمی' : 'Negar Kazemi'}',
    tags: ['${rtl ? 'فرآیند' : 'Process'}', 'UX'],
    publishedAt: '2025-12-28',
  },
];
`,
    ),
    shellFile(
      'App.tsx',
      'src/App.tsx',
      `import { useMemo, useState } from 'react';
import { ArrowLeft, Clock, Moon, Search, Sun } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/components/theme-provider';
import { articles } from '@/domain/data';
import type { Article } from '@/domain/types';

function readingMinutes(article: Article): number {
  const words = article.body.trim().split(/\\s+/).length;

  return Math.max(1, Math.round(words / 180));
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [openArticle, setOpenArticle] = useState<Article | null>(null);

  const allTags = useMemo(() => Array.from(new Set(articles.flatMap((a) => a.tags.filter(Boolean)))), []);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();

    return articles.filter((a) => {
      const matchesTag = activeTag === null || a.tags.includes(activeTag);
      const matchesQuery = q === '' || a.title.toLowerCase().includes(q) || a.excerpt.toLowerCase().includes(q);

      return matchesTag && matchesQuery;
    });
  }, [query, activeTag]);

  if (openArticle) {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <header className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
          <Button variant="outline" size="sm" onClick={() => setOpenArticle(null)}>
            <ArrowLeft className="me-1.5 h-4 w-4" />
            ${rtl ? 'بازگشت' : 'Back'}
          </Button>
          <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </header>
        <article className="mx-auto max-w-2xl px-4 pb-20">
          <h1 className="text-2xl font-extrabold leading-snug md:text-3xl">{openArticle.title}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span>{openArticle.author}</span>
            <span>·</span>
            <span dir="ltr">{openArticle.publishedAt}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {readingMinutes(openArticle)} ${rtl ? 'دقیقه مطالعه' : 'min read'}
            </span>
          </div>
          <p className="mt-6 whitespace-pre-line text-sm leading-8 md:text-base">{openArticle.body}</p>
          <div className="mt-8 flex gap-2">
            {openArticle.tags.filter(Boolean).map((tag) => (
              <Badge key={tag} variant="secondary">{tag}</Badge>
            ))}
          </div>
        </article>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4">
          <span className="text-sm font-bold">${title}</span>
          <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-8">
        <div className="mb-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-2.5 h-4 w-4 ltr:left-2.5 rtl:right-2.5 text-muted-foreground" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="${rtl ? 'جستجو در مقالات' : 'Search articles'}" className="ps-8" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={activeTag === null ? 'default' : 'outline'} onClick={() => setActiveTag(null)}>
              ${rtl ? 'همه' : 'All'}
            </Button>
            {allTags.map((tag) => (
              <Button key={tag} size="sm" variant={activeTag === tag ? 'default' : 'outline'} onClick={() => setActiveTag(tag)}>
                {tag}
              </Button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {visible.map((a) => (
            <Card key={a.id} role="button" tabIndex={0} onClick={() => setOpenArticle(a)} onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setOpenArticle(a);
              }
            }} className="cursor-pointer transition-colors hover:border-primary/50">
              <CardHeader>
                <CardTitle className="text-base leading-7">{a.title}</CardTitle>
                <CardDescription className="leading-6">{a.excerpt}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{a.author}</span>
                <span>·</span>
                <span dir="ltr">{a.publishedAt}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {readingMinutes(a).toLocaleString('${locale}')} ${rtl ? 'دقیقه' : 'min read'}
                </span>
                {a.tags.filter(Boolean).map((tag) => (
                  <Badge key={tag} variant="secondary" className="ms-auto">{tag}</Badge>
                ))}
              </CardContent>
            </Card>
          ))}
          {visible.length === 0 && (
            <p className="py-12 text-center text-sm text-muted-foreground">${rtl ? 'مقاله‌ای یافت نشد.' : 'No articles found.'}</p>
          )}
        </div>
      </main>
    </div>
  );
}
`,
    ),
  ];
}
