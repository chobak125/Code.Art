# Status Monitoring API

<cite>
**Referenced Files in This Document**
- [api.health.ts](file://app/routes/api.health.ts)
- [api.ready.ts](file://app/routes/api.ready.ts)
- [api.runtime.status.ts](file://app/routes/api.runtime.status.ts)
- [api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)
- [api.system.disk-info.ts](file://app/routes/api.system.disk-info.ts)
- [performance-monitor.ts](file://app/utils/performance-monitor.ts)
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
This document provides detailed API documentation for runtime status monitoring, including health checks, system diagnostics, disk information, and performance metrics collection. It explains the response formats, how metrics are aggregated on the client side, and patterns for real-time updates and historical data access.

## Project Structure
The status monitoring surface is implemented as a set of React Router loader/action endpoints under app/routes, plus a client-side performance monitoring utility under app/utils. The key files are:
- Health and readiness endpoints
- Runtime workspace status endpoint
- System diagnostics endpoint
- Disk information endpoint
- Client-side performance monitor utility

```mermaid
graph TB
subgraph "Server Endpoints"
H["/api/health"]
R["/api/ready"]
RS["/api/runtime/status"]
D["/api/system/diagnostics"]
DI["/api/system/disk-info"]
end
subgraph "Client Utilities"
PM["PerformanceMonitor (web-vitals, long tasks, layout shifts)"]
end
H --> |"calls evaluateHealthStatus"| H
R --> |"calls evaluateReadinessStatus"| R
RS --> |"queries docker orchestrator"| RS
D --> |"checks env, cookies, external APIs"| D
DI --> |"execSync df / PowerShell"| DI
PM --> |"tracks events to localStorage"| PM
```

**Diagram sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

**Section sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

## Core Components
- Health check: returns a report and HTTP status derived from environment evaluation.
- Readiness check: similar to health but with no-store caching header.
- Runtime status: reports Docker availability, workspace state, ports, and resource limits.
- System diagnostics: environment variables, cookies, CORS headers, and reachability tests to GitHub and Netlify.
- Disk info: cross-platform disk usage via shell commands or mock data in development.
- Performance monitor: client-side tracking of journeys, Web Vitals, long tasks, and layout shifts; stores events locally and computes percentiles.

**Section sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

## Architecture Overview
The monitoring architecture combines server-side health and diagnostics endpoints with a client-side performance monitor that aggregates metrics in the browser.

```mermaid
sequenceDiagram
participant C as "Client"
participant HR as "/api/health"
participant RD as "/api/ready"
participant RT as "/api/runtime/status"
participant SD as "/api/system/diagnostics"
participant DI as "/api/system/disk-info"
participant PM as "PerformanceMonitor"
C->>HR : GET /api/health
HR-->>C : {report, httpStatus}
C->>RD : GET /api/ready
RD-->>C : {report, httpStatus, Cache-Control : no-store}
C->>RT : GET /api/runtime/status?workspaceId=...
RT-->>C : {mode, dockerAvailable, workspaceId, containerName, state, ports, limits}
C->>SD : GET /api/system/diagnostics
SD-->>C : {environment, cookies, localStorage, apiEndpoints, externalApis, corsStatus, technicalDetails}
C->>DI : GET /api/system/disk-info
DI-->>C : [{filesystem,size,used,available,percentage,mountpoint,timestamp,error}]
C->>PM : init(), trackJourney(), getEvents(), getJourneyStats()
PM-->>C : stored events, stats (p50/p75/p95/p99/min/max/avg)
```

**Diagram sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

## Detailed Component Analysis

### Health Check Endpoint
- Purpose: Provide an overall health report and appropriate HTTP status.
- Input: None (uses context.env).
- Output: JSON report and HTTP status code.
- Behavior: Delegates to a health evaluator function to compute report and status.

```mermaid
flowchart TD
Start(["GET /api/health"]) --> LoadEnv["Load env from context"]
LoadEnv --> Evaluate["evaluateHealthStatus(env)"]
Evaluate --> Return["Return Response.json(report, {status})"]
```

**Diagram sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)

**Section sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)

### Readiness Check Endpoint
- Purpose: Indicate whether the service is ready to serve traffic.
- Input: None (uses context.env).
- Output: JSON report and HTTP status with Cache-Control: no-store.
- Behavior: Delegates to a readiness evaluator function.

```mermaid
flowchart TD
Start(["GET /api/ready"]) --> LoadEnv["Load env from context"]
LoadEnv --> Evaluate["evaluateReadinessStatus(env)"]
Evaluate --> Return["Return Response.json(report, {status, headers:{Cache-Control:no-store}})"]
```

**Diagram sources**
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)

**Section sources**
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)

### Runtime Status Endpoint
- Purpose: Report runtime mode, Docker daemon availability, workspace state, exposed ports, and resource limits.
- Input: Query parameter workspaceId (defaults to 'default').
- Output: JSON object containing mode, dockerAvailable, workspaceId, containerName, state, ports, and limits.
- Behavior: Resolves workspace owner; if unauthorized, returns minimal status; otherwise queries tracked workspace and Docker orchestrator.

```mermaid
sequenceDiagram
participant C as "Client"
participant S as "/api/runtime/status"
participant W as "resolveWorkspaceOwner"
participant O as "dockerOrchestrator"
C->>S : GET ?workspaceId=...
S->>W : resolveWorkspaceOwner(request, env)
alt Unauthorized
W-->>S : Response
S-->>C : {mode, dockerAvailable : false, workspaceId, state : "uninitialized", ports : [], limits}
else Authorized
W-->>S : owner
S->>O : isDockerDaemonAvailable()
S->>O : getTrackedWorkspace(ownerKey, workspaceId)
S-->>C : {mode, dockerAvailable, workspaceId, containerName, state, ports, limits}
end
```

**Diagram sources**
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)

