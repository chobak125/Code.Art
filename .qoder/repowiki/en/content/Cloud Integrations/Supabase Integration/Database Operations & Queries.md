# Database Operations & Queries

<cite>
**Referenced Files in This Document**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [client.ts](file://app/lib/.server/db/client.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)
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
This document explains the database operations and query execution flow for project-scoped databases. It covers REST endpoints for table operations, raw SQL execution, environment variable management, and schema inspection. The design isolates each project’s database, enforces ownership and runtime token verification, and ensures credentials never leak to clients. Parameter binding is enforced for all user-supplied values, and errors are normalized with stable error codes.

## Project Structure
The database integration consists of:
- API routes that expose a small, secure surface for querying and managing project databases.
- A server-side PostgreSQL client with connection pooling and migrations.
- Tenant isolation logic that resolves the correct instance per owner/workspace or runtime identity.
- Client store that fetches status and exposes safe summaries.

```mermaid
graph TB
subgraph "Client"
UI["Browser UI"]
Store["projectDb store"]
end
subgraph "Server Routes"
R1["/api/project-db<br/>Lifecycle & status"]
R2["/api/project-db/query<br/>Raw SQL"]
R3["/api/project-db/rest<br/>Structured table ops"]
R4["/api/project-db/tables<br/>Schema & preview"]
R5["/api/project-db/env<br/>Workspace env vars"]
end
subgraph "Runtime Services"
T["project-db-tenant<br/>Instance resolution & execution"]
C["db.client<br/>PostgreSQL pool & migrations"]
end
DB[("PostgreSQL")]
UI --> Store
Store --> R1
UI --> R2
UI --> R3
UI --> R4
UI --> R5
R1 --> T
R2 --> T
R3 --> T
R4 --> T
R5 --> T
T --> C
C --> DB
```

**Diagram sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)
- [client.ts](file://app/lib/.server/db/client.ts)

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [client.ts](file://app/lib/.server/db/client.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)

## Core Components
- Project database lifecycle and status endpoint: manages provisioning, suspension, resumption, quota, events, and public summary without exposing credentials.
- Raw SQL endpoint: executes parameterized SQL against the caller’s scoped instance with strict input validation and size limits.
- Structured REST endpoint: supports SELECT, INSERT, UPDATE, DELETE on validated tables with filters and values bound as parameters.
- Tables endpoint: lists tables and previews rows from a specific table within scope.
- Environment variables endpoint: reads and writes workspace env vars while masking managed keys such as DATABASE_URL and runtime tokens.
- PostgreSQL client: pooled connections, transaction helpers, migration orchestration, and admin bootstrap.
- Tenant execution layer: builds safe DSNs, validates identifiers, constructs parameterized queries, and enforces timeouts and state checks.

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [client.ts](file://app/lib/.server/db/client.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)

## Architecture Overview
The system uses a layered approach:
- Routes validate inputs, enforce ownership or runtime token, and delegate to tenant services.
- Tenant services resolve the correct isolated instance, build a secure DSN, and execute either raw SQL or structured operations.
- All user-controlled values are passed as bound parameters; identifiers are validated before use.
- Errors carry stable codes and appropriate HTTP statuses.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "REST Route"
participant Tenant as "Tenant Service"
participant Pool as "PG Pool"
participant DB as "PostgreSQL"
Client->>Route : POST /api/project-db/rest {table, operation, filters, values}
Route->>Route : Validate payload + auth
Route->>Tenant : Resolve scoped instance
Tenant-->>Route : Instance (status=ready)
Route->>Tenant : Execute structured operation
Tenant->>Pool : Connect with tenant DSN
Pool->>DB : Parameterized query
DB-->>Pool : Rows affected
Pool-->>Tenant : Result
Tenant-->>Route : {rows, rowCount}
Route-->>Client : {ok, rows, rowCount}
```

**Diagram sources**
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)
- [client.ts](file://app/lib/.server/db/client.ts)

## Detailed Component Analysis

### REST Endpoint: Structured Table Operations
Supports SELECT, INSERT, UPDATE, DELETE with:
- Table name validated as a safe identifier.
- Filters and values passed as bound parameters.
- Optional limit for read operations.
- Two callers allowed: signed-in owner by workspaceId/projectId, or published runtime by instance id plus runtime token.

```mermaid
flowchart TD
Start(["POST /api/project-db/rest"]) --> Auth["Resolve owner or verify runtime token"]
Auth --> Parse["Parse and validate payload"]
Parse --> Resolve["Resolve scoped instance"]
Resolve --> Ready{"Instance ready?"}
Ready -- No --> Err503["Return 503 unavailable"]
Ready -- Yes --> Build["Build parameterized statement"]
Build --> Exec["Execute via tenant pool"]
Exec --> Ok["Return { ok, rows, rowCount }"]
```

**Diagram sources**
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)

Supported operations and examples:
- SELECT: filter by column equality using filters; optional limit.
- INSERT: provide values object; returns affected row count.
- UPDATE: provide filters and values; returns affected row count.
- DELETE: provide filters; returns affected row count.

Security notes:
- Table names are validated identifiers.
- Values are always bound parameters.
- Runtime requests require x-codeart-runtime-token and are verified against stored hash.
- Owner requests must be scoped to their workspace/project.

Error handling:
- Returns stable error codes like database_unavailable, database_rest_failed.
- Status 503 when instance not ready; otherwise 400 for invalid input.

**Section sources**
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)

### Raw SQL Endpoint
Accepts a single SQL string and executes it against the caller’s scoped instance. Input is validated for length and non-empty content. Results are returned as rows and metadata.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "/api/project-db/query"
participant Tenant as "Tenant Service"
participant Pool as "PG Pool"
participant DB as "PostgreSQL"
Client->>Route : POST {workspaceId, sql}
Route->>Route : Validate sql length
Route->>Tenant : Resolve scoped instance
Tenant-->>Route : Instance
Route->>Tenant : executeInstanceSql(sql)
Tenant->>Pool : Execute with bound params
Pool->>DB : Run SQL
DB-->>Pool : Rows
Pool-->>Tenant : Result
Tenant-->>Route : {rows, rowCount}
Route-->>Client : {ok, result}
```

**Diagram sources**
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)
- [client.ts](file://app/lib/.server/db/client.ts)

Notes:
- Use this endpoint for complex queries, joins, and advanced features not covered by the structured REST API.
- Always pass parameters through your own application layer; the route expects a single SQL string, so ensure proper parameterization in your code.

Error handling:
- Returns database_query_failed or database_unavailable with appropriate status.

**Section sources**
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)

### Tables Endpoint: Schema and Preview
Lists tables and optionally previews rows from a specific table within the caller’s scope.

```mermaid
flowchart TD
Start(["GET /api/project-db/tables?workspaceId=&table=&limit="]) --> Auth["Resolve owner"]
Auth --> Resolve["Resolve scoped instance"]
Resolve --> HasTable{"table param present?"}
HasTable -- Yes --> Preview["Read limited rows"]
Preview --> ReturnPreview["Return { table, columns, rows }"]
HasTable -- No --> List["List tables"]
List --> ReturnTables["Return { tables }"]
```

**Diagram sources**
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)

Use cases:
- Discover available tables.
- Preview data for debugging or UI display.

Error handling:
- Returns database_tables_failed or database_unavailable with appropriate status.

**Section sources**
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)

