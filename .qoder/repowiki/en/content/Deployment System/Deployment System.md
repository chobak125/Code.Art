# Deployment System

<cite>
**Referenced Files in This Document**
- [DEPLOY.md](file://DEPLOY.md)
- [app/components/deploy/shared/types.ts](file://app/components/deploy/shared/types.ts)
- [app/components/deploy/shared/useDeployment.ts](file://app/components/deploy/shared/useDeployment.ts)
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)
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
This document explains the Deployment System that enables multi-platform publishing from the application. It covers Vercel, Netlify, GitHub, and GitLab integrations, including build orchestration, environment handling, deployment status tracking, rollback support, and error management. It also provides guidance for customizing configurations, adding new targets, managing environments, monitoring progress, optimizing builds, and securing credentials.

## Project Structure
The deployment system is composed of:
- Client-side hooks for each platform (Vercel, Netlify, GitHub, GitLab)
- Shared types and a reusable hook for repository-based deployments
- Server routes for publishing workspace apps and attaching custom domains
- A dedicated server route for Vercel deployments
- Operational documentation for local testing and production deployment

```mermaid
graph TB
subgraph "Client"
VC["VercelDeploy.client.tsx"]
NL["NetlifyDeploy.client.tsx"]
GH["GitHubDeploy.client.tsx"]
GL["GitLabDeploy.client.tsx"]
SH_TYPES["shared/types.ts"]
SH_HOOK["shared/useDeployment.ts"]
end
subgraph "Server Routes"
R_V["api.vercel-deploy.ts"]
R_PUB["api.deploy.publish.ts"]
R_DOM["api.deploy.domain.ts"]
end
subgraph "External Platforms"
E_VERCEL["Vercel API"]
E_NETLIFY["Netlify API"]
E_GH["GitHub API"]
E_GL["GitLab API"]
end
VC --> R_V
NL --> E_NETLIFY
GH --> E_GH
GL --> E_GL
R_V --> E_VERCEL
R_PUB --> |"Publish/Rollback"| E_VERCEL
R_DOM --> |"Custom Domain"| E_VERCEL
SH_HOOK --> SH_TYPES
VC --> SH_HOOK
NL --> SH_HOOK
GH --> SH_HOOK
GL --> SH_HOOK
```

**Diagram sources**
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [app/components/deploy/shared/types.ts](file://app/components/deploy/shared/types.ts)
- [app/components/deploy/shared/useDeployment.ts](file://app/components/deploy/shared/useDeployment.ts)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)

**Section sources**
- [DEPLOY.md](file://DEPLOY.md)
- [app/components/deploy/shared/types.ts](file://app/components/deploy/shared/types.ts)
- [app/components/deploy/shared/useDeployment.ts](file://app/components/deploy/shared/useDeployment.ts)
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)

## Core Components
- Platform hooks: Each platform has a client hook that orchestrates building, file collection, and publishing. They integrate with the workbench artifact runner to provide visual feedback during build and deploy phases.
- Shared abstractions: Types define repository and service contracts; useDeployment manages state, authentication checks, repository creation/existence checks, and push flows for repository-based targets.
- Server routes:
  - api.vercel-deploy.ts: Detects framework, creates or reuses a project, uploads files, configures build commands per framework, polls deployment status, and returns URLs.
  - api.deploy.publish.ts: Publishes a workspace app snapshot, supports rollback via PATCH, and unpublish via DELETE.
  - api.deploy.domain.ts: Attaches and verifies a custom domain for a workspace.

Key responsibilities:
- Build orchestration inside the web container
- Framework detection and configuration mapping
- File traversal and sanitization
- Authentication validation and token usage
- Progress reporting via artifact runner actions
- Error handling and user-facing messages

**Section sources**
- [app/components/deploy/shared/types.ts](file://app/components/deploy/shared/types.ts)
- [app/components/deploy/shared/useDeployment.ts](file://app/components/deploy/shared/useDeployment.ts)
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)

## Architecture Overview
The deployment flow combines client-side build execution, file packaging, and server-mediated platform APIs. For Vercel, the server route performs framework detection and deployment polling. For Netlify, the client polls deployment status directly. For GitHub and GitLab, the client prepares the full project tree for repository-based workflows.

```mermaid
sequenceDiagram
participant UI as "UI Hook"
participant WC as "WebContainer"
participant S as "Server Route"
participant P as "Platform API"
UI->>WC : Run build action
WC-->>UI : Build output + path
UI->>WC : Traverse build/project files
UI->>S : POST deploy payload (files, tokens, metadata)
S->>P : Create project / upload files / configure build
P-->>S : Deployment ID / URL
S-->>UI : Deploy result (URL, state)
UI->>P : Poll status (Netlify/Vercel)
P-->>UI : Final status (ready/error)
```

**Diagram sources**
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

## Detailed Component Analysis

### Vercel Integration
- Client hook:
  - Validates connection and active chat
  - Creates a deployment artifact and signals build start
  - Executes build action and inspects exit code
  - Discovers build output directory by probing common paths
  - Recursively collects build files and source files for framework detection
  - Calls server route with token, files, and optional sourceFiles
  - Updates UI on success/failure and stores project id for reuse
- Server route:
  - Detects framework from package.json and config files
  - Creates or retrieves a Vercel project
  - Builds deployment payload with framework-specific buildCommand and outputDirectory
  - Uploads files and polls deployment until READY or ERROR
  - Returns deploy URL and project info

```mermaid
flowchart TD
Start([Start Vercel Deploy]) --> CheckConn{"Connected?"}
CheckConn --> |No| ShowErr["Show auth error"]
CheckConn --> |Yes| Build["Run build action"]
Build --> BuildOK{"Build OK?"}
BuildOK --> |No| FailBuild["Report build failure"]
BuildOK --> |Yes| FindDir["Find build output dir"]
FindDir --> Collect["Collect build + source files"]
Collect --> CallAPI["POST /api/vercel-deploy"]
CallAPI --> Detect["Detect framework"]
Detect --> CreateProj{"Project exists?"}
CreateProj --> |No| NewProj["Create project"]
CreateProj --> |Yes| UseProj["Use existing project"]
NewProj --> Upload["Upload files + config"]
UseProj --> Upload
Upload --> Poll["Poll deployment status"]
Poll --> Done{"READY/ERROR?"}
Done --> |READY| Success["Return URL"]
Done --> |ERROR| FailDeploy["Report error"]
Done --> |Timeout| Timeout["Report timeout"]
```

**Diagram sources**
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

**Section sources**
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

### Netlify Integration
- Client hook:
  - Validates connection and active chat
  - Runs build action and validates exit code
  - Finds build output directory by probing common paths
  - Collects build files and calls the Netlify API directly with token
  - Polls deployment status until ready or error, with timeouts
  - Stores site id for reuse and reports final URL

```mermaid
sequenceDiagram
participant Hook as "useNetlifyDeploy"
participant WC as "WebContainer"
participant N as "Netlify API"
Hook->>WC : Run build action
WC-->>Hook : Build output
Hook->>WC : Traverse build dir
Hook->>N : Create/Update site deploy
N-->>Hook : Deploy ID
Hook->>N : Poll status
N-->>Hook : State (ready/error)
Hook-->>Hook : Update UI and store siteId
```

**Diagram sources**
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)

**Section sources**
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)

### GitHub Integration
- Client hook:
  - Validates connection and active chat
  - Runs build action and validates exit code
  - Traverses entire project tree, excluding node_modules, .git, dist/build/.cache/.next, binary/log/env files
  - Prepares files for repository-based deployment and signals completion

```mermaid
flowchart TD
StartGH([Start GitHub Deploy]) --> Auth{"Has token/user?"}
Auth --> |No| ErrGH["Show auth error"]
Auth --> |Yes| BuildGH["Run build action"]
BuildGH --> BuildOKGH{"Build OK?"}
BuildOKGH --> |No| FailGH["Report build failure"]
BuildOKGH --> |Yes| WalkGH["Walk project tree<br/>exclude node_modules,.git,build,dist,.cache,.next,<br/>.DS_Store,.log,.env*"]
WalkGH --> ReadyGH["Prepare files for repo"]
ReadyGH --> CompleteGH["Signal deploy preparation complete"]
```

**Diagram sources**
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)

**Section sources**
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)

### GitLab Integration
- Client hook mirrors GitHub’s approach:
  - Validates connection and active chat
  - Runs build action and validates exit code
  - Traverses project tree with the same exclusions
  - Prepares files for repository-based deployment and signals completion

```mermaid
flowchart TD
StartGL([Start GitLab Deploy]) --> AuthGL{"Has token/user?"}
AuthGL --> |No| ErrGL["Show auth error"]
AuthGL --> |Yes| BuildGL["Run build action"]
BuildGL --> BuildOKGL{"Build OK?"}
BuildOKGL --> |No| FailGL["Report build failure"]
BuildOKGL --> |Yes| WalkGL["Walk project tree<br/>exclude node_modules,.git,build,dist,.cache,.next,<br/>.DS_Store,.log,.env*"]
WalkGL --> ReadyGL["Prepare files for repo"]
ReadyGL --> CompleteGL["Signal deploy preparation complete"]
```

**Diagram sources**
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)

**Section sources**
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)

### Workspace Publishing and Rollback
- Publish endpoint:
  - Accepts workspaceId, optional slug, and an array of file snapshots
  - Validates input and owner context
  - Publishes the workspace app and returns deployment details
- Rollback endpoint:
  - Supports rolling back to a previous version
- Unpublish endpoint:
  - Removes published workspace app

```mermaid
sequenceDiagram
participant Client as "Client"
participant Pub as "api.deploy.publish.ts"
participant PM as "Publish Manager"
Client->>Pub : POST {workspaceId, slug?, filesSnapshot[]}
Pub->>PM : publishWorkspaceApp(...)
PM-->>Pub : Deployment info
Pub-->>Client : {ok, deployment, publishBaseDomain}
Client->>Pub : PATCH {workspaceId}
Pub->>PM : rollbackWorkspaceApp(...)
PM-->>Pub : Previous deployment info
Pub-->>Client : {ok, deployment, publishBaseDomain}
Client->>Pub : DELETE {workspaceId}
Pub->>PM : unpublishWorkspaceApp(...)
PM-->>Pub : removed flag
Pub-->>Client : {ok, removed}
```

**Diagram sources**
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)