**Section sources**
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)

### System Diagnostics Endpoint
- Purpose: Assist troubleshooting by reporting environment variables, cookies, CORS configuration, and connectivity to external APIs.
- Input: None (reads request headers and environment).
- Output: JSON with environment flags, cookie presence, localStorage guidance, known API endpoints, external API reachability, CORS headers, and technical details.
- Behavior: Parses cookies, attempts fetches to GitHub and Netlify, and returns structured diagnostic data.

```mermaid
flowchart TD
Start(["GET /api/system/diagnostics"]) --> Env["Collect env vars"]
Env --> Cookies["Parse Cookie header"]
Cookies --> LocalStorage["Provide localStorage guidance"]
LocalStorage --> CORS["Define CORS headers"]
CORS --> GH["Fetch https://api.github.com/zen"]
GH --> NL["Fetch https://api.netlify.com/api/v1/"]
NL --> Tech["Gather technical details (headers, url, etc.)"]
Tech --> Return["Return diagnostics JSON"]
```

**Diagram sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)

**Section sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)

### Disk Information Endpoint
- Purpose: Provide per-filesystem disk usage across platforms.
- Input: None.
- Output: Array of disk entries with filesystem, size, used, available, percentage, mountpoint, timestamp, and optional error.
- Behavior: Uses platform-specific commands (df on macOS/Linux, PowerShell on Windows), filters virtual mounts, and falls back to mock data in development when execSync is unavailable.

```mermaid
flowchart TD
Start(["GET /api/system/disk-info"]) --> Detect["Detect environment (Node vs Cloudflare)"]
Detect --> |Cloudflare & not dev| Mock["Return mock/error entry"]
Detect --> |Dev without execSync| DevMock["Return mock disks"]
Detect --> |Node| Platform{"platform"}
Platform --> |darwin| DFmacOS["execSync('df -k') -> parse"]
Platform --> |linux| DFLinux["execSync('df -k') -> parse"]
Platform --> |win32| PSWin["PowerShell Get-PSDrive -> parse"]
DFmacOS --> Filter["Filter non-physical disks"]
DFLinux --> Filter
PSWin --> Format["Format to DiskInfo[]"]
Filter --> Return["Return JSON array"]
Format --> Return
DevMock --> Return
Mock --> Return
```

