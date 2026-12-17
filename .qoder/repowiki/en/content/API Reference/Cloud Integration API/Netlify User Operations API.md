# Netlify User Operations API

<cite>
**Referenced Files in This Document**
- [api.netlify-user.ts](file://app/routes/api.netlify-user.ts)
- [api.netlify-deploy.ts](file://app/routes/api.netlify-deploy.ts)
- [netlifyApi.ts](file://app/lib/services/netlifyApi.ts)
- [netlify.ts](file://app/types/netlify.ts)
- [NetlifyTab.tsx](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx)
- [NetlifyConnection.tsx](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx)
- [NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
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
This document provides comprehensive API documentation for the Netlify user operations integrated into the application. It covers:
- User authentication via Bearer token and server-side proxying to Netlify
- Site management (list, create, delete)
- Deployment configuration and file upload workflow
- Build trigger and environment variable inspection
- Error handling, rate limiting considerations, and best practices

The implementation uses a server-side route layer that proxies authenticated requests to the Netlify REST API v1. Tokens are sourced from cookies or environment variables on the server side, while client components can also call Netlify directly when a token is available.

## Project Structure
The Netlify integration spans routes, shared services, types, and UI components:
- Routes handle server-side authentication and proxy calls to Netlify
- A small service helper centralizes Authorization header injection
- Types define data models for sites, deploys, builds, and user info
- UI components manage connection, site actions, and deployment flows

```mermaid
graph TB
subgraph "Client"
UI["UI Components<br/>NetlifyTab / NetlifyConnection"]
DeployClient["NetlifyDeploy.client.tsx"]
end
subgraph "Server Routes"
RUser["api.netlify-user.ts"]
RDeploy["api.netlify-deploy.ts"]
end
subgraph "Shared"
Svc["netlifyApi.ts"]
Types["types/netlify.ts"]
end
subgraph "External"
NAPI["Netlify API v1"]
end
UI --> RUser
UI --> RDeploy
DeployClient --> RDeploy
RUser --> NAPI
RDeploy --> NAPI
Svc --> NAPI
Types -.-> UI
Types -.-> RDeploy
```

**Diagram sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)
- [NetlifyDeploy.client.tsx:1-251](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L251)

**Section sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)
- [NetlifyDeploy.client.tsx:1-251](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L251)

## Core Components
- Server routes:
  - GET /api/netlify/user: Proxies to Netlify user endpoint using a server-resolved token
  - POST /api/netlify/user: Supports actions like get_sites by proxying to Netlify
  - POST /api/netlify/deploy: Creates or reuses a site, creates an async deploy, uploads files, polls until ready
- Shared service:
  - fetchNetlify(token, path): Adds Authorization header and calls Netlify API v1
- Types:
  - NetlifySite, NetlifyDeploy, NetlifyBuild, NetlifyUser, NetlifyStats, NetlifyConnectionState, NetlifySiteInfo
- UI:
  - NetlifyTab and NetlifyConnection: Connect with token, list sites, manage deploys, trigger builds, view functions/env/analytics, delete sites
  - NetlifyDeploy.client: Orchestrates deployment flow and polling for status

Key responsibilities:
- Authentication: Token resolution from cookie or environment; Authorization header set on all Netlify calls
- Site management: List, create, delete
- Deployment: Create site if needed, create deploy, upload files, poll until ready
- Build hooks: Trigger build endpoints where applicable
- Error handling: Normalize Netlify errors and return structured responses

**Section sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [netlify.ts:1-95](file://app/types/netlify.ts#L1-L95)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)
- [NetlifyDeploy.client.tsx:1-251](file://app/components/deploy/NetlifyDeploy.client.tsx#L1-L251)

## Architecture Overview
The system follows a thin server-proxy pattern for sensitive operations and direct client calls when appropriate.

```mermaid
sequenceDiagram
participant Client as "Client App"
participant RouteUser as "GET /api/netlify/user"
participant RouteDeploy as "POST /api/netlify/deploy"
participant Netlify as "Netlify API v1"
Client->>RouteUser : Request with cookie containing token
RouteUser->>Netlify : GET /api/v1/user (Bearer token)
Netlify-->>RouteUser : User JSON
RouteUser-->>Client : {id,name,email,...}
Client->>RouteDeploy : JSON {siteId?, files, chatId, token?}
alt No siteId provided
RouteDeploy->>Netlify : POST /api/v1/sites
Netlify-->>RouteDeploy : New site
else Use existing siteId
RouteDeploy->>Netlify : GET /api/v1/sites/{id}
Netlify-->>RouteDeploy : Site info
end
RouteDeploy->>Netlify : POST /api/v1/sites/{id}/deploys (async)
loop Poll until ready
RouteDeploy->>Netlify : GET /api/v1/sites/{id}/deploys/{deployId}
Netlify-->>RouteDeploy : Status
end
RouteDeploy->>Netlify : PUT /api/v1/deploys/{deployId}/files/{path} (per file)
RouteDeploy-->>Client : {success, deploy, site}
```

**Diagram sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)

## Detailed Component Analysis

### Authentication and User Endpoints
- GET /api/netlify/user
  - Purpose: Retrieve current Netlify user profile
  - Authentication: Server resolves token from cookie or environment; sets Authorization header
  - Response: Normalized user fields
  - Errors: 401 if token missing or invalid; 500 on unexpected failures

- POST /api/netlify/user
  - Purpose: Perform actions such as listing sites
  - Input: Form action get_sites
  - Behavior: Proxies to Netlify sites list and returns aggregated stats
  - Errors: 400 for invalid action; 500 on failure

```mermaid
flowchart TD
Start(["Request Received"]) --> CheckToken["Resolve Token from Cookie/Env"]
CheckToken --> HasToken{"Token present?"}
HasToken --> |No| Return401["Return 401 'Netlify token not found'"]
HasToken --> |Yes| CallNetlify["Call Netlify API v1"]
CallNetlify --> Ok{"Response ok?"}
Ok --> |No| HandleError["Map error to structured response"]
Ok --> |Yes| ReturnData["Return normalized payload"]
```

**Diagram sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)

**Section sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)

### Site Management
- List sites
  - Endpoint: POST /api/netlify/user with action=get_sites
  - Behavior: Fetches sites and returns array plus totalSites count
- Create site
  - Endpoint: POST /api/netlify/deploy without siteId
  - Behavior: Creates a new site named codeart-{chatId}-{timestamp}
- Delete site
  - Endpoint: Direct call from UI to DELETE /api/v1/sites/{id}
  - Behavior: Removes site and refreshes stats

```mermaid
sequenceDiagram
participant UI as "UI Component"
participant Route as "POST /api/netlify/user"
participant Netlify as "Netlify API v1"
UI->>Route : formData(action='get_sites')
Route->>Netlify : GET /api/v1/sites
Netlify-->>Route : Sites array
Route-->>UI : {sites,totalSites}
```

**Diagram sources**
- [api.netlify-user.ts:73-150](file://app/routes/api.netlify-user.ts#L73-L150)

**Section sources**
- [api.netlify-user.ts:73-150](file://app/routes/api.netlify-user.ts#L73-L150)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)

### Deployment Configuration and File Upload Workflow
- Create or reuse site
  - If siteId is absent, create a new site
  - If siteId exists, fetch site info; fallback to create if not found
- Create async deploy
  - Sends file digests and flags async processing
- Poll deploy status
  - Waits for prepared/uploaded state before uploading files
- Upload files
  - Iterates over files, normalizes paths, encodes segments, retries up to 3 times per file
- Finalize
  - Returns success with deploy and site info once state is ready

```mermaid
flowchart TD
A["Start Deploy"] --> B["Resolve target siteId"]
B --> C{"siteId provided?"}
C --> |No| D["Create site via POST /api/v1/sites"]
C --> |Yes| E["GET /api/v1/sites/{id}"]
E --> F{"Found?"}
F --> |No| D
F --> |Yes| G["Proceed with site"]
D --> G
G --> H["POST /api/v1/sites/{id}/deploys (async)"]
H --> I["Poll GET /api/v1/sites/{id}/deploys/{deployId}"]
I --> J{"State prepared/uploaded?"}
J --> |Yes| K["PUT /api/v1/deploys/{deployId}/files/{path} for each file"]
J --> |No| I
K --> L{"State ready?"}
L --> |Yes| M["Return {success, deploy, site}"]
L --> |No| I
```

**Diagram sources**
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)

**Section sources**
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)

### Build Hook Management
- Trigger build
  - UI calls POST /api/v1/sites/{id}/builds
  - For sites with build_settings.repo_url, may attempt clear_cache build first
- Cache purge
  - Fallback to POST /api/v1/sites/{id}/purge_cache if build trigger unavailable
- Environment variables
  - GET /api/v1/sites/{id}/env to inspect variables

```mermaid
sequenceDiagram
participant UI as "UI Component"
participant Netlify as "Netlify API v1"
UI->>Netlify : GET /api/v1/sites/{id}
Netlify-->>UI : Site details
alt Has repo_url
UI->>Netlify : POST /api/v1/sites/{id}/builds {clear_cache : true}
Netlify-->>UI : Build triggered or 422
else
UI->>Netlify : POST /api/v1/sites/{id}/purge_cache
Netlify-->>UI : Purge result
end
UI->>Netlify : GET /api/v1/sites/{id}/env
Netlify-->>UI : Env vars
```

**Diagram sources**
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)

**Section sources**
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)

