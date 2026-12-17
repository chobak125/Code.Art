# Security and Validation System

<cite>
**Referenced Files in This Document**
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/main/utils/codex-bridge.ts](file://electron/main/utils/codex-bridge.ts)
- [electron/main/utils/safe-vault.ts](file://electron/main/utils/safe-vault.ts)
- [app/lib/.server/runtime/workspace-paths.ts](file://app/lib/.server/runtime/workspace-paths.ts)
- [app/utils/url.ts](file://app/utils/url.ts)
- [tests/unit/phase5-desktop-codex.spec.ts](file://tests/unit/phase5-desktop-codex.spec.ts)
- [tests/unit/phase3-runtime-security-and-gateway.spec.ts](file://tests/unit/phase3-runtime-security-and-gateway.spec.ts)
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
This document explains the IPC security and validation system used by the desktop application. It focuses on:
- Validating that IPC requests originate from trusted CodeArt renderer processes using `requireTrustedDesktopSender`.
- Validating workspace directories with `getGrantedWorkspaceDir` and resolving safe local paths with `resolveSafeLocalPath`.
- Sanitizing file paths and preventing path traversal.
- Validating URLs for remote server connections through `normalizeDesktopServerUrl`.
- Managing API keys and tokens securely via the `safe-vault` utilities.
- Providing examples of secure file operations, authenticated API calls, and error handling for security violations.

The goal is to make the security model understandable while preserving precise references to implementation files.

## Project Structure
The security logic spans the Electron main process, preload bridge utilities, runtime workspace path helpers, and URL validation utilities:

```mermaid
graph TB
subgraph "Electron Main Process"
A["index.ts<br/>IPC handlers"]
B["codex-bridge.ts<br/>resolveSafeLocalPath<br/>readLocalWorkspaceSnapshot"]
C["safe-vault.ts<br/>saveVaultSecret<br/>readVaultSecret<br/>saveLocalApiKeys<br/>readLocalApiKeys"]
end
subgraph "Runtime Path Helpers"
D["workspace-paths.ts<br/>getWorkspaceHostDir<br/>sanitizeIdSegment<br/>resolveSafeWorkspacePath"]
end
subgraph "URL Validation"
E["url.ts<br/>isValidUrl<br/>isAllowedUrl"]
end
A --> B
A --> C
A --> D
A --> E
```

**Diagram sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)
- [app/lib/.server/runtime/workspace-paths.ts:17-32](file://app/lib/.server/runtime/workspace-paths.ts#L17-L32)
- [app/lib/.server/runtime/workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [app/utils/url.ts:16-42](file://app/utils/url.ts#L16-L42)

**Section sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)
- [app/lib/.server/runtime/workspace-paths.ts:17-32](file://app/lib/.server/runtime/workspace-paths.ts#L17-L32)
- [app/lib/.server/runtime/workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [app/utils/url.ts:16-42](file://app/utils/url.ts#L16-L42)

## Core Components
- `requireTrustedDesktopSender`: Ensures every IPC handler is invoked only by the trusted main frame of the active CodeArt window.
- `getGrantedWorkspaceDir`: Returns the user-selected local workspace directory after validating it is absolute and previously granted.
- `resolveSafeLocalPath`: Resolves a relative path strictly inside the granted workspace, rejecting traversal and symlink escapes.
- `normalizeDesktopServerUrl`: Normalizes and validates the remote desktop server URL, allowing HTTPS or loopback HTTP.
- `safe-vault` utilities: Encrypts and stores secrets such as API keys and desktop tokens using the OS keychain.
- `resolveSafeWorkspacePath`: Server-side helper that resolves container-safe paths within a workspace root, blocking traversal and symlink escapes.

These components work together to enforce trust boundaries, restrict filesystem access, validate network endpoints, and protect sensitive credentials.

**Section sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/index.ts:88-96](file://electron/main/index.ts#L88-L96)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)
- [app/lib/.server/runtime/workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)

## Architecture Overview
The IPC flow enforces multiple layers of validation before performing privileged actions:

```mermaid
sequenceDiagram
participant Renderer as "Renderer Process"
participant Main as "Electron Main (index.ts)"
participant Bridge as "Codex Bridge (codex-bridge.ts)"
participant Vault as "Safe Vault (safe-vault.ts)"
participant FS as "Filesystem"
participant Remote as "Remote Desktop Server"
Renderer->>Main : IPC request (e.g., read-file)
Main->>Main : requireTrustedDesktopSender()
Main->>Main : getGrantedWorkspaceDir()
Main->>Bridge : resolveSafeLocalPath(workspaceDir, relativePath)
Bridge-->>Main : Safe absolute path
Main->>FS : readFile(safePath)
FS-->>Main : File content
Main-->>Renderer : Response
Note over Main,Vault : Authenticated flows use vault-stored tokens
Renderer->>Main : IPC connect/disconnect
Main->>Vault : saveVaultSecret/readVaultSecret
Main->>Remote : fetch /api/auth/desktop-token or /api/auth/logout
Remote-->>Main : Token or logout result
Main->>Vault : Persist token if valid
```

**Diagram sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/index.ts:115-176](file://electron/main/index.ts#L115-L176)
- [electron/main/index.ts:337-362](file://electron/main/index.ts#L337-L362)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)

## Detailed Component Analysis

### IPC Trust Enforcement: `requireTrustedDesktopSender`
This function validates that an IPC call originates from the expected renderer context:
- Checks that the main window exists and is not destroyed.
- Verifies `event.sender` matches the main window’s web contents.
- Ensures the sender frame is the main frame.

If any check fails, the handler throws an error, preventing untrusted code from invoking privileged IPC methods.

```mermaid
flowchart TD
Start(["IPC Handler Entry"]) --> CheckWin["Check main window exists and is not destroyed"]
CheckWin --> WinOk{"Window OK?"}
WinOk --> |No| ThrowError["Throw IPC trust error"]
WinOk --> |Yes| CheckSender["Compare event.sender with main window webContents"]
CheckSender --> SenderOk{"Sender matches?"}
SenderOk --> |No| ThrowError
SenderOk --> |Yes| CheckFrame["Verify event.senderFrame is main frame"]
CheckFrame --> FrameOk{"Frame is main?"}
FrameOk --> |No| ThrowError
FrameOk --> |Yes| Proceed["Continue handler execution"]
ThrowError --> End(["Exit"])
Proceed --> End
```

**Diagram sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)

**Section sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)

### Workspace Directory Validation: `getGrantedWorkspaceDir`
This function ensures the selected workspace directory is:
- Present in persistent store under a known key.
- An absolute path string.

It returns the resolved absolute path or throws when the workspace has not been explicitly granted.

Security considerations:
- Rejects non-absolute or missing values.
- Centralizes workspace boundary decisions so all handlers use the same source of truth.

**Section sources**
- [electron/main/index.ts:88-96](file://electron/main/index.ts#L88-L96)

### Local Path Resolution: `resolveSafeLocalPath`
This function prevents path traversal and symlink-based escape from the granted workspace:
- Strips null bytes and leading slashes.
- Resolves candidate path against the workspace root.
- Rejects candidates outside the workspace root.
- Walks ancestor directories to verify realpath stays within the resolved root realpath.
- Throws descriptive errors on traversal or symlink escape attempts.

```mermaid
flowchart TD
Start(["Input: rootDir, requestedPath"]) --> Clean["Clean input: remove null bytes, strip leading slashes"]
Clean --> Resolve["Resolve candidate against rootDir"]
Resolve --> Boundary{"Candidate inside root?"}
Boundary --> |No| ThrowTraversal["Throw traversal error"]
Boundary --> |Yes| RealRoot["Resolve realpath of root"]
RealRoot --> ProbeLoop["Probe ancestors until existing path"]
ProbeLoop --> ProbeReal{"Realpath inside root?"}
ProbeReal --> |No| ThrowSymlink["Throw symlink escape error"]
ProbeReal --> |Yes| Return["Return safe absolute path"]
ThrowTraversal --> End(["Exit"])
ThrowSymlink --> End
Return --> End
```

**Diagram sources**
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)

**Section sources**
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [tests/unit/phase5-desktop-codex.spec.ts:224-248](file://tests/unit/phase5-desktop-codex.spec.ts#L224-L248)

### Server-Side Path Safety: `resolveSafeWorkspacePath`
Used by runtime services to resolve container-safe paths within a workspace root:
- Normalizes input, strips null bytes, and handles `/home/project` prefixes.
- Computes host path relative to workspace root.
- Enforces boundary checks and symlink realpath verification.
- Returns host path, POSIX-relative path, and container path.

```mermaid
flowchart TD
Start(["Input: workspaceRoot, requestedPath"]) --> Normalize["Normalize input and strip null bytes"]
Normalize --> StripPrefix["Strip /home/project prefix if present"]
StripPrefix --> Resolve["Resolve hostPath relative to workspaceRoot"]
Resolve --> Boundary{"hostPath inside workspaceRoot?"}
Boundary --> |No| ThrowBoundary["Throw boundary error"]
Boundary --> |Yes| RealRoot["Resolve realpath of workspaceRoot"]
RealRoot --> ProbeAncestors["Walk ancestors and resolve realpaths"]
ProbeAncestors --> Escape{"Any ancestor escapes?"}
Escape --> |Yes| ThrowEscape["Throw symlink escape error"]
Escape --> |No| ComputeRel["Compute relativePosix and containerPath"]
ComputeRel --> Return(["Return { hostPath, relativePosix, containerPath }"])
```

**Diagram sources**
- [app/lib/.server/runtime/workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)

**Section sources**
- [app/lib/.server/runtime/workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [tests/unit/phase3-runtime-security-and-gateway.spec.ts:39-54](file://tests/unit/phase3-runtime-security-and-gateway.spec.ts#L39-L54)

### URL Validation: `normalizeDesktopServerUrl`
This function normalizes and validates the remote desktop server URL:
- Parses the URL and rejects invalid inputs.
- Allows HTTPS everywhere; allows HTTP only for loopback hosts (`localhost`, `127.0.0.1`, `::1`).
- Returns the normalized origin for consistent downstream usage.

Complementary client-side URL validation utilities include:
- `isValidUrl`: Accepts only `http:` or `https:` protocols.
- `isAllowedUrl`: Blocks private IP ranges and blocked hostnames to mitigate SSRF risks.

```mermaid
flowchart TD
Start(["Input: raw URL"]) --> Parse["Parse URL"]
Parse --> Protocol{"Protocol is https or loopback http?"}
Protocol --> |No| ThrowProtocol["Throw protocol error"]
Protocol --> |Yes| Origin["Return normalized origin"]
ThrowProtocol --> End(["Exit"])
Origin --> End
```

**Diagram sources**
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)
- [app/utils/url.ts:16-42](file://app/utils/url.ts#L16-L42)

**Section sources**
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)
- [app/utils/url.ts:16-42](file://app/utils/url.ts#L16-L42)

### API Key and Token Management: `safe-vault` Utilities
The vault layer protects sensitive data using the OS keychain:
- `saveVaultSecret(key, value)`: Encrypts and persists secrets under a prefixed key; deletes on null/empty.
- `readVaultSecret(key)`: Decrypts stored secrets; cleans up legacy plain entries.
- `saveLocalApiKeys(apiKeys)` and `readLocalApiKeys()`: Serialize/deserialize provider API keys safely.

Security considerations:
- Encryption availability is checked before writing secrets.
- Legacy plaintext entries are removed automatically.
- JSON parsing failures return safe defaults rather than leaking errors.

```mermaid
classDiagram
class SafeVault {
+saveVaultSecret(key, value) void
+readVaultSecret(key) string|null
+saveLocalApiKeys(apiKeys) void
+readLocalApiKeys() Record<string,string>
-encryptString(plain) string
-decryptString(encoded) string|null
}
class Store {
+set(fullKey, encrypted) void
+get(fullKey) string|undefined
+delete(fullKey) void
}
SafeVault --> Store : "persists encrypted secrets"
```

**Diagram sources**
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)

**Section sources**
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)

### Secure File Operations
All file operations go through validated paths:
- Read/write/delete handlers call `getGrantedWorkspaceDir()` and `resolveSafeLocalPath()` before touching the filesystem.
- Image attachments are sanitized and written into a controlled audit directory within the workspace.
- Snapshot reading limits file count and size to prevent resource exhaustion.

Examples of secure patterns:
- Reading a file: Validate IPC trust → resolve workspace dir → resolve safe path → read file.
- Writing a file: Validate IPC trust → resolve workspace dir → resolve safe path → create parent dirs → write UTF-8 content.
- Deleting a file: Validate IPC trust → resolve workspace dir → resolve safe path → force delete.

**Section sources**
- [electron/main/index.ts:337-362](file://electron/main/index.ts#L337-L362)
- [electron/main/index.ts:401-421](file://electron/main/index.ts#L401-L421)
- [electron/main/utils/codex-bridge.ts:362-424](file://electron/main/utils/codex-bridge.ts#L362-L424)

### Authenticated API Calls
Authentication flows use the vault and normalized server URL:
- Connect: Validate URL → POST to `/api/auth/desktop-token` → persist token via `saveVaultSecret`.
- Disconnect: POST to `/api/auth/logout` → clear token via `saveVaultSecret(null)`.
- Remote sync: Use bearer token from vault for workspace snapshot retrieval and push.

```mermaid
sequenceDiagram
participant UI as "UI"
participant Main as "Main IPC"
participant Vault as "Safe Vault"
participant Server as "Desktop Server"
UI->>Main : connect(serverUrl, email, password)
Main->>Main : normalizeDesktopServerUrl(serverUrl)
Main->>Server : POST /api/auth/desktop-token
Server-->>Main : { token }
Main->>Vault : saveVaultSecret('desktopToken', token)
Main-->>UI : connected
UI->>Main : disconnect()
Main->>Server : POST /api/auth/logout
Main->>Vault : saveVaultSecret('desktopToken', null)
Main-->>UI : disconnected
```

**Diagram sources**
- [electron/main/index.ts:115-176](file://electron/main/index.ts#L115-L176)
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)

**Section sources**
- [electron/main/index.ts:115-176](file://electron/main/index.ts#L115-L176)

## Dependency Analysis
The security system depends on:
- IPC trust enforcement at the entry point of every privileged handler.
- Workspace boundary enforcement via `getGrantedWorkspaceDir` and `resolveSafeLocalPath`.
- URL normalization and SSRF mitigation via `normalizeDesktopServerUrl` and `isAllowedUrl`.
- Secret storage via `safe-vault` backed by the OS keychain.
- Runtime path safety via `resolveSafeWorkspacePath` for containerized environments.

```mermaid
graph LR
IPC["IPC Handlers (index.ts)"] --> Trust["requireTrustedDesktopSender"]
IPC --> WS["getGrantedWorkspaceDir"]
IPC --> Path["resolveSafeLocalPath"]
IPC --> Vault["safe-vault"]
IPC --> URL["normalizeDesktopServerUrl"]
Runtime["Runtime Services"] --> RSP["resolveSafeWorkspacePath"]
URL --> SSRF["SSRF Mitigation (url.ts)"]
```

**Diagram sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)
- [app/lib/.server/runtime/workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [app/utils/url.ts:16-42](file://app/utils/url.ts#L16-L42)

**Section sources**
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/utils/safe-vault.ts:31-76](file://electron/main/utils/safe-vault.ts#L31-L76)
- [app/lib/.server/runtime/workspace-paths.ts:55-135](file://app/lib/.server/runtime/workspace-paths.ts#L55-L135)
- [app/utils/url.ts:16-42](file://app/utils/url.ts#L16-L42)

## Performance Considerations
- Path resolution uses synchronous realpath checks for immediate boundary validation; this is appropriate for small, frequent IPC calls but should be avoided in bulk operations.
- Snapshot walking enforces limits on file count and total bytes to prevent memory spikes.
- Network calls for authentication and sync should be retried with backoff at higher layers; the IPC layer itself performs minimal retries and propagates errors clearly.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common security-related errors and their causes:
- IPC trust error: The request did not originate from the trusted main frame of the active CodeArt window. Ensure the renderer is the correct window and frame.
- Workspace not granted: The selected workspace directory is missing or not absolute. Open the folder selection dialog to grant the workspace.
- Path traversal error: The requested path escapes the workspace root. Verify relative paths and avoid `..` segments.
- Symlink escape error: A symlink points outside the workspace root. Remove or relocate the symlink.
- Invalid URL protocol: The remote server URL must be HTTPS or HTTP on loopback. Update the configured server URL accordingly.
- Vault encryption unavailable: The OS keychain is not available; secrets cannot be saved securely. Investigate platform-specific keychain access.

**Section sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)
- [electron/main/index.ts:88-96](file://electron/main/index.ts#L88-L96)
- [electron/main/utils/codex-bridge.ts:322-360](file://electron/main/utils/codex-bridge.ts#L322-L360)
- [electron/main/index.ts:98-107](file://electron/main/index.ts#L98-L107)
- [electron/main/utils/safe-vault.ts:6-14](file://electron/main/utils/safe-vault.ts#L6-L14)

## Conclusion
The IPC security and validation system enforces strict trust boundaries, workspace isolation, path safety, URL validation, and secure credential storage. By centralizing these checks in well-defined functions and integrating them across IPC handlers, the application minimizes the risk of unauthorized access, path traversal, SSRF, and secret leakage. Following the documented patterns ensures secure file operations, authenticated API calls, and robust error handling for security violations.

[No sources needed since this section summarizes without analyzing specific files]