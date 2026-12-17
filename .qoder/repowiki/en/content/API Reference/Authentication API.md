# Authentication API

<cite>
**Referenced Files in This Document**
- [api.auth.login.ts](file://app/routes/api.auth.login.ts)
- [api.auth.logout.ts](file://app/routes/api.auth.logout.ts)
- [api.auth.me.ts](file://app/routes/api.auth.me.ts)
- [api.auth.register.ts](file://app/routes/api.auth.register.ts)
- [api.auth.desktop-token.ts](file://app/routes/api.auth.desktop-token.ts)
- [session.ts](file://app/lib/.server/auth/session.ts)
- [users.ts](file://app/lib/.server/auth/users.ts)
- [password.ts](file://app/lib/.server/auth/password.ts)
- [rate-limiter.ts](file://app/lib/.server/security/rate-limiter.ts)
- [types.ts](file://app/lib/.server/db/types.ts)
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
This document provides detailed API documentation for the authentication endpoints used by CodeArt. It covers login, logout, user info, registration, and desktop token issuance. It explains request/response schemas, session management, token handling, error responses, and security considerations. Client implementation examples illustrate how to manage authentication state, handle tokens, and deal with errors.

## Project Structure
Authentication is implemented as React Router server routes under app/routes. Each endpoint has a dedicated file that validates input, enforces rate limits, interacts with the database via shared auth utilities, and returns JSON responses. Session handling and user operations are centralized in shared server modules.

```mermaid
graph TB
subgraph "Routes"
A["/api/auth/login<br/>POST"]
B["/api/auth/register<br/>POST"]
C["/api/auth/me<br/>GET"]
D["/api/auth/logout<br/>POST"]
E["/api/auth/desktop-token<br/>POST"]
end
subgraph "Auth Services"
S["Session Utilities<br/>createSession, getSessionFromRequest,<br/>revokeSessionFromRequest"]
U["User Utilities<br/>registerUser, authenticateUser,<br/>getUserWithActiveSubscription,<br/>getActiveUserEntitlements"]
P["Password & Tokens<br/>hashPassword, verifyPassword,<br/>generateOpaqueToken, hashSessionToken"]
end
subgraph "Security"
R["Rate Limiter<br/>phase2RateLimiter,<br/>AUTH_RATE_LIMITS"]
end
subgraph "Database"
DB["PostgreSQL Tables<br/>users, sessions,<br/>subscriptions, plans,<br/>user_entitlements"]
end
A --> R
B --> R
E --> R
A --> U
B --> U
E --> U
A --> S
B --> S
E --> S
S --> DB
U --> DB
P --> S
```

**Diagram sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)
- [session.ts:1-219](file://app/lib/.server/auth/session.ts#L1-L219)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [password.ts:1-69](file://app/lib/.server/auth/password.ts#L1-L69)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)

## Core Components
- Login: Validates credentials, creates a session, sets a secure cookie, optionally returns a desktop token when clientType is desktop.
- Register: Validates inputs, creates a user, assigns initial credits and starter plan, creates a session, sets a secure cookie, optionally returns a desktop token.
- Me: Returns authenticated status, user details, subscription info, and platform policy based on entitlements.
- Logout: Revokes the current session and clears the session cookie.
- Desktop Token: Issues a desktop bearer token either from an existing web session or by authenticating with email/password.

Key behaviors:
- Input validation uses Zod schemas.
- Rate limiting is enforced per IP/client key.
- Sessions are stored in the database with hashed opaque tokens; cookies are HttpOnly and SameSite=Lax, Secure when HTTPS.
- Passwords are hashed using scrypt; session tokens are hashed with SHA-256 using a secret.

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)
- [session.ts:1-219](file://app/lib/.server/auth/session.ts#L1-L219)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [password.ts:1-69](file://app/lib/.server/auth/password.ts#L1-L69)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

## Architecture Overview
The authentication flow relies on:
- Request validation and rate limiting at the route layer.
- User operations (registration, authentication) interacting with the database.
- Session creation and retrieval using hashed opaque tokens stored in the sessions table.
- Cookie-based session persistence for web clients and optional Bearer token usage for desktop clients.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "Auth Route"
participant Limiter as "Rate Limiter"
participant Users as "Users Service"
participant Session as "Session Service"
participant DB as "Database"
Note over Client,Route : Login Flow
Client->>Route : POST /api/auth/login {email,password,clientType}
Route->>Limiter : check(login : clientKey)
Limiter-->>Route : allowed?
alt Allowed
Route->>Users : authenticateUser(email,password)
Users->>DB : SELECT users WHERE email
DB-->>Users : user row
Users-->>Route : PublicUser
Route->>Session : createSession(userId, clientType)
Session->>DB : INSERT sessions (token_hash,user_id,expires_at)
DB-->>Session : ok
Session-->>Route : {token,sessionId,expiresAt}
Route-->>Client : 200 JSON {user,subscription[,desktopToken]}, Set-Cookie
else Rate Limited
Route-->>Client : 429 JSON {error,message}, Retry-After
end
```

**Diagram sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [session.ts:96-158](file://app/lib/.server/auth/session.ts#L96-L158)
- [users.ts:120-145](file://app/lib/.server/auth/users.ts#L120-L145)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

## Detailed Component Analysis

### Login Endpoint
- Method: POST
- Path: /api/auth/login
- Purpose: Authenticate a user and establish a session. Optionally return a desktop token if clientType is desktop.
- Request body schema:
  - email: string (valid email)
  - password: string (min 1)
  - clientType: enum('web','desktop'), default 'web'
- Response:
  - 200 OK: { user: PublicUser, subscription: Subscription|null, desktopToken?: string }
  - 400 Bad Request: { error: true, message: string }
  - 405 Method Not Allowed: { error: true, message: string }
  - 429 Too Many Requests: { error: true, message: string }, headers: Retry-After
  - 503 Service Unavailable: { error: true, message: string } (database not configured)
  - 500 Internal Server Error: { error: true, message: string }
- Security:
  - Rate limited per client key.
  - Sets HttpOnly, SameSite=Lax, Secure (when HTTPS) cookie named codeart_session.
  - For desktop clients, includes desktopToken in response.

```mermaid
flowchart TD
Start(["POST /api/auth/login"]) --> CheckMethod{"Method == POST?"}
CheckMethod --> |No| Return405["Return 405 JSON"]
CheckMethod --> |Yes| CheckDB{"Database configured?"}
CheckDB --> |No| Return503["Return 503 JSON"]
CheckDB --> |Yes| RateCheck["Rate limit check"]
RateCheck --> Allowed{"Allowed?"}
Allowed --> |No| Return429["Return 429 JSON + Retry-After"]
Allowed --> |Yes| Validate["Validate body (Zod)"]
Validate --> Valid{"Valid?"}
Valid --> |No| Return400["Return 400 JSON"]
Valid --> |Yes| Auth["authenticateUser(email,password)"]
Auth --> CreateSession["createSession(userId,clientType)"]
CreateSession --> BuildCookie["buildSessionCookieHeader(token,request)"]
BuildCookie --> Respond["Return 200 JSON {user,subscription[,desktopToken]} + Set-Cookie"]
```

**Diagram sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [session.ts:69-90](file://app/lib/.server/auth/session.ts#L69-L90)
- [users.ts:120-145](file://app/lib/.server/auth/users.ts#L120-L145)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)

### Registration Endpoint
- Method: POST
- Path: /api/auth/register
- Purpose: Create a new user account, assign initial credits and starter plan, establish a session.
- Request body schema:
  - email: string (valid email)
  - password: string (min 6, max 128)
  - name: string (min 2, max 80)
  - clientType: enum('web','desktop'), default 'web'
- Response:
  - 201 Created: { user: PublicUser[, desktopToken?: string] }
  - 400 Bad Request: { error: true, message: string }
  - 405 Method Not Allowed: { error: true, message: string }
  - 429 Too Many Requests: { error: true, message: string }, headers: Retry-After
  - 503 Service Unavailable: { error: true, message: string } (database not configured)
  - 500 Internal Server Error: { error: true, message: string }
- Security:
  - Rate limited per client key.
  - Sets HttpOnly, SameSite=Lax, Secure (when HTTPS) cookie.
  - For desktop clients, includes desktopToken in response.

```mermaid
flowchart TD
Start(["POST /api/auth/register"]) --> CheckMethod{"Method == POST?"}
CheckMethod --> |No| Return405["Return 405 JSON"]
CheckMethod --> |Yes| CheckDB{"Database configured?"}
CheckDB --> |No| Return503["Return 503 JSON"]
CheckDB --> |Yes| RateCheck["Rate limit check"]
RateCheck --> Allowed{"Allowed?"}
Allowed --> |No| Return429["Return 429 JSON + Retry-After"]
Allowed --> |Yes| Validate["Validate body (Zod)"]
Validate --> Valid{"Valid?"}
Valid --> |No| Return400["Return 400 JSON"]
Valid --> |Yes| Register["registerUser(email,password,name)"]
Register --> CreateSession["createSession(userId,clientType)"]
CreateSession --> BuildCookie["buildSessionCookieHeader(token,request)"]
BuildCookie --> Respond["Return 201 JSON {user[,desktopToken]} + Set-Cookie"]
```

**Diagram sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [session.ts:69-90](file://app/lib/.server/auth/session.ts#L69-L90)
- [users.ts:30-118](file://app/lib/.server/auth/users.ts#L30-L118)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

**Section sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)

### User Info Endpoint
- Method: GET
- Path: /api/auth/me
- Purpose: Retrieve authenticated user information, subscription details, and platform policy.
- Authentication:
  - Requires a valid session via cookie or Authorization: Bearer <token>.
- Response:
  - 200 OK:
    - If unauthenticated: { authenticated: false, user: null, subscription: null, policy: object }
    - If authenticated: { authenticated: true, user: PublicUser, subscription: Subscription|null, policy: object }
- Security:
  - Uses getSessionFromRequest to extract and validate session.
  - Policy resolution considers active subscription and user entitlements.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "/api/auth/me"
participant Session as "getSessionFromRequest"
participant Users as "getUserWithActiveSubscription"
participant Ent as "getActiveUserEntitlements"
participant Policy as "resolvePlatformPolicy"
Client->>Route : GET /api/auth/me
Route->>Session : getSessionFromRequest(request)
alt No session
Session-->>Route : null
Route->>Policy : resolvePlatformPolicy(null, request, env)
Policy-->>Route : policy
Route-->>Client : 200 {authenticated : false,user : null,subscription : null,policy}
else Session found
Session-->>Route : {user,...}
Route->>Users : getUserWithActiveSubscription(user.id)
Users-->>Route : {user,subscription}
Route->>Ent : getActiveUserEntitlements(user.id)
Ent-->>Route : {personalApi,codex}
Route->>Policy : resolvePlatformPolicy(session, request, env, flags)
Policy-->>Route : policy
Route-->>Client : 200 {authenticated : true,user,subscription,policy}
end
```

**Diagram sources**
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [session.ts:117-158](file://app/lib/.server/auth/session.ts#L117-L158)
- [users.ts:147-214](file://app/lib/.server/auth/users.ts#L147-L214)

**Section sources**
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)

### Logout Endpoint
- Method: POST
- Path: /api/auth/logout
- Purpose: Revoke the current session and clear the session cookie.
- Authentication:
  - Requires a valid session via cookie or Authorization: Bearer <token>.
- Response:
  - 200 OK: { ok: true }
  - 405 Method Not Allowed: { error: true, message: string }
- Security:
  - Deletes the session record by token hash.
  - Clears the cookie by setting Max-Age=0.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "/api/auth/logout"
participant Session as "revokeSessionFromRequest"
Client->>Route : POST /api/auth/logout
Route->>Session : revokeSessionFromRequest(request)
Session-->>Route : void
Route-->>Client : 200 {ok : true} + Set-Cookie (clear)
```

**Diagram sources**
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [session.ts:160-176](file://app/lib/.server/auth/session.ts#L160-L176)

**Section sources**
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)

### Desktop Token Endpoint
- Method: POST
- Path: /api/auth/desktop-token
- Purpose: Issue a desktop bearer token either from an existing web session or by authenticating with email/password.
- Authentication:
  - Can use an existing web session cookie or provide email/password in the request body.
- Request body schema (if no existing session):
  - email: string
  - password: string
- Response:
  - 200 OK: { token: string, expiresAt: ISO string, user: PublicUser }
  - 401 Unauthorized: { error: true, message: string } (missing credentials when no session)
  - 405 Method Not Allowed: { error: true, message: string }
  - 429 Too Many Requests: { error: true, message: string }, headers: Retry-After
  - 503 Service Unavailable: { error: true, message: string } (database not configured)
  - 500 Internal Server Error: { error: true, message: string }
- Security:
  - Rate limited per client key.
  - Creates a desktop session and returns a token intended for Bearer authorization.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "/api/auth/desktop-token"
participant Session as "getSessionFromRequest"
participant Users as "authenticateUser"
participant Sess as "createSession"
Client->>Route : POST /api/auth/desktop-token
Route->>Session : getSessionFromRequest(request)
alt Existing session
Session-->>Route : {user,...}
Route->>Sess : createSession(user.id,'desktop')
Sess-->>Route : {token,expiresAt}
Route-->>Client : 200 {token,expiresAt,user}
else No session
Route->>Route : readJsonBody({email,password})
alt Missing credentials
Route-->>Client : 401 {error,message}
else Credentials present
Route->>Users : authenticateUser(email,password)
Users-->>Route : PublicUser
Route->>Sess : createSession(user.id,'desktop')
Sess-->>Route : {token,expiresAt}
Route-->>Client : 200 {token,expiresAt,user}
end
end
```

**Diagram sources**
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)
- [session.ts:117-158](file://app/lib/.server/auth/session.ts#L117-L158)
- [users.ts:120-145](file://app/lib/.server/auth/users.ts#L120-L145)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

**Section sources**
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)

## Dependency Analysis
- Routes depend on:
  - Validation via Zod schemas.
  - Rate limiter for login, register, and desktop-token.
  - Users service for registration and authentication.
  - Session service for creating, retrieving, and revoking sessions.
  - Database for persisting users, sessions, subscriptions, and entitlements.
- Session service depends on:
  - Password utilities for hashing session tokens.
  - Database client for querying and inserting sessions.
- Users service depends on:
  - Password utilities for hashing and verifying passwords.
  - Database client for user and subscription queries.

```mermaid
graph LR
Login["/api/auth/login"] --> Limiter["Rate Limiter"]
Register["/api/auth/register"] --> Limiter
Desktop["/api/auth/desktop-token"] --> Limiter
Login --> Users["Users Service"]
Register --> Users
Desktop --> Users
Login --> Session["Session Service"]
Register --> Session
Desktop --> Session
Session --> DB["Database"]
Users --> DB
```

**Diagram sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)
- [session.ts:1-219](file://app/lib/.server/auth/session.ts#L1-L219)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)
- [session.ts:1-219](file://app/lib/.server/auth/session.ts#L1-L219)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)
- [rate-limiter.ts:77-100](file://app/lib/.server/security/rate-limiter.ts#L77-L100)

## Performance Considerations
- Rate limiting prevents abuse and protects backend resources.
- Session lookup uses indexed columns (token_hash, expires_at, user_id).
- Password hashing uses scrypt with configurable cost parameters; ensure appropriate N, r, p values for your environment.
- Avoid excessive retries on 429 responses; honor Retry-After headers.
- Use Bearer tokens for desktop clients to avoid cookie overhead and simplify cross-origin scenarios.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- 400 Bad Request: Invalid input fields. Ensure email format, password length, and name constraints match schemas.
- 401 Unauthorized: Missing or invalid credentials for desktop-token when no session exists. Provide email and password or log in first.
- 403 Forbidden: Account disabled or insufficient permissions. Contact support if account is inactive.
- 405 Method Not Allowed: Incorrect HTTP method. Use POST for login, register, logout, and desktop-token; GET for me.
- 429 Too Many Requests: Rate limit exceeded. Wait for Retry-After seconds before retrying.
- 503 Service Unavailable: Database not configured. Verify database connection settings.
- 500 Internal Server Error: Unexpected server error. Check logs and environment configuration.

Session and token tips:
- Cookies are HttpOnly and SameSite=Lax; ensure proper CORS and proxy headers (e.g., x-forwarded-proto) for Secure flag.
- Bearer tokens should be sent in Authorization header as "Bearer <token>".
- On logout, always clear local state and remove stored tokens.

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.auth.logout.ts:1-24](file://app/routes/api.auth.logout.ts#L1-L24)
- [api.auth.desktop-token.ts:1-73](file://app/routes/api.auth.desktop-token.ts#L1-L73)
- [session.ts:1-219](file://app/lib/.server/auth/session.ts#L1-L219)
- [users.ts:1-215](file://app/lib/.server/auth/users.ts#L1-L215)

## Conclusion
The authentication API provides robust login, registration, session management, and desktop token issuance with strong security practices including rate limiting, secure cookies, hashed passwords, and hashed session tokens. Clients should handle authentication state carefully, respect rate limits, and manage tokens securely. The endpoints return consistent error shapes and include helpful headers like Retry-After for rate-limited requests.

[No sources needed since this section summarizes without analyzing specific files]