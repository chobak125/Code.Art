# Phase 0 Baseline Evidence, Skip Inventory, and Behavior Gap Matrix

Captured on 2026-12-08 against `main` commit `7437e60f6e121f8eadbef86b89072d031782b378` on Windows 11, Node `v24.13.0`, pnpm `9.15.9`, Git `2.53.0.windows.1`, Docker Engine `29.9.3`.

This report records observed baseline behavior. A failure, skip, unavailable dependency, or unexecuted live scenario is never counted as a pass.

## Automated baseline

| Check | Command | Result | Classification |
|---|---|---|---|
| TypeScript | `pnpm exec tsc --noEmit --incremental false --pretty false` | Passed, exit `0` | Required deterministic gate passed. |
| Preservation tests | `pnpm exec vitest --run app/lib/common/agentLoop.spec.ts app/lib/.server/llm/agent-loop.spec.ts app/lib/orchestrator/smart-discovery.spec.ts app/lib/runtime/projectMcp.shared.spec.ts app/lib/runtime/projectMcp.spec.ts` | 5 files / 70 tests passed | Required regression baseline passed. |
| Phase 0 gap characterization | `pnpm exec vitest --run tests/unit/phase0-remediation-gaps.spec.ts` | 1 file / 4 tests passed. | Reproduces `CTX-01`, `PLAN-01`, `VER-01`, and `VER-03`; these tests pin defects and must be replaced by target-contract tests during remediation. |
| Full Vitest suite | `pnpm test` | Exit `1`; 132 files: 125 passed, 4 failed, 3 skipped. 949 tests: 937 passed, 7 failed, 5 skipped. | Baseline captured; suite is not green. |
| Production build | `pnpm run build` | Passed, exit `0`; React Router build completed in 7.01s. | Required production build passed. |
| Docker live sandbox | `$env:CODEART_TEST_DOCKER_LIVE='1'; pnpm exec vitest --run tests/integration/phase3-docker-live.spec.ts` | 1 file / 1 test passed; 17.08s total. | Required where Docker daemon is available; passed. |
| PostgreSQL live suites | `CODEART_TEST_PG_URL`-gated suites | Not executed: no dedicated test PostgreSQL URL was present. | Required before DB/accounting/project-DB acceptance; unavailable is not passed. |
| Playwright inventory | `pnpm exec playwright test --config=playwright.config.e2e.ts --list` | 30 tests in 7 files discovered. | Inventory only, not execution evidence. |
| Live provider/product corpus | Fixed corpus in `QUALITY_EVALUATION_SET.json` | 0 of 12 scenarios executed through an authenticated CodeArt product fixture. | Required before quality or provider-parity claims; baseline coverage score is 0%. |

The Codex CLI installation/login status was inspected separately during Phase 0. That connectivity check is not a product-path corpus run and supplies no quality score; API-provider comparison also remains unavailable without a configured disposable account/provider fixture.

### Post-artifact validation

After adding the four characterization tests and documentation artifacts:

- `pnpm exec tsc --noEmit --incremental false --pretty false` passed with exit `0`.
- `pnpm exec vitest --run tests/unit/phase0-remediation-gaps.spec.ts app/lib/common/chatRequestFiles.spec.ts app/lib/.server/llm/agent-loop.spec.ts` passed: 3 files / 18 tests.
- `pnpm run build` passed in 4.05s.
- The full suite remained exit `1` with the same seven failure classes and five skips: 133 files, 126 passed, 4 failed, 3 skipped; 953 tests, 941 passed, 7 failed, 5 skipped. The newly added Phase 0 test file passed 4/4.
- Docker live rerun passed 1/1 in 15.62s with `CODEART_TEST_DOCKER_LIVE=1`.

## Full-suite failures and rerun classification

### Independently reproduced failures

| Test | Full-suite observation | Isolated rerun | Baseline disposition |
|---|---|---|---|
| `tests/performance/core-journeys.perf.test.tsx` — multiple re-renders stay efficient | `1.379ms` average vs `<1ms` | Failed again at `1.017ms` vs `<1ms` | Reproduced performance debt. Do not relax threshold without product-performance evidence. |
| `tests/performance/syntax-highlighting.perf.test.ts` — small TypeScript highlight | `1087ms` vs `<600ms` | Failed again at `651ms` vs `<600ms` | Reproduced performance debt. First-use/warm-up semantics need an explicit benchmark decision. |

### Load-sensitive failures that passed in isolation

