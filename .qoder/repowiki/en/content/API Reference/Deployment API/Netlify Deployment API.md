# Netlify Deployment API

<cite>
**Referenced Files in This Document**
- [api.netlify-deploy.ts](file://app/routes/api.netlify-deploy.ts)
- [api.netlify-user.ts](file://app/routes/api.netlify-user.ts)
- [netlifyApi.ts](file://app/lib/services/netlifyApi.ts)
- [netlify.ts](file://app/types/netlify.ts)
- [NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [NetlifyTab.tsx](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx)
- [NetlifyConnection.tsx](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx)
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
This document provides comprehensive API documentation for the Netlify-specific deployment endpoints and integration within the application. It covers OAuth-style token authentication, site creation, build hooks, environment configuration, deployment monitoring, continuous deployment setup, form handling, redirects configuration, plugin management, automated deployments, custom build processes, environment variable injection, and troubleshooting common Netlify deployment issues.

The implementation uses a server-side route to orchestrate Netlify API calls with bearer tokens, while client components handle UI flows such as connecting via token, listing sites, triggering builds, managing deploys, and monitoring status.

## Project Structure
The Netlify integration spans several layers:
- Server routes that proxy requests to Netlify’s REST API using bearer tokens
- Client components for connection management, site operations, and deployment workflows
- Shared types describing Netlify entities (sites, deploys, builds, user)
- A small utility for constructing authenticated Netlify API requests

```mermaid
graph TB
subgraph "Client"
NC["NetlifyConnection.tsx"]
NT["NetlifyTab.tsx"]
ND["NetlifyDeploy.client.tsx"]
end
subgraph "Server Routes"
R1["api.netlify-user.ts"]
R2["api.netlify-deploy.ts"]
end
subgraph "Shared"
T["types/netlify.ts"]
S["lib/services/netlifyApi.ts"]
end
subgraph "External"
NAPI["Netlify REST API v1"]
end
NC --> R1
NT --> R1
ND --> R2
R1 --> NAPI
R2 --> NAPI
NC --> NAPI
NT --> NAPI
ND --> NAPI
T --> NC
T --> NT
T --> ND
S --> NAPI
```

**Diagram sources**
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)
- [NetlifyConnection.tsx:1-991](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L991)
- [NetlifyTab.tsx:1-1455](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L1455)
- [NetlifyDeploy.client.tsx:1-252](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L252)

**Section sources**
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)
- [NetlifyConnection.tsx:1-991](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L991)
- [NetlifyTab.tsx:1-1455](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L1455)
- [NetlifyDeploy.client.tsx:1-252](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L252)

## Core Components
- Server Route: Netlify User Info and Sites
  - GET /api/netlify-user: Validates connector enablement, retrieves token from cookies or environment, and proxies to Netlify’s user endpoint.
  - POST /api/netlify-user: Supports action get_sites to list user sites.
- Server Route: Netlify Deploy Orchestration
  - POST /api/netlify-deploy: Accepts files, optional siteId, token, and chatId; creates site if needed, prepares deploy, polls until ready, uploads files, and returns final deploy info.
- Client Utilities
  - fetchNetlify(token, path): Adds Authorization header and calls Netlify API base URL.
- Types
  - NetlifySite, NetlifyDeploy, NetlifyBuild, NetlifyUser, NetlifyStats, NetlifyConnectionState, NetlifySiteInfo define data contracts used across components and routes.

Key responsibilities:
- Authentication: Bearer token passed by client or resolved server-side from cookies/env.
- Site lifecycle: Create site if missing, fetch existing site details.
- Deploy lifecycle: Prepare deploy, poll state, upload files, return final URL/state.
- Monitoring: Poll deploy status, surface errors, and provide success feedback.

**Section sources**
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)

## Architecture Overview
The architecture follows a thin-client pattern where the server routes act as secure proxies to Netlify’s REST API. The client components manage UI state, collect build artifacts, and call server routes to perform actions requiring server-side token resolution or controlled API access.

```mermaid
sequenceDiagram
participant UI as "UI Components"
participant SRV as "Server Routes"
participant NET as "Netlify API v1"
UI->>SRV : POST /api/netlify-deploy {files, token?, chatId}
SRV->>NET : POST /sites (create if needed)
NET-->>SRV : site info
SRV->>NET : POST /sites/{id}/deploys (prepare)
NET-->>SRV : deploy id + state
loop Poll until prepared/uploaded
SRV->>NET : GET /sites/{id}/deploys/{deployId}
NET-->>SRV : status
end
SRV->>NET : PUT /deploys/{deployId}/files/* (upload)
NET-->>SRV : 200 OK
SRV-->>UI : {success, deploy, site}
```

**Diagram sources**
- [api.netlify-deploy.ts:29-282](file://app/routes/api.netlify-deploy.ts#L29-L282)

## Detailed Component Analysis

### Server Route: Netlify User Info and Sites
- GET /api/netlify-user
  - Validates connector enablement.
  - Resolves token from cookie-based keys or environment variables.
  - Proxies to Netlify user endpoint and returns normalized user fields.
- POST /api/netlify-user
  - Action get_sites lists all sites under the authenticated account.
  - Returns site metadata including admin_url and build_settings.

Security and error handling:
- Rate limiting and allowed methods are enforced via security wrapper.
- Errors include detailed messages and HTTP status codes.

Operational notes:
- Token resolution order prioritizes cookie-derived keys, then context env, then process.env.
- If no token is found, returns 401 with descriptive error.

**Section sources**
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)

### Server Route: Netlify Deploy Orchestration
- POST /api/netlify-deploy
  - Input: files map, optional siteId, token, chatId.
  - Behavior:
    - If siteId not provided or invalid, create new site with name derived from chatId and timestamp.
    - Compute SHA-1 digests for each file path.
    - Create async deploy with skip_processing false and draft false.
    - Poll deploy status until prepared/uploaded, then upload files one-by-one with retries.
    - Return final deploy info and site info when state is ready.
  - Error handling:
    - Reads Netlify error responses robustly (JSON or text).
    - Returns structured error objects with status codes.

```mermaid
flowchart TD
Start(["Start"]) --> CheckToken["Validate token present"]
CheckToken --> |Missing| Err401["Return 401 Not connected"]
CheckToken --> |Present| ResolveSite["Resolve or create site"]
ResolveSite --> CreateDigests["Create file digests"]
CreateDigests --> PrepareDeploy["Prepare deploy (async)"]
PrepareDeploy --> PollStatus{"Poll status"}
PollStatus --> |prepared/uploaded| UploadFiles["Upload files with retries"]
PollStatus --> |error| ErrDeploy["Return error with message"]
UploadFiles --> WaitReady{"Wait for ready"}
WaitReady --> |ready| Success["Return deploy + site info"]
WaitReady --> |timeout| ErrTimeout["Return timeout error"]
```

**Diagram sources**
- [api.netlify-deploy.ts:29-282](file://app/routes/api.netlify-deploy.ts#L29-L282)

**Section sources**
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)

### Client Utilities and Types
- fetchNetlify(token, path, init?)
  - Adds Authorization header and forwards request to Netlify API base URL.
- Types
  - NetlifySite: includes id, name, url, ssl_url, admin_url, created_at, updated_at, state, branch, custom_domain, build_settings, published_deploy.
  - NetlifyDeploy: includes id, site_id, state, name, url, ssl_url, admin_url, deploy_url, deploy_ssl_url, screenshot_url, branch, commit_ref, commit_url, created_at, updated_at, published_at, title, framework, error_message.
  - NetlifyBuild: includes id, deploy_id, sha, done, error, created_at.
  - NetlifyUser: includes id, slug, email, full_name, avatar_url.
  - NetlifyStats: aggregates sites, totalSites, deploys, builds, lastDeployTime, totalDeploys, totalBuilds, lastUpdated.
  - NetlifyConnectionState: extends ServiceConnectionState with NetlifyUser and NetlifyStats.
  - NetlifySiteInfo: includes id, name, url, chatId.

These types ensure consistent contracts between server routes and client components.

**Section sources**
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)

### Client Components: Connection, Tabs, and Deployment Flow
- NetlifyConnection.tsx
  - Manages token input, connects to Netlify, tests connection, fetches stats, displays sites and recent deploys, and exposes actions like clear cache, manage environment, trigger build, view functions, analytics, delete site.
  - Uses direct browser fetch calls to Netlify API with bearer token from local state.
- NetlifyTab.tsx
  - Provides advanced UI for site actions, deploy management (lock/unlock/publish), and statistics dashboards.
  - Implements permission checks and integrates with stores for connection state.
- NetlifyDeploy.client.tsx
  - Orchestrates build execution in WebContainer, collects build output files, calls server route /api/netlify-deploy, polls deploy status, updates UI artifacts, and persists siteId per chat.

```mermaid
sequenceDiagram
participant UI as "NetlifyDeploy.client.tsx"
participant SRV as "/api/netlify-deploy"
participant NET as "Netlify API v1"
UI->>UI : Build project in WebContainer
UI->>SRV : POST {files, token, chatId}
SRV->>NET : Create site if needed
SRV->>NET : Prepare deploy
SRV->>NET : Upload files
SRV-->>UI : {success, deploy, site}
UI->>NET : Poll deploy status
NET-->>UI : ready | error
UI->>UI : Update artifact and show URL
```

**Diagram sources**
- [NetlifyDeploy.client.tsx:1-252](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L252)
- [api.netlify-deploy.ts:29-282](file://app/routes/api.netlify-deploy.ts#L29-L282)

**Section sources**
- [NetlifyConnection.tsx:1-991](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L991)
- [NetlifyTab.tsx:1-1455](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L1455)
- [NetlifyDeploy.client.tsx:1-252](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L252)

## Dependency Analysis
- Server routes depend on platform configuration to enable/disable connectors and use security wrappers for rate limiting and method restrictions.
- Client components depend on shared types for consistent data shapes and may call Netlify API directly or via server routes.
- Utility function fetchNetlify centralizes Authorization header construction.

```mermaid
graph LR
A["NetlifyConnection.tsx"] --> C["types/netlify.ts"]
B["NetlifyTab.tsx"] --> C
D["NetlifyDeploy.client.tsx"] --> C
E["api.netlify-user.ts"] --> F["platform config"]
G["api.netlify-deploy.ts"] --> H["crypto (SHA-1)"]
I["lib/services/netlifyApi.ts"] --> J["Netlify API v1"]
```

**Diagram sources**
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)

**Section sources**
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)

