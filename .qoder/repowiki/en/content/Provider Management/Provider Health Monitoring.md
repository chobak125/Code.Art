# Provider Health Monitoring

<cite>
**Referenced Files in This Document**
- [localModelHealthMonitor.ts](file://app/lib/services/localModelHealthMonitor.ts)
- [StatusDashboard.tsx](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx)
- [HealthStatusBadge.tsx](file://app/components/@settings/tabs/providers/local/HealthStatusBadge.tsx)
- [api.health.ts](file://app/routes/api.health.ts)
- [health.ts](file://app/lib/.server/health.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
- [metrics.ts](file://app/lib/performance/metrics.ts)
- [debug-environment.ts](file://app/utils/debug-environment.ts)
- [debug-report.ts](file://app/utils/debug-report.ts)
- [codex-bridge.ts](file://electron/main/utils/codex-bridge.ts)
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
This document explains the Provider Health Monitoring system for local AI providers and related operational capabilities. It covers health check mechanisms, status tracking, failure detection patterns, monitoring UI components, alerting, rate limit tracking, quota management, usage analytics, performance metrics collection, latency monitoring, cost tracking guidance, and troubleshooting tools. The goal is to help developers implement custom health checks, handle provider outages gracefully, and add automatic failover logic while maintaining observability and reliability.

## Project Structure
The health monitoring system spans client-side services, React UI components, server-side health endpoints, rate limiting, performance metrics, and debugging utilities:

- Client-side health monitor: periodic checks, event-driven status updates, per-provider logic (Ollama, LM Studio, OpenAI-like).
- UI dashboard: displays provider cards, status badges, model counts, version, last checked time.
- Server health endpoint: evaluates runtime backend and database connectivity; returns structured report with HTTP status.
- Rate limiter: multi-dimensional limits (IP, owner, model, run), canonical 429 responses, reset windows.
- Performance metrics: journey-based measurements, percentiles, Web Vitals integration, exportable reports.
- Debugging: environment state collection, debug log generation, summary creation.

```mermaid
graph TB
subgraph "Client"
LHM["LocalModelHealthMonitor<br/>periodic checks + events"]
SD["StatusDashboard<br/>provider cards"]
HSB["HealthStatusBadge<br/>status indicator"]
end
subgraph "Server"
APIH["api.health.ts<br/>loader"]
HEALTH["health.ts<br/>evaluateHealthStatus / evaluateReadinessStatus"]
RL["rate-limit.ts<br/>multi-dimension limiter"]
end
subgraph "Observability"
PM["metrics.ts<br/>journey metrics + percentiles"]
DBG["debug-environment.ts<br/>state info"]
DR["debug-report.ts<br/>summary"]
end
SD --> LHM
HSB --> LHM
APIH --> HEALTH
PM --> SD
DBG --> SD
DR --> SD
```

**Diagram sources**
- [localModelHealthMonitor.ts:53-189](file://app/lib/services/localModelHealthMonitor.ts#L53-L189)
- [StatusDashboard.tsx:10-94](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx#L10-L94)
- [HealthStatusBadge.tsx:11-64](file://app/components/@settings/tabs/providers/local/HealthStatusBadge.tsx#L11-L64)
- [api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)
- [metrics.ts:26-211](file://app/lib/performance/metrics.ts#L26-L211)
- [debug-environment.ts:150-199](file://app/utils/debug-environment.ts#L150-L199)
- [debug-report.ts:131-160](file://app/utils/debug-report.ts#L131-L160)

**Section sources**
- [localModelHealthMonitor.ts:1-390](file://app/lib/services/localModelHealthMonitor.ts#L1-L390)
- [StatusDashboard.tsx:1-94](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx#L1-L94)
- [HealthStatusBadge.tsx:1-65](file://app/components/@settings/tabs/providers/local/HealthStatusBadge.tsx#L1-L65)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)
- [metrics.ts:1-333](file://app/lib/performance/metrics.ts#L1-L333)
- [debug-environment.ts:150-199](file://app/utils/debug-environment.ts#L150-L199)
- [debug-report.ts:131-160](file://app/utils/debug-report.ts#L131-L160)

## Core Components
- LocalModelHealthMonitor: Event-driven monitor that periodically probes Ollama, LM Studio, and OpenAI-like endpoints, tracks response times, available models, and versions, and emits status changes.
- StatusDashboard: React component rendering provider cards with icons, URLs, model counts, version, last checked time, and a HealthStatusBadge.
- HealthStatusBadge: Visual indicator showing healthy/unhealthy/checking/unknown states with optional response time.
- api.health loader: Exposes a health endpoint returning a structured report and appropriate HTTP status based on runtime backend and database readiness.
- health evaluation: Determines overall health/readiness by checking database connectivity and runtime backend type.
- Rate limiter: Multi-dimensional enforcement (IP, owner, model, run) with windowed budgets and canonical 429 responses.
- Performance metrics: Journey-based measurement, percentiles, Web Vitals integration, and reporting.
- Debug utilities: Environment state collection and human-readable debug summaries.

**Section sources**
- [localModelHealthMonitor.ts:34-51](file://app/lib/services/localModelHealthMonitor.ts#L34-L51)
- [localModelHealthMonitor.ts:53-189](file://app/lib/services/localModelHealthMonitor.ts#L53-L189)
- [StatusDashboard.tsx:10-94](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx#L10-L94)
- [HealthStatusBadge.tsx:11-64](file://app/components/@settings/tabs/providers/local/HealthStatusBadge.tsx#L11-L64)
- [api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)
- [rate-limit.ts:30-46](file://app/lib/.server/api/rate-limit.ts#L30-L46)
- [metrics.ts:26-211](file://app/lib/performance/metrics.ts#L26-L211)
- [debug-environment.ts:150-199](file://app/utils/debug-environment.ts#L150-L199)
- [debug-report.ts:131-160](file://app/utils/debug-report.ts#L131-L160)

## Architecture Overview
The system combines client-side health polling with server-side health reporting and observability layers:

```mermaid
sequenceDiagram
participant UI as "StatusDashboard"
participant Monitor as "LocalModelHealthMonitor"
participant Provider as "Provider API"
participant Server as "api.health loader"
participant Health as "health evaluator"
UI->>Monitor : startMonitoring(provider, baseUrl)
Monitor->>Monitor : performHealthCheck()
Monitor->>Provider : GET /api/tags or /v1/models
Provider-->>Monitor : JSON (models/version)
Monitor-->>UI : emit('statusChanged', status)
UI->>UI : render HealthStatusBadge + stats
UI->>Server : GET /api/health
Server->>Health : evaluateHealthStatus(env)
Health-->>Server : { status, timestamp, database, runtimeBackend }
Server-->>UI : JSON report + HTTP status
```

**Diagram sources**
- [localModelHealthMonitor.ts:66-189](file://app/lib/services/localModelHealthMonitor.ts#L66-L189)
- [StatusDashboard.tsx:10-94](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx#L10-L94)
- [api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)

## Detailed Component Analysis

### LocalModelHealthMonitor
- Responsibilities:
  - Start/stop periodic monitoring per provider+baseUrl.
  - Perform manual or scheduled health checks with timeouts.
  - Track response time, error messages, available models, and version.
  - Emit statusChanged events for UI updates.
- Key behaviors:
  - Default interval and timeout are configurable.
  - Provider-specific checks:
    - Ollama: GET /api/tags, optional /api/version.
    - LM Studio: GET /v1/models with CORS handling.
    - OpenAI-like: GET /v1/models.
  - Error handling normalizes errors and sets unhealthy status.

```mermaid
classDiagram
class SimpleEventEmitter {
+on(event, listener) void
+off(event, listener) void
+emit(event, ...args) void
+removeAllListeners() void
}
class LocalModelHealthMonitor {
-_healthStatuses Map
-_checkIntervals Map
-_defaultCheckInterval number
-_healthCheckTimeout number
+startMonitoring(provider, baseUrl, checkInterval) void
+stopMonitoring(provider, baseUrl) void
+getHealthStatus(provider, baseUrl) ModelHealthStatus|undefined
+getAllHealthStatuses() ModelHealthStatus[]
+performHealthCheck(provider, baseUrl) Promise~HealthCheckResult~
-_checkProviderHealth(provider, baseUrl) Promise~HealthCheckResult~
-_checkOllamaHealth(baseUrl, signal) Promise~HealthCheckResult~
-_checkLMStudioHealth(baseUrl, signal) Promise~HealthCheckResult~
-_checkOpenAILikeHealth(baseUrl, signal) Promise~HealthCheckResult~
-_getProviderKey(provider, baseUrl) string
+destroy() void
}
class ModelHealthStatus {
+provider string
+baseUrl string
+status string
+lastChecked Date
+responseTime number?
+error string?
+availableModels string[]?
+version string?
}
class HealthCheckResult {
+isHealthy boolean
+responseTime number
+error string?
+availableModels string[]?
+version string?
}
LocalModelHealthMonitor --> SimpleEventEmitter : "extends"
LocalModelHealthMonitor --> ModelHealthStatus : "manages"
LocalModelHealthMonitor --> HealthCheckResult : "returns"
```

**Diagram sources**
- [localModelHealthMonitor.ts:1-390](file://app/lib/services/localModelHealthMonitor.ts#L1-L390)

**Section sources**
- [localModelHealthMonitor.ts:34-51](file://app/lib/services/localModelHealthMonitor.ts#L34-L51)
- [localModelHealthMonitor.ts:53-189](file://app/lib/services/localModelHealthMonitor.ts#L53-L189)
- [localModelHealthMonitor.ts:194-364](file://app/lib/services/localModelHealthMonitor.ts#L194-L364)

### StatusDashboard and HealthStatusBadge
- StatusDashboard:
  - Displays provider cards with icon, name, base URL, model count, version, last checked time.
  - Uses useLocalModelHealth hook to subscribe to monitor events.
  - Renders HealthStatusBadge per provider.
- HealthStatusBadge:
  - Shows colored badge with icon and label for healthy/unhealthy/checking/unknown.
  - Optionally shows response time when healthy.

```mermaid
flowchart TD
Start(["Render StatusDashboard"]) --> FetchStatuses["Get health statuses from monitor"]
FetchStatuses --> HasStatuses{"Any statuses?"}
HasStatuses --> |No| EmptyState["Show empty state card"]
HasStatuses --> |Yes| LoopProviders["For each provider status"]
LoopProviders --> RenderCard["Render Card with icon, name, URL"]
RenderCard --> RenderBadge["Render HealthStatusBadge(status, responseTime)"]
RenderBadge --> Metrics["Show models count, version, lastChecked"]
Metrics --> End(["Complete"])
```

**Diagram sources**
- [StatusDashboard.tsx:10-94](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx#L10-L94)
- [HealthStatusBadge.tsx:11-64](file://app/components/@settings/tabs/providers/local/HealthStatusBadge.tsx#L11-L64)

**Section sources**
- [StatusDashboard.tsx:10-94](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx#L10-L94)
- [HealthStatusBadge.tsx:11-64](file://app/components/@settings/tabs/providers/local/HealthStatusBadge.tsx#L11-L64)

### Server Health Endpoint
- api.health loader:
  - Calls evaluateHealthStatus with environment context.
  - Returns JSON report and HTTP status reflecting health.
- health evaluator:
  - Determines runtime backend (docker vs webcontainer).
  - Checks if database is configured; if not, returns healthy with not_configured.
  - Attempts DB query; success yields healthy, failure yields degraded with 503.

```mermaid
flowchart TD
A["GET /api/health"] --> B["loader calls evaluateHealthStatus(env)"]
B --> C{"DB configured?"}
C --> |No| D["Return healthy + not_configured"]
C --> |Yes| E["ensureDatabaseReady + SELECT 1"]
E --> F{"Query ok?"}
F --> |Yes| G["Return healthy + connected"]
F --> |No| H["Return degraded + error + 503"]
```

**Diagram sources**
- [api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)

**Section sources**
- [api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)

### Rate Limit Tracking and Quota Management
- Dimensions:
  - IP: coarse abuse control per client address.
  - Owner: authenticated owner or workspace owner key.
  - Model: per selected model to prevent expensive model drain.
  - Run: per canonical run id to avoid infinite loops.
- Behavior:
  - Windowed budgets with pruneExpiredEntries.
  - Scoped checks allow partial identities; missing identity is not fatal.
  - Canonical 429 response includes Retry-After and X-RateLimit-* headers.
- Quota windows:
  - Electron bridge maps plan_type and rate_limit windows (primary/secondary) into usedPercent, remainingPercent, windowSeconds, resetAfterSeconds, resetAt.

```mermaid
flowchart TD
Req["Incoming Request"] --> ResolveRule["Resolve rule by endpoint + dimension"]
ResolveRule --> Consume["consume(key, rule, now)"]
Consume --> Allowed{"Allowed?"}
Allowed --> |Yes| OK["Proceed"]
Allowed --> |No| Response["rateLimitResponse(decision) -> 429"]
Response --> Headers["Set Retry-After, X-RateLimit-*"]
```

**Diagram sources**
- [rate-limit.ts:109-163](file://app/lib/.server/api/rate-limit.ts#L109-L163)
- [rate-limit.ts:263-309](file://app/lib/.server/api/rate-limit.ts#L263-L309)
- [rate-limit.ts:315-339](file://app/lib/.server/api/rate-limit.ts#L315-L339)
- [codex-bridge.ts:214-254](file://electron/main/utils/codex-bridge.ts#L214-L254)

**Section sources**
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)
- [codex-bridge.ts:214-254](file://electron/main/utils/codex-bridge.ts#L214-L254)

### Usage Analytics and Performance Metrics
- Journey-based metrics:
  - App launch, composer, message send, project load, webcontainer boot, preview.
  - Mark start/end, record durations, compute percentiles (p50/p75/p95/p99).
- Web Vitals:
  - CLS, LCP, FID observers integrated via observeWebVitals.
- Export and reporting:
  - generateReport aggregates journeys and statistics.
  - In production, metrics can be sent to analytics via window hook.

```mermaid
flowchart TD
StartJourney["markStart(journey, label)"] --> EndJourney["markEnd(journey, label, metadata)"]
EndJourney --> Record["recordMetric(name, duration, metadata)"]
Record --> Percentiles["calculatePercentiles(durations)"]
Record --> Report["generateReport()"]
Record --> Analytics["_sendToAnalytics(metric)"]
```

**Diagram sources**
- [metrics.ts:34-113](file://app/lib/performance/metrics.ts#L34-L113)
- [metrics.ts:132-150](file://app/lib/performance/metrics.ts#L132-L150)
- [metrics.ts:178-207](file://app/lib/performance/metrics.ts#L178-L207)
- [metrics.ts:275-323](file://app/lib/performance/metrics.ts#L275-L323)

**Section sources**
- [metrics.ts:1-333](file://app/lib/performance/metrics.ts#L1-L333)

### Troubleshooting Tools and Diagnostic Information
- Environment state:
  - collectStateInfo gathers current view, terminal visibility, artifacts/files counts, recent alerts.
- Debug report:
  - createDebugSummary builds a human-readable summary including system/app/git info.
- Logging:
  - Streaming provider errors logged safely without sensitive data.
  - Debug logger captures user actions and generates logs.

```mermaid
flowchart TD
Collect["collectStateInfo(store)"] --> Alerts["Extract recent error/warning alerts"]
Collect --> Workbench["Read workbench state"]
Alerts --> Summary["createDebugSummary(data)"]
Workbench --> Summary
Summary --> Output["Human-readable debug log"]
```

**Diagram sources**
- [debug-environment.ts:150-199](file://app/utils/debug-environment.ts#L150-L199)
- [debug-report.ts:131-160](file://app/utils/debug-report.ts#L131-L160)

**Section sources**
- [debug-environment.ts:150-199](file://app/utils/debug-environment.ts#L150-L199)
- [debug-report.ts:131-160](file://app/utils/debug-report.ts#L131-L160)

## Dependency Analysis
- UI depends on monitor events for real-time status updates.
- Monitor depends on fetch APIs and AbortController for timeouts.
- Server health endpoint depends on database client and environment variables.
- Rate limiter depends on endpoint rules and normalized IP extraction.
- Performance metrics depend on browser performance API and optional analytics hook.
- Debug utilities depend on store/logs and workbench state.

```mermaid
graph LR
SD["StatusDashboard"] --> LHM["LocalModelHealthMonitor"]
HSB["HealthStatusBadge"] --> LHM
LHM --> ProviderAPIs["Provider APIs"]
APIH["api.health"] --> HEALTH["health evaluator"]
PM["metrics"] --> BrowserAPI["performance API"]
RL["rate-limit"] --> Rules["ENDPOINT_LIMITS/PREFIX_LIMITS"]
DBG["debug-environment"] --> Store["logStore/workbenchState"]
DR["debug-report"] --> Data["DebugLogData"]
```

**Diagram sources**
- [StatusDashboard.tsx:10-94](file://app/components/@settings/tabs/providers/local/StatusDashboard.tsx#L10-L94)
- [localModelHealthMonitor.ts:53-189](file://app/lib/services/localModelHealthMonitor.ts#L53-L189)
- [api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)
- [metrics.ts:26-211](file://app/lib/performance/metrics.ts#L26-L211)
- [rate-limit.ts:62-125](file://app/lib/.server/api/rate-limit.ts#L62-L125)
- [debug-environment.ts:150-199](file://app/utils/debug-environment.ts#L150-L199)
- [debug-report.ts:131-160](file://app/utils/debug-report.ts#L131-L160)

**Section sources**
- [localModelHealthMonitor.ts:53-189](file://app/lib/services/localModelHealthMonitor.ts#L53-L189)
- [rate-limit.ts:62-125](file://app/lib/.server/api/rate-limit.ts#L62-L125)
- [metrics.ts:26-211](file://app/lib/performance/metrics.ts#L26-L211)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)

## Performance Considerations
- Health checks:
  - Use AbortController and timeouts to avoid hanging requests.
  - Tune default intervals and timeouts per environment.
- Rate limiting:
  - Prune expired entries to bound memory usage.
  - Prefer scoped checks to avoid global starvation.
- Metrics:
  - Use markStart/markEnd around critical paths.
  - Compute percentiles for p95/p99 to detect tail latency.
  - Integrate Web Vitals for UX-relevant signals.
- Cost tracking:
  - Track per-provider usage via model-scoped metrics and rate limit decisions.
  - Combine with quota windows from plan_type and rate_limit to estimate costs.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and diagnostics:
- Provider unreachable:
  - Check HealthStatusBadge for unhealthy status and error message.
  - Verify base URL and CORS settings for LM Studio.
- High latency:
  - Inspect responseTime in HealthStatusBadge and metrics percentiles.
  - Use generateReport to identify slow journeys.
- Rate limited:
  - Look for 429 responses and Retry-After header.
  - Review dimension that was exhausted (ip/owner/model/run).
- Database degraded:
  - Call /api/health; if degraded, verify database configuration and migrations.
- Debugging:
  - Use collectStateInfo to gather recent alerts and workbench state.
  - Generate debug summary for system/app/git context.

**Section sources**
- [HealthStatusBadge.tsx:11-64](file://app/components/@settings/tabs/providers/local/HealthStatusBadge.tsx#L11-L64)
- [metrics.ts:178-207](file://app/lib/performance/metrics.ts#L178-L207)
- [rate-limit.ts:315-339](file://app/lib/.server/api/rate-limit.ts#L315-L339)
- [health.ts:14-55](file://app/lib/.server/health.ts#L14-L55)
- [debug-environment.ts:150-199](file://app/utils/debug-environment.ts#L150-L199)
- [debug-report.ts:131-160](file://app/utils/debug-report.ts#L131-L160)

## Conclusion
The Provider Health Monitoring system integrates client-side health polling, server-side health reporting, multi-dimensional rate limiting, performance metrics, and debugging utilities. By leveraging these components, teams can implement robust health checks, graceful outage handling, automatic failover strategies, and comprehensive observability for latency, quotas, and costs.

[No sources needed since this section summarizes without analyzing specific files]