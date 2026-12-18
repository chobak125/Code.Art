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
- [tests/unit/phase15-design-adherence.spec.ts](file://tests/unit/phase15-design-adherence.spec.ts)
- [tests/unit/phase15-plan-research.spec.ts](file://tests/unit/phase15-plan-research.spec.ts)
- [tests/unit/phase15-plan-sections.spec.ts](file://tests/unit/phase15-plan-sections.spec.ts)
- [tests/unit/phase15-plan-section-route.spec.ts](file://tests/unit/phase15-plan-section-route.spec.ts)
- [tests/unit/phase15-build-stuck-state.spec.ts](file://tests/unit/phase15-build-stuck-state.spec.ts)
- [app/lib/orchestrator/plan-sections.ts](file://app/lib/orchestrator/plan-sections.ts)
- [app/lib/orchestrator/plan-research-contract.ts](file://app/lib/orchestrator/plan-research-contract.ts)
- [app/routes/api.plan.section.ts](file://app/routes/api.plan.section.ts)
- [app/lib/orchestrator/design-direction.ts](file://app/lib/orchestrator/design-direction.ts)
- [app/lib/quality/static-code-audit.ts](file://app/lib/quality/static-code-audit.ts)
- [app/lib/orchestrator/unified-build-pipeline.ts](file://app/lib/orchestrator/unified-build-pipeline.ts)
- [app/components/chat/Chat.client.tsx](file://app/components/chat/Chat.client.tsx)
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

Phase 15 extends the testing strategy with comprehensive coverage for design adherence rules, plan research subagents, section-scoped plan editing, secure API routing, and build stuck-state prevention. These tests enforce design system compliance, concurrent investigation orchestration, byte-safe plan merging, security boundaries around model access and database writes, and infrastructure guard logic that prevents auto-heal loops on container failures. The design adherence gate now implements a nuanced severity policy where component-level style drift is advisory (warning) while palette identity violations remain blocking (error), ensuring builds complete in a single fast pass without triggering full silent rewrites of every screen.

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
U3["Phase 15: Design adherence & plan features"]
U4["Build stuck-state contracts"]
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
V --> U3
V --> U4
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
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [tests/setup.ts:1-20](file://tests/setup.ts#L1-L20)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)

**Section sources**
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)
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
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)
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
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)

**Section sources**
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)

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
- [vitest.config.ts:36-93](file://vitest.config.ts#L36-L93)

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

### Phase 15 Build Stuck State Testing
Phase 15 introduces source-level contract tests that prevent build stuck-state regressions by validating critical infrastructure guard logic and build banner lifecycle management. These tests ensure the UI never freezes on "در حال آماده‌سازی..." after cancelled or failed build turns.

**Updated** The infrastructure guard logic prevents auto-heal loops on container failures by checking if `audit.staticPassed=true` and `audit.browserState==='unavailable'`, which indicates an infrastructure failure rather than a code defect. When this condition is met, the system displays an honest runtime message instead of dispatching auto-heal, preventing quota waste and UI freezing.

Key testing scenarios:
- Build banner lifecycle validation ensuring cancellation detection for both web-codex and desktop-codex paths
- Auto-heal infrastructure guard positioning verification ensuring the guard sits before heal dispatch decision
- Stream recovery progress event emission before silent polling loop begins
- Banner clearing on every build error path including both catch blocks

```mermaid
flowchart TD
A["Build Result"] --> B{"Was Cancelled?"}
B --> |Yes| C["Skip Quality Gate"]
B --> |No| D{"Static Audit Passed?"}
D --> |No| E["Auto-Heal Decision"]
D --> |Yes| F{"Browser Available?"}
F --> |No| G["Infrastructure Guard"]
F --> |Yes| E
G --> H["Show Honest Message"]
G --> I["Clear Build Stage"]
G --> J["Return Without Healing"]
E --> K["evaluateAutoHealAttempt"]
K --> L{"Should Heal?"}
L --> |Yes| M["Send Heal Prompt"]
L --> |No| N["Clear Build Stage"]
```

**Diagram sources**
- [tests/unit/phase15-build-stuck-state.spec.ts:1-68](file://tests/unit/phase15-build-stuck-state.spec.ts#L1-L68)
- [app/components/chat/Chat.client.tsx:460-524](file://app/components/chat/Chat.client.tsx#L460-L524)

**Section sources**
- [tests/unit/phase15-build-stuck-state.spec.ts:1-68](file://tests/unit/phase15-build-stuck-state.spec.ts#L1-L68)
- [app/components/chat/Chat.client.tsx:460-524](file://app/components/chat/Chat.client.tsx#L460-L524)

### Phase 15 Design Adherence Testing
Phase 15 introduces comprehensive design adherence testing that enforces design system compliance through static code analysis with a nuanced severity policy. The design adherence gate catches violations like hardcoded colors, inline style overrides, reimplemented UI primitives, and missing identity application, but treats component-level style drift as advisory warnings rather than blocking errors.

**Updated** The severity policy distinguishes between component-level style drift (advisory warning) and palette identity violations (blocking error). This ensures builds complete in a single fast pass without triggering full silent rewrites of every screen, while still preventing generic scaffold look.

Key testing patterns:
- Four audit codes with distinct severities: off-token-color (warning), inline-style-override (warning), reimplemented-ui-primitive (warning), identity-not-applied (error)
- Scoped auditing that only inspects changed files to prevent project-wide refactoring demands
- Exemption system with mandatory reasons for legitimate color usage
- Auto-heal integration that routes only blocking palette errors to the repair turn, excluding advisory component drift
- Post-build audit enforcement that fails builds only on identity-not-applied errors

```mermaid
flowchart TD
A["Static Code Audit"] --> B{"Design Direction Locked?"}
B --> |Yes| C["Run Design Rules"]
B --> |No| D["Skip Design Rules"]
C --> E["Check Hardcoded Colors"]
C --> F["Check Inline Styles"]
C --> G["Check UI Primitives"]
C --> H["Check Identity Application"]
E --> I["Warning Severity"]
F --> I
G --> I
H --> J["Error Severity"]
I --> K["Advisory Findings"]
J --> L["Blocking Findings"]
K --> M["Build Passes"]
L --> N["Auto-Heal Repair Turn"]
M --> O["Single Fast Pass"]
N --> P["Palette Fix Only"]
```

**Diagram sources**
- [tests/unit/phase15-design-adherence.spec.ts:1-419](file://tests/unit/phase15-design-adherence.spec.ts#L1-L419)
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)

**Section sources**
- [tests/unit/phase15-design-adherence.spec.ts:1-419](file://tests/unit/phase15-design-adherence.spec.ts#L1-L419)
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)

### Phase 15 Plan Research Subagent Testing
Phase 15 adds comprehensive testing for pre-plan research subagents that run concurrent investigations with strict bounds and traceability guarantees.

Critical testing scenarios:
- Concurrent investigation execution with peak concurrency tracking
- Soft failure handling when search providers fail
- Timeout enforcement for hanging investigations
- Evidence traceability ensuring agents only cite shown URLs
- Prompt budget enforcement to prevent context overflow
- Workspace investigator safety checks against empty workspaces

```mermaid
flowchart TD
A["Research Planner"] --> B{"Agents Selected?"}
B --> |Yes| C["Launch Concurrent Investigations"]
B --> |No| D["Return Empty Report"]
C --> E["Domain Researcher"]
C --> F["Technical Benchmark Researcher"]
C --> G["Workspace Investigator"]
E --> H["Search Results"]
F --> H
G --> I["Workspace Snapshot"]
H --> J["Evidence Validation"]
I --> J
J --> K["Synthesis & Budget Cap"]
K --> L["Traceable Findings"]
```

**Diagram sources**
- [tests/unit/phase15-plan-research.spec.ts:1-339](file://tests/unit/phase15-plan-research.spec.ts#L1-L339)

**Section sources**
- [tests/unit/phase15-plan-research.spec.ts:1-339](file://tests/unit/phase15-plan-research.spec.ts#L1-L339)

### Phase 15 Section-Scoped Plan Editing Testing
Phase 15 implements deterministic section-scoped plan editing with byte-for-byte verification guarantees. The testing suite proves that comments on one heading change only that specific heading.

Core testing focuses on:
- Deterministic section ID generation based on document order
- Byte-for-byte preservation of untouched sections
- Forgery detection for malicious section lists
- Stable re-merge operations for preview/commit consistency
- Heading level validation to preserve document outline
- Prompt scoping to limit model context to single sections

```mermaid
flowchart TD
A["Original Plan"] --> B["Split Sections"]
B --> C["Target Section"]
C --> D["Model Revision"]
D --> E["Normalize & Validate"]
E --> F["Merge with Verification"]
F --> G{"Byte-Safe?"}
G --> |Yes| H["New Plan"]
G --> |No| I["Reject & Return Original"]
H --> J["Verify Untouched Sections"]
```

**Diagram sources**
- [tests/unit/phase15-plan-sections.spec.ts:1-316](file://tests/unit/phase15-plan-sections.spec.ts#L1-L316)

**Section sources**
- [tests/unit/phase15-plan-sections.spec.ts:1-316](file://tests/unit/phase15-plan-sections.spec.ts#L1-L316)

### Phase 15 Secure API Route Testing
Phase 15 adds comprehensive security testing for the plan section route, proving critical security boundaries around authentication, authorization, rate limiting, and database access.

Security testing covers:
- Request method validation before any processing
- Authentication failures without side effects
- Schema validation with proper error responses
- Database availability checks before mutations
- Per-owner rate limiting before model channel access
- Stale revision detection to prevent race conditions
- Section ID validation against current revision
- Preview mode isolation from database writes
- Commit mode deterministic merge verification
- Forgery detection for malicious payloads

```mermaid
flowchart TD
A["Request"] --> B{"Method Valid?"}
B --> |No| C["405 Method Not Allowed"]
B --> |Yes| D{"Auth OK?"}
D --> |No| E["401 Unauthorized"]
D --> |Yes| F{"Schema Valid?"}
F --> |No| G["400 Bad Request"]
F --> |Yes| H{"DB Available?"}
H --> |No| I["503 Service Unavailable"]
H --> |Yes| J{"Rate Limit OK?"}
J --> |No| K["429 Too Many Requests"]
J --> |Yes| L{"Revision Valid?"}
L --> |No| M["409 Conflict"]
L --> |Yes| N["Process Request"]
N --> O{"Mode?"}
O --> |Preview| P["Model Channel Only"]
O --> |Commit| Q["Database Write"]
```

**Diagram sources**
- [tests/unit/phase15-plan-section-route.spec.ts:1-542](file://tests/unit/phase15-plan-section-route.spec.ts#L1-L542)

**Section sources**
- [tests/unit/phase15-plan-section-route.spec.ts:1-542](file://tests/unit/phase15-plan-section-route.spec.ts#L1-L542)

### Corpus-Driven Quality Evaluation Infrastructure
Phase 14 adds a frozen corpus-driven evaluation layer that scores real product output rather than asserting prompt strings.

Key elements:
- Rubric dimensions: requestFit, functionalCorrectness, visualQuality, preservationAndScopeControl, verificationIntegrity, accessibilityResponsiveRtl
- Thresholds define minimum weighted score per scenario, minimum functional correctness, minimum verification integrity, maximum hard-gate violations, and required pass rates for overall and held-out sets
- Evidence captures engine type, availability, prompt, resolved model, provider, latency, initial/final file manifests, sanitized diff, primary flow result, dimension scores, hard gate failures, completion state, verification states, and event count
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
- Phase 15 design adherence tests depend on static code audit implementation with severity-based filtering
- Phase 15 build stuck-state tests depend on Chat.client.tsx infrastructure guard logic and stream recovery implementation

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
PH15["Phase 15 tests"] --> DS["design adherence"]
PH15 --> PR["plan research"]
PH15 --> PS["plan sections"]
PH15 --> PA["plan API route"]
PH15 --> BS["build stuck-state"]
DS --> SA["static-code-audit.ts"]
SA --> SD["severity policy"]
SD --> AW["auto-heal routing"]
BS --> CC["Chat.client.tsx"]
CC --> IG["infrastructure guard"]
IG --> AH["auto-heal decision"]
```

**Diagram sources**
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)
- [app/lib/.server/db/client.ts:82-174](file://app/lib/.server/db/client.ts#L82-L174)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)
- [tests/unit/phase15-build-stuck-state.spec.ts:1-68](file://tests/unit/phase15-build-stuck-state.spec.ts#L1-L68)
- [app/components/chat/Chat.client.tsx:460-524](file://app/components/chat/Chat.client.tsx#L460-L524)

**Section sources**
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [scripts/bench.mjs:1-74](file://scripts/bench.mjs#L1-L74)
- [app/lib/.server/db/client.ts:82-174](file://app/lib/.server/db/client.ts#L82-L174)
- [app/lib/quality/corpus-scoring.ts:1-574](file://app/lib/quality/corpus-scoring.ts#L1-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:219-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L219-L641)
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)
- [tests/unit/phase15-build-stuck-state.spec.ts:1-68](file://tests/unit/phase15-build-stuck-state.spec.ts#L1-L68)
- [app/components/chat/Chat.client.tsx:460-524](file://app/components/chat/Chat.client.tsx#L460-L524)

## Performance Considerations
- Keep unit tests fast by avoiding DOM when unnecessary; rely on the node project for pure logic
- Use explicit DOM_TESTS to limit jsdom usage to UI-facing suites
- Enforce performance budgets in core journey tests to prevent regressions
- Use bench.mjs to track build/test/typecheck medians over time
- In Playwright, leverage reuseExistingServer and targeted selectors to reduce flakiness and improve speed
- Corpus scoring is deterministic and lightweight; heavy execution belongs to integration and E2E runners
- Cross-engine parity checks compare event vocabulary and sequence equality, which is fast but should be scoped to frozen scenarios
- Design adherence tests benefit from scoped file inspection to avoid scanning entire projects unnecessarily
- Build stuck-state tests are source-level contract tests that read files directly, making them fast and deterministic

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
- Design adherence test failures: verify severity assignments (warning vs error), scope path filtering, and auto-heal routing logic
- Build stuck-state test failures: verify infrastructure guard positioning relative to auto-heal decision, cancellation detection logic, and banner clearing on error paths

Debugging tips:
- Use --debug mode in Playwright for step-by-step execution
- Inspect HTML report from Playwright and JSON artifacts
- Review Vitest coverage reports to identify untested branches
- Compare corpus report parityDivergences array to locate engine mismatches
- Validate QUALITY_EVALUATION_SET.json structure before running live corpus execution
- Check static code audit severity assignments for design adherence issues
- Verify formatStaticAuditForAutoHeal filters only blocking errors for repair turns
- Inspect Chat.client.tsx infrastructure guard placement to ensure it precedes evaluateAutoHealAttempt calls

**Section sources**
- [vitest.config.ts:36-149](file://vitest.config.ts#L36-L149)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [vite.config.ts:27-46](file://vite.config.ts#L27-L46)
- [app/lib/.server/db/client.ts:100-174](file://app/lib/.server/db/client.ts#L100-L174)
- [app/lib/quality/corpus-scoring.ts:235-574](file://app/lib/quality/corpus-scoring.ts#L235-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:361-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L361-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:1-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L1-L191)
- [app/lib/quality/static-code-audit.ts:491-531](file://app/lib/quality/static-code-audit.ts#L491-L531)
- [tests/unit/phase15-build-stuck-state.spec.ts:53-66](file://tests/unit/phase15-build-stuck-state.spec.ts#L53-L66)
- [app/components/chat/Chat.client.tsx:470-499](file://app/components/chat/Chat.client.tsx#L470-L499)

## Conclusion
This testing strategy balances speed, reliability, and coverage by separating environments, enforcing explicit DOM usage, integrating performance budgets, and adding corpus-driven quality evaluation. Playwright validates user journeys against a real browser, while Vitest covers unit, integration, and performance concerns. Phase 14 introduces frozen corpus scoring, disposable workspace provisioning, E2E product-path validation, and cross-engine parity contracts for API, Web Codex, and Desktop Codex engines. Phase 15 extends the strategy with comprehensive design adherence testing featuring a nuanced severity policy where component-level style drift is advisory (warning) while palette identity violations remain blocking (error), concurrent plan research subagents, byte-safe section editing, secure API routing, and build stuck-state prevention through infrastructure guard logic. The advisory policy ensures builds complete in a single fast pass without triggering full silent rewrites of every screen, while still maintaining design system compliance. The infrastructure guard prevents auto-heal loops on container failures by displaying honest runtime messages instead of burning quota on impossible repairs. CI pipelines automate these checks, and reporting tools support ongoing maintenance and improvement. Quality claims remain grounded in real execution evidence and strict acceptance thresholds.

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
- Design adherence severity policy:
  - Component-level style drift (off-token-color, inline-style-override, reimplemented-ui-primitive): warning severity, build passes
  - Palette identity violations (identity-not-applied): error severity, build fails
  - Auto-heal routing: only blocking errors enter repair turn, advisory findings excluded
- Build stuck-state prevention:
  - Infrastructure guard checks `audit.staticPassed && audit.browserState === 'unavailable'` before auto-heal decision
  - Cancellation detection for exitCode 130 prevents quality gate execution
  - Banner clearing on all error paths prevents UI freezing
  - Stream recovery emits progress events before polling loops

**Section sources**
- [vitest.config.ts:1-168](file://vitest.config.ts#L1-L168)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [vite.config.ts:27-46](file://vite.config.ts#L27-L46)
- [vite.config.ts:87-188](file://vite.config.ts#L87-L188)
- [app/lib/quality/corpus-scoring.ts:176-574](file://app/lib/quality/corpus-scoring.ts#L176-L574)
- [app/lib/.server/llm/benchmark-parity.spec.ts:232-641](file://app/lib/.server/llm/benchmark-parity.spec.ts#L232-L641)
- [docs/remediation/QUALITY_EVALUATION_SET.json:39-191](file://docs/remediation/QUALITY_EVALUATION_SET.json#L39-L191)
- [app/lib/quality/static-code-audit.ts:352-489](file://app/lib/quality/static-code-audit.ts#L352-L489)
- [app/lib/quality/static-code-audit.ts:491-531](file://app/lib/quality/static-code-audit.ts#L491-L531)
- [tests/unit/phase15-build-stuck-state.spec.ts:17-66](file://tests/unit/phase15-build-stuck-state.spec.ts#L17-L66)
- [app/components/chat/Chat.client.tsx:470-524](file://app/components/chat/Chat.client.tsx#L470-L524)