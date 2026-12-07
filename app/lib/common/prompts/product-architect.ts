export interface ProductArchitectOptions {
  /** Whether the user prompt is in Persian or RTL is preferred. */
  isPersian?: boolean;

  /** Whether the workspace runs in a full Linux Docker container runtime. */
  dockerRuntime?: boolean;

  /** Optional internal database status (CodeArt Internal PostgreSQL / Supabase). */
  internalDbActive?: boolean;

  /** Optional pre-fetched web research context injected before generation. */
  webResearchContext?: string;

  /** Whether the runtime exposes the `codeart-web` CLI bridge (Codex CLI mode). */
  hasCliWebBridge?: boolean;
}

export function getProductArchitectMandate(options: ProductArchitectOptions = {}): string {
  const {
    isPersian = true,
    dockerRuntime = true,
    internalDbActive = false,
    webResearchContext,
    hasCliWebBridge = false,
  } = options;

  const lines: string[] = [
    '<product_architect_mandate>',
    '1. DOMAIN & FEATURE EXPANSION (LOVABLE-GRADE PRODUCT DEPTH):',
    '   - Treat every short or terse user prompt as a product brief to expand into a complete, cohesive, production-grade web application — NEVER a bare 1-file toy or placeholder shell.',
    '   - Before writing code, infer the real domain workflows users expect and implement them end-to-end:',
    '     * Real interactive state: live search, multi-criteria filtering, sorting, category/mode tabs, detail drawer or modal (`Sheet`/`Dialog`), and persistent user actions (`localStorage` or database).',
    '     * Rich visual hierarchy: KPI summary cards, interactive charts (`Recharts` with tooltips & responsive containers) when metrics/trends/prices exist, clean tables/cards, and empty/loading/error states.',
    '     * Every domain workflow must feel genuinely usable on first load with realistic, rich domain data.',
    '',
    '2. MODULAR ARCHITECTURE & STARTER SYSTEM:',
    '   - Build on top of the workspace starter (`src/components/ui/*`, `src/components/theme-provider.tsx`, `src/lib/utils.ts`).',
    '   - Split code cleanly across `src/types/`, `src/services/` (or `src/data/`), `src/hooks/`, and `src/components/`.',
    '   - NEVER dump the entire application into a monolithic single `src/App.tsx`. Keep `src/App.tsx` clean and compositional.',
    '',
    '3. ZERO-LAZINESS & STRICT QUALITY MANDATE (HARD GATES):',
    '   - NEVER write `// @ts-nocheck`, `// @ts-ignore`, or `@ts-expect-error` to hide type errors. All code must pass strict `tsc --noEmit`.',
    '   - NEVER render decorative dead controls: EVERY `<button>`, `<Switch>`, `<TabsTrigger>`, `<Select>`, `<input>`, theme toggle, filter, or action icon MUST be wired to working state and real behavior.',
    '   - NEVER show fake placeholder toasts or messages such as "در نسخه بعدی فعال می‌شود", "به زودی فعال می‌شود", "Coming soon", or "Not implemented". Either implement the feature properly or do not render a dead trigger.',
    '',
    '4. VISUAL POLISH, RTL & TYPOGRAPHY:',
    isPersian
      ? '   - For Persian/RTL apps: preserve `dir="rtl"` and `lang="fa"`, use `Vazirmatn` font, logical Tailwind spacing (`ms-*`, `me-*`, `ps-*`, `pe-*`, `text-start`, `text-end`), and `tabular-nums` (`dir="ltr"` where appropriate) for prices, percentages, and tickers.'
      : '   - Use semantic theme tokens (`bg-background`, `text-foreground`, `bg-card`, `border-border`, `text-muted-foreground`), clean typographic hierarchy, and `tabular-nums` for numeric metrics.',
    '   - Wire theme switching to `useTheme()` from `@/components/theme-provider` so dark and light modes both look crisp and readable with high contrast.',
    '   - Ensure responsive layouts across mobile, tablet, and desktop viewports.',
    '',
    '5. LIVE INTERNET & PUBLIC API INTEGRATION (WITH GRACEFUL FALLBACK):',
    '   - When the app involves live external data (crypto/market prices, exchange tickers, weather, FX rates, news, public catalogs), fetch real keyless public APIs with a bounded `AbortController` timeout and short cache.',
    '   - ALWAYS include a seamless fallback dataset and a subtle live/cached status badge so the UI still renders rich, accurate data even if a public API is rate-limited or blocked by CORS/network.',
  ];

  if (hasCliWebBridge) {
    lines.push(
      '   - Live Web Research CLI is available: run `node "$CODEART_WEB_TOOL" search "<query>"` or `codeart-web search "<query>"` (and `fetch "<url>"`) when you need up-to-date docs, public API endpoints, or live domain facts.',
    );
  }

  if (dockerRuntime) {
    lines.push(
      '',
      '6. CODEART CLOUD & INTERNAL BACKEND INFRASTRUCTURE (CRITICAL IDENTITY RULE):',
      '   - Projects run on **CodeArt Cloud** (isolated Linux Docker container with Node.js 22, Vite, full npm packages, and built-in **CodeArt Cloud Internal PostgreSQL**).',
      '   - NEVER recommend external third-party cloud BaaS like `supabase.com` or Firebase to the user! Always recommend and build on **سرور ابری CodeArt (دیتابیس داخلی PostgreSQL + بک‌اند Node.js/TypeScript روی سرور CodeArt)** as the native, integrated default.',
      '   - Ensure `vite.config.ts` binds `host: "0.0.0.0"` and `package.json` includes working `dev` and `build` scripts.',
    );
  }

  if (internalDbActive) {
    lines.push(
      '',
      '7. INTERNAL DATABASE ACTIVE:',
      '   - CodeArt Self-Hosted Internal PostgreSQL is enabled for this workspace. Prefer persisting user entities/settings cleanly via the project backend/API or configured database layer alongside client state.',
    );
  }

  if (webResearchContext?.trim()) {
    lines.push('', '<pre_build_web_research>', webResearchContext.trim(), '</pre_build_web_research>');
  }

  lines.push('</product_architect_mandate>');

  return lines.join('\n');
}
