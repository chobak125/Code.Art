# Vercel User Management API

<cite>
**Referenced Files in This Document**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
- [security.ts](file://app/lib/security.ts)
- [platform.ts](file://app/config/platform.ts)
- [rate-limit.ts](file://app/lib/.server/api/rate-limit.ts)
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
This document provides comprehensive API documentation for the Vercel integration endpoints exposed by this application. It covers user authentication, project discovery, deployment management, and environment variable handling. It also documents Vercel CLI integration patterns, access token scopes, rate limiting strategies, and error handling for deployment operations. Examples are provided to authenticate with Vercel, list projects, and manage deployment configurations.

## Project Structure
The Vercel integration is implemented across server routes, a client-side store, UI components, shared types, and security/rate-limiting utilities. The key files are:
- Server routes:
  - User and project listing: app/routes/api.vercel-user.ts
  - Deployment management: app/routes/api.vercel-deploy.ts
- Client-side state and helpers:
  - Store and auto-connect logic: app/lib/stores/vercel.ts
- Types:
  - Shared Vercel data models: app/types/vercel.ts
- UI:
  - Settings tab and connection form: app/components/@settings/tabs/vercel/VercelTab.tsx
  - Connection component: app/components/@settings/tabs/vercel/components/VercelConnection.tsx
- Security and platform configuration:
  - Security wrapper and headers: app/lib/security.ts
  - Platform feature flags: app/config/platform.ts
  - Rate limiting: app/lib/.server/api/rate-limit.ts

```mermaid
graph TB
subgraph "Client"
VT["VercelTab.tsx"]
VC["VercelConnection.tsx"]
VS["vercel.ts (store)"]
end
subgraph "Server Routes"
RU["api.vercel-user.ts"]
RD["api.vercel-deploy.ts"]
end
subgraph "Shared"
TY["types/vercel.ts"]
SEC["lib/security.ts"]
PLAT["config/platform.ts"]
RL["lib/.server/api/rate-limit.ts"]
end
VT --> VS
VC --> VS
VS --> RU
VS --> RD
RU --> SEC
RD --> SEC
RU --> PLAT
RD --> PLAT
SEC --> RL
VT --> TY
VC --> TY
```

**Diagram sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [vercel.ts (store):1-209](file://app/lib/stores/vercel.ts#L1-L209)
- [vercel.ts (types):1-68](file://app/types/vercel.ts#L1-L68)
- [VercelTab.tsx:1-800](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L1-L800)
- [VercelConnection.tsx:1-369](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L1-L369)
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

**Section sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [vercel.ts (store):1-209](file://app/lib/stores/vercel.ts#L1-L209)
- [vercel.ts (types):1-68](file://app/types/vercel.ts#L1-L68)
- [VercelTab.tsx:1-800](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L1-L800)
- [VercelConnection.tsx:1-369](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L1-L369)
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)

## Core Components
- Authentication and user info:
  - GET /api/vercel-user returns normalized user profile after validating a Bearer token from cookies, environment variables, or Authorization header.
- Project discovery:
  - POST /api/vercel-user with action=get_projects lists projects via Vercel API v13/projects.
- Deployment management:
  - GET /api/vercel-deploy?projectId=...&token=... fetches project info and latest deployment.
  - POST /api/vercel-deploy creates or reuses a project, builds framework-specific deployment config, uploads files, and polls until READY or ERROR.

Key behaviors:
- Token resolution order: cookie > Cloudflare env > process.env > Authorization header.
- Connector gating: external cloud connectors can be disabled at runtime; when disabled, routes return a 403 with code EXTERNAL_CLOUD_DISABLED.
- Security wrapper enforces allowed methods, CORS, and IP-based rate limiting.

**Section sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)

## Architecture Overview
The integration follows a layered architecture:
- Client components call internal routes that proxy calls to Vercel APIs using a validated token.
- A store manages connection state, auto-connects using an environment token, and fetches stats.
- Security middleware applies rate limiting and security headers.
- Platform configuration toggles connector availability.

```mermaid
sequenceDiagram
participant UI as "UI Components"
participant Store as "vercel.ts (store)"
participant RouteUser as "/api/vercel-user"
participant RouteDeploy as "/api/vercel-deploy"
participant Vercel as "Vercel API"
UI->>Store : initialize/autoConnect
Store->>RouteUser : GET /api/vercel-user
RouteUser->>Vercel : GET /v2/user
Vercel-->>RouteUser : user profile
RouteUser-->>Store : normalized user
Store->>RouteUser : POST action=get_projects
RouteUser->>Vercel : GET /v13/projects
Vercel-->>RouteUser : projects list
RouteUser-->>Store : projects + totalProjects
UI->>RouteDeploy : POST deploy (files, token, chatId, framework?)
RouteDeploy->>Vercel : POST /v9/projects (if needed)
RouteDeploy->>Vercel : POST /v13/deployments
RouteDeploy->>Vercel : GET /v13/deployments/ : id (poll)
Vercel-->>RouteDeploy : READY/ERROR
RouteDeploy-->>UI : success + url
```

**Diagram sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [vercel.ts (store):1-209](file://app/lib/stores/vercel.ts#L1-L209)

## Detailed Component Analysis

### Authentication and User Info
- Endpoint: GET /api/vercel-user
- Purpose: Validate token and return normalized user profile.
- Token resolution:
  - Cookie: getApiKeysFromCookie(cookieHeader)
  - Environment: context.cloudflare.env.VITE_VERCEL_ACCESS_TOKEN or process.env.VITE_VERCEL_ACCESS_TOKEN
  - Header: Authorization: Bearer <token>
- Response shape: id, name, email, avatar, username.
- Error handling:
  - 401 if token missing or invalid.
  - 500 on unexpected errors with details.

```mermaid
flowchart TD
Start(["GET /api/vercel-user"]) --> CheckEnabled{"Connector enabled?"}
CheckEnabled --> |No| Disabled["Return 403 EXTERNAL_CLOUD_DISABLED"]
CheckEnabled --> |Yes| ResolveToken["Resolve token from cookie/env/header"]
ResolveToken --> HasToken{"Token present?"}
HasToken --> |No| Unauthorized["Return 401 'Vercel token not found'"]
HasToken --> |Yes| CallVercel["GET https://api.vercel.com/v2/user"]
CallVercel --> Ok{"Response ok?"}
Ok --> |No| HandleErr["Map 401 -> Invalid token<br/>Else throw error"]
Ok --> |Yes| Normalize["Normalize user fields"]
Normalize --> Return["Return {id,name,email,avatar,username}"]
```

**Diagram sources**
- [api.vercel-user.ts:5-82](file://app/routes/api.vercel-user.ts#L5-L82)

**Section sources**
- [api.vercel-user.ts:5-82](file://app/routes/api.vercel-user.ts#L5-L82)

### Project Discovery
- Endpoint: POST /api/vercel-user
- Action: get_projects
- Purpose: List user’s projects via Vercel API v13/projects.
- Input: Form field action=get_projects; token resolved same as above.
- Output: projects array with id, name, framework, public, createdAt, updatedAt; totalProjects count.
- Error handling:
  - 400 for invalid action.
  - 500 on failures with details.

```mermaid
flowchart TD
Start(["POST /api/vercel-user?action=get_projects"]) --> ResolveToken["Resolve token"]
ResolveToken --> CallProjects["GET https://api.vercel.com/v13/projects"]
CallProjects --> Ok{"Response ok?"}
Ok --> |No| ThrowErr["Throw error with status"]
Ok --> |Yes| Map["Map to {id,name,framework,public,createdAt,updatedAt}"]
Map --> Return["Return {projects,totalProjects}"]
```

**Diagram sources**
- [api.vercel-user.ts:84-169](file://app/routes/api.vercel-user.ts#L84-L169)

**Section sources**
- [api.vercel-user.ts:84-169](file://app/routes/api.vercel-user.ts#L84-L169)

### Deployment Management
- Endpoints:
  - GET /api/vercel-deploy?projectId=...&token=...
  - POST /api/vercel-deploy
- GET behavior:
  - Fetches project info and latest deployment via Vercel API v9/projects and v6/deployments.
  - Returns project and deploy objects with URLs.
- POST behavior:
  - Validates token presence.
  - Detects framework from sourceFiles if not provided.
  - Creates project if projectId missing or existing project lookup fails.
  - Builds deployment config per framework (buildCommand, outputDirectory).
  - Uploads files (source or build output depending on framework).
  - Polls deployment status until READY or ERROR or timeout.
- Error handling:
  - 400 for missing parameters or failed create/deploy.
  - 500 for deployment failure or timeout.

```mermaid
sequenceDiagram
participant Client as "Client"
participant DeployRoute as "POST /api/vercel-deploy"
participant Vercel as "Vercel API"
Client->>DeployRoute : {projectId?, files, sourceFiles, token, chatId, framework?}
DeployRoute->>DeployRoute : detectFramework(sourceFiles)
alt no projectId
DeployRoute->>Vercel : POST /v9/projects
Vercel-->>DeployRoute : new project
else has projectId
DeployRoute->>Vercel : GET /v9/projects/ : projectId
Vercel-->>DeployRoute : existing project or 404
end
DeployRoute->>Vercel : POST /v13/deployments (files + config)
loop poll up to maxRetries
DeployRoute->>Vercel : GET /v13/deployments/ : id
Vercel-->>DeployRoute : {readyState,url}
end
DeployRoute-->>Client : {success,deploy : {id,state,url},project}
```

**Diagram sources**
- [api.vercel-deploy.ts:176-237](file://app/routes/api.vercel-deploy.ts#L176-L237)
- [api.vercel-deploy.ts:247-499](file://app/routes/api.vercel-deploy.ts#L247-L499)

**Section sources**
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)

### Client Store and Auto-Connect
- Responsibilities:
  - Initialize connection from localStorage or environment token.
  - Auto-connect by calling Vercel API v2/user.
  - Fetch stats (projects + latest deployments) via Vercel API v9/projects and v6/deployments.
  - Persist connection state to localStorage.
- Key functions:
  - updateVercelConnection(updates)
  - autoConnectVercel()
  - initializeVercelConnection()
  - fetchVercelStats(token)

```mermaid
flowchart TD
Init(["initializeVercelConnection"]) --> EnvToken{"env token exists?"}
EnvToken --> |Yes| Update["updateVercelConnection({token})"]
Update --> FetchStats["fetchVercelStats(token)"]
EnvToken --> |No| Wait["Wait for manual connect"]
FetchStats --> Projects["GET /v9/projects"]
Projects --> Latest["GET /v6/deployments per project"]
Latest --> State["Update stats in store"]
```

**Diagram sources**
- [vercel.ts (store):66-141](file://app/lib/stores/vercel.ts#L66-L141)
- [vercel.ts (store):145-209](file://app/lib/stores/vercel.ts#L145-L209)

**Section sources**
- [vercel.ts (store):1-209](file://app/lib/stores/vercel.ts#L1-L209)

### UI Integration Patterns
- VercelTab:
  - Uses useConnectionTest hook to test connectivity via /api/vercel-user.
  - Displays overview metrics, project health, and actions (redeploy, view dashboard, delete project).
  - Calls Vercel API directly for some actions (e.g., redeploy, delete) using stored token.
- VercelConnection:
  - Provides token input, connects by calling Vercel API v2/user, sets secure cookie for server-side access, and fetches stats.

Best practices:
- Prefer server-side proxies (/api/*) for sensitive tokens.
- Use secure cookies for server-side token access.
- Show clear error states and retry affordances.

**Section sources**
- [VercelTab.tsx:1-800](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L1-L800)
- [VercelConnection.tsx:1-369](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L1-L369)

## Dependency Analysis
- Routes depend on:
  - Security wrapper for method enforcement, CORS, and IP rate limiting.
  - Platform config to gate connectors.
  - Vercel API endpoints for user, projects, deployments.
- Store depends on:
  - Vercel API endpoints for user and projects.
  - LocalStorage for persistence.
- UI depends on:
  - Store for state and actions.
  - Shared types for consistent shapes.

```mermaid
graph LR
SEC["security.ts"] --> RU["api.vercel-user.ts"]
SEC --> RD["api.vercel-deploy.ts"]
PLAT["platform.ts"] --> RU
PLAT --> RD
RL["rate-limit.ts"] --> SEC
TY["types/vercel.ts"] --> VT["VercelTab.tsx"]
TY --> VC["VercelConnection.tsx"]
VS["vercel.ts (store)"] --> RU
VS --> RD
```

**Diagram sources**
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [vercel.ts (store):1-209](file://app/lib/stores/vercel.ts#L1-L209)
- [vercel.ts (types):1-68](file://app/types/vercel.ts#L1-L68)
- [VercelTab.tsx:1-800](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L1-L800)
- [VercelConnection.tsx:1-369](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L1-L369)

**Section sources**
- [security.ts:1-424](file://app/lib/security.ts#L1-L424)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [rate-limit.ts:1-345](file://app/lib/.server/api/rate-limit.ts#L1-L345)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [vercel.ts (store):1-209](file://app/lib/stores/vercel.ts#L1-L209)
- [vercel.ts (types):1-68](file://app/types/vercel.ts#L1-L68)
- [VercelTab.tsx:1-800](file://app/components/@settings/tabs/vercel/VercelTab.tsx#L1-L800)
- [VercelConnection.tsx:1-369](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx#L1-L369)

## Performance Considerations
- Polling strategy:
  - Deployment polling uses a fixed interval with a maximum retry count to avoid long-running requests.
- Parallelization:
  - Stats fetching uses Promise.all to concurrently request latest deployments per project.
- Caching:
  - Store persists connection state to localStorage to reduce repeated auth flows.
- Rate limiting:
  - IP-based limiter prevents abuse; ensure clients respect Retry-After and X-RateLimit-* headers.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 401 Invalid Vercel token:
  - Ensure token is valid and has sufficient scopes (user read, projects read/write, deployments create/read).
  - Verify token resolution order: cookie > env > header.
- 403 EXTERNAL_CLOUD_DISABLED:
  - External connectors are disabled by default; enable vercel in platform config if required.
- 400 Missing parameters:
  - For GET /api/vercel-deploy, include both projectId and token.
  - For POST /api/vercel-deploy, include token and either files or sourceFiles.
- Deployment timeouts:
  - Increase max retries or adjust polling interval if builds take longer than expected.
- Rate limited:
  - Respect Retry-After and X-RateLimit-Remaining headers; implement backoff.

**Section sources**
- [api.vercel-user.ts:30-82](file://app/routes/api.vercel-user.ts#L30-L82)
- [api.vercel-deploy.ts:176-237](file://app/routes/api.vercel-deploy.ts#L176-L237)
- [api.vercel-deploy.ts:247-499](file://app/routes/api.vercel-deploy.ts#L247-L499)
- [platform.ts:32-45](file://app/config/platform.ts#L32-L45)
- [security.ts:279-297](file://app/lib/security.ts#L279-L297)
- [rate-limit.ts:315-339](file://app/lib/.server/api/rate-limit.ts#L315-L339)

## Conclusion
This integration provides a robust bridge between the application and Vercel’s APIs for user management, project discovery, and deployment automation. It emphasizes secure token handling, connector gating, and resilient error handling. Clients should prefer server-side proxies, respect rate limits, and handle errors gracefully.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### API Reference

- GET /api/vercel-user
  - Purpose: Authenticate and return user profile.
  - Auth: Bearer token from cookie/env/header.
  - Response: { id, name, email, avatar, username }
  - Errors: 401 (missing/invalid), 500 (unexpected)

- POST /api/vercel-user
  - Action: get_projects
  - Purpose: List projects.
  - Response: { projects[], totalProjects }
  - Errors: 400 (invalid action), 500 (failures)

- GET /api/vercel-deploy?projectId=...&token=...
  - Purpose: Get project info and latest deployment.
  - Response: { project:{id,name,url}, deploy:{id,state,url} }
  - Errors: 400 (missing params/fetch fail), 500 (unexpected)

- POST /api/vercel-deploy
  - Body: { projectId?, files, sourceFiles, token, chatId, framework? }
  - Purpose: Create/reuse project, upload files, deploy, poll status.
  - Response: { success:true, deploy:{id,state,url}, project:{id,name,url,chatId} }
  - Errors: 400 (missing/invalid), 500 (deployment failure/timeout)

### Access Token Scopes
- Required scopes typically include:
  - Read user profile
  - Read/write projects
  - Create/read deployments
- Ensure your Personal Access Token includes these scopes in Vercel settings.

### Vercel CLI Integration Patterns
- Use the same token in Vercel CLI to mirror server-side behavior.
- Automate deployments with Vercel CLI commands that match detected frameworks and build outputs.
- Store tokens securely and pass them via environment variables or CI secrets.

### Rate Limiting Strategies
- Client-side:
  - Respect Retry-After and X-RateLimit-* headers.
  - Implement exponential backoff with jitter.
- Server-side:
  - IP-based limiter applied via security wrapper.
  - Fallback rules apply to endpoints without explicit budgets.

**Section sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [security.ts:279-297](file://app/lib/security.ts#L279-L297)
- [rate-limit.ts:98-125](file://app/lib/.server/api/rate-limit.ts#L98-L125)
- [rate-limit.ts:315-339](file://app/lib/.server/api/rate-limit.ts#L315-L339)