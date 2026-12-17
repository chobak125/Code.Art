# API Reference

<cite>
**Referenced Files in This Document**
- [api.chat.ts](file://app/routes/api.chat.ts)
- [api.llmcall.ts](file://app/routes/api.llmcall.ts)
- [api.runtime.fs.ts](file://app/routes/api.runtime.fs.ts)
- [api.deploy.domain.ts](file://app/routes/api.deploy.domain.ts)
- [api.system.diagnostics.ts](file://app/routes/api.system.diagnostics.ts)
- [api.auth.login.ts](file://app/routes/api.auth.login.ts)
- [api.auth.register.ts](file://app/routes/api.auth.register.ts)
- [api.auth.me.ts](file://app/routes/api.auth.me.ts)
- [api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [api.system.disk-info.ts](file://app/routes/api.system.disk-info.ts)
- [api.health.ts](file://app/routes/api.health.ts)
- [api.models.ts](file://app/routes/api.models.ts)
- [api.chats.ts](file://app/routes/api.chats.ts)
- [security.ts](file://app/lib/security.ts)
- [runtime-gateway.mjs](file://server/runtime-gateway.mjs)
- [docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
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
This document provides comprehensive API reference documentation for the application’s public endpoints. It covers authentication, chat and LLM streaming, file operations within a runtime workspace, deployment APIs, system diagnostics, health checks, model listing, and chat persistence. It also documents security headers, rate limiting behavior, error handling patterns, and WebSocket endpoints used for real-time terminal communication.

## Project Structure
The API surface is implemented as React Router server routes under app/routes. Each route file exports either a loader (GET), an action (POST/PATCH/DELETE), or both. Security middleware wraps selected handlers to enforce allowed methods, CORS, and rate limits.

```mermaid
graph TB
subgraph "Client"
UI["Web / Desktop Client"]
end
subgraph "Server Routes"
AUTH["Auth Routes<br/>login/register/me"]
CHAT["Chat Route<br/>/api/chat"]
LLM["LLM Call Route<br/>/api/llmcall"]
FS["Runtime FS Route<br/>/api/runtime/fs"]
DEPLOY["Deploy Routes<br/>/api/deploy/*"]
SYSTEM["System Routes<br/>/api/system/*"]
HEALTH["Health Route<br/>/api/health"]
MODELS["Models Route<br/>/api/models"]
CHATS["Chats Route<br/>/api/chats"]
end
subgraph "Runtime Gateway"
WS["WebSocket Terminal<br/>/ws/runtime/terminal"]
end
UI --> AUTH
UI --> CHAT
UI --> LLM
UI --> FS
UI --> DEPLOY
UI --> SYSTEM
UI --> HEALTH
UI --> MODELS
UI --> CHATS
UI --> WS
```

**Diagram sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.chat.ts:1-807](file://app/routes/api.chat.ts#L1-L807)
- [api.llmcall.ts:1-314](file://app/routes/api.llmcall.ts#L1-L314)
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [api.deploy.publish.ts:1-124](file://app/routes/api.deploy.publish.ts#L1-L124)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.models.ts:1-90](file://app/routes/api.models.ts#L1-L90)
- [api.chats.ts:1-109](file://app/routes/api.chats.ts#L1-L109)
- [runtime-gateway.mjs:786-836](file://server/runtime-gateway.mjs#L786-L836)

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)
- [api.chat.ts:1-807](file://app/routes/api.chat.ts#L1-L807)
- [api.llmcall.ts:1-314](file://app/routes/api.llmcall.ts#L1-L314)
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)
- [api.deploy.publish.ts:1-124](file://app/routes/api.deploy.publish.ts#L1-L124)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)
- [api.models.ts:1-90](file://app/routes/api.models.ts#L1-L90)
- [api.chats.ts:1-109](file://app/routes/api.chats.ts#L1-L109)

## Core Components
- Authentication: login, register, and current user info.
- Chat: streaming chat with tool calls, context optimization, and usage reporting.
- LLM call: single-turn text generation with optional streaming.
- Runtime filesystem: create directories, read/write files, list directories, remove entries.
- Deployment: publish, rollback, unpublish, and custom domain management.
- System: diagnostics and disk information.
- Health and models: health check and provider/model listing.
- Chats: list and save chat sessions.

Security and rate limiting are enforced via a shared security wrapper that applies CORS, method restrictions, and per-endpoint rate limits.

**Section sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)

## Architecture Overview
The API follows a layered approach:
- HTTP routes handle request parsing, validation, authorization, and orchestration.
- Shared services manage LLM routing, billing guards, MCP tools, and workspace ownership.
- The runtime gateway exposes a WebSocket endpoint for terminal I/O.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "React Router Route"
participant S as "Security Wrapper"
participant G as "Billing Guard"
participant M as "LLM Manager"
participant ST as "Stream Text"
participant J as "Execution Journal"
C->>R : POST /api/chat
R->>S : withSecurity(handler)
S-->>R : allow/deny (CORS + rate limit)
R->>G : prepareGuardedLlmExecution()
G-->>R : apiKeys, providerSettings, serverEnv
R->>J : createExecutionJournal()
R->>ST : streamText({ messages, options })
ST-->>R : chunks, usage
R-->>C : SSE stream (UI message format)
R->>J : finish({ outcome, usage })
```

**Diagram sources**
- [api.chat.ts:1-807](file://app/routes/api.chat.ts#L1-L807)
- [security.ts:328-491](file://app/lib/security.ts#L328-L491)

## Detailed Component Analysis

### Authentication Endpoints

#### POST /api/auth/login
- Purpose: Authenticate a user and establish a session.
- Request body:
  - email: string (email format)
  - password: string (min length 1)
  - clientType: enum ["web", "desktop"], default "web"
- Response:
  - 200: { user, subscription?, desktopToken? }
  - 400: validation error
  - 429: rate limited (Retry-After header)
  - 503: database not configured
  - 500: unexpected error
- Notes:
  - Rate-limited by IP/client key.
  - Sets session cookie on success.
  - Desktop clients receive a token in response.

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)

#### POST /api/auth/register
- Purpose: Create a new user account and establish a session.
- Request body:
  - email: string (email format)
  - password: string (min 6, max 128)
  - name: string (min 2, max 80)
  - clientType: enum ["web", "desktop"], default "web"
- Response:
  - 201: { user, desktopToken? }
  - 400: validation error
  - 429: rate limited (Retry-After header)
  - 503: database not configured
  - 500: unexpected error
- Notes:
  - Rate-limited by IP/client key.
  - Sets session cookie on success.

**Section sources**
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)

#### GET /api/auth/me
- Purpose: Return authenticated user details, subscription, and platform policy.
- Response:
  - 200: { authenticated, user?, subscription?, policy }
- Notes:
  - Returns unauthenticated payload when no session exists.

**Section sources**
- [api.auth.me.ts:1-37](file://app/routes/api.auth.me.ts#L1-L37)

### Chat Endpoint

#### POST /api/chat
- Purpose: Stream a chat response with optional agent loop, tool calls, context optimization, and usage tracking.
- Request body (validated):
  - promptId: string (optional)
  - contextOptimization: boolean (optional)
  - supabase: object (optional)
  - chatMode: "discuss" | "build"
  - agentMode: boolean (optional)
  - maxLLMSteps: number (optional; capped for agent mode)
  - webSearchEnabled: boolean (default true)
  - connectorEnabled: object (optional)
  - messages: array of UIMessage-like objects
  - files: map of file paths to content (optional)
  - designScheme: object (optional)
  - toolEnabled: map of tool names to booleans (optional)
  - plugins: array (optional)
  - projectContext: object (optional)
  - rulesSkills: array (optional)
  - projectId: string (optional)
  - workspaceId: string (optional)
  - runId: string (optional)
- Response:
  - 200: Server-Sent Events stream using UI message format
  - 409: execution run already exists (Location header points to /api/runs/{runId})
  - 4xx/5xx: structured errors via security wrapper
- Headers:
  - X-CodeArt-Run-Id: present on successful stream start
- Notes:
  - Uses billing guard to resolve API keys and provider settings.
  - Supports auto model routing and auxiliary light model for summaries.
  - Streams progress annotations, code context selection, tool call events, and final usage.
  - Enforces maximum response segments and step counts.

```mermaid
flowchart TD
Start(["POST /api/chat"]) --> Validate["Validate & parse body"]
Validate --> Guard{"Billing guard OK?"}
Guard -- No --> ErrResp["Return guard response"]
Guard -- Yes --> Journal["Create execution journal"]
Journal --> Stream["streamText with tools & options"]
Stream --> Progress["Write progress/context/toolCall events"]
Progress --> Usage["Aggregate usage"]
Usage --> Finish["Finish journal & settle billing"]
Finish --> SSE["SSE stream to client"]
```

**Diagram sources**
- [api.chat.ts:1-807](file://app/routes/api.chat.ts#L1-L807)

**Section sources**
- [api.chat.ts:1-807](file://app/routes/api.chat.ts#L1-L807)

### LLM Call Endpoint

#### POST /api/llmcall
- Purpose: Generate a single-turn response from an LLM, optionally streaming.
- Request body (validated):
  - system: string (optional)
  - message: string
  - streamOutput: boolean (optional)
  - provider: object with provider metadata
  - model: string (supports AUTO_MODEL_ID)
- Response:
  - 200: JSON with generated text or plain text stream when streamOutput=true
  - 400: unknown model/provider or token limit exceeded
  - 429: token limit failure mapped to actionable error
  - 500: unexpected error
- Notes:
  - Validates token limits against model and provider defaults.
  - Auto model resolution uses LLM manager.
  - Reasoning models set temperature=1; others use temperature=0.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "/api/llmcall"
participant M as "LLM Manager"
participant ST as "streamText/generateText"
C->>R : POST {system,message,provider,model,streamOutput}
R->>M : resolve models if auto
R->>ST : generate or stream
ST-->>R : result or stream
R-->>C : JSON or text stream
```

**Diagram sources**
- [api.llmcall.ts:1-314](file://app/routes/api.llmcall.ts#L1-L314)

**Section sources**
- [api.llmcall.ts:1-314](file://app/routes/api.llmcall.ts#L1-L314)

### Runtime Filesystem Operations

#### POST /api/runtime/fs
- Purpose: Perform filesystem operations inside a runtime workspace.
- Request body (validated discriminated union):
  - op: "mkdir" | "writeFile" | "readFile" | "readdir" | "rm"
  - workspaceId: string (min 1, max 80, default "default")
  - path: string (required for most ops)
  - content: string (for writeFile)
  - isBase64: boolean (for writeFile, default false)
  - recursive: boolean (for mkdir/rm, default varies)
  - force: boolean (for rm, default false)
- Response:
  - 200: { ok: true } or { entries } depending on operation
  - 400: invalid request or unsupported operation
  - 404: ENOENT
  - 403: out-of-scope access
  - 500: other errors
- Notes:
  - Requires workspace owner resolution.
  - Delegates to docker orchestrator for actual filesystem actions.

**Section sources**
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)

### Deployment APIs

#### GET /api/deploy/publish
- Purpose: Retrieve current deployment state for a workspace.
- Query params:
  - workspaceId: string (default "default")
- Response:
  - 200: { ok: true, deployment, publishBaseDomain }

#### POST /api/deploy/publish
- Purpose: Publish a workspace app.
- Request body (validated):
  - workspaceId: string (min 1, max 80)
  - slug: string (max 60, optional)
  - filesSnapshot: array of { relativePath, content } (max 250 items, content max 400KB each)
- Response:
  - 200: { ok: true, deployment, publishBaseDomain }
  - 400: invalid payload
  - 500: publish failed

#### PATCH /api/deploy/publish
- Purpose: Rollback to previous deployment.
- Query params:
  - workspaceId: string (default "default")
- Response:
  - 200: { ok: true, deployment, publishBaseDomain }
  - 400: rollback failed

#### DELETE /api/deploy/publish
- Purpose: Unpublish a workspace app.
- Query params:
  - workspaceId: string (default "default")
- Response:
  - 200: { ok: true, removed }

**Section sources**
- [api.deploy.publish.ts:1-124](file://app/routes/api.deploy.publish.ts#L1-L124)

#### POST /api/deploy/domain
- Purpose: Attach and verify a custom domain for a workspace.
- Request body (validated):
  - workspaceId: string (min 1, max 80)
  - customDomain: string (min 3, max 253)
  - verifyNow: boolean (default true)
- Response:
  - 200: { ok: true, ...result, publishBaseDomain }
  - 400: invalid domain or attach error
- Notes:
  - Uses request origin for verification context.

**Section sources**
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)

### System Diagnostics and Disk Info

#### GET /api/system/diagnostics
- Purpose: Provide diagnostic information including environment variables, cookies presence, external API reachability, and CORS status.
- Response:
  - 200: { status, environment, cookies, localStorage, apiEndpoints, externalApis, corsStatus, technicalDetails }

**Section sources**
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)

#### GET /api/system/disk-info
- Purpose: Return disk usage information across mount points.
- Response:
  - 200: array of { filesystem, size, used, available, percentage, mountpoint, timestamp, error? }
- Notes:
  - In non-Node environments, returns error entry indicating unavailability.
  - In development without Node, returns mock data.

**Section sources**
- [api.system.disk-info.ts:1-312](file://app/routes/api.system.disk-info.ts#L1-L312)

### Health Check

#### GET /api/health
- Purpose: Evaluate overall health status and return report with appropriate HTTP status.
- Response:
  - 200/5xx: { report }, status determined by health evaluation

**Section sources**
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)

### Models Listing

#### GET /api/models
- Purpose: List providers and models, optionally filtered by provider.
- Query params:
  - providers: comma-separated list of provider names (optional)
- Path params:
  - provider: string (optional) to update models for a specific provider
- Response:
  - 200: { modelList, providers, defaultProvider }
- Notes:
  - Resolves effective API keys and provider settings.
  - Caches provider info and default provider.

**Section sources**
- [api.models.ts:1-90](file://app/routes/api.models.ts#L1-L90)

### Chat Persistence

#### GET /api/chats
- Purpose: List chats for the authenticated user.
- Response:
  - 200: { chats }
- Notes:
  - Requires authenticated session.
  - If database not configured, returns empty list.

#### POST /api/chats
- Purpose: Create or upsert a chat session.
- Request body (validated):
  - mode: "create" | "upsert" (default "upsert")
  - id: string (optional)
  - urlId: string (optional)
  - description: string (max 300, optional)
  - messages: array
  - metadata: record (optional)
  - timestamp: string (optional)
  - ensureUrlId: boolean (optional)
  - projectId: uuid (nullable, optional)
  - snapshot: record (optional)
- Response:
  - 201: created chat
  - 200: updated chat
  - 400: invalid payload
  - 503: database not configured
  - 500: unexpected error

**Section sources**
- [api.chats.ts:1-109](file://app/routes/api.chats.ts#L1-L109)

### WebSocket Endpoints

#### WebSocket /ws/runtime/terminal
- Purpose: Real-time terminal I/O for a runtime workspace.
- Connection parameters:
  - workspaceId: string
  - cols: number (default 80)
  - rows: number (default 24)
  - osc: "1" to enable OSC sequences
- Behavior:
  - Authenticates gateway owner before upgrading connection.
  - Binds to a deterministic container name based on ownerKey and workspaceId.
  - Forwards input/output between client and PTY process.
  - Handles close events and cleanup.

```mermaid
sequenceDiagram
participant C as "Client"
participant GW as "Runtime Gateway"
participant PTY as "PTY Process"
C->>GW : Upgrade /ws/runtime/terminal?workspaceId&cols&rows&osc
GW->>GW : resolveGatewayOwner()
alt unauthorized
GW-->>C : 401 Unauthorized
else authorized
GW->>PTY : spawn PTY with containerName
PTY-->>GW : output stream
GW-->>C : terminal output
C->>GW : terminal input
GW->>PTY : writeShellInput()
PTY-->>GW : exit code
GW-->>C : close
end
```

**Diagram sources**
- [runtime-gateway.mjs:786-836](file://server/runtime-gateway.mjs#L786-L836)
- [docker-workspace-client.ts:384-467](file://app/lib/runtime/docker-workspace-client.ts#L384-L467)

**Section sources**
- [runtime-gateway.mjs:786-836](file://server/runtime-gateway.mjs#L786-L836)
- [docker-workspace-client.ts:384-467](file://app/lib/runtime/docker-workspace-client.ts#L384-L467)

## Dependency Analysis
- Security wrapper enforces:
  - Allowed methods per route
  - CORS origin validation and headers
  - Per-endpoint rate limits with Retry-After and reset headers
  - Sanitized error responses
- Chat and LLM routes depend on:
  - Billing guard for API keys and provider settings
  - LLM manager for model discovery and routing
  - Execution journal for audit and usage
- Runtime FS depends on:
  - Workspace owner resolution
  - Docker orchestrator for filesystem operations
- Deployments depend on:
  - Publish manager for publishing, rollback, unpublish, and domain attachment
- System endpoints depend on:
  - Environment introspection and OS commands where available

```mermaid
graph LR
SEC["Security Wrapper"] --> AUTH["Auth Routes"]
SEC --> CHAT["Chat Route"]
SEC --> LLM["LLM Call Route"]
SEC --> FS["Runtime FS Route"]
SEC --> DEPLOY["Deploy Routes"]
SEC --> SYSTEM["System Routes"]
CHAT --> BILL["Billing Guard"]
CHAT --> LLMGR["LLM Manager"]
CHAT --> JRN["Execution Journal"]
FS --> OWNER["Workspace Owner"]
FS --> DOCK["Docker Orchestrator"]
DEPLOY --> PUB["Publish Manager"]
```

**Diagram sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [api.chat.ts:1-807](file://app/routes/api.chat.ts#L1-L807)
- [api.llmcall.ts:1-314](file://app/routes/api.llmcall.ts#L1-L314)
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.deploy.publish.ts:1-124](file://app/routes/api.deploy.publish.ts#L1-L124)
- [api.deploy.domain.ts:1-57](file://app/routes/api.deploy.domain.ts#L1-L57)

**Section sources**
- [security.ts:1-491](file://app/lib/security.ts#L1-L491)

## Performance Considerations
- Input validation occurs before any provider work to avoid unnecessary costs.
- Token limits are validated against model and provider defaults to prevent oversized requests.
- Streaming endpoints use bounded timeouts and segment limits to prevent runaway loops.
- Rate limiting protects high-cost endpoints like chat and llmcall.
- Disk info endpoint may fall back to mock data in non-Node environments; avoid relying on it in production serverless deployments.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Authentication failures:
  - Login/register return structured errors with codes and messages; check 429 for rate limiting and 503 for database configuration.
- Chat streaming issues:
  - Errors are mapped to safe messages; usage and progress annotations help diagnose stalls or tool-call retries.
  - A 409 indicates a duplicate run ID; replay via /api/runs/{runId}.
- LLM call errors:
  - Token limit failures return actionable 400 errors; missing credentials return provider-specific messages.
- Runtime filesystem:
  - 404 for missing paths, 403 for out-of-scope access, 500 for other errors.
- Deployment:
  - Invalid payloads return 400; publish/rollback/unpublish errors return descriptive messages.
- System diagnostics:
  - Use /api/system/diagnostics to inspect environment, cookies, and external API reachability.
- Health:
  - /api/health returns a report and appropriate HTTP status reflecting system health.

**Section sources**
- [api.auth.login.ts:1-81](file://app/routes/api.auth.login.ts#L1-L81)
- [api.auth.register.ts:1-81](file://app/routes/api.auth.register.ts#L1-L81)
- [api.chat.ts:1-807](file://app/routes/api.chat.ts#L1-L807)
- [api.llmcall.ts:1-314](file://app/routes/api.llmcall.ts#L1-L314)
- [api.runtime.fs.ts:1-114](file://app/routes/api.runtime.fs.ts#L1-L114)
- [api.deploy.publish.ts:1-124](file://app/routes/api.deploy.publish.ts#L1-L124)
- [api.system.diagnostics.ts:1-144](file://app/routes/api.system.diagnostics.ts#L1-L144)
- [api.health.ts:1-11](file://app/routes/api.health.ts#L1-L11)

## Conclusion
This API reference documents the core endpoints for authentication, chat, LLM calls, runtime filesystem operations, deployment management, system diagnostics, health checks, model listing, and chat persistence. Security headers, CORS policies, and rate limiting are applied consistently through a shared wrapper. WebSocket support enables real-time terminal interaction. Clients should implement robust error handling, respect rate limits, and validate inputs according to the schemas described above.

[No sources needed since this section summarizes without analyzing specific files]