| Test group | Full-suite failures | Isolated rerun | Baseline disposition |
|---|---:|---|---|
| `tests/performance/streaming-performance.perf.test.tsx` | 3 | 9/9 passed | Flaky/load-sensitive; not accepted as passed in the full gate. Separate performance execution from correctness suite or add controlled benchmark conditions before changing product code. |
| `tests/performance/core-journeys.perf.test.tsx` — streaming frame budget | 1 | Passed in isolated file run | Flaky/load-sensitive; retain evidence and isolate performance runner. |
| `app/components/chat/ImportFolderButton.spec.tsx` | Timed out at 5000ms | 1/1 passed in 1.016s | Load-sensitive timeout; retain behavioral assertion and investigate runner contention before changing behavior. |

## Skip inventory and classification

Only three explicit Vitest skip sites exist in tracked source. They account for three skipped files and five skipped tests in the full suite.

| File / condition | Tests | Capability | Required or optional | Closure requirement |
|---|---:|---|---|---|
| `tests/integration/phase2-postgres-live.spec.ts`; missing `CODEART_TEST_PG_URL` | 3 | Real PostgreSQL migrations, auth, billing concurrency/settlement, provider-key storage, chat/project persistence | **Required live gate** | Provision disposable PostgreSQL 16, set `CODEART_TEST_PG_URL`, run with zero skips before DB/billing acceptance. |
| `tests/integration/phase3-docker-live.spec.ts`; `CODEART_TEST_DOCKER_LIVE !== '1'` | 1 | Isolated container lifecycle, filesystem, command execution, live preview port | **Required live gate when Docker is available** | Executed in this session and passed 1/1. Default full suite still skips it, so CI must invoke it explicitly. |
| `tests/integration/phase4-project-db-live.spec.ts`; missing `CODEART_TEST_PG_URL` | 1 | Per-tenant project DB provisioning, REST/SQL isolation, managed `.env`, cleanup | **Required security/data gate** | Run against disposable PostgreSQL before DB-01 or publishing/full-stack acceptance. |

Playwright tests are not skipped by code, but `pnpm test` excludes `tests/e2e/**` and `tests/preview/**` by design. They are separate-runner suites and must not be represented as part of the green Vitest count.

## Request-behavior gap matrix

| ID / scenario | Current evidence | Target behavior | Verified gap | Smallest candidate change | Acceptance test |
|---|---|---|---|---|---|
| RB-01 — Question/idea discussion | Discuss directives prohibit writes; no end-to-end product-contract test across API/web/desktop. | Explain without project mutation. | Cross-adapter behavior unverified. | Preserve directives; add shared adapter contract test. | Same discussion request produces no edit/run tool calls in every adapter. |
| RB-02 — Clear new build request | Agent loop requires plan/run/test; current E2E assertions often accept body text instead of a working product. | Build using low-risk decisions and verify primary flow. | Output quality and workflow completion unverified. | Preserve loop; replace weak E2E assertions with corpus scenario checks. | Generated app runs, primary flow succeeds, criteria evidence is attached. |
| RB-03 — Material ambiguity | Clarification route exists, but no fixed scenarios distinguish material from harmless ambiguity. | Ask only when answer materially changes product. | Decision quality unverified. | Add deterministic ambiguity cases before prompt changes. | Harmless ambiguity proceeds; material ambiguity asks one focused question. |
| RB-04 — Plan for existing project (`PLAN-01`) | `api.plan.ts:112` explicitly says not to inspect workspace files; request schema has no workspace context. | Inspect relevant workspace read-only before producing plan. | **Reproduced by source inspection.** | Add authenticated workspace identity/read-only inspection adapter to existing plan pipeline. | Plan cites real relevant files/contracts; no files change and no write/command tool is enabled. |
| RB-05 — Existing-project edit (`CTX-01`) | Native-agent request intentionally sends only locked paths via `getChatRequestFiles`; the same reduced `files` map can be treated as project context. | Keep lock optimization while supplying authoritative project metadata separately. | **Reproduced by source and existing test.** | Add separate metadata/path summary field; do not resend file contents. | Unlocked existing project is classified as existing while request payload still omits unlocked content. |
| RB-06 — Small edit | Agent planning exists, but fixed live corpus has not measured scope expansion. | Surgical change without unrelated redesign. | Live behavior unverified. | Preserve gates; score changed-file count and unrelated-feature additions. | Requested copy/style change touches bounded relevant files and preserves other flows. |
| RB-07 — Bug report | Unit tests cover pieces; no fixed reproduce-diagnose-fix-rerun product scenario. | Reproduce, diagnose, fix, verify again. | End-to-end behavior unverified. | Add seeded broken project scenario to corpus. | Before state fails, fix is scoped, after state passes same reproduction. |
| RB-08 — Visual reference | Images can be passed to Codex and screenshots can be captured, but no reference-comparison acceptance test exists. | Translate reference into testable design decisions and compare render. | Visual fidelity unverified. | Preserve image path; add reference-specific rubric and screenshots. | Desktop/mobile render is scored against layout, hierarchy, spacing, typography, color, and interaction requirements. |
| RB-09 — External dependency | Product prompts mention dependencies; weak E2E tests can accept prose or mocks. | State missing secret/connection and do not claim integration complete. | Completion integrity unverified. | Add blocked-state corpus case and criterion evidence requirement. | Missing dependency yields blocked/unavailable, not completed/passed. |
| RB-10 — Follow-up turn | Conversation context helpers exist; current E2E checks only search page text. | Preserve accepted requirements and avoid reintroducing rejected scope. | Multi-turn preservation unverified. | Add seeded two-turn project diff scenario. | Follow-up changes requested element only; baseline flow and prior accepted constraints still pass. |
| RB-11 — Completion (`VER-01`) | `runUnifiedPostBuildAudit` initializes `browserPassed = true`; missing port, non-OK response, malformed response, and caught fetch errors can leave it true. | Explicit `passed/failed/unavailable`; unavailable cannot complete a required preview criterion. | **Reproduced by source inspection.** | Introduce explicit browser audit state and fail closed when preview is required. | Each unavailable/error branch returns non-passed and blocks completion for preview-required plans. |
| RB-12 — Criterion evidence (`VER-03`) | `agent-loop.ts:100` attaches the complete `progress.evidence` list to every criterion; current test explicitly expects this. | Evidence must identify which result proves each criterion and revision. | **Reproduced by source and test.** | Require validated criterion-to-evidence mapping; retain server ownership of evidence IDs. | Two criteria with distinct checks receive distinct valid evidence; unrelated evidence is rejected. |
| RB-13 — Persian/RTL | Starter can select RTL; no fixed functional/visual RTL acceptance run exists. | Correct direction, typography, layout, forms, and responsive behavior. | Live output unverified. | Add Persian scenario and RTL-specific rubric. | `dir=rtl`, no mirrored-control defects, Persian primary flow passes on desktop/mobile. |
| RB-14 — Unrelated domains | Prompt tests claim adaptive behavior but do not evaluate actual outputs across domains. | Avoid canned templates and domain leakage. | Quality claim unsupported. | Fixed unrelated-domain scenarios with held-out cases. | Domain entities/workflows differ appropriately; no unrequested auth/dashboard/payment defaults. |

