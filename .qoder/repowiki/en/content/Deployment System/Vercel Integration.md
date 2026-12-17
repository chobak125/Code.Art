# Vercel Integration

<cite>
**Referenced Files in This Document**
- [vercel.ts](file://app/types/vercel.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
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

## Introduction
This document explains the Vercel integration and deployment capabilities, including connection setup, authentication flow using API tokens, project configuration, environment variables, build customization, preview and production deployments, custom domains, monitoring, and troubleshooting. It focuses on how the application connects to Vercel via personal access tokens, manages projects and deployments through server routes, and provides UI for connecting, managing projects, and deploying artifacts.

## Project Structure
The Vercel integration spans several layers:
- Types define data models for users, projects, stats, and connections.
- Server routes handle user info retrieval, project listing, and deployment creation/polling.
- Client components provide connection UI, token management, project overview, and deployment orchestration.
- A store manages connection state, auto-connect via environment variables, and fetching stats.

```mermaid
graph TB
subgraph "Client"
VT["VercelTab.tsx"]
VC["VercelConnection.tsx"]
VD["VercelDeploy.client.tsx"]
VS["stores/vercel.ts"]
end
subgraph "Server Routes"
AU["api.vercel-user.ts"]
AD["api.vercel-deploy.ts"]
end
subgraph "External"
VA["Vercel API"]
end
VT --> VS
VC --> VS
VD --> VS
VT --> AU
VC --> AU
VD --> AD
AU --> VA
AD --> VA
```

**Diagram sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

**Section sources**
- [vercel.ts](file://app/types/vercel.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)

## Core Components
- Types: Define VercelUserResponse, VercelUser, VercelProject, VercelStats, VercelConnectionState, and VercelProjectInfo.
- Store: Manages connection state, auto-connect from environment variables, and fetches project stats with latest deployments.
- User route: Retrieves user info and lists projects using a server-side token sourced from cookies or environment.
- Deploy route: Detects framework, creates or reuses projects, uploads files, configures builds per framework, creates deployments, and polls status.
- UI: Provides connection form, token persistence, project overview, actions (redeploy, view dashboard, etc.), and deployment workflow.

Key responsibilities:
- Authentication via Bearer token; no OAuth flow is implemented in this codebase.
- Environment variable VITE_VERCEL_ACCESS_TOKEN supports automatic connection.
- Build detection and framework-specific configuration are handled server-side during deployment.
- Deployment polling ensures READY or ERROR states before returning results.

**Section sources**
- [vercel.ts](file://app/types/vercel.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)

## Architecture Overview
The integration uses a client-server pattern where the frontend collects tokens and project artifacts, while server routes perform authenticated calls to Vercel APIs. The deploy route orchestrates framework detection, project creation/reuse, file upload, build configuration, and deployment polling.

```mermaid
sequenceDiagram
participant UI as "VercelDeploy.client.tsx"
participant Store as "stores/vercel.ts"
participant Route as "api.vercel-deploy.ts"
participant Vercel as "Vercel API"
UI->>Store : Read connection (token)
UI->>Route : POST /api/vercel-deploy {files, sourceFiles, token, chatId}
Route->>Vercel : GET /v9/projects/{id} (if exists)
alt No projectId
Route->>Vercel : POST /v9/projects {name, framework}
end
Route->>Vercel : POST /v13/deployments {files, buildCommand, outputDirectory}
loop Poll until READY/ERROR
Route->>Vercel : GET /v13/deployments/{id}
end
Route-->>UI : {success, deploy.url, project}
```

**Diagram sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

## Detailed Component Analysis

### Authentication Flow
- Token sources:
  - Environment variable VITE_VERCEL_ACCESS_TOKEN used by the store and server routes.
  - Secure cookie VITE_VERCEL_ACCESS_TOKEN set after manual connect in settings.
  - Authorization header for direct API calls.
- Validation:
  - Frontend tests token against Vercel user endpoint.
  - Server routes validate token and return errors for invalid credentials.

```mermaid
flowchart TD
Start(["Connect"]) --> CheckEnv{"Env token present?"}
CheckEnv --> |Yes| AutoConnect["autoConnectVercel()"]
CheckEnv --> |No| ManualInput["User enters token"]
ManualInput --> TestToken["GET /v2/user with Bearer token"]
AutoConnect --> TestToken
TestToken --> Valid{"Valid?"}
Valid --> |Yes| Persist["Set secure cookie + update store"]
Valid --> |No| Error["Show error"]
Persist --> FetchProjects["Fetch projects and stats"]
FetchProjects --> Done(["Connected"])
Error --> Done
```

**Diagram sources**
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)

**Section sources**
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)

### Project Configuration and Management
- Projects list:
  - Server route fetches projects and maps fields to types.
  - UI displays total projects, frameworks, active deployments, and links to dashboard.
- Actions:
  - Redeploy, view dashboard, deployments, functions, analytics, domains, settings, logs, delete project.
- Custom domains:
  - UI shows alias domains if present; links to domains page for management.

```mermaid
classDiagram
class VercelUserResponse {
+user
+id
+username
+email
+name
+avatar
}
class VercelProject {
+createdAt
+targets.production.alias
+id
+name
+framework
+latestDeployments[]
}
class VercelStats {
+projects[]
+totalProjects
+lastUpdated
}
class VercelConnectionState {
+user
+token
+stats
}
VercelStats --> VercelProject : "contains"
VercelConnectionState --> VercelUserResponse : "has"
VercelConnectionState --> VercelStats : "has"
```

**Diagram sources**
- [vercel.ts](file://app/types/vercel.ts)

**Section sources**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [vercel.ts](file://app/types/vercel.ts)

### Deployment Workflow
- Build phase:
  - Client runs npm build inside WebContainer and validates exit code.
  - If build fails, UI shows formatted failure output.
- File collection:
  - Recursively reads build output directory and common fallback directories.
  - Collects all project source files for framework detection.
- Framework detection:
  - Server inspects package.json dependencies and config files to determine framework.
- Project handling:
  - If no projectId provided, create new project with detected framework.
  - If projectId exists, reuse it; otherwise create new.
- Deployment:
  - Uploads files and sets buildCommand/outputDirectory based on framework.
  - Polls deployment status until READY or ERROR.
- Result:
  - Returns success with deploy URL and project info; persists projectId per chat.

```mermaid
flowchart TD
A["Start deploy"] --> B["Run build in container"]
B --> C{"Build OK?"}
C --> |No| E["Show build failure"]
C --> |Yes| D["Collect build files + source files"]
D --> F["POST /api/vercel-deploy"]
F --> G{"projectId provided?"}
G --> |No| H["Create project with framework"]
G --> |Yes| I["Use existing project"]
H --> J["Upload files + build config"]
I --> J
J --> K["Poll deployment status"]
K --> L{"READY or ERROR?"}
L --> |READY| M["Return success + URL"]
L --> |ERROR| N["Return error"]
```

**Diagram sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

**Section sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

### Environment Variables and Build Configuration
- Environment variables:
  - VITE_VERCEL_ACCESS_TOKEN enables automatic connection and server-side token resolution.
- Build configuration:
  - Framework-specific buildCommand and outputDirectory are set server-side during deployment.
  - Static sites skip build command and use routes mapping.

Supported frameworks and outputs:
- Next.js: buildCommand npm run build, output .next
- React/Vite: buildCommand npm run build, output dist
- Remix: buildCommand npm run build, output public
- Nuxt: buildCommand npm run build, output .output
- SvelteKit: buildCommand npm run build, output build
- Astro: buildCommand npm run build, output dist
- Vue: buildCommand npm run build, output dist
- Angular: buildCommand npm run build, output dist
- Static: no build command, routes mapping

**Section sources**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

### Preview and Production Deployments
- Target:
  - Deployments target production by default.
- Preview URLs:
  - Latest deployment URL is returned when available; otherwise falls back to project name-based URL.
- Monitoring:
  - UI shows latest deployment state and links to Vercel dashboard and deployments.

**Section sources**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

### Custom Domains
- Aliases:
  - Projects may have production aliases; UI displays them and links to domains page.
- Management:
  - Use Vercel dashboard domains page to configure custom domains.

**Section sources**
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [vercel.ts](file://app/types/vercel.ts)

### Monitoring Deployment Status
- Polling:
  - Server polls deployment status every 2 seconds up to a maximum retry count.
- States:
  - READY indicates successful deployment; ERROR indicates failure.
- UI feedback:
  - Shows deployment health metrics, active deployments, and framework distribution.

**Section sources**
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)

## Dependency Analysis
- Client-to-server:
  - VercelDeploy.client.tsx calls /api/vercel-deploy with token and files.
  - VercelTab.tsx and VercelConnection.tsx call /api/vercel-user for user info and projects.
- Server-to-external:
  - api.vercel-user.ts and api.vercel-deploy.ts call Vercel REST endpoints with Bearer tokens.
- Store dependencies:
  - stores/vercel.ts reads env token, updates local storage, and fetches stats.

```mermaid
graph LR
VD["VercelDeploy.client.tsx"] --> AD["api.vercel-deploy.ts"]
VT["VercelTab.tsx"] --> AU["api.vercel-user.ts"]
VC["VercelConnection.tsx"] --> AU
VS["stores/vercel.ts"] --> AU
AU --> VA["Vercel API"]
AD --> VA
```

**Diagram sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

**Section sources**
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [VercelTab.tsx](file://app/components/@settings/tabs/vercel/VercelTab.tsx)
- [VercelConnection.tsx](file://app/components/@settings/tabs/vercel/components/VercelConnection.tsx)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

## Performance Considerations
- Build optimization:
  - Ensure npm scripts are efficient; avoid unnecessary dependencies.
- File size:
  - Only include necessary build output and source files; binary files are skipped in client scanning.
- Polling strategy:
  - Deployment polling uses fixed intervals; consider adjusting max retries for large projects.
- Caching:
  - LocalStorage persists connection state; secure cookies persist tokens server-side.
- Framework detection:
  - Heuristic checks reduce misconfiguration; ensure package.json accurately reflects dependencies.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid token:
  - Ensure VITE_VERCEL_ACCESS_TOKEN is correct; test against /v2/user.
  - Server returns 401 for invalid tokens.
- Build failures:
  - Check npm build script; UI shows formatted failure output.
  - Verify output directory matches framework expectations.
- Deployment errors:
  - Review Vercel API error messages returned by server.
  - Confirm project permissions and token scopes.
- Missing build output:
  - Client searches common directories; ensure build produces expected output.
- Connection not auto-connecting:
  - Verify env token presence and that store initializes correctly.

**Section sources**
- [api.vercel-user.ts](file://app/routes/api.vercel-user.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [vercel.ts (store)](file://app/lib/stores/vercel.ts)

## Conclusion
The Vercel integration provides a robust path from local development to production deployment. It supports automatic connection via environment variables, framework-aware build configuration, project management, and deployment monitoring. While OAuth is not implemented, API token authentication is straightforward and effective. For optimal performance, ensure efficient builds, appropriate file inclusion, and tuned polling strategies. Use the Vercel dashboard for custom domains and advanced settings.

[No sources needed since this section summarizes without analyzing specific files]