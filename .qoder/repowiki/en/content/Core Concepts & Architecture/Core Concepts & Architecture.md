# Core Concepts & Architecture

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [app/routes.ts](file://app/routes.ts)
- [app/root.tsx](file://app/root.tsx)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/stores/auth.ts](file://app/lib/stores/auth.ts)
- [app/lib/stores/logs.ts](file://app/lib/stores/logs.ts)
- [app/lib/persistence/chatCache.ts](file://app/lib/persistence/chatCache.ts)
- [app/lib/persistence/localStorage.ts](file://app/lib/persistence/localStorage.ts)
- [app/lib/hooks/useIndexedDB.ts](file://app/lib/hooks/useIndexedDB.ts)
- [app/lib/runtime/docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
- [app/components/chat/Chat.client.tsx](file://app/components/chat/Chat.client.tsx)
- [app/components/@settings/tabs/providers/local/SetupGuide.tsx](file://app/components/@settings/tabs/providers/local/SetupGuide.tsx)
- [app/components/desktop/DesktopAccountModal.tsx](file://app/components/desktop/DesktopAccountModal.tsx)
- [app/components/header/AccountStatusBar.client.tsx](file://app/components/header/AccountStatusBar.client.tsx)
- [electron/main/index.ts](file://electron/main/index.ts)
- [docs/plugin-system-implementation-plan.markdown](file://docs/plugin-system-implementation-plan.markdown)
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
This document explains Code.Art’s core concepts and system design across the web frontend, server routes, and desktop application layers. It covers React Router v8 file-based routing, component composition patterns, state management with Nanostores and Zustand, security model including input validation and sanitization, data flow between components, plugin architecture, event-driven communication, WebSocket integration for real-time features, and cross-cutting concerns such as authentication, authorization, caching, and performance optimization.

## Project Structure
Code.Art is a React Router v8 application with:
- File-based routes under `app/routes`
- Shared UI components under `app/components`
- Feature libraries under `app/lib`
- Server-side route handlers co-located with client routes
- Desktop app code under `electron`
- Documentation and implementation plans under `docs`

```mermaid
graph TB
subgraph "Frontend"
RR["React Router v8<br/>File-based Routes"]
UI["Components<br/>Settings, Chat, Workbench"]
Stores["Nanostores / Zustand<br/>Auth, Logs, Projects"]
Cache["Client Caching<br/>localStorage, IndexedDB"]
end
subgraph "Server"
Routes["Route Handlers<br/>API Endpoints"]
Security["Security Middleware<br/>Rate Limit, CORS, Headers"]
end
subgraph "Desktop"
Electron["Electron Main Process"]
Bridge["IPC Bridge"]
end
subgraph "Runtime"
WS["WebSocket Streams"]
WC["WebContainer / Docker Workspace"]
end
RR --> UI
UI --> Stores
UI --> Cache
UI --> Routes
Routes --> Security
Routes --> WS
WS --> WC
Electron --> Bridge
Bridge --> Routes
```

**Diagram sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/lib/security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [app/lib/runtime/docker-workspace-client.ts:228-241](file://app/lib/runtime/docker-workspace-client.ts#L228-L241)
- [electron/main/index.ts:88-124](file://electron/main/index.ts#L88-L124)

**Section sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [package.json:1-247](file://package.json#L1-L247)

## Core Components
- Routing layer: React Router v8 uses a flat route configuration that maps files to URLs, keeping API endpoints and pages in one place.
- Root layout: Initializes global theme, analytics, background auth refresh, and toast notifications.
- Security middleware: Centralizes rate limiting, CORS origin validation, security headers, error sanitization, and typed error handling.
- State stores: Nanostores atoms/maps for chat, project, logs, and other feature state; Zustand used where appropriate.
- Persistence: localStorage helpers, IndexedDB hook, and chat snapshot/message caches.
- Real-time runtime: WebSocket client for terminal output and workspace events.
- Desktop bridge: IPC handlers for secure local operations and account connection.

**Section sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/lib/security.ts:1-491](file://app/lib/security.ts#L1-L491)
- [app/lib/stores/logs.ts:178-223](file://app/lib/stores/logs.ts#L178-L223)
- [app/lib/persistence/localStorage.ts:1-28](file://app/lib/persistence/localStorage.ts#L1-L28)
- [app/lib/hooks/useIndexedDB.ts:1-58](file://app/lib/hooks/useIndexedDB.ts#L1-L58)
- [app/lib/runtime/docker-workspace-client.ts:228-241](file://app/lib/runtime/docker-workspace-client.ts#L228-L241)
- [electron/main/index.ts:88-124](file://electron/main/index.ts#L88-L124)

## Architecture Overview
The system separates concerns into clear layers:
- Frontend: React Router v8 routes render feature components that consume shared stores and call API routes.
- Server: Route handlers implement business logic, enforce security, and stream responses.
- Desktop: Electron main process exposes IPC handlers; renderer communicates via a trusted bridge.
- Runtime: WebSocket streams connect the browser to a sandboxed workspace (Docker/WebContainer).

```mermaid
sequenceDiagram
participant Browser as "Browser App"
participant Router as "React Router v8"
participant Component as "Feature Component"
participant Store as "Nanostores / Zustand"
participant API as "Route Handler"
participant Sec as "Security Middleware"
participant WS as "WebSocket Stream"
participant Runtime as "Workspace Runtime"
Browser->>Router : Navigate to page
Router->>Component : Render route
Component->>Store : Subscribe to state
Component->>API : POST /api/chat
API->>Sec : Validate method, origin, rate limit
Sec-->>API : Proceed or reject
API->>WS : Open stream
WS-->>Component : SSE/JSON events
Component->>Store : Update UI state
WS->>Runtime : Terminal/workspace commands
Runtime-->>WS : Output events
```

**Diagram sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)
- [app/components/chat/Chat.client.tsx:1197-1226](file://app/components/chat/Chat.client.tsx#L1197-L1226)
- [app/lib/security.ts:328-465](file://app/lib/security.ts#L328-L465)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

## Detailed Component Analysis

### React Router v8 File-Based Routing
- Flat route config maps files to URL paths, including both UI pages and API endpoints.
- Nested children organize related routes like chat home and dynamic chat by ID.
- API routes are colocated with their domain logic, enabling clear ownership.

```mermaid
flowchart TD
A["Request URL"] --> B{"Match Route Config"}
B --> |UI Page| C["Render Component Tree"]
B --> |API Endpoint| D["Execute Route Handler"]
D --> E["Security Middleware"]
E --> F{"Allowed?"}
F --> |Yes| G["Business Logic"]
F --> |No| H["Reject with Status + Headers"]
G --> I["Return Response"]
```

**Diagram sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)
- [app/lib/security.ts:328-465](file://app/lib/security.ts#L328-L465)

**Section sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)

### Root Layout and Application Bootstrap
- Sets up global styles, fonts, and theme attributes before hydration.
- Subscribes to theme store and applies data-theme attributes.
- Starts background auth refresh, logs system initialization, observes Web Vitals, and preboots WebContainer.

```mermaid
flowchart TD
Start(["App Mount"]) --> Theme["Apply Theme Attributes"]
Theme --> Auth["Background Auth Refresh"]
Auth --> Metrics["Observe Web Vitals"]
Metrics --> Preboot["Preboot WebContainer"]
Preboot --> Ready(["Hydrated"])
```

**Diagram sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)

**Section sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)

### Security Model: Input Validation, Sanitization, Rate Limiting, CORS
- Rate limiting: Per-endpoint windows and limits using an in-memory store; exact match then prefix then wildcard rules.
- Trusted IP extraction: Prefers adapter-provided address, Cloudflare header, or explicitly configured proxy header; validates IPv4/IPv6 safely.
- CORS origin validation: Same-origin allowed; loopback allowed for Electron/development; configurable allowlist.
- Security headers: X-Frame-Options, X-Content-Type-Options, CSP, Referrer-Policy, Permissions-Policy, HSTS in production.
- Error handling: Preserves typed API errors and Response control-flow; sanitizes messages to prevent leakage.

```mermaid
flowchart TD
Req["Incoming Request"] --> Origin{"Origin Allowed?"}
Origin --> |No| Deny["403 Forbidden"]
Origin --> |Yes| Method{"Method Allowed?"}
Method --> |No| M405["405 Method Not Allowed"]
Method --> |Yes| Rate{"Rate Limit OK?"}
Rate --> |No| R429["429 Too Many Requests"]
Rate --> |Yes| Handler["Execute Route Handler"]
Handler --> Resp["Response with Security Headers"]
```

**Diagram sources**
- [app/lib/security.ts:1-491](file://app/lib/security.ts#L1-L491)

**Section sources**
- [app/lib/security.ts:1-491](file://app/lib/security.ts#L1-L491)

### State Management: Nanostores and Zustand
- Nanostores: Atoms and maps for lightweight reactive state (e.g., chat flags, active project ID).
- Logs store: Structured logging for system, provider, user actions, API requests, and auth events.
- Auth store: Client session refresh and integration with background tasks.

```mermaid
classDiagram
class ChatStore {
+started : boolean
+aborted : boolean
+showChat : boolean
}
class ProjectStore {
+activeProjectId : string | null
}
class LogsStore {
+logSystem(message, details)
+logProvider(message, details)
+logUserAction(message, details)
+logAPIRequest(endpoint, method, duration, statusCode, details)
+logAuth(action, success, details)
}
class AuthStore {
+refreshAuthSession(force)
}
ChatStore <.. LogsStore : "consumed by UI"
ProjectStore <.. LogsStore : "consumed by UI"
AuthStore <.. LogsStore : "consumed by UI"
```

**Diagram sources**
- [app/lib/stores/chat.ts:1-7](file://app/lib/stores/chat.ts#L1-L7)
- [app/lib/stores/project.ts:1-3](file://app/lib/stores/project.ts#L1-L3)
- [app/lib/stores/logs.ts:178-223](file://app/lib/stores/logs.ts#L178-L223)
- [app/lib/stores/auth.ts](file://app/lib/stores/auth.ts)

**Section sources**
- [app/lib/stores/chat.ts:1-7](file://app/lib/stores/chat.ts#L1-L7)
- [app/lib/stores/project.ts:1-3](file://app/lib/stores/project.ts#L1-L3)
- [app/lib/stores/logs.ts:178-223](file://app/lib/stores/logs.ts#L178-L223)
- [app/lib/stores/auth.ts](file://app/lib/stores/auth.ts)

### Data Flow Between Components
- Chat UI reads streaming events from a response reader, parses JSON lines, and updates UI state through stores.
- Components subscribe to stores to reflect changes reactively.
- Background tasks trigger periodic auth refresh and metrics collection.

```mermaid
sequenceDiagram
participant UI as "Chat UI"
participant Fetch as "Fetch Reader"
participant Parser as "Event Parser"
participant Store as "State Store"
UI->>Fetch : Read response stream
Fetch-->>UI : Chunks
UI->>Parser : Parse JSON lines
Parser-->>UI : Events
UI->>Store : Update chat state
Store-->>UI : Re-render
```

**Diagram sources**
- [app/components/chat/Chat.client.tsx:1197-1226](file://app/components/chat/Chat.client.tsx#L1197-L1226)

**Section sources**
- [app/components/chat/Chat.client.tsx:1197-1226](file://app/components/chat/Chat.client.tsx#L1197-L1226)

### Plugin Architecture and Event-Driven Communication
- Catalog and manifest define stable IDs, schema versions, capabilities, and grants.
- Installed records track source integrity, version, enabled state, and operational status.
- Capability adapters expose scoped APIs; host-rendered settings forms use supported schemas only.
- Lifecycle is transactional with operation journals, rollback on failure, and per-plugin serialization.
- Grants replace broad permissions with specific scopes; secrets are isolated from catalog responses and logs.

```mermaid
flowchart TD
Catalog["Plugin Catalog"] --> Manifest["Manifest + Schema"]
Manifest --> Install["Install/Update Transaction"]
Install --> Registry["Adapter Registration"]
Registry --> Runtime["Capability Broker"]
Runtime --> Tools["Scoped Tool Execution"]
Tools --> Approval["Per-Call Approval"]
Approval --> Result["Observable Outcome"]
```

**Diagram sources**
- [docs/plugin-system-implementation-plan.markdown:54-143](file://docs/plugin-system-implementation-plan.markdown#L54-L143)

**Section sources**
- [docs/plugin-system-implementation-plan.markdown:54-143](file://docs/plugin-system-implementation-plan.markdown#L54-L143)

### WebSocket Integration for Real-Time Features
- Terminal and workspace outputs are streamed over WebSocket with reconnect backoff.
- Port open/close and filesystem change events are emitted to subscribers.
- The client maintains pending input and replays it upon reconnection.

```mermaid
sequenceDiagram
participant Client as "Workspace Client"
participant WS as "WebSocket"
participant Server as "Runtime Server"
Client->>WS : Connect
WS-->>Client : Open
Client->>WS : Send buffered input
Server-->>WS : Output chunks
WS-->>Client : Stream events
WS-->>Client : Close/Error
Client->>WS : Reconnect with backoff
```

**Diagram sources**
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)
- [app/lib/runtime/docker-workspace-client.ts:228-241](file://app/lib/runtime/docker-workspace-client.ts#L228-L241)

**Section sources**
- [app/lib/runtime/docker-workspace-client.ts:228-241](file://app/lib/runtime/docker-workspace-client.ts#L228-L241)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)

### Separation Between Frontend, Backend, and Desktop Layers
- Frontend: React Router v8 routes, components, stores, and client-side persistence.
- Backend: Route handlers implementing API logic with security middleware.
- Desktop: Electron main process provides IPC handlers for secure local operations; renderer connects via a trusted bridge and can log into the server.

```mermaid
graph LR
FE["Frontend<br/>Routes + Components"] --> BE["Backend<br/>Route Handlers"]
FE --> DESK["Desktop Renderer"]
DESK --> IPC["Electron IPC"]
IPC --> BE
BE --> SEC["Security Middleware"]
```

**Diagram sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)
- [electron/main/index.ts:88-124](file://electron/main/index.ts#L88-L124)
- [app/components/desktop/DesktopAccountModal.tsx:42-88](file://app/components/desktop/DesktopAccountModal.tsx#L42-L88)
- [app/components/header/AccountStatusBar.client.tsx:1-31](file://app/components/header/AccountStatusBar.client.tsx#L1-L31)

**Section sources**
- [app/routes.ts:1-98](file://app/routes.ts#L1-L98)
- [electron/main/index.ts:88-124](file://electron/main/index.ts#L88-L124)
- [app/components/desktop/DesktopAccountModal.tsx:42-88](file://app/components/desktop/DesktopAccountModal.tsx#L42-L88)
- [app/components/header/AccountStatusBar.client.tsx:1-31](file://app/components/header/AccountStatusBar.client.tsx#L1-L31)

## Dependency Analysis
Key dependencies include:
- React Router v8 for routing and SSR/CSR lifecycle.
- Nanostores and Zustand for reactive state.
- DOMPurify and rehype-sanitize for content sanitization.
- WebSocket and xterm for terminal and streaming.
- Electron and electron-builder for desktop packaging.

```mermaid
graph TB
RR["react-router"] --> App["App Shell"]
Nano["nanostores"] --> Stores["Stores"]
Zustand["zustand"] --> Stores
Purify["dompurify"] --> Content["Content Rendering"]
WS["ws"] --> Streams["Realtime Streams"]
Electron["electron"] --> Desktop["Desktop App"]
```

**Diagram sources**
- [package.json:64-167](file://package.json#L64-L167)

**Section sources**
- [package.json:64-167](file://package.json#L64-L167)

## Performance Considerations
- Client-side caching:
  - Chat snapshots and messages cached in memory with WeakMap scoping per database scope; invalidation on write.
  - localStorage helpers provide safe read/write with error handling.
  - GitHub cache manager tracks entries, sizes, timestamps, and supports clearing/expiring compacting.
- Streaming parsing:
  - Efficient line-by-line parsing of streaming events minimizes allocations.
- Web Vitals and background tasks:
  - Observe performance metrics and preboot WebContainer to reduce cold start latency.
- Rate limiting:
  - Protects backend resources and reduces unnecessary work during bursts.

**Section sources**
- [app/lib/persistence/chatCache.ts:44-91](file://app/lib/persistence/chatCache.ts#L44-L91)
- [app/lib/persistence/localStorage.ts:1-28](file://app/lib/persistence/localStorage.ts#L1-L28)
- [app/components/@settings/tabs/github/components/GitHubCacheManager.tsx:41-291](file://app/components/@settings/tabs/github/components/GitHubCacheManager.tsx#L41-L291)
- [app/root.tsx:124-157](file://app/root.tsx#L124-L157)
- [app/lib/security.ts:1-91](file://app/lib/security.ts#L1-L91)

## Troubleshooting Guide
- Authentication issues:
  - Ensure background auth refresh runs after bridge initialization.
  - Verify logout clears client session and redirects appropriately.
- Rate limiting and CORS:
  - Confirm trusted client IP configuration; otherwise rate limiter returns unavailable.
  - Check allowed origins and Electron loopback allowances.
- WebSocket connectivity:
  - Inspect reconnect attempts and pending input replay.
  - Handle close codes and avoid duplicate subscriptions.
- Logging and diagnostics:
  - Use structured logs for API requests and auth events to trace failures.

**Section sources**
- [app/components/header/AccountStatusBar.client.tsx:1-31](file://app/components/header/AccountStatusBar.client.tsx#L1-L31)
- [app/lib/security.ts:96-141](file://app/lib/security.ts#L96-L141)
- [app/lib/security.ts:203-254](file://app/lib/security.ts#L203-L254)
- [app/lib/runtime/docker-workspace-client.ts:424-467](file://app/lib/runtime/docker-workspace-client.ts#L424-L467)
- [app/lib/stores/logs.ts:178-223](file://app/lib/stores/logs.ts#L178-L223)

## Conclusion
Code.Art combines React Router v8 file-based routing, modular components, and reactive stores to deliver a cohesive developer workspace. Security is enforced centrally with rate limiting, CORS validation, and sanitized error handling. Real-time features rely on robust WebSocket streams, while the desktop layer integrates securely via IPC. Caching strategies and performance monitoring help maintain responsiveness. The planned plugin architecture introduces strict capability boundaries, transactional lifecycle management, and granular grants to ensure safe extensibility.