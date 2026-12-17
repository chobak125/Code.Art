# Preload Script & Security Model

<cite>
**Referenced Files in This Document**
- [electron/preload/index.ts](file://electron/preload/index.ts)
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/main/utils/safe-vault.ts](file://electron/main/utils/safe-vault.ts)
- [app/lib/security.ts](file://app/lib/security.ts)
- [app/lib/crypto.ts](file://app/lib/crypto.ts)
- [app/lib/.server/runtime/project-db-secret-vault.ts](file://app/lib/.server/runtime/project-db-secret-vault.ts)
- [app/lib/security.spec.ts](file://app/lib/security.spec.ts)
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
This document explains the preload script implementation and the security model that isolates renderer processes from privileged main-process capabilities. It covers context isolation, secure API exposure through a narrow bridge, permission-based access control, input validation, output sanitization, vault integration for credential storage, encryption mechanisms, key management, cross-origin policies, content security policy configuration, and safe evaluation patterns. The goal is to make the security boundaries between main and renderer processes explicit and auditable.

## Project Structure
The relevant code spans three layers:
- Renderer-facing surface: a small preload script exposing a typed API surface via `contextBridge`.
- Main process IPC handlers: strict sender validation, input validation, and controlled access to files, network, and secrets.
- Server-side security middleware and vault utilities: CORS, CSP, rate limiting, error sanitization, and encrypted secret handling.

```mermaid
graph TB
subgraph "Renderer Process"
UI["React UI"]
Bridge["Preload API Surface<br/>codeartDesktop / ipc"]
end
subgraph "Main Process"
IPC["IPC Handlers<br/>requireTrustedDesktopSender"]
Vault["safe-vault.ts<br/>OS-level encryption"]
Codex["Codex Bridge<br/>workspace + execution"]
Proxy["Remote API Proxy<br/>token injection"]
end
subgraph "Server Runtime"
Security["security.ts<br/>CORS, CSP, headers"]
SecretVault["project-db-secret-vault.ts<br/>AES-GCM vault"]
end
UI --> Bridge
Bridge --> IPC
IPC --> Vault
IPC --> Codex
IPC --> Proxy
Proxy --> Security
Security --> SecretVault
```

**Diagram sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)
- [electron/main/index.ts:75-459](file://electron/main/index.ts#L75-L459)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [app/lib/.server/runtime/project-db-secret-vault.ts:1-143](file://app/lib/.server/runtime/project-db-secret-vault.ts#L1-L143)

**Section sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)
- [electron/main/index.ts:75-459](file://electron/main/index.ts#L75-L459)
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)

## Core Components
- Preload bridge: Exposes a minimal, typed API surface to the renderer using `contextBridge.exposeInMainWorld`. All IPC calls are wrapped with channel names and parameter shapes.
- Main IPC layer: Every handler enforces trusted sender checks and validates inputs before performing sensitive operations such as file I/O, remote API calls, or secret reads.
- Vault and crypto: OS-level encryption for desktop secrets and server-side AES-GCM vault for project database secrets. A separate client-side AES-CBC helper exists for non-sensitive payloads.
- Server security middleware: Centralized security headers, CORS origin validation, method allowlists, rate limiting, authentication gating, and error sanitization.

**Section sources**
- [electron/preload/index.ts:18-100](file://electron/preload/index.ts#L18-L100)
- [electron/main/index.ts:75-459](file://electron/main/index.ts#L75-L459)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [app/lib/crypto.ts:1-59](file://app/lib/crypto.ts#L1-L59)
- [app/lib/.server/runtime/project-db-secret-vault.ts:1-143](file://app/lib/.server/runtime/project-db-secret-vault.ts#L1-L143)
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)

## Architecture Overview
The architecture follows a strict boundary pattern:
- Renderer code never directly accesses Node APIs, filesystem, or secrets.
- Preload exposes only necessary methods; each method maps to a specific IPC channel.
- Main process validates the sender and request parameters, then performs actions on behalf of the renderer.
- Sensitive data is stored using OS-level encryption (desktop) or server-side AES-GCM vault (runtime).
- Network requests to the backend are proxied with token injection and strict origin/CSP enforcement.

```mermaid
sequenceDiagram
participant R as "Renderer"
participant P as "Preload Bridge"
participant M as "Main IPC Handler"
participant V as "Vault / Storage"
participant S as "Server Security Middleware"
R->>P : "codeartDesktop.vault.getApiKeys()"
P->>M : "ipcRenderer.invoke('codeart : vault : get-api-keys')"
M->>M : "requireTrustedDesktopSender(event)"
M->>V : "readLocalApiKeys()"
V-->>M : "Record<string,string>"
M-->>P : "Promise<Record<string,string>>"
P-->>R : "Resolved keys"
Note over M,S : "Backend calls go through proxy with Authorization header"
M->>S : "fetch(..., {Authorization})"
S-->>M : "Response with security headers"
```

**Diagram sources**
- [electron/preload/index.ts:22-30](file://electron/preload/index.ts#L22-L30)
- [electron/main/index.ts:115-124](file://electron/main/index.ts#L115-L124)
- [electron/main/utils/safe-vault.ts:59-76](file://electron/main/utils/safe-vault.ts#L59-L76)
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)

## Detailed Component Analysis

### Preload Script and Context Isolation
The preload script uses `contextBridge` to expose two top-level objects:
- `ipc`: A thin wrapper around `ipcRenderer.invoke` and `ipcRenderer.on`, returning cleanup functions for event listeners.
- `codeartDesktop`: A structured API including desktop metadata, vault operations, continuation sync, codex workspace/file/execution controls, and menu events.

Key isolation properties:
- No direct access to Electron internals from the renderer.
- Explicit channel names per operation prevent accidental or malicious IPC misuse.
- Event listener registration returns a cleanup function to avoid leaks.

```mermaid
classDiagram
class PreloadAPI {
+isDesktop : boolean
+platform : string
+getAppVersion() Promise~string~
+vault.getApiKeys() Promise~Record~
+vault.saveApiKeys(keys) Promise~boolean~
+vault.getAuth() Promise~{serverUrl,connected}~
+vault.connect(payload) Promise~{connected}~
+vault.disconnect() Promise~boolean~
+continuation.sync(workspaceId) Promise
+codex.checkStatus() Promise
+codex.login() Promise
+codex.logout() Promise
+codex.getWorkspaceDir() Promise~string|null~
+codex.selectWorkspaceDir() Promise~string|null~
+codex.readSnapshot() Promise
+codex.readFile(relativePath) Promise~string~
+codex.writeFile(relativePath,content) Promise~boolean~
+codex.deleteFile(relativePath) Promise~boolean~
+codex.runPrompt(payload) Promise~{started,error?}~
+codex.abort(requestId) Promise~boolean~
+codex.replay(runId,afterSequence) Promise
+codex.onEvent(callback) Function
+onMenuEvent(channel,callback) Function
}
```

**Diagram sources**
- [electron/preload/index.ts:18-97](file://electron/preload/index.ts#L18-L97)

**Section sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)

### Secure IPC and Permission-Based Access Control
Every IPC handler begins with a trusted sender check:
- `requireTrustedDesktopSender` ensures the call originates from the main window’s main frame.
- If the sender is invalid, the handler throws an error immediately.

Permission model:
- Only explicitly registered channels are available.
- Workspace directory must be granted by the user via dialog selection and persisted securely.
- Remote server URL normalization restricts protocols and loopback exceptions.
- File operations require a resolved relative path within the granted workspace directory.

```mermaid
flowchart TD
Start(["IPC Request"]) --> ValidateSender["requireTrustedDesktopSender(event)"]
ValidateSender --> SenderValid{"Sender Valid?"}
SenderValid --> |No| Reject["Throw Error"]
SenderValid --> |Yes| ValidateInput["Validate Parameters"]
ValidateInput --> InputValid{"Input Valid?"}
InputValid --> |No| RejectInput["Return Error Response"]
InputValid --> |Yes| PerformAction["Perform Action"]
PerformAction --> ReturnResult["Return Result"]
Reject --> End(["End"])
RejectInput --> End
ReturnResult --> End
```

**Diagram sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)
- [electron/main/index.ts:115-124](file://electron/main/index.ts#L115-L124)
- [electron/main/index.ts:337-362](file://electron/main/index.ts#L337-L362)

**Section sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)
- [electron/main/index.ts:115-124](file://electron/main/index.ts#L115-L124)
- [electron/main/index.ts:337-362](file://electron/main/index.ts#L337-L362)

### Input Validation and Output Sanitization
Input validation examples:
- Workspace ID length and presence checks.
- Relative path resolution confined to the granted workspace directory.
- Image payload parsing limited to base64-encoded JPEG/JPG/PNG/WEBP with label sanitization.
- Prompt and requestId presence checks before spawning execution.

Output sanitization examples:
- Error messages are sanitized to prevent leaking secrets or internal details.
- Typed API errors preserve status codes and bodies without leaking stack traces.
- Security headers are applied to all responses, including error responses.

```mermaid
flowchart TD
In(["Incoming Payload"]) --> Parse["Parse and Normalize"]
Parse --> CheckType["Type and Length Checks"]
CheckType --> Allowed{"Allowed Values?"}
Allowed --> |No| SanitizeErr["Sanitize Error Message"]
Allowed --> |Yes| Proceed["Proceed to Handler"]
Proceed --> Out(["Safe Output"])
SanitizeErr --> Out
```

**Diagram sources**
- [electron/main/index.ts:223-230](file://electron/main/index.ts#L223-L230)
- [electron/main/index.ts:337-362](file://electron/main/index.ts#L337-L362)
- [electron/main/index.ts:395-443](file://electron/main/index.ts#L395-L443)
- [app/lib/security.ts:208-227](file://app/lib/security.ts#L208-L227)
- [app/lib/security.ts:338-396](file://app/lib/security.ts#L338-L396)

**Section sources**
- [electron/main/index.ts:223-230](file://electron/main/index.ts#L223-L230)
- [electron/main/index.ts:337-362](file://electron/main/index.ts#L337-L362)
- [electron/main/index.ts:395-443](file://electron/main/index.ts#L395-L443)
- [app/lib/security.ts:208-227](file://app/lib/security.ts#L208-L227)
- [app/lib/security.ts:338-396](file://app/lib/security.ts#L338-L396)

### Vault Integration, Encryption, and Key Management
Desktop vault:
- Uses `electron.safeStorage` for OS-level encryption.
- Secrets are prefixed and stored via a local store utility.
- Reads return null when decryption fails or encryption is unavailable.
- Local API keys are JSON-stringified and stored under a single vault key.

Server runtime vault:
- Uses AES-256-GCM with random IV and auth tag.
- Derives keys from environment-provided secrets.
- Provides sealing, opening, hashing, constant-time verification, and token/password generation.

Client-side crypto helper:
- AES-CBC with random IV and base64 bundling.
- Intended for non-sensitive payloads where OS vault is not applicable.

```mermaid
classDiagram
class DesktopVault {
+saveVaultSecret(key,value) void
+readVaultSecret(key) string|null
+saveLocalApiKeys(apiKeys) void
+readLocalApiKeys() Record~string,string~
}
class ServerSecretVault {
+sealSecret(plaintext,env) SealedSecret
+openSecret(sealed,env) string
+hashSecret(plaintext) string
+verifySecretHash(candidate,expected) boolean
+generateRuntimeToken() string
+generateDatabasePassword() string
}
class ClientCrypto {
+encrypt(key,data) Promise~string~
+decrypt(key,payload) Promise~string~
}
DesktopVault --> Store["Local Store"]
ServerSecretVault --> Crypto["node : crypto"]
ClientCrypto --> WebCrypto["Web Crypto.subtle"]
```

**Diagram sources**
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [app/lib/.server/runtime/project-db-secret-vault.ts:1-143](file://app/lib/.server/runtime/project-db-secret-vault.ts#L1-L143)
- [app/lib/crypto.ts:1-59](file://app/lib/crypto.ts#L1-L59)

**Section sources**
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [app/lib/.server/runtime/project-db-secret-vault.ts:1-143](file://app/lib/.server/runtime/project-db-secret-vault.ts#L1-L143)
- [app/lib/crypto.ts:1-59](file://app/lib/crypto.ts#L1-L59)

### Cross-Origin Policies and Content Security Policy
Cross-origin policy:
- Origin validation rejects untrusted origins.
- Electron loopback origins are allowed in development/desktop mode.
- Configured origins can be whitelisted via environment variables.

Content Security Policy:
- Default source restricted to self.
- Script and style rules include unsafe-inline and unsafe-eval for React compatibility.
- Connect restricted to same origin and trusted third-party APIs.
- Frame and object embedding disabled.
- Referrer policy set to strict-origin-when-cross-origin.
- Permissions policy disables camera, microphone, geolocation, and payment.
- HSTS enabled in production.

```mermaid
flowchart TD
Req(["Request"]) --> CheckOrigin["getAllowedOrigin(request)"]
CheckOrigin --> OriginAllowed{"Origin Allowed?"}
OriginAllowed --> |No| Deny["403 Forbidden"]
OriginAllowed --> |Yes| ApplyHeaders["Apply Security Headers"]
ApplyHeaders --> CSP["Set Content-Security-Policy"]
ApplyHeaders --> CORS["Set Access-Control-*"]
ApplyHeaders --> HSTS["Set Strict-Transport-Security (production)"]
CSP --> Allow["Allow Request"]
CORS --> Allow
HSTS --> Allow
```

**Diagram sources**
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [app/lib/security.ts:107-158](file://app/lib/security.ts#L107-L158)

**Section sources**
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [app/lib/security.ts:107-158](file://app/lib/security.ts#L107-L158)

### Safe Evaluation Patterns
- Avoid dynamic code execution in renderer contexts.
- Use explicit IPC channels instead of generic eval-like patterns.
- Prefer typed payloads and schema validation at IPC boundaries.
- Keep CSP restrictive where possible; current configuration allows inline scripts and eval for React tooling but should be reviewed during hardening.

[No sources needed since this section provides general guidance]

## Dependency Analysis
The preload depends on Electron’s `contextBridge` and `ipcRenderer`. The main process depends on:
- Trusted sender validation.
- Local store and OS-level vault.
- Codex bridge utilities for workspace and execution.
- Remote API proxy with token injection.

The server security middleware depends on:
- Rate limiting utilities.
- Canonical error formatting.
- Environment-based origin allowlists.

```mermaid
graph LR
Preload["preload/index.ts"] --> IPC["main/index.ts"]
IPC --> Vault["utils/safe-vault.ts"]
IPC --> Codex["utils/codex-bridge.ts"]
IPC --> Proxy["Remote API Proxy"]
Proxy --> Security["lib/security.ts"]
Security --> SecretVault[".server/runtime/project-db-secret-vault.ts"]
```

**Diagram sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)
- [electron/main/index.ts:75-459](file://electron/main/index.ts#L75-L459)
- [electron/main/utils/safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)
- [app/lib/.server/runtime/project-db-secret-vault.ts:1-143](file://app/lib/.server/runtime/project-db-secret-vault.ts#L1-L143)

**Section sources**
- [electron/preload/index.ts:1-101](file://electron/preload/index.ts#L1-L101)
- [electron/main/index.ts:75-459](file://electron/main/index.ts#L75-L459)
- [app/lib/security.ts:53-105](file://app/lib/security.ts#L53-L105)

## Performance Considerations
- IPC calls are synchronous wrappers around async promises; keep payloads small.
- Avoid excessive event listener registrations; always use returned cleanup functions.
- Encrypt/decrypt operations are CPU-bound; batch operations where possible.
- Rate limiting protects against abuse but adds latency; tune limits per endpoint.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- IPC rejected due to untrusted sender: Ensure the call originates from the main window’s main frame.
- Vault decryption returns null: Check OS encryption availability and stored format.
- CORS rejection: Verify origin header and configured allowlist; ensure Electron client flag is present in development.
- CSP blocking resources: Confirm resource origins match policy; review unsafe-inline/unsafe-eval usage.
- Error messages leaking secrets: Use sanitized error paths and avoid logging sensitive values.

**Section sources**
- [electron/main/index.ts:75-86](file://electron/main/index.ts#L75-L86)
- [electron/main/utils/safe-vault.ts:6-29](file://electron/main/utils/safe-vault.ts#L6-L29)
- [app/lib/security.ts:107-158](file://app/lib/security.ts#L107-L158)
- [app/lib/security.ts:208-227](file://app/lib/security.ts#L208-L227)

## Conclusion
The preload script implements a secure, minimal API surface using context isolation. The main process enforces trusted senders and validates inputs before performing sensitive operations. Secrets are protected by OS-level encryption on the desktop and AES-GCM vault on the server. Cross-origin and CSP policies provide strong browser-side protections. Following these patterns reduces risk and improves auditability across the application.

[No sources needed since this section summarizes without analyzing specific files]