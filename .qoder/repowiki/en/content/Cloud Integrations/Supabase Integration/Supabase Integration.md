# Supabase Integration

<cite>
**Referenced Files in This Document**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)
- [phase6-supabase-removal.spec.ts](file://tests/unit/phase6-supabase-removal.spec.ts)
- [phase6-project-database.spec.ts](file://app/lib/common/prompts/phase6-project-database.spec.ts)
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
This document explains how the application integrates with a managed project database and how it migrated away from direct Supabase usage. The current product path uses an internal, server-managed project database with per-workspace isolation, controlled provisioning, environment masking, migration execution, and strict error handling. Legacy Supabase metadata is detected and sanitized during migration so that credentials are never exposed to clients or models.

The documentation covers:
- Database connection setup through server-side provisioning and environment management
- Authentication scoping for workspace ownership
- Real-time data synchronization via event listing and client polling patterns
- Client initialization and table management endpoints
- Query execution against isolated tenant databases
- Schema migration processes and rollback support
- Security policies including credential masking and fail-closed behavior
- Backup strategies, performance optimization, and monitoring approaches
- Common operations, real-time subscriptions, and error handling patterns
- Integration guidance for AI-assisted database queries and schema generation

## Project Structure
The integration spans React Router API routes, server-side runtime services, persistence utilities, and a small client store. The key files are:
- API routes for provisioning, querying, table inspection, environment management, legacy migration, and migrations
- Server runtime modules for provisioning, registry, and tenant scoping
- Persistence helpers for legacy metadata migration
- A client store for UI-driven provisioning and status loading

```mermaid
graph TB
subgraph "Client"
Store["projectDb.ts"]
end
subgraph "API Routes"
R1["api.project-db.ts"]
R2["api.project-db.query.ts"]
R3["api.project-db.tables.ts"]
R4["api.project-db.env.ts"]
R5["api.project-db.migrate-legacy.ts"]
R6["api.project-db.migrations.ts"]
end
subgraph "Server Runtime"
P1["project-db-provisioning.ts"]
P2["project-db-registry.ts"]
end
subgraph "Persistence"
M1["legacy-database-migration.ts"]
end
Store --> R1
Store --> R2
Store --> R3
Store --> R4
Store --> R5
Store --> R6
R1 --> P1
R1 --> P2
R2 --> P2
R3 --> P2
R4 --> P1
R5 --> M1
R6 --> P1
```

**Diagram sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)

## Core Components
- Provisioning and lifecycle control: create, suspend, resume, deprovision, quota checks, and events
- Tenant-scoped SQL execution: validated input, owner + project scoping, and fail-closed responses
- Table discovery and row preview: safe read-only access to schema and limited rows
- Environment management: masked reading and server-controlled updates for managed keys
- Legacy migration: detection and sanitization of retired Supabase metadata
- Migration service: list, run, and rollback project migrations with status mapping

Key responsibilities:
- Enforce workspace ownership before any operation
- Never expose DSNs, passwords, tokens, or external endpoints
- Map error codes to HTTP status codes consistently
- Provide public views without sensitive fields

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)

## Architecture Overview
The system follows a layered architecture:
- Client layer: a small store triggers actions and displays public state
- API layer: typed request validation, ownership resolution, and response shaping
- Runtime layer: provisioning, registry, tenant scoping, and migration orchestration
- Persistence layer: legacy metadata migration and internal DB access

```mermaid
sequenceDiagram
participant UI as "Client Store"
participant API as "API Route"
participant RT as "Runtime Service"
participant REG as "Registry"
participant TEN as "Tenant Executor"
UI->>API : "POST /api/project-db {action}"
API->>API : "Validate body and resolve owner"
API->>RT : "Provision / Suspend / Resume / Sync"
RT->>REG : "Find or insert instance"
REG-->>RT : "Instance summary"
RT-->>API : "Public view"
API-->>UI : "{ok, database}"
UI->>API : "POST /api/project-db/query {sql}"
API->>TEN : "Resolve scoped instance and execute SQL"
TEN-->>API : "Result or error code"
API-->>UI : "{ok, result} or {error, code, message}"
```

**Diagram sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)

## Detailed Component Analysis

### Provisioning and Lifecycle Control
- Purpose: Create, suspend, resume, deprovision, and inspect quotas/events for a project’s isolated database
- Security: Owner scoping, infrastructure quota reservation, and public view projection
- Error handling: Maps specific codes like quota exceeded, unavailable, denied, and not found to appropriate HTTP statuses

