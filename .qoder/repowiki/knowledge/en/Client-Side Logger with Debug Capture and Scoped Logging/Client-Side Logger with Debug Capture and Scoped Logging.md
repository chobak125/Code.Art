---
kind: logging_system
name: Client-Side Logger with Debug Capture and Scoped Logging
category: logging_system
scope:
    - '**'
source_files:
    - app/utils/logger.ts
    - app/utils/debugLogger.ts
    - app/utils/logger.spec.ts
    - app/utils/debug-report.ts
    - app/utils/debug-environment.ts
    - server/index.mjs
---

## Overview

The logging system is a lightweight, in-repo implementation centered on `app/utils/logger.ts`, which provides a level-filtered console logger with optional scoped prefixes and an opt-in debug capture pipeline that records structured entries into in-memory circular buffers for later export.

There is no external logging framework (no Winston, Pino, Bunyan, etc.). The server-side process (`server/index.mjs`) uses bare `console.log` / `console.error` calls directly; the structured, leveled logging lives only in the client bundle.

## Key Files

- `app/utils/logger.ts` — core logger API: levels, scoping, level filtering, colored console output, and the `setDebugLogCapture` hook.
- `app/utils/debugLogger.ts` — `DebugLogger` class that captures console/error/fetch/user-action/terminal logs into `CircularBuffer`s, generates downloadable debug reports, and integrates with the log store via lazy import.
- `app/utils/logger.spec.ts` — unit tests covering level filtering, scoping, and edge cases.
- `app/utils/debug-environment.ts` — collects system/app/performance/state info merged into debug dumps.
- `app/utils/debug-report.ts` — types (`LogEntry`, `ErrorEntry`, `NetworkEntry`, `UserActionEntry`, `TerminalEntry`) and summary formatting used by the debug logger.
- `app/lib/stores/logs` — lazily imported log store whose entries are folded into debug dumps.
- `server/index.mjs` — server bootstrap using raw `console.*` (no structured logger).

## Architecture & Conventions

**Level model.** A single global `currentLevel` of type `DebugLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'none'` controls filtering. Levels are ordered `[trace, debug, info, warn, error, none]`; a message is dropped if its index is lower than the current level's index. Default is `VITE_LOG_LEVEL` when set, otherwise `'debug'` in dev and `'info'` in production.

**Global vs scoped loggers.** `logger` is the module-level singleton. `createScopedLogger(scope)` returns a new logger object that prepends the scope string to every message. Consumers create one per module, e.g. `createScopedLogger('FileTree')`, `createScopedLogger('api.errors')`, `createScopedLogger('billing.guard')`, `createScopedLogger('db.client')`, `createScopedLogger('create-summary')`. A pre-wired `renderLogger = createScopedLogger('Render')` exists for render-path logging.

**Output sink.** In the browser, messages go through `console.log` with `%c` CSS styles (colored background label + gray scope tag) produced via `chalk`. On the server side of the same file, it falls back to plain `console.log` with chalk-colored labels. There is no separate file/network sink.

**Debug capture pipeline.** `logWithDebugCapture` calls the real `log()` first, then invokes an optional `captureDebugLog` handler registered via `setDebugLogCapture`. `debugLogger.ts` registers itself as that handler, so every `logger.*` call is mirrored into the `DebugLogger` instance. This is the bridge between the simple logger and the structured capture subsystem.

**Structured capture.** When enabled, `DebugLogger` intercepts:
- `console.log` / `console.warn` / `console.error` → `captureLog(level, undefined, args)`.
- `window.onerror` and `unhandledrejection` → `captureError(...)` with stack, URL, line/column, userAgent.
- `window.fetch` → `captureNetworkRequest({ timestamp, method, url, status, duration, error })`.
- Terminal output → debounced `captureTerminalLog`.
- User actions → `captureUserAction(action, target, data)`.

All entries are stored in `CircularBuffer`s sized by `maxEntries` (default 1000). `generateDebugLog()` aggregates logs, errors, network requests, user actions, terminal logs, plus system/app/performance/state info, and produces a JSON blob downloadable via `downloadDebugLog()`.

**Lazy initialization.** `debugLogger.initialize()` is deferred via `setTimeout(..., 0)` after module load and only starts capturing if `enabled` is true. The log store is loaded lazily via dynamic `import('~/lib/stores/logs')` so the debug logger stays independent at startup.

**Production guard on levels.** `setLevel` silently ignores `trace`/`debug` when `import.meta.env.PROD` is set, preventing accidental high-volume logging in production builds.

## Conventions Observed

- Modules obtain a logger via `const logger = createScopedLogger('<module-name>')` rather than importing the global `logger` directly.
- Log messages are plain strings or objects; the logger concatenates multiple arguments into a single space-separated string before emitting.
- No structured fields (like `service`, `requestId`, `userId`) are attached by default — the `scope` string is the only contextual field carried through the capture pipeline.
- Errors are logged via `logger.error(msg, error)`; the `DebugLogger._formatMessage` path will stringify a single object argument into JSON, but arbitrary multi-arg error logging does not automatically attach stack traces beyond what the caller passes.
- Server-side code bypasses the logger entirely and uses `console.log` / `console.error` directly.
- The debug capture subsystem is disabled by default (`enabled: false`) and must be turned on via `enableDebugMode()` / `debugLogger.enableDebugMode()`.

## Rules Enforced by Code

- **Level filtering is enforced**: `log()` compares the message level against `currentLevel` using the fixed order array and drops anything below it (`app/utils/logger.ts`).
- **Trace/debug cannot be enabled in production**: `setLevel` returns early for `trace`/`debug` when `import.meta.env.PROD` is truthy (`app/utils/logger.ts`).
- **Scope is always included when provided**: scoped loggers pass the scope string into `logWithDebugCapture`, and the `DebugLogger.captureLog` entry stores it as the `scope` field (`app/utils/debugLogger.ts`).
- **Console interception is restored on stop**: `_restoreConsole`, `_restoreErrors`, and `_restoreNetwork` replace patched globals back to originals, and handlers are removed on `beforeunload` (`app/utils/debugLogger.ts`).
- **Circular reference safety**: `_jsonReplacer` tracks seen objects via `WeakSet` and replaces cycles with `[Circular]` (`app/utils/debugLogger.ts`).
- **Terminal logs are debounced**: `captureTerminalLog` queues entries and flushes them after `debounceTerminal` ms (`app/utils/debugLogger.ts`).
- **Max entries cap**: `updateConfig` validates `maxEntries` is a positive integer and resizes all internal buffers accordingly (`app/utils/debugLogger.ts`).
