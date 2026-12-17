# Supabase User Management API

<cite>
**Referenced Files in This Document**
- [api.auth.login.ts](file://app/routes/api.auth.login.ts)
- [api.auth.register.ts](file://app/routes/api.auth.register.ts)
- [api.auth.me.ts](file://app/routes/api.auth.me.ts)
- [api.auth.logout.ts](file://app/routes/api.auth.logout.ts)
- [users.ts](file://app/lib/.server/auth/users.ts)
- [session.ts](file://app/lib/.server/auth/session.ts)
- [client.ts](file://app/lib/.server/db/client.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.query.ts](file://app/routes/api.project-db.query.ts)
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
This document provides comprehensive API documentation for user management endpoints that integrate with the application’s internal database and project database subsystems. It covers:
- User authentication (register, login, logout, current user)
- Profile and subscription retrieval
- Database connection setup and configuration checks
- Project database provisioning and raw SQL execution
- Session handling and error recovery patterns

Note: The repository enforces a product path without external Supabase SDK usage. All database operations are performed through the internal PostgreSQL client and project database runtime.

## Project Structure
The relevant API layer is organized under React Router route files in app/routes, with server-side logic in app/lib/.server. Key modules include:
- Authentication routes: api.auth.*
- Project database control surface: api.project-db.*
- Server-side utilities: auth users, session, and database client

```mermaid
graph TB
subgraph "API Routes"
A["api.auth.register.ts"]
B["api.auth.login.ts"]
C["api.auth.me.ts"]
D["api.auth.logout.ts"]
E["api.project-db.ts"]
F["api.project-db.query.ts"]
end
subgraph "Server Libraries"
G["auth/users.ts"]
H["auth/session.ts"]
I["db/client.ts"]
end
subgraph "Client Store"
J["stores/projectDb.ts"]
end
A --> G
B --> G
B --> H
C --> H
C --> G
D --> H
E --> I
F --> I
J --> E
```

**Diagram sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)
- [projectDb.ts:1-52](file://app/lib/stores/projectDb.ts#L1-L52)

**Section sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)
- [projectDb.ts:1-52](file://app/lib/stores/projectDb.ts#L1-L52)

## Core Components
- Authentication service: user registration, login, session creation, and profile/subscription retrieval
- Session management: opaque token generation, cookie handling, session lookup, and revocation
- Database client: PostgreSQL pool, migrations, environment resolution, and readiness checks
- Project database control: provisioning, lifecycle events, quota, and scoped SQL execution

Key responsibilities:
- Validate inputs using Zod schemas
- Enforce rate limits on sensitive endpoints
- Return structured JSON errors with codes and status codes
- Ensure database configuration before processing requests

**Section sources**
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)

## Architecture Overview
The system uses an internal PostgreSQL database via a pooled client. Authentication routes create and validate sessions, while project database routes manage isolated instances per workspace and execute tenant-scoped SQL.

```mermaid
sequenceDiagram
participant Client as "Client"
participant AuthReg as "api.auth.register.ts"
participant AuthLogin as "api.auth.login.ts"
participant AuthMe as "api.auth.me.ts"
participant AuthLogout as "api.auth.logout.ts"
participant Users as "auth/users.ts"
participant Session as "auth/session.ts"
participant DB as "db/client.ts"
participant PD as "api.project-db.ts"
participant PDSQL as "api.project-db.query.ts"
Client->>AuthReg : POST /api/auth/register {email,password,name}
AuthReg->>Users : registerUser(...)
Users->>DB : ensureDatabaseReady()
DB-->>Users : DbBackend
Users-->>AuthReg : PublicUser
AuthReg->>Session : createSession(userId, clientType)
Session-->>AuthReg : {token, sessionId, expiresAt}
AuthReg-->>Client : 201 + Set-Cookie + user
Client->>AuthLogin : POST /api/auth/login {email,password}
AuthLogin->>Users : authenticateUser(...)
Users->>DB : ensureDatabaseReady()
Users-->>AuthLogin : PublicUser
AuthLogin->>Session : createSession(userId, clientType)
Session-->>AuthLogin : {token, sessionId, expiresAt}
AuthLogin-->>Client : 200 + Set-Cookie + user
Client->>AuthMe : GET /api/auth/me
AuthMe->>Session : getSessionFromRequest(request)
Session->>DB : query sessions + users
DB-->>Session : row
Session-->>AuthMe : AuthSessionContext
AuthMe->>Users : getUserWithActiveSubscription(user.id)
Users->>DB : query subscriptions
DB-->>Users : subscription
AuthMe-->>Client : authenticated + user + subscription + policy
Client->>AuthLogout : POST /api/auth/logout
AuthLogout->>Session : revokeSessionFromRequest(request)
Session->>DB : DELETE sessions WHERE token_hash = $1
AuthLogout-->>Client : 200 + Clear Cookie
Client->>PD : POST /api/project-db {workspaceId, action}
PD->>DB : ensureDatabaseReady()
PD-->>Client : ok + database summary or events/quota
Client->>PDSQL : POST /api/project-db/query {workspaceId, sql}
PDSQL->>DB : ensureDatabaseReady()
PDSQL-->>Client : ok + result or error code
```

**Diagram sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)

## Detailed Component Analysis

### Authentication Endpoints
- Register
  - Method: POST
  - Path: /api/auth/register
  - Body: email, password, name, optional clientType
  - Behavior: Validates input, registers user, creates session, sets cookie, returns user and optional desktopToken
  - Errors: Validation errors (400), duplicate email (409), database unavailable (503), rate limited (429)
- Login
  - Method: POST
  - Path: /api/auth/login
  - Body: email, password, optional clientType
  - Behavior: Authenticates user, creates session, sets cookie, returns user and optional desktopToken
  - Errors: Invalid credentials (401), account disabled (403), database unavailable (503), rate limited (429)
- Me
  - Method: GET
  - Path: /api/auth/me
  - Behavior: Resolves session, returns authenticated flag, user, subscription, and platform policy
  - Errors: None; returns unauthenticated payload when no session
- Logout
  - Method: POST
  - Path: /api/auth/logout
  - Behavior: Revokes session by token hash, clears cookie

```mermaid
flowchart TD
Start([Request Entry]) --> CheckMethod{"POST?"}
CheckMethod --> |No| MethodNotAllowed["Return 405"]
CheckMethod --> |Yes| ValidateBody["Validate schema"]
ValidateBody --> Valid{"Valid?"}
Valid --> |No| BadRequest["Return 400 with message"]
Valid --> |Yes| CheckDB{"Database configured?"}
CheckDB --> |No| ServiceUnavailable["Return 503"]
CheckDB --> |Yes| RateLimit["Check rate limiter"]
RateLimit --> Allowed{"Allowed?"}
Allowed --> |No| TooManyRequests["Return 429 with Retry-After"]
Allowed --> |Yes| ProcessAuth["Authenticate/Register"]
ProcessAuth --> CreateSession["Create session"]
CreateSession --> SetCookie["Set session cookie"]
SetCookie --> Respond["Return JSON response"]
```

**Diagram sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)

**Section sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)

### Session Management
- Creation
  - Generates opaque token, hashes it, stores session record with TTL, returns token and metadata
- Lookup
  - Extracts token from request, validates against active sessions, joins users table, updates last_seen_at
- Revocation
  - Deletes session by token hash
- Cookie handling
  - Builds and clears session cookies based on request origin

```mermaid
classDiagram
class SessionManager {
+createSession(userId, clientType, env) Promise~{token, sessionId, expiresAt}~
+getSessionFromRequest(request, env) Promise~AuthSessionContext|null~
+revokeSessionFromRequest(request, env) Promise~void~
}
class DatabaseClient {
+ensureDatabaseReady(env) Promise~DbBackend~
+query(text, params) Promise~DbQueryResult~
}
SessionManager --> DatabaseClient : "uses"
```

**Diagram sources**
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)

**Section sources**
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)

### Database Connection Setup
- Environment resolution
  - Reads DATABASE_URL from environment or provided RuntimeEnv
  - Provides helpers to check if database is configured
- Pooling and transactions
  - Uses pg.Pool with configurable max connections and timeouts
  - Supports transactional execution via withTransaction
- Migrations and bootstrap
  - Runs multiple phase migrations on startup
  - Seeds bootstrap admin user if configured

```mermaid
flowchart TD
Init(["Startup"]) --> ResolveURL["Resolve DATABASE_URL"]
ResolveURL --> Configured{"Configured?"}
Configured --> |No| SkipInit["Skip initialization"]
Configured --> |Yes| GetPool["Get/create PgDbBackend"]
GetPool --> RunMigrations["Run migrations in transaction"]
RunMigrations --> SeedAdmin["Seed bootstrap admin"]
SeedAdmin --> Ready(["Database ready"])
```

**Diagram sources**
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)