```mermaid
flowchart TD
Start(["Request Received"]) --> Validate["Validate action and workspaceId"]
Validate --> Auth["Resolve workspace owner"]
Auth --> CheckConfig{"Database and vault configured?"}
CheckConfig --> |No| ReturnConfig["Return configured=false"]
CheckConfig --> |Yes| Action{"Action type"}
Action --> |provision| Reserve["Reserve infrastructure quota"]
Reserve --> Provision["Provision project database"]
Provision --> SyncEnv{"sync-env requested?"}
SyncEnv --> |Yes| Sync["Sync env to workspace"]
SyncEnv --> |No| PublicView["Build public view"]
Sync --> PublicView
Action --> |suspend| Suspend["Suspend instance"]
Action --> |resume| Resume["Resume instance"]
Action --> |deprovision| Destroy["Destroy instance"]
Action --> |quota| Quota["Read quota and owned count"]
Action --> |events| Events["List events"]
PublicView --> End(["Response"])
Suspend --> End
Resume --> End
Destroy --> End
Quota --> End
Events --> End
ReturnConfig --> End
```

**Diagram sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)

### Raw SQL Execution Against Tenant Database
- Purpose: Execute validated SQL against the caller’s own project database
- Security: Owner + project scoping, input size limits, and fail-closed on missing instances
- Error handling: Returns structured errors with mapped HTTP status codes

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "Query Route"
participant Tenant as "Tenant Executor"
Client->>Route : "POST /api/project-db/query {workspaceId, sql}"
Route->>Route : "Validate payload"
Route->>Tenant : "Resolve scoped instance"
Tenant-->>Route : "Instance or null"
alt Instance exists
Route->>Tenant : "Execute SQL"
Tenant-->>Route : "Result"
Route-->>Client : "{ok, result}"
else Instance missing
Route-->>Client : "{error, code='database_not_found'}"
end
```

**Diagram sources**
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)

**Section sources**
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)

### Table Discovery and Row Preview
- Purpose: List tables and preview rows within the caller’s project database
- Security: Read-only, scoped to owner + project, limit controls
- Error handling: Structured errors with mapped HTTP status codes

```mermaid
flowchart TD
Start(["GET /api/project-db/tables"]) --> Parse["Parse workspaceId, table, limit"]
Parse --> Resolve["Resolve scoped instance"]
Resolve --> Exists{"Instance exists?"}
Exists --> |No| NotFound["Return 404 with code"]
Exists --> |Yes| HasTable{"table provided?"}
HasTable --> |Yes| Rows["Read limited rows"]
HasTable --> |No| List["List tables"]
Rows --> Response["Return table preview"]
List --> Response
NotFound --> End(["Exit"])
Response --> End
```

**Diagram sources**
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)

**Section sources**
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)

### Environment Management and Credential Masking
- Purpose: Read and update workspace environment variables while protecting managed keys
- Security: Managed keys (e.g., DATABASE_URL, CODEART_DB_PROJECT_TOKEN) are always masked and server-only writable
- Validation: Key naming rules, value length limits, and action-specific constraints

```mermaid
flowchart TD
Start(["GET /api/project-db/env"]) --> Load["Read workspace env vars"]
Load --> Mask["Mask managed and sensitive values"]
Mask --> Response["Return entries with flags"]
Start2(["POST /api/project-db/env"]) --> Validate["Validate action, key/value(s)"]
Validate --> Protected{"Managed key write?"}
Protected --> |Yes| Deny["Return 403 readonly"]
Protected --> |No| Update["Write updated env"]
Update --> Success["Return ok"]
```

**Diagram sources**
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)

**Section sources**
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)

### Legacy Supabase Metadata Migration
- Purpose: Detect and sanitize retired Supabase metadata in chat records
- Security: Owner-scoped reads, removal of external markers and credential fields, no secrets returned
- Output: Non-sensitive identifiers plus dropped field list

```mermaid
flowchart TD
Start(["POST /api/project-db/migrate-legacy"]) --> CheckDB{"Database configured?"}
CheckDB --> |No| Unavailable["Return 503"]
CheckDB --> |Yes| ReadChat["Read chat metadata (owner-scoped)"]
ReadChat --> HasLegacy{"Has external markers?"}
HasLegacy --> |No| NotMigrated["Return not migrated"]
HasLegacy --> |Yes| Sanitize["Drop external markers and credentials"]
Sanitize --> WriteBack["Update chat metadata"]
WriteBack --> Result["Return migrated info"]
```

**Diagram sources**
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)

**Section sources**
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)

### Project Migration Service
- Purpose: List, run, and rollback project migrations with robust error mapping
- Security: Scoped to owner + project; never exposes credentials
- Status mapping: Translates codes such as unavailable, denied, not found, destroyed into HTTP statuses

```mermaid
flowchart TD
Start(["GET /api/project-db/migrations"]) --> ListFiles["List migration files"]
ListFiles --> Response["Return files"]
Start2(["POST /api/project-db/migrations?operation=run|rollback|list"]) --> Validate["Validate workspaceId"]
Validate --> Op{"Operation"}
Op --> |list| ListApplied["List applied migrations"]
Op --> |run| Run["Run migrations"]
Op --> |rollback| Rollback["Rollback migrations"]
Run --> Status["Map status to HTTP code"]
Rollback --> Status
ListApplied --> Status
Status --> Response2["Return result"]
```

**Diagram sources**
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)

**Section sources**
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)

### Client Initialization and Store Usage
- Purpose: Load configuration status, provision databases, and surface public summaries to the UI
- Behavior: Calls API routes with minimal payloads and updates local store state

```mermaid
sequenceDiagram
participant UI as "UI Components"
participant Store as "projectDb.ts"
participant API as "API Routes"
UI->>Store : "Load project db status"
Store->>API : "GET /api/project-db?workspaceId"
API-->>Store : "{configured, database}"
Store-->>UI : "State update"
UI->>Store : "Provision project db"
Store->>API : "POST /api/project-db {action : 'provision'}"
API-->>Store : "{ok, database}"
Store-->>UI : "State update with public view"
```

**Diagram sources**
- [projectDb.ts](file://app/lib/stores/projectDb.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)

**Section sources**
- [projectDb.ts](file://app/lib/stores/projectDb.ts)

## Dependency Analysis
- API routes depend on:
  - Workspace ownership resolution
  - Database readiness checks
  - Runtime provisioning and registry services
  - Tenant executor for scoped SQL
- Runtime services depend on:
  - Secret vault configuration
  - Admin pool and derived names for isolation
  - Registry for instance tracking and quotas
- Persistence utilities depend on:
  - Internal DB executor
  - Owner-scoped queries for legacy metadata

```mermaid
graph LR
R1["api.project-db.ts"] --> P1["project-db-provisioning.ts"]
R1 --> P2["project-db-registry.ts"]
R2["api.project-db.query.ts"] --> P2
R3["api.project-db.tables.ts"] --> P2
R4["api.project-db.env.ts"] --> P1
R5["api.project-db.migrate-legacy.ts"] --> M1["legacy-database-migration.ts"]
R6["api.project-db.migrations.ts"] --> P1
```

**Diagram sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [project-db-registry.ts](file://app/lib/.server/runtime/project-db-registry.ts)
- [legacy-database-migration.ts](file://app/lib/.server/persistence/legacy-database-migration.ts)

## Performance Considerations
- Input validation and size limits reduce parsing overhead and protect memory
- Owner scoping and instance resolution avoid cross-tenant lookups
- Limited row previews prevent large result sets from bloating responses
- Quota checks and reserved infrastructure budget prevent unbounded provisioning
- Event listing supports polling-based real-time updates without long-lived connections

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Database not configured: Ensure server-side database and secret vault are configured before provisioning
- Quota exceeded: Review infrastructure quota and owned instance counts; free resources or increase budget
- Access denied: Verify workspace ownership and permissions
- Database unavailable: Retry after transient failures; check admin pool connectivity
- Migration failed: Inspect migration logs and status; use rollback if necessary
- Legacy metadata not migrated: Confirm owner-scoped read and presence of external markers

Error code mapping highlights:
- 400: Invalid requests or general failures
- 403: Access denied or protected key writes
- 404: Instance not found
- 410: Instance destroyed
- 503: Database unavailable

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.migrate-legacy.ts](file://app/routes/api.project-db.migrate-legacy.ts)
- [api.project-db.migrations.ts](file://app/routes/api.project-db.migrations.ts)

## Conclusion
The application has transitioned from direct Supabase integration to a secure, server-managed project database model. It enforces strict ownership scoping, masks sensitive environment variables, validates inputs, maps errors consistently, and provides migration tooling. Legacy Supabase metadata is detected and sanitized without exposing credentials. For real-time updates, clients can poll events and table previews. For AI-assisted workflows, provide prompts that reference the internal project database contract and avoid fabricating credentials or external endpoints.

[No sources needed since this section summarizes without analyzing specific files]