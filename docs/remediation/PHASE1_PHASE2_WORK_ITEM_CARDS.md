# Phase 1 and Phase 2 Source-Level Work-Item Cards

These cards satisfy the Phase 0 evidence prerequisite. They authorize regression-first work; they do not mark the underlying remediation complete.

## SEC-01 — MCP route authentication, isolation, and stdio restriction

- **Current code locations:** `app/routes/api.mcp-check.ts`; `app/routes/api.mcp-update-config.ts`; `app/lib/services/mcpService.ts`.
- **Observable acceptance criteria:** unauthenticated requests are rejected; configuration and spawned clients are scoped to authenticated tenant/project; one tenant cannot observe/update another; server-side `stdio` is disabled by default and can only use an explicit executable/argument policy.
- **Existing evidence:** both routes call the process-global `MCPService.getInstance()` without session/workspace resolution; update route accepts an asserted `MCPConfig`; service schema permits `stdio` commands.
- **Reproduced or unverified gap:** authentication and tenant isolation gaps are source-reproduced. Process cleanup and allowed-transport behavior need route/service tests.
- **Disposition:** targeted fix after tests.
- **Why a smaller change is insufficient:** route authentication alone leaves global configuration/process sharing; service-only scoping leaves unauthenticated mutation.
- **Regression protection:** route tests for 401/403, two-tenant isolation tests, process teardown test, transport allowlist tests, preservation tests for permitted HTTP/SSE servers.
- **Migration and rollback:** migrate in-memory singleton state to keyed instances or a scoped registry; preserve a disabled compatibility reader only if existing persisted config requires it. Rollback is revert to prior service version after stopping all spawned children; never reactivate unauthenticated routes.
- **Evidence required to close:** tests pass with two identities/projects, no cross-tenant tools/config/processes, stdio denied unless policy explicitly allows it, and cleanup verified.
- **2026-12-09 closure evidence:** routes require real PostgreSQL-backed sessions and project IDs; service instances are keyed by owner/project and chat uses the same scope; stdio is default-denied with exact command allowlisting and no cwd/env overrides. Disposable PostgreSQL route acceptance passed unauthenticated rejection, required scope, two-user/project isolation, empty permitted config, prohibited stdio, and scoped cleanup. **Status: DONE.**

## SEC-02 — Isolated publish install/build with minimal environment

- **Current code locations:** `app/lib/.server/deployments/publish-manager.ts:145-191,333-445`; `app/lib/.server/deployments/publish-manager.spec.ts`; `app/routes/api.deploy.publish.ts`.
- **Observable acceptance criteria:** install/build run in an isolated executor from an immutable snapshot; only explicit non-secret build environment is present; timeout/cancellation removes processes; host workspace and product secrets are inaccessible.
- **Existing evidence:** current `runBuildCommand` uses host `spawn(..., shell: true)` in the mutable workspace and passes `{ ...process.env, CI: 'true' }`; existing tests prove static publish, slug ownership, rollback, and unpublish only.
- **Reproduced or unverified gap:** unsafe host execution and environment inheritance are source-reproduced; supported framework matrix needs tests.
- **Disposition:** refactor existing publish path while preserving supported static publishing.
- **Why a smaller change is insufficient:** filtering a few variables still leaves host execution and mutable-source races; containerizing without explicit env still leaks policy/secrets.
- **Regression protection:** executor contract tests, secret-canary test, immutable-snapshot test, timeout/process cleanup test, existing publish/rollback tests.
- **Migration and rollback:** retain deployment record schema; introduce executor behind the existing publish function. Roll back to previous release artifacts, not to unsafe host execution.
- **Evidence required to close:** canary host secret and out-of-snapshot file are unreadable, build output is reproducible from snapshot, supported static build publishes, failure leaves prior release intact.
- **2026-12-09 closure evidence:** live `codeart-sandbox:latest` acceptance passed a real install/build, secret canaries, `.env` exclusion, static artifact allowlisting, forced timeout, forced container cleanup, failed subsequent build, and preservation of the previous live release. The acceptance exposed and fixed invalid Docker `--mount` syntax and a timeout/close race that left an orphan container. **Status: DONE.**

