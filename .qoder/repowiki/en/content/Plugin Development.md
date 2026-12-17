# Plugin Development

<cite>
**Referenced Files in This Document**
- [plugin-system-implementation-plan.markdown](file://docs/plugin-system-implementation-plan.markdown)
- [adapters.ts](file://app/lib/plugins/adapters.ts)
- [schema.ts](file://app/lib/plugins/schema.ts)
- [marketplace.ts](file://app/lib/plugins/marketplace.ts)
- [service.ts](file://app/lib/plugins/service.ts)
- [database.ts](file://app/lib/plugins/database.ts)
- [plugins.ts](file://app/lib/stores/plugins.ts)
- [PluginTab.tsx](file://app/components/@settings/tabs/plugins/PluginTab.tsx)
- [plugin-ui.tsx](file://app/components/@settings/tabs/plugins/plugin-ui.tsx)
- [useChatToolOutput.ts](file://app/components/chat/useChatToolOutput.ts)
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
This document explains the plugin development system for the application. It covers the plugin architecture, extension points, hook and tool integration, lifecycle management, plugin types, registration patterns, configuration schemas, communication interfaces, installation procedures, testing strategies, distribution methods, security boundaries, performance considerations, debugging techniques, and best practices. The current implementation focuses on reviewed declarative plugins that expose deterministic host-rendered tools through a fixed adapter.

## Project Structure
The plugin subsystem is organized into clear layers:
- Schema and catalog validation
- Marketplace discovery and package verification
- Service orchestration for install, update, export, and lookup
- IndexedDB persistence for installed records and activity logs
- Reactive store for UI state and operations
- Settings UI for marketplace browsing, installation, updates, details, and developer draft export
- Chat tool execution bridge that resolves and executes plugin tools

```mermaid
graph TB
subgraph "Settings UI"
PT["PluginTab.tsx"]
PU["plugin-ui.tsx"]
end
subgraph "Plugin Layer"
SVC["service.ts"]
MKA["marketplace.ts"]
SCH["schema.ts"]
DB["database.ts"]
ADP["adapters.ts"]
end
subgraph "App Runtime"
STORE["stores/plugins.ts"]
CHAT["useChatToolOutput.ts"]
end
PT --> SVC
PT --> STORE
PU --> PT
SVC --> MKA
SVC --> SCH
SVC --> DB
SVC --> STORE
STORE --> DB
STORE --> SCH
STORE --> ADP
CHAT --> ADP
CHAT --> DB
CHAT --> SCH
```

**Diagram sources**
- [PluginTab.tsx:1-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L1-L800)
- [plugin-ui.tsx:1-27](file://app/components/@settings/tabs/plugins/plugin-ui.tsx#L1-L27)
- [service.ts:1-110](file://app/lib/plugins/service.ts#L1-L110)
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [schema.ts:1-212](file://app/lib/plugins/schema.ts#L1-L212)
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)

**Section sources**
- [plugin-system-implementation-plan.markdown:1-181](file://docs/plugin-system-implementation-plan.markdown#L1-L181)

## Core Components
- Manifest and catalog schema define stable plugin identity, versioning, contribution type, supported adapters, declared tools, settings, and catalog integrity metadata.
- Marketplace client fetches a pinned commit index, validates manifests and packages, verifies SHA-256 digests, enforces ZIP layout and size limits, and caches a validated snapshot.
- Service layer exposes high-level operations: load marketplace, install from marketplace or local ZIP, create and export a draft manifest, compute updates, and query installed plugins.
- Database layer persists installed plugins, previous versions, package bytes, source provenance, and bounded activity logs using IndexedDB with transactional helpers.
- Store manages reactive plugin state, validates records, performs install/enable/disable/uninstall/rollback/configuration changes, and refreshes UI state.
- Adapter layer defines supported host adapters, deterministic tool implementations, tool name hashing, tool set generation, and capability checks.
- Chat integration bridges model tool calls to plugin tools after approval, re-validates enabled status, permissions, and manifest compatibility at execution time.

**Section sources**
- [schema.ts:1-212](file://app/lib/plugins/schema.ts#L1-L212)
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [service.ts:1-110](file://app/lib/plugins/service.ts#L1-L110)
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [adapters.ts:1-143](file://app/lib/plugins/adapters.ts#L1-L143)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)

## Architecture Overview
The plugin architecture separates public catalog data from user-owned installation state. A versioned manifest declares capabilities and host adapter support. Installation validates and stages verified artifacts before committing an installed record. Enabled plugins contribute deterministic tools through a fixed adapter. Tool execution is gated by approval, enabled state, manifest compatibility, and per-tool disable flags.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "PluginTab.tsx"
participant Service as "service.ts"
participant Market as "marketplace.ts"
participant Store as "stores/plugins.ts"
participant DB as "database.ts"
participant Chat as "useChatToolOutput.ts"
participant Adapter as "adapters.ts"
User->>UI : Open Plugins tab
UI->>Service : loadMarketplace()
Service->>Market : fetchMarketplace()
Market-->>Service : Snapshot
Service-->>UI : Snapshot
User->>UI : Install plugin
UI->>Service : installFromMarketplace(snapshot, id, version)
Service->>Market : installMarketplacePlugin(...)
Market-->>Service : Verified package info
Service->>Store : install(record)
Store->>DB : putWithLog(record, log)
Store-->>UI : Refreshed list
User->>Chat : Call plugin tool
Chat->>DB : getAll()
Chat->>Adapter : executeTextUtility(toolId, input)
Adapter-->>Chat : Result
Chat-->>User : Tool output
```

**Diagram sources**
- [PluginTab.tsx:1-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L1-L800)
- [service.ts:1-110](file://app/lib/plugins/service.ts#L1-L110)
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)
- [adapters.ts:1-143](file://app/lib/plugins/adapters.ts#L1-L143)

## Detailed Component Analysis

### Manifest and Catalog Schemas
The schema layer defines:
- Semantic versioning rules
- Safe path constraints for catalog entries
- Plugin categories
- Manifest fields including ID, name, description, publisher, license, category, version, optional minimum app version, icon, contribution type and adapter, capabilities array, allowed tools, and host-rendered settings
- Catalog structure with plugin entries, version arrays, manifest/package paths, and SHA-256 digests
- Version comparison logic supporting pre-release identifiers

Key behaviors:
- Strict object validation prevents unknown fields
- Duplicate IDs, duplicate versions, and invalid path layouts are rejected
- Manifest and package paths must differ and live under the expected plugin directory
- Version comparison supports numeric and string pre-release segments

**Section sources**
- [schema.ts:1-212](file://app/lib/plugins/schema.ts#L1-L212)

### Marketplace Client and Package Verification
The marketplace client:
- Resolves a pinned repository commit and reads the catalog index
- Validates the catalog against the schema
- Fetches latest manifests concurrently with concurrency and total byte limits
- Verifies manifest SHA-256 and canonical content equality
- Caches a validated snapshot in localStorage when available
- Enforces strict ZIP inspection: entry count, expansion limits, forbidden extensions, symlink detection, traversal prevention, unsupported compression, and file mode checks
- Compares packaged manifest against the catalog manifest
- Provides changelog fetching and local ZIP inspection utilities

Security and robustness:
- Bounded response reading and explicit redirect rejection
- Content-length checks and streaming limits
- Deterministic canonicalization for manifest comparison
- Clear error messages for invalid repositories, corrupted archives, and integrity failures

**Section sources**
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)

### Service Orchestration
The service layer provides:
- Marketplace loading
- Changelog retrieval
- Marketplace installation flow that delegates to the store
- Local ZIP import flow
- Draft manifest creation following the manifest schema
- Draft package export as a downloadable ZIP
- Latest version computation
- Update detection comparing installed versions to catalog versions
- Installed plugin lookup

Design principles:
- UI components call service functions rather than directly invoking network or storage APIs
- Errors propagate to the store and UI
- Operations remain side-effect free until persisted through the store

**Section sources**
- [service.ts:1-110](file://app/lib/plugins/service.ts#L1-L110)

### Persistence Layer
The database module:
- Opens a dedicated IndexedDB named `boltPlugins`
- Creates object stores for installed plugins and logs
- Exposes read and write helpers with transaction wrappers
- Supports bulk mutation across stores
- Prunes logs beyond a bounded count while preserving recent events
- Returns typed errors for unavailable storage, blocked upgrades, and aborted transactions

Data model highlights:
- Installed plugin includes ID, manifest, source, optional source commit, manifest and package digests, package bytes, enabled flag, install timestamp, previous version snapshot, and configuration map
- Logs include ID, plugin ID, timestamp, level, and message

**Section sources**
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)

### Reactive Store and Lifecycle Management
The store:
- Initializes and refreshes valid installed records by validating manifests and adapter support
- Performs install with duplicate-version protection, previous version preservation, default configuration merging, and logging
- Enables/disables plugins and persists changes with audit logs
- Updates configuration and reflects it in the reactive state
- Uninstalls plugins and removes their records
- Rolls back to a previously stored version when available
- Loads and sorts logs per plugin
- Normalizes errors for safe UI display

Lifecycle guarantees:
- Invalid or unsupported manifests are filtered out during initialization
- Same-version installs are rejected
- Configuration migration preserves disabled flags for newly added tools
- All mutations emit logs and refresh UI state

**Section sources**
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)

### Host Adapter and Tool Integration
The adapter layer:
- Declares a fixed text-utils adapter
- Defines deterministic tools for counting and transforming text
- Generates unique tool names by hashing the plugin ID and tool identifier
- Builds a tool set from enabled plugins and excludes disabled tools
- Executes tools with strict Zod input validation
- Provides descriptions mapping tool names to plugin ownership and human-readable descriptions
- Validates whether a manifest targets a supported adapter

Integration with chat:
- Tool calls prefixed with the plugin namespace require explicit approval
- Execution re-reads installed plugins, validates enabled state, parses manifest, matches tool ID, checks per-tool disable flag, and executes the adapter function
- Errors return structured outputs indicating denial, missing plugin, or failure

**Section sources**
- [adapters.ts:1-143](file://app/lib/plugins/adapters.ts#L1-L143)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)

### Settings UI and Developer Workflow
The settings tab:
- Renders marketplace cards, installed lists, update badges, search, and category filters
- Shows offline, stale, and repository error states
- Opens detail views with overview, settings, permissions, and logs tabs
- Handles install confirmation with changelog preview and safety notices
- Imports local ZIP packages and exports developer drafts
- Integrates enable/disable, uninstall, rollback, and per-tool toggles
- Uses shared UI primitives for consistent styling and accessibility

Developer wizard:
- Guides creation of a draft manifest with required fields
- Defaults to the supported host-tool adapter and allowed tools
- Validates inputs and produces a downloadable ZIP package

**Section sources**
- [PluginTab.tsx:1-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L1-L800)
- [plugin-ui.tsx:1-27](file://app/components/@settings/tabs/plugins/plugin-ui.tsx#L1-L27)

## Dependency Analysis
The plugin system has layered dependencies:
- UI depends on service and store
- Service depends on marketplace, schema, database, and store
- Store depends on database, schema, and adapter support checks
- Chat integration depends on adapter, database, and schema
- Marketplace depends on schema and crypto utilities

```mermaid
graph LR
UI["PluginTab.tsx"] --> SVC["service.ts"]
UI --> STORE["stores/plugins.ts"]
SVC --> MKA["marketplace.ts"]
SVC --> SCH["schema.ts"]
SVC --> DB["database.ts"]
STORE --> DB
STORE --> SCH
STORE --> ADP["adapters.ts"]
CHAT["useChatToolOutput.ts"] --> ADP
CHAT --> DB
CHAT --> SCH
MKA --> SCH
```

**Diagram sources**
- [PluginTab.tsx:1-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L1-L800)
- [service.ts:1-110](file://app/lib/plugins/service.ts#L1-L110)
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [schema.ts:1-212](file://app/lib/plugins/schema.ts#L1-L212)
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)
- [adapters.ts:1-143](file://app/lib/plugins/adapters.ts#L1-L143)

**Section sources**
- [plugin-system-implementation-plan.markdown:174-181](file://docs/plugin-system-implementation-plan.markdown#L174-L181)

## Performance Considerations
- Marketplace manifest downloads use bounded concurrency and cumulative byte limits to avoid excessive memory and bandwidth usage.
- ZIP inspection validates headers before decompression, preventing zip bombs and oversized expansions.
- Streaming responses enforce maximum sizes and cancel early on overflow.
- IndexedDB operations are wrapped in transactions; logs are pruned to a bounded count to prevent unbounded growth.
- Tool execution is synchronous and deterministic for the pilot, avoiding blocking I/O.
- UI state refresh occurs after successful persistence to minimize redundant re-renders.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Marketplace repository unavailable: The UI shows an error state with retry and open-repository actions. A cached snapshot may still be displayed as stale.
- Invalid catalog or manifest: Validation errors indicate missing or malformed fields, duplicate IDs, incorrect paths, or mismatched digests.
- Package validation failure: Check for forbidden extensions, unsafe paths, unsupported compression, duplicate entries, or oversized expanded content.
- Storage unavailable or upgrade blocked: IndexedDB errors surface when the browser lacks storage or another tab blocks schema upgrades.
- Tool execution denied: Ensure the plugin is installed, enabled, supports the tool, and has not disabled the specific tool.
- Rollback unavailable: A previous version snapshot must exist; otherwise, rollback fails.

Operational tips:
- Use the Logs tab to inspect recent plugin events.
- Confirm that the selected version exists in the verified catalog snapshot before installing.
- Validate local ZIP packages using the same checks applied to marketplace installations.
- Keep the app updated to ensure compatibility with the plugin API version.

**Section sources**
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)

## Conclusion
The plugin system provides a secure, deterministic foundation for extending the application through reviewed declarative packages. It enforces strong validation, integrity checks, and scoped tool execution. The current release focuses on a credential-free text utilities pilot with a fixed host adapter. Future phases can introduce additional adapters, executable packages, and runtime confinement once prerequisites such as authentication, authorization, credential storage, and isolation models are implemented.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Step-by-Step Guide for Creating Custom Plugins
1. Define a manifest following the schema:
   - Provide a stable ID, name, description, publisher, license, category, semantic version, and contribution type.
   - Select the supported host-tool adapter and declare allowed tools.
   - Add host-rendered settings if needed.
2. Create a ZIP containing only the manifest and optional assets.
3. Validate the manifest and package using the same schema and validation logic used by the app.
4. Export the draft from the developer wizard or generate the ZIP programmatically.
5. Install locally via the Import button or publish to the marketplace repository according to the catalog contract.
6. Verify the plugin appears in the marketplace or installed list, then enable it and test tool execution in chat.

**Section sources**
- [schema.ts:1-212](file://app/lib/plugins/schema.ts#L1-L212)
- [service.ts:1-110](file://app/lib/plugins/service.ts#L1-L110)
- [PluginTab.tsx:1-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L1-L800)

### Testing Strategies
- Schema validation tests for manifests and catalogs, including duplicates, invalid paths, and version constraints.
- Marketplace snapshot tests covering pinned commits, digest verification, and canonical manifest comparison.
- ZIP inspection tests for forbidden extensions, symlinks, traversal, compression modes, and size limits.
- Store operation tests for install, enable/disable, configuration updates, uninstall, rollback, and log pruning.
- Chat tool execution tests for approval gating, enabled-state checks, manifest parsing, tool matching, and error handling.

**Section sources**
- [schema.ts:1-212](file://app/lib/plugins/schema.ts#L1-L212)
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)

### Distribution Methods and Installation Procedures
- Publish catalog metadata and packages to the designated marketplace repository.
- Maintain immutable references by pinning commits and storing SHA-256 digests for both manifest and package.
- Users can discover plugins through the marketplace view, review details, and install with confirmation.
- Local ZIP imports are supported and marked as unverified until published to the catalog.
- Updates are detected by comparing installed versions to the latest catalog version.

**Section sources**
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [service.ts:1-110](file://app/lib/plugins/service.ts#L1-L110)
- [PluginTab.tsx:1-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L1-L800)

### Security and Best Practices
- Never include executable code, binaries, or scripts in plugin packages.
- Validate all paths and reject traversal, absolute paths, links, and forbidden extensions.
- Enforce size limits for responses, manifests, packages, and expanded content.
- Verify SHA-256 digests for manifests and packages before installation.
- Keep secrets out of catalog responses, logs, and exported records.
- Require explicit approval before executing plugin tools.
- Re-validate enabled state and permissions at execution time.
- Use deterministic, bounded operations for pilot tools.
- Preserve previous versions to enable rollback on activation failure.

**Section sources**
- [marketplace.ts:1-549](file://app/lib/plugins/marketplace.ts#L1-L549)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [useChatToolOutput.ts:1-250](file://app/components/chat/useChatToolOutput.ts#L1-L250)

### Debugging Techniques
- Inspect the Logs tab for recent plugin events.
- Review operation errors surfaced by the store and UI.
- Validate manifests and packages locally before importing.
- Confirm marketplace connectivity and cached snapshot staleness.
- Use the developer wizard to export a draft and compare it against the schema.

**Section sources**
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [plugins.ts:1-276](file://app/lib/stores/plugins.ts#L1-L276)
- [PluginTab.tsx:1-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L1-L800)