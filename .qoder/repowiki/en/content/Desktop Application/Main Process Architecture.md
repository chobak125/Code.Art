# Main Process Architecture

<cite>
**Referenced Files in This Document**
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/main/ui/menu.ts](file://electron/main/ui/menu.ts)
- [electron/main/ui/window.ts](file://electron/main/ui/window.ts)
- [electron/main/utils/constants.ts](file://electron/main/utils/constants.ts)
- [electron/main/utils/serve.ts](file://electron/main/utils/serve.ts)
- [electron/main/utils/cookie.ts](file://electron/main/utils/cookie.ts)
- [electron/main/utils/vite-server.ts](file://electron/main/utils/vite-server.ts)
- [electron/main/utils/store.ts](file://electron/main/utils/store.ts)
- [electron/main/utils/safe-vault.ts](file://electron/main/utils/safe-vault.ts)
- [electron/preload/index.ts](file://electron/preload/index.ts)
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
This document explains the Electron main process architecture for the desktop application. It covers application lifecycle, window creation and configuration, menu setup, global state management, security model (IPC validation, trusted sender verification, workspace directory access controls), server build loading, HTTP protocol handling, cookie persistence, error handling, logging, development versus production behavior, memory management, process cleanup, and graceful shutdown procedures.

## Project Structure
The main process lives under `electron/main`. The preload script exposes a narrow API to the renderer. Utilities encapsulate storage, cookies, asset serving, Vite dev server integration, and constants. UI helpers create the main window and set up the application menu.

```mermaid
graph TB
A["Main Entry<br/>electron/main/index.ts"] --> B["Window Creation<br/>electron/main/ui/window.ts"]
A --> C["Menu Setup<br/>electron/main/ui/menu.ts"]
A --> D["Server Build Loader<br/>electron/main/utils/serve.ts"]
A --> E["Cookie Manager<br/>electron/main/utils/cookie.ts"]
A --> F["Vite Dev Server<br/>electron/main/utils/vite-server.ts"]
A --> G["Store & Vault<br/>electron/main/utils/store.ts<br/>electron/main/utils/safe-vault.ts"]
H["Preload Bridge<br/>electron/preload/index.ts"] --> A
```

**Diagram sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)
- [electron/main/ui/menu.ts:1-80](file://electron/main/ui/menu.ts#L1-L80)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)
- [electron/main/utils/cookie.ts:1-41](file://electron/main/utils/cookie.ts#L1-L41)
- [electron/main/utils/vite-server.ts:1-45](file://electron/main/utils/vite-server.ts#L1-L45)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

**Section sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)
- [electron/main/ui/menu.ts:1-80](file://electron/main/ui/menu.ts#L1-L80)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)
- [electron/main/utils/cookie.ts:1-41](file://electron/main/utils/cookie.ts#L1-L41)
- [electron/main/utils/vite-server.ts:1-45](file://electron/main/utils/vite-server.ts#L1-L45)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

## Core Components
- Application bootstrap and lifecycle: initializes paths, logs, IPC handlers, protocol handler, and window.
- Window manager: creates BrowserWindow with secure defaults, navigation guards, bounds persistence, and dev tools in development.
- Menu system: builds application menu and forwards actions to the renderer via IPC events.
- Store and vault: encrypted local store keyed by machine identity; optional OS-level encryption for secrets.
- Cookie manager: persists session cookies across restarts and injects them into requests.
- Asset and server build loader: serves static assets and runs React Router server build in production.
- Vite dev server: starts a dev server during development and closes it on quit.

Key responsibilities are implemented in the files listed above.

**Section sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)
- [electron/main/ui/menu.ts:1-80](file://electron/main/ui/menu.ts#L1-L80)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/main/utils/cookie.ts:1-41](file://electron/main/utils/cookie.ts#L1-L41)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)
- [electron/main/utils/vite-server.ts:1-45](file://electron/main/utils/vite-server.ts#L1-L45)

## Architecture Overview
The main process bootstraps Electron, sets up secure IPC handlers, registers an HTTP protocol handler that proxies or serves content depending on environment, and creates the main window. The preload bridge exposes a minimal API surface to the renderer.

```mermaid
sequenceDiagram
participant App as "Electron App"
participant Main as "Main Process<br/>index.ts"
participant Serve as "Asset/Router<br/>serve.ts"
participant Vite as "Vite Dev Server<br/>vite-server.ts"
participant Win as "BrowserWindow<br/>window.ts"
participant Preload as "Preload<br/>preload/index.ts"
App->>Main : app.whenReady()
Main->>Main : initCookies()
Main->>Serve : loadServerBuild()
Main->>Main : registerDesktopIpcHandlers()
alt Development
Main->>Vite : initViteServer()
Vite-->>Main : listen()
Main->>Win : createWindow(dev URL)
else Production
Main->>Win : createWindow(local server URL)
end
Win->>Preload : load preload script
Preload-->>Main : codeartDesktop API available
Main->>Main : setupMenu(win)
```

**Diagram sources**
- [electron/main/index.ts:518-639](file://electron/main/index.ts#L518-L639)
- [electron/main/utils/serve.ts:10-35](file://electron/main/utils/serve.ts#L10-L35)
- [electron/main/utils/vite-server.ts:7-15](file://electron/main/utils/vite-server.ts#L7-L15)
- [electron/main/ui/window.ts:6-73](file://electron/main/ui/window.ts#L6-L73)
- [electron/preload/index.ts:18-101](file://electron/preload/index.ts#L18-L101)

## Detailed Component Analysis

### Application Lifecycle Management
- Path configuration: Sets app data, user data, session data, and logs under a controlled root path derived from environment.
- Global error logging: Hooks uncaught exceptions and unhandled rejections to console.
- Readiness: Waits for `app.whenReady()` before initializing cookies, IPC handlers, protocol handler, and window.
- Activation: Recreates window if none exist on macOS activation.
- Quit behavior: Quits on all windows closed except macOS where it remains active.

```mermaid
flowchart TD
Start(["App Start"]) --> Paths["Set APP_PATH_ROOT and paths"]
Paths --> Ready{"app.whenReady()"}
Ready --> Cookies["initCookies()"]
Cookies --> Handlers["registerDesktopIpcHandlers()"]
Handlers --> Protocol["protocol.handle('http')"]
Protocol --> Mode{"isDev?"}
Mode --> |Yes| Vite["initViteServer() + listen()"]
Mode --> |No| Local["Use localhost DEFAULT_PORT"]
Vite --> CreateWin["createWindow(rendererURL)"]
Local --> CreateWin
CreateWin --> Menu["setupMenu(win)"]
Menu --> End(["Running"])
```

**Diagram sources**
- [electron/main/index.ts:45-68](file://electron/main/index.ts#L45-L68)
- [electron/main/index.ts:518-639](file://electron/main/index.ts#L518-L639)
- [electron/main/utils/constants.ts:1-5](file://electron/main/utils/constants.ts#L1-L5)

**Section sources**
- [electron/main/index.ts:33-68](file://electron/main/index.ts#L33-L68)
- [electron/main/index.ts:641-652](file://electron/main/index.ts#L641-L652)

### Window Creation and Configuration
- Secure defaults: contextIsolation enabled, nodeIntegration disabled, sandbox enabled, preload script loaded.
- Navigation guard: Prevents navigation outside the renderer origin and opens external links in the OS browser.
- Bounds persistence: Saves window bounds on move/resize.
- Dev tools: Opens DevTools automatically in development.

```mermaid
classDiagram
class Window {
+createWindow(rendererURL)
-boundsListener()
}
class Store {
+get(key)
+set(key, value)
}
Window --> Store : "persist bounds"
```

**Diagram sources**
- [electron/main/ui/window.ts:6-73](file://electron/main/ui/window.ts#L6-L73)
- [electron/main/utils/store.ts:10-13](file://electron/main/utils/store.ts#L10-L13)

**Section sources**
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)

### Menu Setup
- Builds a native application menu with standard editing/viewing/navigation items.
- Custom actions forward to the renderer via IPC events such as selecting a workspace folder or showing about information.

```mermaid
flowchart LR
Menu["Application Menu"] --> SelectWS["Select Workspace Folder"]
Menu --> About["About Dialog"]
SelectWS --> Renderer["Renderer IPC Event"]
About --> Renderer
```

**Diagram sources**
- [electron/main/ui/menu.ts:3-79](file://electron/main/ui/menu.ts#L3-L79)

**Section sources**
- [electron/main/ui/menu.ts:1-80](file://electron/main/ui/menu.ts#L1-L80)

### Global State Management
- Encrypted store: Uses `electron-store` with a per-machine encryption key derived from hostname and username.
- Vault: Optional OS-level encryption for sensitive values like tokens and API keys. Plain legacy entries are migrated out.

```mermaid
classDiagram
class Store {
+get(key)
+set(key, value)
+delete(key)
}
class SafeVault {
+saveVaultSecret(key, value)
+readVaultSecret(key)
+saveLocalApiKeys(keys)
+readLocalApiKeys()
}
SafeVault --> Store : "persists encrypted values"
```

**Diagram sources**
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)

**Section sources**
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)

### Security Model
- Trusted sender validation: Every IPC handler calls a helper that verifies the request originates from the main window’s main frame.
- Workspace directory access control: All file operations require a previously selected workspace directory and use a safe path resolver that prevents traversal and symlink escapes.
- Remote server normalization: Desktop server URLs must be HTTPS or loopback HTTP; tokens are stored securely and injected only for configured origins.
- Request header injection: For configured remote origins, the main process adds client identification and authorization headers.

```mermaid
flowchart TD
IPC["IPC Handler"] --> Trust{"Trusted Sender?"}
Trust --> |No| Deny["Throw Error"]
Trust --> |Yes| Validate["Validate Payload"]
Validate --> WS{"Workspace Dir Granted?"}
WS --> |No| Deny
WS --> |Yes| SafePath["resolveSafeLocalPath()"]
SafePath --> FileOp["fs.readFile/writeFile/deleteFile"]
```

**Diagram sources**
- [electron/main/index.ts:75-96](file://electron/main/index.ts#L75-L96)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)

**Section sources**
- [electron/main/index.ts:75-96](file://electron/main/index.ts#L75-L96)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)

### Server Build Loading Mechanism
- In development, the server build is not required; the dev server handles rendering.
- In production, the main process dynamically imports the built server entry and uses it to create a request handler for the React Router server.

```mermaid
flowchart TD
Load["loadServerBuild()"] --> Dev{"isDev?"}
Dev --> |Yes| Skip["Return undefined"]
Dev --> |No| Import["Dynamic import build/server/index.js"]
Import --> Use["createRequestHandler(serverBuild)"]
```

**Diagram sources**
- [electron/main/utils/serve.ts:10-35](file://electron/main/utils/serve.ts#L10-L35)
- [electron/main/index.ts:589-595](file://electron/main/index.ts#L589-L595)

**Section sources**
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)
- [electron/main/index.ts:542-595](file://electron/main/index.ts#L542-L595)

### Protocol Handling for HTTP Requests
- Registers a custom `http` protocol handler.
- Proxies `/api/` and `/preview/` requests to the configured remote server when running on the local desktop origin.
- Serves static assets from the production build directory.
- Injects persisted cookies into requests and stores new cookies back to the store.
- Falls back to fetching the original request in development.

```mermaid
sequenceDiagram
participant Client as "Renderer"
participant Main as "Main Process"
participant Proxy as "Remote Server"
participant Assets as "Static Assets"
participant Router as "React Router Server"
Client->>Main : http : //localhost : 5173/api/...
Main->>Main : Check local desktop origin
alt Remote configured
Main->>Proxy : Forward request with headers
Proxy-->>Main : Response
Main-->>Client : Response
else Static asset
Main->>Assets : serveAsset(req)
Assets-->>Main : Response or undefined
alt Found
Main-->>Client : Response
else Not found
Main->>Router : createRequestHandler(req)
Router-->>Main : Response
Main-->>Client : Response
end
end
```

**Diagram sources**
- [electron/main/index.ts:544-604](file://electron/main/index.ts#L544-L604)
- [electron/main/utils/serve.ts:38-72](file://electron/main/utils/serve.ts#L38-L72)

**Section sources**
- [electron/main/index.ts:544-604](file://electron/main/index.ts#L544-L604)

### Cookie Management
- On startup, loads any previously stored cookies and sets them in the default session.
- During request handling, reads current session cookies, attaches them to outgoing requests, and persists them back to the store.

```mermaid
flowchart TD
Init["initCookies()"] --> Load["Load stored cookies"]
Load --> Set["session.cookies.set(cookie)"]
Handle["HTTP Handler"] --> Get["session.defaultSession.cookies.get({})"]
Get --> Attach["req.headers.Cookie = ..."]
Attach --> Persist["storeCookies(cookies)"]
```

**Diagram sources**
- [electron/main/utils/cookie.ts:8-40](file://electron/main/utils/cookie.ts#L8-L40)
- [electron/main/index.ts:582-587](file://electron/main/index.ts#L582-L587)

**Section sources**
- [electron/main/utils/cookie.ts:1-41](file://electron/main/utils/cookie.ts#L1-L41)
- [electron/main/index.ts:582-587](file://electron/main/index.ts#L582-L587)

### Error Handling Strategies and Logging
- Uncaught exceptions and unhandled rejections are logged to console.
- Failed URL loads and failed asset stat operations log errors.
- Server build import failures are caught and logged without crashing the app.
- HTTP handler wraps errors in a 500 response with stack or message.

```mermaid
flowchart TD
Catch["Uncaught Exception / Rejection"] --> Log["console.log(...)"]
FailLoad["did-fail-load"] --> Log
BuildFail["loadServerBuild catch"] --> Log
HttpErr["HTTP handler catch"] --> Resp["Response 500 with error info"]
```

**Diagram sources**
- [electron/main/index.ts:37-43](file://electron/main/index.ts#L37-L43)
- [electron/main/index.ts:596-603](file://electron/main/index.ts#L596-L603)
- [electron/main/utils/serve.ts:26-34](file://electron/main/utils/serve.ts#L26-L34)
- [electron/main/ui/window.ts:50-56](file://electron/main/ui/window.ts#L50-L56)

**Section sources**
- [electron/main/index.ts:37-43](file://electron/main/index.ts#L37-L43)
- [electron/main/index.ts:596-603](file://electron/main/index.ts#L596-L603)
- [electron/main/utils/serve.ts:26-34](file://electron/main/utils/serve.ts#L26-L34)
- [electron/main/ui/window.ts:50-56](file://electron/main/ui/window.ts#L50-L56)

### Development vs Production Mode Differences
- Development:
  - Initializes a Vite dev server and loads the renderer from its URL.
  - Automatically opens DevTools.
  - Does not load the server build; fetches requests directly.
- Production:
  - Loads the server build and uses React Router server to handle requests.
  - Serves static assets from the build directory.
  - Attaches cookies to requests and persists new cookies.

```mermaid
flowchart TD
Mode{"isDev?"} --> |Yes| Dev["initViteServer(), open DevTools, fetch(req)"]
Mode --> |No| Prod["loadServerBuild(), serveAsset(), createRequestHandler()"]
```

**Diagram sources**
- [electron/main/utils/constants.ts:1-5](file://electron/main/utils/constants.ts#L1-L5)
- [electron/main/index.ts:606-620](file://electron/main/index.ts#L606-L620)
- [electron/main/index.ts:562-595](file://electron/main/index.ts#L562-L595)
- [electron/main/ui/window.ts:62-64](file://electron/main/ui/window.ts#L62-L64)

**Section sources**
- [electron/main/utils/constants.ts:1-5](file://electron/main/utils/constants.ts#L1-L5)
- [electron/main/index.ts:606-620](file://electron/main/index.ts#L606-L620)
- [electron/main/index.ts:562-595](file://electron/main/index.ts#L562-L595)
- [electron/main/ui/window.ts:62-64](file://electron/main/ui/window.ts#L62-L64)

### Memory Management, Process Cleanup, and Graceful Shutdown
- Vite dev server cleanup: On `before-quit`, attempts to close the Vite server gracefully and then exits the app.
- Child process tracking: Codex execution processes are tracked in maps to support abort and replay functionality.
- Journal persistence: Execution snapshots are written atomically using temp files and rename, with queued writes to avoid concurrent corruption.
- Resource limits: Snapshot walks limit total bytes and number of files to prevent excessive memory usage.

```mermaid
flowchart TD
Quit["before-quit"] --> CloseVite["viteServer.close()"]
CloseVite --> Exit["app.exit()"]
Run["spawnCodexExec()"] --> Track["activeCodexProcesses Map"]
Track --> Abort["abortCodexExec(requestId)"]
Snap["Execution Events"] --> Persist["persistDesktopRun(journalDir, snapshot)"]
Walk["Snapshot walk"] --> Limits{"files < 250 && bytes < 3MB"}
Limits --> |No| Stop["Stop walking"]
Limits --> |Yes| Continue["Continue walking"]
```

**Diagram sources**
- [electron/main/utils/vite-server.ts:22-42](file://electron/main/utils/vite-server.ts#L22-L42)
- [electron/main/utils/codex-bridge.ts:684-720](file://electron/main/utils/codex-bridge.ts#L684-L720)
- [electron/main/utils/codex-bridge.ts:426-490](file://electron/main/utils/codex-bridge.ts#L426-L490)

**Section sources**
- [electron/main/utils/vite-server.ts:22-42](file://electron/main/utils/vite-server.ts#L22-L42)
- [electron/main/utils/codex-bridge.ts:684-720](file://electron/main/utils/codex-bridge.ts#L684-L720)
- [electron/main/utils/codex-bridge.ts:426-490](file://electron/main/utils/codex-bridge.ts#L426-L490)

### Preload Bridge and Renderer API Surface
- Exposes a minimal API object `codeartDesktop` to the renderer through `contextBridge`.
- Methods include version retrieval, vault operations, continuation sync, Codex CLI status/login/logout, workspace directory selection, file read/write/delete, prompt run/abort/replay, and event subscription.
- Menu events are forwarded to the renderer via dedicated channels.

```mermaid
classDiagram
class CodeArtDesktop {
+isDesktop
+platform
+getAppVersion()
+vault.getApiKeys()
+vault.saveApiKeys(keys)
+vault.getAuth()
+vault.connect(payload)
+vault.disconnect()
+continuation.sync(workspaceId)
+codex.checkStatus()
+codex.login()
+codex.logout()
+codex.getWorkspaceDir()
+codex.selectWorkspaceDir()
+codex.readSnapshot()
+codex.readFile(path)
+codex.writeFile(path, content)
+codex.deleteFile(path)
+codex.runPrompt(payload)
+codex.abort(requestId)
+codex.replay(runId, afterSequence)
+codex.onEvent(callback)
+onMenuEvent(channel, callback)
}
```

**Diagram sources**
- [electron/preload/index.ts:18-101](file://electron/preload/index.ts#L18-L101)

**Section sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

## Dependency Analysis
The main process depends on:
- Electron APIs for app lifecycle, window management, IPC, protocol handling, and session cookies.
- Node filesystem and path utilities for asset serving and safe path resolution.
- React Router server utilities for request handling in production.
- electron-store for encrypted local storage.
- electron safeStorage for optional OS-level secret encryption.
- Vite for development server integration.

```mermaid
graph TB
Main["main/index.ts"] --> UI["ui/window.ts"]
Main --> Menu["ui/menu.ts"]
Main --> Serve["utils/serve.ts"]
Main --> Cookie["utils/cookie.ts"]
Main --> Vite["utils/vite-server.ts"]
Main --> Store["utils/store.ts"]
Main --> Vault["utils/safe-vault.ts"]
Main --> Preload["preload/index.ts"]
```

**Diagram sources**
- [electron/main/index.ts:1-31](file://electron/main/index.ts#L1-L31)
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)
- [electron/main/ui/menu.ts:1-80](file://electron/main/ui/menu.ts#L1-L80)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)
- [electron/main/utils/cookie.ts:1-41](file://electron/main/utils/cookie.ts#L1-L41)
- [electron/main/utils/vite-server.ts:1-45](file://electron/main/utils/vite-server.ts#L1-L45)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

**Section sources**
- [electron/main/index.ts:1-31](file://electron/main/index.ts#L1-L31)

## Performance Considerations
- Snapshot walks enforce limits on file count and total bytes to avoid high memory usage.
- Asset serving streams files instead of loading entire buffers into memory.
- Server build dynamic import avoids bundling server code in development.
- Vite dev server is closed on quit to release ports and resources.
- Atomic writes and queued journal persistence reduce I/O contention and corruption risk.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- If the app fails to start due to missing `APP_PATH_ROOT`, ensure the environment variable is set to an absolute path.
- If IPC calls fail with a trusted sender error, verify the call originates from the main window’s main frame.
- If workspace file operations throw path escape errors, confirm the requested relative path is within the selected workspace directory.
- If remote API calls fail, check that the configured server URL is HTTPS or loopback HTTP and that a valid token exists.
- If cookies are lost after restart, ensure `initCookies()` ran and that the store contains cookie entries.
- If the Vite dev server does not shut down cleanly, inspect the `before-quit` handler and ensure no blocking tasks remain.

**Section sources**
- [electron/main/index.ts:45-68](file://electron/main/index.ts#L45-L68)
- [electron/main/index.ts:75-96](file://electron/main/index.ts#L75-L96)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)
- [electron/main/utils/cookie.ts:8-40](file://electron/main/utils/cookie.ts#L8-L40)
- [electron/main/utils/vite-server.ts:22-42](file://electron/main/utils/vite-server.ts#L22-L42)

## Conclusion
The Electron main process implements a secure, modular architecture with strict IPC validation, controlled workspace access, robust cookie persistence, and clear separation between development and production behaviors. It manages lifecycle events carefully, cleans up resources on quit, and provides a small, auditable API surface through the preload bridge. These patterns improve security, reliability, and maintainability while supporting both developer ergonomics and hardened production deployments.

[No sources needed since this section summarizes without analyzing specific files]