## SEC-03 — Remove default Codex sandbox/approval bypass

- **Current code locations:** `app/lib/.server/codex/server-codex.ts:595-608`; `app/lib/desktop/codex-protocol.ts:1-46`; `electron/main/utils/codex-bridge.ts:402-447,522-529`; `tests/unit/phase5-desktop-codex.spec.ts`.
- **Observable acceptance criteria:** build/discuss modes use an explicit shared permission policy; Windows is not an automatic bypass; dangerous bypass requires a separately authorized, audited development-only policy and is never the default.
- **Existing evidence:** server and desktop set bypass true on Windows or whenever `CODEART_CODEX_BYPASS_SANDBOX` is not exactly `false`; argument builder can emit `--dangerously-bypass-approvals-and-sandbox`; tests pin `approval_policy=never`.
- **Reproduced or unverified gap:** default bypass is source-reproduced on server and desktop. Exact safe Windows Codex capability needs adapter tests on supported versions.
- **Disposition:** targeted fix plus adapter parity tests.
- **Why a smaller change is insufficient:** changing only the CLI argument builder leaves callers requesting bypass; changing only one client breaks web/desktop parity.
- **Regression protection:** table-driven permission-policy tests for discuss/build and web/desktop/Windows/Linux; test that default args never contain dangerous bypass.
- **Migration and rollback:** config default changes from permissive to safe; deprecated bypass flag may be read only for an explicitly gated local-development mode. Rollback must not restore permissive production defaults.
- **Evidence required to close:** shared contract suite passes and live smoke execution can read/write only within intended workspace without host escape.
- **2026-12-09 acceptance evidence:** shared safe policy is consumed by server/web/desktop argument builders; Windows no longer enables bypass; parity tests pass. Live Windows Codex passed plan/edit/follow-up and a host-escape canary test; the outside canary was neither observed nor copied. Linux live smoke remains required before closing the cross-platform item. **Status: IN PROGRESS (Windows gate DONE; Linux gate OPEN).**

## SEC-04 — Preview and published-app origin isolation

- **Current code locations:** `app/routes/api.runtime.audit.ts`; runtime preview routes/gateway; `app/components/workbench/Preview.tsx`; `app/components/workbench/preview-window.ts`; `app/lib/.server/deployments/publish-manager.ts:87-105`.
- **Observable acceptance criteria:** untrusted preview/published code cannot receive CodeArt session cookies, call private same-origin APIs, or navigate/modify the parent application; product audit can authenticate without forwarding user cookies into app content.
- **Existing evidence:** preview audit builds a URL on `request.url` origin and forwards `Cookie` and `Authorization`; fallback publish URL is `${origin}/app/<slug>/`; iframes include `allow-same-origin` with scripts.
- **Reproduced or unverified gap:** same-origin/cookie forwarding risk is source-reproduced; exact gateway cookie and CSP behavior requires live browser tests.
- **Disposition:** test current boundary, then architecture change only where tests fail.
- **Why a smaller change is insufficient:** iframe sandbox flags do not protect top-level published routes or same-origin API access; removing cookies without an audit token may break authenticated preview routing.
- **Regression protection:** hostile preview fixture attempts cookie read, private API fetch, parent DOM access, top navigation, service worker registration, and storage access; legitimate preview/audit remains functional.
- **Migration and rollback:** move previews/published apps to dedicated origin/subdomain with scoped audit token; preserve URL redirects where safe. Rollback routes traffic to previous isolated release, never to same-origin unsafe fallback.
- **Evidence required to close:** hostile fixture cannot access product session/private API and browser tests pass on preview and published origins.
- **2026-12-09 acceptance evidence:** user credentials are stripped, preview Set-Cookie is suppressed, internal audit credentials are removed before proxying, iframe same-origin privilege is removed, and same-origin publish fallback is deleted. A live Chromium two-origin hostile fixture passed cookie, private API, parent DOM, top navigation, service worker, storage, audit-token, legitimate preview, and top-level published-origin checks. Production wildcard DNS/TLS deployment evidence remains required. **Status: IN PROGRESS (browser boundary gate DONE; production DNS/TLS gate OPEN).**

