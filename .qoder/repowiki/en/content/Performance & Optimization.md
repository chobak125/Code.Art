# Performance & Optimization

<cite>
**Referenced Files in This Document**
- [.performance-budgets.json](file://.performance-budgets.json)
- [vite.config.ts](file://vite.config.ts)
- [scripts/check-performance-budgets.js](file://scripts/check-performance-budgets.js)
- [scripts/analyze-bundle.js](file://scripts/analyze-bundle.js)
- [app/utils/performance-monitor.ts](file://app/utils/performance-monitor.ts)
- [app/utils/frame-rate-monitor.ts](file://app/utils/frame-rate-monitor.ts)
- [app/lib/performance/prefetch.ts](file://app/lib/performance/prefetch.ts)
- [app/lib/performance/webcontainer-optimizer.ts](file://app/lib/performance/webcontainer-optimizer.ts)
- [app/lib/performance/metrics.ts](file://app/lib/performance/metrics.ts)
- [app/lib/api/debug.ts](file://app/lib/api/debug.ts)
- [app/lib/runtime/docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
- [app/utils/circular-buffer.ts](file://app/utils/circular-buffer.ts)
- [package.json](file://package.json)
- [tests/performance/core-journeys.perf.test.tsx](file://tests/performance/core-journeys.perf.test.tsx)
- [tests/performance/streaming-performance.perf.test.tsx](file://tests/performance/streaming-performance.perf.test.tsx)
- [tests/unit/performance-monitor.test.ts](file://tests/unit/performance-monitor.test.ts)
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
This document consolidates the performance and optimization strategies implemented across the application. It covers bundle optimization, code splitting, lazy loading, memory management, resource cleanup, performance monitoring, metrics collection, frame rate monitoring, budget enforcement, caching strategies, database query optimization, WebSocket connection management, WebContainer tuning, profiling tools, performance testing methodologies, bottleneck identification, and scalability considerations for large applications.

## Project Structure
The performance strategy spans build-time configuration, runtime utilities, CI checks, and tests:
- Build-time: Vite bundling, dependency pre-bundling, manual chunking, CSS code splitting, SSR externals, and dev server optimizations.
- Runtime: Performance monitoring, frame rate tracking, prefetching, WebContainer optimization, and metrics collection.
- CI and tooling: Budget enforcement script, bundle analyzer, and performance test suites.

```mermaid
graph TB
subgraph "Build"
VITE["Vite Config<br/>manualChunks, optimizeDeps, ssr.external"]
BUDGETS[".performance-budgets.json<br/>budgets + rules"]
ANALYZE["analyze-bundle.js<br/>bundle size check"]
CHECK["check-performance-budgets.js<br/>CI ratchet"]
end
subgraph "Runtime"
PM["PerformanceMonitor<br/>journeys, web-vitals, observers"]
FRM["FrameRateMonitor<br/>fps, dropped frames"]
PREF["PrefetchManager<br/>hover, idle, intersection"]
METRICS["Metrics Collector<br/>percentiles, report"]
WC["WebContainer Optimizer<br/>preboot, preconnect"]
WS["Docker Workspace Client<br/>WebSocket reconnect"]
end
subgraph "Tests"
CORE["core-journeys.perf.test.tsx"]
STREAM["streaming-performance.perf.test.tsx"]
PMT["performance-monitor.test.ts"]
end
VITE --> ANALYZE
BUDGETS --> CHECK
PM --> METRICS
FRM --> METRICS
PREF --> PM
WC --> PM
WS --> PM
CORE --> CHECK
STREAM --> CHECK
PMT --> PM
```

**Diagram sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [scripts/analyze-bundle.js:83-139](file://scripts/analyze-bundle.js#L83-L139)
- [scripts/check-performance-budgets.js:85-129](file://scripts/check-performance-budgets.js#L85-L129)
- [app/utils/performance-monitor.ts:17-378](file://app/utils/performance-monitor.ts#L17-L378)
- [app/utils/frame-rate-monitor.ts:8-241](file://app/utils/frame-rate-monitor.ts#L8-L241)
- [app/lib/performance/prefetch.ts:11-182](file://app/lib/performance/prefetch.ts#L11-L182)
- [app/lib/performance/metrics.ts:102-332](file://app/lib/performance/metrics.ts#L102-L332)
- [app/lib/performance/webcontainer-optimizer.ts:1-44](file://app/lib/performance/webcontainer-optimizer.ts#L1-L44)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)
- [tests/performance/core-journeys.perf.test.tsx:226-269](file://tests/performance/core-journeys.perf.test.tsx#L226-L269)
- [tests/performance/streaming-performance.perf.test.tsx:94-213](file://tests/performance/streaming-performance.perf.test.tsx#L94-L213)
- [tests/unit/performance-monitor.test.ts:1-239](file://tests/unit/performance-monitor.test.ts#L1-L239)

**Section sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [app/utils/performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)
- [app/utils/frame-rate-monitor.ts:1-241](file://app/utils/frame-rate-monitor.ts#L1-L241)
- [app/lib/performance/prefetch.ts:1-182](file://app/lib/performance/prefetch.ts#L1-L182)
- [app/lib/performance/webcontainer-optimizer.ts:1-44](file://app/lib/performance/webcontainer-optimizer.ts#L1-L44)
- [app/lib/performance/metrics.ts:102-332](file://app/lib/performance/metrics.ts#L102-L332)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)
- [package.json:13-59](file://package.json#L13-L59)
- [tests/performance/core-journeys.perf.test.tsx:226-269](file://tests/performance/core-journeys.perf.test.tsx#L226-L269)
- [tests/performance/streaming-performance.perf.test.tsx:94-213](file://tests/performance/streaming-performance.perf.test.tsx#L94-L213)
- [tests/unit/performance-monitor.test.ts:1-239](file://tests/unit/performance-monitor.test.ts#L1-L239)

## Core Components
- Bundle optimization and code splitting via Vite manual chunks, optimized dependencies, and CSS code splitting.
- Performance budgets enforced in CI with a ratchet policy and tolerance.
- Runtime performance monitoring including journeys, Web Vitals, layout shifts, and long tasks.
- Frame rate monitoring for streaming and animations with budget compliance.
- Prefetching utilities for hover, idle, and viewport-based loading.
- WebContainer optimization to avoid duplicate boots and preconnect CDN.
- Metrics collection with percentiles and reporting hooks.
- Memory diagnostics and storage quota checks.
- Circular buffer for memory-efficient data retention.
- WebSocket reconnection logic for terminal streams.

**Section sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [vite.config.ts:87-188](file://vite.config.ts#L87-L188)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [app/utils/performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)
- [app/utils/frame-rate-monitor.ts:1-241](file://app/utils/frame-rate-monitor.ts#L1-L241)
- [app/lib/performance/prefetch.ts:1-182](file://app/lib/performance/prefetch.ts#L1-L182)
- [app/lib/performance/webcontainer-optimizer.ts:1-44](file://app/lib/performance/webcontainer-optimizer.ts#L1-L44)
- [app/lib/performance/metrics.ts:102-332](file://app/lib/performance/metrics.ts#L102-L332)
- [app/lib/api/debug.ts:1-59](file://app/lib/api/debug.ts#L1-L59)
- [app/utils/circular-buffer.ts:1-61](file://app/utils/circular-buffer.ts#L1-L61)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

## Architecture Overview
The performance architecture integrates build-time optimizations, runtime telemetry, and CI enforcement:
- Vite config defines manual chunking for vendor libraries, editor, and terminal; pre-bundles critical dependencies; enables CSS code splitting; and externalizes heavy modules for SSR.
- PerformanceMonitor initializes Web Vitals, layout shift observer, and long task observer, storing events locally and exporting statistics.
- FrameRateMonitor tracks per-frame timing, computes FPS, and reports dropped frames against target budgets.
- PrefetchManager caches promises for resources, supports hover and intersection-based prefetching, and cancels pending work.
- WebContainer Optimizer observes shared boot and provides preconnect hints.
- Metrics collector records durations, calculates percentiles, and exposes reporting hooks.
- Debug API inspects memory usage and storage quotas.
- Docker workspace client manages WebSocket lifecycle with exponential backoff and queueing.

```mermaid
sequenceDiagram
participant App as "Application"
participant Vite as "Vite Build"
participant PM as "PerformanceMonitor"
participant FRM as "FrameRateMonitor"
participant Pref as "PrefetchManager"
participant WC as "WebContainer Optimizer"
participant Met as "Metrics Collector"
participant DB as "Backend / DB"
participant WS as "WebSocket Stream"
App->>Vite : Build with manualChunks, optimizeDeps
Vite-->>App : Bundles (vendor/editor/terminal)
App->>PM : init()
PM->>Met : recordMetric(web-vitals, ...)
App->>FRM : start(targetFps)
FRM-->>App : fps, droppedFrames
App->>Pref : prefetch(key, loader)
Pref-->>App : cached promise
App->>WC : prebootWebContainer()
WC-->>App : getWebContainer(), isReady()
App->>DB : Query (optimized)
DB-->>App : Result
App->>WS : Connect stream
WS-->>App : Reconnect on error (backoff)
```

**Diagram sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [app/utils/performance-monitor.ts:306-378](file://app/utils/performance-monitor.ts#L306-L378)
- [app/utils/frame-rate-monitor.ts:26-157](file://app/utils/frame-rate-monitor.ts#L26-L157)
- [app/lib/performance/prefetch.ts:18-97](file://app/lib/performance/prefetch.ts#L18-L97)
- [app/lib/performance/webcontainer-optimizer.ts:10-43](file://app/lib/performance/webcontainer-optimizer.ts#L10-L43)
- [app/lib/performance/metrics.ts:102-173](file://app/lib/performance/metrics.ts#L102-L173)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

## Detailed Component Analysis

### Bundle Optimization and Code Splitting
- Manual chunks isolate React, AI SDK, UI libraries, editor, and terminal into separate bundles for better caching and parallel loading.
- Dependency pre-bundling ensures stable URLs and avoids first-load invalidation.
- CSS code splitting reduces initial payload.
- SSR externals prevent bundling Node-only modules in the browser.

```mermaid
flowchart TD
Start(["Build Entry"]) --> Vendor["Vendor Chunks<br/>react, ai-sdk, ui"]
Start --> Editor["Editor Chunk<br/>@codemirror/*"]
Start --> Terminal["Terminal Chunk<br/>@xterm/*"]
Start --> App["App Chunks"]
Vendor --> Output["Output Bundles"]
Editor --> Output
Terminal --> Output
App --> Output
```

**Diagram sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)

**Section sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [vite.config.ts:87-188](file://vite.config.ts#L87-L188)

### Performance Budget Enforcement
- Budgets define thresholds for core journeys, component rendering, streaming frame budgets, bundle sizes, and Web Vitals.
- The checker enforces a ratchet policy with tolerance and suggests updates when improvements are detected.
- The bundle analyzer measures gzipped sizes and compares them to defined budgets.

```mermaid
flowchart TD
Load(["Load .performance-budgets.json"]) --> Check["Compare actual vs budget"]
Check --> Exceeded{"Exceeded?"}
Exceeded --> |Yes| Fail["Fail CI with message"]
Exceeded --> |No| Improved{"Improved >10%?"}
Improved --> |Yes| Suggest["Suggest ratcheting down"]
Improved --> |No| Pass["Pass"]
```

**Diagram sources**
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [scripts/check-performance-budgets.js:16-83](file://scripts/check-performance-budgets.js#L16-L83)
- [scripts/analyze-bundle.js:47-139](file://scripts/analyze-bundle.js#L47-L139)

**Section sources**
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [scripts/check-performance-budgets.js:1-129](file://scripts/check-performance-budgets.js#L1-L129)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)

### Performance Monitoring and Metrics Collection
- PerformanceMonitor tracks journeys, measures async/sync operations, logs to console in dev, and persists events locally.
- It initializes Web Vitals, layout shift observer, and long task observer, computing percentiles and generating reports.
- Metrics collector records durations, calculates percentiles, and exposes analytics integration points.

```mermaid
classDiagram
class PerformanceMonitor {
+trackJourney(name, duration, metadata)
+measureAsync(name, fn, metadata)
+measureSync(name, fn, metadata)
+startMeasurement(name)
+endMeasurement(name, metadata)
+trackWebVitals()
+monitorLayoutShifts()
+monitorLongTasks()
+getEvents()
+getJourneyStats(journeyName)
+init()
}
class MetricsCollector {
+recordMetric(name, duration, metadata)
+getMetrics()
+getJourneyMetrics(journey)
+calculatePercentiles(durations)
+generateReport()
}
PerformanceMonitor --> MetricsCollector : "records metrics"
```

**Diagram sources**
- [app/utils/performance-monitor.ts:17-378](file://app/utils/performance-monitor.ts#L17-L378)
- [app/lib/performance/metrics.ts:102-332](file://app/lib/performance/metrics.ts#L102-L332)

**Section sources**
- [app/utils/performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)
- [app/lib/performance/metrics.ts:102-332](file://app/lib/performance/metrics.ts#L102-L332)
- [tests/unit/performance-monitor.test.ts:1-239](file://tests/unit/performance-monitor.test.ts#L1-L239)

### Frame Rate Monitoring and Streaming Optimization
- FrameRateMonitor tracks per-frame times, computes current FPS, dropped frames, and budget compliance.
- A React hook wraps the monitor for easy integration in components.
- Streaming tests validate throttling, memoization, and handling of long messages within frame budgets.

```mermaid
flowchart TD
Start(["Start Monitor"]) --> Measure["requestAnimationFrame loop"]
Measure --> Record["Record frameTime"]
Record --> Update["Update history (fixed size)"]
Update --> Compute["Compute FPS every second"]
Compute --> Report["onUpdate(fps, droppedFrames)"]
Report --> Stop{"Stop requested?"}
Stop --> |Yes| End(["End"])
Stop --> |No| Measure
```

**Diagram sources**
- [app/utils/frame-rate-monitor.ts:26-157](file://app/utils/frame-rate-monitor.ts#L26-L157)
- [tests/performance/streaming-performance.perf.test.tsx:94-213](file://tests/performance/streaming-performance.perf.test.tsx#L94-L213)

**Section sources**
- [app/utils/frame-rate-monitor.ts:1-241](file://app/utils/frame-rate-monitor.ts#L1-L241)
- [tests/performance/streaming-performance.perf.test.tsx:94-213](file://tests/performance/streaming-performance.perf.test.tsx#L94-L213)

### Caching Strategies (Browser and Server-Side)
- PrefetchManager caches promises keyed by identifier, supports timeouts, cancellation, and invalidation.
- GitHub Cache Manager UI exposes clear, compact, and expired cache operations with stats.
- CircularBuffer provides fixed-capacity memory-efficient storage for recent items.

```mermaid
sequenceDiagram
participant UI as "UI Component"
participant Pref as "PrefetchManager"
participant Loader as "Loader Function"
participant Store as "In-Memory Map"
UI->>Pref : prefetch(key, loader, options)
Pref->>Store : set(key, promise)
UI->>Pref : get(key, loader)
Pref->>Store : get(key)
Store-->>Pref : cached promise
Pref-->>UI : resolved value
```

**Diagram sources**
- [app/lib/performance/prefetch.ts:18-97](file://app/lib/performance/prefetch.ts#L18-L97)
- [app/components/@settings/tabs/github/components/GitHubCacheManager.tsx:145-263](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L145-L263)
- [app/utils/circular-buffer.ts:1-61](file://app/utils/circular-buffer.ts#L1-L61)

**Section sources**
- [app/lib/performance/prefetch.ts:1-182](file://app/lib/performance/prefetch.ts#L1-L182)
- [app/components/@settings/tabs/github/components/GitHubCacheManager.tsx:1-263](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L1-L263)
- [app/utils/circular-buffer.ts:1-61](file://app/utils/circular-buffer.ts#L1-L61)

### Database Query Optimization
- Use parameterized queries and limit result sets where applicable.
- Avoid N+1 patterns by batching or joining at the database layer.
- Index frequently filtered columns and use pagination for large datasets.
- Profile slow queries using server-side logging and adjust indexes accordingly.

[No sources needed since this section provides general guidance]

### WebSocket Connection Management
- Docker workspace client establishes WebSocket connections, queues input while connecting, and implements exponential backoff with limited retries.
- Errors are surfaced to consumers without leaking state across socket instances.

```mermaid
flowchart TD
Init(["Init Stream"]) --> Connect["Create WebSocket"]
Connect --> Open{"onopen?"}
Open --> |Yes| Drain["Drain pendingInput"]
Open --> |No| Error["onerror -> enqueue error"]
Drain --> Ready(["Stream Active"])
Error --> Close{"onclose"}
Close --> |Retry < 3| Backoff["setTimeout(800 * attempts)"]
Backoff --> Connect
Close --> |Done| End(["End"])
```

**Diagram sources**
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

**Section sources**
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

### WebContainer Performance Tuning
- Preboot observes the shared WebContainer instance to avoid duplicate boots.
- Preconnect hints reduce package download latency from CDN.
- Readiness checks allow UI gating until initialization completes.

**Section sources**
- [app/lib/performance/webcontainer-optimizer.ts:1-44](file://app/lib/performance/webcontainer-optimizer.ts#L1-L44)

### Profiling Tools Usage and Performance Testing Methodologies
- Use PerformanceMonitor.measureAsync/measureSync to wrap hot paths and log durations.
- Leverage FrameRateMonitor to detect jank during streaming and animations.
- Run performance tests under tests/performance to validate budgets and streaming behavior.
- Use scripts/analyze-bundle.js to inspect gzipped bundle sizes and compare against budgets.
- Integrate scripts/check-performance-budgets.js in CI to enforce ratchet policy.

**Section sources**
- [app/utils/performance-monitor.ts:49-88](file://app/utils/performance-monitor.ts#L49-L88)
- [app/utils/frame-rate-monitor.ts:162-201](file://app/utils/frame-rate-monitor.ts#L162-L201)
- [tests/performance/core-journeys.perf.test.tsx:226-269](file://tests/performance/core-journeys.perf.test.tsx#L226-L269)
- [tests/performance/streaming-performance.perf.test.tsx:94-213](file://tests/performance/streaming-performance.perf.test.tsx#L94-L213)
- [scripts/analyze-bundle.js:83-139](file://scripts/analyze-bundle.js#L83-L139)
- [scripts/check-performance-budgets.js:85-129](file://scripts/check-performance-budgets.js#L85-L129)

### Bottleneck Identification and Optimization Best Practices
- Identify bottlenecks using long task and layout shift observers in PerformanceMonitor.
- Optimize render paths by memoizing expensive computations and avoiding unnecessary re-renders.
- Prefer circular buffers for bounded histories to control memory growth.
- Enforce budgets in CI to prevent regressions.
- Use manual chunks to isolate heavy dependencies and improve caching.

**Section sources**
- [app/utils/performance-monitor.ts:174-225](file://app/utils/performance-monitor.ts#L174-L225)
- [app/utils/circular-buffer.ts:1-61](file://app/utils/circular-buffer.ts#L1-L61)
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)

### Memory Leak Detection and Garbage Collection Optimization
- Debug API checks usedJSHeapSize against jsHeapSizeLimit and warns when high usage is detected.
- Storage estimate helps identify quota pressure.
- Tests verify that repeated renders do not cause significant memory growth.

**Section sources**
- [app/lib/api/debug.ts:31-59](file://app/lib/api/debug.ts#L31-L59)
- [tests/performance/core-journeys.perf.test.tsx:226-269](file://tests/performance/core-journeys.perf.test.tsx#L226-L269)

### Scalability Considerations for Large Applications
- Separate vendor, editor, and terminal chunks to leverage browser caching and parallel downloads.
- Pre-bundle critical dependencies to stabilize first load.
- Use prefetching for anticipated interactions and intersection observers for viewport-based loading.
- Maintain strict budgets and continuously ratchet them down based on measured improvements.

**Section sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [vite.config.ts:87-188](file://vite.config.ts#L87-L188)
- [app/lib/performance/prefetch.ts:138-182](file://app/lib/performance/prefetch.ts#L138-L182)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)

## Dependency Analysis
Key dependencies and their roles in performance:
- Vite orchestrates bundling, dependency optimization, and SSR externals.
- PerformanceMonitor depends on Web Vitals and PerformanceObserver APIs.
- FrameRateMonitor relies on requestAnimationFrame and performance.now().
- PrefetchManager uses Map for in-memory caching and IntersectionObserver for visibility detection.
- WebContainer Optimizer interacts with @webcontainer/api and unpkg CDN.
- Metrics Collector computes percentiles and generates reports.
- Docker workspace client uses WebSocket for streaming terminal output.

```mermaid
graph LR
VITE["vite.config.ts"] --> CHUNKS["manualChunks"]
VITE --> OPTDEPS["optimizeDeps"]
PM["performance-monitor.ts"] --> WEBVITALS["web-vitals"]
PM --> OBSERVERS["PerformanceObserver"]
FRM["frame-rate-monitor.ts"] --> RAF["requestAnimationFrame"]
PREF["prefetch.ts"] --> IOBS["IntersectionObserver"]
WC["webcontainer-optimizer.ts"] --> API["@webcontainer/api"]
MET["metrics.ts"] --> PERF["performance.*"]
WS["docker-workspace-client.ts"] --> WSC["WebSocket"]
```

**Diagram sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [app/utils/performance-monitor.ts:128-225](file://app/utils/performance-monitor.ts#L128-L225)
- [app/utils/frame-rate-monitor.ts:122-157](file://app/utils/frame-rate-monitor.ts#L122-L157)
- [app/lib/performance/prefetch.ts:152-182](file://app/lib/performance/prefetch.ts#L152-L182)
- [app/lib/performance/webcontainer-optimizer.ts:1-44](file://app/lib/performance/webcontainer-optimizer.ts#L1-L44)
- [app/lib/performance/metrics.ts:102-173](file://app/lib/performance/metrics.ts#L102-L173)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

**Section sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [app/utils/performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)
- [app/utils/frame-rate-monitor.ts:1-241](file://app/utils/frame-rate-monitor.ts#L1-L241)
- [app/lib/performance/prefetch.ts:1-182](file://app/lib/performance/prefetch.ts#L1-L182)
- [app/lib/performance/webcontainer-optimizer.ts:1-44](file://app/lib/performance/webcontainer-optimizer.ts#L1-L44)
- [app/lib/performance/metrics.ts:102-332](file://app/lib/performance/metrics.ts#L102-L332)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

## Performance Considerations
- Keep main thread unblocked by offloading heavy work and measuring blocking time.
- Use frame budgets to ensure smooth streaming and animations.
- Enforce bundle size budgets to prevent regressions.
- Monitor Web Vitals and layout shifts to maintain good user experience.
- Employ prefetching judiciously to balance network and CPU costs.
- Manage WebSocket connections with retry logic and input queuing.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- High memory usage: Check debug status for heap usage warnings and storage quota estimates.
- Budget failures: Review bundle analysis output and update budgets only after validating improvements.
- Streaming jank: Inspect frame rate stats and dropped frames; optimize rendering paths and throttle updates.
- WebSocket errors: Verify reconnection attempts and pending input queue draining.

**Section sources**
- [app/lib/api/debug.ts:31-59](file://app/lib/api/debug.ts#L31-L59)
- [scripts/analyze-bundle.js:83-139](file://scripts/analyze-bundle.js#L83-L139)
- [app/utils/frame-rate-monitor.ts:80-111](file://app/utils/frame-rate-monitor.ts#L80-L111)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

## Conclusion
The application’s performance strategy combines rigorous build-time optimizations, comprehensive runtime monitoring, and CI-enforced budgets. By leveraging manual chunking, dependency pre-bundling, frame rate monitoring, prefetching, and WebContainer tuning, the system maintains responsiveness and scalability. Continuous measurement and budget ratcheting ensure sustained improvements over time.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices
- Scripts and commands:
  - Run performance tests: pnpm perf:test
  - Analyze bundles: pnpm perf:analyze
  - Check budgets: pnpm perf:check
  - Combined report: pnpm perf:report

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)