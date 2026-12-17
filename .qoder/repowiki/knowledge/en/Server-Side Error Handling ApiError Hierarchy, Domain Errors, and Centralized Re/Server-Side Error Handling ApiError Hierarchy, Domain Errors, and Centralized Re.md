---
kind: error_handling
name: 'Server-Side Error Handling: ApiError Hierarchy, Domain Errors, and Centralized Response Wrapping'
category: error_handling
scope:
    - '**'
source_files:
    - app/lib/.server/api/errors.ts
    - app/lib/.server/api/read-body.ts
    - app/lib/.server/api/schemas.ts
    - app/lib/.server/api/errors.spec.ts
    - app/lib/.server/auth/users.ts
    - app/lib/.server/billing/credits.ts
    - app/lib/.server/persistence/chats-repo.ts
    - app/lib/.server/runtime/preview-auditor.ts
    - app/lib/runtime/action-runner.ts
    - app/lib/runtime/ripgrepClient.ts
---

## Overview

CodeArt's server-side error handling is built around a small hierarchy of `Error` subclasses plus a central response-wrapping utility. The pattern lives under `app/lib/.server/`, with the canonical API error types in `app/lib/.server/api/errors.ts` and domain-specific errors in feature modules (`auth`, `billing`, `persistence`, `runtime`). Route handlers catch thrown errors and funnel them through `toApiErrorResponse`, which normalizes them into a stable wire contract consumed by the React client.

## Core Types and Hierarchy

The base type is `ApiError` in `app/lib/.server/api/errors.ts`. It extends `Error` and adds `status`, `code`, `isRetryable`, and optional `provider`. Its constructor defaults are `status = 500`, `code = 'internal_error'`, and `isRetryable = this.status >= 500`. A `body` getter serializes the error into the `ApiErrorBody` interface:

```ts
export interface ApiErrorBody {
  error: true;
  message: string;
  statusCode: number;
  isRetryable: boolean;
  provider: string;
}
```

Subclasses extend this for well-known HTTP failures:
- `ValidationError` — 400 / `invalid_request`, carries an `issues: string[]` array (used by Zod schema validation in `schemas.ts`).
- `PayloadTooLargeError` — 413 / `payload_too_large`.
- `RequestTimeoutError` — 408 / `request_timeout`, marked retryable.
- `RequestAbortedError` — 499 / `client_closed_request`.

Domain-specific error classes live next to their subsystems and follow the same shape but do not inherit from `ApiError`:
- `AuthError` in `app/lib/.server/auth/users.ts` — fields `status`, `code`; default status 400, code `auth_error`. Used for invalid email/name/password, duplicate email (409), missing credentials (400), invalid credentials (401), disabled account (403).
- `BillingError` in `app/lib/.server/billing/credits.ts` — fields `status`, `code`; default status 402, code `billing_error`. Used for inactive accounts (403), insufficient credits (402), invalid amount/slug (400), user/plan not found (404), duplicate slug (409).
- `ChatRepoError` in `app/lib/.server/persistence/chats-repo.ts`.
- `PreviewAuditUnavailableError` in `app/lib/.server/runtime/preview-auditor.ts`.
- `ActionCommandError` and `RipgrepWorkerError` in `app/lib/runtime/`.

## Centralized Response Conversion

`toApiErrorResponse(error, fallbackProvider)` in `errors.ts` is the single exit point for route-level errors:

1. If `error instanceof ApiError`, it returns `Response.json({ ...error.body })` with that error's status.
2. If the error is an abort/cancel (`isAbortError`, which checks `code === 'client_closed_request'` or `name === 'AbortError'`), it returns 499 with `message: 'Request cancelled.'`.
3. Otherwise it logs `Unhandled route error` and returns 500 with `message: 'An unexpected error occurred'` and `isRetryable: true`.

This means any plain `throw new Error(...)` inside a route surfaces as a generic 500 — the comment in the file explicitly notes this was the original problem that motivated the `ApiError` class.

## Streaming Provider Error Sanitization

