# CodeArt Remediation Roadmap and Execution Ledger

> **Authoritative project reference.** Update this file at the end of every remediation work session. Future work must start from **Current checkpoint** and **Next executable work** below, not from chat memory.

## Document control

| Field | Value |
|---|---|
| Last updated | 2026-12-08 16:59 +03:30 |
| Repository | `D:\1405\Mos\Code.Art` |
| Baseline branch | `main` |
| Baseline commit | `7437e60f6e121f8eadbef86b89072d031782b378` |
| Current phase | Phase 1 — minimum containment and trustworthy results |
| Implementation status | Phase 0 complete; Phase 1 implementation has not started |
| Product priority | High-quality request-to-working-product behavior before commercial checkout work |

## Product target

CodeArt is a self-hosted, public, commercial application-building platform. Users use the web application or the CodeArt desktop application with the same account, projects, permissions, usage policy, and product behavior. They can build and iteratively improve applications, download source, connect personal Git, and publish supported applications under a CodeArt-managed subdomain.

API providers and Codex are engine connections behind one CodeArt product contract. They may use different transports, but they must not have different definitions of planning, permission, tool execution, verification, completion, reporting, or billing.

The quality target is behavior and output quality comparable to the agreed reference scenarios, not a claim that CodeArt copies Lovable internals or will produce identical output for every prompt.

## Non-negotiable delivery rules

1. **Do not rewrite working behavior without an evidenced gap.**
2. For every work item, choose one disposition: **preserve**, **targeted fix**, **refactor while preserving behavior**, **replace with evidence**, or **test before deciding**.
3. Existing code is not proof that a capability works; an existing test is not proof that it tests the correct product requirement.
4. Untested or skipped work is not complete. `skipped`, `unavailable`, and `inconclusive` are not `passed`.
5. Preserve user-owned changes and secrets. Never copy secrets into logs, documentation, prompts, sandboxes, or published artifacts.
6. Prefer the smallest change that closes the verified gap. Architecture aesthetics alone do not justify replacement.
7. Add regression coverage before changing behavior that is known to work.
8. Provider, web/desktop, and runtime differences may remain only behind explicit adapters; product policy must remain shared.
9. No hidden fallback may change the usage source, weaken permissions, publish the workspace, or declare success.
10. “Complete” means all agreed scope items have implementation, tests, migration/rollback where applicable, documentation, and acceptance evidence. It does not mean a promise of zero future defects.

## Required work-item card

No implementation item may start without recording:

```text
ID and capability
Current code locations
Observable acceptance criteria
Existing evidence: code / tests / live execution
Reproduced or unverified gap
Disposition: preserve / targeted fix / refactor / replace / test first
Why a smaller change is insufficient
Regression protection
Migration and rollback
Evidence required to close
```

## User-request behavior contract

| User situation | Required behavior |
|---|---|
| Question or idea discussion | Explain or analyze without changing project files. |
| Clear build request | Act using reasonable low-risk decisions; do not force a generic questionnaire. |
| Material ambiguity | Ask a short question only when the answer meaningfully changes the product. |
| Plan request | Inspect relevant project context read-only and produce an implementation plan without editing. |
| New project | Derive product structure, workflows, and visual direction from the actual request, not a canned domain template. |
| Existing project | Inspect relevant code, preserve existing contracts and healthy behavior, and constrain change scope. |
| Small edit | Make a surgical change; do not redesign or add unrelated features. |
| Bug report | Reproduce where practical, diagnose, fix, and verify again. |
| Visual reference | Translate the reference into testable design decisions and compare the rendered result. |
| External dependency | State the required connection or secret; do not present mocks as completed integration. |
| Follow-up turn | Retain accepted requirements, constraints, and decisions without reintroducing rejected scope. |
| Completion | Report what was implemented and verified, and explicitly identify blocked or unavailable checks. |

Technical defaults such as secure configuration, loading/error/empty states, validation, accessibility, responsiveness, and language direction are allowed. Unrequested dashboards, authentication, payments, admin panels, fixed themes, or domain features are not allowed defaults.

## Baseline evidence captured

Captured on 2026-12-08 against baseline commit `7437e60f6e121f8eadbef86b89072d031782b378`.

Detailed evidence, rerun classification, skip inventory, and the behavior-gap matrix are in [`docs/remediation/PHASE0_EVIDENCE.md`](./remediation/PHASE0_EVIDENCE.md). The frozen live-output corpus and thresholds are in [`docs/remediation/QUALITY_EVALUATION_SET.json`](./remediation/QUALITY_EVALUATION_SET.json). Source-level cards are in [`docs/remediation/PHASE1_PHASE2_WORK_ITEM_CARDS.md`](./remediation/PHASE1_PHASE2_WORK_ITEM_CARDS.md).