## Performance Considerations
- File upload strategy:
  - Digests computed server-side to prepare deploy efficiently.
  - Files uploaded sequentially with retry logic to mitigate transient failures.
- Polling intervals:
  - Server route polls every second up to a maximum retry count to avoid excessive load.
  - Client component polls deploy status with bounded attempts and timeouts.
- Batching:
  - Stats fetching batches site queries to reduce API pressure.
- Recommendations:
  - Consider streaming large file sets or chunked uploads for very large projects.
  - Implement exponential backoff for retries to improve resilience.
  - Cache site information locally to minimize repeated fetches.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Not connected to Netlify
  - Ensure token is provided or environment variable is set.
  - Verify connector is enabled in platform configuration.
- Invalid Netlify token
  - Confirm token permissions include sites and deploys scopes.
  - Re-authenticate and refresh stored token.
- Failed to create site
  - Check Netlify API response details returned by readNetlifyError.
  - Validate naming constraints and quota limits.
- Deploy preparation failed
  - Inspect error_message from Netlify status polling.
  - Ensure files map contains valid paths and content.
- Upload failures
  - Retries are implemented; check logs for specific file paths.
  - Validate Content-Type and Authorization headers.
- Free account limitations
  - Some features (cache purge, analytics, functions) may be restricted.
  - UI provides warnings and fallbacks for free accounts.

Operational tips:
- Use GET /api/netlify-user to validate connectivity and token validity.
- Monitor deploy status via polling endpoints exposed by server route.
- Review toast notifications and console logs for actionable errors.

**Section sources**
- [api.netlify-user.ts:1-151](file://app/routes/api.netlify-user.ts#L1-L151)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [NetlifyConnection.tsx:1-991](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L991)
- [NetlifyTab.tsx:1-1455](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L1455)
- [NetlifyDeploy.client.tsx:1-252](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L252)

## Conclusion
The Netlify integration provides a robust pathway for automated deployments, site management, and monitoring through well-defined server routes and client components. By leveraging bearer token authentication, digest-based file preparation, and resilient polling strategies, the system ensures reliable deployments even under network variability. The included troubleshooting guidance and performance considerations help maintain operational stability and scalability.

[No sources needed since this section summarizes without analyzing specific files]