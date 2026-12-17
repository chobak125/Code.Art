# System & Diagnostics API

<cite>
**Referenced Files in This Document**
- [api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)
- [api.system.disk-info.ts](file://app/routes/api.system.disk-info.ts)
- [api.system.git-info.ts](file://app/routes/api.system.git-info.ts)
- [api.health.ts](file://app/routes/api.health.ts)
- [api.ready.ts](file://app/routes/api.ready.ts)
- [health.ts](file://app/lib/.server/health.ts)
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
This document provides detailed API documentation for system monitoring and diagnostic endpoints exposed by the application. It covers:
- System diagnostics: /api/system/diagnostics
- Disk information: /api/system/disk-info
- Git repository info: /api/system/git-info
- Health checks: /api/health
- Readiness probes: /api/ready

These endpoints provide performance metrics, resource utilization, system status indicators, and troubleshooting data to support operational monitoring, alerting, and integration with external systems.

## Project Structure
The endpoints are implemented as React Router server routes under app/routes. Health and readiness logic is centralized in a shared server utility.

```mermaid
graph TB
subgraph "Routes"
D["/api/system/diagnostics<br/>api.system.diagnostics.ts"]
DI["/api/system/disk-info<br/>api.system.disk-info.ts"]
GI["/api/system/git-info<br/>api.system.git-info.ts"]
H["/api/health<br/>api.health.ts"]
R["/api/ready<br/>api.ready.ts"]
end
subgraph "Shared Logic"
HL["Health utilities<br/>health.ts"]
end
H --> HL
R --> HL
```

**Diagram sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

**Section sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

## Core Components
- /api/system/diagnostics: Aggregates environment variables, cookie presence, CORS configuration, and reachability tests to GitHub and Netlify APIs. Returns technical request details for troubleshooting.
- /api/system/disk-info: Returns disk usage per filesystem/mountpoint across platforms (macOS, Linux, Windows). Falls back to mock data in development or error when unsupported.
- /api/system/git-info: Provides local Git metadata via build-time constants and optional GitHub user/repos/orgs/activity actions using server-side tokens.
- /api/health: Reports runtime backend type and database connectivity status.
- /api/ready: Stricter than health; includes migration readiness and returns HTTP 503 if not ready unless explicitly allowed.

**Section sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

## Architecture Overview
The endpoints follow a consistent pattern:
- Route handlers parse requests and return JSON responses.
- Shared health/readiness logic centralizes database checks and environment resolution.
- External integrations (GitHub, Netlify) are probed from the server side where applicable.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Router as "React Router"
participant Diag as "/api/system/diagnostics"
participant Disk as "/api/system/disk-info"
participant Git as "/api/system/git-info"
participant Health as "/api/health"
participant Ready as "/api/ready"
participant Utils as "health.ts"
Client->>Router : GET /api/system/diagnostics
Router->>Diag : loader()
Diag-->>Client : {environment, cookies, corsStatus, externalApis, technicalDetails}
Client->>Router : GET /api/system/disk-info
Router->>Disk : loader()/action()
Disk-->>Client : [{filesystem,size,used,available,percentage,mountpoint,timestamp,error?}]
Client->>Router : GET /api/system/git-info?action=getUser|getRepos|getOrgs|getActivity
Router->>Git : loader()
Git-->>Client : {user|repos+stats|organizations|recentActivity}
Client->>Router : GET /api/health
Router->>Health : loader()
Health->>Utils : evaluateHealthStatus(env)
Utils-->>Health : {report, httpStatus}
Health-->>Client : report
Client->>Router : GET /api/ready
Router->>Ready : loader()
Ready->>Utils : evaluateReadinessStatus(env)
Utils-->>Ready : {report, httpStatus}
Ready-->>Client : report
```

**Diagram sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

## Detailed Component Analysis

### /api/system/diagnostics
Purpose: Provide a comprehensive diagnostic snapshot including environment variables, cookie presence, CORS headers, and reachability of external APIs.

Key behaviors:
- Environment variables: reports presence of GitHub and Netlify tokens and current NODE_ENV.
- Cookies: parses Cookie header and reports presence of githubToken, githubUsername, netlifyToken.
- Local storage: notes that it can only be checked client-side and lists keys to check.
- CORS: returns configured CORS headers.
- External APIs: attempts to reach GitHub and Netlify endpoints and reports status.
- Technical details: includes server timestamp, User-Agent, Referer, Host, method, and URL.

Response fields:
- status: string
- environment: object with hasGithubToken, hasNetlifyToken, nodeEnv
- cookies: object with hasGithubTokenCookie, hasGithubUsernameCookie, hasNetlifyCookie
- localStorage: object with explanation and keys to check
- apiEndpoints: object listing internal endpoints for testing
- externalApis: object with github and netlify reachability
- corsStatus: object with Access-Control-* headers
- technicalDetails: object with serverTimestamp, userAgent, referrer, host, method, url

Error handling:
- Network errors to external APIs are captured and returned within externalApis without failing the response.

CORS:
- Response includes standard CORS headers.

Example usage:
- Use this endpoint to validate environment setup, token presence, and network reachability during onboarding or incident triage.

**Section sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)

### /api/system/disk-info
Purpose: Return disk usage information per filesystem/mountpoint.

Key behaviors:
- Platform detection: macOS, Linux, Windows.
- Uses shell commands to gather disk stats:
  - macOS/Linux: df -k
  - Windows: PowerShell Get-PSDrive
- Filters out virtual or non-physical disks based on platform-specific rules.
- Development fallback: returns mock data when child_process is unavailable but running in development.
- Unsupported environments: returns an error entry indicating unavailability.

Response schema (array of objects):
- filesystem: string
- size: number (bytes)
- used: number (bytes)
- available: number (bytes)
- percentage: number
- mountpoint: string
- timestamp: string (ISO)
- error?: string (present when unavailable or failed)

HTTP status:
- 200 on success
- 500 if an unexpected error occurs

Notes:
- In Cloudflare or other non-Node runtimes without child_process, returns an error entry unless in development mode.

**Section sources**
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)

### /api/system/git-info
Purpose: Provide local Git metadata and optionally interact with GitHub APIs for user, repositories, organizations, and activity.

Key behaviors:
- Local Git info: populated from build-time constants with safe defaults for development.
- Actions supported via query parameter action:
  - getUser: fetches authenticated GitHub user profile
  - getRepos: fetches user repos and gists, computes aggregate stats (stars, forks, languages)
  - getOrgs: fetches user organizations
  - getActivity: fetches recent events for a username found in cookies
- Token resolution order:
  1. Server env GITHUB_ACCESS_TOKEN
  2. Authorization Bearer header
  3. Cookie githubToken
- Handles OPTIONS preflight with CORS headers.
- Error handling:
  - Missing token returns 401
  - Missing username for getActivity returns 400
  - GitHub API errors return 500 with message

Response schemas:
- Default (no action): { local: { commitHash, branch, commitTime, author, email, remoteUrl, repoName }, timestamp }
- getUser: { user: ... }
- getRepos: { repos: [...], stats: { totalStars, totalForks, languages, totalGists } }
- getOrgs: { organizations: [...] }
- getActivity: { recentActivity: [...] }

CORS:
- All responses include Access-Control-Allow-Origin and Methods headers.

**Section sources**
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)

### /api/health
Purpose: Report service health including runtime backend type and database connectivity.

Key behaviors:
- Determines runtime backend from environment variable (docker vs webcontainer).
- Checks if database is configured and reachable.
- Returns HTTP 200 when healthy, 503 when degraded due to database errors.

Response schema:
- status: 'healthy' | 'degraded'
- timestamp: string (ISO)
- database: 'connected' | 'not_configured' | 'error'
- runtimeBackend: 'docker' | 'webcontainer'

**Section sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

### /api/ready
Purpose: Indicate whether the service is fully ready to receive traffic, including database migrations.

Key behaviors:
- Same runtime backend detection as health.
- If database is not configured:
  - Respects CODEART_ALLOW_UNCONFIGURED_DB to decide HTTP status and status field.
- Attempts to ensure database readiness and execute a simple query.
- Returns HTTP 200 when ready, 503 otherwise.
- Adds Cache-Control: no-store to prevent caching.

Response schema:
- Extends health report with:
  - migrations: 'ready' | 'not_configured' | 'error'

**Section sources**
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

## Dependency Analysis
- Routes depend on:
  - React Router LoaderFunction/ActionFunctionArgs
  - Node process.env and request headers
  - Optional child_process.execSync for disk info
  - Shared health utilities for database checks
- Health utilities depend on:
  - Database client helpers for configuration and readiness
  - Environment variable resolution

```mermaid
graph LR
A["api.system.diagnostics.ts"] --> B["Request Headers<br/>Cookies"]
A --> C["External APIs<br/>GitHub/Netlify"]
D["api.system.disk-info.ts"] --> E["child_process.execSync"]
F["api.system.git-info.ts"] --> G["GitHub API"]
H["api.health.ts"] --> I["health.ts"]
J["api.ready.ts"] --> I
I --> K["Database Client Helpers"]
```

**Diagram sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

**Section sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.ready.ts:1-14](file://app/routes/api.ready.ts#L1-L14)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

## Performance Considerations
- /api/system/disk-info executes OS commands; avoid high-frequency polling in production. Consider caching results at the edge or orchestrator layer.
- /api/system/git-info actions call GitHub APIs; respect rate limits and cache aggregated stats where appropriate.
- /api/health and /api/ready perform database queries; ensure connection pooling and timeouts are tuned for your deployment target.
- Add Cache-Control headers judiciously; /api/ready already uses no-store.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- No GitHub token available:
  - Ensure GITHUB_ACCESS_TOKEN is set server-side or pass Authorization Bearer token or cookie githubToken.
  - The endpoint returns 401 when no token is present.
- GitHub username missing for getActivity:
  - Ensure githubUsername cookie is present; otherwise returns 400.
- Disk info unavailable:
  - In non-Node environments without child_process, expect an error entry unless in development.
  - On unsupported platforms, an error entry indicates the limitation.
- Health degraded:
  - Check database configuration and connectivity; the endpoint returns 503 when database errors occur.
- Readiness not satisfied:
  - Verify database migrations have completed; if database is not configured, set CODEART_ALLOW_UNCONFIGURED_DB=true to allow 200 with degraded status.

Operational tips:
- Use /api/system/diagnostics to capture environment, cookies, CORS, and external API reachability during incidents.
- Monitor /api/ready before routing traffic; treat 503 as “do not serve”.
- For disk usage alerts, define thresholds on percentage and available space; consider aggregating across multiple mounts.

**Section sources**
- [api.system.git-info.ts:1-335](file://app/routes/api.system.git-info.ts#L1-L335)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [health.ts:1-109](file://app/lib/.server/health.ts#L1-L109)

## Conclusion
The system and diagnostics endpoints provide essential observability into environment configuration, external connectivity, disk utilization, Git context, and service health/readiness. Integrating these endpoints into your monitoring stack enables proactive alerting and faster incident resolution.

[No sources needed since this section summarizes without analyzing specific files]