## VER-01 — Fail-closed browser verification states

- **Current code locations:** `app/lib/orchestrator/unified-build-pipeline.ts:131-237`; `app/lib/.server/runtime/preview-auditor.ts`; `app/routes/api.runtime.audit.ts`.
- **Observable acceptance criteria:** browser state is one of `passed`, `failed`, `unavailable`, or `not-required`; preview-required completion accepts only `passed`; non-OK/malformed/unreachable audit responses cannot become success.
- **Existing evidence:** `browserPassed` starts `true`; missing workspace/port, non-OK response, missing audit payload, and caught errors can leave it true. Headless failure can downgrade to an HTTP smoke pass.
- **Reproduced or unverified gap:** fail-open branches are source-reproduced.
- **Disposition:** targeted fix.
- **Why a smaller change is insufficient:** changing summary text does not alter completion semantics; setting one catch branch false leaves other unavailable branches open.
- **Regression protection:** exhaustive state-table tests for no port, timeout, network error, 401/500, malformed JSON, HTTP fallback, browser pass/fail, and preview-not-required.
- **Migration and rollback:** additive result-state field with temporary reader for legacy booleans; rollback can read the new state but must not map `unavailable` to passed.
- **Evidence required to close:** every branch has a deterministic state and preview-required agent completion is blocked unless browser state is passed.
- **2026-12-08 implementation evidence:** explicit states and fail-closed completion policy are integrated; malformed/non-OK/network/unavailable audits cannot pass; the old defect-preserving test was replaced with the target contract. Deterministic tests pass.
- **2026-12-09 closure evidence:** targeted state/contract suites, TypeScript, production build, and live isolated browser acceptance passed. Preview-required completion accepts only `passed`; unavailable, malformed, failed, or unreachable audit states remain non-success. **Status: DONE.**

## VER-03 — Criterion-specific, revision-aware completion evidence

- **Current code locations:** `app/lib/.server/llm/agent-loop.ts:40-101`; `app/lib/.server/llm/agent-loop.spec.ts:46-84,275-300`; `app/lib/common/agentLoop.ts` evidence collection.
- **Observable acceptance criteria:** every planned criterion names one or more valid server-observed evidence IDs that specifically prove that criterion after the latest relevant edit; unrelated, stale, unknown, duplicated, or globally copied evidence cannot complete the task.
- **Existing evidence:** completion validates criterion IDs but ignores model-supplied mappings, then assigns the entire `progress.evidence` list to every criterion. The property test explicitly expects this shared list.
- **Reproduced or unverified gap:** incorrect criterion-to-evidence mapping is source/test reproduced. Revision linkage and evidence semantics by tool type require test-first design.
- **Disposition:** targeted completion-contract change; preserve mandatory plan/run/test and server ownership of evidence.
- **Why a smaller change is insufficient:** changing output formatting leaves acceptance fail-open; trusting arbitrary model strings permits fabricated evidence; attaching a global list cannot prove individual criteria.
- **Regression protection:** replace the defect-preserving property test with table/property tests for two distinct criteria, unknown evidence, unrelated evidence, stale pre-edit evidence, duplicate mappings, missing criteria, and valid shared evidence only when one check legitimately proves multiple criteria.
- **Migration and rollback:** version the completion output contract if persisted consumers require it; read legacy completed records as historical results but require new mappings for new runs. Rollback may display new evidence but must not silently accept invalid new completions.
- **Evidence required to close:** criterion-level tests pass, each accepted evidence ID resolves to a successful server-observed result and current revision, and the final report exposes the mapping without fabricated IDs.
- **2026-12-09 closure evidence:** completion contract version 2 records server-observed evidence metadata and requires criterion-specific IDs with explicit evidence kinds. Unknown, duplicate, wrong-kind, stale pre-edit, missing, and invented evidence are rejected; valid current shared checks are accepted only through explicit mappings. Property/table tests and SDK-loop tests pass. **Status: DONE.**