Because AI provider responses can embed request URLs containing API keys, `toSafeStreamErrorMessage(error)` and `toSafeTextStream(stream)` sanitize streaming failures before they reach the client. They:
- Match on known SDK error types (`InvalidToolInputError`, `NoSuchToolError`, `ToolChoiceViolationError` from the `ai` package) and return fixed, safe recovery hints.
- Classify messages via regex against a `streamErrorReasons` table (`unsupported`, `invalid-parameters`, `tool-call`, `timeout-or-abort`, `authentication`, `rate-limit`, `tls`, `network`, `unclassified`).
- Detect token limits (`isTokenLimitFailure`) and produce `toTokenLimitError(provider)`.
- Detect upstream shared-pool 429s via `responseBody.metadata.limit_source === 'upstream_provider_shared_pool'`.
- Never echo raw provider diagnostics; all sensitive content is dropped and only a generic hint is returned.

`toMissingCredentialError(provider, providerMessage?)` normalizes varied provider auth failures into a single 401 `missing_api_key` error.

## Route-Level Conventions

Route handlers in `app/routes/*.ts` consistently wrap their bodies in `try/catch` and call `toApiErrorResponse(error)` (or `toApiErrorResponse(error, providerName)` when a provider context is available). Examples include `api.enhancer.ts`, `api.auth.login.ts`, `api.auth.register.ts`, `api.billing.checkout.ts`, `api.chats.$id.ts`, `api.codex.chat.ts`, and many others. Some routes also use `.catch(() => [] as ...)`, `.catch(() => undefined)`, or `.catch(() => [])` on individual async calls to degrade gracefully rather than fail the whole request.

A few routes throw plain `new Error(...)` (e.g. `api.github-branches.ts`, `api.github-stats.ts`), which will be caught by the outer handler and converted to 500 via `toApiErrorResponse`.

## Client Contract

The `ApiErrorBody` interface is documented as a wire contract: `Chat.client.tsx` parses `statusCode`, `isRetryable`, `provider`, and `message` to choose alert types (authentication / rate_limit / quota / network). Adding a field is safe; renaming or removing one silently degrades every error alert in the UI to "Request Failed".

## Security Constraint

The `errors.ts` file documents a deliberate security rule: unknown errors must never echo their raw message because provider SDK errors can contain request URLs embedding credential data. Known `ApiError` instances carry vetted messages; everything else becomes a generic string. This is enforced by `toApiErrorResponse` and by `toSafeStreamErrorMessage`/`toSafeTextStream`, both of which strip provider diagnostics before returning anything to the client.

## Key Files

- `app/lib/.server/api/errors.ts` — `ApiError` hierarchy, `toApiErrorResponse`, `toSafeStreamErrorMessage`, `toSafeTextStream`, `toMissingCredentialError`, `toTokenLimitError`, `isTokenLimitFailure`, `isAbortError`.
- `app/lib/.server/api/read-body.ts` — throws `PayloadTooLargeError`, `RequestTimeoutError`, `RequestAbortedError`, `ValidationError` during body parsing.
- `app/lib/.server/api/schemas.ts` — throws `ValidationError` from Zod validation.
- `app/lib/.server/auth/users.ts` — `AuthError` and its usage across registration/authentication flows.
- `app/lib/.server/billing/credits.ts` — `BillingError` and transactional credit reservation/settlement.
- `app/lib/.server/persistence/chats-repo.ts` — `ChatRepoError`.
- `app/lib/.server/runtime/preview-auditor.ts` — `PreviewAuditUnavailableError`.
- `app/lib/runtime/action-runner.ts` — `ActionCommandError`.
- `app/lib/runtime/ripgrepClient.ts` — `RipgrepWorkerError`.
- `app/lib/.server/api/errors.spec.ts` — tests enforcing the sanitization contract (no secrets leaked, fixed messages for tool/input/token-limit/rate-limit cases).
- `app/routes/*.ts` — route handlers using `try/catch` + `toApiErrorResponse`.