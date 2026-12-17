# Deployment API

<cite>
**Referenced Files in This Document**
- [api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [api.netlify-deploy.ts](file://app/routes/api.netlify-deploy.ts)
- [api.github-template.ts](file://app/routes/api.github-template.ts)
- [publish-manager.ts](file://app/lib/.server/deployments/publish-manager.ts)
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
This document provides comprehensive API documentation for deployment endpoints, including:
- Publishing and managing deployments via the internal publish pipeline
- Custom domain management with DNS verification
- Platform-specific deployments to Vercel and Netlify
- GitHub template retrieval for one-click project creation
- Rollback capabilities and deployment status tracking

It also covers configuration, environment variables, build processes, webhook handling patterns, and monitoring guidance.

## Project Structure
The deployment-related routes are organized under app/routes and delegate core logic to server-side libraries:
- Publish and domain management routes live in api.deploy.* files
- Platform integrations (Vercel, Netlify) have dedicated route handlers
- GitHub template retrieval is handled by a dedicated loader
- Core orchestration, persistence, and domain logic reside in publish-manager.ts

```mermaid
graph TB
subgraph "Routes"
A["/api/deploy/publish<br/>api.deploy.publish.ts"]
B["/api/deploy/domain<br/>api.deploy.domain.ts"]
C["/api/vercel-deploy<br/>api.vercel-deploy.ts"]
D["/api/netlify-deploy<br/>api.netlify-deploy.ts"]
E["/api/github-template<br/>api.github-template.ts"]
end
subgraph "Core Logic"
M["publish-manager.ts"]
end
A --> M
B --> M
C --> |"Vercel API"| V["Vercel REST API"]
D --> |"Netlify API"| N["Netlify REST API"]
E --> |"GitHub API"| G["GitHub REST API"]
```

**Diagram sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)

**Section sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)

## Core Components
- Internal Publish Pipeline
  - POST /api/deploy/publish publishes a workspace snapshot or fullstack runtime, returns deployment metadata and base domain
  - GET /api/deploy/publish retrieves current deployment state and base domain
  - PATCH /api/deploy/publish performs rollback to previous version
  - DELETE /api/deploy/publish unpublishes an application
- Domain Management
  - POST /api/deploy/domain attaches and verifies a custom domain with optional immediate DNS check
- Platform Integrations
  - Vercel: auto-detects framework, creates projects if needed, builds on platform, polls status, returns URL
  - Netlify: creates sites if needed, uploads files, polls until ready, returns URL
- GitHub Templates
  - GET /api/github-template?repo=... fetches text-based starter templates from GitHub, with rate-limit fallbacks

Key environment variables and configuration:
- CODEART_PUBLISH_ROOT: root directory for published artifacts
- CODEART_PUBLISH_DOMAIN: base domain used for generated URLs and TLS checks
- GITHUB_TOKEN or VITE_GITHUB_ACCESS_TOKEN: optional token for GitHub API access

**Section sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)
- [publish-manager.ts:64-137](file://app/lib/.server/deployments/publish-manager.ts#L64-L137)

## Architecture Overview
The deployment system combines a built-in publish pipeline with third-party platform integrations. The internal pipeline persists release history, supports rollbacks, and manages custom domains. Platform integrations handle their own build steps and provide public URLs.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Router as "React Router"
participant Publish as "api.deploy.publish.ts"
participant Manager as "publish-manager.ts"
participant DB as "Database/File Registry"
Client->>Router : POST /api/deploy/publish
Router->>Publish : action()
Publish->>Manager : publishWorkspaceApp(...)
Manager->>DB : persist record + release history
Manager-->>Publish : PublishedDeploymentRecord
Publish-->>Client : { ok, deployment, publishBaseDomain }
Client->>Router : PATCH /api/deploy/publish
Router->>Publish : action()
Publish->>Manager : rollbackWorkspaceApp(...)
Manager->>DB : update version/build_dir
Manager-->>Publish : Updated record
Publish-->>Client : { ok, deployment, publishBaseDomain }
```

**Diagram sources**
- [api.deploy.publish.ts:55-133](file://app/routes/api.deploy.publish.ts#L55-L133)
- [publish-manager.ts:900-1099](file://app/lib/.server/deployments/publish-manager.ts#L900-L1099)

## Detailed Component Analysis

### Publish Endpoint (/api/deploy/publish)
- Purpose: Publish, query, rollback, and unpublish workspace deployments
- Methods:
  - GET: Returns current deployment and base domain
  - POST: Publishes a new version; accepts workspaceId, optional slug, deployMode, and filesSnapshot
  - PATCH: Rolls back to previous version
  - DELETE: Unpublishes the app
- Validation: Uses schema validation for inputs; enforces size limits and field constraints
- Error Handling:
  - 400 for invalid input
  - 405 for unsupported methods
  - 500/503 for database errors and migration failures
- Response includes:
  - ok flag
  - deployment object
  - publishBaseDomain

```mermaid
flowchart TD
Start(["Request Received"]) --> Auth["Resolve Workspace Owner"]
Auth --> Method{"HTTP Method"}
Method --> |GET| Load["Load Deployment & Base Domain"]
Method --> |POST| Validate["Validate Body Schema"]
Validate --> Valid{"Valid?"}
Valid --> |No| Err400["Return 400 Invalid Input"]
Valid --> |Yes| Publish["publishWorkspaceApp(...)"]
Publish --> Persist["Persist Record + History"]
Persist --> RespOK["Return 200 {ok:true, deployment, publishBaseDomain}"]
Method --> |PATCH| Rollback["rollbackWorkspaceApp(...)"]
Rollback --> Update["Update Version & Build Dir"]
Update --> RespRollback["Return 200 {ok:true, deployment, publishBaseDomain}"]
Method --> |DELETE| Unpublish["unpublishWorkspaceApp(...)"]
Unpublish --> RespUnpublish["Return 200 {ok:true, removed}"]
Method --> |Other| Err405["Return 405 Method Not Allowed"]
```

**Diagram sources**
- [api.deploy.publish.ts:30-133](file://app/routes/api.deploy.publish.ts#L30-L133)
- [publish-manager.ts:900-1099](file://app/lib/.server/deployments/publish-manager.ts#L900-L1099)

**Section sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:900-1099](file://app/lib/.server/deployments/publish-manager.ts#L900-L1099)

### Domain Management (/api/deploy/domain)
- Purpose: Attach and verify a custom domain for a published workspace
- Method:
  - POST: Accepts workspaceId, customDomain, and optional verifyNow
- Behavior:
  - Normalizes domain and validates format
  - Checks cross-tenant ownership conflicts
  - Optionally performs DNS TXT/CNAME verification immediately
  - Updates registry and database records
- Response includes:
  - ok flag
  - deployment object
  - publishBaseDomain
  - verified flag and DNS message

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.deploy.domain.ts"
participant Manager as "publish-manager.ts"
participant DNS as "DNS Resolver"
Client->>Route : POST /api/deploy/domain
Route->>Manager : attachAndVerifyCustomDomain(...)
Manager->>DNS : resolveTXT/_codeart-verify.<domain>
Manager->>DNS : resolveCNAME <domain>
DNS-->>Manager : Records
Manager-->>Route : { deployment, verified, dnsMessageFa }
Route-->>Client : { ok, deployment, publishBaseDomain }
```

**Diagram sources**
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)

**Section sources**
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [publish-manager.ts:1045-1169](file://app/lib/.server/deployments/publish-manager.ts#L1045-L1169)

### Vercel Integration (/api/vercel-deploy)
- Purpose: Deploy to Vercel with automatic project creation and framework detection
- Methods:
  - GET: Fetch project info and latest deployment
  - POST: Create project (if needed), prepare files, create deployment, poll status
- Key behaviors:
  - Detects framework from source files when not provided
  - Includes source files for frameworks requiring server-side builds
  - Sets buildCommand and outputDirectory per framework
  - Polls deployment status up to a maximum retry count
- Response includes:
  - success flag
  - deploy object (id, state, url)
  - project info (id, name, url)

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.vercel-deploy.ts"
participant Vercel as "Vercel REST API"
Client->>Route : POST /api/vercel-deploy
Route->>Route : detectFramework(sourceFiles)
alt No projectId
Route->>Vercel : Create Project
Vercel-->>Route : Project Info
else Existing projectId
Route->>Vercel : Get Project Info
Vercel-->>Route : Project Info
end
Route->>Vercel : Create Deployment (files/config)
loop Poll Status
Route->>Vercel : GET Deployment Status
Vercel-->>Route : State/URL
end
Route-->>Client : { success, deploy, project }
```

**Diagram sources**
- [api.vercel-deploy.ts:176-500](file://app/routes/api.vercel-deploy.ts#L176-L500)

**Section sources**
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)

### Netlify Integration (/api/netlify-deploy)
- Purpose: Deploy static assets to Netlify with site creation and file upload
- Method:
  - POST: Create site (if needed), compute file digests, create async deploy, upload files, poll until ready
- Key behaviors:
  - Computes SHA-1 digests for files
  - Uploads files individually with retries
  - Polls until state is 'ready'
- Response includes:
  - success flag
  - deploy object (id, state, url)
  - site info (id, name, url)

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.netlify-deploy.ts"
participant Netlify as "Netlify REST API"
Client->>Route : POST /api/netlify-deploy
alt No siteId
Route->>Netlify : Create Site
Netlify-->>Route : Site Info
else Existing siteId
Route->>Netlify : Get Site Info
Netlify-->>Route : Site Info
end
Route->>Netlify : Create Async Deploy
loop Until Prepared
Route->>Netlify : GET Deploy Status
Netlify-->>Route : State
end
loop Upload Files
Route->>Netlify : PUT File Content
Netlify-->>Route : OK/Fail
end
loop Poll Ready
Route->>Netlify : GET Deploy Status
Netlify-->>Route : State
end
Route-->>Client : { success, deploy, site }
```

**Diagram sources**
- [api.netlify-deploy.ts:29-282](file://app/routes/api.netlify-deploy.ts#L29-L282)

**Section sources**
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)

### GitHub Template Retrieval (/api/github-template)
- Purpose: Retrieve starter template files from GitHub repositories
- Method:
  - GET: Accepts repo parameter; returns filtered list of text files
- Key behaviors:
  - Detects Cloudflare environment and uses appropriate fetching strategy
  - Falls back between GitHub API tree contents, release zipball, and branch archive
  - Filters binary files and large files; excludes .git metadata
  - Handles GitHub rate limiting gracefully
- Response:
  - Array of file objects with name, path, content

```mermaid
flowchart TD
Start(["GET /api/github-template?repo=..."]) --> Env{"Cloudflare Environment?"}
Env --> |Yes| CF["fetchCloudflareTemplate(repo, token)"]
Env --> |No| Zip["fetchRepoContentsZip(repo, token)"]
CF --> Filter["Filter Binary/Large/.git"]
Zip --> Filter
Filter --> Return["Return JSON Array of Files"]
```

**Diagram sources**
- [api.github-template.ts:26-366](file://app/routes/api.github-template.ts#L26-L366)

**Section sources**
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)

## Dependency Analysis
- Routes depend on:
  - Schema validation utilities
  - Workspace owner resolution
  - publish-manager for core operations
- publish-manager depends on:
  - File system operations for artifact storage
  - Optional database for persistence and health checks
  - DNS resolver for domain verification
- Platform routes depend on:
  - External REST APIs (Vercel, Netlify, GitHub)
  - Local framework detection logic

```mermaid
graph LR
P["api.deploy.publish.ts"] --> PM["publish-manager.ts"]
D["api.deploy.domain.ts"] --> PM
PM --> FS["File System"]
PM --> DB["Optional Database"]
PM --> DNS["DNS Resolver"]
V["api.vercel-deploy.ts"] --> VA["Vercel API"]
N["api.netlify-deploy.ts"] --> NA["Netlify API"]
G["api.github-template.ts"] --> GA["GitHub API"]
```

**Diagram sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)

**Section sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)
- [api.vercel-deploy.ts:1-500](file://app/routes/api.vercel-deploy.ts#L1-L500)
- [api.netlify-deploy.ts:1-282](file://app/routes/api.netlify-deploy.ts#L1-L282)
- [api.github-template.ts:1-366](file://app/routes/api.github-template.ts#L1-L366)

## Performance Considerations
- Publish pipeline:
  - Artifact manifest generation walks directories; avoid symbolic links and secret-like files
  - Release history is truncated to recent entries to limit disk usage
- Vercel integration:
  - Framework detection scans dependencies and config files; include only necessary source files
  - Polling loop has a fixed max retry count to prevent indefinite waits
- Netlify integration:
  - File digests computed locally; uploads retry with backoff
  - Asynchronous deploy reduces blocking time
- GitHub templates:
  - Batched API calls and small delays to respect rate limits
  - Fallback strategies reduce failure risk

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid input on publish or domain endpoints
  - Ensure workspaceId and customDomain meet length/format constraints
  - Check body size limits and schema fields
- Database unavailability during publish
  - Returns 503 with specific codes; verify database readiness and migrations
- Domain verification fails
  - Confirm TXT record for _codeart-verify.<domain> and CNAME to base domain
  - Use verifyNow=false to defer verification
- Vercel deployment timeout or error
  - Review detected framework and buildCommand/outputDirectory
  - Inspect polling logs and retry counts
- Netlify upload failures
  - Retry failed file uploads; ensure correct normalized paths
  - Check site creation and deploy status responses
- GitHub template rate limiting
  - Set GITHUB_TOKEN or VITE_GITHUB_ACCESS_TOKEN to increase limits
  - Verify repository exists and is accessible

**Section sources**
- [api.deploy.publish.ts:96-133](file://app/routes/api.deploy.publish.ts#L96-L133)
- [api.deploy.domain.ts:26-57](file://app/routes/api.deploy.domain.ts#L26-L57)
- [api.vercel-deploy.ts:427-500](file://app/routes/api.vercel-deploy.ts#L427-L500)
- [api.netlify-deploy.ts:143-282](file://app/routes/api.netlify-deploy.ts#L143-L282)
- [api.github-template.ts:26-366](file://app/routes/api.github-template.ts#L26-L366)
- [publish-manager.ts:900-1099](file://app/lib/.server/deployments/publish-manager.ts#L900-L1099)

## Conclusion
The deployment API provides a robust set of tools for publishing applications, managing custom domains, integrating with Vercel and Netlify, and retrieving GitHub templates. It emphasizes safety through validation, persistence, and rollback support, while offering clear error responses and monitoring hooks for production use.

[No sources needed since this section summarizes without analyzing specific files]