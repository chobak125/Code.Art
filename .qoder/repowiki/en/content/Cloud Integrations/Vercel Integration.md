# Vercel Integration

<cite>
**Referenced Files in This Document**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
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
10. [Appendices](#appendices)

## Introduction
This document explains the Vercel integration for automated deployments, environment variable management, and preview deployments within the application. It covers how the UI connects to Vercel, how server routes proxy calls to the Vercel API, how framework detection and build configuration are handled, and how deployment status is monitored. It also provides guidance on team collaboration features, role-based access control via connector permissions, deployment history tracking, setup instructions for personal and team accounts, domain configuration, custom build steps, optimization techniques, caching strategies, performance monitoring, and examples of automated pipelines and rollback procedures.

## Project Structure
The Vercel integration spans several layers:
- UI components for connection, project listing, and actions
- Server-side routes that authenticate and proxy requests to Vercel
- Type definitions for Vercel entities
- Store logic for connection state and auto-connect behavior
- Client-side deploy hook used by the workbench

```mermaid
graph TB
subgraph "UI"
VT["VercelTab.tsx"]
VD["VercelDeploy.client.tsx"]
end
subgraph "Server Routes"
AVU["api.vercel-user.ts"]
AVD["api.vercel-deploy.ts"]
end
subgraph "Types & State"
TV["types/vercel.ts"]
SV["stores/vercel.ts"]
end
subgraph "External"
VA["Vercel API"]
end
VT --> AVU
VT --> AVD
VD --> AVD
AVU --> VA
AVD --> VA
VT --> SV
VD --> SV
VT --> TV
AVU --> TV
AVD --> TV
```

**Diagram sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)

## Core Components
- Connection and user info: The settings tab initializes a connection using either an environment token or a manually entered token. It tests the token against the Vercel API and persists it securely for server-side use.
- Project listing and actions: The tab lists projects, shows health metrics, and exposes actions like redeploy, view dashboard, view deployments, functions, analytics, domains, settings, logs, and delete project. Actions are gated by connector permissions.
- Deployment automation: A dedicated route handles creating projects, detecting frameworks, preparing files, building configuration, deploying, and polling for status.
- Types and store: Shared types define Vercel user, project, stats, and connection state. The store manages connection state, auto-connect from environment variables, and fetching stats.

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

## Architecture Overview
The integration uses a client-server pattern where the UI initiates actions and the server proxies authenticated requests to Vercel. Framework detection occurs server-side when source files are provided. Build commands and output directories are set per framework. Deployment status is polled until completion or error.

```mermaid
sequenceDiagram
participant UI as "VercelTab / VercelDeploy"
participant Server as "api.vercel-user.ts / api.vercel-deploy.ts"
participant Vercel as "Vercel API"
UI->>Server : GET /api/vercel-user (token from cookie/env)
Server->>Vercel : GET /v2/user
Vercel-->>Server : User info
Server-->>UI : User info
UI->>Server : POST /api/vercel-deploy (files/sourceFiles, token, chatId, framework?)
Server->>Server : detectFramework(sourceFiles)
Server->>Vercel : POST /v9/projects (create if missing)
Vercel-->>Server : Project id/name/url
Server->>Vercel : POST /v13/deployments (buildCommand, outputDirectory)
Vercel-->>Server : Deployment id
loop Poll until READY/ERROR
Server->>Vercel : GET /v13/deployments/{id}
Vercel-->>Server : Status + url
end
Server-->>UI : Deploy result (url, state, project)
```

**Diagram sources**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

## Detailed Component Analysis

### Vercel Settings Tab
- Connects to Vercel using an environment token or manual input
- Tests token validity and sets secure cookies for server-side access
- Fetches project stats via server route with fallback to direct API if needed
- Displays overview metrics, project health, and per-project actions
- Gates actions by connector permissions (redeploy, view_dashboard, view_deployments, etc.)

```mermaid
flowchart TD
Start(["Mount VercelTab"]) --> Init["Initialize connection<br/>autoConnect or manual token"]
Init --> TestToken{"Token valid?"}
TestToken --> |No| ShowError["Show error and clear state"]
TestToken --> |Yes| FetchStats["Fetch stats via server route"]
FetchStats --> RenderProjects["Render projects and actions"]
RenderProjects --> Action{"User action"}
Action --> |Redeploy| Redeploy["Call Vercel redeploy endpoint"]
Action --> |View Dashboard| OpenDashboard["Open Vercel dashboard"]
Action --> |Delete Project| Delete["Call Vercel delete project"]
Redeploy --> RefreshStats["Refresh stats"]
Delete --> RefreshStats
RefreshStats --> RenderProjects
```