| Check | Result | Scope / note |
|---|---|---|
| Git working tree before documentation edit | Clean | `git status --porcelain=v1` returned no entries. |
| TypeScript | Passed, exit `0` | `pnpm exec tsc --noEmit --incremental false --pretty false` |
| Targeted preservation tests | Passed: 5 files, 70 tests | Agent loop, server agent completion, discovery, shared project tools, project MCP runtime. |
| Phase 0 gap characterization | Passed: 1 file, 4 tests | Reproduces `CTX-01`, `PLAN-01`, `VER-01`, and `VER-03`; defect-preserving tests must be replaced during remediation. |
| Full unit/integration suite | Failed, exit `1` | 132 files: 125 passed, 4 failed, 3 skipped. 949 tests: 937 passed, 7 failed, 5 skipped. Two performance failures reproduced; five failures passed in isolation and remain load-sensitive. |
| Production build | Passed, exit `0` | React Router production build completed in approximately 7.01s. |
| Docker live sandbox | Passed: 1 file, 1 test | Explicitly enabled with `CODEART_TEST_DOCKER_LIVE=1`; 17.08s total. |
| PostgreSQL/project DB live suites | Blocked, not passed | `CODEART_TEST_PG_URL` was unavailable; 4 required tests across 2 suites remain unexecuted. |
| Playwright inventory | 30 tests in 7 files discovered | Inventory only; no E2E execution is claimed. |
| Live model/provider comparison | Blocked, not passed | Fixed corpus coverage is 0/12. No authenticated disposable CodeArt product/provider fixture with usage capture was available. |
| Codex connectivity | Inspected only | Installation/login connectivity was checked separately; it is not product-path quality evidence. |

Post-artifact validation on the same date passed TypeScript, 18 targeted/characterization tests, the production build in 4.05s, and Docker live 1/1 in 15.62s. The final full suite remained non-green with the same seven failure classes and five skips: 133 files / 953 tests after adding the four Phase 0 tests; 126 files and 941 tests passed, 4 files and 7 tests failed, 3 files and 5 tests skipped.

Targeted test command:

```powershell
pnpm exec vitest --run app/lib/common/agentLoop.spec.ts app/lib/.server/llm/agent-loop.spec.ts app/lib/orchestrator/smart-discovery.spec.ts app/lib/runtime/projectMcp.shared.spec.ts app/lib/runtime/projectMcp.spec.ts
```

## Existing foundations: initial disposition

These are preservation decisions based on code review plus the targeted baseline tests above. They are not blanket certification of every integration path.

| Foundation | Initial disposition | Evidence / remaining validation |
|---|---|---|
| Agent plan/run/test/complete gates | **Preserve core; targeted fixes only** | Tests cover mandatory plan, post-edit run/test freshness, pending tools, blocked state, and step limits. Criterion-specific evidence remains missing. |
| Revision-aware project edits | **Preserve and validate across executors** | Shared schemas require revisions for targeted line edits; runtime tests pass. Cross-executor stale-write behavior still needs parity tests. |
| Dynamic discovery path | **Preserve; evaluate decision quality** | Basic normalization and skip behavior tests pass. Real prompt behavior is not yet proven. |
| Docker resource hardening | **Preserve; close bypasses and network gaps** | CPU/memory/PID limits, non-root, capability drop, and no-new-privileges exist. Host gateway, egress, secret flow, and all execution paths still require validation. |
| Project-generation protection for delayed tool results | **Preserve; add regression scenarios** | Code review shows abort/generation checks. Live cross-project race tests are still pending. |
| Locked-file/context optimization | **Preserve optimization; fix metadata misuse** | Sending only locked paths for native-agent requests is intentional. Project classification must not use that reduced payload as authoritative project metadata. |

## Audit findings and tracked work items

Status legend: `PENDING`, `IN PROGRESS`, `BASELINE VERIFIED`, `BLOCKED`, `DONE`.