**Section sources**
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)

### Custom Domain Attachment
- Endpoint accepts workspaceId, customDomain, and verifyNow flag
- Validates input and owner context
- Attaches and optionally verifies the custom domain immediately

```mermaid
flowchart TD
StartD([Attach Domain]) --> Validate{"Valid request & owner?"}
Validate --> |No| ErrD["Return error response"]
Validate --> |Yes| Attach["attachAndVerifyCustomDomain(...)"]
Attach --> Result{"Success?"}
Result --> |Yes| OkD["Return ok + publishBaseDomain"]
Result --> |No| ErrD2["Return error"]
```

**Diagram sources**
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)

**Section sources**
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)

## Dependency Analysis
- Client hooks depend on:
  - Workbench artifact runner for build execution and progress
  - WebContainer filesystem for file traversal
  - Local storage for tokens and identifiers
  - Toast notifications for user feedback
- Server routes depend on:
  - External platform APIs (Vercel, Netlify)
  - Validation schemas for inputs
  - Workspace ownership resolution
- Shared types define contracts for repository operations and services, enabling consistent behavior across repository-based platforms.

```mermaid
graph LR
VC["VercelDeploy.client.tsx"] --> R_V["api.vercel-deploy.ts"]
NL["NetlifyDeploy.client.tsx"] --> E_N["Netlify API"]
GH["GitHubDeploy.client.tsx"] --> E_G["GitHub API"]
GL["GitLabDeploy.client.tsx"] --> E_L["GitLab API"]
R_V --> E_V["Vercel API"]
R_PUB["api.deploy.publish.ts"] --> PM["Publish Manager"]
R_DOM["api.deploy.domain.ts"] --> PM
```

