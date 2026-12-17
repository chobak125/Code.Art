# Security Model & Input Validation

<cite>
**Referenced Files in This Document**
- [security.ts](file://app/lib/security.ts)
- [crypto.ts](file://app/lib/crypto.ts)
- [api.auth.login.ts](file://app/routes/api.auth.login.ts)
- [api.auth.register.ts](file://app/routes/api.auth.register.ts)
- [index.mjs](file://server/index.mjs)
- [rate-limiter.ts](file://app/lib/.server/security/rate-limiter.ts)
- [session.ts](file://app/lib/.server/auth/session.ts)
- [Terminal.tsx](file://app/components/workbench/terminal/Terminal.tsx)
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
This document explains Code.Art’s security model with a focus on input validation and sanitization, XSS prevention, secure coding practices, cryptographic utilities for data encryption, secure storage mechanisms, authentication and authorization flows, security headers configuration, CORS policies, and protection against common web vulnerabilities. It also addresses code execution safety in the workbench environment and sandboxing strategies.

## Project Structure
Security is implemented across multiple layers:
- Server-level HTTP hardening and CORS handling
- Route-level security middleware (headers, CORS, rate limiting, auth gating)
- Input validation via schema parsing
- Cryptographic helpers for symmetric encryption
- Session management with hashed tokens and secure cookies
- Workbench terminal component with safe defaults

```mermaid
graph TB
subgraph "Server"
A["Node server<br/>applySecurityHeaders()<br/>handleDesktopCors()"]
end
subgraph "App Routes"
B["withSecurity() wrapper<br/>CORS + Rate Limit + Auth"]
C["Login route<br/>Zod schema + rate limit"]
D["Register route<br/>Zod schema + rate limit"]
end
subgraph "Auth & Storage"
E["Session module<br/>createSession(), getSessionFromRequest()"]
F["DB sessions table<br/>token_hash, expires_at"]
end
subgraph "Crypto"
G["AES-CBC encrypt/decrypt<br/>IV bundled with ciphertext"]
end
subgraph "Workbench"
H["Terminal component<br/>disableStdin when readonly"]
end
A --> B
B --> C
B --> D
C --> E
D --> E
E --> F
B --> G
B --> H
```

**Diagram sources**
- [index.mjs:86-135](file://server/index.mjs#L86-L135)
- [security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33)
- [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115)
- [crypto.ts:5-48](file://app/lib/crypto.ts#L5-L48)
- [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

**Section sources**
- [index.mjs:86-135](file://server/index.mjs#L86-L135)
- [security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33)
- [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115)
- [crypto.ts:5-48](file://app/lib/crypto.ts#L5-L48)
- [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

## Core Components
- Security headers and CORS policy are defined centrally and applied to all responses.
- A security wrapper enforces method allowlists, CORS origin checks, IP-based rate limiting, and optional session authentication.
- Login and register routes validate inputs using Zod schemas, apply per-endpoint rate limits, and create authenticated sessions.
- Sessions use opaque tokens whose hashes are stored; cookies are HttpOnly, SameSite=Lax, and Secure over HTTPS.
- Symmetric encryption uses AES-CBC with a random IV and base64 transport encoding.
- The workbench terminal disables stdin in read-only mode to reduce risk.

Key responsibilities:
- Headers/CORS: [security.ts:53-105](file://app/lib/security.ts#L53-L105), [index.mjs:86-135](file://server/index.mjs#L86-L135)
- Request gating: [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- Input validation: [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33), [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- Session lifecycle: [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115), [session.ts:117-158](file://app/lib/.server/auth/session.ts#L117-L158)
- Encryption: [crypto.ts:5-48](file://app/lib/crypto.ts#L5-L48)
- Terminal safety: [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

**Section sources**
- [security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33)
- [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115)
- [session.ts:117-158](file://app/lib/.server/auth/session.ts#L117-L158)
- [crypto.ts:5-48](file://app/lib/crypto.ts#L5-L48)
- [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

## Architecture Overview
The request flow applies layered protections before reaching business logic:

```mermaid
sequenceDiagram
participant Client as "Client"
participant Node as "Node Server"
participant Router as "React Router"
participant Sec as "withSecurity()"
participant Route as "Route Handler"
participant Auth as "Session Module"
participant DB as "Database"
Client->>Node : HTTP Request
Node->>Node : applySecurityHeaders()
Node->>Node : handleDesktopCors()
Node->>Router : Forward to route
Router->>Sec : Invoke wrapped handler
Sec->>Sec : Validate Origin / Method
Sec->>Sec : Check IP rate limit
Sec->>Auth : requireAuth? getSessionFromRequest()
Auth->>DB : Lookup token_hash, user
DB-->>Auth : Session row
Auth-->>Sec : Session context or null
Sec->>Route : Call handler if allowed
Route-->>Sec : Response
Sec->>Sec : Apply security headers
Sec-->>Node : Final Response
Node-->>Client : Response with headers
```

**Diagram sources**
- [index.mjs:86-135](file://server/index.mjs#L86-L135)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [session.ts:117-158](file://app/lib/.server/auth/session.ts#L117-L158)

## Detailed Component Analysis

### Security Headers and CORS Policy
- Centralized header creation includes X-Frame-Options, X-Content-Type-Options, X-XSS-Protection, CSP, Referrer-Policy, Permissions-Policy, Vary: Origin, and conditional HSTS in production.
- CORS allows only validated origins, including same-origin, Electron loopback in development/desktop, and configured ALLOW_CORS_ORIGINS.
- Node server adds additional headers and restricts frame embedding except for preview paths.

```mermaid
flowchart TD
Start(["Create Security Headers"]) --> CheckOrigin["Parse 'origin' header"]
CheckOrigin --> SameOrigin{"Same origin?"}
SameOrigin --> |Yes| AllowSelf["Allow self origin"]
SameOrigin --> |No| ElectronDev{"Electron client or dev loopback?"}
ElectronDev --> |Yes| AllowLoopback["Allow localhost/127.0.0.1"]
ElectronDev --> |No| ConfiguredOrigins["Check configured origins"]
ConfiguredOrigins --> Allowed{"In allowed list?"}
Allowed --> |Yes| SetCORS["Set Access-Control-* headers"]
Allowed --> |No| NoCORS["Do not set CORS"]
AllowSelf --> SetCORS
AllowLoopback --> SetCORS
SetCORS --> AddHSTS{"Production?"}
AddHSTS --> |Yes| HSTS["Add Strict-Transport-Security"]
AddHSTS --> |No| Done(["Return headers"])
NoCORS --> Done
HSTS --> Done
```

**Diagram sources**
- [security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [security.ts:107-158](file://app/lib/security.ts#L107-L158)
- [index.mjs:86-98](file://server/index.mjs#L86-L98)

**Section sources**
- [security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [security.ts:107-158](file://app/lib/security.ts#L107-L158)
- [index.mjs:86-98](file://server/index.mjs#L86-L98)

### Request Security Wrapper (withSecurity)
- Enforces OPTIONS preflight handling and strict method allowlists.
- Validates Origin and rejects disallowed cross-origin requests with 403.
- Applies IP-based rate limiting and returns canonical error envelopes.
- Optionally requires an authenticated session; lazy-imports session module to avoid cold-start overhead.
- Ensures all responses carry security headers and preserves typed API errors without leaking details.

```mermaid
flowchart TD
Enter(["withSecurity(handler, options)"]) --> Preflight{"Method == OPTIONS?"}
Preflight --> |Yes| CorsPreflight["Validate requested method<br/>Return 204 or 403"]
Preflight --> |No| OriginCheck["Validate Origin"]
OriginCheck --> OriginAllowed{"Allowed?"}
OriginAllowed --> |No| Reject403["Return 403 with headers"]
OriginAllowed --> |Yes| MethodCheck{"Method in allowedMethods?"}
MethodCheck --> |No| Reject405["Return 405 with headers"]
MethodCheck --> |Yes| RateLimit["Check IP rate limit"]
RateLimit --> RLUnavail{"Unavailable?"}
RLUnavail --> |Yes| ReturnRL["Return provider unavailable envelope"]
RLUnavail --> |No| RLDenied{"Denied?"}
RLDenied --> |Yes| ReturnRate["Return rate limit response"]
RLDenied --> |No| RequireAuth{"requireAuth?"}
RequireAuth --> |Yes| GetSession["getSessionFromRequest()"]
GetSession --> HasSession{"Session exists?"}
HasSession --> |No| Return401["Return 401 unauthorized"]
HasSession --> |Yes| Execute["Execute handler"]
RequireAuth --> |No| Execute
Execute --> WrapResp["Apply security headers to response"]
WrapResp --> Exit(["Return response"])
```

**Diagram sources**
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)

**Section sources**
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)

### Input Validation and Sanitization
- Login and register endpoints parse JSON bodies with size limits and validate fields using Zod schemas.
- Errors return structured messages and appropriate status codes.
- Error messages are sanitized to prevent information leakage in production.

```mermaid
flowchart TD
Req(["POST /login or /register"]) --> SizeLimit["Read body with maxBytes"]
SizeLimit --> Schema["Zod schema validation"]
Schema --> Valid{"Valid?"}
Valid --> |No| Err400["Return 400 with first issue message"]
Valid --> |Yes| Rate["Per-endpoint rate limit check"]
Rate --> Allowed{"Allowed?"}
Allowed --> |No| Err429["Return 429 with Retry-After"]
Allowed --> |Yes| Business["Authenticate/Register user"]
Business --> Session["Create session and cookie"]
Session --> Resp["Return 200/201 with payload"]
```

**Diagram sources**
- [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33)
- [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- [security.ts:208-227](file://app/lib/security.ts#L208-L227)

**Section sources**
- [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33)
- [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- [security.ts:208-227](file://app/lib/security.ts#L208-L227)

### Authentication and Authorization Flows
- Sessions are created with opaque tokens; only token hashes are persisted.
- Cookies are HttpOnly, SameSite=Lax, and Secure when served over HTTPS.
- Session lookup validates expiry and active user status.
- Admin-only access is enforced by role checks.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Route as "Login/Register"
participant Session as "Session Module"
participant DB as "Database"
Client->>Route : POST credentials
Route->>Route : Validate with Zod + rate limit
Route->>Session : createSession(userId, clientType)
Session->>DB : INSERT sessions(token_hash, ...)
Session-->>Route : {token, sessionId, expiresAt}
Route-->>Client : Set-Cookie (HttpOnly, SameSite=Lax, Secure)
Client->>Route : Subsequent request with Cookie/Bearer
Route->>Session : getSessionFromRequest()
Session->>DB : SELECT by token_hash AND expires_at > NOW()
DB-->>Session : User + session metadata
Session-->>Route : AuthSessionContext or null
```

**Diagram sources**
- [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115)
- [session.ts:117-158](file://app/lib/.server/auth/session.ts#L117-L158)
- [session.ts:199-218](file://app/lib/.server/auth/session.ts#L199-L218)

**Section sources**
- [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115)
- [session.ts:117-158](file://app/lib/.server/auth/session.ts#L117-L158)
- [session.ts:199-218](file://app/lib/.server/auth/session.ts#L199-L218)

### Cryptographic Utilities and Secure Storage
- Symmetric encryption uses AES-CBC with a random 16-byte IV; IV is appended to ciphertext and base64-encoded for transport.
- Keys are imported from raw bytes; ensure keys are securely provisioned at runtime.
- Sensitive payloads should be encrypted at rest where applicable; store only necessary metadata.

```mermaid
flowchart TD
Start(["encrypt(key, data)"]) --> GenIV["Generate random IV (16 bytes)"]
GenIV --> ImportKey["Import key as AES-CBC"]
ImportKey --> Encrypt["Encrypt data with AES-CBC"]
Encrypt --> Bundle["Bundle IV + ciphertext"]
Bundle --> Encode["Base64 encode bundle"]
Encode --> End(["Return payload"])
```

**Diagram sources**
- [crypto.ts:5-24](file://app/lib/crypto.ts#L5-L24)

**Section sources**
- [crypto.ts:5-48](file://app/lib/crypto.ts#L5-L48)

### Workbench Execution Safety and Sandboxing
- The terminal component supports a read-only mode that disables stdin, reducing the risk of arbitrary command execution from the UI.
- In production, prefer running workbench processes inside isolated containers or sandboxes with restricted capabilities and network egress controls.
- Use least-privilege service accounts and mount volumes read-only where possible.

```mermaid
flowchart TD
Init(["Initialize Terminal"]) --> Readonly{"readonly flag?"}
Readonly --> |Yes| DisableStdin["disableStdin = true"]
Readonly --> |No| EnableStdin["disableStdin = false"]
DisableStdin --> Render["Render terminal"]
EnableStdin --> Render
```

**Diagram sources**
- [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

**Section sources**
- [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

## Dependency Analysis
- Security headers and CORS originate from both the Node server layer and the app-level security module.
- The withSecurity wrapper depends on rate limiting and session modules; it avoids importing heavy dependencies until needed.
- Login/register routes depend on Zod schemas, rate limiter, and session creation.
- Session module depends on database client and hashing utilities.

```mermaid
graph LR
Node["server/index.mjs"] --> AppSec["app/lib/security.ts"]
AppSec --> Rate["app/lib/.server/security/rate-limiter.ts"]
AppSec --> Session["app/lib/.server/auth/session.ts"]
Login["routes/api.auth.login.ts"] --> AppSec
Register["routes/api.auth.register.ts"] --> AppSec
Login --> Session
Register --> Session
Crypto["app/lib/crypto.ts"] --> AppSec
Terminal["components/workbench/terminal/Terminal.tsx"] --> AppSec
```

**Diagram sources**
- [index.mjs:86-135](file://server/index.mjs#L86-L135)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [rate-limiter.ts:17-84](file://app/lib/.server/security/rate-limiter.ts#L17-L84)
- [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115)
- [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33)
- [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- [crypto.ts:5-48](file://app/lib/crypto.ts#L5-L48)
- [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

**Section sources**
- [index.mjs:86-135](file://server/index.mjs#L86-L135)
- [security.ts:238-398](file://app/lib/security.ts#L238-L398)
- [rate-limiter.ts:17-84](file://app/lib/.server/security/rate-limiter.ts#L17-L84)
- [session.ts:69-115](file://app/lib/.server/auth/session.ts#L69-L115)
- [api.auth.login.ts:9-33](file://app/routes/api.auth.login.ts#L9-L33)
- [api.auth.register.ts:9-34](file://app/routes/api.auth.register.ts#L9-L34)
- [crypto.ts:5-48](file://app/lib/crypto.ts#L5-L48)
- [Terminal.tsx:41-53](file://app/components/workbench/terminal/Terminal.tsx#L41-L53)

## Performance Considerations
- Lazy import of session module reduces cold start cost for routes that do not require authentication.
- Sliding window rate limiter prunes stale buckets to bound memory usage.
- Base64 encoding/decoding for crypto payloads is lightweight but consider binary transports for large payloads.
- Avoid excessive logging in hot paths; use scoped loggers and sample where appropriate.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- If clients receive 403 on cross-origin requests, verify Origin matches allowed patterns and that x-codeart-client is set correctly for Electron.
- If login/register returns 429, adjust AUTH_RATE_LIMITS or client retry behavior based on Retry-After.
- If sessions fail to authenticate, confirm SESSION_SECRET is set and cookies are sent over HTTPS with Secure flag.
- For CSP-related issues, review script/style/connect directives and add trusted origins explicitly.

**Section sources**
- [security.ts:107-158](file://app/lib/security.ts#L107-L158)
- [rate-limiter.ts:77-84](file://app/lib/.server/security/rate-limiter.ts#L77-L84)
- [session.ts:69-86](file://app/lib/.server/auth/session.ts#L69-L86)
- [security.ts:67-78](file://app/lib/security.ts#L67-L78)

## Conclusion
Code.Art applies defense-in-depth through centralized security headers, strict CORS validation, IP-based rate limiting, schema-driven input validation, hashed session tokens with secure cookies, and careful error handling. The workbench terminal supports read-only modes to mitigate execution risks, while production deployments should isolate workloads in sandboxes. These measures collectively protect against common web vulnerabilities and provide a robust foundation for secure operation.

[No sources needed since this section summarizes without analyzing specific files]