# Auto-Update System

<cite>
**Referenced Files in This Document**
- [auto-update.ts](file://electron/main/utils/auto-update.ts)
- [index.ts](file://electron/main/index.ts)
- [api.update.ts](file://app/routes/api.update.ts)
- [updates.ts](file://app/lib/api/updates.ts)
- [platform.ts](file://app/config/platform.ts)
- [electron-builder.yml](file://electron-builder.yml)
- [electron-update.yml](file://electron-update.yml)
- [package.json](file://package.json)
- [update-stable.yml](file://.github/workflows/update-stable.yml)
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
This document explains the auto-update system for the desktop application. It covers update checking, download management, installation procedures, platform-specific configuration, error handling, and release workflows. The implementation uses Electron’s main process to integrate with electron-updater, while a web route provides server-side guidance for manual updates. A GitHub Actions workflow automates version bumping, changelog generation, tagging, and publishing.

## Project Structure
The auto-update system spans both the Electron main process and the web routes:
- Electron main process initializes and configures the updater, handles user prompts, and schedules periodic checks.
- Web route returns instructions for manual updates on server environments.
- Configuration files define build targets, publish endpoints, and updater metadata.
- Platform feature flags control remote update checks from the renderer.

```mermaid
graph TB
subgraph "Electron Main Process"
M["Main Entry<br/>index.ts"]
AU["Auto Updater Setup<br/>auto-update.ts"]
end
subgraph "Web Routes"
R["Update Route<br/>api.update.ts"]
end
subgraph "Config"
EB["electron-builder.yml"]
EU["electron-update.yml"]
PKG["package.json"]
PF["platform.ts"]
end
subgraph "CI/CD"
GH["GitHub Workflow<br/>update-stable.yml"]
end
M --> AU
AU --> EB
AU --> EU
R --> PKG
PF --> R
GH --> EB
GH --> PKG
```

**Diagram sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [package.json:1-247](file://package.json#L1-L247)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

**Section sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [package.json:1-247](file://package.json#L1-L247)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

## Core Components
- Electron main entrypoint conditionally enables auto-update via an environment flag and calls the setup function.
- Auto-updater module configures logging, update config path, download behavior, user prompts, progress tracking, and periodic checks.
- Web route enforces manual updates on server environments and returns step-by-step instructions.
- Renderer-side update check utility compares local and remote versions and reports errors.
- Build and publish configuration defines platforms, artifacts, and generic provider URL.
- CI workflow automates version bumping, changelog generation, tagging, and creating GitHub releases.

Key responsibilities:
- Update checking: Electron main process triggers checks; renderer can compare versions when enabled.
- Download management: electron-updater handles downloads; UI prompts confirm before downloading.
- Installation: On downloaded update, app prompts restart to install automatically.
- Platform configuration: electron-builder.yml sets targets (macOS dmg, Windows nsis, Linux AppImage/deb).
- Release automation: GitHub Actions bumps version, generates changelog, tags, and publishes release.

**Section sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)
- [updates.ts:1-116](file://app/lib/api/updates.ts#L1-L116)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

## Architecture Overview
The auto-update architecture integrates Electron main process logic with electron-updater and a generic update provider. The renderer may perform lightweight version comparison if remote update checks are enabled. CI automates release creation which populates the update provider.

```mermaid
sequenceDiagram
participant App as "Electron App"
participant Main as "Main Process<br/>index.ts"
participant Updater as "Auto Updater<br/>auto-update.ts"
participant Provider as "Generic Update Provider"
participant UI as "User Prompts"
App->>Main : Start
Main->>Updater : setupAutoUpdater()
Updater->>Provider : checkForUpdates()
Provider-->>Updater : UpdateInfo or None
alt Update Available
Updater->>UI : Prompt "Update Now?"
UI-->>Updater : User confirms
Updater->>Provider : downloadUpdate()
Provider-->>Updater : Progress events
Updater->>UI : Prompt "Restart to Install?"
UI-->>Updater : User confirms
Updater->>App : quitAndInstall()
else No Update
Updater->>UI : Log "No update available"
end
```

**Diagram sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)

## Detailed Component Analysis

### Electron Main Process Integration
- Conditionally enables auto-update based on environment variable.
- Calls setupAutoUpdater to configure logger, update config path, and behaviors.
- Periodic checks run every four hours; errors are logged without crashing.

```mermaid
flowchart TD
Start(["App Ready"]) --> CheckEnv{"CODEART_ENABLE_AUTO_UPDATE == 'true'?"}
CheckEnv --> |Yes| Setup["setupAutoUpdater()"]
CheckEnv --> |No| Skip["Skip Auto-Update"]
Setup --> Configure["Set Logger & Config Path"]
Configure --> Events["Register Events:<br/>checking-for-update,<br/>update-available,<br/>download-progress,<br/>update-downloaded"]
Events --> InitialCheck["checkForUpdates()"]
InitialCheck --> Schedule["setInterval(4h)"]
Schedule --> Loop["Periodic Checks"]
```

**Diagram sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)

**Section sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)

### Auto-Updater Module
- Configures electron-updater logger and update config path.
- Disables automatic download; requires user confirmation.
- Handles update-available dialog and initiates download upon confirmation.
- Tracks download progress and prompts restart to install after successful download.
- Logs errors and performs periodic checks.

```mermaid
classDiagram
class AutoUpdater {
+logger
+updateConfigPath
+autoDownload
+autoInstallOnAppQuit
+on("checking-for-update")
+on("update-available", handler)
+on("update-not-available")
+on("download-progress", handler)
+on("update-downloaded", handler)
+checkForUpdates()
+downloadUpdate()
+quitAndInstall()
}
```

**Diagram sources**
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)

**Section sources**
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)

### Web Update Route
- Enforces that updates must be performed manually on server environments.
- Returns HTTP 400 with clear instructions for updating via git and pnpm.

```mermaid
flowchart TD
Request(["POST /api/update"]) --> Validate{"Method == POST?"}
Validate --> |No| Error405["Return 405 Method Not Allowed"]
Validate --> |Yes| Manual["Return Instructions:<br/>git fetch/pull,<br/>pnpm install/build"]
Manual --> End(["HTTP 400 with Guidance"])
```

**Diagram sources**
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)

**Section sources**
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)

### Renderer Update Check Utility
- Compares local and remote package.json versions using semantic comparison.
- Respects platform feature flag for remote update checks.
- Categorizes errors (network vs unknown) and stores acknowledged updates locally.

```mermaid
flowchart TD
Start(["checkForUpdates()"]) --> FeatureFlag{"remoteUpdateCheck Enabled?"}
FeatureFlag --> |No| ReturnFalse["Return {available:false, version:'1.0.0'}"]
FeatureFlag --> |Yes| FetchLocal["Fetch Local /package.json"]
FetchLocal --> ParseLocal["Parse Version"]
ParseLocal --> FetchRemote["Fetch Remote /package.json"]
FetchRemote --> ParseRemote["Parse Version"]
ParseRemote --> Compare{"compareVersions(remote, local) > 0?"}
Compare --> |Yes| Available["Return {available:true, version:remote}"]
Compare --> |No| NotAvailable["Return {available:false, version:local}"]
FetchLocal --> |Error| NetworkErr["Return {error:{type:'network', message}}"]
FetchRemote --> |Error| NetworkErr
ParseLocal --> |Error| UnknownErr["Return {error:{type:'unknown', message}}"]
ParseRemote --> |Error| UnknownErr
```

**Diagram sources**
- [updates.ts:1-116](file://app/lib/api/updates.ts#L1-L116)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

**Section sources**
- [updates.ts:1-116](file://app/lib/api/updates.ts#L1-L116)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)

### Build and Publish Configuration
- electron-builder.yml defines app identity, output directories, extra metadata, and platform targets.
- macOS target uses dmg with hardened runtime and entitlements.
- Windows target uses nsis installer with custom artifact naming.
- Linux targets include AppImage and deb packages.
- Generic provider URL points to the update endpoint used by electron-updater.
- electron-update.yml specifies owner, repo, provider type, and URL for update metadata.

```mermaid
graph LR
Builder["electron-builder.yml"] --> Targets["macOS dmg<br/>Windows nsis<br/>Linux AppImage/deb"]
Builder --> Publish["publish.provider=generic<br/>url=https://updates.codeart.local/releases"]
UpdaterCfg["electron-update.yml"] --> Meta["owner/repo/provider/url"]
Meta --> Provider["Update Provider"]
Targets --> Artifacts["Platform Artifacts"]
```

**Diagram sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)

### Release Automation Workflow
- Triggers on push to main with specific commit messages.
- Determines version bump (major/minor/patch), updates package.json, generates changelog.
- Commits changes, creates tags, pushes stable branch, and creates GitHub release with notes.

```mermaid
flowchart TD
Push(["Push to main"]) --> CheckMsg{"Commit contains '#release'?"}
CheckMsg --> |No| End(["No Action"])
CheckMsg --> |Yes| Bump["Determine Bump Type<br/>major/minor/patch"]
Bump --> UpdatePkg["Update package.json version"]
UpdatePkg --> Changelog["Generate Changelog"]
Changelog --> Commit["Commit Changes"]
Commit --> Tag["Tag Release vX.Y.Z"]
Tag --> Stable["Merge/Push Stable Branch"]
Stable --> Release["Create GitHub Release with Notes"]
```

**Diagram sources**
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

**Section sources**
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

## Dependency Analysis
- Electron main process depends on electron-updater for update lifecycle management.
- Auto-updater module depends on electron-log for logging and Electron APIs for dialogs.
- Web route is independent of electron-updater and serves manual update instructions.
- Renderer update check depends on platform configuration and network access.
- Build configuration depends on electron-builder and generic provider settings.
- CI workflow depends on Node.js, pnpm, semver, and GitHub CLI.

```mermaid
graph TB
Main["index.ts"] --> Updater["auto-update.ts"]
Updater --> EUpd["electron-updater"]
Updater --> ELog["electron-log"]
Updater --> ElectronAPI["Electron APIs"]
Route["api.update.ts"] --> Pkg["package.json"]
Renderer["updates.ts"] --> Platform["platform.ts"]
Builder["electron-builder.yml"] --> Provider["Generic Provider URL"]
CI["update-stable.yml"] --> Pkg
CI --> Builder
```

**Diagram sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)
- [updates.ts:1-116](file://app/lib/api/updates.ts#L1-L116)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

**Section sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)
- [updates.ts:1-116](file://app/lib/api/updates.ts#L1-L116)
- [platform.ts:1-45](file://app/config/platform.ts#L1-L45)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

## Performance Considerations
- Disable auto-download to avoid unnecessary bandwidth usage; prompt users explicitly.
- Use periodic checks at reasonable intervals (four hours) to balance freshness and network load.
- Leverage generic provider caching and CDN-backed endpoints to reduce latency.
- Keep update payloads minimal; rely on platform-native packaging for efficient distribution.
- Avoid heavy operations during update checks; log only essential information.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Update not detected: Ensure CODEART_ENABLE_AUTO_UPDATE is set to true in the Electron environment. Verify update config path points to a valid electron-update.yml.
- Network errors: Renderer update check categorizes network errors; verify connectivity and proxy settings. For Electron, ensure network permissions and provider URL accessibility.
- Download failures: Review logs for download-progress events and error messages. Confirm provider URL and artifact availability.
- Installation prompts: If restart does not apply update, call quitAndInstall again after confirming user intent.
- Server environment updates: Use the provided manual steps via the API route response.

**Section sources**
- [index.ts:649-651](file://electron/main/index.ts#L649-L651)
- [auto-update.ts:13-101](file://electron/main/utils/auto-update.ts#L13-L101)
- [api.update.ts:1-22](file://app/routes/api.update.ts#L1-L22)
- [updates.ts:1-116](file://app/lib/api/updates.ts#L1-L116)

## Conclusion
The auto-update system combines Electron main process integration with electron-updater, a generic update provider, and a CI-driven release workflow. It emphasizes user consent, controlled downloads, and clear error handling. Platform-specific configurations ensure consistent builds across macOS, Windows, and Linux. While signing verification and rollback mechanisms are not implemented in the current codebase, the structure supports future enhancements such as signature validation and staged rollouts.

[No sources needed since this section summarizes without analyzing specific files]