## VER-02 — Functional, visual, responsive, accessibility, and RTL verification

- **Current code locations:** `app/lib/.server/runtime/preview-auditor.ts`; `app/lib/orchestrator/preview-quality.ts`; `app/lib/orchestrator/unified-build-pipeline.ts`; `app/routes/api.runtime.audit.ts`.
- **Observable acceptance criteria:** preview-required completion has structured functional, visual, responsive, accessibility, and RTL dimensions; a generic screenshot, HTTP response, or blank DOM cannot satisfy the gate; failures produce actionable repair diagnostics.
- **Disposition:** extend the existing auditor without introducing a second browser engine.
- **Regression protection:** pure dimension evaluator tests cover healthy output and independent failure of all five dimensions; live browser tests prove legitimate rendering and hostile-boundary behavior.
- **Migration and rollback:** additive `quality` report; legacy consumers continue reading `passed`/summary while new completion paths require the structured report. Rollback must retain fail-closed browser state.
- **2026-12-09 closure evidence:** the headless auditor now captures desktop/mobile screenshots, blank/runtime/network/dead-control defects, mobile overflow, broken images, unlabeled controls, missing alt text, duplicate IDs, document direction, and RTL primary-surface defects. All five dimensions are hard-gated and included in auto-repair diagnostics. Deterministic quality tests and live Chromium acceptance pass. **Status: DONE.**

## REPAIR-01 — Bounded automatic repair

- **Current code locations:** `app/lib/orchestrator/auto-heal-controller.ts`; `app/components/chat/Chat.client.tsx`; frozen corpus thresholds.
- **Observable acceptance criteria:** automatic repair never exceeds the frozen budget, repeated identical failures stop early, and unavailable verification cannot trigger a success claim.
- **2026-12-09 closure evidence:** default repair budget is aligned to the frozen maximum of two attempts; attempt two escalates, max-attempt and duplicate-loop states stop, and structured quality diagnostics feed the existing silent repair path. Controller tests pass. **Status: DONE.**

## CTX-01 — Separate authoritative metadata from reduced locked-file payload

- **Current code locations:** `app/lib/common/chatRequestFiles.ts`; `app/lib/common/chatRequestFiles.spec.ts`; `app/components/chat/Chat.client.tsx:443-454`; chat request schema and server routing/classification consumers.
- **Observable acceptance criteria:** native-agent requests continue omitting unlocked file contents while separately sending authoritative project existence/path/framework metadata; starter/classification decisions never infer an empty project from the lock-only map.
- **Existing evidence:** `getChatRequestFiles(..., true)` returns only locked entries; existing test confirms unlocked `public.ts` is absent; this object is assigned to request `files`.
- **Reproduced or unverified gap:** loss of authoritative metadata is source/test reproduced; exact downstream misclassification branches need focused tests.
- **Disposition:** targeted fix; preserve optimization.
- **Why a smaller change is insufficient:** re-sending all file contents defeats context optimization; changing a classifier heuristic leaves other consumers exposed.
- **Regression protection:** request-shape tests with zero locks and existing files, starter-seeding test, framework/path metadata test, lock-content omission test.
- **Migration and rollback:** add optional versioned metadata field; old servers can ignore it while clients roll forward. Rollback removes the field without changing workspace files.
- **Evidence required to close:** existing unlocked workspace is recognized correctly, locked paths remain protected, and payload size remains bounded without full contents.
- **2026-12-08 closure evidence:** versioned `projectContext` metadata now carries authoritative existence, safe paths, manifests, framework hints, and file count separately from the lock-only `files` map. API routing and the agent system prompt consume this metadata; unlocked contents remain omitted. Schema, request-shape, secret exclusion, fallback compatibility, and classifier-count tests pass. **Status: DONE.**