**Section sources**
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)

### Project Database Control Surface
- Loader
  - Returns public view of caller’s instance or null if not provisioned
  - Reports configured and vaultConfigured flags
- Actions
  - Provision, sync-env, deprovision, suspend, resume, quota, events
  - Enforces infrastructure quota reservation before provisioning
  - Returns sanitized summaries and events without exposing secrets

```mermaid
flowchart TD
Entry([Action Request]) --> Parse["Parse body with schema"]
Parse --> Valid{"Valid?"}
Valid --> |No| BadReq["Return 400"]
Valid --> |Yes| Owner["Resolve workspace owner"]
Owner --> Op{"Operation"}
Op --> |deprovision| Destroy["Destroy instance"]
Op --> |suspend| Suspend["Suspend instance"]
Op --> |resume| Resume["Resume instance"]
Op --> |quota| Quota["Return quota info"]
Op --> |events| Events["List events"]
Op --> |provision/sync-env| Reserve["Reserve infrastructure quota"]
Reserve --> Provision["Provision instance"]
Provision --> SyncEnv{"sync-env?"}
SyncEnv --> |Yes| Sync["Sync env to workspace"]
SyncEnv --> |No| Done["Done"]
Sync --> Done
Destroy --> Done
Suspend --> Done
Resume --> Done
Quota --> Done
Events --> Done
```