**Diagram sources**
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)

**Section sources**
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)

### Performance Monitor Utility
- Purpose: Track user journeys, Web Vitals, long tasks, and layout shifts; store events locally; compute statistics.
- Key capabilities:
  - Track journeys with duration and metadata
  - Measure async/sync operations
  - Manual start/end measurements using performance marks/measures
  - Web Vitals integration (CLS, FCP, LCP, TTFB, INP)
  - Layout shift and long task observers
  - Event storage in localStorage with max cap
  - Percentile statistics (p50, p75, p95, p99) and min/max/avg
  - Enable/disable toggles and export

```mermaid
classDiagram
class PerformanceMonitor {
+trackJourney(name, duration, metadata) void
+measureAsync(name, fn, metadata) Promise~T~
+measureSync(name, fn, metadata) T
+startMeasurement(name) void
+endMeasurement(name, metadata) void
+trackWebVitals() Promise~void~
+monitorLayoutShifts() void
+monitorLongTasks() void
+getEvents() PerformanceEvent[]
+getJourneyStats(journeyName) Stats|null
+getJourneyNames() string[]
+clearEvents() void
+exportEvents() string
+init() void
+disable() void
+enable() void
}
```

**Diagram sources**
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

**Section sources**
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

## Dependency Analysis
- Server endpoints depend on:
  - Environment context (context.cloudflare?.env)
  - Health/readiness evaluators (external modules referenced by loaders)
  - Docker orchestrator for runtime status
  - OS shell utilities for disk info
- Client-side monitor depends on:
  - Browser APIs (localStorage, PerformanceObserver, performance)
  - Optional web-vitals module

```mermaid
graph LR
A["/api/health"] --> HE["evaluateHealthStatus"]
B["/api/ready"] --> RE["evaluateReadinessStatus"]
C["/api/runtime/status"] --> DO["dockerOrchestrator"]
D["/api/system/diagnostics"] --> EX["GitHub/Netlify fetch"]
E["/api/system/disk-info"] --> OS["execSync (df/PowerShell)"]
F["PerformanceMonitor"] --> PV["performance API"]
F --> WV["web-vitals (optional)"]
```

**Diagram sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

**Section sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

## Performance Considerations
- Health and readiness endpoints should be lightweight; avoid heavy I/O in these paths.
- Runtime status may call Docker orchestration; consider caching or throttling frequent polling.
- System diagnostics performs outbound network requests; rate-limit or debounce client calls.
- Disk info uses shell commands; ensure they are infrequent and handle errors gracefully.
- Performance monitor stores up to a fixed number of events; use percentile stats rather than raw event dumps for dashboards.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Health/Readiness:
  - Inspect returned report and HTTP status to determine failing subsystems.
  - Ensure environment variables are present and valid.
- Runtime Status:
  - If dockerAvailable is false, verify Docker daemon is running and accessible.
  - Confirm workspaceId matches a tracked workspace; otherwise state will be uninitialized.
- System Diagnostics:
  - Check externalApis fields for GitHub/Netlify reachability.
  - Verify CORS headers and cookie presence for token-based integrations.
- Disk Info:
  - In non-Node environments, expect mock/error entries; run in Node for real data.
  - On unsupported platforms, review error field for details.
- Performance Monitor:
  - Use getJourneyStats to identify slow journeys by percentiles.
  - Clear events if storage becomes full or stale.

**Section sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [api.runtime.status.ts:1-48](file://app/routes/api.runtime.status.ts#L1-L48)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [performance-monitor.ts:1-378](file://app/utils/performance-monitor.ts#L1-L378)

## Conclusion
The status monitoring surface provides robust health, readiness, runtime, diagnostics, and disk information endpoints, complemented by a comprehensive client-side performance monitor. Together, they enable reliable operational visibility, actionable metrics, and efficient troubleshooting across environments.

[No sources needed since this section summarizes without analyzing specific files]