### OAuth Flow and Access Token Handling
- Current approach:
  - Tokens are supplied via cookie or environment variable and used server-side to call Netlify
  - Client components can also call Netlify directly when a token is present
- Notes:
  - There is no explicit OAuth redirect flow implemented in the referenced files
  - For production, consider implementing OAuth with Netlify to exchange tokens securely on the server

```mermaid
flowchart TD
A["User enters token or env token exists"] --> B["Store token in cookie/localStorage"]
B --> C["Server resolves token from cookie/env"]
C --> D["Set Authorization: Bearer <token>"]
D --> E["Call Netlify API v1"]
```

[No sources needed since this diagram shows conceptual workflow, not actual code structure]

### Rate Limiting Compliance
- Server routes use a security wrapper with rateLimit enabled for both GET and POST handlers
- Best practices:
  - Batch site queries and add delays between batches
  - Implement exponential backoff for retries
  - Respect Netlify rate limits and avoid tight polling loops

**Section sources**
- [api.netlify-user.ts:68-71](file://app/routes/api.netlify-user.ts#L68-L71)
- [api.netlify-user.ts:147-150](file://app/routes/api.netlify-user.ts#L147-L150)
- [NetlifyTab.tsx:546-606](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L546-L606)

### Error Handling for Deployment Operations
- Unified error reading for Netlify responses
- Structured error responses for:
  - Missing token
  - Site creation failures
  - Deploy creation failures
  - Status check failures
  - File upload failures
  - Timeout on preparation

```mermaid
flowchart TD
Start(["Deploy Action"]) --> Validate["Validate token and inputs"]
Validate --> CreateSite{"Need site?"}
CreateSite --> |Yes| MakeSite["POST /api/v1/sites"]
CreateSite --> |No| UseSite["GET /api/v1/sites/{id}"]
MakeSite --> CreateDeploy["POST /api/v1/sites/{id}/deploys"]
UseSite --> CreateDeploy
CreateDeploy --> Poll["Poll deploy status"]
Poll --> Ready{"Ready?"}
Ready --> |Yes| UploadFiles["PUT files per path"]
Ready --> |No| Poll
UploadFiles --> Done["Return success"]
CreateSite --> |Fail| ErrSite["Return structured error"]
CreateDeploy --> |Fail| ErrDeploy["Return structured error"]
Poll --> |Fail| ErrStatus["Return structured error"]
UploadFiles --> |Fail| ErrUpload["Return structured error"]
```

**Diagram sources**
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)

**Section sources**
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)

