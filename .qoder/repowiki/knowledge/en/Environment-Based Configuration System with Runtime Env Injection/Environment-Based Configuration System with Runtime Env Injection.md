---
kind: configuration_system
name: Environment-Based Configuration System with Runtime Env Injection
category: configuration_system
scope:
    - '**'
source_files:
    - app/.env.example
    - .env.production
    - app/config/platform.ts
    - app/lib/.server/db/client.ts
    - app/lib/.server/runtime/workspace-paths.ts
    - app/lib/cloudflare-context.ts
    - load-context.ts
    - wrangler.jsonc
    - docker-compose.production.yml
    - electron-builder.yml
---

## Overview

CodeArt uses a **pure environment-variable configuration system** — there is no `.env` parser library, no YAML/JSON config files consumed at runtime, and no feature-flag service. All runtime behavior (AI providers, database URLs, billing mode, Docker sandbox limits, preview domains, MCP allowlists) is driven by `process.env`, optionally overridable via an injected `RuntimeEnv` object for tests and Cloudflare Workers.

The system is layered across three surfaces:
1. **`.env*` files** — developer and production templates (`app/.env.example`, `.env.production`).
2. **Docker / Compose** — `docker-compose.production.yml` maps env vars into the app container and injects defaults.
3. **TypeScript runtime resolution** — `resolveEnvVar` / `resolveRuntimeEnvVar` helpers that read from an optional `env` map first, then fall back to `process.env`.

## Key Files

- `app/.env.example` — master template of every supported env var (API keys, VITE_* integrations, CODEART_* server settings, PostgreSQL, billing, Docker sandbox quotas).
- `.env.production` — production-ready skeleton; renamed to `.env` once filled in.
- `app/config/platform.ts` — compile-time `PLATFORM_CONFIG` constant exposing `name`, `desktopAppId`, `userAgent`, and per-feature toggles (`externalCloudConnectors`, `externalDeployments`, `remoteUpdateCheck`) plus `isConnectorEnabledInPlatform()` and `disabledCloudRouteResponse()`.
- `app/lib/.server/db/client.ts` — defines `RuntimeEnv = Record<string, string | undefined>` and exports `resolveEnvVar(key, env?)`, `getDatabaseUrl(env)`, `isDatabaseConfigured(env)`, `getDbBackend(env)`, `ensureDatabaseReady(env)`.
- `app/lib/.server/runtime/workspace-paths.ts` — exports `resolveRuntimeEnvVar(key, env?)` used by the Docker orchestrator and publish executor.
- `app/lib/cloudflare-context.ts` — `BoltRouterContext` subclass of React Router's `RouterContextProvider` carrying `cloudflare?: BoltCloudflare { env: Env, ctx? }` so routes can read `context.cloudflare.env` uniformly across Node.js, Electron, and Workers.
- `load-context.ts` — augments `react-router.RouterContextProvider` with `cloudflare?: BoltCloudflare`.
- `wrangler.jsonc` — Cloudflare Workers build config (`main: ./workers/app.ts`, `compatibility_date`, `nodejs_compat` flag).
- `docker-compose.production.yml` — `env_file` loading order (`.env.local` then `.env.production`) plus explicit `environment:` block with `${VAR:-default}` fallbacks for every CODEART_* setting.
- `electron-builder.yml` — desktop packaging metadata (`appId`, `productName`, platform targets, `publish.url`).

## Architecture & Conventions

### Two-tier env resolution
All server-side code reads configuration through `resolveEnvVar(key, env)` or `resolveRuntimeEnvVar(key, env)`, both implemented as `env?.[key] ?? process.env[key]`. This means:
- In normal Node.js runs, `env` is `undefined` and values come straight from `process.env`.
- In tests and Cloudflare Workers, callers pass an explicit `RuntimeEnv` map, allowing test fixtures to override secrets without touching `process.env`.

### Naming conventions
- **Server-only settings** use the `CODEART_` prefix (e.g. `CODEART_BILLING_MODE`, `CODEART_SANDBOX_IMAGE`, `CODEART_WORKSPACES_DIR`, `CODEART_PREVIEW_AUDIT_SECRET`, `CODEART_MCP_STDIO_ALLOWLIST`).
- **Client-facing / Vite-injected settings** use the `VITE_` prefix (e.g. `VITE_GITHUB_ACCESS_TOKEN`, `VITE_SUPABASE_URL`, `VITE_LOG_LEVEL`). These are compiled into the client bundle by Vite.
- **Third-party provider keys** use provider-specific names (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, etc.).
- **Base URL overrides** follow `<PROVIDER>_BASE_URL` (e.g. `OLLAMA_API_BASE_URL`, `OPENAI_LIKE_API_BASE_URL`, `TOGETHER_API_BASE_URL`, `HYPERBOLIC_API_BASE_URL`, `LMSTUDIO_API_BASE_URL`).
- **Session/crypto secrets** accept aliases: `SESSION_SECRET` is preferred, with `CODEART_SESSION_SECRET` as a fallback (see `app/lib/.server/auth/session.ts`).

