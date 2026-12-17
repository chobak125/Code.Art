# Desktop Application

<cite>
**Referenced Files in This Document**
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/preload/index.ts](file://electron/preload/index.ts)
- [electron/main/ui/window.ts](file://electron/main/ui/window.ts)
- [electron/main/utils/auto-update.ts](file://electron/main/utils/auto-update.ts)
- [electron/main/utils/codex-bridge.ts](file://electron/main/utils/codex-bridge.ts)
- [electron/main/utils/store.ts](file://electron/main/utils/store.ts)
- [electron/main/utils/safe-vault.ts](file://electron/main/utils/safe-vault.ts)
- [shared/workspace-continuation-contract.ts](file://shared/workspace-continuation-contract.ts)
- [package.json](file://package.json)
- [electron-builder.yml](file://electron-builder.yml)
- [electron-update.yml](file://electron-update.yml)
- [scripts/electron-dev.mjs](file://scripts/electron-dev.mjs)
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
10. [Appendices](#appendices)

## Introduction
This document explains the Electron-based Desktop Application architecture, focusing on main process lifecycle, window management, IPC security model, native file system access, Codex CLI integration, local workspace synchronization, auto-updates, packaging, installation, development workflow, and troubleshooting. It is written for both developers and advanced users who need to understand how the desktop app integrates with the server, manages local workspaces safely, and performs secure updates.

## Project Structure
The desktop application is organized into three primary areas:
- Main process: entry point, IPC handlers, menu, window creation, protocol handling, and update logic.
- Preload script: a minimal bridge exposing a typed API surface to the renderer via context isolation.
- Shared contracts: TypeScript types and utilities used by both main and shared layers for workspace continuation and execution products.

```mermaid
graph TB
subgraph "Electron Main"
M["Main Entry<br/>index.ts"]
W["Window Manager<br/>ui/window.ts"]
U["Auto Update<br/>utils/auto-update.ts"]
S["Store & Vault<br/>utils/store.ts<br/>utils/safe-vault.ts"]
C["Codex Bridge<br/>utils/codex-bridge.ts"]
end
subgraph "Renderer"
R["React App (Vite/Router)"]
end
subgraph "Preload"
P["Preload Bridge<br/>preload/index.ts"]
end
subgraph "Shared Contracts"
T["Workspace Continuation Contract<br/>shared/workspace-continuation-contract.ts"]
end
M --> W
M --> U
M --> S
M --> C
M --> |IPC| P
P --> |Exposes API| R
M --> |Uses| T
```

**Diagram sources**
- [electron/main/index.ts:1-635](file://electron/main/index.ts#L1-L635)
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)
- [electron/main/utils/auto-update.ts:1-111](file://electron/main/utils/auto-update.ts#L1-L111)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/main/utils/codex-bridge.ts:1-937](file://electron/main/utils/codex-bridge.ts#L1-L937)
- [electron/preload/index.ts:1-85](file://electron/preload/index.ts#L1-L85)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)

**Section sources**
- [electron/main/index.ts:1-635](file://electron/main/index.ts#L1-L635)
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)
- [electron/main/utils/auto-update.ts:1-111](file://electron/main/utils/auto-update.ts#L1-L111)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/main/utils/codex-bridge.ts:1-937](file://electron/main/utils/codex-bridge.ts#L1-L937)
- [electron/preload/index.ts:1-85](file://electron/preload/index.ts#L1-L85)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)

## Core Components
- Main process entrypoint initializes paths, logging, protocol handlers, Vite dev server, IPC handlers, window creation, and optional auto-updater.
- Window manager configures preload, context isolation, sandboxing, external link handling, navigation restrictions, and DevTools in development.
- Preload exposes a narrow API surface to the renderer using `contextBridge`, including vault operations, Codex CLI commands, workspace snapshot/file operations, and event subscriptions.
- Safe storage uses OS-level encryption for secrets and an encrypted store for settings.
- Workspace continuation contract defines manifests, conflict planning, secret path filtering, and safe relative path normalization.
- Auto-updater integrates electron-updater with user prompts, periodic checks, and custom configuration.

**Section sources**
- [electron/main/index.ts:1-635](file://electron/main/index.ts#L1-L635)
- [electron/main/ui/window.ts:1-74](file://electron/main/ui/window.ts#L1-L74)
- [electron/preload/index.ts:1-85](file://electron/preload/index.ts#L1-L85)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [shared/workspace-continuation-contract.ts:1-143](file://shared/workspace-continuation-contract.ts#L1-L143)
- [electron/main/utils/auto-update.ts:1-111](file://electron/main/utils/auto-update.ts#L1-L111)

## Architecture Overview
The desktop app follows a strict separation between renderer and main processes:
- Renderer runs React code served by Vite or static assets.
- Preload bridges a small set of IPC channels to the main process.
- Main process validates sender origin, enforces workspace boundaries, performs secure file operations, spawns Codex CLI, and proxies authenticated requests to the configured remote server.

```mermaid
sequenceDiagram
participant UI as "Renderer UI"
participant PL as "Preload Bridge"
participant MP as "Main Process"
participant FS as "Local File System"
participant CL as "Codex CLI"
participant SRV as "Remote Server"
UI->>PL : call codeartDesktop.codex.runPrompt(...)
PL->>MP : ipcRenderer.invoke('codeart : codex : run', payload)
MP->>MP : requireTrustedDesktopSender()
MP->>FS : resolveSafeLocalPath(workspaceDir, relativePath)
MP->>CL : spawn codex exec with args
CL-->>MP : stdout/stderr events
MP-->>UI : win.webContents.send('codeart : codex : event', evt)
UI->>PL : codeartDesktop.continuation.sync(workspaceId)
PL->>MP : invoke 'codeart : continuation : sync'
MP->>SRV : fetch snapshot + push continue-push
SRV-->>MP : snapshot + appliedPaths/conflicts
MP->>FS : applyLocalWorkspaceContinuation(files, deletePaths)
MP-->>UI : {appliedCount, conflicts, deletePaths}
```

**Diagram sources**
- [electron/preload/index.ts:18-84](file://electron/preload/index.ts#L18-L84)
- [electron/main/index.ts:109-442](file://electron/main/index.ts#L109-L442)
- [electron/main/utils/codex-bridge.ts:722-800](file://electron/main/utils/codex-bridge.ts#L722-L800)
- [shared/workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)

## Detailed Component Analysis

### Main Process Lifecycle and IPC Security
- Initializes app paths, logs uncaught exceptions, sets up protocol handler for HTTP, loads server build, and serves assets or proxies requests to the configured remote server.
- Validates every IPC request through `requireTrustedDesktopSender`, ensuring it originates from the main frame of the active main window.
- Normalizes and validates server URLs; only HTTPS is allowed except for loopback HTTP during development.
- Registers IPC handlers for:
  - Version retrieval
  - Vault operations (API keys, auth connect/disconnect)
  - Codex CLI status, login/logout, workspace directory selection, snapshot read, file CRUD, run/abort/replay
  - Workspace continuation sync with conflict detection and atomic writes

```mermaid
flowchart TD
Start(["App Ready"]) --> Init["Initialize Paths, Logging, Protocol Handler"]
Init --> LoadBuild["Load Server Build"]
LoadBuild --> RegisterHandlers["Register IPC Handlers"]
RegisterHandlers --> CreateWin["Create BrowserWindow with Preload"]
CreateWin --> Menu["Setup Menu"]
Menu --> CheckUpdate{"CODEART_ENABLE_AUTO_UPDATE?"}
CheckUpdate --> |Yes| SetupUpdater["setupAutoUpdater()"]
CheckUpdate --> |No| Idle["Idle"]
SetupUpdater --> Idle
```

**Diagram sources**
- [electron/main/index.ts:45-68](file://electron/main/index.ts#L45-L68)
- [electron/main/index.ts:501-635](file://electron/main/index.ts#L501-L635)
- [electron/main/utils/auto-update.ts:13-102](file://electron/main/utils/auto-update.ts#L13-L102)

**Section sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/index.ts:109-442](file://electron/main/index.ts#L109-L442)
- [electron/main/index.ts:501-635](file://electron/main/index.ts#L501-L635)

### Window Management and Navigation Security
- Creates a BrowserWindow with preload, context isolation, nodeIntegration disabled, and sandbox enabled.
- Restricts navigation to the renderer origin; opens external links in the OS browser.
- Prevents child windows unless explicitly allowed; denies by default.
- Persists window bounds across sessions.

```mermaid
classDiagram
class WindowManager {
+createWindow(rendererURL)
+setWindowOpenHandler(url)
+willNavigate(url)
+saveBounds()
}
class BrowserWindow {
+webContents
+getBounds()
+setTitle(title)
}
WindowManager --> BrowserWindow : "creates and configures"
```

**Diagram sources**
- [electron/main/ui/window.ts:6-74](file://electron/main/ui/window.ts#L6-L74)

**Section sources**
- [electron/main/ui/window.ts:6-74](file://electron/main/ui/window.ts#L6-L74)

### Preload Script Security Model
- Exposes a minimal API surface via `contextBridge` to the renderer.
- All calls go through `ipcRenderer.invoke` with explicit channel names.
- Provides methods for:
  - Desktop info and version
  - Vault get/save API keys, get/connect/disconnect
  - Workspace continuation sync
  - Codex CLI status/login/logout, workspace dir selection, snapshot read, file read/write/delete, run/abort/replay, event subscription

```mermaid
classDiagram
class PreloadBridge {
+isDesktop : boolean
+platform : string
+getAppVersion() Promise~string~
+vault.getApiKeys() Promise~Record~
+vault.saveApiKeys(keys) Promise~boolean~
+vault.getAuth() Promise~{serverUrl, connected}~
+vault.connect(payload) Promise~{connected}~
+vault.disconnect() Promise~boolean~
+continuation.sync(workspaceId) Promise~any~
+codex.checkStatus() Promise~any~
+codex.login() Promise~any~
+codex.logout() Promise~any~
+codex.getWorkspaceDir() Promise~string|null~
+codex.selectWorkspaceDir() Promise~string|null~
+codex.readSnapshot() Promise~any~
+codex.readFile(path) Promise~string~
+codex.writeFile(path, content) Promise~boolean~
+codex.deleteFile(path) Promise~boolean~
+codex.runPrompt(payload) Promise~{started,error?}~
+codex.abort(requestId) Promise~boolean~
+codex.replay(runId, afterSequence) Promise~any~
+codex.onEvent(callback) () => void
+onMenuEvent(channel, callback) () => void
}
PreloadBridge ..> IPC : "uses ipcRenderer.invoke/on"
```

**Diagram sources**
- [electron/preload/index.ts:1-85](file://electron/preload/index.ts#L1-L85)

**Section sources**
- [electron/preload/index.ts:1-85](file://electron/preload/index.ts#L1-L85)

### Native File System Access and Workspace Safety
- All file operations are scoped to a user-selected workspace directory stored in the encrypted store.
- Path resolution rejects traversal outside the workspace and resolves symlinks to ensure containment.
- Snapshot reads limit files and total bytes to prevent memory spikes.
- Continuation sync computes a plan based on base/local/server manifests, detects conflicts, and applies changes atomically with backups.

```mermaid
flowchart TD
A["User selects workspace dir"] --> B["Store workspaceDir (encrypted)"]
B --> C["Resolve requested relativePath"]
C --> D{"Inside workspace?"}
D --> |No| E["Reject with error"]
D --> |Yes| F["Read/Write/Delete within scope"]
F --> G["Apply continuation plan"]
G --> H{"Conflicts?"}
H --> |Yes| I["Return conflicts"]
H --> |No| J["Write temp then rename"]
J --> K["Backup on failure"]
```

**Diagram sources**
- [electron/main/index.ts:193-221](file://electron/main/index.ts#L193-L221)
- [electron/main/index.ts:332-362](file://electron/main/index.ts#L332-L362)
- [electron/main/utils/codex-bridge.ts:318-356](file://electron/main/utils/codex-bridge.ts#L318-L356)
- [electron/main/utils/codex-bridge.ts:358-420](file://electron/main/utils/codex-bridge.ts#L358-L420)
- [electron/main/utils/codex-bridge.ts:488-538](file://electron/main/utils/codex-bridge.ts#L488-L538)
- [shared/workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [shared/workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)

**Section sources**
- [electron/main/index.ts:193-221](file://electron/main/index.ts#L193-L221)
- [electron/main/index.ts:332-362](file://electron/main/index.ts#L332-L362)
- [electron/main/utils/codex-bridge.ts:318-356](file://electron/main/utils/codex-bridge.ts#L318-L356)
- [electron/main/utils/codex-bridge.ts:358-420](file://electron/main/utils/codex-bridge.ts#L358-L420)
- [electron/main/utils/codex-bridge.ts:488-538](file://electron/main/utils/codex-bridge.ts#L488-L538)
- [shared/workspace-continuation-contract.ts:35-53](file://shared/workspace-continuation-contract.ts#L35-L53)
- [shared/workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)

### Codex CLI Integration
- Checks CLI installation, login state, and environment variables.
- Supports OAuth session, API key, and browser login flows.
- Spawns `codex exec` with JSON output, captures events, persists run snapshots, and replays them.
- Applies permission policy arguments based on chat mode and full-auto flag.

```mermaid
sequenceDiagram
participant MP as "Main Process"
participant CB as "Codex Bridge"
participant CL as "Codex CLI"
participant FS as "Journal Dir"
MP->>CB : checkCodexCliStatus()
CB->>CL : codex --version
CB->>CL : codex login status
CB-->>MP : installed, loggedIn, authMethod, quota, models
MP->>CB : spawnCodexExec({requestId, prompt, ...})
CB->>CL : spawn codex exec with stdin
CL-->>CB : stdout lines (JSON events)
CB->>FS : persistDesktopRun(snapshot)
CB-->>MP : emit normalized events
```

**Diagram sources**
- [electron/main/utils/codex-bridge.ts:131-316](file://electron/main/utils/codex-bridge.ts#L131-L316)
- [electron/main/utils/codex-bridge.ts:540-579](file://electron/main/utils/codex-bridge.ts#L540-L579)
- [electron/main/utils/codex-bridge.ts:722-800](file://electron/main/utils/codex-bridge.ts#L722-L800)
- [electron/main/utils/codex-bridge.ts:634-720](file://electron/main/utils/codex-bridge.ts#L634-L720)

**Section sources**
- [electron/main/utils/codex-bridge.ts:131-316](file://electron/main/utils/codex-bridge.ts#L131-L316)
- [electron/main/utils/codex-bridge.ts:540-579](file://electron/main/utils/codex-bridge.ts#L540-L579)
- [electron/main/utils/codex-bridge.ts:634-720](file://electron/main/utils/codex-bridge.ts#L634-L720)
- [electron/main/utils/codex-bridge.ts:722-800](file://electron/main/utils/codex-bridge.ts#L722-L800)

### Local Workspace Management and Continuation Sync
- Reads local manifest and files, compares against server snapshot, and plans safe updates.
- Rejects secret paths such as `.env*`, private keys, and continuation metadata.
- Applies changes atomically using temporary files and renames; backs up originals on failure.
- Stores binding metadata locally to track convergence.

```mermaid
flowchart TD
S["Start sync"] --> L["Read local snapshot"]
L --> R["Fetch server snapshot"]
R --> P["Plan workspace continuation"]
P --> C{"Conflicts?"}
C --> |Yes| X["Return conflicts"]
C --> |No| Push["POST continue-push"]
Push --> Result{"OK?"}
Result --> |No| Err["Throw error"]
Result --> Apply["Apply files + deletePaths"]
Apply --> Converge["Re-read local snapshot"]
Converge --> Bind["Save binding if converged"]
Bind --> Done["Return appliedCount, deletePaths"]
```

**Diagram sources**
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [shared/workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [shared/workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)
- [electron/main/utils/codex-bridge.ts:488-538](file://electron/main/utils/codex-bridge.ts#L488-L538)

**Section sources**
- [electron/main/index.ts:223-330](file://electron/main/index.ts#L223-L330)
- [shared/workspace-continuation-contract.ts:83-123](file://shared/workspace-continuation-contract.ts#L83-L123)
- [shared/workspace-continuation-contract.ts:125-143](file://shared/workspace-continuation-contract.ts#L125-L143)
- [electron/main/utils/codex-bridge.ts:488-538](file://electron/main/utils/codex-bridge.ts#L488-L538)

### Auto-Update Mechanism
- Uses electron-updater with a custom update config file.
- Disables automatic download; prompts user to update when available.
- On download completion, prompts to restart and install.
- Periodically checks for updates every four hours.

```mermaid
flowchart TD
A["App starts"] --> B{"CODEART_ENABLE_AUTO_UPDATE=true?"}
B --> |No| Z["Skip updater"]
B --> |Yes| C["setupAutoUpdater()"]
C --> D["Set logger and updateConfigPath"]
D --> E["autoDownload=false, autoInstallOnAppQuit=true"]
E --> F["checkForUpdates()"]
F --> G{"update-available?"}
G --> |Yes| H["Show dialog -> downloadUpdate()"]
G --> |No| I["update-not-available"]
H --> J["download-progress"]
J --> K["update-downloaded -> quitAndInstall()"]
K --> L["Periodic check every 4h"]
```

**Diagram sources**
- [electron/main/utils/auto-update.ts:13-102](file://electron/main/utils/auto-update.ts#L13-L102)
- [electron/main/index.ts:632-635](file://electron/main/index.ts#L632-L635)

**Section sources**
- [electron/main/utils/auto-update.ts:13-102](file://electron/main/utils/auto-update.ts#L13-L102)
- [electron/main/index.ts:632-635](file://electron/main/index.ts#L632-L635)

### Platform-Specific Packaging and Distribution
- electron-builder config defines app ID, product name, targets per platform, hardened runtime for macOS, NSIS installer options for Windows, and AppImage/deb for Linux.
- Publish provider is generic pointing to a releases endpoint.
- Extra metadata points to the compiled main entry.

```mermaid
graph TB
EB["electron-builder.yml"] --> MAC["macOS dmg"]
EB --> WIN["Windows nsis setup"]
EB --> LIN["Linux AppImage + deb"]
EB --> PUB["publish.provider=generic"]
```

**Diagram sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

## Dependency Analysis
Key dependencies and their roles:
- Electron: runtime for main and renderer processes.
- electron-store: encrypted settings persistence.
- electron-log: structured logging.
- electron-updater: auto-update mechanism.
- react-router: server-side routing and request handling inside Electron.
- vite: dev server and build tooling for renderer and Electron bundles.

```mermaid
graph LR
PKG["package.json scripts"] --> DEV["scripts/electron-dev.mjs"]
PKG --> BUILD["electron-builder.yml"]
PKG --> UPD["electron-update.yml"]
MAIN["electron/main/index.ts"] --> STORE["utils/store.ts"]
MAIN --> VAULT["utils/safe-vault.ts"]
MAIN --> UPDATE["utils/auto-update.ts"]
MAIN --> BRIDGE["utils/codex-bridge.ts"]
PRELOAD["electron/preload/index.ts"] --> MAIN
```

**Diagram sources**
- [package.json:13-59](file://package.json#L13-L59)
- [scripts/electron-dev.mjs:1-182](file://scripts/electron-dev.mjs#L1-L182)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [electron/main/index.ts:1-635](file://electron/main/index.ts#L1-L635)
- [electron/preload/index.ts:1-85](file://electron/preload/index.ts#L1-L85)

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)
- [scripts/electron-dev.mjs:1-182](file://scripts/electron-dev.mjs#L1-L182)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)

## Performance Considerations
- Limit snapshot scans to a maximum number of files and total bytes to avoid large memory usage.
- Use atomic writes with temporary files and rename to reduce corruption risk.
- Persist execution run snapshots asynchronously and queue writes to avoid blocking the main thread.
- Avoid loading large binaries into memory; skip files above size thresholds.
- Use context isolation and sandbox to minimize attack surface and improve stability.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- IPC validation errors: Ensure requests originate from the main frame of the active main window. Verify preload is loaded and renderer URL matches expected origin.
- Workspace path errors: Confirm a valid absolute workspace directory is selected and stored. Relative paths must be normalized and contained within the workspace.
- Secret path rejection: Files named `.env*`, private keys, or continuation metadata are blocked by design. Move sensitive data out of the workspace or adjust project structure.
- Auto-update failures: Check network connectivity to the generic update provider and verify `electron-update.yml` points to a reachable URL. Review logs for periodic check errors.
- Codex CLI not found: Install the CLI globally and log in via browser or configure API key. Status checks will indicate missing installation or authentication.
- Large workspace performance: Reduce snapshot size by excluding large directories or binary files. The bridge already ignores common build artifacts and limits scan depth.

**Section sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/index.ts:193-221](file://electron/main/index.ts#L193-L221)
- [electron/main/utils/codex-bridge.ts:318-356](file://electron/main/utils/codex-bridge.ts#L318-L356)
- [electron/main/utils/codex-bridge.ts:358-420](file://electron/main/utils/codex-bridge.ts#L358-L420)
- [electron/main/utils/auto-update.ts:86-102](file://electron/main/utils/auto-update.ts#L86-L102)

## Conclusion
The desktop application implements a secure, modular Electron architecture with strict IPC validation, sandboxed rendering, safe file system scoping, and robust workspace synchronization. Codex CLI integration is isolated in the main process, with event-driven communication back to the renderer. Auto-updates are user-controlled and configurable, while packaging supports multiple platforms. For optimal performance and security, keep workspaces clean, respect secret path rules, and rely on the provided APIs rather than direct Node access in the renderer.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Installation Guides
- macOS:
  - Download the DMG from the configured release URL.
  - Open the DMG and drag the app to Applications.
  - First launch may require allowing the app in Security & Privacy settings.
- Windows:
  - Download the NSIS setup executable.
  - Run the installer and follow prompts.
  - Choose installation directory if desired.
- Linux:
  - Download AppImage or DEB package.
  - For AppImage, make it executable and run.
  - For DEB, install via package manager.

[No sources needed since this section provides general guidance]

### Development Setup for Electron Debugging
- Install dependencies and build Electron main/preload bundles.
- Start the development script which builds deps, launches the Vite dev server, and starts Electron.
- Use the inspect command to attach Chrome DevTools to the main process.

**Section sources**
- [scripts/electron-dev.mjs:87-182](file://scripts/electron-dev.mjs#L87-L182)
- [package.json:48-59](file://package.json#L48-L59)

### Build and Distribution Processes
- Build renderer and Electron bundles.
- Package with electron-builder for target platforms.
- Configure publish provider and update config for auto-updates.

**Section sources**
- [package.json:48-59](file://package.json#L48-L59)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)

### Security Considerations for Native APIs
- Always validate IPC sender origin and frame.
- Enforce workspace boundary checks and symlink resolution.
- Use OS-level encryption for secrets and encrypted store for settings.
- Restrict navigation and external link opening to trusted origins.
- Avoid granting broad permissions to the renderer; expose only necessary APIs via preload.

**Section sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [electron/main/utils/store.ts:1-14](file://electron/main/utils/store.ts#L1-L14)
- [electron/main/ui/window.ts:30-48](file://electron/main/ui/window.ts#L30-L48)

### Memory Management and Performance Optimization for Large Workspaces
- Cap snapshot file count and total bytes.
- Skip large binaries and ignored directories.
- Use streaming or chunked processing where possible.
- Queue persistent writes and avoid blocking the main thread.
- Monitor frame rate and bundle size using provided scripts.

**Section sources**
- [electron/main/utils/codex-bridge.ts:358-420](file://electron/main/utils/codex-bridge.ts#L358-L420)
- [electron/main/utils/codex-bridge.ts:488-538](file://electron/main/utils/codex-bridge.ts#L488-L538)
- [package.json:31-34](file://package.json#L31-L34)