## Current-output samples and measurable baseline scores

Phase 0 records four deterministic current-output samples. These are exact product-contract outputs derived from current code paths, not model-quality substitutes.

Scoring: each sample has one required contract. `1` means satisfied and `0` means violated. No partial credit is used for security, completion integrity, or data-preservation gates.

| Sample | Current output | Required contract | Score |
|---|---|---|---:|
| P0-S01 (`CTX-01`) | Native-agent request contains only locked entries in `files`; authoritative unlocked project paths are absent. | Context optimization and authoritative project metadata are separate. | 0/1 |
| P0-S02 (`PLAN-01`) | Plan prompt appends “Do NOT ... inspect local workspace files.” | Existing-project Plan may inspect relevant workspace read-only. | 0/1 |
| P0-S03 (`VER-01`) | Browser audit begins as passed and remains passed on several unavailable paths. | Required browser verification fails closed with explicit state. | 0/1 |
| P0-S04 (`VER-03`) | Every criterion receives `['edit','run','check']` regardless of what each item proves. | Evidence is criterion-specific and server-validated. | 0/1 |

Deterministic gap baseline: **0/4 contracts satisfied (0%)**.

Live output corpus baseline: **0/12 scenarios executed (0% coverage)**. Consequently request-fit, functional, visual, follow-up, latency, cost, and repair scores are **not available and must not be represented as passing or as zero-quality output**. The first valid live run must preserve raw artifacts, revisions, screenshots, timing, usage, repairs, and scorer notes under a dated evidence directory that contains no secrets.

## Phase 0 conclusions

1. The production build and available Docker live path work at the baseline commit.
2. The full deterministic suite is not green: two performance failures reproduce independently and five additional failures are load-sensitive.
3. Required PostgreSQL live suites silently skip unless explicitly provisioned.
4. `CTX-01`, `PLAN-01`, `VER-01`, and `VER-03` are source-reproduced gaps and are ready for regression-first implementation.
5. Existing E2E files are not sufficient quality evidence because many assertions accept generic page text, fixed sleeps, or user-message echoes.
6. No live quality/provider claim is permitted until the fixed corpus has actual CodeArt product-path evidence.