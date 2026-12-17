Two parallel test runners are organized by concern:

- `tests/` — Vitest suite split into four sub-folders with distinct environments:
  - `unit/` — pure logic and React component tests run in a Node environment; they import `~/lib/*` directly.
  - `integration/` — live acceptance tests that spin up real server routes (`~/routes/*`, `~/lib/services/*`) against a real Postgres database keyed by `CODEART_TEST_PG_URL`; each file is gated with `describe.skipIf(!PG_URL)` so it runs only when the env var is set.
  - `performance/` — benchmark-style `.bench.ts` files using `performance.now()` loops to compare data-structure implementations.
  - `e2e/` — a single Playwright spec under the Vitest project for quick smoke checks.

- `tests/setup*.ts` — three-layer setup: `setup-base.ts` provides environment-agnostic matchers (`toBeWithinRange`) and `vi.clearAllMocks` teardown; `setup-dom.ts` adds jsdom-only mocks (RTL cleanup, `localStorage`, `Worker`, `matchMedia`, `requestAnimationFrame`, `PerformanceObserver`, `web-vitals`) and is only loaded by the `dom` Vitest project; `setup.ts` re-exports both for backward compatibility.

- `e2e-tests/` — standalone Playwright suite (`00-health-check.e2e.ts` … `05-multi-turn.e2e.ts`) with shared helpers in `helpers/model-selection.ts` that select an OpenRouter free model via combobox or cookie injection before sending messages.

Dependency direction is one-way: tests import production source via `~/` aliases; integration/performance tests depend on `tests/setup-base.ts` and `tests/setup-dom.ts`; e2e tests depend only on `@playwright/test` and the running app. No cross-test imports exist between the four Vitest folders.