**Diagram sources**
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)

**Section sources**
- [app/components/deploy/shared/types.ts](file://app/components/deploy/shared/types.ts)
- [app/components/deploy/shared/useDeployment.ts](file://app/components/deploy/shared/useDeployment.ts)

## Performance Considerations
- Build optimization:
  - Ensure build scripts are efficient and cache dependencies where possible
  - Prefer static outputs when frameworks allow to reduce server-side processing
- File collection:
  - Exclude large or unnecessary directories (node_modules, .git, dist/build/.cache/.next)
  - Skip binary and log files to minimize payload size
- Network efficiency:
  - Batch file uploads where supported by platform APIs
  - Reuse project/site identifiers to avoid recreating resources
- Polling strategy:
  - Use bounded retries and exponential backoff for status checks
  - Set reasonable timeouts to prevent long-running requests

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Authentication errors:
  - Verify tokens and user presence before starting deployment
  - Ensure connectors are enabled in platform settings
- Build failures:
  - Inspect build output and fix dependency or script errors
  - Confirm correct build command and output directory for the detected framework
- Missing build output:
  - Probe common directories and adjust configuration if necessary
- Deployment timeouts:
  - Increase retry limits or optimize build steps
  - Check platform API rate limits and quotas
- Custom domain verification:
  - Ensure DNS records are correctly configured
  - Retry verification after propagation

Operational notes:
- Local testing and production setup instructions are provided in the deployment guide
- Backup and restore procedures are available for self-hosted scenarios

**Section sources**
- [DEPLOY.md](file://DEPLOY.md)
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)

## Conclusion
The Deployment System provides a cohesive, extensible foundation for publishing applications to multiple platforms. It standardizes build orchestration, file handling, authentication, progress tracking, and error reporting while offering robust server-side capabilities for publishing, rollback, and custom domain management. By following the guidelines here, teams can customize configurations, add new targets, manage environments securely, and maintain high performance and reliability.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Customizing Deployment Configurations
- Adjust build commands and output directories per framework in the Vercel server route
- Modify exclusion lists for GitHub/GitLab to tailor repository contents
- Extend shared types and useDeployment hook to support additional repository operations

**Section sources**
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [app/components/deploy/GitHubDeploy.client.tsx](file://app/components/deploy/GitHubDeploy.client.tsx)
- [app/components/deploy/GitLabDeploy.client.tsx](file://app/components/deploy/GitLabDeploy.client.tsx)
- [app/components/deploy/shared/types.ts](file://app/components/deploy/shared/types.ts)
- [app/components/deploy/shared/useDeployment.ts](file://app/components/deploy/shared/useDeployment.ts)

### Adding a New Deployment Target
- Implement a client hook mirroring existing patterns:
  - Validate connection and active chat
  - Execute build and validate output
  - Traverse files and call platform APIs
  - Poll status and update UI
- Add server route if proxying or enhancing platform interactions
- Register connector enablement and platform-specific logic

**Section sources**
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/routes/api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)

### Managing Deployment Environments
- Use environment variables for tokens and base URLs
- Separate development and production configurations
- Leverage publish endpoints to manage workspace versions and rollbacks

**Section sources**
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [DEPLOY.md](file://DEPLOY.md)

### Monitoring Deployment Progress
- Use artifact runner actions to signal building, deploying, and completion states
- Provide user feedback via toasts and UI indicators
- Log errors through the logging store for diagnostics

**Section sources**
- [app/components/deploy/VercelDeploy.client.tsx](file://app/components/deploy/VercelDeploy.client.tsx)
- [app/components/deploy/NetlifyDeploy.client.tsx](file://app/components/deploy/NetlifyDeploy.client.tsx)
- [app/components/deploy/shared/useDeployment.ts](file://app/components/deploy/shared/useDeployment.ts)

### Security Considerations for Credentials Management
- Store tokens securely and only pass them to trusted endpoints
- Validate ownership and permissions on server routes
- Avoid exposing sensitive data in logs or responses
- Follow best practices for environment variable handling in local and production setups

**Section sources**
- [app/routes/api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [app/routes/api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)
- [DEPLOY.md](file://DEPLOY.md)