| ID | Finding / required outcome | Initial disposition | Phase | Status |
|---|---|---|---|---|
| SEC-01 | Authenticate MCP configuration routes; isolate configuration and processes per tenant/project; restrict `stdio` execution. | Targeted fix after route/service tests | 1 | PENDING |
| SEC-02 | Run publish install/build in an isolated executor with a minimal explicit environment. | Refactor existing publish path; preserve supported publishing behavior | 1/6 | PENDING |
| SEC-03 | Remove default Codex sandbox/approval bypass, including Windows paths. | Targeted fix plus adapter parity tests | 1/4 | PENDING |
| SEC-04 | Isolate preview/published-app origin from CodeArt application sessions and private APIs. | Architecture change only where current origin boundary fails tests | 1/6 | PENDING |
| DB-01 | Replace browser-authorized broad project DB CRUD with enforceable end-user/row-level policy. | Test current path, then targeted redesign of authorization boundary | 6 | PENDING |
| VER-01 | Make browser verification fail closed with explicit result states. | Targeted fix | 1/3 | PENDING |
| VER-02 | Expand verification from narrow regex/smoke checks to relevant functional, visual, responsive, accessibility, and RTL evidence. | Extend existing pipeline; do not replace working gates | 3 | PENDING |
| CTX-01 | Separate authoritative project metadata from the reduced locked-file request payload. | Targeted fix; preserve context optimization | 2 | PENDING |
| VER-03 | Attach criterion-specific evidence instead of the same evidence list to every criterion. | Targeted agent completion contract change | 3 | PENDING |
| PUB-01 | Publish allowlisted artifacts only; define explicit static/full-stack output contracts and eliminate workspace/source/`.env` fallback. | Refactor existing publish manager after tests | 6 | PENDING |
| BILL-01 | Bill the resolved model and all auxiliary calls; make reservation settlement retryable and idempotent. | Targeted accounting changes | 4/7 | PENDING |
| PLAN-01 | Let Plan inspect relevant workspace context read-only for existing projects. | Targeted fix to existing plan pipeline | 2 | PENDING |
| ARCH-01 | Reduce browser-owned orchestration and duplicate execution paths only where they block durability/parity. | Incremental refactor; no rewrite based only on file size | 4/5 | PENDING |
| CI-01 | Align CI Docker target (`bolt-ai-production`) with Dockerfile target (`codeart-production`) and make required live checks explicit. | Targeted fix | 8 or earlier if blocking | PENDING |
| QUAL-01 | Replace prompt-driven scope expansion, model-name heuristics, and benchmark-parity claims with real behavior/output evaluation. | Preserve useful routing pieces; validate and fix measured gaps | 0/2/3/4 | IN PROGRESS |

## Phased execution plan

### Phase 0 — Baseline, gap matrix, and preserve/fix decisions

**Purpose:** establish evidence before changing architecture or product behavior.

Deliverables:

- [x] Record baseline branch and commit.
- [x] Confirm pre-work documentation working tree was clean.
- [x] Run TypeScript baseline.
- [x] Run targeted tests for foundations currently marked for preservation.
- [x] Run and record the full automated test suite.
- [x] Run and record the production build.
- [x] Inventory existing test skips and classify required vs optional skips.
- [x] Create the request-behavior gap matrix: scenario, current evidence, target behavior, gap, change, acceptance test.
- [x] Create a fixed quality evaluation set covering new builds, existing-project edits, bug fixing, multi-turn refinement, visual references, full-stack, Persian/RTL, and unrelated domains.
- [x] Establish current-output samples and measurable baseline scores.
- [x] Complete a source-level preserve/fix card for each item entering Phase 1 or Phase 2.

Exit criteria:

- Every next implementation item has a reproduced gap or is explicitly marked test-first.
- Working foundations have regression protection.
- Quality claims have a defined evaluation method and cannot be satisfied by prompt-string tests alone.

### Phase 1 — Minimum containment and trustworthy results

Preserve Docker hardening, revision controls, locked-file protections, and project-generation cancellation. Fix unsafe execution paths, tenant isolation, secret flow, origin boundaries, and fail-open verification. This phase is not a general infrastructure rewrite.

Exit criteria: the path used to generate and evaluate projects cannot access host/product secrets, cross tenant boundaries, or turn unavailable verification into success.

### Phase 2 — Improve one existing end-to-end build path

Fix authoritative project metadata, workspace-aware planning, clarification quality, user-intent preservation, scope control, and real workflow implementation. Use an existing path; do not create a second build engine.

Exit criteria: representative prompts produce usable projects and survive at least one follow-up edit without material regression.

### Phase 3 — Functional, visual, and criterion-specific verification

Preserve healthy completion gates. Add explicit verification states, criterion/revision-specific evidence, user-flow checks, visual refinement, responsive/RTL checks, and bounded auto-repair.

Exit criteria: build success or a generic screenshot cannot complete an unverified requirement.

### Phase 4 — API/Codex parity and durable orchestration

Define shared tool, permission, event, cancellation, budget, completion, and reporting contracts. Test adapters first; change only paths that fail. Add durable run identity/reconnect/restart semantics without discarding healthy agent-loop rules.

