# Build & Distribution

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [electron-builder.yml](file://electron-builder.yml)
- [vite-electron.config.ts](file://vite-electron.config.ts)
- [electron/main/vite.config.ts](file://electron/main/vite.config.ts)
- [electron/preload/vite.config.ts](file://electron/preload/vite.config.ts)
- [.github/workflows/electron.yml](file://.github/workflows/electron.yml)
- [notarize.cjs](file://notarize.cjs)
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

## Introduction
This document explains how to build and distribute the CodeArt desktop application. It covers the end-to-end build pipeline, asset bundling, platform-specific compilation with Electron Builder, code signing and notarization for macOS, distribution channels and package formats (DMG, NSIS installer, DEB, AppImage), environment configuration, build optimizations, bundle size reduction techniques, testing builds, release automation via GitHub Actions, version management, and troubleshooting common issues.

## Project Structure
The desktop build is composed of:
- Renderer build configured by Vite for React Router
- Main process and preload scripts built separately for Electron
- Electron Builder packaging configuration for multiple platforms
- GitHub Actions workflow that orchestrates multi-platform builds and releases
- Notarization script for macOS

```mermaid
graph TB
subgraph "Build Inputs"
A["app/* (React Router)"]
B["electron/main/*"]
C["electron/preload/*"]
D["assets/*"]
E["icons/*"]
end
subgraph "Vite Builds"
R["Renderer Build<br/>vite-electron.config.ts"]
M["Main Process Build<br/>electron/main/vite.config.ts"]
P["Preload Build<br/>electron/preload/vite.config.ts"]
end
subgraph "Packaging"
EB["Electron Builder<br/>electron-builder.yml"]
end
subgraph "Outputs"
O1["macOS DMG"]
O2["Windows NSIS Installer"]
O3["Linux DEB / AppImage"]
end
A --> R
B --> M
C --> P
D --> EB
E --> EB
R --> EB
M --> EB
P --> EB
EB --> O1
EB --> O2
EB --> O3
```

**Diagram sources**
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

## Core Components
- Package scripts define the build orchestration for renderer, main, preload, and packaging across platforms.
- Vite configurations compile the renderer and Electron processes with appropriate targets, externals, and polyfills.
- Electron Builder configures app metadata, file inclusion, asar unpacking, platform targets, and publishing.
- GitHub Actions automates builds on Ubuntu, Windows, and macOS, producing artifacts and creating a GitHub Release.
- Notarization script integrates with Electron Builder to notarize macOS apps using notarytool.

Key responsibilities:
- Renderer: React Router app compiled for Electron with environment variables and polyfills.
- Main/Preload: Node-based Electron entry points with externalized modules and correct module formats.
- Packaging: Multi-target output with per-platform options and update channel configuration.

**Section sources**
- [package.json:13-59](file://package.json#L13-L59)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [.github/workflows/electron.yml:1-98](file://.github/workflows/electron.yml#L1-L98)
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)

## Architecture Overview
The build pipeline consists of three Vite builds followed by Electron Builder packaging. The CI workflow triggers these steps on multiple OS runners and uploads artifacts to a GitHub Release.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant GH as "GitHub Actions"
participant NPM as "pnpm Scripts"
participant VR as "Vite Renderer"
participant VM as "Vite Main"
participant VP as "Vite Preload"
participant EB as "Electron Builder"
participant ART as "Artifacts"
Dev->>GH : Trigger workflow (push/tag/dispatch)
GH->>NPM : Install dependencies
GH->>VR : Build renderer (vite-electron.config.ts)
GH->>VM : Build main (electron/main/vite.config.ts)
GH->>VP : Build preload (electron/preload/vite.config.ts)
GH->>EB : Package (electron-builder.yml)
EB-->>ART : DMG / EXE / DEB / AppImage
GH->>GH : Create GitHub Release with artifacts
```

**Diagram sources**
- [.github/workflows/electron.yml:1-98](file://.github/workflows/electron.yml#L1-L98)
- [package.json:48-59](file://package.json#L48-L59)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

## Detailed Component Analysis

### Build Pipeline Configuration
- Renderer build uses a dedicated Vite config for Electron, enabling React Router, UnoCSS, browser polyfills, and environment variable exposure.
- Main and preload builds are separate Vite library builds targeting ESM and CJS respectively, with Node built-ins externalized.
- Package scripts chain renderer and dependency builds before invoking Electron Builder for each target.

```mermaid
flowchart TD
Start(["Start"]) --> Clean["Clean dist"]
Clean --> Render["Build Renderer<br/>vite-electron.config.ts"]
Render --> Deps["Build Main + Preload<br/>electron/main & electron/preload vite configs"]
Deps --> Pack{"Platform?"}
Pack --> |macOS| Mac["electron-builder --mac"]
Pack --> |Windows| Win["electron-builder --win"]
Pack --> |Linux| Lin["electron-builder --linux"]
Mac --> Out(["Artifacts"])
Win --> Out
Lin --> Out
```

**Diagram sources**
- [package.json:48-59](file://package.json#L48-L59)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

**Section sources**
- [package.json:48-59](file://package.json#L48-L59)
- [vite-electron.config.ts:1-71](file://vite-electron.config.ts#L1-L71)
- [electron/main/vite.config.ts:1-49](file://electron/main/vite.config.ts#L1-L49)
- [electron/preload/vite.config.ts:1-32](file://electron/preload/vite.config.ts#L1-L32)

### Asset Bundling and File Inclusion
- Electron Builder includes the built files under build/, package.json, node_modules, icons, and the updater manifest.
- ASAR unpacking is configured for resources, client/server outputs, and the updater manifest to ensure runtime accessibility.
- Extra metadata sets the main entry point for the packaged app.

```mermaid
flowchart TD
A["build/**/*"] --> P["electron-builder.yml files"]
B["package.json"] --> P
C["node_modules/**/*"] --> P
D["icons/**"] --> P
E["electron-update.yml"] --> P
P --> Q["asarUnpack rules"]
Q --> R["Packed App Bundle"]
```

**Diagram sources**
- [electron-builder.yml:6-18](file://electron-builder.yml#L6-L18)

**Section sources**
- [electron-builder.yml:6-18](file://electron-builder.yml#L6-L18)

### Platform-Specific Compilation and Targets
- macOS: DMG target with hardened runtime and entitlements; identity can be null for development builds.
- Windows: NSIS installer with one-click disabled, custom shortcuts, and artifact naming.
- Linux: AppImage and DEB targets with category set.

```mermaid
classDiagram
class ElectronBuilder {
+appId
+productName
+directories
+files
+extraMetadata
+asarUnpack
+mac
+win
+linux
+nsis
+npmRebuild
+publish
+electronDownload
}
class MacConfig {
+icon
+target
+identity
+category
+type
+hardenedRuntime
+entitlements
+entitlementsInherit
+gatekeeperAssess
}
class WinConfig {
+icon
+target
+artifactName
}
class LinuxConfig {
+icon
+target
+artifactName
+category
}
ElectronBuilder --> MacConfig : "mac"
ElectronBuilder --> WinConfig : "win"
ElectronBuilder --> LinuxConfig : "linux"
```

**Diagram sources**
- [electron-builder.yml:20-44](file://electron-builder.yml#L20-L44)

**Section sources**
- [electron-builder.yml:20-44](file://electron-builder.yml#L20-L44)

### Code Signing and Notarization (macOS)
- Notarization is handled by a dedicated script integrated with Electron Builder.
- It skips notarization when the identity is null (development builds).
- Uses notarytool and requires APPLE_TEAM_ID environment variable.

```mermaid
sequenceDiagram
participant EB as "Electron Builder"
participant NS as "notarize.cjs"
participant NT as "notarytool"
EB->>NS : Call afterSign hook (darwin only)
NS->>NS : Check identity != null
NS->>NT : notarize(appPath, teamId)
NT-->>NS : Success/Failure
NS-->>EB : Continue or throw error
```

**Diagram sources**
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)
- [electron-builder.yml:20-30](file://electron-builder.yml#L20-L30)

**Section sources**
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)
- [electron-builder.yml:20-30](file://electron-builder.yml#L20-L30)

### Distribution Channels and Update Manifest
- Publishing is configured to a generic provider URL for updates.
- The updater manifest contains owner, repo, provider, and URL settings used by electron-updater.

```mermaid
flowchart TD
U["electron-update.yml"] --> C["Update Channel Config"]
C --> S["electron-updater Runtime"]
S --> H["Hosted Releases URL"]
```

**Diagram sources**
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [electron-builder.yml:56-58](file://electron-builder.yml#L56-L58)

**Section sources**
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [electron-builder.yml:56-58](file://electron-builder.yml#L56-L58)

### Environment Variable Configuration
- Renderer build defines __COMMIT_HASH and __APP_VERSION at build time.
- Environment variable prefix list exposes specific API base URLs and VITE_ variables to the client.
- CI sets NODE_OPTIONS for memory limits during builds.

```mermaid
flowchart TD
Env["Environment Variables"] --> Def["define in vite-electron.config.ts"]
Def --> Run["Injected into Renderer Build"]
CI["CI NODE_OPTIONS"] --> Build["Increase heap for large builds"]
```

**Diagram sources**
- [vite-electron.config.ts:17-22](file://vite-electron.config.ts#L17-L22)
- [vite-electron.config.ts:61-68](file://vite-electron.config.ts#L61-L68)
- [.github/workflows/electron.yml:68-71](file://.github/workflows/electron.yml#L68-L71)

**Section sources**
- [vite-electron.config.ts:17-22](file://vite-electron.config.ts#L17-L22)
- [vite-electron.config.ts:61-68](file://vite-electron.config.ts#L61-L68)
- [.github/workflows/electron.yml:68-71](file://.github/workflows/electron.yml#L68-L71)

### Build Optimizations and Bundle Size Reduction
- Renderer build targets esnext and enables CSS module optimization in production mode.
- SSR externals exclude heavy Node-only packages from the client bundle.
- Main and preload builds externalize Node built-ins and Electron modules to reduce bundle size.
- Minification is disabled for Electron builds to aid debugging; consider enabling selectively if needed.

```mermaid
flowchart TD
Opt["Optimization Points"] --> T["Target: esnext"]
Opt --> CSS["optimizeCssModules (production)"]
Opt --> Ext["SSR externals (pg, ws, path)"]
Opt --> MExt["Main externals (Node/Electron)"]
Opt --> PExt["Preload externals (electron)"]
```

**Diagram sources**
- [vite-electron.config.ts:26-31](file://vite-electron.config.ts#L26-L31)
- [vite-electron.config.ts:40-45](file://vite-electron.config.ts#L40-L45)
- [electron/main/vite.config.ts:10-38](file://electron/main/vite.config.ts#L10-L38)
- [electron/preload/vite.config.ts:10-23](file://electron/preload/vite.config.ts#L10-L23)

**Section sources**
- [vite-electron.config.ts:26-31](file://vite-electron.config.ts#L26-L31)
- [vite-electron.config.ts:40-45](file://vite-electron.config.ts#L40-L45)
- [electron/main/vite.config.ts:10-38](file://electron/main/vite.config.ts#L10-L38)
- [electron/preload/vite.config.ts:10-23](file://electron/preload/vite.config.ts#L10-L23)

### Testing Builds
- Unpacked dev build command runs renderer and deps builds then invokes Electron Builder in directory mode for quick iteration.
- Development script builds dependencies, starts the Remix server, waits for it, and launches Electron pointing to the built main process.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant Script as "scripts/electron-dev.mjs"
participant Vite as "Vite Builds"
participant Server as "Remix Dev Server"
participant Electron as "Electron"
Dev->>Script : pnpm electron : dev
Script->>Vite : Build deps (main + preload)
Script->>Server : Start dev server
Script->>Script : Wait for server ready
Script->>Electron : Launch with main index.mjs
```

**Diagram sources**
- [package.json:48-54](file://package.json#L48-L54)
- [scripts/electron-dev.mjs:83-147](file://scripts/electron-dev.mjs#L83-L147)

**Section sources**
- [package.json:48-54](file://package.json#L48-L54)
- [scripts/electron-dev.mjs:83-147](file://scripts/electron-dev.mjs#L83-L147)

### Release Automation and Version Management
- GitHub Actions workflow triggers on push to the electron branch and on tags matching v*.
- Matrix strategy builds on ubuntu-latest, windows-latest, and macos-latest with Node 22.
- Artifacts include .exe, .dmg, .deb, .AppImage, and .zip files uploaded to a GitHub Release.
- Version is derived from npm_package_version injected into the renderer build.

```mermaid
flowchart TD
Trigger["Push tag v* or workflow_dispatch"] --> CI["GitHub Actions"]
CI --> Install["Install pnpm + deps"]
Install --> Build["Run platform-specific build scripts"]
Build --> Upload["Create Release with artifacts"]
```

**Diagram sources**
- [.github/workflows/electron.yml:1-98](file://.github/workflows/electron.yml#L1-L98)
- [package.json:17-22](file://package.json#L17-L22)
- [vite-electron.config.ts:17-22](file://vite-electron.config.ts#L17-L22)

**Section sources**
- [.github/workflows/electron.yml:1-98](file://.github/workflows/electron.yml#L1-L98)
- [package.json:17-22](file://package.json#L17-L22)
- [vite-electron.config.ts:17-22](file://vite-electron.config.ts#L17-L22)

## Dependency Analysis
- Electron Builder depends on app-builder-lib and related utilities; overrides are specified in pnpm configuration to resolve compatibility issues.
- Electron and electron-builder versions are pinned in devDependencies.
- CI installs dependencies via pnpm and caches the store for faster builds.

```mermaid
graph TB
Pkg["package.json devDependencies"] --> EB["electron-builder"]
Pkg --> EL["electron"]
Pkg --> EN["@electron/notarize"]
Pkg --> CR["crypto-browserify"]
Pkg --> SP["stream-browserify"]
Pkg --> TS["typescript"]
Pkg --> VT["vite"]
Pkg --> RR["@react-router/dev"]
Pkg --> PL["@playwright/test"]
Pkg --> VS["vitest"]
Pkg --> UNO["unocss"]
Pkg --> SC["sass-embedded"]
Pkg --> RI["ripgrep"]
Pkg --> FC["fast-check"]
Pkg --> FG["fast-glob"]
Pkg --> JSD["jsdom"]
Pkg --> FI["fake-indexeddb"]
Pkg --> CT["concurrently"]
Pkg --> RM["rimraf"]
Pkg --> ESL["eslint-config-prettier"]
Pkg --> EP["eslint-plugin-prettier"]
Pkg --> PRE["prettier"]
Pkg --> HUS["husky"]
Pkg --> WV["web-vitals"]
Pkg --> VPC["vite-plugin-copy"]
Pkg --> VCO["vite-plugin-optimize-css-modules"]
Pkg --> CFT["@cloudflare/vite-plugin"]
Pkg --> WRT["wrangler"]
Pkg --> WS["ws"]
Pkg --> ZD["zod"]
Pkg --> ZS["zustand"]
Pkg --> AI["ai"]
Pkg --> CH["chalk"]
Pkg --> CJ["chart.js"]
Pkg --> CVA["class-variance-authority"]
Pkg --> DF["date-fns"]
Pkg --> DI["diff"]
Pkg --> DP["dompurify"]
Pkg --> DV["dotenv"]
Pkg --> ELG["electron-log"]
Pkg --> EST["electron-store"]
Pkg --> EU["electron-updater"]
Pkg --> FS["file-saver"]
Pkg --> FM["framer-motion"]
Pkg --> IG["ignore"]
Pkg --> ISB["isbot"]
Pkg --> ISG["isomorphic-git"]
Pkg --> ITB["istextorbinary"]
Pkg --> JC["js-cookie"]
Pkg --> JP["jspdf"]
Pkg --> JZ["jszip"]
Pkg --> LR["lucide-react"]
Pkg --> MI["mime"]
Pkg --> NS["nanostores"]
Pkg --> OL["ollama-ai-provider-v2"]
Pkg --> PB["path-browserify"]
Pkg --> PG["pg"]
Pkg --> RC["react"]
Pkg --> RCJ["react-chartjs-2"]
Pkg --> RD["react-dnd"]
Pkg --> RDH["react-dnd-html5-backend"]
Pkg --> RDC["react-dom"]
Pkg --> RI2["react-icons"]
Pkg --> RMD["react-markdown"]
Pkg --> RQR["react-qrcode-logo"]
Pkg --> RRP["react-resizable-panels"]
Pkg --> RR2["react-router"]
PTK["react-toastify"]
Pkg --> RW["react-window"]
Pkg --> RH["rehype-raw"]
Pkg --> RHS["rehype-sanitize"]
Pkg --> RG["remark-gfm"]
Pkg --> RU["remix-utils"]
Pkg --> SH["shiki"]
Pkg --> UV["unist-util-visit"]
Pkg --> VNP["vite-plugin-node-polyfills"]
Pkg --> WR["wrangler"]
Pkg --> WS2["ws"]
Pkg --> ZD2["zod"]
Pkg --> ZS2["zustand"]
```

**Diagram sources**
- [package.json:169-217](file://package.json#L169-L217)

**Section sources**
- [package.json:169-217](file://package.json#L169-L217)

## Performance Considerations
- Use the packed build for production; avoid minification in Electron builds to simplify debugging unless necessary.
- Externalize heavy Node-only modules in SSR and main/preload builds to reduce bundle size.
- Leverage CSS module optimization in production builds.
- Increase Node heap size in CI to prevent out-of-memory errors during large builds.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Missing Linux build dependencies: Ensure rpm is installed on Ubuntu runners.
- Notarization failures: Verify APPLE_TEAM_ID is set and identity is not null for production builds.
- Build timeouts or OOM: Increase NODE_OPTIONS max_old_space_size in CI.
- Renderer import issues in Electron: The build replaces react-dom/server imports to use the browser variant for Electron compatibility.
- Preload format errors: Ensure preload is built as CommonJS; do not change to ESM.

**Section sources**
- [.github/workflows/electron.yml:59-65](file://.github/workflows/electron.yml#L59-L65)
- [notarize.cjs:10-14](file://notarize.cjs#L10-L14)
- [.github/workflows/electron.yml:68-71](file://.github/workflows/electron.yml#L68-L71)
- [vite-electron.config.ts:45-59](file://vite-electron.config.ts#L45-L59)
- [electron/preload/vite.config.ts:15-23](file://electron/preload/vite.config.ts#L15-L23)

## Conclusion
The CodeArt desktop build pipeline combines Vite-based renderer and Electron process builds with Electron Builder packaging for macOS, Windows, and Linux. GitHub Actions automates multi-platform builds and publishes artifacts to a GitHub Release. Notarization is integrated for macOS, and the update channel is configured for generic hosting. By following the environment setup, leveraging build optimizations, and addressing platform-specific requirements, you can reliably produce distributable installers and manage updates effectively.

[No sources needed since this section summarizes without analyzing specific files]