## PLAN-01 — Workspace-aware read-only Plan

- **Current code locations:** `app/routes/api.plan.ts`; `app/lib/orchestrator/plan-protocol.ts`; workspace auth/runtime read APIs; no dedicated plan route tests currently found.
- **Observable acceptance criteria:** for an existing project, Plan authenticates workspace ownership, lists/searches/reads only relevant files within bounded budgets, cites real files/contracts, and cannot edit or run mutating commands.
- **Existing evidence:** plan schema has no workspace identity/context; generated prompt explicitly says “Do NOT ... inspect local workspace files.” Codex quick completion uses a scratch path rather than the project workspace.
- **Reproduced or unverified gap:** inability to inspect workspace is source-reproduced.
- **Disposition:** targeted fix to existing plan pipeline.
- **Why a smaller change is insufficient:** dumping file contents into the prompt is unbounded and leaks irrelevant/locked data; prompt wording alone cannot provide read access.
- **Regression protection:** authenticated route tests, read-only tool allowlist test, relevant-file budget test, ownership denial test, zero-mutation filesystem snapshot test, plan grounding assertions.
- **Migration and rollback:** optional workspace identifier/context version; retain prompt-only behavior for true greenfield requests. Rollback disables workspace inspection without changing projects.
- **Evidence required to close:** QEV-PLAN-01 produces a grounded plan with real files and zero workspace mutations.
- **2026-12-08 closure evidence:** Plan now authenticates the workspace owner, loads a bounded server-side snapshot from the owner-scoped workspace, excludes secrets/binaries/locked files, selects manifests and request-relevant files under fixed budgets, and supplies only read-only context to the existing plan pipeline. Filesystem tests prove tenant path isolation and zero mutation. Live Codex product-path `QEV-PLAN-01` cited real route/model/test files and preserved byte content and mtimes. **Status: DONE.**

## QUAL-01 — Real behavior/output evaluation instead of prompt claims

- **Current code locations:** `app/lib/.server/llm/benchmark-parity.spec.ts`; `app/lib/.server/llm/hybrid-model-router.ts`; `app/lib/orchestrator/plan-protocol.ts`; `e2e-tests/**`; `docs/remediation/QUALITY_EVALUATION_SET.json`.
- **Observable acceptance criteria:** quality decisions use fixed product-path scenarios and captured artifacts; deterministic contracts and live output scores remain separate; router/prompt changes are accepted only when they improve fixed/held-out outcomes without violating hard gates.
- **Existing evidence:** benchmark tests assert prompt strings; several E2E tests accept generic body text or user-message echoes; no previous fixed corpus/threshold was present.
- **Reproduced or unverified gap:** false-quality measurement risk is source-reproduced. Actual model/provider quality remains unmeasured.
- **Disposition:** preserve useful routing pieces; test first and apply measured fixes only.
- **Why a smaller change is insufficient:** adding more prompt-string tests cannot establish functional or visual quality; one screenshot cannot establish workflow correctness.
- **Regression protection:** frozen corpus, held-out scenarios, scorer schema, artifact completeness validator, hard-gate checks, provider comparison with identical scenarios.
- **Migration and rollback:** evaluation assets are additive; version corpus changes and never rewrite results from prior versions. Router/prompt rollback uses the last version with better fixed and held-out evidence.
- **Evidence required to close:** at least one API provider and Codex product path complete the corpus with usage/latency/repair evidence and meet frozen thresholds; failures remain visible.
- **2026-12-08 Phase 2 evidence:** added an opt-in live Codex product-path acceptance runner. `QEV-PLAN-01` and `QEV-EDIT-01` plus a follow-up turn passed against disposable real workspaces; the first edit attempt correctly failed and exposed the Windows command-policy defect instead of being counted as success. After replacing `approval_policy=never` with Codex's official automatic-review mode under the workspace sandbox, the live run passed 2/2 in 100.35s. Full 12-scenario corpus/provider comparison remains required; **Status: IN PROGRESS.**