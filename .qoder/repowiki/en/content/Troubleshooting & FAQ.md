# Troubleshooting & FAQ

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [DEPLOY.md](file://DEPLOY.md)
- [app/utils/debug-environment.ts](file://app/utils/debug-environment.ts)
- [app/utils/debugLogger.ts](file://app/utils/debugLogger.ts)
- [app/utils/logger.ts](file://app/utils/logger.ts)
- [app/lib/stores/logs.ts](file://app/lib/stores/logs.ts)
- [app/lib/api/debug.ts](file://app/lib/api/debug.ts)
- [app/routes/api.health.ts](file://app/routes/api.health.ts)
- [app/routes/api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)
- [app/lib/hooks/useServiceConnection.ts](file://app/lib/hooks/useServiceConnection.ts)
- [app/lib/api/connection.ts](file://app/lib/api/connection.ts)
- [app/components/@settings/tabs/providers/local/ErrorBoundary.tsx](file://app/components/@settings/tabs/providers/local/ErrorBoundary.tsx)
- [app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx](file://app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx)
- [app/components/@settings/shared/service-integration/ErrorState.tsx](file://app/components/@settings/shared/service-integration/ErrorState.tsx)
- [app/lib/orchestrator/browser-verification.ts](file://app/lib/orchestrator/browser-verification.ts)
- [app/components/workbench/preview-window.ts](file://app/components/workbench/preview-window.ts)
- [app/route s/api.netlify-deploy.ts](file://app/routes/api.netlify-deploy.ts)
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
This document provides comprehensive troubleshooting guidance for the CodeArt application. It covers common issues, error resolution, diagnostic tools, and frequently asked questions. You will find step-by-step procedures for installation problems, configuration issues, API connectivity problems, browser compatibility issues, environment-specific issues, dependency conflicts, and migration problems. It also includes debugging techniques, log analysis, performance profiling, system diagnostics, and community support resources.

## Project Structure
The project is a full-stack web application with:
- A React-based frontend under app/
- Server routes under app/routes/
- Utilities for logging and diagnostics under app/utils/
- Shared hooks and services under app/lib/
- Deployment scripts and Docker configurations at the repository root

```mermaid
graph TB
subgraph "Frontend"
UI["React UI"]
DebugLogger["Debug Logger<br/>debugLogger.ts"]
Logger["Logger<br/>logger.ts"]
LogsStore["Logs Store<br/>logs.ts"]
DiagEnv["Diagnostics Env<br/>debug-environment.ts"]
end
subgraph "Server Routes"
Health["Health Route<br/>api.health.ts"]
Diagnostics["System Diagnostics<br/>api.system.diagnostics.ts"]
NetlifyDeploy["Netlify Deploy<br/>api.netlify-deploy.ts"]
end
subgraph "Services"
ConnCheck["Connection Check<br/>connection.ts"]
UseSvcConn["Use Service Connection<br/>useServiceConnection.ts"]
end
UI --> ConnCheck
UI --> UseSvcConn
UI --> DebugLogger
DebugLogger --> Logger
DebugLogger --> LogsStore
DebugLogger --> DiagEnv
UI --> Health
UI --> Diagnostics
UI --> NetlifyDeploy
```

**Diagram sources**
- [app/utils/debugLogger.ts](file://app/utils/debugLogger.ts)
- [app/utils/logger.ts](file://app/utils/logger.ts)
- [app/lib/stores/logs.ts](file://app/lib/stores/logs.ts)
- [app/utils/debug-environment.ts](file://app/utils/debug-environment.ts)
- [app/routes/api.health.ts](file://app/routes/api.health.ts)
- [app/routes/api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)
- [app/routes/api.netlify-deploy.ts](file://app/routes/api.netlify-deploy.ts)
- [app/lib/api/connection.ts](file://app/lib/api/connection.ts)
- [app/lib/hooks/useServiceConnection.ts](file://app/lib/hooks/useServiceConnection.ts)

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)
- [DEPLOY.md:19-27](file://DEPLOY.md#L19-L27)

## Core Components
- Debug logger and capture pipeline: intercepts console logs, errors, network requests, terminal output, and user actions; generates downloadable debug reports.
- Logging store: centralizes structured logs for system, network, database, performance, and error events.
- Environment diagnostics: collects system, app, performance, and state info to aid triage.
- Health and diagnostics endpoints: expose server health and external API reachability checks.
- Connection utilities: test service connections and measure latency.
- Error boundaries and error states: isolate component failures and present actionable UI.

Key responsibilities:
- Provide consistent, structured logging across client and server.
- Offer built-in diagnostics for quick issue identification.
- Surface clear error states and recovery options.

**Section sources**
- [app/utils/debugLogger.ts:53-246](file://app/utils/debugLogger.ts#L53-L246)
- [app/utils/debugLogger.ts:393-580](file://app/utils/debugLogger.ts#L393-L580)
- [app/utils/logger.ts:17-45](file://app/utils/logger.ts#L17-L45)
- [app/lib/stores/logs.ts:225-269](file://app/lib/stores/logs.ts#L225-L269)
- [app/lib/stores/logs.ts:385-434](file://app/lib/stores/logs.ts#L385-L434)
- [app/utils/debug-environment.ts:8-48](file://app/utils/debug-environment.ts#L8-L48)
- [app/utils/debug-environment.ts:129-180](file://app/utils/debug-environment.ts#L129-L180)
- [app/routes/api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [app/routes/api.system.diagnostics.ts:14-143](file://app/routes/api.system.diagnostics.ts#L14-L143)
- [app/lib/api/connection.ts:7-65](file://app/lib/api/connection.ts#L7-L65)
- [app/lib/hooks/useServiceConnection.ts:175-204](file://app/lib/hooks/useServiceConnection.ts#L175-L204)

## Architecture Overview
The application uses a layered architecture:
- Frontend components call connection and service hooks to interact with APIs.
- The debug logger captures runtime telemetry and integrates with the logging store.
- Server routes provide health checks and diagnostics that surface environment and external API status.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "UI Components"
participant Conn as "Connection Check<br/>connection.ts"
participant Svc as "Service Hook<br/>useServiceConnection.ts"
participant API as "Server Routes"
participant Diag as "Diagnostics<br/>api.system.diagnostics.ts"
participant Health as "Health<br/>api.health.ts"
User->>UI : Open app
UI->>Conn : checkConnection()
Conn-->>UI : {connected,latency,lastChecked}
UI->>Svc : testConnection()
Svc->>API : fetch(testEndpoint)
API-->>Svc : response.ok?
Svc-->>UI : isConnected
UI->>Diag : GET /api/system/diagnostics
Diag-->>UI : env, cookies, external APIs, CORS
UI->>Health : GET /api/health
Health-->>UI : report,status
```

**Diagram sources**
- [app/lib/api/connection.ts](file://app/lib/api/connection.ts)
- [app/lib/hooks/useServiceConnection.ts](file://app/lib/hooks/useServiceConnection.ts)
- [app/routes/api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)
- [app/routes/api.health.ts](file://app/routes/api.health.ts)

## Detailed Component Analysis

### Debug Logger and Capture Pipeline
The debug logger provides:
- Console interception (log, warn, error)
- Global error and unhandled rejection capture
- Network request capture via fetch wrapper
- Terminal log debouncing and flushing
- User action tracking
- Downloadable debug report generation

```mermaid
classDiagram
class DebugLogger {
+initialize()
+startCapture()
+stopCapture()
+enableDebugMode()
+disableDebugMode()
+updateConfig(config)
+captureLog(level, scope, args)
+captureError(error)
+captureNetworkRequest(request)
+captureUserAction(action, target, data)
+captureTerminalLog(entry)
+generateDebugLog()
+clearLogs()
+getMemoryStats()
}
class Logger {
+trace(...)
+debug(...)
+info(...)
+warn(...)
+error(...)
+setLevel(level)
}
class LogsStore {
+logError(message, error, details)
+logWarning(message, details)
+logPerformance(operation, duration, details)
+refreshLogs()
}
DebugLogger --> Logger : "uses"
DebugLogger --> LogsStore : "integrates"
```

**Diagram sources**
- [app/utils/debugLogger.ts:53-246](file://app/utils/debugLogger.ts#L53-L246)
- [app/utils/debugLogger.ts:393-580](file://app/utils/debugLogger.ts#L393-L580)
- [app/utils/logger.ts:17-45](file://app/utils/logger.ts#L17-L45)
- [app/lib/stores/logs.ts:225-269](file://app/lib/stores/logs.ts#L225-L269)

**Section sources**
- [app/utils/debugLogger.ts:116-246](file://app/utils/debugLogger.ts#L116-L246)
- [app/utils/debugLogger.ts:300-358](file://app/utils/debugLogger.ts#L300-L358)
- [app/utils/debugLogger.ts:370-391](file://app/utils/debugLogger.ts#L370-L391)
- [app/utils/debugLogger.ts:483-517](file://app/utils/debugLogger.ts#L483-L517)
- [app/utils/debugLogger.ts:519-580](file://app/utils/debugLogger.ts#L519-L580)
- [app/utils/logger.ts:17-45](file://app/utils/logger.ts#L17-L45)
- [app/lib/stores/logs.ts:225-269](file://app/lib/stores/logs.ts#L225-L269)
- [app/lib/stores/logs.ts:385-434](file://app/lib/stores/logs.ts#L385-L434)

### Environment Diagnostics Collector
Collects system, app, performance, and state information to assist in triage:
- Platform, viewport, timezone, language, storage capabilities
- App version, current model/provider, workbench state
- Git info from API or fallback
- Performance metrics including paint timing and memory usage
- Recent alerts from logs store

```mermaid
flowchart TD
Start(["Start"]) --> Sys["collectSystemInfo()"]
Start --> App["collectAppInfo()"]
Start --> Perf["collectPerformanceInfo()"]
Start --> State["collectStateInfo()"]
Sys --> Combine["Combine into Debug Data"]
App --> Combine
Perf --> Combine
State --> Combine
Combine --> End(["Return Debug Data"])
```

**Diagram sources**
- [app/utils/debug-environment.ts:8-48](file://app/utils/debug-environment.ts#L8-L48)
- [app/utils/debug-environment.ts:129-180](file://app/utils/debug-environment.ts#L129-L180)

**Section sources**
- [app/utils/debug-environment.ts:8-48](file://app/utils/debug-environment.ts#L8-L48)
- [app/utils/debug-environment.ts:129-180](file://app/utils/debug-environment.ts#L129-L180)

### Health and System Diagnostics Endpoints
- Health endpoint evaluates environment and returns a report with HTTP status.
- System diagnostics endpoint inspects environment variables, cookies, local storage hints, CORS headers, and tests external API reachability (GitHub, Netlify).

```mermaid
sequenceDiagram
participant Client as "Client"
participant Health as "/api/health"
participant Diag as "/api/system/diagnostics"
Client->>Health : GET
Health-->>Client : {report, httpStatus}
Client->>Diag : GET
Diag-->>Client : {environment, cookies, localStorage, apiEndpoints, externalApis, corsStatus, technicalDetails}
```

**Diagram sources**
- [app/routes/api.health.ts](file://app/routes/api.health.ts)
- [app/routes/api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)

**Section sources**
- [app/routes/api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [app/routes/api.system.diagnostics.ts:14-143](file://app/routes/api.system.diagnostics.ts#L14-L143)

### Connection Testing and Service Hooks
- Connection checker probes multiple endpoints and measures latency.
- Service connection hook tests token-based endpoints and logs failures.

```mermaid
flowchart TD
Start(["Test Connection"]) --> Online{"navigator.onLine?"}
Online --> |No| Offline["Return connected=false"]
Online --> |Yes| TryEndpoints["Try /api/health, /, /favicon.ico"]
TryEndpoints --> Success{"Any OK?"}
Success --> |Yes| Latency["Measure latency"]
Latency --> ReturnOK["Return connected=true, latency"]
Success --> |No| ReturnFail["Return connected=false"]
```

**Diagram sources**
- [app/lib/api/connection.ts](file://app/lib/api/connection.ts)

**Section sources**
- [app/lib/api/connection.ts:7-65](file://app/lib/api/connection.ts#L7-L65)
- [app/lib/hooks/useServiceConnection.ts:175-204](file://app/lib/hooks/useServiceConnection.ts#L175-L204)

### Error Boundaries and Error States
- Local providers error boundary isolates failures and exposes optional onError callback.
- GitHub error boundary provides retry and error reporting helpers.
- Generic error state component renders service errors with retry/dismiss actions.

```mermaid
classDiagram
class LocalErrorBoundary {
+state.hasError
+componentDidCatch(error, errorInfo)
+render()
}
class GitHubErrorBoundary {
+state.hasError
+componentDidCatch(error, errorInfo)
+handleRetry()
+render()
}
class ErrorState {
+props.error
+props.title
+props.onRetry
+props.onDismiss
+render()
}
LocalErrorBoundary --> ErrorState : "renders"
GitHubErrorBoundary --> ErrorState : "renders"
```

**Diagram sources**
- [app/components/@settings/tabs/providers/local/ErrorBoundary.tsx](file://app/components/@settings/tabs/providers/local/ErrorBoundary.tsx)
- [app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx](file://app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx)
- [app/components/@settings/shared/service-integration/ErrorState.tsx](file://app/components/@settings/shared/service-integration/ErrorState.tsx)

**Section sources**
- [app/components/@settings/tabs/providers/local/ErrorBoundary.tsx:17-36](file://app/components/@settings/tabs/providers/local/ErrorBoundary.tsx#L17-L36)
- [app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx:17-44](file://app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx#L17-L44)
- [app/components/@settings/shared/service-integration/ErrorState.tsx:17-42](file://app/components/@settings/shared/service-integration/ErrorState.tsx#L17-L42)

### Browser Compatibility and Preview Window
- Browser verification utility determines if preview completion is allowed based on state and requirements.
- Preview window opener handles device frames and landscape orientation adjustments.

```mermaid
flowchart TD
Start(["Open Preview"]) --> CheckBase["Validate baseUrl"]
CheckBase --> Match{"Matches webcontainer pattern?"}
Match --> |Yes| BuildURL["Build preview URL"]
BuildURL --> Frame{"Show device frame?"}
Frame --> |Yes| CalcDims["Calculate frame dimensions"]
Frame --> |No| OpenWin["Open window without frame"]
CalcDims --> OpenWin
Match --> |No| Fallback["Fallback behavior"]
```

**Diagram sources**
- [app/components/workbench/preview-window.ts](file://app/components/workbench/preview-window.ts)
- [app/lib/orchestrator/browser-verification.ts](file://app/lib/orchestrator/browser-verification.ts)

**Section sources**
- [app/lib/orchestrator/browser-verification.ts:8-32](file://app/lib/orchestrator/browser-verification.ts#L8-L32)
- [app/components/workbench/preview-window.ts:39-74](file://app/components/workbench/preview-window.ts#L39-L74)

## Dependency Analysis
- The debug logger depends on the logger and logs store, integrating console capture and structured logging.
- Connection utilities depend on navigator and fetch; they do not require external services beyond basic endpoints.
- Diagnostics route depends on process.env and context.env to inspect tokens and environment.
- Health route depends on server-side health evaluation logic.

```mermaid
graph LR
DebugLogger["debugLogger.ts"] --> Logger["logger.ts"]
DebugLogger --> LogsStore["logs.ts"]
DebugLogger --> DiagEnv["debug-environment.ts"]
ConnCheck["connection.ts"] --> Fetch["window.fetch"]
UseSvcConn["useServiceConnection.ts"] --> ConnCheck
DiagRoute["api.system.diagnostics.ts"] --> ProcessEnv["process.env/context.env"]
HealthRoute["api.health.ts"] --> HealthEval["evaluateHealthStatus"]
```

**Diagram sources**
- [app/utils/debugLogger.ts](file://app/utils/debugLogger.ts)
- [app/utils/logger.ts](file://app/utils/logger.ts)
- [app/lib/stores/logs.ts](file://app/lib/stores/logs.ts)
- [app/utils/debug-environment.ts](file://app/utils/debug-environment.ts)
- [app/lib/api/connection.ts](file://app/lib/api/connection.ts)
- [app/lib/hooks/useServiceConnection.ts](file://app/lib/hooks/useServiceConnection.ts)
- [app/routes/api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)
- [app/routes/api.health.ts](file://app/routes/api.health.ts)

**Section sources**
- [app/utils/debugLogger.ts:53-246](file://app/utils/debugLogger.ts#L53-L246)
- [app/utils/logger.ts:17-45](file://app/utils/logger.ts#L17-L45)
- [app/lib/stores/logs.ts:225-269](file://app/lib/stores/logs.ts#L225-L269)
- [app/utils/debug-environment.ts:8-48](file://app/utils/debug-environment.ts#L8-L48)
- [app/lib/api/connection.ts:7-65](file://app/lib/api/connection.ts#L7-L65)
- [app/lib/hooks/useServiceConnection.ts:175-204](file://app/lib/hooks/useServiceConnection.ts#L175-L204)
- [app/routes/api.system.diagnostics.ts:14-143](file://app/routes/api.system.diagnostics.ts#L14-L143)
- [app/routes/api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)

## Performance Considerations
- Debug logger starts disabled by default to avoid overhead; enable only when needed.
- Terminal logs are debounced to prevent spam and reduce memory pressure.
- Circular buffers cap stored entries to control memory usage.
- Performance metrics include navigation timing and paint entries; use them to identify slow interactions.
- Connection checks measure latency and try multiple endpoints to minimize false negatives.

Recommendations:
- Enable debug mode during reproduction steps and disable afterward.
- Use performance logs to pinpoint slow operations (>1000ms flagged as warnings).
- Monitor memory stats from the debug logger to detect leaks.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Installation Problems
Symptoms:
- Application fails to start locally or in production.
- Docker sandbox image missing or outdated.
- Environment variables not loaded.

Steps:
- Ensure Node.js and pnpm versions meet engine requirements.
- Build the sandbox image before running the stack.
- For Linux VPS, run the install script to set up Docker, Compose, SSL, and firewall rules.
- Verify .env.production contains strong secrets and correct base URLs.

Actions:
- Rebuild sandbox image and restart containers.
- Validate environment variables and permissions.
- Check health endpoint after startup.

**Section sources**
- [package.json:60-63](file://package.json#L60-L63)
- [DEPLOY.md:19-27](file://DEPLOY.md#L19-L27)
- [DEPLOY.md:53-64](file://DEPLOY.md#L53-L64)
- [DEPLOY.md:68-89](file://DEPLOY.md#L68-L89)

### Configuration Issues
Symptoms:
- External integrations fail due to missing tokens.
- CORS errors in development.
- Cookies or local storage not recognized.

Steps:
- Inspect diagnostics endpoint for environment variables, cookies, and CORS headers.
- Confirm tokens exist in environment or context.
- Check browser devtools for local storage keys.

Actions:
- Add missing tokens to environment or context.
- Adjust CORS settings if necessary.
- Clear stale cookies and re-authenticate.

**Section sources**
- [app/routes/api.system.diagnostics.ts:14-143](file://app/routes/api.system.diagnostics.ts#L14-L143)

### API Connectivity Problems
Symptoms:
- Service connection tests fail.
- Health endpoint returns non-OK status.
- External APIs unreachable.

Steps:
- Run connection check to measure latency and connectivity.
- Test service connection hook with valid tokens.
- Call health and diagnostics endpoints to gather server-side status.

Actions:
- Fix network issues or proxy misconfigurations.
- Update tokens and retry.
- Investigate external API outages.

**Section sources**
- [app/lib/api/connection.ts:7-65](file://app/lib/api/connection.ts#L7-L65)
- [app/lib/hooks/useServiceConnection.ts:175-204](file://app/lib/hooks/useServiceConnection.ts#L175-L204)
- [app/routes/api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [app/routes/api.system.diagnostics.ts:14-143](file://app/routes/api.system.diagnostics.ts#L14-L143)

### Browser Compatibility Issues
Symptoms:
- Preview window does not open or shows incorrect dimensions.
- Preview completion blocked due to browser verification state.

Steps:
- Verify browser verification state and requirements.
- Check preview window URL construction and frame calculations.

Actions:
- Use supported browsers and ensure modern features are available.
- Adjust device frame settings and orientation.

**Section sources**
- [app/lib/orchestrator/browser-verification.ts:8-32](file://app/lib/orchestrator/browser-verification.ts#L8-L32)
- [app/components/workbench/preview-window.ts:39-74](file://app/components/workbench/preview-window.ts#L39-L74)

### Error Handling and Recovery
Symptoms:
- Component crashes isolated by error boundaries.
- Service integration errors displayed with retry options.

Steps:
- Review error boundary callbacks and logs.
- Use generic error state to retry or dismiss.

Actions:
- Implement onError handlers to capture context.
- Retry failed operations where appropriate.

**Section sources**
- [app/components/@settings/tabs/providers/local/ErrorBoundary.tsx:17-36](file://app/components/@settings/tabs/providers/local/ErrorBoundary.tsx#L17-L36)
- [app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx:17-44](file://app/components/@settings/tabs/github/components/GitHubErrorBoundary.tsx#L17-L44)
- [app/components/@settings/shared/service-integration/ErrorState.tsx:17-42](file://app/components/@settings/shared/service-integration/ErrorState.tsx#L17-L42)

### Log Analysis and Debugging Techniques
Techniques:
- Enable debug mode to capture console, errors, network, terminal, and user actions.
- Generate and download debug logs for sharing with support.
- Filter logs by level and category; look for warnings and errors.

Procedures:
- Start debug capture, reproduce the issue, then generate the report.
- Inspect performance metrics and memory stats.
- Correlate timestamps across logs, network requests, and errors.

**Section sources**
- [app/utils/debugLogger.ts:116-246](file://app/utils/debugLogger.ts#L116-L246)
- [app/utils/debugLogger.ts:393-580](file://app/utils/debugLogger.ts#L393-L580)
- [app/utils/logger.ts:17-45](file://app/utils/logger.ts#L17-L45)
- [app/lib/stores/logs.ts:225-269](file://app/lib/stores/logs.ts#L225-L269)
- [app/lib/stores/logs.ts:385-434](file://app/lib/stores/logs.ts#L385-L434)

### Performance Profiling
Methods:
- Use performance logs to identify slow operations.
- Collect navigation timing and paint entries.
- Monitor memory usage via debug logger stats.

Guidance:
- Focus on operations exceeding thresholds.
- Reduce terminal log volume by adjusting debounce.
- Profile critical user journeys and compare before/after changes.

**Section sources**
- [app/utils/debug-environment.ts:129-180](file://app/utils/debug-environment.ts#L129-L180)
- [app/utils/debugLogger.ts:483-517](file://app/utils/debugLogger.ts#L483-L517)

### System Diagnostics
Endpoints:
- Health: evaluate environment and return status.
- System diagnostics: inspect environment, cookies, CORS, and external API reachability.

Usage:
- Call health endpoint to verify server readiness.
- Use diagnostics endpoint to gather environment details and external API status.

**Section sources**
- [app/routes/api.health.ts:5-10](file://app/routes/api.health.ts#L5-L10)
- [app/routes/api.system.diagnostics.ts:14-143](file://app/routes/api.system.diagnostics.ts#L14-L143)

### Deployment and Migration Issues
Common issues:
- Sandbox image mismatch.
- Workspace host directory paths incorrect.
- Backup/restore failures.

Steps:
- Rebuild sandbox image and align workspace directories.
- Validate backup manifests and SHA-256 checksums.
- Restore only with explicit confirmation.

**Section sources**
- [DEPLOY.md:53-64](file://DEPLOY.md#L53-L64)
- [DEPLOY.md:90-107](file://DEPLOY.md#L90-L107)

### Community Resources and Support
- Report bugs using the bug report route.
- Share debug logs and diagnostics output with maintainers.
- Follow contribution guidelines in the repository documentation.

[No sources needed since this section provides general guidance]

## Conclusion
This guide consolidates the application’s diagnostic tools, logging mechanisms, and troubleshooting procedures. By leveraging the debug logger, health and diagnostics endpoints, and connection utilities, you can quickly identify and resolve common issues. Use the provided steps for installation, configuration, API connectivity, browser compatibility, and performance profiling. When needed, collect comprehensive debug logs and share them with the community or support channels for further assistance.