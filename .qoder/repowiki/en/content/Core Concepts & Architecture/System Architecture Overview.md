# System Architecture Overview

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [react-router.config.ts](file://react-router.config.ts)
- [vite.config.ts](file://vite.config.ts)
- [app/root.tsx](file://app/root.tsx)
- [app/entry.client.tsx](file://app/entry.client.tsx)
- [app/entry.server.tsx](file://app/entry.server.tsx)
- [app/routes.ts](file://app/routes.ts)
- [load-context.ts](file://load-context.ts)
- [server/index.mjs](file://server/index.mjs)
- [server/runtime-gateway.mjs](file://server/runtime-gateway.mjs)
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/main/utils/serve.ts](file://electron/main/utils/serve.ts)
- [app/lib/orchestrator/design-direction.ts](file://app/lib/orchestrator/design-direction.ts)
- [shared/canonical-request.ts](file://shared/canonical-request.ts)
- [app/lib/.server/llm/stream-text.ts](file://app/lib/.server/llm/stream-text.ts)
- [app/routes/api.chat.ts](file://app/routes/api.chat.ts)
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

Code.Art is a full-stack AI developer workspace that runs as:

- A React frontend built with React Router v8 and Vite.
- A Node.js backend that serves the application, routes API requests, proxies previews, and manages runtime containers.
- An Electron desktop client that embeds the same server build, provides native IPC handlers, manages local workspaces, and can proxy requests to a remote Code.Art server.

The system uses a three-layer architecture:

| Layer | Responsibility | Primary Implementation |
|---|---|---|
| Frontend | UI, routing, chat, editor, preview, settings, and user interactions | `app/*`, `app/routes.ts`, `app/root.tsx` |
| Backend | SSR, API routes, preview proxying, runtime gateway, static assets, security headers | `server/index.mjs`, `server/runtime-gateway.mjs` |
| Desktop Client | Native process, IPC, vault, workspace sync, Codex execution, asset serving | `electron/main/index.ts`, `electron/main/utils/serve.ts` |

The project supports multiple deployment targets through shared configuration:

- Web development via Vite and React Router dev server.
- Production Node.js server via `server/index.mjs`.
- Cloudflare Workers via Wrangler scripts.
- Electron desktop builds via `electron-builder` and Vite Electron configuration.

**Section sources**
- [package.json:13-58](file://package.json#L13-L58)
- [react-router.config.ts:1-6](file://react-router.config.ts#L1-L6)
- [vite.config.ts:17-252](file://vite.config.ts#L17-L252)

## Project Structure

The repository separates concerns by environment and feature:

```mermaid
graph TB
App["React Application<br/>app/*"]
Routes["File-Based Routes<br/>app/routes.ts"]
Server["Node Server<br/>server/index.mjs"]
Gateway["Runtime Gateway<br/>server/runtime-gateway.mjs"]
Electron["Electron Main Process<br/>electron/main/index.ts"]
Serve["Desktop Asset Loader<br/>electron/main/utils/serve.ts"]
DesignDirection["Design Direction Module<br/>app/lib/orchestrator/design-direction.ts"]
CanonicalRequest["Canonical Request Serializer<br/>shared/canonical-request.ts"]
Config["Build Configuration<br/>vite.config.ts<br/>react-router.config.ts"]
Config --> App
Config --> Server
Config --> Electron
Routes --> App
App --> Server
App --> DesignDirection
DesignDirection --> CanonicalRequest
Server --> Gateway
Electron --> Server
Electron --> Serve
```

**Diagram sources**
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)
- [server/runtime-gateway.mjs:1-800](file://server/runtime-gateway.mjs#L1-L800)
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [shared/canonical-request.ts:110-189](file://shared/canonical-request.ts#L110-L189)
- [vite.config.ts:17-252](file://vite.config.ts#L17-L252)
- [react-router.config.ts:1-6](file://react-router.config.ts#L1-L6)

### Directory Responsibilities

| Path | Purpose |
|---|---|
| `app/` | React components, routes, stores, hooks, styles, types, and utilities |
| `app/routes/` | File-based route modules for pages and API endpoints |
| `app/lib/` | Shared libraries including services, stores, orchestrator, persistence, and runtime helpers |
| `server/` | Node.js HTTP server, request listener, preview proxy, and runtime gateway |
| `electron/` | Electron main process, preload script, menu, window management, and desktop utilities |
| `scripts/` | Build, performance, bundle analysis, and environment setup scripts |
| `deploy/` | Docker, Nginx, Caddy, backup, and restore configurations |
| `tests/` | Unit, integration, performance, and end-to-end tests |

**Section sources**
- [package.json:1-247](file://package.json#L1-L247)
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)

## Core Components

### React Router v8 File-Based Routing

The application uses React Router v8 with file-based routing. The explicit route configuration avoids CommonJS dependency issues during the ESM config runner while preserving flat URL paths.

Key routing characteristics:

- Pages are defined under `app/routes/*.tsx`.
- API endpoints are defined under `app/routes/api.*.ts`.
- Nested routes use children arrays.
- Dynamic segments use `$id` or `$runId` naming conventions.
- The root layout is exported from `app/root.tsx`.

```mermaid
flowchart TD
Root["Root Layout<br/>app/root.tsx"]
Index["Home Route<br/>routes/_index.tsx"]
ChatHome["Chat Home<br/>routes/chat-home.tsx"]
ChatById["Chat By ID<br/>routes/chat.$id.tsx"]
Git["Git Page<br/>routes/git.tsx"]
Login["Login Page<br/>routes/login.tsx"]
ApiRoutes["API Routes<br/>routes/api.*.ts"]
Root --> Index
Index --> ChatHome
Index --> ChatById
Root --> Git
Root --> Login
Root --> ApiRoutes
```

**Diagram sources**
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)

**Section sources**
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)

### Deterministic Visual Identity Generation

The design direction module generates a deterministic visual identity per project using FNV-1a hashing over the normalized prompt, detected domain, and optional seed. The generated identity includes layout, typography, palette, shape, background, motion, and density directives. It is persisted in browser localStorage under the key `codeart.designDirection.v1` so follow-up turns stay visually consistent.

The generation pipeline:

1. Normalize the prompt by lowercasing, removing zero-width characters, collapsing whitespace, and truncating to 2000 characters.
2. Detect the project domain when not explicitly provided.
3. Compute an FNV-1a hash over the normalized prompt, domain, and seed.
4. Select curated options using affinity-aware selection with deterministic indices.
5. Optionally override primary and accent colors when the user supplies hex swatches.
6. Persist the resulting `DesignDirection` object alongside the source prompt length.
7. Upgrade weak identities when a short initial prompt is later replaced by a detailed one.

```mermaid
flowchart TD
Prompt["User Prompt"]
Normalize["Normalize Prompt"]
Domain["Detect Domain"]
Hash["FNV-1a Hash"]
Affinity["Affinity-Aware Selection"]
Options["Curated Options"]
Persist["localStorage<br/>codeart.designDirection.v1"]
Render["renderDesignDirectionBlock"]
Inject["Canonical Request<br/>designDirection"]
Prompt --> Normalize
Normalize --> Domain
Domain --> Hash
Hash --> Affinity
Options --> Affinity
Affinity --> Persist
Persist --> Render
Render --> Inject
```

**Diagram sources**
- [app/lib/orchestrator/design-direction.ts:344-473](file://app/lib/orchestrator/design-direction.ts#L344-L473)
- [app/lib/orchestrator/design-direction.ts:507-581](file://app/lib/orchestrator/design-direction.ts#L507-L581)
- [shared/canonical-request.ts:114-119](file://shared/canonical-request.ts#L114-L119)

The stored structure tracks both the locked `DesignDirection` and the original prompt length. Weak entries created from prompts shorter than 60 characters are regenerated once a longer prompt arrives. Explicit resets remove the stored entry, and read-only access is available for synthetic turns that must reuse an existing identity without generating a new one.

**Section sources**
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)

### Server-Side Rendering Setup

SSR is enabled through React Router configuration and Vite configuration. The server entry point renders the React tree into a readable stream and sets required headers for cross-origin isolation.

SSR behavior includes:

- Full HTML rendering for bots and SPA mode.
- Streaming response body.
- Cross-Origin-Embedder-Policy set to `credentialless`.
- Cross-Origin-Opener-Policy set to `same-origin`.
- Error handling that updates the response status code.

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Server as "Node Server"
participant Router as "React Router"
participant Entry as "Server Entry"
Browser->>Server : HTTP Request
Server->>Router : createRequestListener
Router->>Entry : handleRequest
Entry->>Entry : renderToReadableStream
Entry-->>Router : HTML Stream
Router-->>Server : Response with Headers
Server-->>Browser : HTML Response
```

**Diagram sources**
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [server/index.mjs:137-210](file://server/index.mjs#L137-L210)

**Section sources**
- [react-router.config.ts:1-6](file://react-router.config.ts#L1-L6)
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)

### Client Hydration

The client entry hydrates the server-rendered HTML using React DOM's `hydrateRoot`. It also clears locks and initializes the hydrated router.

Hydration flow:

1. Import hydration utilities.
2. Start a React transition.
3. Hydrate the root document.
4. Initialize application state and stores.

**Section sources**
- [app/entry.client.tsx:1-9](file://app/entry.client.tsx#L1-L9)

### Electron Desktop Client

The Electron main process loads the server build, serves static assets, handles IPC calls, manages workspace synchronization, and proxies requests to a remote Code.Art server when configured.

Desktop responsibilities include:

- Loading the compiled server build.
- Serving built client assets.
- Registering secure IPC handlers.
- Managing local workspace directories.
- Synchronizing workspace snapshots with the remote server.
- Running Codex execution processes.
- Injecting authentication headers for remote API calls.

```mermaid
sequenceDiagram
participant Renderer as "Renderer Process"
participant Main as "Electron Main"
participant Vault as "Local Vault"
participant Remote as "Remote CodeArt Server"
participant Workspace as "Local Workspace"
Renderer->>Main : IPC call
Main->>Vault : Read or write secret
Main->>Workspace : Read or write file
Main->>Remote : Proxy API request
Remote-->>Main : API response
Main-->>Renderer : IPC result
```

**Diagram sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)

**Section sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)

## Architecture Overview

The system follows a layered architecture where each layer has clear boundaries and integration points.

```mermaid
graph TB
subgraph "Frontend Layer"
ReactApp["React Application"]
Router["React Router v8"]
Stores["Client Stores"]
Components["Feature Components"]
DesignDirection["Design Direction Module"]
end
subgraph "Backend Layer"
HttpServer["Node HTTP Server"]
ApiRoutes["API Route Handlers"]
PreviewProxy["Preview Proxy"]
RuntimeGateway["Runtime Gateway"]
StaticAssets["Static Asset Server"]
StreamText["LLM Stream Builder"]
end
subgraph "Desktop Layer"
ElectronMain["Electron Main Process"]
IpcBridge["IPC Bridge"]
LocalVault["Local Vault"]
WorkspaceSync["Workspace Sync"]
CodexRunner["Codex Runner"]
end
subgraph "External Systems"
Database["Database"]
Docker["Docker Containers"]
RemoteServer["Remote CodeArt Server"]
Storage["File System"]
LocalStorage["Browser localStorage"]
end
ReactApp --> Router
Router --> ApiRoutes
Components --> Stores
Components --> DesignDirection
DesignDirection --> LocalStorage
ApiRoutes --> HttpServer
HttpServer --> PreviewProxy
HttpServer --> RuntimeGateway
HttpServer --> StaticAssets
StreamText --> ApiRoutes
ElectronMain --> IpcBridge
IpcBridge --> LocalVault
IpcBridge --> WorkspaceSync
IpcBridge --> CodexRunner
RuntimeGateway --> Docker
ApiRoutes --> Database
WorkspaceSync --> Storage
ElectronMain --> RemoteServer
```

**Diagram sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)
- [server/runtime-gateway.mjs:1-800](file://server/runtime-gateway.mjs#L1-L800)
- [app/lib/.server/llm/stream-text.ts:260-280](file://app/lib/.server/llm/stream-text.ts#L260-L280)
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)

### Data Flow Between Layers

The data flow follows these patterns:

1. **User Interaction**: React components trigger actions through stores or API calls.
2. **Design Direction Resolution**: The frontend resolves or regenerates a deterministic visual identity per project and persists it under `codeart.designDirection.v1`.
3. **API Communication**: Client calls `/api/*` endpoints handled by route files, optionally including the rendered design direction block.
4. **Server Processing**: Node server applies security headers, handles CORS, and routes to appropriate handlers.
5. **System Prompt Injection**: LLM streaming builders inject the design direction block into build-mode system prompts.
6. **Runtime Operations**: Runtime gateway manages Docker containers, previews, and terminal sessions.
7. **Desktop Integration**: Electron IPC bridges native operations with the renderer process.
8. **Remote Synchronization**: Desktop client synchronizes workspace snapshots with the remote server.

**Section sources**
- [app/lib/orchestrator/design-direction.ts:552-581](file://app/lib/orchestrator/design-direction.ts#L552-L581)
- [shared/canonical-request.ts:114-119](file://shared/canonical-request.ts#L114-L119)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)
- [server/index.mjs:86-135](file://server/index.mjs#L86-L135)
- [server/runtime-gateway.mjs:420-596](file://server/runtime-gateway.mjs#L420-L596)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)

## Detailed Component Analysis

### React Application Layer

The React application layer consists of the root layout, entry points, route definitions, and the design direction module.

#### Root Layout and Theme Management

The root layout manages theme attributes, global styles, toast notifications, and application initialization. It sets up the HTML structure with proper metadata and scripts.

Key features:

- Theme store integration for dark/light mode.
- Inline theme script for pre-hydration theme setting.
- Global toast container with custom icons.
- Scroll restoration and script injection.
- Performance metrics collection and WebContainer preboot.

#### Client and Server Entry Points

The client entry hydrates the application using React DOM's hydration API. The server entry renders the React tree to a readable stream and sets cross-origin isolation headers required for WebContainer functionality.

#### Environment Context Augmentation

The load context file augments React Router's `RouterContextProvider` to include Cloudflare environment context. This allows route loaders and actions to access platform-specific environment variables.

```mermaid
classDiagram
class RootLayout {
+links() LinksFunction
+Layout(children) ReactNode
+App() ReactNode
-themeStore
-logStore
}
class ClientEntry {
+hydrateRoot(document, HydratedRouter)
+startTransition(callback)
}
class ServerEntry {
+handleRequest(request, statusCode, headers, context, loadContext)
+renderToReadableStream(element, options)
}
class LoadContext {
+cloudflare BoltCloudflare
}
RootLayout --> ClientEntry : "hydrates"
RootLayout --> ServerEntry : "renders"
LoadContext --> RootLayout : "augments"
```

**Diagram sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/entry.client.tsx:1-9](file://app/entry.client.tsx#L1-L9)
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [load-context.ts:1-18](file://load-context.ts#L1-L18)

**Section sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/entry.client.tsx:1-9](file://app/entry.client.tsx#L1-L9)
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [load-context.ts:1-18](file://load-context.ts#L1-L18)

### Design Direction Orchestration

The design direction module is a dedicated orchestration layer that converts prompt and project context into a locked visual identity. It is consumed by chat flows, canonical request serialization, and LLM system prompt construction.

Key responsibilities:

- Generate deterministic layouts, typography, palettes, shapes, backgrounds, motion, and density.
- Apply domain affinity so similar projects receive compatible but nonidentical directions.
- Honor explicit user color swatches when present.
- Persist the locked identity under `codeart.designDirection.v1`.
- Upgrade weak identities when prompt detail increases.
- Provide read-only access for synthetic turns.
- Render a strict `<design_direction locked="true">` block for downstream consumption.

```mermaid
flowchart TD
Resolve["resolveDesignDirectionForProject"]
Generate["generateDesignDirection"]
Store["readStore / writeStore"]
Render["renderDesignDirectionBlock"]
Canonical["serializeCanonicalRequest"]
SystemPrompt["stream-text system prompt"]
Resolve --> Store
Resolve --> Generate
Generate --> Store
Store --> Resolve
Generate --> Render
Render --> Canonical
Canonical --> SystemPrompt
```

**Diagram sources**
- [app/lib/orchestrator/design-direction.ts:388-473](file://app/lib/orchestrator/design-direction.ts#L388-L473)
- [app/lib/orchestrator/design-direction.ts:479-501](file://app/lib/orchestrator/design-direction.ts#L479-L501)
- [app/lib/orchestrator/design-direction.ts:552-581](file://app/lib/orchestrator/design-direction.ts#L552-L581)
- [shared/canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)

**Section sources**
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [shared/canonical-request.ts:114-119](file://shared/canonical-request.ts#L114-L119)
- [shared/canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)

### Backend Server Layer

The Node.js server handles HTTP requests, serves static assets, proxies previews, and manages runtime operations.

#### Request Processing Pipeline

The server processes requests through a well-defined pipeline:

1. Apply security headers.
2. Handle desktop CORS requests.
3. Check for published app requests.
4. Handle preview requests.
5. Serve static assets.
6. Route to React Router handler.

#### Security Headers and CORS

The server applies comprehensive security headers including content type options, referrer policy, permissions policy, and frame options. Desktop CORS handling allows requests from Electron clients and localhost origins.

#### Preview Proxy System

The preview proxy system handles application previews running in Docker containers. It resolves host ports, sanitizes headers, rewrites URLs, and manages WebSocket connections for terminal sessions.

```mermaid
flowchart TD
Request["HTTP Request"]
Security["Apply Security Headers"]
Cors["Handle Desktop CORS"]
Published["Check Published App"]
Preview["Handle Preview Request"]
Static["Serve Static Assets"]
Router["Route to React Router"]
Error["Handle Errors"]
Request --> Security
Security --> Cors
Cors --> Published
Published --> Preview
Preview --> Static
Static --> Router
Router --> Error
```

**Diagram sources**
- [server/index.mjs:137-210](file://server/index.mjs#L137-L210)

**Section sources**
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)

### Runtime Gateway

The runtime gateway manages Docker containers, preview proxying, and terminal WebSocket connections.

#### Container Management

The gateway creates deterministic container names based on owner keys and workspace IDs. It resolves host ports for containerized applications and manages container lifecycle operations.

#### Preview Request Handling

Preview requests are resolved by parsing URLs and referer headers. The gateway forwards requests to containerized applications, rewrites URLs for proper base paths, and injects inspector scripts.

#### Terminal WebSocket Gateway

The terminal gateway establishes WebSocket connections to Docker containers, manages PTY sessions, and handles terminal resize events. It supports both Python-based PTY and shell fallback modes.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Gateway as "Runtime Gateway"
participant Docker as "Docker Engine"
participant Container as "Application Container"
Client->>Gateway : Preview Request
Gateway->>Gateway : Resolve Owner
Gateway->>Docker : Get Host Port
Docker-->>Gateway : Host Port
Gateway->>Container : Forward Request
Container-->>Gateway : Response
Gateway-->>Client : Rewritten Response
```

**Diagram sources**
- [server/runtime-gateway.mjs:420-596](file://server/runtime-gateway.mjs#L420-L596)

**Section sources**
- [server/runtime-gateway.mjs:1-800](file://server/runtime-gateway.mjs#L1-L800)

### Desktop Client Layer

The Electron desktop client provides native capabilities and workspace management.

#### IPC Handler Registration

The main process registers secure IPC handlers that validate the sender is from the trusted renderer process. Handlers manage API keys, authentication, workspace operations, and Codex execution.

#### Workspace Synchronization

Workspace synchronization compares local and server snapshots, plans changes, and applies updates safely. It handles conflicts, deletions, and maintains binding state between local and remote workspaces.

#### Asset Serving and Request Routing

In production, the desktop client serves built assets and routes requests through the React Router handler. In development, it proxies to the Vite development server.

```mermaid
stateDiagram-v2
[*] --> Initializing
Initializing --> Ready : "App Ready"
Ready --> Connected : "Connect to Server"
Ready --> Disconnected : "Disconnect"
Connected --> Syncing : "Sync Workspace"
Syncing --> Connected : "Sync Complete"
Syncing --> Conflict : "Conflicts Detected"
Conflict --> Connected : "Resolve Conflicts"
Disconnected --> Connected : "Reconnect"
Connected --> [*] : "Quit"
Disconnected --> [*] : "Quit"
```

**Diagram sources**
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)

**Section sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)

## Dependency Analysis

The system has clear dependency boundaries between layers.

```mermaid
graph TB
subgraph "Frontend Dependencies"
React["React 19"]
Router["React Router 8"]
Vite["Vite 8"]
UnoCSS["UnoCSS"]
Stores["Nanostores/Zustand"]
DesignDirection["Design Direction Module"]
end
subgraph "Backend Dependencies"
Express["@react-router/node"]
Ws["WebSocket Server"]
Pg["PostgreSQL Client"]
Mime["Mime Types"]
StreamText["LLM Stream Builder"]
end
subgraph "Desktop Dependencies"
Electron["Electron 44"]
Log["electron-log"]
Store["electron-store"]
Updater["electron-updater"]
end
subgraph "Shared Dependencies"
Dotenv["dotenv"]
Zod["Zod Validation"]
Isbot["isbot Detection"]
Canonical["Canonical Request Serializer"]
end
React --> Router
Router --> Vite
Vite --> UnoCSS
Router --> Stores
DesignDirection --> Canonical
Express --> Ws
Express --> Pg
Electron --> Log
Electron --> Store
Electron --> Updater
Express --> Dotenv
Router --> Isbot
StreamText --> Canonical
```

**Diagram sources**
- [package.json:64-218](file://package.json#L64-L218)
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [shared/canonical-request.ts:114-189](file://shared/canonical-request.ts#L114-L189)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)

### Build and Development Dependencies

The project uses modern tooling for development and production:

- **Development**: Vite with React Router plugin, UnoCSS, and browser polyfills.
- **Testing**: Vitest for unit tests, Playwright for E2E tests.
- **TypeScript**: Full type checking across all environments.
- **Linting**: ESLint with Prettier for code formatting.
- **Packaging**: Electron Builder for cross-platform desktop builds.

**Section sources**
- [package.json:169-218](file://package.json#L169-L218)

## Performance Considerations

The system implements several performance optimizations:

### Bundle Optimization

- Manual chunk splitting for React, AI SDK, UI libraries, editor, and terminal dependencies.
- CSS code splitting for modular styles.
- Pre-bundling frequently used dependencies.
- Warmup configuration for critical client files.

### Runtime Optimizations

- WebContainer prebooting in background.
- Background refresh for authentication sessions.
- Performance metrics collection and Web Vitals observation.
- Frame rate monitoring and performance tracking.
- Deterministic design direction generation avoids repeated randomization and expensive regeneration when a stored identity exists.

### Server Optimizations

- Static asset caching with immutable headers for assets.
- WebSocket gateway for real-time communication.
- Connection pooling for database operations.
- Graceful shutdown with resource cleanup.

### Desktop Optimizations

- Lazy loading of server build in production.
- Secure IPC validation to prevent unauthorized calls.
- Efficient workspace snapshot comparison and diffing.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Common Issues and Solutions

#### Development Server Problems

- **Chrome 129 Compatibility**: The development server detects Chrome 129 and redirects to a compatibility message. Use Chrome Canary for development.
- **Optimize Dep Outdated**: Pre-bundled dependencies prevent invalidation issues during first page load.
- **Worker Script Issues**: Cross-Origin-Embedder-Policy header ensures worker scripts can load properly.

#### Design Direction Persistence Issues

- **Private Mode Storage**: When localStorage is unavailable, design direction degrades to per-turn generation instead of failing.
- **Weak Prompt Upgrade**: Short initial prompts are regenerated once a longer prompt arrives.
- **Explicit Reset**: Removing the stored entry forces regeneration on the next resolution.
- **Storage Key Version**: The module uses `codeart.designDirection.v1`; schema changes should increment the version rather than mutate existing entries.

#### Desktop Client Issues

- **Workspace Directory Selection**: Ensure the selected directory is absolute and accessible.
- **Remote Server Connection**: Verify HTTPS protocol and valid credentials.
- **IPC Validation Errors**: Only renderer process from trusted origin can call IPC handlers.

#### Preview and Runtime Issues

- **Container Port Resolution**: Docker must be installed and running for preview functionality.
- **Loopback Bridge**: Automatic bridge creation handles localhost binding issues.
- **Terminal Resize**: WebSocket resize commands maintain terminal dimensions.

#### Authentication and Security

- **CORS Configuration**: Desktop clients require specific headers for API access.
- **Session Management**: Cookies and tokens are validated for preview access.
- **Security Headers**: All responses include security headers for protection.

**Section sources**
- [vite.config.ts:254-278](file://vite.config.ts#L254-L278)
- [app/lib/orchestrator/design-direction.ts:534-544](file://app/lib/orchestrator/design-direction.ts#L534-L544)
- [app/lib/orchestrator/design-direction.ts:558-581](file://app/lib/orchestrator/design-direction.ts#L558-L581)
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [server/index.mjs:86-135](file://server/index.mjs#L86-L135)

## Conclusion

Code.Art's system architecture provides a robust foundation for an AI-powered development workspace. The three-layer design with clear separation between frontend, backend, and desktop client enables scalability and maintainability.

Key architectural strengths include:

- **Modular Design**: Clear boundaries between layers with well-defined interfaces.
- **Deterministic Visual Identity**: Per-project design direction generation produces stable, reproducible visual output while still allowing domain-appropriate diversity.
- **Flexible Deployment**: Support for web, cloud workers, and desktop environments.
- **Security Focus**: Comprehensive security headers, CORS handling, and IPC validation.
- **Performance Optimization**: Bundle splitting, caching strategies, runtime optimizations, and deterministic storage-backed generation.
- **Developer Experience**: Hot reload, debugging support, and comprehensive testing infrastructure.

The system successfully balances complexity with usability, providing powerful features while maintaining clean architectural principles. The file-based routing, SSR setup, cross-platform considerations, and deterministic design direction pipeline demonstrate mature engineering practices suitable for enterprise-scale applications.

[No sources needed since this section summarizes without analyzing specific files]