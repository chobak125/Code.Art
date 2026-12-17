# Deployment Publishing API

<cite>
**Referenced Files in This Document**
- [api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [workspace-auth.ts](file://app/lib/.server/runtime/workspace-auth.ts)
- [publish-manager.ts](file://app/lib/.server/deployments/publish-manager.ts)
- [publish-database.ts](file://app/lib/.server/deployments/publish-database.ts)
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
This document provides detailed API documentation for deployment publishing endpoints that manage workspace applications. It focuses on:
- POST /api/deploy/publish to publish a workspace application with request schema validation (workspaceId, slug, filesSnapshot).
- GET /api/deploy/publish to retrieve the current deployment status.
- DELETE /api/deploy/publish to unpublish an application.
- PATCH /api/deploy/publish to rollback to a previous version.

It also covers authentication via resolveWorkspaceOwner, error handling patterns, response formats, and file upload limits (12MB max).

## Project Structure
The deployment publishing feature is implemented as a React Router route with both loader and action handlers. The core logic lives in the publish manager module, while authentication is handled by a workspace owner resolver.

```mermaid
graph TB
Client["Client"] --> Route["/api/deploy/publish<br/>loader + action"]
Route --> Auth["resolveWorkspaceOwner()"]
Route --> Manager["publish-manager.ts"]
Manager --> DB["publish-database.ts"]
Manager --> FS["Filesystem Registry"]
```

**Diagram sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)
- [publish-database.ts:50-249](file://app/lib/.server/deployments/publish-database.ts#L50-L249)

**Section sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)

## Core Components
- Route handler: api.deploy.publish.ts
  - Loader: GET /api/deploy/publish?workspaceId=... returns current deployment info and base domain.
  - Action: POST /api/deploy/publish publishes; DELETE unpublishes; PATCH rolls back.
- Authentication: resolveWorkspaceOwner(request, env) returns owner context or a Response for unauthorized cases.
- Publish manager: publish-manager.ts implements getWorkspaceDeployment, publishWorkspaceApp, unpublishWorkspaceApp, rollbackWorkspaceApp, and helpers.
- Database errors: publish-database.ts defines PublishDatabaseError and health checks used during publish/rollback.

Key responsibilities:
- Validate input using Zod schema for publish requests.
- Enforce 12MB payload limit for publish requests.
- Resolve workspace ownership and scope.
- Manage registry and optional database-backed records.
- Return consistent JSON responses with ok flag and error details.

**Section sources**
- [api.deploy.publish.ts:15-133](file://app/routes/api.deploy.publish.ts#L15-L133)
- [workspace-auth.ts:6-40](file://app/lib/.server/runtime/workspace-auth.ts#L6-L40)
- [publish-manager.ts:33-137](file://app/lib/.server/deployments/publish-manager.ts#L33-L137)
- [publish-database.ts:56-163](file://app/lib/.server/deployments/publish-database.ts#L56-L163)

## Architecture Overview
The endpoint supports multiple HTTP methods and delegates business logic to the publish manager. Authentication is enforced at the start of each handler.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "Route Handler"
participant A as "resolveWorkspaceOwner"
participant M as "publish-manager"
participant D as "publish-database"
C->>R : GET /api/deploy/publish?workspaceId=...
R->>A : resolveWorkspaceOwner(request, env)
A-->>R : OwnerContext | Response
R->>M : getWorkspaceDeployment(...)
M->>D : ensureDatabaseReady(...) (optional)
D-->>M : db handle
M-->>R : PublishedDeploymentRecord | null
R-->>C : {ok : true, deployment, publishBaseDomain}
C->>R : POST /api/deploy/publish (JSON body ≤12MB)
R->>A : resolveWorkspaceOwner(request, env)
R->>R : readJsonBody(maxBytes=12MB), validate with Zod
R->>M : publishWorkspaceApp(...)
M->>D : assertReleaseNotBlocked(...) (optional)
D-->>M : ok or PublishDatabaseError
M-->>R : PublishedDeploymentRecord
R-->>C : {ok : true, deployment, publishBaseDomain}
C->>R : DELETE /api/deploy/publish?workspaceId=...
R->>A : resolveWorkspaceOwner(request, env)
R->>M : unpublishWorkspaceApp(...)
M-->>R : boolean
R-->>C : {ok : true, removed : boolean}
C->>R : PATCH /api/deploy/publish?workspaceId=...
R->>A : resolveWorkspaceOwner(request, env)
R->>M : rollbackWorkspaceApp(...)
M-->>R : PublishedDeploymentRecord
R-->>C : {ok : true, deployment, publishBaseDomain}
```

**Diagram sources**
- [api.deploy.publish.ts:30-133](file://app/routes/api.deploy.publish.ts#L30-L133)
- [publish-manager.ts:469-654](file://app/lib/.server/deployments/publish-manager.ts#L469-L654)
- [publish-database.ts:149-163](file://app/lib/.server/deployments/publish-database.ts#L149-L163)

## Detailed Component Analysis

### Endpoint: GET /api/deploy/publish
- Purpose: Retrieve the current deployment status for a workspace.
- Query parameters:
  - workspaceId: string (defaults to 'default' if missing).
- Authentication: Requires resolveWorkspaceOwner; may return an unauthorized Response.
- Success response:
  - ok: true
  - deployment: PublishedDeploymentRecord | null
  - publishBaseDomain: string | null
- Error responses:
  - Unauthorized: Response from resolveWorkspaceOwner when session/billing requires login.

Example success:
- Request: GET /api/deploy/publish?workspaceId=ws-salon
- Response:
  - { ok: true, deployment: { ... }, publishBaseDomain: "codeart.ir" }

Validation and error handling:
- If workspaceId is missing, defaults to 'default'.
- If not authenticated, returns the canonical unauthorized Response.

**Section sources**
- [api.deploy.publish.ts:30-53](file://app/routes/api.deploy.publish.ts#L30-L53)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)

### Endpoint: POST /api/deploy/publish
- Purpose: Publish a workspace application with a snapshot of files.
- Headers:
  - Content-Type: application/json
- Body size limit: 12MB (enforced by readJsonBody).
- Request schema (Zod):
  - workspaceId: string, trimmed, min 1, max 80
  - slug?: string, trimmed, max 60
  - deployMode?: "static" | "fullstack"
  - filesSnapshot?: Array<{ relativePath: string (min 1, max 400), content: string (max 400_000) }>, array length max 250
- Authentication: Requires resolveWorkspaceOwner.
- Success response:
  - ok: true
  - deployment: PublishedDeploymentRecord
  - publishBaseDomain: string | null
- Validation errors:
  - Status 400 with { error: "اطلاعات انتشار نامعتبر است." } when schema fails.
- Business errors:
  - Status 500 or 503 depending on PublishDatabaseError code:
    - database_unavailable -> 503
    - database_migration_failed -> 503
    - others -> 500
  - Response includes ok: false, code (if available), and error message.

Example successful deployment:
- Request:
  - POST /api/deploy/publish
  - Body:
    - { workspaceId: "ws-salon", slug: "rose-salon", deployMode: "static", filesSnapshot: [{ relativePath: "index.html", content: "<html>...</html>" }] }
- Response:
  - { ok: true, deployment: { id, ownerKey, workspaceId, slug, status: "live", version, publicUrl, ... }, publishBaseDomain: "codeart.ir" }

Example validation error:
- Request:
  - POST /api/deploy/publish
  - Body:
    - { workspaceId: "", filesSnapshot: [{ relativePath: "", content: "x" }] }
- Response:
  - { error: "اطلاعات انتشار نامعتبر است." } with status 400

Example database error:
- Request:
  - POST /api/deploy/publish
  - Body: valid schema
- Response:
  - { ok: false, code: "database_unavailable", error: "..." } with status 503

**Section sources**
- [api.deploy.publish.ts:15-28](file://app/routes/api.deploy.publish.ts#L15-L28)
- [api.deploy.publish.ts:92-133](file://app/routes/api.deploy.publish.ts#L92-L133)
- [publish-manager.ts:604-654](file://app/lib/.server/deployments/publish-manager.ts#L604-L654)
- [publish-database.ts:149-163](file://app/lib/.server/deployments/publish-database.ts#L149-L163)

### Endpoint: DELETE /api/deploy/publish
- Purpose: Unpublish a workspace application.
- Query parameters:
  - workspaceId: string (defaults to 'default').
- Authentication: Requires resolveWorkspaceOwner.
- Success response:
  - ok: true
  - removed: boolean (true if an existing deployment was removed)
- Behavior:
  - Removes build directory and registry entry.
  - Deletes record from database if configured.

Example:
- Request: DELETE /api/deploy/publish?workspaceId=ws-salon
- Response: { ok: true, removed: true }

**Section sources**
- [api.deploy.publish.ts:65-70](file://app/routes/api.deploy.publish.ts#L65-L70)
- [publish-manager.ts:1269-1299](file://app/lib/.server/deployments/publish-manager.ts#L1269-L1299)

### Endpoint: PATCH /api/deploy/publish
- Purpose: Rollback to a previous published version.
- Query parameters:
  - workspaceId: string (defaults to 'default').
- Authentication: Requires resolveWorkspaceOwner.
- Success response:
  - ok: true
  - deployment: PublishedDeploymentRecord
  - publishBaseDomain: string | null
- Error handling:
  - On failure, returns status 400 with { ok: false, error: "بازگردانی نسخه قبلی ناموفق بود." } or the underlying error message.

Rollback flow:
- Finds previous release from history or .prev backup.
- Swaps directories atomically where possible.
- Updates registry and database record.
- Sets status to live and updates lastBuildLog.

Example rollback scenario:
- Request: PATCH /api/deploy/publish?workspaceId=ws-salon
- Response:
  - { ok: true, deployment: { version: N-1, status: "live", ... }, publishBaseDomain: "codeart.ir" }

Failure example:
- Request: PATCH /api/deploy/publish?workspaceId=ws-salon
- Response:
  - { ok: false, error: "نسخه قبلی برای بازگردانی موجود نیست." } with status 400

**Section sources**
- [api.deploy.publish.ts:72-90](file://app/routes/api.deploy.publish.ts#L72-L90)
- [publish-manager.ts:1171-1267](file://app/lib/.server/deployments/publish-manager.ts#L1171-L1267)

### Authentication: resolveWorkspaceOwner
- Returns WorkspaceOwnerContext with ownerKey, userId (optional), isAdmin.
- If session exists, uses user.id as ownerKey and userId.
- If billing mode is credits and no session, returns canonical unauthorized Response prompting login.
- Otherwise, returns local-workspace ownerKey for unauthenticated usage.

Implications:
- All endpoints enforce this check first.
- Unauthorized flows return early without touching business logic.

**Section sources**
- [workspace-auth.ts:6-40](file://app/lib/.server/runtime/workspace-auth.ts#L6-L40)

### Data Models and Schemas
- PublishedDeploymentRecord fields include id, ownerKey, userId, workspaceId, slug, customDomain, domainVerificationToken, domainStatus, deployMode, buildDir, status, version, lastBuildLog, publicUrl, publishedAt, updatedAt, releaseId, sourceRevision, artifactManifest, databaseInstanceId, runtimePort, healthStatus.
- Publish request schema enforces:
  - workspaceId: string, trimmed, min 1, max 80
  - slug?: string, trimmed, max 60
  - deployMode?: "static" | "fullstack"
  - filesSnapshot?: array of { relativePath: string (min 1, max 400), content: string (max 400_000) }, array length max 250

**Section sources**
- [publish-manager.ts:33-62](file://app/lib/.server/deployments/publish-manager.ts#L33-L62)
- [api.deploy.publish.ts:15-28](file://app/routes/api.deploy.publish.ts#L15-L28)

### File Upload Limits
- POST /api/deploy/publish enforces a maximum payload size of 12MB via readJsonBody.
- Each file content in filesSnapshot is limited to 400,000 characters.
- filesSnapshot array is limited to 250 entries.

**Section sources**
- [api.deploy.publish.ts:96-102](file://app/routes/api.deploy.publish.ts#L96-L102)
- [api.deploy.publish.ts:15-28](file://app/routes/api.deploy.publish.ts#L15-L28)

## Dependency Analysis
The endpoint depends on:
- Authentication: resolveWorkspaceOwner
- Publish manager: getWorkspaceDeployment, publishWorkspaceApp, unpublishWorkspaceApp, rollbackWorkspaceApp
- Database utilities: ensureDatabaseReady, isDatabaseConfigured
- Database error handling: PublishDatabaseError codes database_unavailable and database_migration_failed

```mermaid
graph LR
Route["api.deploy.publish.ts"] --> Auth["workspace-auth.ts"]
Route --> Manager["publish-manager.ts"]
Manager --> DBErr["publish-database.ts"]
Manager --> FS["Registry & Releases"]
```

**Diagram sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtime/workspace-auth.ts#L1-L40)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)
- [publish-database.ts:50-249](file://app/lib/.server/deployments/publish-database.ts#L50-L249)

**Section sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-200](file://app/lib/.server/deployments/publish-manager.ts#L1-L200)
- [publish-database.ts:50-249](file://app/lib/.server/deployments/publish-database.ts#L50-L249)

## Performance Considerations
- Payload size limit of 12MB prevents large uploads from impacting server resources.
- filesSnapshot constraints (max 250 entries, per-file content limit) reduce memory pressure.
- Directory replacement uses safeReplaceDir with retries for EPERM/EBUSY/EXDEV to improve reliability.
- Optional database operations are guarded by isDatabaseConfigured to avoid unnecessary overhead.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Validation errors (status 400):
  - Ensure workspaceId is non-empty and within length limits.
  - Ensure slug (if provided) is within length limits.
  - Ensure filesSnapshot entries have valid relativePath and content lengths.
- Unauthorized access:
  - For credits billing mode without session, log in before calling endpoints.
- Database errors (status 503 or 500):
  - database_unavailable: Check database connectivity and readiness.
  - database_migration_failed: Review migration state and fix failed migrations.
- Rollback failures (status 400):
  - Ensure a previous version exists in history or .prev backup.
- Unpublish behavior:
  - Removing deployment deletes build directory and registry entry; verify expected cleanup.

**Section sources**
- [api.deploy.publish.ts:96-133](file://app/routes/api.deploy.publish.ts#L96-L133)
- [workspace-auth.ts:12-39](file://app/lib/.server/runtime/workspace-auth.ts#L12-L39)
- [publish-database.ts:149-163](file://app/lib/.server/deployments/publish-database.ts#L149-L163)
- [publish-manager.ts:1171-1267](file://app/lib/.server/deployments/publish-manager.ts#L1171-L1267)

## Conclusion
The deployment publishing API provides a robust set of endpoints to publish, query, unpublish, and rollback workspace applications. It enforces strict input validation, secure authentication, and clear error signaling. With a 12MB payload limit and controlled file snapshots, it balances usability with resource safety. Use the documented schemas and error patterns to integrate clients reliably.

[No sources needed since this section summarizes without analyzing specific files]