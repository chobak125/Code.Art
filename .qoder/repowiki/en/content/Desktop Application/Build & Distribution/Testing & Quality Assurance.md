# Testing & Quality Assurance

<cite>
**Referenced Files in This Document**
- [vitest.config.ts](file://vitest.config.ts)
- [tests/setup-base.ts](file://tests/setup-base.ts)
- [tests/setup-dom.ts](file://tests/setup-dom.ts)
- [playwright.config.e2e.ts](file://playwright.config.e2e.ts)
- [playwright.config.preview.ts](file://playwright.config.preview.ts)
- [package.json](file://package.json)
- [scripts/analyze-bundle.js](file://scripts/analyze-bundle.js)
- [scripts/check-performance-budgets.js](file://scripts/check-performance-budgets.js)
- [.performance-budgets.json](file://.performance-budgets.json)
- [vite.config.ts](file://vite.config.ts)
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

## Introduction
This document explains the testing and quality assurance setup for the project, covering unit testing with Vitest, component testing strategies, mock configurations for desktop-specific features, end-to-end testing with Playwright, performance testing, memory leak detection, bundle size validation, continuous integration patterns, automated pipelines, quality gates, debugging strategies, logging, and reporting.

## Project Structure
The testing infrastructure is organized into clear layers:
- Unit and component tests run under Vitest with two isolated environments (Node and jsdom).
- End-to-end tests run under Playwright with separate configurations for e2e and preview smoke tests.
- Performance budgets and bundle analysis are enforced via scripts and configuration files.
- Vite configuration isolates test runner concerns from the application build graph.

```mermaid
graph TB
subgraph "Unit & Component Tests"
VCFG["vitest.config.ts"]
BASE["tests/setup-base.ts"]
DOMSET["tests/setup-dom.ts"]
end
subgraph "E2E & Preview"
PE2E["playwright.config.e2e.ts"]
PPREV["playwright.config.preview.ts"]
end
subgraph "Performance & Bundle"
BUDGETS[".performance-budgets.json"]
ANALYZE["scripts/analyze-bundle.js"]
CHECKBUD["scripts/check-performance-budgets.js"]
end
subgraph "Build & Scripts"
PKG["package.json"]
VITE["vite.config.ts"]
end
VCFG --> BASE
VCFG --> DOMSET
PE2E --> PKG
PPREV --> PKG
ANALYZE --> BUDGETS
CHECKBUD --> BUDGETS
PKG --> VITE
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [package.json:1-247](file://package.json#L1-L247)
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [package.json:1-247](file://package.json#L1-L247)
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)

## Core Components
- Vitest dual-project setup separates pure logic (Node) from UI/browser-dependent tests (jsdom), ensuring faster runs and stricter environment contracts.
- Shared base setup provides cross-environment matchers and cleanup; DOM-only setup adds React Testing Library cleanup, storage mocks, Worker simulation, and web-vitals stubs.
- Playwright configurations cover both comprehensive e2e suites and preview smoke tests, with parallelism, retries, traces, screenshots, and video capture on failure.
- Performance budgets define ratcheting thresholds for core journeys, component rendering, streaming frame budgets, bundle sizes, and web vitals.
- Bundle analyzer and budget checker enforce size limits and CI quality gates.

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)

## Architecture Overview
The testing architecture integrates unit/component tests, e2e tests, and performance/bundle checks into a cohesive pipeline orchestrated by npm scripts and configuration files.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant NPM as "npm/pnpm scripts"
participant VT as "Vitest"
participant PW as "Playwright"
participant PERF as "Performance/Budget Scripts"
participant BUILD as "Vite Build"
Dev->>NPM : Run test suite or E2E
NPM->>VT : Execute unit/component tests
VT-->>Dev : Results + coverage
NPM->>PW : Execute e2e/preview tests
PW-->>Dev : Reports, traces, videos
NPM->>BUILD : Build app (if needed)
BUILD-->>PERF : Artifacts for analysis
PERF-->>Dev : Budget compliance report
```

**Diagram sources**
- [package.json:1-247](file://package.json#L1-L247)
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)

## Detailed Component Analysis

### Vitest Unit and Component Testing
- Two projects: Node for pure logic and jsdom for UI/browser-dependent code.
- Explicit file lists ensure deterministic assignment to environments.
- Base setup defines custom matchers and global resets; DOM setup adds RTL cleanup, localStorage, Worker, requestAnimationFrame, performance APIs, and web-vitals mocks.

```mermaid
flowchart TD
Start(["Test Runner Entry"]) --> LoadConfig["Load vitest.config.ts"]
LoadConfig --> Projects{"Which project?"}
Projects --> |node| NodeEnv["Environment: node<br/>Setup: tests/setup-base.ts"]
Projects --> |dom| DomEnv["Environment: jsdom<br/>Setup: tests/setup-base.ts + tests/setup-dom.ts"]
NodeEnv --> RunTests["Run pure logic tests"]
DomEnv --> RunTests
RunTests --> Report["Generate results and coverage"]
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)

### Mock Configurations for Desktop-Specific Features
- The DOM setup mocks Worker usage for syntax highlighting, simulating message events and HTML output to validate UI behavior without real workers.
- Web-vitals library is stubbed to emit synthetic metrics for performance assertions.
- LocalStorage is replaced with an in-memory store to isolate persistence across tests.

```mermaid
classDiagram
class WorkerMock {
+url : string
+postMessage(data)
+addEventListener(type, listener)
+removeEventListener()
+terminate()
}
class WebVitalsMock {
+onCLS(callback)
+onFID(callback)
+onLCP(callback)
+onFCP(callback)
+onTTFB(callback)
+onINP(callback)
}
class LocalStorageMock {
+getItem(key)
+setItem(key, value)
+removeItem(key)
+clear()
+length
+key(index)
}
WorkerMock <.. TestSuite : "used by"
WebVitalsMock <.. TestSuite : "used by"
LocalStorageMock <.. TestSuite : "used by"
```

**Diagram sources**
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)

**Section sources**
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)

### Playwright End-to-End Testing
- E2E configuration targets a comprehensive suite with Desktop Chrome, viewport settings, retries in CI, and artifacts like traces, screenshots, and videos.
- A separate preview configuration supports smoke tests against deployed previews with optional local server startup.

```mermaid
sequenceDiagram
participant CI as "CI Pipeline"
participant PW as "Playwright"
participant DEV as "Local Dev Server"
participant APP as "Application"
CI->>PW : Run e2e tests
PW->>DEV : Start dev server (webServer)
DEV-->>PW : App available at baseURL
PW->>APP : Navigate and interact
APP-->>PW : Responses and UI state
PW-->>CI : Reports, traces, screenshots, videos
```

**Diagram sources**
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)

**Section sources**
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)

### Performance Testing and Memory Leak Detection
- Performance budgets define thresholds for core journeys, component rendering, streaming frame budgets, and web vitals.
- Scripts analyze bundle sizes and check budget compliance, failing CI when thresholds are exceeded.
- DOM setup includes mocked performance APIs and web-vitals to enable deterministic performance assertions in tests.

```mermaid
flowchart TD
A["Collect Metrics"] --> B["Compare Against .performance-budgets.json"]
B --> C{"Within Tolerance?"}
C --> |Yes| D["Pass / Suggest Ratchet Down"]
C --> |No| E["Fail CI with Details"]
D --> F["Report Summary"]
E --> F
```

**Diagram sources**
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)

**Section sources**
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)

### Bundle Size Validation
- The bundle analyzer scans built artifacts, computes raw and gzipped sizes, matches bundles to budgets, and reports compliance.
- It exits non-zero on failures to enforce quality gates in CI.

```mermaid
flowchart TD
Start(["Start Analyzer"]) --> Scan["Scan build/client for JS bundles"]
Scan --> Sizes["Compute raw and gzipped sizes"]
Sizes --> Match["Match bundles to budgets"]
Match --> Report["Print totals and per-bundle status"]
Report --> Check{"Any over budget?"}
Check --> |Yes| Fail["Exit with error"]
Check --> |No| Pass["Exit success"]
```

**Diagram sources**
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)

**Section sources**
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)

### Continuous Integration Setup and Automated Pipelines
- Scripts expose commands for running unit, integration, performance, coverage, and e2e tests.
- Playwright configurations include retries and worker controls suitable for CI.
- Performance budget enforcement fails CI when thresholds are exceeded.

```mermaid
graph TB
Scripts["package.json scripts"] --> Unit["test:unit / test:integration / test:perf"]
Scripts --> Coverage["test:coverage"]
Scripts --> E2E["test:e2e / test:e2e:headed / test:e2e:debug"]
Scripts --> PerfAnalyze["perf:analyze / perf:check"]
E2E --> PWConf["playwright.config.e2e.ts"]
PWConf --> Artifacts["Reports, traces, screenshots, videos"]
PerfAnalyze --> Budgets[".performance-budgets.json"]
Budgets --> Gate["Quality Gates in CI"]
```

**Diagram sources**
- [package.json:1-247](file://package.json#L1-L247)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)

**Section sources**
- [package.json:1-247](file://package.json#L1-L247)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)

## Dependency Analysis
- Vitest configuration depends on shared base and DOM setups; it excludes e2e and preview tests to avoid runner overlap.
- Playwright configurations depend on package scripts for server lifecycle and use consistent device profiles.
- Performance scripts depend on the budgets JSON and build outputs.
- Vite configuration isolates test runner concerns from the application build graph, preventing plugin coupling.

```mermaid
graph LR
VCFG["vitest.config.ts"] --> BASE["tests/setup-base.ts"]
VCFG --> DOMSET["tests/setup-dom.ts"]
PKG["package.json"] --> PWCONF["playwright.config.e2e.ts"]
PKG --> PREVIEW["playwright.config.preview.ts"]
ANALYZE["scripts/analyze-bundle.js"] --> BUDGETS[".performance-budgets.json"]
CHECKBUD["scripts/check-performance-budgets.js"] --> BUDGETS
VITE["vite.config.ts"] -.separates.-> VCFG
```

**Diagram sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [tests/setup-base.ts:1-48](file://tests/setup-base.ts#L1-L48)
- [tests/setup-dom.ts:1-175](file://tests/setup-dom.ts#L1-L175)
- [package.json:1-247](file://package.json#L1-L247)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [playwright.config.preview.ts:1-35](file://playwright.config.preview.ts#L1-L35)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)

## Performance Considerations
- Use the Node project for fast, deterministic logic tests that do not require a DOM.
- Keep DOM tests minimal and explicit to avoid unnecessary overhead.
- Enforce performance budgets in CI to prevent regressions; leverage the 2% tolerance for measurement noise.
- Analyze bundle sizes regularly to keep main, vendor, and specialized bundles within limits.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- If unit tests fail unexpectedly due to missing globals, verify they belong in the DOM project list rather than widening the Node environment.
- For flaky e2e tests, inspect Playwright traces, screenshots, and videos; adjust timeouts and retries as needed.
- When performance checks fail, review the budget report and consider whether the metric genuinely regressed or if the budget should be ratcheted down after improvements.
- If bundle analysis errors occur, ensure the build directory exists and re-run the build before analyzing.

**Section sources**
- [vitest.config.ts:1-166](file://vitest.config.ts#L1-L166)
- [playwright.config.e2e.ts:1-59](file://playwright.config.e2e.ts#L1-L59)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)

## Conclusion
The project’s testing and quality assurance strategy combines strict environment separation, robust mocking, comprehensive e2e automation, and enforceable performance budgets. By leveraging dedicated configurations, scripts, and CI-friendly defaults, teams can maintain high reliability, predictable performance, and controlled bundle growth across iterations.