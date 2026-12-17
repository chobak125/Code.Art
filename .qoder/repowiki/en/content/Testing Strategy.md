# Testing Strategy

<cite>
**Referenced Files in This Document**
- [vitest.config.ts](file://vitest.config.ts)
- [playwright.config.e2e.ts](file://playwright.config.e2e.ts)
- [package.json](file://package.json)
- [tests/setup-base.ts](file://tests/setup-base.ts)
- [tests/setup-dom.ts](file://tests/setup-dom.ts)
- [tests/setup.ts](file://tests/setup.ts)
- [tests/setup-dom.spec.ts](file://tests/setup-dom.spec.ts)
- [vite.config.ts](file://vite.config.ts)
- [scripts/bench.mjs](file://scripts/bench.mjs)
- [tests/performance/core-journeys.perf.test.tsx](file://tests/performance/core-journeys.perf.test.tsx)
- [e2e-tests/00-health-check.e2e.ts](file://e2e-tests/00-health-check.e2e.ts)
- [e2e-tests/01-basic-chat.e2e.ts](file://e2e-tests/01-basic-chat.e2e.ts)
- [app/lib/.server/db/client.ts](file://app/lib/.server/db/client.ts)
- [tests/integration/phase2-postgres-live.spec.ts](file://tests/integration/phase2-postgres-live.spec.ts)
- [.github/workflows/test-workflows.yaml](file:.github/workflows/test-workflows.yaml)
- [app/lib/quality/corpus-scoring.ts](file://app/lib/quality/corpus-scoring.ts)
- [app/lib/.server/llm/benchmark-parity.spec.ts](file://app/lib/.server/llm/benchmark-parity.spec.ts)
- [docs/remediation/QUALITY_EVALUATION_SET.json](file://docs/remediation/QUALITY_EVALUATION_SET.json)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Dependency Analysis](#dependency-analysis)
7. [Performance Considerations](#performance-considerations)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)
10. [Appendices](#appendices)

## Introduction
This document defines the testing strategy for the project, covering unit testing with Vitest, integration and live database tests, end-to-end testing with Playwright, performance benchmarking, corpus-driven quality evaluation, CI/CD integration, reporting, coverage, and maintenance practices. It explains test organization, utilities, mocking strategies, data management, component and API testing patterns, browser automation, cross-engine parity contracts, and continuous testing approaches.

Phase 14 introduces a frozen corpus-driven quality evaluation infrastructure: a rubric-based weighted scoring engine across six dimensions, disposable workspace provisioning for integration runs, E2E product-path validation using Playwright, an enhanced benchmark parity suite with twelve frozen scenarios, and cross-engine parity contracts for API, Web Codex, and Desktop Codex engines. Quality claims remain tied to real execution evidence; contract tests validate structure, parity, and scoring behavior only.

## Project Structure
The repository organizes tests into clear layers:
- Unit tests under app/* and tests/unit
- Integration tests under tests/integration
- Performance tests and benchmarks under tests/performance
- End-to-end tests under e2e-tests and tests/e2e
- Corpus scoring and parity contracts under app/lib/quality and app/lib/.server/llm
- Shared test setup under tests/*

```mermaid
graph TB
subgraph "Unit Tests"
U1["app/**/*.spec.{ts,tsx}"]
U2["tests/unit/**"]
end
subgraph "Integration Tests"
I1["tests/integration/**"]
I2["corpus execution with disposable workspaces"]
end
subgraph "Performance Tests"
P1["tests/performance/**"]
end
subgraph "E2E Tests"
E1["e2e-tests/**"]
E2["tests/e2e/**"]
E3["product-path corpus validation"]
end
subgraph "Corpus Scoring & Contracts"
C1["app/lib/quality/corpus-scoring.ts"]
C2["app/lib/.server/llm/benchmark-parity.spec.ts"]
C3["docs/remediation/QUALITY_EVALUATION_SET.json"]
end
subgraph "Shared Setup"
S1["tests/setup-base.ts"]
S2["tests/setup-dom.ts"]
S3["tests/setup.ts"]
end
V["Vitest Config"] --> U1
V --> U2
V --> I1
V --> I2
V --> P1
V --> C2
V --> S1
V --> S2
V --> S3
P["Playwright Config"] --> E1
P --> E2
P --> E3
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [tests/setup.ts:1-20](file://tests/setup.ts#L1-L20)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [tests/setup.ts:1-20](file://tests/setup.ts#L1-L20)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)

## Core Components
- Vitest configuration defines two projects: node (pure logic) and dom (UI/browser APIs). The DOM list is explicit to avoid silent environment changes. Coverage uses v8 with text/json/html reporters.
- Playwright configuration runs both new and legacy e2e suites, starts a dev server via webServer, and produces HTML/list/json reports.
- Shared test setup provides environment-agnostic matchers and mocks; DOM-only setup adds RTL cleanup, storage, Worker, rAF, performance, and web-vitals mocks.
- Scripts expose commands for running tests, coverage, benchmarks, and performance checks.
- Corpus scoring module implements frozen rubric weights, thresholds, scenario evidence types, hard gates, weighted scoring, aggregate reporting, held-out vs development splits, and structural validation for twelve frozen scenarios.
- Benchmark parity spec validates corpus structure, scoring behavior, and cross-engine parity contracts for API, Web Codex, and Desktop Codex engines.
- Frozen corpus JSON documents schema version, baseline status, run requirements, prohibited behaviors, rubric weights, thresholds, and twelve scenario definitions.

Key responsibilities:
- vitest.config.ts: project split, include/exclude globs, coverage, aliasing
- playwright.config.e2e.ts: browsers, timeouts, retries, reporter, webServer
- tests/setup-base.ts: global afterEach reset, custom matchers
- tests/setup-dom.ts: DOM mocks and utilities
- package.json: npm scripts for all test types and performance tasks
- corpus-scoring.ts: rubric, thresholds, evidence, scoring, report building, validation
- benchmark-parity.spec.ts: corpus contract tests, parity assertions, frozen scenario set
- QUALITY_EVALUATION_SET.json: frozen corpus definition and execution policy

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [package.json:13-59](file://package.json#L13-L59)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)

## Architecture Overview
The testing architecture separates concerns by environment and purpose:
- Node project executes pure logic without DOM overhead
- DOM project renders React components and exercises browser APIs
- Playwright drives a real browser against a dev server for E2E flows
- Benchmarks and performance tests enforce budgets and regression guards
- Corpus scoring evaluates real execution evidence against frozen rubrics and thresholds
- Cross-engine parity contracts assert identical event vocabularies, sequences, permissions, and budgets across API, Web Codex, and Desktop Codex engines

```mermaid
graph TB
A["Vitest Projects"] --> B["Node Environment"]
A --> C["DOM Environment (jsdom)"]
D["Playwright"] --> E["Dev Server (webServer)"]
F["Benchmarks & Perf Tests"] --> G["Budgets & Ratchets"]
H["Corpus Scoring Engine"] --> I["Rubric Weights"]
H --> J["Threshold Gates"]
H --> K["Aggregate Reports"]
L["Benchmark Parity Suite"] --> M["Frozen Scenario Set"]
L --> N["Cross-Engine Contracts"]
O["CI Workflows"] --> A
O --> D
O --> F
O --> H
O --> L
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

## Detailed Component Analysis

### Vitest Configuration and Test Environments
- Two projects are defined:
  - node: environment=node, includes unit, integration, and perf tests except those explicitly listed for DOM
  - dom: environment=jsdom, includes only files that require window/document/localStorage/Worker
- Explicit DOM_TESTS list prevents accidental environment drift and ensures every UI-facing test is accounted for
- Coverage configured with v8 provider and multiple reporters
- Aliases map ~ to app directory for consistent imports

```mermaid
flowchart TD
Start(["Vitest Run"]) --> Choose["Choose Project"]
Choose --> |node| NodeRun["Run node project<br/>exclude DOM_TESTS"]
Choose --> |dom| DomRun["Run dom project<br/>include DOM_TESTS"]
NodeRun --> Report["Generate coverage + results"]
DomRun --> Report
Report --> End(["Exit"])
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)

### Shared Test Setup Utilities
- tests/setup-base.ts:
  - Clears mocks after each test across both projects
  - Adds a custom matcher toBeWithinRange for numeric assertions
- tests/setup-dom.ts:
  - Integrates @testing-library/jest-dom/vitest
  - Cleans up RTL and clears localStorage after each test
  - Mocks matchMedia, Worker (with simulated Shiki output), requestAnimationFrame, performance marks/measures, localStorage, PerformanceObserver, and web-vitals metrics

```mermaid
classDiagram
class BaseSetup {
+afterEach()
+toBeWithinRange()
}
class DomSetup {
+cleanup()
+localStorageMock
+matchMediaMock
+WorkerMock
+rAFMocks
+perfMocks
+webVitalsMocks
}
BaseSetup <.. DomSetup : "loaded before"
```

**Diagram sources**
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)

**Section sources**
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [tests/setup.ts:1-20](file://tests/setup.ts#L1-L20)

### Component Testing Patterns
- Use Testing Library for rendering and interactions
- Prefer explicit selectors and data-testid where appropriate
- Assert on visible state and user-visible outcomes
- Leverage setup-dom mocks for Worker-based syntax highlighting and performance APIs
- Keep component tests within the DOM project by adding them to DOM_TESTS if they touch window/document/localStorage/Worker

Best practices:
- Render minimal trees
- Interact through user events
- Wait for network or async updates using waitFor queries
- Avoid timers unless necessary; use advanceTimersByTime when required

**Section sources**
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [vitest.config.ts:36-91](file://vitest.config.ts#L36-L91)

### API Testing Approaches
- For server-side modules, prefer unit tests that import handlers directly and pass mock contexts
- For route-level behavior, use integration tests that boot the runtime gateway and call endpoints
- Database-backed flows can be tested against a live PostgreSQL instance via environment variables and helper functions

Guidelines:
- Isolate external services with mocks or in-memory backends
- Validate error paths and status codes
- Seed deterministic data for predictable assertions

**Section sources**
- [app/lib/.server/db/client.ts:82-174](file://app/lib/.server/db/client.ts#L82-L174)
- [tests/integration/phase2-postgres-live.spec.ts:39-73](file://tests/integration/phase2-postgres-live.spec.ts#L39-L73)

### Database Testing with Fixtures
- Live PostgreSQL tests set DATABASE_URL and bootstrap admin accounts and plans
- Helpers ensure migrations run and the DB is ready before tests
- Reset helpers clean state between runs

Recommendations:
- Use dedicated fixtures for common entities
- Wrap transactions or use a fresh schema per suite when possible
- Record seed data as code for reproducibility

**Section sources**
- [app/lib/.server/db/client.ts:100-174](file://app/lib/.server/db/client.ts#L100-L174)
- [tests/integration/phase2-postgres-live.spec.ts:39-73](file://tests/integration/phase2-postgres-live.spec.ts#L39-L73)

### Browser Automation Testing with Playwright
- New e2e suite under e2e-tests follows .e2e.ts naming
- Legacy suite under tests/e2e remains supported
- webServer starts the dev server automatically; reuseExistingServer reduces startup time
- Reports include HTML, list, and JSON artifacts

Typical flows:
- Health checks verify page load and console errors
- Basic chat tests assert input presence, model selection, message sending, streaming responses, scrolling, and input preservation
- Product-path corpus validation exercises frozen scenarios through the live application surface while capturing provider, model, manifests, diffs, screenshots, latency, usage, repair counts, intervention counts, and completion states

```mermaid
sequenceDiagram
participant PW as "Playwright"
participant WS as "webServer"
participant APP as "App Dev Server"
participant PAGE as "Browser Page"
PW->>WS : start dev server
WS-->>PW : server ready
PW->>APP : navigate to baseURL
APP-->>PAGE : render UI
PW->>PAGE : interact (type, click)
PAGE-->>PW : assertions (visible, content)
PW-->>PW : capture screenshots/video on failure
```

**Diagram sources**
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [e2e-tests/00-health-check.e2e.ts:1-47](file://e2e-tests/00-health-check.e2e.ts#L1-L47)
- [e2e-tests/01-basic-chat.e2e.ts:1-147](file://e2e-tests/01-basic-chat.e2e.ts#L1-L147)

**Section sources**
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [e2e-tests/00-health-check.e2e.ts:1-47](file://e2e-tests/00-health-check.e2e.ts#L1-L47)
- [e2e-tests/01-basic-chat.e2e.ts:1-147](file://e2e-tests/01-basic-chat.e2e.ts#L1-L147)

### Corpus-Driven Quality Evaluation Infrastructure
Phase 14 adds a frozen corpus-driven evaluation layer that scores real product output rather than asserting prompt strings.

Key elements:
- Rubric dimensions: requestFit, functionalCorrectness, visualQuality, preservationAndScopeControl, verificationIntegrity, accessibilityResponsiveRtl
- Thresholds define minimum weighted score per scenario, minimum functional correctness, minimum verification integrity, maximum hard-gate violations, and required pass rates for overall and held-out sets
- Evidence captures engine type, availability, prompt, resolved model, provider, latency, token usage, initial/final file manifests, sanitized diff, primary flow result, dimension scores, hard gate failures, completion state, verification states, and event count
- Hard gates reject false completion claims, security boundary failures, data loss events, primary flow failures, unrequested major features, excessive user interventions, and excessive automatic repair attempts
- Aggregate report tracks total, executed, passed, failed, unavailable scenarios, pass rates, held-out statistics, development statistics, hard gate summary, scenario reports, quality claim eligibility, and parity divergences
- Structural validation enforces schema version, exactly twelve scenarios, unique IDs, required fields, boolean development flags, prompt or turns, and rubric weights summing to 100

```mermaid
flowchart TD
A["Frozen Corpus JSON"] --> B["Scenario Definitions"]
B --> C["Disposable Workspace Provisioning"]
C --> D["Live Execution Across Engines"]
D --> E["Evidence Capture"]
E --> F["Rubric Weighted Scoring"]
F --> G["Hard Gate Checks"]
G --> H["Per-Scenario Reports"]
H --> I["Aggregate Corpus Report"]
I --> J{"Quality Claim Eligible?"}
J --> |Yes| K["Eligible"]
J --> |No| L["Not Eligible"]
```

**Diagram sources**
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)

**Section sources**
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)

### Enhanced Benchmark Parity Suite and Cross-Engine Contracts
The benchmark parity suite now includes Phase 14 corpus contract tests and cross-engine parity assertions.

Coverage includes twelve frozen scenarios:
- New builds: QEV-NEW-01, QEV-NEW-02
- Existing project edits: QEV-EDIT-01, QEV-EDIT-02
- Bug fixes: QEV-BUG-01
- Multi-turn refinement: QEV-MULTI-01
- Visual references: QEV-VIS-01
- Full-stack development: QEV-FS-01
- Persian RTL support: QEV-RTL-01
- Planning-only modes: QEV-PLAN-01
- Material ambiguity handling: QEV-AMB-01
- External dependency management: QEV-DEP-01

Contract rules:
- Prompt-string assertions are limited to structure validation
- Quality claims require real output scored by the corpus scoring module
- Cross-engine parity asserts identical event vocabularies, sequences, permission contracts, and budget contracts across API, Web Codex, and Desktop Codex engines
- Held-out vs development split is balanced at five held-out and seven development scenarios

```mermaid
flowchart TD
A["Frozen Scenario Set"] --> B["API Engine Run"]
A --> C["Web Codex Engine Run"]
A --> D["Desktop Codex Engine Run"]
B --> E["Event Vocabulary & Sequence"]
C --> E
D --> E
E --> F["Permission Contract Equality"]
E --> G["Budget Contract Equality"]
F --> H["Parity Pass/Fail"]
G --> H
```

**Diagram sources**
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:61-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L61-L191)

**Section sources**
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)

### Performance Testing and Benchmarking
- Performance tests define budgets for composer typeability, hydration, message rendering, code highlighting, terminal init, and frame times
- Core journeys measure steady-state re-renders, layout stability, memory growth, and instruction efficiency
- Bench script measures build, test, and typecheck durations and writes median results to benchmarks

```mermaid
flowchart TD
Start(["Perf Test Suite"]) --> Measure["Measure render/update times"]
Measure --> Budget{"Within budget?"}
Budget --> |Yes| Pass["Pass"]
Budget --> |No| Fail["Fail with logs"]
Bench["bench.mjs"] --> Build["Measure build"]
Bench --> Test["Measure vitest run"]
Bench --> Type["Measure typecheck"]
Build --> Write["Write benchmarks/<label>.json"]
Test --> Write
Type --> Write
```

**Diagram sources**
- [tests/performance/core-journeys.perf.test.tsx:1-303](file://tests/performance/core-journeys.perf.test.tsx#L1-L303)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)

**Section sources**
- [tests/performance/core-journeys.perf.test.tsx:1-303](file://tests/performance/core-journeys.perf.test.tsx#L1-L303)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)

### Test Organization and Data Management
- Organize tests by layer: unit, integration, performance, e2e
- Keep shared utilities in tests/* and app-specific tests next to source files when appropriate
- Manage test data via fixtures or seeded databases for integration tests
- Use explicit DOM_TESTS to control environment assignment and prevent silent failures
- Corpus fixtures and frozen scenario definitions provide deterministic inputs for quality evaluation
- Disposable workspaces isolate each corpus scenario during live execution

**Section sources**
- [vitest.config.ts:36-149](file://vitest.config.ts#L36-L149)
- [tests/setup-dom.spec.ts:1-54](file://tests/setup-dom.spec.ts#L1-L54)
- [docs/remediation/QUALITY_EVALUATION_SET.json:15-38](file://docs/remediation/QUALITY_EVALUATION_SET.json#L15-L38)

### CI/CD Pipeline Integration and Continuous Testing
- Package scripts provide commands for running tests, coverage, benchmarks, and e2e suites
- GitHub Actions workflows orchestrate quality, security, preview, and test validation steps
- Playwright generates HTML and JSON reports for artifact retention and review
- Corpus live execution requires explicit gating via environment variables and product-path-only execution
- Cross-engine parity contracts should run alongside corpus scoring to detect divergence early

Practices:
- Run Vitest unit/integration/perf suites on PRs
- Run Playwright e2e in CI with retries and trace capture on failure
- Publish coverage reports and benchmark baselines
- Gate quality claims on corpus pass rate, held-out pass rate, and zero hard-gate violations

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)
- [.github/workflows/test-workflows.yaml:198-250](file:.github/workflows/test-workflows.yaml#L198-L250)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-14](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L14)

## Dependency Analysis
Testing dependencies and relationships:
- Vitest orchestrates node and jsdom environments
- Playwright controls Chromium and interacts with the dev server
- Bench script invokes build/test/typecheck and records timings
- Integration tests depend on database client utilities and environment variables
- Corpus scoring depends on frozen rubric weights, thresholds, and scenario definitions
- Benchmark parity suite depends on execution run snapshots, event appenders, and cross-engine equality checks

```mermaid
graph LR
V["vitest.config.ts"] --> N["Node Env"]
V --> J["JS DOM Env"]
P["playwright.config.e2e.ts"] --> S["Dev Server"]
B["scripts/bench.mjs"] --> T["pnpm test/build/typecheck"]
I["integration tests"] --> D["db client"]
Q["corpus-scoring.ts"] --> R["rubric & thresholds"]
Q --> S["scenario evidence"]
C["benchmark-parity.spec.ts"] --> E["execution snapshots"]
C --> P["parity contracts"]
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)
- [app/lib/.server/db/client.ts:82-174](file://app/lib/.server/db/client.ts#L82-L174)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)
- [app/lib/.server/db/client.ts:82-174](file://app/lib/.server/db/client.ts#L82-L174)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)

## Performance Considerations
- Keep unit tests fast by avoiding DOM when unnecessary; rely on the node project for pure logic
- Use explicit DOM_TESTS to limit jsdom usage to UI-facing suites
- Enforce performance budgets in core journey tests to prevent regressions
- Use bench.mjs to track build/test/typecheck medians over time
- In Playwright, leverage reuseExistingServer and targeted selectors to reduce flakiness and improve speed
- Corpus scoring is deterministic and lightweight; heavy execution belongs to integration and E2E runners
- Cross-engine parity checks compare event vocabulary and sequence equality, which is fast but should be scoped to frozen scenarios

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Tests unexpectedly run in jsdom: ensure they are added to DOM_TESTS; otherwise they run in node and will fail on window/document access
- Missing DOM globals: add necessary mocks in tests/setup-dom.ts
- Flaky e2e tests: increase action/navigation timeouts selectively, capture traces/screenshots/videos on failure, and stabilize selectors
- Slow builds/tests: use warmup and optimizeDeps in vite config; keep dependency lists lean
- Database tests failing: verify DATABASE_URL and ensure migrations/bootstrap helpers run before tests
- Corpus scoring failures: check evidence availability, primary flow result, dimension scores, hard gate violations, and completion state
- Parity contract failures: inspect event vocabulary differences, sequence mismatches, permission discrepancies, and budget inconsistencies
- Frozen corpus validation errors: confirm schema version, exactly twelve scenarios, unique IDs, required fields, and rubric weights summing to 100

Debugging tips:
- Use --debug mode in Playwright for step-by-step execution
- Inspect HTML report from Playwright and JSON artifacts
- Review Vitest coverage reports to identify untested branches
- Compare corpus report parityDivergences array to locate engine mismatches
- Validate QUALITY_EVALUATION_SET.json structure before running live corpus execution

**Section sources**
- [vitest.config.ts:36-149](file://vitest.config.ts#L36-L149)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [vite.config.ts:27-46](file://vite.config.ts#L27-L46)
- [app/lib/.server/db/client.ts:100-174](file://app/lib/.server/db/client.ts#L100-L174)
- [app/lib/quality/corpus-scoring.ts:235-574](file://app/lib/quality/corpus-scoring.ts#L235-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:361-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L361-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)

## Conclusion
This testing strategy balances speed, reliability, and coverage by separating environments, enforcing explicit DOM usage, integrating performance budgets, and adding corpus-driven quality evaluation. Playwright validates user journeys against a real browser, while Vitest covers unit, integration, and performance concerns. Phase 14 introduces frozen corpus scoring, disposable workspace provisioning, E2E product-path validation, and cross-engine parity contracts for API, Web Codex, and Desktop Codex engines. CI pipelines automate these checks, and reporting tools support ongoing maintenance and improvement. Quality claims remain grounded in real execution evidence and strict acceptance thresholds.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Commands and Scripts
- pnpm test: run all Vitest suites
- pnpm test:unit / test:integration / test:perf: run specific layers
- pnpm test:coverage: generate coverage reports
- pnpm test:e2e / test:e2e:ui / test:e2e:headed / test:e2e:debug: run Playwright suites
- pnpm benchmarks / perf:test / perf:analyze / perf:check: run and analyze performance

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)

### Configuration Highlights
- Vitest:
  - Projects: node and dom
  - Coverage: v8 provider with text/json/html reporters
  - Alias: ~ -> app
- Playwright:
  - Projects: chromium and existing-e2e
  - webServer: starts dev server, reuses existing
  - Reporter: html, list, json
- Vite:
  - Dev server headers and watch options
  - Warmup for critical client files
  - optimizeDeps includes frequently used packages
- Corpus scoring:
  - Rubric weights sum to 100
  - Thresholds enforce minimum scores and hard gates
  - Validation enforces twelve frozen scenarios and structural integrity
- Benchmark parity:
  - Frozen scenario set covers new builds, edits, bug fixes, multi-turn refinement, visual references, full-stack development, Persian RTL, planning-only modes, material ambiguity, and external dependencies
  - Cross-engine contracts assert identical event sequences, permissions, and budgets

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [vite.config.ts:27-46](file://vite.config.ts#L27-L46)
- [vite.config.ts:87-188](file://vite.config.ts#L87-L188)
- [app/lib/quality/corpus-scoring.ts:176-574](file://app/lib/quality/corpus-scoring.ts#L176-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:232-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L232-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:39-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L39-L191)