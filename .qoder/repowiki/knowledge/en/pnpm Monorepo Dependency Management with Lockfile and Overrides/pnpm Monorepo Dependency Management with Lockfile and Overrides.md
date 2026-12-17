---
kind: dependency_management
name: pnpm Monorepo Dependency Management with Lockfile and Overrides
category: dependency_management
scope:
    - '**'
source_files:
    - package.json
    - pnpm-lock.yaml
    - .depcheckrc.json
    - docs/pyproject.toml
    - electron-builder.yml
    - .github/actions/setup-and-build/action.yaml
    - .github/workflows/ci.yaml
    - .github/workflows/electron.yml
---

## System / Approach

The repository is a TypeScript/JavaScript monorepo managed with **pnpm** as the sole Node.js package manager. The top-level `package.json` declares all runtime and dev dependencies, and a single `pnpm-lock.yaml` at the repo root pins every transitive dependency to an exact resolved version. A second, isolated Python dependency set lives under `docs/pyproject.toml` (Poetry) for the MkDocs documentation site.

There is no vendoring of JS sources — dependencies are installed into `node_modules` and shipped via `electron-builder` (`files: ["build/**/*", "package.json", "node_modules/**/*", ...]`).

## Key Files

- `package.json` — root manifest declaring `dependencies`, `devDependencies`, `scripts`, `engines.node >=22.12.0` / `engines.pnpm >=9.15.9`, and the `pnpm.overrides` + `pnpm.peerDependencyRules` blocks.
- `pnpm-lock.yaml` — canonical lockfile committed to the repo; used by CI to cache pnpm store keys (`hashFiles('**/pnpm-lock.yaml')`).
- `.depcheckrc.json` — configures `depcheck` to ignore `@types/*`, `eslint-*`, `prettier*`, `husky`, `rimraf`, `vitest`, `vite`, `typescript`, `wrangler`, `electron*`, plus `dist`, `build`, `node_modules`, `.git` dirs and test files.
- `docs/pyproject.toml` — Poetry manifest for the docs site (`mkdocs-material ^9.5.45`, `python ^3.10`) with its own `poetry.lock`.
- `electron-builder.yml` — bundles `node_modules/**/*` into the desktop app and sets `npmRebuild: false` so native modules are not rebuilt on install.
- `.github/actions/setup-and-build/action.yaml` and `.github/workflows/*.yml` — use `pnpm/action-setup@v4` / `@v3` and run `pnpm install` / `pnpm build` / `pnpm run test`.

## Architecture & Conventions

- **Single root manifest**: All application code lives in the top-level `package.json`; there are no per-package `package.json` files inside `app/`, `server/`, `electron/`, or `shared/`. This makes the repo effectively a flat pnpm workspace without explicit workspace entries.
- **Versioning style**: Runtime dependencies use caret ranges (e.g. `react-router ^8.4.0`, `zod ^4.6.5`, `framer-motion ^14.0.0`) while some pinned packages use exact versions (e.g. `ai 7.0.128`, `@webcontainer/api 1.6.5-internal.2`, `ollama-ai-provider-v2 4.0.1`). Dev dependencies similarly mix carets and exact versions.
- **pnpm overrides**: The `pnpm.overrides` block forces specific versions of shared sub-dependencies across the tree — notably `@typescript-eslint/utils ^8.0.0-alpha.30`, `bn.js` both `^4` and `^5` branches, `brace-expansion@^2`, `js-yaml@^4`, `minimatch@^9`, `picomatch@^2`, `postcss@^8`, `pbkdf2`, `sharp`, `tar`, `tar-fs`, `yaml@^2`. This is the primary mechanism for resolving peer/conflict issues rather than upgrading direct deps.
- **Peer dependency rules**: `pnpm.peerDependencyRules.allowedVersions` whitelists `@cloudflare/workers-types >=4.0.0` and `electron-builder-squirrel-windows >=26.0.0` so their peer warnings are suppressed.
- **Engine pinning**: `engines.node` and `engines.pnpm` enforce minimum versions; `packageManager: "pnpm@9.15.9"` pins the exact pnpm binary used locally.
- **Lockfile-driven CI**: GitHub Actions caches the pnpm store keyed on `pnpm-lock.yaml` and always runs `pnpm install` before building/testing, ensuring reproducible installs from the lockfile.
- **Python docs isolation**: The `docs/` directory uses Poetry (`pyproject.toml` + `poetry.lock`) independently of the Node toolchain; it is not part of the pnpm graph.
- **Depcheck hygiene**: `.depcheckrc.json` defines which packages are considered "allowed but unused" (tooling types, linters, formatters, bundlers, electron), preventing depcheck from flagging them as missing.

## Conventions & Constraints

- Dependencies are declared only in the root `package.json`; no nested manifests exist.
- The lockfile `pnpm-lock.yaml` is the source of truth for resolved versions and is committed to the repo.
- CI workflows use `pnpm/action-setup` and key pnpm store cache on `pnpm-lock.yaml`.
- Native module rebuilds are disabled for Electron packaging (`npmRebuild: false` in `electron-builder.yml`), meaning prebuilt binaries must be available.
- Shared third-party version conflicts are resolved centrally through `pnpm.overrides` rather than by adjusting direct dependency ranges.
- Peer dependency warnings are explicitly allowed via `pnpm.peerDependencyRules.allowedVersions` instead of being silenced globally.