**Diagram sources**
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)

**Section sources**
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)

### Project Database Raw SQL Execution
- Scoped execution
  - Resolves tenant-scoped instance within caller’s owner + project scope
  - Executes SQL safely and returns results or error codes
- Error mapping
  - Maps database_unavailable to 503, others to 400

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "api.project-db.query.ts"
participant Tenant as "resolveScopedInstance"
participant Exec as "executeInstanceSql"
participant DB as "db/client.ts"
Client->>Route : POST /api/project-db/query {workspaceId, sql}
Route->>DB : ensureDatabaseReady()
DB-->>Route : DbBackend
Route->>Tenant : resolveScopedInstance({ownerKey, projectId})
Tenant-->>Route : instance or null
alt Instance found
Route->>Exec : executeInstanceSql({instance, sql})
Exec-->>Route : result
Route-->>Client : {ok : true, result}
else No instance
Route-->>Client : {error : true, code : 'database_not_found'}
end
```

**Diagram sources**
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)

**Section sources**
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)

### Client Integration Patterns
- Project database status polling
  - Calls /api/project-db with workspaceId
  - Updates store state with configured flag, loading indicator, and database summary
- Error handling
  - Treats non-OK responses as unconfigured and resets database field
  - Handles reveal parameter to expose additional details when needed

```mermaid
flowchart TD
Start(["Refresh Status"]) --> SetLoading["Set loading=true"]
SetLoading --> Fetch["GET /api/project-db?workspaceId=...&reveal=?"]
Fetch --> Ok{"Response OK?"}
Ok --> |No| Unconfigured["Set configured=false<br/>database=null"]
Ok --> |Yes| Parse["Parse {configured,database}"]
Parse --> UpdateStore["Update store state"]
Unconfigured --> End(["Done"])
UpdateStore --> End
```

**Diagram sources**
- [projectDb.ts:1-52](file://app/lib/stores/projectDb.ts#L1-L52)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)

**Section sources**
- [projectDb.ts:1-52](file://app/lib/stores/projectDb.ts#L1-L52)

## Dependency Analysis
- Authentication routes depend on:
  - Input validation (Zod)
  - User service (registration/authentication)
  - Session service (creation/lookup/revocation)
  - Database client (readiness and queries)
  - Rate limiter (login/register)
- Project database routes depend on:
  - Workspace ownership resolution
  - Database client (migrations and queries)
  - Registry and provisioning services
  - Secret vault configuration checks

```mermaid
graph LR
AuthReg["api.auth.register.ts"] --> Users["auth/users.ts"]
AuthReg --> Session["auth/session.ts"]
AuthReg --> DB["db/client.ts"]
AuthLogin["api.auth.login.ts"] --> Users
AuthLogin --> Session
AuthLogin --> DB
AuthMe["api.auth.me.ts"] --> Session
AuthMe --> Users
AuthLogout["api.auth.logout.ts"] --> Session
PD["api.project-db.ts"] --> DB
PDSQL["api.project-db.query.ts"] --> DB
```

**Diagram sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)

**Section sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [session.ts:96-218](file://app/lib/.server/auth/session.ts#L96-L218)
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)

## Performance Considerations
- Database pooling
  - Configure PG_POOL_MAX to match expected concurrency
  - Use idleTimeoutMillis and connectionTimeoutMillis appropriately
- Migration serialization
  - Advisory lock ensures safe concurrent migration runs
- Rate limiting
  - Protects login and register endpoints from abuse
- Query scoping
  - Tenant-scoped SQL prevents cross-project leakage and reduces overhead

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Database not configured
  - Ensure DATABASE_URL is set and valid
  - Verify migrations run successfully on startup
- Authentication failures
  - Check email/password format and account status
  - Inspect rate limit headers (Retry-After) on 429 responses
- Session not resolved
  - Confirm Set-Cookie presence and correct domain/path
  - Validate token hash lookup and expiration
- Project database errors
  - Provision first before querying
  - Handle 503 for database_unavailable and retry with backoff
  - Map specific error codes (e.g., database_not_found) to UI states

**Section sources**
- [client.ts:1-226](file://app/lib/.server/db/client.ts#L1-L226)
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.project-db.ts:1-197](file://app/routes/api.project-db.ts#L1-L197)
- [api.project-db.query.ts:1-71](file://app/routes/api.project-db.query.ts#L1-L71)

## Conclusion
The API provides robust user management and project database capabilities backed by an internal PostgreSQL client. Authentication flows use secure opaque tokens and hashed sessions, while project database operations enforce tenant isolation and quota controls. Clients should handle structured error responses, respect rate limits, and implement retries for transient failures.

[No sources needed since this section summarizes without analyzing specific files]