# Project Management & Dashboard

<cite>
**Referenced Files in This Document**
- [api.projects.ts](file://app/routes/api.projects.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)
- [project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)
- [ControlPanel.tsx](file://app/components/@settings/core/ControlPanel.tsx)
- [constants.tsx](file://app/components/@settings/core/constants.tsx)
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
This document explains the project management and dashboard features related to Supabase-style project handling within the application. It covers:
- Listing projects, creating, updating, and deleting them
- Selecting a project and switching between multiple projects
- Viewing project details including database configuration status, storage usage, migration counts, and lifecycle events
- Managing project actions such as provisioning, syncing environment variables, suspending/resuming, and deprovisioning
- Understanding health and quota indicators for project databases

The focus is on how the UI components and server routes collaborate to provide a cohesive project dashboard experience.

## Project Structure
At a high level, project management spans three layers:
- Server routes that expose REST endpoints for listing and mutating projects and managing project databases
- Client-side stores that fetch data and update UI state
- Settings control panel that hosts tabs and navigation for project-related views

```mermaid
graph TB
subgraph "Client"
Control["ControlPanel.tsx"]
Store["projectDb.ts"]
end
subgraph "Server Routes"
ProjectsAPI["api.projects.ts"]
ProjectDBAPI["api.project-db.ts"]
end
subgraph "Runtime"
Registry["project-db-registry.ts"]
end
Control --> ProjectsAPI
Control --> ProjectDBAPI
Store --> ProjectDBAPI
ProjectDBAPI --> Registry
```

**Diagram sources**
- [ControlPanel.tsx:107-174](file://app/components/@settings/core/ControlPanel.tsx#L107-L174)
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)
- [project-db-registry.ts:303-335](file://app/lib/.server/runtime/project-db-registry.ts#L303-L335)

**Section sources**
- [ControlPanel.tsx:107-174](file://app/components/@settings/core/ControlPanel.tsx#L107-L174)
- [constants.tsx:101-122](file://app/components/@settings/core/constants.tsx#L101-L122)
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)

## Core Components
- Project listing and selection:
  - The projects API lists all projects for the authenticated user and supports create, update, and delete operations.
  - The settings control panel provides tabbed navigation where project-related tabs can be shown or hidden.

- Project database dashboard:
  - The project database store fetches the current instance summary and exposes functions to provision, sync environment, suspend/resume, and deprovision.
  - The project database route returns a public view of the instance (no secrets), plus lifecycle events and quota information.

Key responsibilities:
- api.projects.ts: CRUD for user projects
- api.project-db.ts: Lifecycle and metadata for isolated project databases
- projectDb.ts: Client store for fetching and caching project database state
- ControlPanel.tsx: Tab routing and visibility for project-related tabs
- constants.tsx: Default tab configuration including project-db tab visibility

**Section sources**
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)
- [api.projects.ts:40-118](file://app/routes/api.projects.ts#L40-L118)
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)
- [api.project-db.ts:82-197](file://app/routes/api.project-db.ts#L82-L197)
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)
- [projectDb.ts:75-148](file://app/lib/stores/projectDb.ts#L75-L148)
- [ControlPanel.tsx:107-174](file://app/components/@settings/core/ControlPanel.tsx#L107-L174)
- [constants.tsx:101-122](file://app/components/@settings/core/constants.tsx#L101-L122)

## Architecture Overview
The project dashboard integrates client and server components to manage projects and their associated databases.

```mermaid
sequenceDiagram
participant UI as "Settings UI"
participant Store as "projectDb.ts"
participant Route as "api.project-db.ts"
participant Reg as "project-db-registry.ts"
UI->>Store : refreshProjectDbStatus(workspaceId)
Store->>Route : GET /api/project-db?workspaceId=...
Route->>Reg : findByProject(ownerKey, workspaceId)
Reg-->>Route : ProjectDatabaseInstance
Route-->>Store : { configured, vaultConfigured, database }
Store-->>UI : Update store with database summary
UI->>Store : provisionProjectDb(workspaceId)
Store->>Route : POST /api/project-db { action : "provision" }
Route->>Reg : Provision flow
Route-->>Store : { ok, database }
Store-->>UI : Persist new database summary
```

**Diagram sources**
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)
- [projectDb.ts:75-99](file://app/lib/stores/projectDb.ts#L75-L99)
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)
- [api.project-db.ts:160-174](file://app/routes/api.project-db.ts#L160-L174)
- [project-db-registry.ts:303-335](file://app/lib/.server/runtime/project-db-registry.ts#L303-L335)

## Detailed Component Analysis

### Project Listing and Selection
- The projects loader returns an array of projects for the authenticated user when the database is configured; otherwise it returns an empty list.
- Actions support:
  - Create: validates name, optional slug/description, and active chat id
  - Update: validates project id and fields to patch
  - Delete: accepts id via query or body

```mermaid
flowchart TD
Start(["Projects API Entry"]) --> CheckDB["Check if database configured"]
CheckDB --> |No| EmptyList["Return { projects: [] }"]
CheckDB --> |Yes| Auth["Require authenticated user"]
Auth --> List["listUserProjects(userId)"]
List --> Return["Return { projects }"]
```

**Diagram sources**
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)

**Section sources**
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)
- [api.projects.ts:40-118](file://app/routes/api.projects.ts#L40-L118)

### Project Database Dashboard
- Loader returns a public projection of the caller’s project database instance, including configuration flags and a masked DSN.
- Actions include:
  - Provision: reserves infrastructure quota and provisions a new instance
  - Sync-env: writes runtime token and env into the workspace after provisioning
  - Suspend/Resume: toggles instance availability
  - Deprovision: destroys the instance
  - Events: lists lifecycle events for the instance
  - Quota: returns quota and usage metrics

```mermaid
flowchart TD
DBStart(["Project DB Action"]) --> Validate["Validate action schema"]
Validate --> |Invalid| Err400["Return 400 error"]
Validate --> |Valid| Op{"Action?"}
Op --> |deprovision| Destroy["destroyProjectDatabase()"]
Op --> |suspend| Suspend["suspendProjectDatabase()"]
Op --> |resume| Resume["resumeProjectDatabase()"]
Op --> |quota| Quota["countOwnedInstances + instance.quota"]
Op --> |events| Events["listEvents(instance.id)"]
Op --> |provision| Reserve["reserveInfrastructureQuota()"]
Reserve --> Provision["provisionProjectDatabase()"]
Provision --> SyncEnv{"action == 'sync-env'?"}
SyncEnv --> |Yes| Sync["syncDatabaseEnvToWorkspace()"]
SyncEnv --> |No| Done["Return { ok, database }"]
Sync --> Done
Destroy --> Done
Suspend --> Done
Resume --> Done
Quota --> Done
Events --> Done
```

**Diagram sources**
- [api.project-db.ts:82-197](file://app/routes/api.project-db.ts#L82-L197)

**Section sources**
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)
- [api.project-db.ts:82-197](file://app/routes/api.project-db.ts#L82-L197)

### Client Store for Project Database
- refreshProjectDbStatus:
  - Fetches the current instance summary from the server
  - Updates store with configured flag, loading state, and database summary
- provisionProjectDb:
  - Provisions a new instance and updates store
- syncProjectDbEnv:
  - Syncs environment variables into the workspace
- deprovisionProjectDb:
  - Destroys the instance and clears store state

```mermaid
sequenceDiagram
participant UI as "Settings UI"
participant Store as "projectDb.ts"
participant Route as "api.project-db.ts"
UI->>Store : refreshProjectDbStatus(wsId)
Store->>Route : GET /api/project-db?workspaceId=wsId
Route-->>Store : { configured, database }
Store-->>UI : Update store
UI->>Store : provisionProjectDb(wsId)
Store->>Route : POST /api/project-db { action : "provision" }
Route-->>Store : { ok, database }
Store-->>UI : Persist database summary
```

**Diagram sources**
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)
- [projectDb.ts:75-99](file://app/lib/stores/projectDb.ts#L75-L99)
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)

**Section sources**
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)
- [projectDb.ts:75-148](file://app/lib/stores/projectDb.ts#L75-L148)

### Settings Control Panel and Tabs
- ControlPanel maps tab IDs to components and manages initial tab selection and reset behavior.
- Default tab configuration includes project-db among other tabs, with visibility toggles.

```mermaid
classDiagram
class ControlPanel {
+getTabComponent(tabId)
+handleClose()
+setActiveTab(tabId)
}
class Constants {
+DEFAULT_TAB_CONFIG
}
ControlPanel --> Constants : "uses default tab config"
```

**Diagram sources**
- [ControlPanel.tsx:107-174](file://app/components/@settings/core/ControlPanel.tsx#L107-L174)
- [constants.tsx:101-122](file://app/components/@settings/core/constants.tsx#L101-L122)

**Section sources**
- [ControlPanel.tsx:107-174](file://app/components/@settings/core/ControlPanel.tsx#L107-L174)
- [constants.tsx:101-122](file://app/components/@settings/core/constants.tsx#L101-L122)

## Dependency Analysis
- Client dependencies:
  - projectDb.ts depends on api.project-db.ts for all project database operations
- Server dependencies:
  - api.project-db.ts depends on project-db-registry.ts for owner-scoped access and event listing
  - api.projects.ts depends on persistence layer for user project CRUD

```mermaid
graph LR
Store["projectDb.ts"] --> Route["api.project-db.ts"]
Route --> Registry["project-db-registry.ts"]
Projects["api.projects.ts"] --> Persistence["Persistence Layer"]
```

**Diagram sources**
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)
- [project-db-registry.ts:303-335](file://app/lib/.server/runtime/project-db-registry.ts#L303-L335)
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)

**Section sources**
- [projectDb.ts:28-73](file://app/lib/stores/projectDb.ts#L28-L73)
- [api.project-db.ts:43-80](file://app/routes/api.project-db.ts#L43-L80)
- [project-db-registry.ts:303-335](file://app/lib/.server/runtime/project-db-registry.ts#L303-L335)
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)

## Performance Considerations
- Minimize repeated calls by caching the project database summary in the client store until explicitly refreshed.
- Use pagination or limits for lifecycle events to avoid large payloads.
- Defer heavy operations (provision/sync) behind explicit user actions to prevent background overhead.
- Ensure validation occurs early on the server to reduce unnecessary processing.

## Troubleshooting Guide
Common issues and resolutions:
- Database not configured:
  - The projects API returns an empty list when the database is not configured. Verify environment setup before attempting project operations.
- Invalid request payload:
  - Validation errors return 400 with a message. Check required fields like project id and name.
- Quota exceeded:
  - Provisioning may fail with a specific code indicating quota constraints. Review owned instances and available quotas.
- Access denied:
  - Some operations require proper ownership resolution. Confirm workspace owner context.

**Section sources**
- [api.projects.ts:27-38](file://app/routes/api.projects.ts#L27-L38)
- [api.projects.ts:40-118](file://app/routes/api.projects.ts#L40-L118)
- [api.project-db.ts:82-197](file://app/routes/api.project-db.ts#L82-L197)

## Conclusion
The project management and dashboard features integrate a clear separation of concerns between client stores, server routes, and runtime registries. Users can list and select projects, view detailed database status and quota, and perform lifecycle actions safely through validated APIs. The settings control panel centralizes navigation and tab visibility, enabling a streamlined workflow for managing multiple projects and their configurations.