### Lifecycle and Status Endpoint
Provides:
- Public summary of the current project’s database instance.
- Lifecycle actions: provision, sync-env, deprovision, suspend, resume.
- Quota and event listing.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "/api/project-db"
participant Registry as "Registry"
participant Provision as "Provisioning"
participant Env as "Env Sync"
Client->>Route : GET (status)
Route->>Registry : findByProject(owner, workspaceId)
Registry-->>Route : Instance summary
Route-->>Client : { configured, database }
Client->>Route : POST {action}
alt provision/sync
Route->>Provision : provisionProjectDatabase()
opt sync-env
Route->>Env : syncDatabaseEnvToWorkspace()
end
Route-->>Client : { ok, database }
else suspend/resume/deprovision
Route->>Provision : action()
Route-->>Client : { ok, database|null }
else quota/events
Route->>Registry : quota/events
Route-->>Client : { ok, ... }
end
```

**Diagram sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)

Security notes:
- No DSN, password, or runtime token appears in responses.
- Ownership is enforced before any action.

Error handling:
- Maps specific codes to 402, 503, 403, or 400.

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)

### Environment Variables Endpoint
Manages workspace environment variables used by the runtime to connect to the project database. Managed keys are masked and write-protected from the browser.

Key behaviors:
- Read: returns entries with sensitive flags and masked values for managed keys.
- Write: set, delete, replace; protected keys cannot be overwritten by clients.

```mermaid
flowchart TD
Start(["GET /api/project-db/env?workspaceId=&reveal="]) --> Auth["Resolve owner"]
Auth --> Read["readWorkspaceEnvVars"]
Read --> Mask["Mask managed keys"]
Mask --> Return["{ entries }"]
Start2(["POST /api/project-db/env"]) --> Auth2["Resolve owner"]
Auth2 --> Op{"Action"}
Op --> |set/delete/replace| Validate["Validate key/value(s)"]
Validate --> Protected{"Managed key?"}
Protected -- Yes --> Deny["403 managed_env_readonly"]
Protected -- No --> Write["writeWorkspaceEnvVars"]
Write --> Ok["{ ok }"]
```

**Diagram sources**
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)

Security notes:
- DATABASE_URL and CODEART_DB_PROJECT_TOKEN are always masked and read-only from the browser.
- Sensitive keys are flagged for UI purposes.

**Section sources**
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)

### PostgreSQL Client and Migrations
Responsibilities:
- Connection pooling with configurable max, idle timeout, and connection timeout.
- Transaction helper with commit/rollback semantics.
- Migration orchestration on startup, serialized with advisory locks to avoid concurrent schema changes.
- Admin bootstrap for development environments.

```mermaid
classDiagram
class PgDbBackend {
-_pool
+query(text, params) DbQueryResult
+withTransaction(fn) Promise
+close() void
}
class ClientHelpers {
+getDatabaseUrl(env) string?
+isDatabaseConfigured(env) bool
+getDbBackend(env) DbBackend
+ensureDatabaseReady(env) DbBackend
}
PgDbBackend <.. ClientHelpers : "used by"
```

**Diagram sources**
- [client.ts](file://app/lib/.server/db/client.ts)

**Section sources**
- [client.ts](file://app/lib/.server/db/client.ts)

### Client Store Integration
The client store refreshes database status and displays a safe summary. It calls the lifecycle/status endpoint and handles loading states and errors.

```mermaid
sequenceDiagram
participant UI as "UI"
participant Store as "projectDb store"
participant Route as "/api/project-db"
UI->>Store : refreshProjectDbStatus(workspaceId, reveal)
Store->>Route : GET ?workspaceId&reveal
Route-->>Store : { configured, database }
Store-->>UI : Update state
```

**Diagram sources**
- [projectDb.ts](file://app/lib/stores/projectDb.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)

**Section sources**
- [projectDb.ts](file://app/lib/stores/projectDb.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)

## Dependency Analysis
High-level dependencies:
- Routes depend on tenant services for instance resolution and execution.
- Tenant services depend on the PostgreSQL client for connection and transactions.
- Client store depends on the lifecycle/status route.

```mermaid
graph LR
Routes["API Routes"] --> Tenant["project-db-tenant"]
Tenant --> Client["db.client"]
Client --> PG[("PostgreSQL")]
Store["projectDb store"] --> Routes
```

**Diagram sources**
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)
- [client.ts](file://app/lib/.server/db/client.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)

**Section sources**
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [project-db-tenant.ts](file://app/lib/.server/runtime/project-db-tenant.ts)
- [client.ts](file://app/lib/.server/db/client.ts)
- [projectDb.ts](file://app/lib/stores/projectDb.ts)

## Performance Considerations
- Connection pooling: configure pool size and timeouts according to workload.
- Statement timeouts: tenant pools apply default statement timeouts to prevent long-running queries.
- Limits: prefer explicit LIMIT in SELECT operations to reduce payload size.
- Indexing: ensure indexes on filtered columns for large tables.
- Avoid raw SQL loops: batch updates/inserts where possible.
- Monitor quotas: use the quota endpoint to track usage and plan capacity.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 405 Method Not Allowed: Ensure correct HTTP method for each endpoint.
- 400 Bad Request: Validate payload structure and field constraints.
- 401 Unauthorized: For runtime requests, include x-codeart-runtime and x-codeart-runtime-token headers.
- 403 Forbidden: Attempting to modify managed environment keys or accessing another owner’s instance.
- 404 Not Found: Project database not provisioned or instance not found.
- 503 Service Unavailable: Instance not ready or backend unavailable.
- 500 Internal Server Error: Unexpected failures; check logs and error codes.

Operational tips:
- Use the tables endpoint to verify schema and preview data.
- Use the environment endpoint to confirm connectivity settings without exposing secrets.
- Inspect quota and events via the lifecycle endpoint to understand resource usage and history.

**Section sources**
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
- [api.project-db.rest.ts](file://app/routes/api.project-db.rest.ts)
- [api.project-db.tables.ts](file://app/routes/api.project-db.tables.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)

## Conclusion
The project database integration provides a secure, isolated, and auditable way to manage and query per-project databases. Endpoints enforce ownership, validate identifiers, bind parameters, and mask secrets. Use the structured REST API for common CRUD tasks and the raw SQL endpoint for advanced scenarios. Monitor quotas, leverage schema inspection, and follow the troubleshooting guide to maintain reliable operations.

[No sources needed since this section summarizes without analyzing specific files]