**Diagram sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

### Vercel User Route
- Validates connector enablement
- Resolves token from cookie, environment, or Authorization header
- Calls Vercel user endpoint and returns normalized user data
- Provides a POST action to fetch projects list

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.vercel-user.ts"
participant Vercel as "Vercel API"
Client->>Route : GET /api/vercel-user
Route->>Route : Resolve token (cookie/env/header)
Route->>Vercel : GET /v2/user
Vercel-->>Route : User object
Route-->>Client : {id,name,email,avatar,username}
Client->>Route : POST /api/vercel-user?action=get_projects
Route->>Vercel : GET /v13/projects
Vercel-->>Route : Projects array
Route-->>Client : {projects,totalProjects}
```

**Diagram sources**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)

**Section sources**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)

### Vercel Deploy Route
- Detects framework from source files if not provided
- Creates a project if projectId is missing or invalid
- Prepares deployment files based on framework needs (source vs static build output)
- Sets buildCommand and outputDirectory per framework
- Creates deployment and polls status until READY or ERROR
- Returns success with URL and project info

```mermaid
flowchart TD
Entry(["POST /api/vercel-deploy"]) --> Validate["Validate token and inputs"]
Validate --> Detect["Detect framework from sourceFiles"]
Detect --> ProjectCheck{"projectId exists?"}
ProjectCheck --> |No| CreateProject["Create project with name/framework"]
ProjectCheck --> |Yes| GetProject["Get existing project info"]
CreateProject --> PrepareFiles["Prepare deployment files"]
GetProject --> PrepareFiles
PrepareFiles --> ConfigBuild["Set buildCommand/outputDirectory"]
ConfigBuild --> Deploy["POST /v13/deployments"]
Deploy --> Poll["Poll /v13/deployments/{id}"]
Poll --> Status{"READY or ERROR?"}
Status --> |READY| ReturnSuccess["Return deploy url and project"]
Status --> |ERROR| ReturnError["Return error"]
Poll --> Timeout{"Max retries reached?"}
Timeout --> |Yes| ReturnTimeout["Return timeout error"]
Timeout --> |No| Poll
```

**Diagram sources**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

**Section sources**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

### Vercel Deploy Hook (Workbench Integration)
- Ensures connection and active chat exist
- Creates a deployment artifact for visual feedback
- Calls the deploy route and updates artifact runner with progress
- Persists project ID for reuse and shows success toast

```mermaid
sequenceDiagram
participant Workbench as "VercelDeploy.client.tsx"
participant Store as "stores/vercel.ts"
participant Route as "api.vercel-deploy.ts"
participant Vercel as "Vercel API"
Workbench->>Store : Check connection
Workbench->>Route : POST deploy (files, token, chatId)
Route->>Vercel : Create project/deploy/poll
Vercel-->>Route : Result
Route-->>Workbench : {success, deploy.url, project}
Workbench->>Store : Persist project id
Workbench->>Workbench : Update artifact runner and show toast
```

**Diagram sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

**Section sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)

### Types and Store
- Types define VercelUserResponse, VercelUser, VercelProject, VercelStats, VercelConnectionState, and VercelProjectInfo
- Store manages connection atom, connecting flag, fetching stats flag, update function, auto-connect from environment, and initialization

```mermaid
classDiagram
class VercelUserResponse {
+user?
+id?
+username?
+email?
+name?
+avatar?
}
class VercelUser {
+id
+username
+email
+name
+avatar?
+user?
}
class VercelProject {
+createdAt
+targets?
+id
+name
+framework?
+latestDeployments?
}
class VercelStats {
+projects
+totalProjects
+lastUpdated?
}
class VercelConnectionState {
+user
+token
+stats
}
class VercelProjectInfo {
+id
+name
+url
+chatId
}
VercelStats --> VercelProject : "contains"
VercelConnectionState --> VercelUser : "has"
VercelConnectionState --> VercelStats : "has"
```

**Diagram sources**
- [vercel.ts](file://app/types/vercel.ts)

**Section sources**
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

## Dependency Analysis
- UI depends on server routes for authentication and deployment operations
- Server routes depend on Vercel API endpoints for user, projects, and deployments
- Store depends on environment variables and local storage for connection persistence
- Types provide shared contracts between UI and server responses

```mermaid
graph LR
VT["VercelTab.tsx"] --> AVU["api.vercel-user.ts"]
VT --> AVD["api.vercel-deploy.ts"]
VD["VercelDeploy.client.tsx"] --> AVD
AVU --> VA["Vercel API"]
AVD --> VA
VT --> SV["stores/vercel.ts"]
VD --> SV
VT --> TV["types/vercel.ts"]
AVU --> TV
AVD --> TV
```

**Diagram sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

## Performance Considerations
- Framework detection runs server-side; ensure sourceFiles payload is minimal and only includes necessary files to reduce network overhead
- Use buildCommand and outputDirectory appropriate for your framework to avoid unnecessary builds
- Polling interval is fixed at 2 seconds; consider increasing for large builds or decreasing for faster feedback
- Cache project stats in the store and avoid redundant fetches by gating refresh on user/token changes
- Monitor deployment timeouts and handle errors gracefully to prevent long-running requests

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Token resolution: Ensure token is available via cookie, environment, or Authorization header. If missing, routes return 401
- Invalid token: Vercel API returns 401; surface error to user and clear connection state
- Project creation failures: Inspect response error message from Vercel API and validate framework detection
- Deployment failures: Check buildCommand and outputDirectory for your framework; verify sourceFiles structure
- Timeouts: If polling reaches max retries, deployment may have failed or taken too long; retry with adjusted limits

**Section sources**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

## Conclusion
The Vercel integration provides a complete workflow for connecting to Vercel, managing projects, automating deployments, and monitoring status. It supports framework detection, environment-specific configuration, and permission-gated actions. With proper token management and optimized build configurations, teams can achieve reliable one-click publishing and status monitoring.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Setup Instructions
- Personal account:
  - Generate a Vercel personal access token
  - Enter the token in the Vercel settings tab or set the environment variable for automatic connection
  - Test the connection and fetch projects
- Team account:
  - Use a team-scoped token with appropriate permissions
  - Configure connector permissions to restrict actions (e.g., redeploy, view_dashboard)
  - Verify project visibility and deployment rights

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)

### Environment Variables Management
- Supported sources for token resolution:
  - Cookie: VITE_VERCEL_ACCESS_TOKEN
  - Environment: process.env.VITE_VERCEL_ACCESS_TOKEN or Cloudflare context
  - Request header: Authorization Bearer token
- Auto-connect behavior reads environment token and attempts to connect automatically

**Section sources**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

### Domain Configuration
- Custom domains are managed in Vercel dashboard; the UI opens relevant links for domains and settings
- Production alias URLs are displayed when available; otherwise, latest deployment URL is shown

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

### Custom Build Steps
- Build command and output directory are set per framework:
  - Next.js: buildCommand npm run build, outputDirectory .next
  - React/Vite: buildCommand npm run build, outputDirectory dist
  - Remix: buildCommand npm run build, outputDirectory public
  - Nuxt: buildCommand npm run build, outputDirectory .output
  - SvelteKit: buildCommand npm run build, outputDirectory build
  - Astro: buildCommand npm run build, outputDirectory dist
  - Vue: buildCommand npm run build, outputDirectory dist
  - Angular: buildCommand npm run build, outputDirectory dist
  - Static sites: no build command, routes configured

**Section sources**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

### Automated Deployment Pipelines
- Trigger deployments from the workbench by invoking the deploy hook
- Provide sourceFiles for frameworks requiring server-side builds
- Persist project ID for subsequent redeployments

**Section sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

### Rollback Procedures
- Use Vercel’s deployment history to revert to a previous successful deployment
- The UI provides quick links to deployment history and project settings

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

### Team Collaboration and Role-Based Access Control
- Connector permissions gate actions such as redeploy, view_dashboard, view_deployments, view_functions, view_analytics, view_domains, view_settings, view_logs, and delete_project
- Permissions are checked before rendering action buttons

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

### Deployment History Tracking
- Latest deployment state and URL are fetched and displayed per project
- Health metrics include success rate, active deployments, and issues

**Section sources**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

### Caching Strategies
- Stats are cached in the store and refreshed on user/token changes
- Avoid redundant API calls by gating fetches behind connection state

**Section sources**
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

### Performance Monitoring
- Overview metrics include deployment health, framework distribution, and activity summary
- Links to Vercel analytics are provided per project

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)