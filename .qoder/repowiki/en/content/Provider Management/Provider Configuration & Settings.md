# Provider Configuration & Settings

<cite>
**Referenced Files in This Document**
- [settings.ts](file://app/lib/stores/settings.ts)
- [useSettings.ts](file://app/lib/hooks/useSettings.ts)
- [mcp.ts](file://app/lib/stores/mcp.ts)
- [mcp-settings-sync.spec.ts](file://app/lib/stores/mcp-settings-sync.spec.ts)
- [LocalProvidersTab.tsx](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx)
- [CloudProvidersTab.tsx](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx)
- [APIKeyManager.tsx](file://app/components/chat/APIKeyManager.tsx)
- [safe-vault.ts](file://electron/main/utils/safe-vault.ts)
- [constants.ts](file://app/utils/constants.ts)
- [server-keys.ts](file://app/lib/.server/billing/server-keys.ts)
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
This document explains how provider configuration and settings are managed across the application, including:
- Settings store integration and user preference persistence
- Configuration validation and auto-enabling behavior
- Provider settings UI components and form handling with real-time updates
- API key management, secure credential storage, and environment variable handling
- Examples for configuring different provider types, managing multiple instances, and migration considerations
- Synchronization between desktop and web environments, backup/restore, and export/import capabilities
- Enhanced MCP settings synchronization with improved error handling that preserves server-provided messages, local-only persistence fallbacks for unauthenticated scenarios, and consistent authentication failure classification through `isUnauthenticatedError()`

## Project Structure
Provider configuration spans several layers:
- Store layer: central state and persistence for providers, general app settings, tab configuration, and MCP settings
- Hooks layer: React integration for reading/writing settings
- UI tabs: cloud and local provider configuration panels
- API key manager: per-provider key editing, environment checks, and secure storage
- Desktop vault: encrypted storage for sensitive keys on desktop
- Server utilities: encryption/decryption and environment resolution for server-managed keys
- MCP settings store: server-backed MCP configuration with robust error handling and local fallbacks

```mermaid
graph TB
subgraph "UI"
LPT["LocalProvidersTab.tsx"]
CPT["CloudProvidersTab.tsx"]
AKM["APIKeyManager.tsx"]
end
subgraph "Hooks"
USES["useSettings.ts"]
end
subgraph "Stores"
STS["settings.ts"]
MCP["mcp.ts"]
end
subgraph "Desktop"
SV["safe-vault.ts"]
end
subgraph "Server"
SK["server-keys.ts"]
end
subgraph "Utils"
CONS["constants.ts"]
end
LPT --> USES
CPT --> USES
AKM --> USES
USES --> STS
STS --> CONS
AKM --> SV
AKM --> SK
MCP --> CONS
```

**Diagram sources**
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [APIKeyManager.tsx:1-585](file://app/components/chat/APIKeyManager.tsx#L1-L585)
- [useSettings.ts:1-207](file://app/lib/hooks/useSettings.ts#L1-L207)
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)
- [mcp.ts:1-260](file://app/lib/stores/mcp.ts#L1-L260)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [server-keys.ts:39-194](file://app/lib/.server/billing/server-keys.ts#L39-L194)
- [constants.ts:1-156](file://app/utils/constants.ts#L1-L156)

**Section sources**
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)
- [useSettings.ts:1-207](file://app/lib/hooks/useSettings.ts#L1-L207)
- [mcp.ts:1-260](file://app/lib/stores/mcp.ts#L1-L260)
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [APIKeyManager.tsx:1-585](file://app/components/chat/APIKeyManager.tsx#L1-L585)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [server-keys.ts:39-194](file://app/lib/.server/billing/server-keys.ts#L39-L194)
- [constants.ts:1-156](file://app/utils/constants.ts#L1-L156)

## Core Components
- Settings store (nanostores/zustand): manages provider settings, general app settings, tab configuration, and persistence to localStorage. Includes auto-enable logic for local providers configured via environment variables.
- useSettings hook: exposes typed setters and getters for theme, language, notifications, event logs, timezone, prompt id, debug mode, and provider toggles; persists changes to cookies and localStorage.
- LocalProvidersTab: dashboard for Ollama, LMStudio, OpenAILike; supports enabling/disabling, base URL editing, model listing, update/delete flows, and health monitoring.
- CloudProvidersTab: grid of cloud providers with enable/disable toggles and optional custom base URL editing for URL-configurable providers.
- APIKeyManager: per-provider API key editor, environment key detection, secure cookie storage, and Electron vault sync on desktop.
- Safe vault (desktop): encrypts/decrypts secrets using OS-level safe storage and persists JSON maps of API keys.
- Server keys utility: encrypts/decrypts server-managed keys, masks them for display, resolves env var names from provider metadata, and lists supported providers.
- MCP settings store: server-backed MCP configuration with robust error handling, local-only persistence fallbacks for unauthenticated scenarios, and consistent authentication failure classification through `isUnauthenticatedError()`.

**Section sources**
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)
- [useSettings.ts:1-207](file://app/lib/hooks/useSettings.ts#L1-L207)
- [mcp.ts:1-260](file://app/lib/stores/mcp.ts#L1-L260)
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [APIKeyManager.tsx:1-585](file://app/components/chat/APIKeyManager.tsx#L1-L585)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [server-keys.ts:39-194](file://app/lib/.server/billing/server-keys.ts#L39-L194)

## Architecture Overview
The system integrates UI, hooks, stores, and platform-specific storage to manage provider configurations securely and consistently.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "LocalProvidersTab / CloudProvidersTab"
participant Hook as "useSettings"
participant Store as "providersStore"
participant LS as "localStorage"
participant Cookie as "Secure Cookies"
participant Vault as "Electron Safe Vault"
participant Server as "Server Keys Utility"
participant MCP as "MCP Store"
User->>UI : Toggle provider / Edit base URL / Save API Key
UI->>Hook : updateProviderSettings(provider, config)
Hook->>Store : updateProviderSettings(...)
Store->>LS : persist provider_settings
Store-->>Hook : updated state
Hook->>Cookie : setSecureCookie('providers', ...)
UI->>Vault : syncDesktopApiKeysToVault(keys) (when applicable)
UI->>Server : check environment key status (optional)
Server-->>UI : isSet flag
UI->>MCP : updateSettings / saveSettingsLocally
MCP->>Server : POST /api/mcp-update-config
Server-->>MCP : MCPServerTools or canonical error
MCP->>LS : persist mcp_settings (local-only when unauthenticated)
```

**Diagram sources**
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [useSettings.ts:1-207](file://app/lib/hooks/useSettings.ts#L1-L207)
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)
- [mcp.ts:1-260](file://app/lib/stores/mcp.ts#L1-L260)
- [APIKeyManager.tsx:1-585](file://app/components/chat/APIKeyManager.tsx#L1-L585)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [server-keys.ts:39-194](file://app/lib/.server/billing/server-keys.ts#L39-L194)

## Detailed Component Analysis

### Settings Store Integration and Persistence
- Centralized provider settings map keyed by provider name, initialized from defaults and persisted to localStorage under a dedicated key.
- Auto-enable logic detects environment-configured local providers and enables them only when appropriate, tracking previously auto-enabled entries to avoid overriding explicit user preferences.
- General settings (theme, language, notifications, event logs, timezone, prompt id, latest branch, context optimization) are stored as individual atoms with corresponding localStorage keys and helper updaters.
- Tab configuration is loaded from localStorage with fallback to defaults and includes a reset function.

```mermaid
flowchart TD
Start(["Module Load"]) --> InitDefaults["Initialize default provider settings"]
InitDefaults --> LoadLS["Load saved provider_settings from localStorage"]
LoadLS --> DetectEnv["Fetch configured providers from server"]
DetectEnv --> AutoEnable{"Local provider configured via env?"}
AutoEnable --> |Yes| Enable["Enable provider if not already enabled<br/>and respects prior auto-enable tracking"]
AutoEnable --> |No| Skip["Skip"]
Enable --> Persist["Persist to localStorage and update auto-enabled list"]
Skip --> End(["Ready"])
Persist --> End
```

**Diagram sources**
- [settings.ts:85-187](file://app/lib/stores/settings.ts#L85-L187)

**Section sources**
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)

### MCP Settings Synchronization and Error Handling
- The MCP settings store synchronizes configuration with the server while preserving readable, server-provided error messages instead of raw HTTP status codes.
- Rejected saves throw a structured `MCPSettingsError` carrying `code`, `status`, and `action`, allowing callers to branch on canonical fields rather than message text.
- `isUnauthenticatedError()` classifies first-run or anonymous scenarios where no account exists yet, treating 401/unauthorized as deferrals rather than failures.
- Local-only persistence fallbacks ensure unsaved MCP configurations remain usable before authentication completes, avoiding dead ends during initial setup.
- Genuine server errors still surface through the store’s `error` field after logging, so users can act on real issues even when unauthenticated fallbacks apply.

```mermaid
flowchart TD
Save(["updateSettings(newSettings)"]) --> TrySync["POST /api/mcp-update-config"]
TrySync --> |Success| Apply["Apply server tools + persist locally"]
TrySync --> |Failure| BuildError["toSettingsError(response)"]
BuildError --> Classify{"isUnauthenticatedError(error)?"}
Classify --> |Yes| Defer["Keep local-only state<br/>do not mark as synced"]
Classify --> |No| Propagate["Throw structured error"]
Defer --> Ready(["Caller handles deferral"])
Propagate --> Ready
```

**Diagram sources**
- [mcp.ts:76-105](file://app/lib/stores/mcp.ts#L76-L105)
- [mcp.ts:165-192](file://app/lib/stores/mcp.ts#L165-L192)
- [mcp-settings-sync.spec.ts:74-119](file://app/lib/stores/mcp-settings-sync.spec.ts#L74-L119)

**Section sources**
- [mcp.ts:56-105](file://app/lib/stores/mcp.ts#L56-L105)
- [mcp.ts:165-192](file://app/lib/stores/mcp.ts#L165-L192)
- [mcp-settings-sync.spec.ts:74-119](file://app/lib/stores/mcp-settings-sync.spec.ts#L74-L119)

### Provider Settings UI Components and Form Handling
- LocalProvidersTab:
  - Filters and sorts local providers (Ollama, LMStudio, OpenAILike), computes category-level enable state, and starts/stops health monitoring based on enabled state and base URL.
  - Provides inline editing for base URLs, model listing, streaming update progress for Ollama, and delete operations.
  - Logs provider enable/disable events and shows toast feedback.
- CloudProvidersTab:
  - Displays cloud providers with enable/disable toggles and optional base URL editing for URL-configurable providers.
  - Shows environment-based base URL hints and logs updates.

```mermaid
classDiagram
class LocalProvidersTab {
+filteredProviders
+handleToggleCategory()
+handleToggleProvider()
+handleUpdateBaseUrl()
+fetchOllamaModels()
+fetchLMStudioModels()
}
class CloudProvidersTab {
+filteredProviders
+handleToggleCategory()
+handleToggleProvider()
+handleUpdateBaseUrl()
}
LocalProvidersTab --> "uses" useSettings
CloudProvidersTab --> "uses" useSettings
```

**Diagram sources**
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [useSettings.ts:1-207](file://app/lib/hooks/useSettings.ts#L1-L207)

**Section sources**
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)

### API Key Management and Secure Credential Storage
- APIKeyManager:
  - Reads/writes per-provider API keys from secure cookies and synchronizes to the Electron vault on desktop.
  - Checks whether an environment-provided key exists via a server endpoint and caches the result.
  - Supports Codex CLI flow with browser OAuth or desktop login, showing quota and connection status.
- Safe vault (desktop):
  - Encrypts/decrypts secrets using OS-level safe storage and provides helpers to save/read a JSON map of API keys.
- Server keys utility:
  - Encrypts/decrypts server-managed keys, masks them for display, resolves environment variable names from provider metadata, and returns supported providers with configuration status.

```mermaid
sequenceDiagram
participant UI as "APIKeyManager"
participant Cookie as "Secure Cookies"
participant Vault as "Electron Safe Vault"
participant Server as "Server Keys Utility"
UI->>Cookie : getApiKeysFromCookies()
UI->>Server : fetch /api/check-env-key?provider=...
Server-->>UI : { isSet : boolean }
UI->>Cookie : setSecureCookie('apiKeys', {...})
UI->>Vault : syncDesktopApiKeysToVault(apiKeys)
Vault-->>UI : persisted securely
```

**Diagram sources**
- [APIKeyManager.tsx:1-585](file://app/components/chat/APIKeyManager.tsx#L1-L585)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [server-keys.ts:39-194](file://app/lib/.server/billing/server-keys.ts#L39-L194)

**Section sources**
- [APIKeyManager.tsx:1-585](file://app/components/chat/APIKeyManager.tsx#L1-L585)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [server-keys.ts:39-194](file://app/lib/.server/billing/server-keys.ts#L39-L194)

### Environment Variable Handling and Base URL Resolution
- Provider metadata defines environment variable keys for base URLs and API tokens.
- The constants module builds a mapping from provider names to their environment keys.
- Cloud and local provider UIs read these mappings to show environment overrides and allow inline base URL edits where supported.

```mermaid
flowchart TD
Meta["Provider Metadata"] --> Map["Build providerBaseUrlEnvKeys mapping"]
Map --> UI["UI reads env keys for each provider"]
UI --> EnvCheck["Show env override hint / allow edit"]
```

**Diagram sources**
- [constants.ts:1-156](file://app/utils/constants.ts#L1-L156)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)

**Section sources**
- [constants.ts:1-156](file://app/utils/constants.ts#L1-L156)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)

### Configuration Validation and Migration
- Validation:
  - Provider settings include an enabled flag and optional baseUrl; UI enforces presence of baseUrl for local providers before starting health monitoring.
  - Environment key checks return a boolean indicating whether a server-side key is configured.
  - MCP settings reject non-OK responses with structured errors carrying `code`, `status`, and `action`, enabling reliable branching on canonical fields.
- Migration:
  - Auto-enable logic tracks previously auto-enabled providers to avoid overriding user preferences after initial setup.
  - Tab configuration loading merges saved tabs with missing defaults to ensure consistent behavior across versions.
  - MCP initialization falls back to locally saved settings when the server responds with an unauthenticated error, preventing first-run dead ends.

**Section sources**
- [settings.ts:124-187](file://app/lib/stores/settings.ts#L124-L187)
- [settings.ts:332-381](file://app/lib/stores/settings.ts#L332-L381)
- [APIKeyManager.tsx:146-169](file://app/components/chat/APIKeyManager.tsx#L146-L169)
- [mcp.ts:142-164](file://app/lib/stores/mcp.ts#L142-L164)

### Managing Multiple Provider Instances
- Providers are represented as a map keyed by provider name, allowing multiple distinct configurations (e.g., multiple local endpoints).
- LocalProvidersTab filters and sorts providers, supports enabling/disabling per provider and category-wide toggles.
- CloudProvidersTab similarly supports per-provider toggles and optional base URL edits.

**Section sources**
- [LocalProvidersTab.tsx:36-78](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L36-L78)
- [CloudProvidersTab.tsx:75-95](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L75-L95)

### Settings Synchronization Between Desktop and Web
- useSettings persists provider settings to secure cookies and keeps them in sync with the store.
- On desktop, API keys are synchronized to the encrypted vault; the UI triggers this synchronization when saving keys.
- Environment key status is checked via a server endpoint and cached locally.
- MCP settings synchronize with the server when possible but fall back to local-only persistence for unauthenticated scenarios, ensuring continuity across desktop and web contexts.

**Section sources**
- [useSettings.ts:172-179](file://app/lib/hooks/useSettings.ts#L172-L179)
- [APIKeyManager.tsx:171-182](file://app/components/chat/APIKeyManager.tsx#L171-L182)
- [safe-vault.ts:59-77](file://electron/main/utils/safe-vault.ts#L59-L77)
- [mcp.ts:165-192](file://app/lib/stores/mcp.ts#L165-L192)

### Backup and Restore, Export/Import Capabilities
- Provider settings are persisted to localStorage under a single key, enabling manual backup/restore by exporting/importing that value.
- General settings and tab configuration also have dedicated localStorage keys, supporting similar backup/restore workflows.
- MCP settings are persisted under `mcp_settings`; rejected server syncs do not overwrite local state, making it safe to back up and restore without assuming successful server synchronization.
- For server-managed keys, the server utility provides masked previews and timestamps, useful for auditing and migration planning.

[No sources needed since this section provides general guidance]

## Dependency Analysis
- UI components depend on the useSettings hook for reading/writing provider settings.
- The hook depends on the settings store for state and persistence.
- The settings store depends on provider metadata constants for environment key mappings and default behaviors.
- APIKeyManager depends on secure cookies and the desktop vault for persistent, encrypted storage.
- Server keys utility depends on provider metadata to resolve environment variable names and supports encryption/decryption for server-managed keys.
- MCP store depends on canonical error construction and `isUnauthenticatedError()` to classify first-run vs genuine failures.

```mermaid
graph LR
LPT["LocalProvidersTab"] --> USES["useSettings"]
CPT["CloudProvidersTab"] --> USES
AKM["APIKeyManager"] --> USES
USES --> STS["settings store"]
STS --> CONS["constants (env keys)"]
AKM --> SV["safe-vault"]
AKM --> SK["server-keys"]
MCP["mcp store"] --> ERR["canonical error + isUnauthenticatedError"]
```

**Diagram sources**
- [LocalProvidersTab.tsx:1-565](file://app/components/@settings/tabs/providers/local/LocalProvidersTab.tsx#L1-L565)
- [CloudProvidersTab.tsx:1-327](file://app/components/@settings/tabs/providers/cloud/CloudProvidersTab.tsx#L1-L327)
- [APIKeyManager.tsx:1-585](file://app/components/chat/APIKeyManager.tsx#L1-L585)
- [useSettings.ts:1-207](file://app/lib/hooks/useSettings.ts#L1-L207)
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)
- [mcp.ts:56-105](file://app/lib/stores/mcp.ts#L56-L105)
- [constants.ts:1-156](file://app/utils/constants.ts#L1-L156)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [server-keys.ts:39-194](file://app/lib/.server/billing/server-keys.ts#L39-L194)

**Section sources**
- [settings.ts:1-414](file://app/lib/stores/settings.ts#L1-L414)
- [useSettings.ts:1-207](file://app/lib/hooks/useSettings.ts#L1-L207)
- [mcp.ts:56-105](file://app/lib/stores/mcp.ts#L56-L105)
- [constants.ts:1-156](file://app/utils/constants.ts#L1-L156)

## Performance Considerations
- Memoization:
  - UseMemo in UI components filters and sorts provider lists to minimize re-renders.
  - Environment key status caching avoids repeated network calls.
- Debouncing and throttling:
  - Health monitoring for local providers starts/stops based on enabled state and base URL changes.
- Network efficiency:
  - Check environment key status once per provider and cache results.
  - MCP settings batch server tool retrieval with the configuration update to reduce round trips.
- Storage writes:
  - Persist entire provider settings object at once to reduce fragmentation.
  - MCP settings write to localStorage only after successful server sync or when explicitly falling back to local-only persistence.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Provider not auto-enabled:
  - Ensure environment variable is set for the local provider and that the server reports it as configured.
  - Verify auto-enabled tracking is not preventing re-enablement due to previous user actions.
- Base URL issues:
  - Confirm baseUrl is set and reachable; health monitoring will reflect connectivity.
- API key not taking effect:
  - Check environment key status via the server endpoint.
  - Ensure secure cookie and desktop vault synchronization succeeded.
- Encrypted storage errors:
  - On desktop, verify OS-level safe storage availability; decryption failures will be handled gracefully.
- MCP settings appear unchanged after save:
  - A rejected server response now throws a structured error with the server’s readable message and canonical fields.
  - If the error is classified as unauthenticated, the store keeps the locally saved configuration and does not mark the sync as complete.
  - Inspect `error.code`, `error.status`, and `error.action` to determine whether the caller should prompt login or report a genuine server issue.

**Section sources**
- [settings.ts:124-187](file://app/lib/stores/settings.ts#L124-L187)
- [APIKeyManager.tsx:146-182](file://app/components/chat/APIKeyManager.tsx#L146-L182)
- [safe-vault.ts:1-77](file://electron/main/utils/safe-vault.ts#L1-L77)
- [mcp.ts:76-105](file://app/lib/stores/mcp.ts#L76-L105)
- [mcp.ts:165-192](file://app/lib/stores/mcp.ts#L165-L192)
- [mcp-settings-sync.spec.ts:74-119](file://app/lib/stores/mcp-settings-sync.spec.ts#L74-L119)

## Conclusion
The provider configuration system combines a robust store, intuitive UI, and secure storage mechanisms to support both cloud and local providers. It validates configuration, auto-enables environment-detected providers, and synchronizes settings across desktop and web environments. With clear persistence points and server-side utilities for key management, the system provides a solid foundation for scalable provider configuration, secure credential handling, and future extensibility. Enhanced MCP settings synchronization now preserves server-provided error messages, offers local-only persistence fallbacks for unauthenticated scenarios, and uses consistent authentication failure classification to improve first-run reliability and user experience.