Exit criteria: API, web Codex, and desktop Codex pass the same product-contract suite.

### Phase 5 — Unified web/desktop continuation

Use the same account, permissions, projects, and run status. Clearly separate local and server projects, secure the desktop bridge/vault, handle conflicts, and reduce browser-owned orchestration only where required.

Exit criteria: switching clients or reconnecting does not lose project state or duplicate side effects.

### Phase 6 — Source export, Git, and real publishing

Deliver secret-free source export, scoped Git integration with explicit conflict policy, isolated build from immutable snapshots, artifact allowlisting, explicit static/full-stack runtimes, app-level DB authorization, subdomains/TLS, health checks, versioning, and tested rollback.

Exit criteria: users can export source and publish a supported full application under the platform domain without Git being mandatory.

### Phase 7 — Subscription and complete accounting

Complete registration/recovery, plan purchase/renewal/expiry, time-limited personal API/Codex entitlement, separate model credits and infrastructure quotas, explicit usage source, resolved-model and auxiliary-call accounting, and retry-safe idempotent settlement.

Exit criteria: expiry, retries, and failures cannot grant extra access, lose usage, or double charge.

### Phase 8 — Self-hosted release readiness

Validate repeatable installation on the owner-operated server, PostgreSQL/file storage without a mandatory managed service, queues/concurrency, backup/restore, readiness/observability, abuse controls, CI/Docker alignment, migrations, and removal of temporary legacy paths.

Exit criteria: clean install, upgrade, backup restore, failure recovery, and target-capacity tests pass.

## Quality evaluation model

Maintain two separate suites:

1. **Deterministic contract suite:** permissions, tool schemas, revisions, statuses, evidence, cancellation, retries, and accounting.
2. **Live output evaluation:** real models and representative prompts scored for request fit, functional correctness, visual quality, preservation of existing behavior, follow-up edit quality, user intervention, latency, cost, and repair count.

Acceptance thresholds must be fixed before final evaluation. A high visual score cannot compensate for a security boundary failure, data loss, or a broken primary user flow.

The Phase 0 frozen rubric weights request fit 20, functional correctness 25, visual quality 15, preservation/scope control 15, verification integrity 15, and accessibility/responsive/RTL 10. A scenario requires at least 75/100, at least 18/25 functional correctness, at least 12/15 verification integrity, and zero primary-flow, security-boundary, data-loss, or false-completion failures. A quality claim additionally requires at least 90% corpus pass rate and 80% held-out pass rate.

## Two execution risks that can invalidate the roadmap

### Risk 1 — architecture rewrite before evidence

Failure mode: months are spent replacing orchestration and transports, healthy Bolt/CodeArt behavior regresses, and visible output quality does not improve.

Controls:

- Require the work-item card and reproduced gap.
- Prefer preservation, then targeted fix, then constrained refactor; replacement is last.
- Deliver and evaluate a small end-to-end quality slice before broad migration.
- Keep old behavior only until the replacement passes regression and security gates; never keep an unsafe fallback active.

### Risk 2 — false quality measurement

Failure mode: tests and screenshots pass while flows are incomplete, outputs are generic, follow-up edits regress, or repair loops only increase cost.

Controls:

- Evaluate multi-turn behavior, primary flows, visual quality, and preservation separately.
- Keep held-out final scenarios in addition to development examples.
- Record cost, latency, user interventions, and repairs.
- Review what each test actually proves; a green test may preserve the wrong contract.

## Current checkpoint

Phase 0 is complete. No Phase 1 or Phase 2 remediation behavior has been applied. The baseline is reproducible, failures and required skips are not represented as green, four priority gaps have characterization coverage, and live quality remains explicitly blocked rather than inferred from prompt tests.

### Completed in the current session

- Created this authoritative remediation roadmap and progress ledger.
- Recorded baseline commit/branch and clean pre-edit working tree.
- Verified TypeScript with exit `0`.
- Verified 70 targeted tests across 5 files.
- Ran the full Vitest suite: 132 files / 949 tests; 4 failed files, 7 failed tests, 3 skipped files, and 5 skipped tests.
- Independently reproduced two performance threshold failures and classified five other failures as load-sensitive after isolated passes.
- Passed the production build in approximately 7.01s and the Docker live sandbox test in 17.08s.
- Classified all three explicit Vitest skip sites; PostgreSQL/project-DB checks remain required and blocked by missing `CODEART_TEST_PG_URL`.
- Added four Phase 0 characterization tests for `CTX-01`, `PLAN-01`, `VER-01`, and `VER-03`.
- Added the request-behavior gap matrix and deterministic current-output score: 0/4 contracts satisfied.
- Froze a 12-scenario live quality corpus, rubric, hard gates, and thresholds; product-path coverage is 0/12 because credentials/fixtures were unavailable.
- Recorded source-level cards for all Phase 1 and Phase 2 entry items, including acceptance, regression, migration, rollback, and closure evidence.
- Recorded all 15 audit findings as tracked work items.
- Recorded the non-rewrite rule and initial preserve/fix dispositions.

