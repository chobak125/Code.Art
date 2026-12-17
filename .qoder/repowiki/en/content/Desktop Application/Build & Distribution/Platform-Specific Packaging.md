# Platform-Specific Packaging

<cite>
**Referenced Files in This Document**
- [electron-builder.yml](file://electron-builder.yml)
- [notarize.cjs](file://notarize.cjs)
- [package.json](file://package.json)
- [electron.yml](file://.github/workflows/electron.yml)
- [entitlements.mac.plist](file://assets/entitlements.mac.plist)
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
This document explains the platform-specific packaging configuration for the desktop application built with Electron and electron-builder. It covers macOS DMG creation, code signing and Gatekeeper notarization, Windows NSIS installer configuration (including custom installation dialogs and system integration), Linux AppImage and DEB package creation, icon management, application metadata, entitlements, certificate management, signing workflows, and distribution preparation across platforms.

## Project Structure
The packaging is primarily configured via a single electron-builder configuration file, a notarization helper script, and CI workflow orchestration. Icons and entitlements are stored under assets. The build scripts in package.json invoke electron-builder per platform.

```mermaid
graph TB
A["package.json<br/>scripts"] --> B["electron-builder.yml<br/>targets & options"]
B --> C["macOS: dmg + hardened runtime + entitlements"]
B --> D["Windows: nsis installer"]
B --> E["Linux: AppImage + deb"]
F["notarize.cjs"] --> C
G[".github/workflows/electron.yml<br/>CI matrix"] --> A
H["assets/icons/*<br/>icon.icns/icon.ico/icon.png"] --> B
I["assets/entitlements.mac.plist"] --> C
```

**Diagram sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)
- [package.json:48-58](file://package.json#L48-L58)
- [electron.yml:1-98](file://.github/workflows/electron.yml#L1-L98)

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [package.json:48-58](file://package.json#L48-L58)
- [.github/workflows/electron.yml:1-98](file://.github/workflows/electron.yml#L1-L98)

## Core Components
- electron-builder configuration defines app identity, output directories, files to include, per-platform targets, icons, categories, and publishing settings.
- Notarization helper integrates @electron/notarize to sign and notarize macOS builds using notarytool.
- CI workflow orchestrates multi-OS builds and publishes artifacts to GitHub Releases.

Key responsibilities:
- macOS: DMG target, hardened runtime, entitlements, optional notarization.
- Windows: NSIS installer with interactive install flow and shortcuts.
- Linux: AppImage and DEB packages with category metadata.
- Cross-platform: artifact naming, publish URL, Electron download mirror.

**Section sources**
- [electron-builder.yml:1-62](file://electron-builder.yml#L1-L62)
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)
- [package.json:48-58](file://package.json#L48-L58)

## Architecture Overview
The packaging pipeline is driven by npm scripts that call electron-builder. On macOS, a post-build step can run the notarization script. CI triggers builds on multiple runners and uploads artifacts.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant NPM as "npm/pnpm scripts"
participant EB as "electron-builder"
participant MAC as "macOS Runner"
participant WIN as "Windows Runner"
participant LIN as "Linux Runner"
participant GH as "GitHub Releases"
Dev->>NPM : Run platform build script
NPM->>EB : Build app and packages
EB-->>MAC : macOS DMG (hardened, entitlements)
EB-->>WIN : Windows NSIS installer
EB-->>LIN : Linux AppImage + DEB
Note over MAC : Optional notarization via notarize.cjs
EB-->>GH : Upload artifacts (if configured)
```

**Diagram sources**
- [package.json:48-58](file://package.json#L48-L58)
- [electron-builder.yml:20-44](file://electron-builder.yml#L20-L44)
- [electron.yml:67-98](file://.github/workflows/electron.yml#L67-L98)

## Detailed Component Analysis

### macOS Packaging: DMG, Code Signing, Entitlements, and Notarization
- Target: DMG with hardened runtime enabled.
- Identity: Set to null in configuration; when null, signing and notarization are skipped during development.
- Entitlements: Path provided for both app and inherited entitlements.
- Gatekeeper assessment: Disabled in builder config; notarization is handled separately.
- Notarization: Script uses @electron/notarize with notarytool and requires APPLE_TEAM_ID environment variable.

```mermaid
flowchart TD
Start(["Build macOS"]) --> CheckIdentity{"mac.identity == null?"}
CheckIdentity --> |Yes| SkipNotarize["Skip notarization"]
CheckIdentity --> |No| Notarize["Run notarize.cjs"]
Notarize --> Tool{"tool = 'notarytool'"}
Tool --> TeamId{"APPLE_TEAM_ID set?"}
TeamId --> |Yes| Submit["Submit to Apple Notary"]
TeamId --> |No| Fail["Fail: missing team id"]
Submit --> Done(["DMG ready"])
SkipNotarize --> Done
```

**Diagram sources**
- [electron-builder.yml:20-31](file://electron-builder.yml#L20-L31)
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)

Operational notes:
- To enable signing and notarization, set mac.identity to a valid Developer ID Application certificate and provide APPLE_TEAM_ID.
- Ensure the entitlements file exists at the specified path and includes required permissions for your app’s capabilities.
- GatekeeperAssess is disabled in builder config; notarization must be performed after signing.

**Section sources**
- [electron-builder.yml:20-31](file://electron-builder.yml#L20-L31)
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)
- [package.json:55-58](file://package.json#L55-L58)

### Windows Packaging: NSIS Installer Configuration and System Integration
- Target: NSIS installer with interactive mode (oneClick: false).
- User choices: Allow changing installation directory; create desktop and start menu shortcuts.
- Artifact naming: Includes name, version, OS, arch, and setup suffix.
- Category and icon: Configured for Windows.

```mermaid
flowchart TD
WStart(["Build Windows"]) --> NSIS["NSIS installer"]
NSIS --> Options["Interactive install<br/>Custom dir allowed<br/>Shortcuts created"]
Options --> Artifacts["Artifact: name-version-os-arch-setup.ext"]
Artifacts --> WEnd(["Installer ready"])
```

**Diagram sources**
- [electron-builder.yml:32-37](file://electron-builder.yml#L32-L37)
- [electron-builder.yml:46-53](file://electron-builder.yml#L46-L53)

Operational notes:
- Customize installer UI or behavior by extending the NSIS section in the configuration if needed.
- Ensure the Windows icon file is present at the configured path.

**Section sources**
- [electron-builder.yml:32-37](file://electron-builder.yml#L32-L37)
- [electron-builder.yml:46-53](file://electron-builder.yml#L46-L53)

### Linux Packaging: AppImage and DEB Packages
- Targets: AppImage and DEB.
- Icon and category: Configured for Linux.
- Artifact naming: Includes name, version, OS, arch.

```mermaid
flowchart TD
LStart(["Build Linux"]) --> PkgA["AppImage"]
LStart --> PkgB["DEB"]
PkgA --> LArtifacts["name-version-linux-arch.AppImage"]
PkgB --> LArtifacts
LArtifacts --> LEnd(["Packages ready"])
```

**Diagram sources**
- [electron-builder.yml:38-44](file://electron-builder.yml#L38-L44)

Operational notes:
- For DEB repository publishing, configure a generic provider with a URL pointing to your repository host.
- Ensure all native dependencies are available on target distributions or bundled appropriately.

**Section sources**
- [electron-builder.yml:38-44](file://electron-builder.yml#L38-L44)

### Icon Management and Application Metadata
- Icons:
  - macOS: .icns
  - Windows: .ico
  - Linux: .png
- Metadata:
  - appId, productName, main entry point, extraMetadata, asarUnpack rules.
  - Categories for macOS and Linux.
  - Artifact naming patterns for consistent outputs.

```mermaid
classDiagram
class AppMetadata {
+string appId
+string productName
+string main
+array asarUnpack
+object mac
+object win
+object linux
}
class Icons {
+string macIcon
+string winIcon
+string linuxIcon
}
AppMetadata --> Icons : "references"
```

**Diagram sources**
- [electron-builder.yml:1-18](file://electron-builder.yml#L1-L18)
- [electron-builder.yml:20-44](file://electron-builder.yml#L20-L44)

**Section sources**
- [electron-builder.yml:1-18](file://electron-builder.yml#L1-L18)
- [electron-builder.yml:20-44](file://electron-builder.yml#L20-L44)

### Certificate Management and Signing Workflows
- Development builds:
  - mac.identity is null; signing and notarization are skipped.
- Production builds:
  - Provide a valid Developer ID Application certificate identity.
  - Set APPLE_TEAM_ID for notarization.
  - Ensure entitlements file is present and correct.

```mermaid
flowchart TD
CStart(["Configure Signing"]) --> Dev{"Development?"}
Dev --> |Yes| NoSign["identity=null<br/>Skip signing/notarization"]
Dev --> |No| Prod["Set mac.identity<br/>Provide APPLE_TEAM_ID"]
Prod --> Sign["Code-sign app bundle"]
Sign --> Notarize["Notarize with notarytool"]
Notarize --> Publish["Publish signed artifacts"]
```

**Diagram sources**
- [electron-builder.yml:20-31](file://electron-builder.yml#L20-L31)
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)

**Section sources**
- [electron-builder.yml:20-31](file://electron-builder.yml#L20-L31)
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)

### Distribution Preparation and Publishing
- Publish provider: Generic HTTP server.
- Update URL: Configured for auto-updates.
- CI: Builds on Ubuntu, Windows, and macOS; uploads artifacts to GitHub Releases.

```mermaid
graph TB
P["publish.provider=generic"] --> U["url=https://updates.codeart.local/releases"]
CI[".github/workflows/electron.yml"] --> GH["GitHub Releases"]
GH --> Artifacts["dist/*.exe, *.dmg, *.deb, *.AppImage, *.zip"]
```

**Diagram sources**
- [electron-builder.yml:56-58](file://electron-builder.yml#L56-L58)
- [.github/workflows/electron.yml:81-98](file://.github/workflows/electron.yml#L81-L98)

**Section sources**
- [electron-builder.yml:56-58](file://electron-builder.yml#L56-L58)
- [.github/workflows/electron.yml:81-98](file://.github/workflows/electron.yml#L81-L98)

## Dependency Analysis
- electron-builder is used to build and package the app across platforms.
- @electron/notarize is used for macOS notarization.
- CI depends on runner environments and installs Linux dependencies where necessary.

```mermaid
graph LR
PKG["package.json"] --> EB["electron-builder"]
PKG --> NOT["@electron/notarize"]
CI[".github/workflows/electron.yml"] --> EB
CI --> RUN["Runner OS"]
RUN --> LINUX["Ubuntu: rpm"]
```

**Diagram sources**
- [package.json:169-217](file://package.json#L169-L217)
- [.github/workflows/electron.yml:59-65](file://.github/workflows/electron.yml#L59-L65)

**Section sources**
- [package.json:169-217](file://package.json#L169-L217)
- [.github/workflows/electron.yml:59-65](file://.github/workflows/electron.yml#L59-L65)

## Performance Considerations
- Use asarUnpack selectively to avoid unnecessary unpacking of large resources.
- Keep entitlements minimal to reduce signing overhead.
- Cache pnpm store in CI to speed up dependency resolution.
- Limit node memory for builds to prevent OOM on resource-constrained runners.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- macOS notarization fails:
  - Ensure mac.identity is set to a valid Developer ID Application certificate.
  - Verify APPLE_TEAM_ID is exported in the build environment.
  - Confirm entitlements file path matches configuration.
- Gatekeeper warnings:
  - Ensure notarization completes successfully after signing.
  - Re-check hardenedRuntime and entitlements alignment with app capabilities.
- Windows installer issues:
  - Validate NSIS options and ensure icon paths exist.
  - Confirm oneClick=false allows user customization.
- Linux package failures:
  - Install required system dependencies (e.g., rpm) on Ubuntu runners.
  - Verify category and icon paths.

**Section sources**
- [notarize.cjs:1-32](file://notarize.cjs#L1-L32)
- [electron-builder.yml:20-44](file://electron-builder.yml#L20-L44)
- [.github/workflows/electron.yml:59-65](file://.github/workflows/electron.yml#L59-L65)

## Conclusion
The project uses electron-builder to produce platform-specific packages with clear separation of concerns: macOS DMG with hardened runtime and optional notarization, Windows NSIS installer with interactive UX, and Linux AppImage/DEB packages. CI automates builds and releases. To move from development to production, configure code signing identities and environment variables, validate entitlements, and ensure notarization succeeds before distribution.

[No sources needed since this section summarizes without analyzing specific files]