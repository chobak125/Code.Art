# Build Pipeline Configuration

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [vite.config.ts](file://vite.config.ts)
- [vite-electron.config.ts](file://vite-electron.config.ts)
- [electron/main/vite.config.ts](file://electron/main/vite.config.ts)
- [electron/preload/vite.config.ts](file://electron/preload/vite.config.ts)
- [scripts/electron-dev.mjs](file://scripts/electron-dev.mjs)
- [scripts/analyze-bundle.js](file://scripts/analyze-bundle.js)
- [electron-builder.yml](file://electron-builder.yml)
- [.performance-budgets.json](file://.performance-budgets.json)
- [app/components/chat/Chat.client.tsx](file://app/components/chat/Chat.client.tsx)
- [app/lib/desktop/codex-client.ts](file://app/lib/desktop/codex-client.ts)
- [app/lib/orchestrator/unified-build-pipeline.ts](file://app/lib/orchestrator/unified-build-pipeline.ts)
- [tests/unit/phase15-build-stuck-state.spec.ts](file://tests/unit/phase15-build-stuck-state.spec.ts)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [Project Structure](#project-structure)
3. [Core Components](#core-components)
4. [Architecture Overview](#architecture-overview)
5. [Detailed Component Analysis](#detailed-component-analysis)
6. [Build Resilience and Error Handling](#build-resilience-and-error-handling)
7. [Dependency Analysis](#dependency-analysis)
8. [Performance Considerations](#performance-considerations)
9. [Troubleshooting Guide](#troubleshooting-guide)
10. [Conclusion](#conclusion)

## Introduction
This document explains the build pipeline configuration for a Vite-based application with Electron integration. It covers:
- Vite and React Router configuration for web and Electron renderer builds
- Electron main and preload builds
- Development server integration, hot reload, and debugging
- Environment variable handling
- Asset bundling, chunking, and optimization
- Bundle analysis and performance budgets
- Build resilience with defensive error handling, stuck state prevention, and infrastructure failure guards
- Common issues, dependency resolution, and platform-specific packaging

## Project Structure
The build system is centered around Vite and React Router, with separate configurations for:
- Web client (React Router + Vite)
- Electron renderer (Vite via React Router)
- Electron main process (Vite library mode)
- Electron preload script (Vite library mode)
- Packaging via electron-builder
- Development orchestration script for Electron hot reload

```mermaid
graph TB
A["package.json<br/>Scripts"] --> B["vite.config.ts<br/>Web Client"]
A --> C["vite-electron.config.ts<br/>Electron Renderer"]
A --> D["electron/main/vite.config.ts<br/>Main Process"]
A --> E["electron/preload/vite.config.ts<br/>Preload Script"]
A --> F["electron-builder.yml<br/>Packaging"]
A --> G["scripts/electron-dev.mjs<br/>Dev Orchestrator"]
A --> H["scripts/analyze-bundle.js<br/>Bundle Analyzer"]
H --> I[".performance-budgets.json<br/>Budgets"]
```

**Diagram sources**
- [package.json:13-59](file://package.json#L13-L59)
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [scripts/electron-dev.mjs:1-182](file://scripts/electron-dev.mjs#L1-L182)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)

## Core Components
- Web client build: Vite + React Router + UnoCSS + browser polyfills + runtime gateway middleware
- Electron renderer build: Vite + React Router + UnoCSS + browser polyfills + environment constants
- Electron main build: Vite library mode targeting ESM with Node/Electron externals
- Electron preload build: Vite library mode targeting CJS with Node externals
- Packaging: electron-builder with per-platform targets and update metadata
- Dev workflow: orchestrates building Electron deps, starting dev server, launching Electron with hot reload
- Bundle analysis: custom analyzer enforcing performance budgets
- Build resilience: defensive error handling with explicit cancellation detection, proper cleanup, and infrastructure failure guards

Key responsibilities:
- Environment variables exposure to client code
- Dependency pre-bundling and chunking for cacheability
- SSR externals for server-only modules
- Platform-specific packaging options
- Build state management with automatic cleanup on errors and cancellations
- Infrastructure failure detection to prevent infinite auto-heal loops

**Section sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [scripts/electron-dev.mjs:1-182](file://scripts/electron-dev.mjs#L1-L182)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)

## Architecture Overview
The build pipeline has three primary outputs:
- Web client assets for hosting or preview
- Electron renderer bundle consumed by the main process
- Electron main and preload bundles packaged into distributables

```mermaid
graph TB
subgraph "Build Inputs"
SRC["app/*<br/>Source Code"]
ENV[".env.local/.env<br/>Environment"]
end
subgraph "Client Build"
VC["vite.config.ts"]
RR["@react-router/dev/vite"]
UC["UnoCSS"]
BP["browser-polyfills"]
end
subgraph "Electron Renderer Build"
ERC["vite-electron.config.ts"]
EC["electron/main/vite.config.ts"]
EP["electron/preload/vite.config.ts"]
end
subgraph "Outputs"
WEB["build/client/*"]
MAIN["build/electron/main/index.mjs"]
PRELOAD["build/electron/preload/*.cjs"]
PKG["dist/<platform>/..."]
end
ENV --> VC
SRC --> VC
VC --> RR
VC --> UC
VC --> BP
VC --> WEB
SRC --> ERC
SRC --> EC
SRC --> EP
ERC --> WEB
EC --> MAIN
EP --> PRELOAD
WEB --> PKG
MAIN --> PKG
PRELOAD --> PKG
```

**Diagram sources**
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

## Detailed Component Analysis

### Web Client Build (vite.config.ts)
Responsibilities:
- Loads environment variables from .env.local and .env
- Defines process.env.NODE_ENV at build time
- Sets alias ~ pointing to app directory
- Configures dev server headers, watch ignores, warmup, and HMR overlay
- Optimizes dependencies and defines manual chunks for vendor groups
- Externals for SSR (pg, ws, node builtins)
- Injects browser polyfills and integrates React Router and UnoCSS
- Adds plugins for Chrome 129 workaround and Docker runtime gateway
- Exposes envPrefixes for client-side access

Optimization highlights:
- Manual chunking for react, ai-sdk, UI libraries, editor, terminal
- CSS code splitting enabled
- Pre-bundling large sets of dependencies to avoid cold-start penalties
- Manifest generation for React Router server build compatibility

Environment exposure:
- envPrefix includes VITE_ and several API base URLs

**Section sources**
- [vite.config.ts:14-238](file://vite.config.ts#L14-L238)
- [vite.config.ts:254-304](file://vite.config.ts#L254-L304)

### Electron Renderer Build (vite-electron.config.ts)
Responsibilities:
- Injects __COMMIT_HASH and __APP_VERSION into the renderer
- Enables tsconfig paths
- Targets esnext
- Externals for pg, ws, node builtins
- Browser polyfills and React Router + UnoCSS
- Production CSS optimization
- Replaces react-dom/server import for electron compatibility
- Same envPrefix as web client

Output:
- Renderer bundle consumed by Electron main process

**Section sources**
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)

### Electron Main Build (electron/main/vite.config.ts)
Responsibilities:
- Library mode entry for main process
- Outputs ESM format under build/electron/main
- Externalizes electron, electron-log, fs, util, node builtins, electron-store, @react-router/node, react-router, electron-updater
- Disables minification and emptyOutDir for development-friendly rebuilds

Output:
- build/electron/main/index.mjs

**Section sources**
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)

### Electron Preload Build (electron/preload/vite.config.ts)
Responsibilities:
- Library mode entry for preload script
- Outputs CJS format under build/electron/preload
- Externalizes electron
- Targets Node platform
- Disables minification and emptyOutDir

Output:
- build/electron/preload/[name].cjs

**Section sources**
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)

### Development Server Integration and Hot Reload (scripts/electron-dev.mjs)
Workflow:
- Builds Electron dependencies (main and preload) first
- Starts the React Router development server on port 5173
- Waits for the dev server to be ready
- Launches Electron with the built main process
- Propagates NODE_ENV and ELECTRON_IS_DEV
- Cleans up processes on exit signals

Hot reload:
- Changes to source trigger Vite HMR for the renderer
- Main and preload are rebuilt before each dev session

Debugging:
- Use the inspect command to attach a debugger to the main process

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant Orchestrator as "scripts/electron-dev.mjs"
participant Deps as "pnpm electron : build : deps"
participant DevServer as "pnpm dev (Vite)"
participant Electron as "Electron Main"
Dev->>Orchestrator : Run pnpm electron : dev
Orchestrator->>Deps : Build main and preload
Deps-->>Orchestrator : Success
Orchestrator->>DevServer : Start dev server
DevServer-->>Orchestrator : Ready on port 5173
Orchestrator->>Electron : Launch main process
Electron-->>DevServer : Load renderer over HTTP
Note over Electron,DevServer : HMR updates renderer on changes
```

**Diagram sources**
- [scripts/electron-dev.mjs:1-182](file://scripts/electron-dev.mjs#L1-L182)
- [package.json:48-53](file://package.json#L48-L53)

**Section sources**
- [scripts/electron-dev.mjs:1-182](file://scripts/electron-dev.mjs#L1-L182)
- [package.json:48-53](file://package.json#L48-L53)

### Build Scripts in package.json
Highlights:
- Web build: react-router build
- Web dev: pre-start hook then react-router dev
- Electron dev: scripts/electron-dev.mjs orchestrating dep build, dev server, and Electron launch
- Electron inspector: NODE_ENV=development electron --inspect=9229 build/electron/main/index.mjs
- Electron builds:
  - electron:build:deps runs main and preload concurrently
  - electron:build:renderer uses vite-electron.config.ts
  - Platform-specific dist commands use electron-builder
  - Unpacked dist for inspection

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)

### Environment Variable Handling
- Web client loads .env.local and .env quietly
- envPrefix exposes specific variables to the client
- Electron renderer injects commit hash and app version
- SSR externals prevent bundling server-only modules

Common patterns:
- Use VITE_ prefixed variables in client code
- API base URLs exposed via dedicated prefixes
- Commit hash and version available as constants in renderer

**Section sources**
- [vite.config.ts:14-238](file://vite.config.ts#L14-L238)
- [vite-electron.config.ts:17-39](file://vite-electron.config.ts#L17-L39)

### Asset Bundling and Optimization
- Target esnext for modern browsers
- Manual chunking for vendor groups to improve caching
- CSS code splitting enabled
- Pre-bundling critical dependencies to reduce cold start
- Production CSS optimization plugin applied only in build mode
- Manifest generation for React Router server build compatibility

**Section sources**
- [vite.config.ts:47-83](file://vite.config.ts#L47-L83)
- [vite.config.ts:87-188](file://vite.config.ts#L87-L188)
- [vite.config.ts:189-230](file://vite.config.ts#L189-L230)

### Bundle Analysis and Performance Budgets
- Custom analyzer scans build output and gzips files
- Compares against budgets defined in .performance-budgets.json
- Reports total sizes and budget compliance
- CI can fail if budgets are exceeded

```mermaid
flowchart TD
Start(["Run analyze-bundle.js"]) --> ReadBuild["Read build/client files"]
ReadBuild --> Gzip["Compute raw and gzipped sizes"]
Gzip --> Sort["Sort by size"]
Sort --> Match["Match bundles to budgets"]
Match --> Report["Print report"]
Report --> Check{"Within budget?"}
Check --> |Yes| Pass["Exit success"]
Check --> |No| Fail["Exit failure"]
```

**Diagram sources**
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [.performance-budgets.json:100-125](file://.performance-budgets.json#L100-L125)

**Section sources**
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)

### Packaging and Distribution (electron-builder.yml)
- App ID and product name configured
- Output directory set to dist
- Files include build artifacts, package.json, node_modules, icons, and update metadata
- Extra metadata points to main entry
- ASAR unpack rules for client/server resources and update file
- Per-platform targets:
  - macOS: dmg, hardened runtime, entitlements
  - Windows: nsis installer
  - Linux: AppImage and deb
- Publish provider generic with update URL
- npmRebuild disabled to speed up packaging

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

## Build Resilience and Error Handling

The build pipeline now includes comprehensive defensive error handling to prevent UI freezing during build operations. This enhancement addresses critical client bugs that left the interface frozen on "building..." status after cancelled or failed build turns, plus infrastructure failure detection to prevent infinite auto-heal loops.

### Cancel Detection and State Cleanup

The implementation adds explicit cancellation detection using `wasCancelled` variables to identify user-initiated build cancellations (exitCode 130). When a build is cancelled, the system:

1. **Skips post-build quality gates**: Prevents cancelled builds from entering auto-heal loops
2. **Clears build banners**: Ensures the "building" banner is removed immediately
3. **Maintains UI responsiveness**: Keeps the stop button functional without leaving stale states

Both web-codex and desktop-codex execution paths implement identical cancellation logic:

```mermaid
flowchart TD
A[Build Execution] --> B{Exit Code = 130?}
B --> |Yes| C[wasCancelled = true]
B --> |No| D[wasCancelled = false]
C --> E[Skip Quality Gate]
D --> F[Run Post-Build Audit]
E --> G[clearBuildStage()]
F --> H[Handle Results]
G --> I[UI Responsive]
H --> I
```

**Diagram sources**
- [app/components/chat/Chat.client.tsx:2107-2114](file://app/components/chat/Chat.client.tsx#L2107-L2114)
- [app/components/chat/Chat.client.tsx:2322-2339](file://app/components/chat/Chat.client.tsx#L2322-L2339)

### Infrastructure Failure Guard Against Infinite Auto-Heal Loops

A critical new guard prevents infinite auto-heal loops when the isolated execution engine container is stopped. The implementation checks if `audit.staticPassed` is true and only blocking finding is unavailable browser audit, displaying honest runtime messages instead of attempting healing:

```mermaid
flowchart TD
A[Audit Results] --> B{audit.staticPassed &&<br/>audit.browserState === 'unavailable'?}
B --> |Yes| C[Display Honest Runtime Message]
B --> |No| D[Proceed with Auto-Heal Logic]
C --> E[Set Build Stage to 'ready']
C --> F[Show Warning Toast]
C --> G[Log Activity Entry]
C --> H[Auto-clear Build Stage]
D --> I[Evaluate Auto-Heal Attempt]
I --> J{shouldHeal?}
J --> |Yes| K[Dispatch Silent Auto-Heal]
J --> |No| L[Clear Build Stage]
```

**Diagram sources**
- [app/components/chat/Chat.client.tsx:470-489](file://app/components/chat/Chat.client.tsx#L470-L489)

### Stream Recovery Enhancement

For stream disconnections during build operations, the system now provides user feedback before entering recovery polling loops. The codex-client.ts implementation emits a progress event with label 'stream-recovery' before the bounded polling loop starts, informing users that stream recovery is in progress.

Key improvements:
- **User feedback**: Clear messaging about stream recovery status
- **Bounded polling**: Maximum 1200 attempts with 500ms intervals (10 minutes max)
- **Signal support**: Respects abort signals for clean cancellation
- **Graceful fallback**: Syncs workspace files even when stream recovery fails

### Test Coverage for Build Stuck State Prevention

Comprehensive contract tests ensure the build resilience features remain functional:

1. **Cancellation detection verification**: Tests confirm `wasCancelled` logic prevents quality gate execution
2. **Banner cleanup validation**: Ensures `clearBuildStage()` is called on all error paths
3. **Stream recovery ordering**: Verifies progress events fire before polling loops begin
4. **Infrastructure guard verification**: Confirms auto-heal is not dispatched when only browser audit is unavailable

```mermaid
sequenceDiagram
participant User as "User"
participant Chat as "Chat.client.tsx"
participant Codex as "codex-client.ts"
participant Audit as "unified-build-pipeline.ts"
Note over User,Audit : Build Operation Lifecycle
User->>Chat : Trigger Build
Chat->>Chat : Set build stage banner
Chat->>Codex : Execute build
alt Build cancelled (exitCode 130)
Codex-->>Chat : Result with exitCode 130
Chat->>Chat : wasCancelled = true
Chat->>Chat : Skip quality gate
Chat->>Chat : clearBuildStage()
else Build successful
Codex-->>Chat : Normal result
Chat->>Audit : Run unified post-build audit
Audit-->>Chat : Audit results
alt Static passed but browser unavailable
Chat->>Chat : Display honest runtime message
Chat->>Chat : Show warning toast
Chat->>Chat : Auto-clear build stage
else Normal audit flow
Chat->>Chat : Evaluate auto-heal attempt
end
end
Note over Chat : UI remains responsive throughout
```

**Diagram sources**
- [app/components/chat/Chat.client.tsx:2107-2114](file://app/components/chat/Chat.client.tsx#L2107-L2114)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)
- [app/lib/orchestrator/unified-build-pipeline.ts:170-361](file://app/lib/orchestrator/unified-build-pipeline.ts#L170-L361)
- [tests/unit/phase15-build-stuck-state.spec.ts:15-67](file://tests/unit/phase15-build-stuck-state.spec.ts#L15-L67)

**Section sources**
- [app/components/chat/Chat.client.tsx:2107-2114](file://app/components/chat/Chat.client.tsx#L2107-L2114)
- [app/components/chat/Chat.client.tsx:470-489](file://app/components/chat/Chat.client.tsx#L470-L489)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)
- [app/lib/orchestrator/unified-build-pipeline.ts:170-361](file://app/lib/orchestrator/unified-build-pipeline.ts#L170-L361)
- [tests/unit/phase15-build-stuck-state.spec.ts:1-68](file://tests/unit/phase15-build-stuck-state.spec.ts#L1-L68)

## Dependency Analysis
Key relationships:
- package.json scripts drive Vite and React Router builds
- vite.config.ts configures web client build and dev server
- vite-electron.config.ts configures Electron renderer build
- electron/main/vite.config.ts and electron/preload/vite.config.ts configure Electron native builds
- electron-builder.yml packages outputs into platform installers
- scripts/electron-dev.mjs orchestrates dev workflow
- scripts/analyze-bundle.js enforces performance budgets
- Chat.client.tsx implements build resilience with cancellation detection and infrastructure failure guards
- codex-client.ts provides stream recovery with user feedback
- unified-build-pipeline.ts coordinates static and browser audits with fresh verification tokens

```mermaid
graph LR
P["package.json"] --> V["vite.config.ts"]
P --> VE["vite-electron.config.ts"]
P --> EM["electron/main/vite.config.ts"]
P --> EP["electron/preload/vite.config.ts"]
P --> EB["electron-builder.yml"]
P --> ED["scripts/electron-dev.mjs"]
P --> AB["scripts/analyze-bundle.js"]
AB --> PB[".performance-budgets.json"]
CC["Chat.client.tsx"] --> CR["Build Resilience"]
CR --> CB["clearBuildStage()"]
CR --> WC["wasCancelled detection"]
CR --> IFG["Infrastructure Failure Guard"]
CD["codex-client.ts"] --> SR["Stream Recovery"]
SR --> SF["Stream Feedback"]
UBP["unified-build-pipeline.ts"] --> AUD["Unified Audit"]
AUD --> VT["Verification Tokens"]
```

**Diagram sources**
- [package.json:13-59](file://package.json#L13-L59)
- [vite.config.ts:1-304](file://vite.config.ts#L1-L304)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [scripts/electron-dev.mjs:1-182](file://scripts/electron-dev.mjs#L1-L182)
- [scripts/analyze-bundle.js:1-139](file://scripts/analyze-bundle.js#L1-L139)
- [.performance-budgets.json:1-173](file://.performance-budgets.json#L1-L173)
- [app/components/chat/Chat.client.tsx:2107-2114](file://app/components/chat/Chat.client.tsx#L2107-L2114)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)
- [app/lib/orchestrator/unified-build-pipeline.ts:170-361](file://app/lib/orchestrator/unified-build-pipeline.ts#L170-L361)

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)

## Performance Considerations
- Use manual chunking to isolate heavy vendors (react, ai-sdk, UI libs, editor, terminal)
- Enable CSS code splitting to reduce initial payload
- Pre-bundle frequently used dependencies to avoid cold-start penalties
- Apply production CSS optimization only in build mode
- Monitor bundle sizes using the analyzer and enforce budgets
- Keep SSR externals to avoid bundling server-only modules
- Implement build resilience to prevent UI freezes during long-running operations
- Use infrastructure failure guards to prevent wasted auto-heal attempts on stopped containers

## Troubleshooting Guide
Common issues and resolutions:
- Chrome 129 local development issue: The dev server detects Chrome 129 and returns a message recommending Chrome Canary for local development. Builds and server runs remain unaffected.
- Missing main process file during Electron dev: Ensure electron:build:deps ran successfully and build/electron/main/index.mjs exists before launching Electron.
- Preload module errors: Ensure preload is built in CJS format; do not change to ESM.
- React DOM server import in Electron: The renderer build replaces react-dom/server with react-dom/server.browser for Electron compatibility.
- Dependency resolution failures: Review overrides and peerDependencyRules in package.json and ensure compatible versions.
- Performance budget violations: Run the bundle analyzer and adjust chunking or imports to meet budgets.
- Build stuck state prevention: If the UI appears frozen during builds, check that `clearBuildStage()` is being called in error paths and that `wasCancelled` detection is working properly for exitCode 130 scenarios.
- Infrastructure failure detection: When seeing "browser audit unavailable" messages, verify the isolated execution engine container is running. The system will display honest runtime messages instead of attempting healing when static audit passes but browser audit cannot run.
- Stream recovery issues: If stream disconnections occur, the system will emit 'stream-recovery' progress events and poll for up to 10 minutes before falling back to workspace sync.

**Section sources**
- [vite.config.ts:254-278](file://vite.config.ts#L254-L278)
- [scripts/electron-dev.mjs:141-156](file://scripts/electron-dev.mjs#L141-L156)
- [electron/preload/vite.config.ts:15-23](file://electron/preload/vite.config.ts#L15-L23)
- [vite-electron.config.ts:45-59](file://vite-electron.config.ts#L45-L59)
- [package.json:219-243](file://package.json#L219-L243)
- [scripts/analyze-bundle.js:105-135](file://scripts/analyze-bundle.js#L105-L135)
- [app/components/chat/Chat.client.tsx:2107-2114](file://app/components/chat/Chat.client.tsx#L2107-L2114)
- [app/components/chat/Chat.client.tsx:470-489](file://app/components/chat/Chat.client.tsx#L470-L489)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)

## Conclusion
The build pipeline combines Vite, React Router, and Electron with clear separation between web client, Electron renderer, main, and preload builds. Environment variables are carefully exposed, dependencies are pre-bundled and chunked for performance, and packaging is configured per platform. The development workflow supports hot reload and debugging, while bundle analysis enforces performance budgets to keep the application fast and maintainable.

Recent enhancements have significantly improved build resilience through defensive error handling, explicit cancellation detection, infrastructure failure guards, and comprehensive test coverage. These improvements prevent UI freezing during build operations, detect when isolated execution engines are stopped to avoid infinite auto-heal loops, provide better user feedback during stream recovery scenarios, and ensure honest runtime messaging instead of attempting impossible healing operations. Together, these features create a more robust and user-friendly development experience that gracefully handles both user-initiated cancellations and infrastructure failures.