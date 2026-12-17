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
This document defines the testing strategy for the project, covering unit testing with Vitest, integration and live database tests, end-to-end testing with Playwright, performance benchmarking, CI/CD integration, reporting, coverage, and maintenance practices. It explains test organization, utilities, mocking strategies, data management, component and API testing patterns, browser automation, and continuous testing approaches.

## Project Structure
The repository organizes tests into clear layers:
- Unit tests under app/* and tests/unit
- Integration tests under tests/integration
- Performance tests and benchmarks under tests/performance
- End-to-end tests under e2e-tests and tests/e2e
- Shared test setup under tests/*

```mermaid
graph TB
subgraph "Unit Tests"
U1["app/**/*.spec.{ts,tsx}"]
U2["tests/unit/**"]
end
subgraph "Integration Tests"
I1["tests/integration/**"]
end
subgraph "Performance Tests"
P1["tests/performance/**"]
end
subgraph "E2E Tests"
E1["e2e-tests/**"]
E2["tests/e2e/**"]
end
subgraph "Shared Setup"
S1["tests/setup-base.ts"]
S2["tests/setup-dom.ts"]
S3["tests/setup.ts"]
end
V["Vitest Config"] --> U1
V --> U2
V --> I1
V --> P1
V --> S1
V --> S2
V --> S3
P["Playwright Config"] --> E1
P --> E2
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [tests/setup.ts:1-20](file://tests/setup.ts#L1-L20)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [tests/setup.ts:1-20](file://tests/setup.ts#L1-L20)

## Core Components
- Vitest configuration defines two projects: node (pure logic) and dom (UI/browser APIs). The DOM list is explicit to avoid silent environment changes. Coverage uses v8 with text/json/html reporters.
- Playwright configuration runs both new and legacy e2e suites, starts a dev server via webServer, and produces HTML/list/json reports.
- Shared test setup provides environment-agnostic matchers and mocks; DOM-only setup adds RTL cleanup, storage, Worker, rAF, performance, and web-vitals mocks.
- Scripts expose commands for running tests, coverage, benchmarks, and performance checks.

Key responsibilities:
- vitest.config.ts: project split, include/exclude globs, coverage, aliasing
- playwright.config.e2e.ts: browsers, timeouts, retries, reporter, webServer
- tests/setup-base.ts: global afterEach reset, custom matchers
- tests/setup-dom.ts: DOM mocks and utilities
- package.json: npm scripts for all test types and performance tasks

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [package.json:13-59](file://package.json#L13-L59)

## Architecture Overview
The testing architecture separates concerns by environment and purpose:
- Node project executes pure logic without DOM overhead
- DOM project renders React components and exercises browser APIs
- Playwright drives a real browser against a dev server for E2E flows
- Benchmarks and performance tests enforce budgets and regression guards

```mermaid
graph TB
A["Vitest Projects"] --> B["Node Environment"]
A --> C["DOM Environment (jsdom)"]
D["Playwright"] --> E["Dev Server (webServer)"]
F["Benchmarks & Perf Tests"] --> G["Budgets & Ratchets"]
H["CI Workflows"] --> A
H --> D
H --> F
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

**Section sources**
- [vitest.config.ts:36-149](file://vitest.config.ts#L36-L149)
- [tests/setup-dom.spec.ts:1-54](file://tests/setup-dom.spec.ts#L1-L54)

### CI/CD Pipeline Integration and Continuous Testing
- Package scripts provide commands for running tests, coverage, benchmarks, and e2e suites
- GitHub Actions workflows orchestrate quality, security, preview, and test validation steps
- Playwright generates HTML and JSON reports for artifact retention and review

Practices:
- Run Vitest unit/integration/perf suites on PRs
- Run Playwright e2e in CI with retries and trace capture on failure
- Publish coverage reports and benchmark baselines

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)
- [.github/workflows/test-workflows.yaml:198-250](file:.github/workflows/test-workflows.yaml#L198-L250)

## Dependency Analysis
Testing dependencies and relationships:
- Vitest orchestrates node and jsdom environments
- Playwright controls Chromium and interacts with the dev server
- Bench script invokes build/test/typecheck and records timings
- Integration tests depend on database client utilities and environment variables

```mermaid
graph LR
V["vitest.config.ts"] --> N["Node Env"]
V --> J["JS DOM Env"]
P["playwright.config.e2e.ts"] --> S["Dev Server"]
B["scripts/bench.mjs"] --> T["pnpm test/build/typecheck"]
I["integration tests"] --> D["db client"]
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)
- [app/lib/.server/db/client.ts:82-174](file://app/lib/.server/db/client.ts#L82-L174)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)
- [app/lib/.server/db/client.ts:82-174](file://app/lib/.server/db/client.ts#L82-L174)

## Performance Considerations
- Keep unit tests fast by avoiding DOM when unnecessary; rely on the node project for pure logic
- Use explicit DOM_TESTS to limit jsdom usage to UI-facing suites
- Enforce performance budgets in core journey tests to prevent regressions
- Use bench.mjs to track build/test/typecheck medians over time
- In Playwright, leverage reuseExistingServer and targeted selectors to reduce flakiness and improve speed

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Tests unexpectedly run in jsdom: ensure they are added to DOM_TESTS; otherwise they run in node and will fail on window/document access
- Missing DOM globals: add necessary mocks in tests/setup-dom.ts
- Flaky e2e tests: increase action/navigation timeouts selectively, capture traces/screenshots/videos on failure, and stabilize selectors
- Slow builds/tests: use warmup and optimizeDeps in vite config; keep dependency lists lean
- Database tests failing: verify DATABASE_URL and ensure migrations/bootstrap helpers run before tests

Debugging tips:
- Use --debug mode in Playwright for step-by-step execution
- Inspect HTML report from Playwright and JSON artifacts
- Review Vitest coverage reports to identify untested branches

**Section sources**
- [vitest.config.ts:36-149](file://vitest.config.ts#L36-L149)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [vite.config.ts:27-46](file://vite.config.ts#L27-L46)
- [app/lib/.server/db/client.ts:100-174](file://app/lib/.server/db/client.ts#L100-L174)

## Conclusion
This testing strategy balances speed, reliability, and coverage by separating environments, enforcing explicit DOM usage, and integrating performance budgets. Playwright validates user journeys against a real browser, while Vitest covers unit, integration, and performance concerns. CI pipelines automate these checks, and reporting tools support ongoing maintenance and improvement.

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

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [vite.config.ts:27-46](file://vite.config.ts#L27-L46)
- [vite.config.ts:87-188](file://vite.config.ts#L87-L188)