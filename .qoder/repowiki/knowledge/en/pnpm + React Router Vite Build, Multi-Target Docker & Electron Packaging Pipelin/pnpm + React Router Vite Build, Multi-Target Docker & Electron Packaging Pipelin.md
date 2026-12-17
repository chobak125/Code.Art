---
kind: build_system
name: pnpm + React Router Vite Build, Multi-Target Docker & Electron Packaging Pipeline
category: build_system
scope:
    - '**'
source_files:
    - package.json
    - vite.config.ts
    - vitest.config.ts
    - tsconfig.json
    - react-router.config.ts
    - wrangler.jsonc
    - Dockerfile
    - docker-compose.production.yml
    - docker-compose.yaml
    - electron-builder.yml
    - vite-electron.config.ts
    - electron/main/vite.config.ts
    - electron/preload/vite.config.ts
    - .github/workflows/ci.yaml
    - .github/workflows/docker.yaml
    - .github/workflows/electron.yml
    - .github/workflows/quality.yaml
    - playwright.config.e2e.ts
    - .performance-budgets.json
    - scripts/check-performance-budgets.js
---

## What system/approach is used

The CodeArt monorepo is a single pnpm workspace (no `pnpm-workspace.yaml`; all packages live in the root) built around **React Router v8** with **Vite** as the bundler. The same source tree produces three distinct artifacts:

1. **Cloudflare Workers / Node server bundle** — `react-router build` driven by `vite.config.ts`, then served via `server/index.mjs` (`pnpm start`).
2. **Docker images** — multi-stage `Dockerfile` producing `codeart-production` and `development` targets.
3. **Electron desktop app** — separate Vite configs for main/preload/renderer plus `electron-builder` packaging.

CI lives under `.github/workflows/` and uses GitHub Actions; there is no Makefile or shell-based orchestrator beyond small helper scripts in `scripts/`.

## Key files and packages

| Concern | File(s) |
|---|---|
| Package manifest & scripts | `package.json` |
| App bundling | `vite.config.ts`, `react-router.config.ts` |
| Test runner | `vitest.config.ts` |
| E2E tests | `playwright.config.e2e.ts`, `playwright.config.preview.ts` |
| TypeScript | `tsconfig.json` |
| Cloudflare Worker config | `wrangler.jsonc` |
| Docker image | `Dockerfile`, `docker/sandbox/Dockerfile` |
| Compose stacks | `docker-compose.yaml`, `docker-compose.production.yml`, `docker-compose.ssl.yml` |
| Electron packaging | `electron-builder.yml`, `electron-update.yml`, `notarize.cjs` |
| Electron Vite configs | `vite-electron.config.ts`, `electron/main/vite.config.ts`, `electron/preload/vite.config.ts` |
| CI workflows | `.github/workflows/{ci,docker,electron,quality,performance,preview,security,pr-release-validation,test-workflows,update-stable}.yaml` |
| Lint/format | `eslint.config.mjs`, `.prettierrc`, `.husky/pre-commit` |
| Performance budgets | `.performance-budgets.json`, `.lighthouserc.json`, `scripts/check-performance-budgets.js`, `scripts/analyze-bundle.js` |

## Architecture and conventions

### Build entry points

- `pnpm run build` → `react-router build` (SSR + client). `pnpm run dev` runs `node pre-start.cjs && react-router dev --host ::`.
- `pnpm run start` → `node server/index.mjs`; `pnpm run dockerstart` is an alias that does the same inside containers.
- `pnpm run deploy` → `pnpm run build && wrangler deploy` (Cloudflare Workers).

### Bundling strategy (`vite.config.ts`)

- `target: 'esnext'`, `ssr.external: ['pg', 'pg-native', 'ws', 'node:path', 'path']` so native DB drivers are never bundled into the SSR bundle.
- `build.rollupOptions.output.manualChunks` splits vendor code into named chunks: `react-vendor`, `ai-vendor`, `ui-vendor`, `editor`, `terminal`.
- `optimizeDeps.include` explicitly pre-bundles ~70 heavy dependencies (React, Radix UI, Codemirror languages, Xterm, Shiki, Prettier plugins, etc.) to avoid first-load invalidation.
- `environments.client.build.manifest: true` is required because the Cloudflare plugin builds client/server in parallel.
- A custom `browserPolyfills()` plugin supplies `Buffer`/`process`/`global` shims only for the client environment (the SSR worker gets real builtins from `nodejs_compat` in `wrangler.jsonc`).
- `envPrefix` exposes `VITE_*`, `OPENAI_LIKE_API_BASE_URL`, `OLLAMA_API_BASE_URL`, `LMSTUDIO_API_BASE_URL`, `TOGETHER_API_BASE_URL` to the client.

### Test configuration (`vitest.config.ts`)

Two explicit projects are defined:

- **`node`** — pure logic tests (diffing, path handling, parsers, schema validation, security helpers, server-side API modules). No DOM constructed; asserting against `window` fails fast.
- **`dom`** — React rendering and anything touching `localStorage`, `window.history`, `indexedDB`, or the Worker API. Uses jsdom.

Assignment is by explicit glob list (`DOM_TESTS`) rather than sniffing imports, so adding a test never silently changes its environment. Benchmarks live under `tests/performance/**/*.bench.{ts,tsx}` and are matched by `NODE_PROJECT.benchmark.include`.

### Docker build (`Dockerfile`)