### Not completed

- PostgreSQL and project-DB live validation; no dedicated test URL was available.
- Authenticated product-path execution of the 12-scenario live quality corpus and provider comparison.
- Resolution of the two reproduced performance failures and five load-sensitive full-suite failures.
- Any source-code remediation for Phase 1 or Phase 2.

## Next executable work

Start Phase 1 containment here:

1. Implement `VER-01` first: replace the defect-preserving characterization with exhaustive target-contract tests for `passed`, `failed`, `unavailable`, and `not-required`, then make preview-required verification fail closed.
2. Implement `SEC-01`: add route authentication and two-tenant isolation tests before scoping MCP configuration/processes and restricting `stdio`.
3. Implement `SEC-03`: define one safe Codex permission policy and parity tests across web/desktop and Windows/non-Windows; remove default dangerous bypass.
4. Test `SEC-04` with a hostile preview fixture before selecting the minimal origin-isolation change.
5. Introduce the `SEC-02` isolated publish-executor contract and secret-canary tests before changing publish behavior.
6. Re-run TypeScript, targeted containment tests, full Vitest, production build, Docker live, and any newly provisioned PostgreSQL live gates; preserve failures honestly.

## Session log

### 2026-12-08 — Phase 0 started

- Mode: implementation authorized.
- Baseline: `main` at `7437e60f6e121f8eadbef86b89072d031782b378`.
- Pre-edit status: clean.
- TypeScript: passed, exit `0`.
- Targeted tests: 5 files / 70 tests passed.
- Files created: `docs/CODEART_REMEDIATION_ROADMAP.md`.
- Files modified: `docs/README.md` to link this roadmap.
- Source behavior changed: none.
- Next: full test/build baseline and the first four gap cards/tests listed above.

### 2026-12-08 — Phase 0 completed

- Mode: implementation authorized; Phase 0 evidence/test artifacts only.
- Baseline: `main` at `7437e60f6e121f8eadbef86b89072d031782b378`.
- Full Vitest: exit `1`; 132 files / 949 tests; 4 failed files, 7 failed tests, 3 skipped files, 5 skipped tests.
- Isolated reruns: two performance failures reproduced (`1.017ms` vs `<1ms`; `651ms` vs `<600ms`); five full-suite failures passed independently and remain load-sensitive.
- Production build: passed, exit `0`, approximately 7.01s.
- Docker live: passed, 1/1, 17.08s.
- DB live: blocked by unavailable `CODEART_TEST_PG_URL`; not passed.
- Playwright: 30 tests / 7 files inventoried; not executed as acceptance evidence.
- Quality corpus: 12 frozen scenarios; 0/12 product-path runs; quality score unavailable, not passed.
- Characterization tests: 1 file / 4 tests passed for `CTX-01`, `PLAN-01`, `VER-01`, and `VER-03`.
- Final post-artifact validation: TypeScript passed; targeted tests 3 files / 18 tests passed; build passed in 4.05s; Docker live passed 1/1 in 15.62s.
- Final full suite: exit `1`; 133 files / 953 tests after adding four tests; 126 files and 941 tests passed, 4 files and 7 tests failed, 3 files and 5 tests skipped. Failure profile remained the documented baseline profile.
- Files added: `docs/remediation/PHASE0_EVIDENCE.md`, `docs/remediation/QUALITY_EVALUATION_SET.json`, `docs/remediation/PHASE1_PHASE2_WORK_ITEM_CARDS.md`, `tests/unit/phase0-remediation-gaps.spec.ts`.
- Files modified: `.gitignore`, `docs/README.md`, and this roadmap.
- Source behavior changed: none; only test/documentation tracking artifacts were added.
- Next: Phase 1 `VER-01`, followed by `SEC-01`, `SEC-03`, `SEC-04`, and `SEC-02` as specified above.

## Maintenance instructions

At the end of every work session:

1. Update **Document control** and **Current checkpoint**.
2. Update each affected work-item status.
3. Record commands and exact validation results.
4. Add a dated entry to **Session log**.
5. Set **Next executable work** to the first concrete unfinished action.
6. Do not mark an item `DONE` without acceptance evidence and required migration/rollback documentation.