### Feature flags are compile-time constants
Feature toggles live in `app/config/platform.ts` as a frozen `PLATFORM_CONFIG.features` object. There is no runtime toggle mechanism — enabling/disabling external cloud connectors (GitHub/GitLab/Vercel/Netlify/Supabase/BrowserUseCloud) and deployments is done by editing this file. The helper `isConnectorEnabledInPlatform(connector)` centralizes the check, and `disabledCloudRouteResponse(serviceName)` returns a 403 JSON error when a connector is disabled.

### Database configuration is fail-closed
`getDatabaseUrl(env)` returns `undefined` if `DATABASE_URL` is missing, empty, or still contains the placeholder substring `your_`. `getDbBackend(env)` throws `'DATABASE_URL پیکربندی نشده است.'` when no DSN is available. `isDatabaseConfigured(env)` reports whether a backend exists (including a testing override). Production readiness is therefore fail-closed: without `DATABASE_URL`, the DB layer refuses to start.

### Admin bootstrap
On first startup, `seedBootstrapAdmin(db, env)` reads `CODEART_ADMIN_EMAIL`, `CODEART_ADMIN_PASSWORD`, `CODEART_ADMIN_NAME` and creates/ensures an admin user if none exists. It skips creation if any required value is missing or the password is shorter than 6 characters.

### Docker / Compose defaults
`docker-compose.production.yml` provides sensible defaults via `${VAR:-default}` syntax for every CODEART_* variable, so the stack boots out-of-the-box while still honoring externally supplied values. It also loads `.env.local` and `.env.production` via `env_file` (both marked `required: false`).

### Cloudflare Workers context
`BoltRouterContext` carries a `cloudflare.env` binding so route loaders can access Worker KV/secrets/env uniformly. `load-context.ts` augments the RR8 type so `context.cloudflare` is typed.

## Conventions & Constraints

- **Read env through helpers only.** Server code should call `resolveEnvVar` / `resolveRuntimeEnvVar` rather than reading `process.env` directly, so tests can inject a `RuntimeEnv` map. Direct `process.env` reads exist in a few legacy spots (e.g. `password.ts`, `server-keys.ts`, `unified-web-research.ts`, `workspace-paths.ts`), but the documented path is via the helpers.
- **Placeholders must be replaced before production.** `getDatabaseUrl` treats any value containing `your_` as unconfigured, so leaving example placeholders in `.env.production` will cause a startup failure.
- **Secrets support aliasing.** `SESSION_SECRET` is the canonical name; `CODEART_SESSION_SECRET` is accepted as a fallback. Similarly, `CODEART_ENCRYPTION_KEY` falls back to `SESSION_SECRET` in `server-keys.ts`.
- **Billing mode is a strict enum.** `CODEART_BILLING_MODE` accepts `credits` (default, web) or `open` (legacy/self-hosted dev); it is trimmed and lowercased before comparison in `platform-policy.ts`.
- **Desktop BYOK is opt-out.** `CODEART_ALLOW_DESKTOP_BYOK` and `CODEART_ALLOW_WEB_BYOK` default to enabled unless explicitly set to `false`.
- **MCP stdio is disabled by default.** `CODEART_MCP_STDIO_ALLOWLIST` must list exact executable names; cwd/env overrides remain forbidden.
- **Preview audit secret is required in production.** `CODEART_PREVIEW_AUDIT_SECRET` must be a long random value and must not be exposed to project containers.
- **Publish domain is required in production.** `CODEART_PUBLISH_DOMAIN` must be set so published apps are served from isolated subdomains.
- **Workspace paths are sanitized.** `sanitizeIdSegment` strips non-alphanumeric chars and truncates to 72 chars; `resolveSafeWorkspacePath` blocks path traversal and symlink escapes, throwing errors with Persian messages when violated.
- **Platform features are immutable at runtime.** `PLATFORM_CONFIG` is declared `as const`; toggling requires a code change, not an env var.