Multi-stage build with four stages:

1. `docker-cli` — base image providing the Docker CLI binary for hardened remote socket orchestration.
2. `build` — `node:22-bookworm-slim`, installs git, enables corepack/pnpm@9.15.9, copies `package.json` + lock, runs `pnpm fetch` then `pnpm install --offline --frozen-lockfile`, then `pnpm run build`.
3. `prod-deps` — `pnpm prune --prod --ignore-scripts` to keep only production deps.
4. `codeart-production` — final runtime image: installs curl, CA certs, headless Chromium, `@openai/codex` globally, copies built `/app/build`, `/app/server`, `/app/scripts`, and `node_modules`. Exposes port 5173, defines a `HEALTHCHECK` hitting `/api/health`, and starts via `pnpm run dockerstart`.

A `development` stage reuses `build` and runs `pnpm run dev --host`.

### Compose stack (`docker-compose.production.yml`)

Defines four services on isolated networks:

- `docker-socket-proxy` (tecnativa/docker-socket-proxy) — whitelists only `CONTAINERS`, `EXEC`, `IMAGES`, `INFO`, `NETWORKS`, `POST`, `DELETE`, `ALLOW_START/STOP/RESTARTS`, `EVENTS`, `PING`; blocks `SWARM`, `SERVICES`, `TASKS`, `NODES`, `SECRETS`, `CONFIGS`, `VOLUMES`, `BUILD`, `COMMIT`, `SYSTEM`, `AUTH`, `PLUGINS`.
- `postgres` — primary SaaS database on `codeart-internal` network.
- `project-db` — isolated Postgres for Phase 4 generated user apps, also reachable from `codeart-sandbox`.
- `app-prod` — the CodeArt server, depends on both databases and the socket proxy, mounts `data/workspaces`, `data/published`, `data/codex-homes`.
- `nginx` — edge reverse proxy templated via `deploy/nginx/codeart.conf`.

Networks are split into `codeart-internal` (internal: true), `codeart-edge` (bridge), and `codeart-sandbox` (ICC disabled).

### Electron packaging

- `electron-builder.yml` sets `appId: ai.codeart.desktop`, `productName: CodeArt`, outputs to `dist/`, packs `build/**/*`, `package.json`, `node_modules/**/*`, `icons/**`, `electron-update.yml`.
- Per-platform targets: macOS `dmg` (hardenedRuntime, entitlements from `assets/entitlements.mac.plist`), Windows `nsis`, Linux `AppImage` + `deb`.
- `publish.provider: generic` pointing at `https://updates.codeart.local/releases`.
- Scripts: `electron:build:main`, `electron:build:preload`, `electron:build:renderer` each use their own Vite config; `electron:build:mac/win/linux/dist` chain renderer + deps + `electron-builder`.

### CI pipeline

- `.github/workflows/ci.yaml` — on push to `main` and all PRs: checkout, shared `./.github/actions/setup-and-build` action, cache `.tsbuildinfo` + `node_modules/.cache`, run `typecheck`, `lint`, `test`, upload `coverage/` artifact.
- `.github/workflows/docker.yaml` — on push to `main`/`stable` and tags `v*`, `*.*.*`: builds multi-arch (`linux/amd64,linux/arm64`) `codeart-production` target, pushes to `ghcr.io/<repo>` with `latest`/`stable`/tag/short-sha tags, verifies manifest.
- `.github/workflows/electron.yml` — matrix over `ubuntu-latest`, `windows-latest`, `macos-latest` with Node 22; runs `electron:build:win/mac/linux`; publishes artifacts via `softprops/action-gh-release`.
- `.github/workflows/quality.yaml` — dedupe check, bundle size, `unimported`, `depcheck`, `sort-package-json`, es6-plato complexity report, axe-core accessibility audit, Lighthouse performance audit, PR size classification.

### Versioning & release flow

- Application version is pinned in `package.json` (`"version": "1.0.0"`) — not auto-incremented by any script observed.
- Docker image tags derive from Git refs/tags via `docker/metadata-action`.
- Electron releases are created from `workflow_dispatch` tag input or branch/tag push; draft status depends on trigger type.
- `electron-update.yml` drives the in-app updater endpoint.

### Conventions and constraints

- **Node/pnpm versions enforced**: `engines.node >= 22.12.0`, `engines.pnpm >= 9.15.9`, `packageManager: pnpm@9.15.9`.
- **Lockfile immutability in CI**: Docker build uses `pnpm install --offline --frozen-lockfile`.
- **TypeScript is type-check only**: `tsconfig.json` sets `noEmit: true`; Vite performs compilation.
- **Strict TS flags**: `strict`, `isolatedModules`, `verbatimModuleSyntax`, `forceConsistentCasingInFileNames`, `moduleResolution: Bundler`.
- **Test separation is explicit**: DOM vs node environments are declared by file list, not import sniffing; `vitest.config.ts` documents this design decision inline.
- **Performance budgets are checked**: `.performance-budgets.json` + `scripts/check-performance-budgets.js` + `scripts/analyze-bundle.js` invoked via `pnpm perf:check` / `perf:report`.
- **Husky pre-commit hook** installed via `pnpm prepare`.
- **Environment variable prefix convention**: client-facing vars must be prefixed with `VITE_` (or one of the other `envPrefix` entries); secrets are injected at runtime via `docker run -e` or compose env_file, never baked into images.