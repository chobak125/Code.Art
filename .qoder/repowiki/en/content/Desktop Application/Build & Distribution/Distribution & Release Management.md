# Distribution & Release Management

<cite>
**Referenced Files in This Document**
- [electron-builder.yml](file://electron-builder.yml)
- [electron-update.yml](file://electron-update.yml)
- [auto-update.ts](file://electron\main\utils\auto-update.ts)
- [generate-changelog.sh](file://.github\scripts\generate-changelog.sh)
- [api.update.ts](file://app\routes\api.update.ts)
- [NotificationsTab.tsx](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx)
- [notifications.ts](file://app\lib\api\notifications.ts)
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
This document explains the distribution channels and release management for the desktop application, focusing on auto-update configuration using a generic provider, version management strategies, artifact naming conventions, deployment to update servers, channel management (stable vs beta), rollback procedures, changelog generation, release notes automation, distribution monitoring, security considerations for updates, signature verification, user notification systems, troubleshooting update failures, and manual update procedures.

## Project Structure
The distribution and update system spans build configuration, runtime updater logic, server-side API behavior, and UI notifications:

- Build and publish configuration: electron-builder.yml
- Update metadata used by the updater: electron-update.yml
- Desktop auto-updater implementation: electron/main/utils/auto-update.ts
- Changelog generation script: .github/scripts/generate-changelog.sh
- Server-side update endpoint behavior: app/routes/api.update.ts
- User-facing notifications and update links: app/components/@settings/tabs/notifications/NotificationsTab.tsx and app/lib/api/notifications.ts

```mermaid
graph TB
subgraph "Build & Publish"
EB["electron-builder.yml"]
EU["electron-update.yml"]
end
subgraph "Desktop App"
AU["auto-update.ts"]
NT["NotificationsTab.tsx"]
NA["notifications.ts"]
end
subgraph "Server"
SU["api.update.ts"]
end
subgraph "CI"
GC["generate-changelog.sh"]
end
EB --> AU
EU --> AU
AU --> NT
NT --> NA
SU --> NT
GC --> EB
```

**Diagram sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [auto-update.ts:1-111](file://electron\main\utils\auto-update.ts#L1-L111)
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [notifications.ts:1-58](file://app\lib\api\notifications.ts#L1-L58)
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)
- [generate-changelog.sh:1-261](file://.github\scripts\generate-changelog.sh#L1-L261)

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [auto-update.ts:1-111](file://electron\main\utils\auto-update.ts#L1-L111)
- [generate-changelog.sh:1-261](file://.github\scripts\generate-changelog.sh#L1-L261)
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [notifications.ts:1-58](file://app\lib\api\notifications.ts#L1-L58)

## Core Components
- Build and publish configuration defines artifacts, targets, and the generic update provider URL.
- The desktop updater uses electron-updater with a custom update config path and prompts users before downloading or installing updates.
- Changelog generation parses conventional commits and PRs to produce structured release notes.
- The server-side update route instructs administrators to perform manual updates via git and build steps.
- Notifications UI surfaces update-related messages and provides links to view changes.

Key responsibilities:
- Artifact naming and publishing: electron-builder.yml
- Update metadata and provider: electron-update.yml
- Auto-update flow and user prompts: auto-update.ts
- Changelog automation: generate-changelog.sh
- Manual update instructions: api.update.ts
- Update notifications and links: NotificationsTab.tsx, notifications.ts

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [auto-update.ts:1-111](file://electron\main\utils\auto-update.ts#L1-L111)
- [generate-changelog.sh:1-261](file://.github\scripts\generate-changelog.sh#L1-L261)
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [notifications.ts:1-58](file://app\lib\api\notifications.ts#L1-L58)

## Architecture Overview
The update architecture integrates build-time configuration, runtime updater logic, CI-driven changelogs, and user notifications.

```mermaid
sequenceDiagram
participant Client as "Electron App"
participant Updater as "auto-update.ts"
participant Provider as "Generic Update Server"
participant UI as "NotificationsTab.tsx"
participant API as "api.update.ts"
Client->>Updater : Initialize updater and set updateConfigPath
Updater->>Provider : Check for updates (periodic + on demand)
Provider-->>Updater : UpdateInfo or none
Updater->>Client : Show dialog if update available
Client->>Updater : Download update (user consent)
Updater->>Provider : Download artifacts
Provider-->>Updater : Update downloaded event
Updater->>Client : Prompt restart to install
Client->>UI : Log update events and show notification
Note over Client,API : Server-side update is manual; API returns instructions
```

**Diagram sources**
- [auto-update.ts:13-101](file://electron\main\utils\auto-update.ts#L13-L101)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)

## Detailed Component Analysis

### Build and Publish Configuration (electron-builder.yml)
- Defines app identity, product name, directories, and files included in the build.
- Configures platform-specific targets: macOS dmg, Windows nsis installer, Linux AppImage/deb.
- Sets artifact naming patterns per platform and includes the update config file in the packaged resources.
- Publishes artifacts using a generic provider to a dedicated update server URL.

Artifact naming conventions:
- Windows: ${name}-${version}-${os}-${arch}.${ext}
- Linux: ${name}-${version}-${os}-${arch}.${ext}
- NSIS installer: ${name}-${version}-${os}-${arch}-setup.${ext}

Publishing:
- Provider: generic
- URL: https://updates.codeart.local/releases

Security considerations:
- macOS hardened runtime and entitlements are configured, which supports code signing and sandboxing.

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)

### Update Metadata (electron-update.yml)
- Specifies owner, repo, provider type, and base URL for update checks.
- Used by the desktop updater to locate the update manifest and artifacts.

Channel strategy:
- The generic provider URL can be pointed at different paths or hosts to represent stable vs beta channels. For example, separate URLs such as /releases/stable and /releases/beta can be used to manage channels.

**Section sources**
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)

### Desktop Auto-Updater (auto-update.ts)
- Initializes electron-updater with a logger and sets a custom update config path based on environment (development vs production).
- Disables automatic download; requires explicit user consent before downloading.
- Enables installation on app quit when an update is ready.
- Emits lifecycle events: checking-for-update, update-available, update-not-available, download-progress, update-downloaded.
- Periodically checks for updates every four hours.
- Logs errors and progress for diagnostics.

User interaction:
- Prompts the user to update when a new version is available.
- After download completes, prompts the user to restart and install.

Error handling:
- Catches and logs failures during update checks.
- Provides hooks to handle errors (currently commented out but available for integration).

**Section sources**
- [auto-update.ts:1-111](file://electron\main\utils\auto-update.ts#L1-L111)

### Changelog Generation (.github/scripts/generate-changelog.sh)
- Requires bash 4+ and supports both local and GitHub Actions environments.
- Determines compare base from latest tag or repository root for first release.
- Parses conventional commit types and categorizes them into sections with emojis.
- Handles merge commits and squash merges, extracting PR numbers and author information.
- Produces categorized sections: Features, Bug Fixes, Documentation, Styles, Code Refactoring, Performance Improvements, Tests, Build System, CI, Other Changes.
- Adds first-time contributors section and full changelog compare link.
- Outputs content to GitHub Actions output and prints to stdout for local testing.

Release notes automation:
- Integrates with CI to generate structured release notes automatically.
- Encourages conventional commits to ensure consistent categorization.

**Section sources**
- [generate-changelog.sh:1-261](file://.github\scripts\generate-changelog.sh#L1-L261)

### Server-Side Update Endpoint (app/routes/api.update.ts)
- Rejects non-POST requests with a 405 status.
- Returns a 400 response instructing administrators to perform manual updates via git fetch/pull, install dependencies, and build.

Manual update procedure:
- Navigate to project directory.
- Run git fetch upstream.
- Run git pull upstream main.
- Run pnpm install.
- Run pnpm run build.

This enforces controlled deployments on server environments where auto-updates are not appropriate.

**Section sources**
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)

### Update Notifications and Links (NotificationsTab.tsx, notifications.ts)
- Notifications tab filters logs and highlights update-related entries.
- Renders details for update notifications including current version, latest version, branch, and a button to open change links.
- Uses log store to track read/unread state and counts unread notifications.
- Supports marking individual or all notifications as read.

Distribution monitoring:
- Update events are logged and surfaced in the notifications UI, enabling visibility into update activity and user interactions.

**Section sources**
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [notifications.ts:1-58](file://app\lib\api\notifications.ts#L1-L58)

## Dependency Analysis
The update system depends on:
- electron-builder for packaging and publishing artifacts.
- electron-updater for runtime update checks and downloads.
- A generic update server hosting manifests and artifacts.
- CI scripts for changelog generation.
- UI components for user notifications and actions.

```mermaid
graph LR
EB["electron-builder.yml"] --> PKG["Packaged App"]
EU["electron-update.yml"] --> PKG
PKG --> AU["auto-update.ts"]
AU --> UPD["Update Server (generic)"]
GC["generate-changelog.sh"] --> REL["Release Notes"]
SU["api.update.ts"] --> ADM["Admin Instructions"]
NT["NotificationsTab.tsx"] --> LOGS["Log Store"]
NA["notifications.ts"] --> LOGS
```

**Diagram sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [auto-update.ts:1-111](file://electron\main\utils\auto-update.ts#L1-L111)
- [generate-changelog.sh:1-261](file://.github\scripts\generate-changelog.sh#L1-L261)
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [notifications.ts:1-58](file://app\lib\api\notifications.ts#L1-L58)

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [electron-update.yml:1-5](file://electron-update.yml#L1-L5)
- [auto-update.ts:1-111](file://electron\main\utils\auto-update.ts#L1-L111)
- [generate-changelog.sh:1-261](file://.github\scripts\generate-changelog.sh#L1-L261)
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [notifications.ts:1-58](file://app\lib\api\notifications.ts#L1-L58)

## Performance Considerations
- Periodic update checks occur every four hours; adjust frequency based on network conditions and user experience.
- Disable auto-download to avoid unnecessary bandwidth usage; require explicit user action.
- Use generic provider with CDN-backed update server to minimize latency.
- Keep update manifests small and incremental where possible to reduce download size.
- Monitor update logs and notifications to detect performance regressions early.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Update check fails:
  - Verify update config path and provider URL.
  - Ensure the update server is reachable and serves valid manifests.
  - Check logs emitted by the updater for error details.
- Download stalls or fails:
  - Confirm network connectivity and firewall rules.
  - Validate artifact availability at the generic provider URL.
  - Inspect download progress logs.
- Installation prompt does not appear:
  - Ensure autoInstallOnAppQuit is enabled and user consent was granted.
  - Restart the app after download completion to trigger installation.
- Manual update required on server:
  - Follow the instructions returned by the server-side update endpoint.

Rollback procedures:
- Revert the update server’s published artifacts to the previous version.
- Pin the client’s update config to the desired channel (stable vs beta) by adjusting the provider URL.
- Communicate rollback via notifications and provide manual update instructions through the server endpoint.

Signature verification and security:
- Enable code signing for macOS builds and ensure hardened runtime settings are applied.
- Configure the update server to serve signed artifacts and enforce HTTPS.
- Validate signatures in the updater before installation (extend auto-update.ts to verify signatures if required by policy).

User notification systems:
- Surface update events in the notifications UI.
- Provide clear messages about current and latest versions, branches, and links to view changes.
- Allow users to mark notifications as read and filter update-related logs.

**Section sources**
- [auto-update.ts:1-111](file://electron\main\utils\auto-update.ts#L1-L111)
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [api.update.ts:1-22](file://app\routes\api.update.ts#L1-L22)
- [NotificationsTab.tsx:44-170](file://app\components\@settings\tabs\notifications\NotificationsTab.tsx#L44-L170)
- [notifications.ts:1-58](file://app\lib\api\notifications.ts#L1-L58)

## Conclusion
The distribution and release management system combines robust build configuration, a user-consent-driven auto-updater, automated changelog generation, and clear user notifications. By using a generic provider and separating channels via URLs, teams can manage stable and beta releases effectively. Security is supported through code signing and hardened runtime settings, while manual update instructions ensure safe server deployments. Monitoring and troubleshooting guidance help maintain reliability and user trust throughout the update lifecycle.

[No sources needed since this section summarizes without analyzing specific files]