## Dependency Analysis
- Routes depend on:
  - Platform configuration for connector enablement
  - Cookie parsing for token retrieval
  - Security wrapper for rate limiting and method restrictions
- UI depends on:
  - Store for connection state
  - Direct Netlify API calls for site actions and stats
- Shared service abstracts Authorization header injection

```mermaid
graph LR
RUser["api.netlify-user.ts"] --> Sec["withSecurity"]
RUser --> Cfg["platform config"]
RUser --> Cookie["cookie token resolver"]
RUser --> NAPI["Netlify API v1"]
RDeploy["api.netlify-deploy.ts"] --> Cfg
RDeploy --> NAPI
UI["NetlifyTab / NetlifyConnection"] --> Store["netlify store"]
UI --> NAPI
Svc["netlifyApi.ts"] --> NAPI
```

**Diagram sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)

**Section sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [netlifyApi.ts:1-7](file://app/lib/services/netlifyApi.ts#L1-L7)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)

## Performance Considerations
- Batching site queries and adding small delays between batches reduces API pressure
- Polling intervals should be tuned to balance responsiveness and rate limits
- Retries for file uploads include short waits to mitigate transient failures
- Avoid unnecessary network calls by caching site lists and stats in the store

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing or invalid token
  - Ensure token is present in cookie or environment
  - Verify Authorization header is set correctly
- Site not found or free account limitations
  - Some features (cache purge, analytics, functions) may be limited on free accounts
  - Use build trigger as fallback where available
- Deployment timeouts
  - Increase polling timeout or reduce file size
  - Check Netlify API status and rate limits
- Build triggers failing
  - Confirm site has build_settings.repo_url
  - Handle 422 responses gracefully

**Section sources**
- [api.netlify-user.ts:1-150](file://app/routes/api.netlify-user.ts#L1-L150)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [NetlifyTab.tsx:1-800](file://app/components/@settings/tabs/netlify/NetlifyTab.tsx#L1-L800)
- [NetlifyConnection.tsx:1-800](file://app/components/@settings/tabs/netlify/components/NetlifyConnection.tsx#L1-L800)

## Conclusion
The Netlify integration provides robust server-side proxying for authentication-sensitive operations and flexible client-driven site management. The deployment workflow handles site creation, async deploy setup, file uploads, and status polling with comprehensive error handling. Rate limiting is enforced at the server layer, and UI components implement batching and retry strategies to maintain performance and reliability.

[No sources needed since this section summarizes without analyzing specific files]