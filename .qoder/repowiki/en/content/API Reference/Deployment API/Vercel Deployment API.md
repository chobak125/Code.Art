# Vercel Deployment API

<cite>
**Referenced Files in This Document**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [vercel.ts](file://app/types/vercel.ts)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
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
This document provides detailed API documentation for Vercel-specific deployment endpoints within the application. It covers authentication via Vercel tokens, project creation, build configuration, environment variable handling, and deployment status tracking. It also explains how preview deployments are handled, how production builds are configured, and what rollback capabilities exist or do not exist in this integration. Examples include one-click deployments, custom build configurations, environment setup, and error handling for common Vercel API issues such as rate limits and quota restrictions.

## Project Structure
The Vercel integration is implemented across a small set of focused files:
- Server-side routes that handle user info and deployments
- Client-side component orchestrating the one-click deploy flow
- Shared types describing Vercel entities

```mermaid
graph TB
subgraph "Client"
C1["VercelDeploy.client.tsx"]
end
subgraph "Server Routes"
R1["api.vercel-user.ts"]
R2["api.vercel-deploy.ts"]
end
subgraph "Types"
T1["vercel.ts"]
end
C1 --> R2
R1 --> T1
R2 --> T1
```

**Diagram sources**
- [VercelDeploy.client.tsx:1-240](file://app/components/deploy/VercelDeploy.client.tsx#L1-L240)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [vercel.ts:1-68](file://app/types/vercel.ts#L1-L68)

**Section sources**
- [VercelDeploy.client.tsx:1-240](file://app/components/deploy/VercelDeploy.client.tsx#L1-L240)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [vercel.ts:1-68](file://app/types/vercel.ts#L1-L68)

## Core Components
- Vercel User API: Authenticates and retrieves user information and projects using a Vercel token.
- Vercel Deploy API: Creates or reuses a Vercel project, prepares files, configures framework-specific builds, creates a deployment, and polls until completion.
- Client Deploy Hook: Orchestrates local build, file collection, and calls the server-side deploy endpoint.

Key responsibilities:
- Authentication via Bearer token sourced from cookies, environment variables, or request headers.
- Framework detection from source files to configure build commands and output directories.
- Production deployments with polling for readiness or errors.
- Error propagation and user feedback.

**Section sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [VercelDeploy.client.tsx:1-240](file://app/components/deploy/VercelDeploy.client.tsx#L1-L240)

## Architecture Overview
The deployment flow integrates client-side build orchestration with server-side Vercel API calls. The client performs a local build (when applicable), collects build artifacts and source files, and sends them to the server route which authenticates against Vercel, manages projects, and triggers deployments.

```mermaid
sequenceDiagram
participant UI as "UI (VercelDeploy.client.tsx)"
participant Server as "Server Route (api.vercel-deploy.ts)"
participant Vercel as "Vercel API"
UI->>Server : POST /api/vercel-deploy {files, sourceFiles, token, chatId}
Server->>Vercel : GET /v9/projects/{projectId} (optional)
alt Project exists
Vercel-->>Server : Project info
else Create new project
Server->>Vercel : POST /v9/projects {name, framework}
Vercel-->>Server : New project id/name
end
Server->>Vercel : POST /v13/deployments {files, target, buildCommand, outputDirectory}
loop Poll until READY or ERROR
Server->>Vercel : GET /v13/deployments/{id}
Vercel-->>Server : Status {readyState, url}
end
Server-->>UI : {success, deploy{url,state}, project{id,name,url}}
```

**Diagram sources**
- [api.vercel-deploy.ts:176-237](file://app/routes/api.vercel-deploy.ts#L176-L237)
- [api.vercel-deploy.ts:247-499](file://app/routes/api.vercel-deploy.ts#L247-L499)
- [VercelDeploy.client.tsx:183-195](file://app/components/deploy/VercelDeploy.client.tsx#L183-L195)

## Detailed Component Analysis

### Vercel User API
Purpose:
- Authenticate using a Vercel access token.
- Retrieve user profile and list projects.

Authentication:
- Token resolution order: cookie-based keys, environment variables, Authorization header.
- If no token is found, returns 401.

Endpoints:
- GET /api/vercel-user
  - Validates connector enablement.
  - Resolves token.
  - Calls Vercel v2/user to fetch user details.
  - Returns normalized user fields.

- POST /api/vercel-user
  - Action: get_projects
  - Fetches user’s projects from Vercel v13/projects.
  - Returns array of projects with metadata and total count.

Error handling:
- Invalid token returns 401.
- Network/API errors return 500 with details.

Rate limiting:
- Enabled via security wrapper for both loader and action.

```mermaid
flowchart TD
Start(["GET /api/vercel-user"]) --> CheckEnabled{"Connector enabled?"}
CheckEnabled --> |No| Disabled["Return disabled response"]
CheckEnabled --> |Yes| ResolveToken["Resolve token from cookie/env/header"]
ResolveToken --> HasToken{"Token present?"}
HasToken --> |No| Unauthorized["401 'Vercel token not found'"]
HasToken --> |Yes| CallUserAPI["GET https://api.vercel.com/v2/user"]
CallUserAPI --> Ok{"Response ok?"}
Ok --> |No| HandleErr["Map status to error response"]
Ok --> |Yes| ReturnUser["Return user fields"]
```

**Diagram sources**
- [api.vercel-user.ts:5-82](file://app/routes/api.vercel-user.ts#L5-L82)

**Section sources**
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)

### Vercel Deploy API
Purpose:
- Create or reuse a Vercel project.
- Prepare files and framework-specific build configuration.
- Trigger deployment and poll until completion.

Endpoints:
- GET /api/vercel-deploy?projectId&token
  - Retrieves project info and latest deployment state.
  - Returns project and optional latest deployment object.

- POST /api/vercel-deploy
  - Validates connector enablement and presence of token.
  - Detects framework from source files if not provided.
  - Creates project if missing; otherwise uses existing project.
  - Builds deployment payload based on detected framework.
  - Creates deployment and polls for status.

Framework detection:
- Analyzes package.json dependencies and config files to infer framework.
- Supported frameworks include Next.js, React, Vite, Remix, Nuxt, SvelteKit, Astro, Vue, Angular, and static sites.

Build configuration:
- For frameworks requiring server-side builds, includes source files and sets buildCommand and outputDirectory accordingly.
- For static sites, only build output files are included.

Deployment polling:
- Polls every 2 seconds up to a maximum number of retries.
- Stops when readyState is READY or ERROR.

Error handling:
- Missing token returns 401.
- Project creation or deployment failures return 400 with message.
- Deployment errors or timeouts return 500.

```mermaid
flowchart TD
Start(["POST /api/vercel-deploy"]) --> Validate["Validate connector & token"]
Validate --> Detect["Detect framework from sourceFiles"]
Detect --> ProjectCheck{"projectId provided?"}
ProjectCheck --> |No| CreateProject["Create project on Vercel"]
ProjectCheck --> |Yes| GetProject["Get existing project"]
GetProject --> Exists{"Project exists?"}
Exists --> |No| CreateProject
Exists --> |Yes| UseProject["Use existing project"]
CreateProject --> BuildPayload["Prepare files + build config"]
UseProject --> BuildPayload
BuildPayload --> Deploy["POST /v13/deployments"]
Deploy --> Poll["Poll /v13/deployments/{id}"]
Poll --> Ready{"READY or ERROR?"}
Ready --> |Yes| ReturnResult["Return success with url/state/project"]
Ready --> |No| ContinuePoll["Continue polling"]
ContinuePoll --> Poll
```

**Diagram sources**
- [api.vercel-deploy.ts:247-499](file://app/routes/api.vercel-deploy.ts#L247-L499)

**Section sources**
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)

### Client Deploy Hook
Purpose:
- Orchestrate local build, collect build artifacts and source files, and call the server-side deploy endpoint.

Flow:
- Ensures connection to Vercel and active chat context.
- Runs a local build action and validates exit code.
- Discovers build output directory by checking common paths.
- Recursively reads build files and all project source files.
- Sends files and sourceFiles to /api/vercel-deploy.
- Updates UI state and persists project ID per chat.

Error handling:
- Not connected or no active chat shows user-friendly errors.
- Build failure formats output and notifies UI.
- Invalid server response propagates error to UI.

```mermaid
sequenceDiagram
participant Hook as "useVercelDeploy()"
participant Local as "Local Build"
participant FS as "Filesystem"
participant API as "/api/vercel-deploy"
Hook->>Hook : Validate connection & chatId
Hook->>Local : Run build action
Local-->>Hook : Build output path & exitCode
Hook->>FS : Discover build dir (common paths)
FS-->>Hook : finalBuildPath
Hook->>FS : Read all build files
Hook->>FS : Read all source files
Hook->>API : POST {files, sourceFiles, token, chatId}
API-->>Hook : {deploy.url, project.id}
Hook->>Hook : Persist project id & notify complete
```

**Diagram sources**
- [VercelDeploy.client.tsx:17-232](file://app/components/deploy/VercelDeploy.client.tsx#L17-L232)

**Section sources**
- [VercelDeploy.client.tsx:1-240](file://app/components/deploy/VercelDeploy.client.tsx#L1-L240)

### Data Models
Shared types define the shape of Vercel responses and connection state.

Key models:
- VercelUserResponse and VercelUser: User profile fields.
- VercelProject: Project metadata including latest deployments.
- VercelStats: Aggregated stats including projects and counts.
- VercelConnectionState: Connection state combining user and stats.
- VercelProjectInfo: Minimal project info returned after deployment.

**Section sources**
- [vercel.ts:1-68](file://app/types/vercel.ts#L1-L68)

## Dependency Analysis
- Client hook depends on:
  - Vercel store for connection state.
  - Workbench store for artifact management.
  - Webcontainer for filesystem operations.
  - Server route /api/vercel-deploy for deployment execution.

- Server routes depend on:
  - Platform configuration for connector enablement.
  - Security wrapper for rate limiting and method restrictions.
  - Vercel REST APIs for user, project, and deployment operations.

```mermaid
graph LR
A["VercelDeploy.client.tsx"] --> B["/api/vercel-deploy (api.vercel-deploy.ts)"]
B --> C["Vercel API v9/v13"]
D["/api/vercel-user (api.vercel-user.ts)"] --> E["Vercel API v2/v13"]
B --> F["Types (vercel.ts)"]
D --> F
```

**Diagram sources**
- [VercelDeploy.client.tsx:1-240](file://app/components/deploy/VercelDeploy.client.tsx#L1-L240)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [vercel.ts:1-68](file://app/types/vercel.ts#L1-L68)

**Section sources**
- [VercelDeploy.client.tsx:1-240](file://app/components/deploy/VercelDeploy.client.tsx#L1-L240)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [api.vercel-user.ts:1-170](file://app/routes/api.vercel-user.ts#L1-L170)
- [vercel.ts:1-68](file://app/types/vercel.ts#L1-L68)

## Performance Considerations
- Polling interval: The deployment status polling uses a fixed 2-second interval with a maximum retry count. This balances responsiveness with API load.
- File size: Sending large source trees can increase payload size. Prefer sending only necessary source files for framework detection and build output for static sites.
- Rate limiting: Both user endpoints are wrapped with rate limiting. Exceeding quotas may result in 429 responses from the platform’s security layer or Vercel API. Implement exponential backoff at the client if needed.
- Build discovery: The client checks multiple common output directories to locate build artifacts. Ensure your build script outputs to one of these paths to avoid extra I/O.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Not connected to Vercel:
  - Cause: Missing token in request or invalid token.
  - Resolution: Ensure token is present in cookies, environment variables, or Authorization header. Verify token validity via GET /api/vercel-user.

- Invalid Vercel token:
  - Cause: Token expired or revoked.
  - Resolution: Re-authenticate and update stored token.

- Failed to create project:
  - Cause: Quota exceeded or name conflict.
  - Resolution: Retry with a unique project name or adjust Vercel account limits.

- Failed to create deployment:
  - Cause: Build command mismatch or missing dependencies.
  - Resolution: Align buildCommand and outputDirectory with framework expectations. Include required source files for frameworks that need server-side builds.

- Deployment timed out:
  - Cause: Long-running builds or network issues.
  - Resolution: Optimize build steps, reduce payload size, and ensure stable connectivity.

- Rate limits and quotas:
  - Cause: Excessive requests to Vercel API or platform rate limiter.
  - Resolution: Add retry logic with backoff, cache results where possible, and respect Vercel’s rate limit headers.

**Section sources**
- [api.vercel-user.ts:42-76](file://app/routes/api.vercel-user.ts#L42-L76)
- [api.vercel-deploy.ts:289-343](file://app/routes/api.vercel-deploy.ts#L289-L343)
- [api.vercel-deploy.ts:437-482](file://app/routes/api.vercel-deploy.ts#L437-L482)

## Conclusion
The Vercel integration provides a streamlined one-click deployment experience with automatic framework detection, dynamic build configuration, and robust error handling. Authentication is flexible, supporting tokens from cookies, environment variables, and request headers. While preview deployments are not explicitly implemented in this integration, production deployments are fully supported with polling for readiness. Rollback capabilities are not exposed through these endpoints; users should manage rollbacks directly in Vercel or by redeploying previous artifacts. For rate limits and quotas, implement client-side retry strategies and monitor API responses to maintain reliability.

[No sources needed since this section summarizes without analyzing specific files]