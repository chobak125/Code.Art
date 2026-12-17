# Plugin Architecture & Extension Points

<cite>
**Referenced Files in This Document**
- [plugin-system-implementation-plan.markdown](file://docs/plugin-system-implementation-plan.markdown)
- [PluginTab.tsx](file://app/components/@settings/tabs/plugins/PluginTab.tsx)
- [plugins.ts](file://app/lib/stores/plugins.ts)
- [adapters.ts](file://app/lib/plugins/adapters.ts)
- [schema.ts](file://app/lib/plugins/schema.ts)
- [database.ts](file://app/lib/plugins/database.ts)
- [service.ts](file://app/lib/plugins/service.ts)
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
This document explains Code.Art’s plugin architecture and extension system as implemented today. It covers the plugin registry, lifecycle management, supported plugin types, configuration schemas, integration points with core tool execution, and security boundaries. It also provides practical guidance for developing custom plugins, testing strategies, distribution mechanisms, and isolation considerations.

The current implementation focuses on reviewed declarative host-tool plugins that expose deterministic tools through a fixed adapter. A marketplace catalog, install/update lifecycle, settings UI, and activity logs are present. The first functional pilot is a credential-free text utilities plugin.

## Project Structure
The plugin feature spans Settings UI, a reactive store, schema validation, IndexedDB persistence, marketplace operations, and an adapter layer that integrates with the application’s tool execution model.

```mermaid
graph TB
subgraph "Settings UI"
PT["PluginTab.tsx"]
PD["PluginDetails.tsx"]
DW["DeveloperWizard.tsx"]
IC["InstallConfirmation.tsx"]
end
subgraph "Plugin Store"
PS["stores/plugins.ts"]
end
subgraph "Plugin Core"
SVC["plugins/service.ts"]
MP["plugins/marketplace.ts"]
SCH["plugins/schema.ts"]
DB["plugins/database.ts"]
AD["plugins/adapters.ts"]
end
PT --> PS
PD --> PS
DW --> SVC
IC --> SVC
PS --> DB
PS --> SCH
PS --> AD
SVC --> MP
SVC --> SCH
SVC --> DB
```

**Diagram sources**
- [PluginTab.tsx:116-567](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L116-L567)
- [plugins.ts:72-275](file://app/lib/stores/plugins.ts#L72-L275)
- [service.ts:14-109](file://app/lib/plugins/service.ts#L14-L109)
- [schema.ts:24-151](file://app/lib/plugins/schema.ts#L24-L151)
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [adapters.ts:67-142](file://app/lib/plugins/adapters.ts#L67-L142)

**Section sources**
- [plugin-system-implementation-plan.markdown:20-27](file://docs/plugin-system-implementation-plan.markdown#L20-L27)
- [plugin-system-implementation-plan.markdown:54-87](file://docs/plugin-system-implementation-plan.markdown#L54-L87)

## Core Components
- Plugin manifest and catalog schemas define package metadata, versioning, contribution type, allowed tools, and settings.
- The plugin store manages initialization, installation, enable/disable, configuration, uninstall, rollback, and log loading.
- The database layer persists installed records and bounded activity logs in a dedicated IndexedDB instance.
- The service layer coordinates marketplace discovery, local ZIP inspection, integrity checks, and store updates.
- The adapter layer exposes deterministic tools to the host application and validates inputs before execution.

Key responsibilities:
- Validation: strict schema parsing prevents malformed or unsupported packages from entering the runtime.
- Lifecycle: install, update, enable, disable, configure, uninstall, and rollback are persisted with audit logs.
- Integration: enabled plugins contribute tools into the chat/build tool flow through the adapter layer.
- Security: only supported adapters are accepted; new versions default to disabled; tool-level toggles allow fine-grained control.

**Section sources**
- [schema.ts:24-151](file://app/lib/plugins/schema.ts#L24-L151)
- [plugins.ts:72-275](file://app/lib/stores/plugins.ts#L72-L275)
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)
- [service.ts:14-109](file://app/lib/plugins/service.ts#L14-L109)
- [adapters.ts:67-142](file://app/lib/plugins/adapters.ts#L67-L142)

## Architecture Overview
The plugin system separates public catalog data from user-owned installed state. Installation validates manifests and package digests, stages verified content, and records operation history. Enabled plugins register deterministic tools through a fixed adapter. Configuration and permissions are managed per plugin, with tool-level controls.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "PluginTab.tsx"
participant Store as "stores/plugins.ts"
participant Service as "plugins/service.ts"
participant Marketplace as "plugins/marketplace.ts"
participant DB as "plugins/database.ts"
participant Adapter as "plugins/adapters.ts"
User->>UI : Open Plugins tab
UI->>Store : initialize()
Store->>DB : getAll()
DB-->>Store : InstalledPlugin[]
Store-->>UI : Validated plugin list
User->>UI : Install from Marketplace
UI->>Service : installFromMarketplace(snapshot, id, version)
Service->>Marketplace : installMarketplacePlugin(...)
Marketplace-->>Service : {manifest, sha256, bytes}
Service->>Store : install({id, manifest, source, ...})
Store->>DB : putWithLog(record, log)
DB-->>Store : success
Store-->>UI : refresh()
User->>UI : Enable plugin
UI->>Store : setEnabled(id, true)
Store->>DB : putWithLog(enabled=true, log)
Store-->>UI : refresh()
UI->>Adapter : getPluginTools(enabledPlugins, disabledTools)
Adapter-->>UI : ToolSet for chat/build
```

**Diagram sources**
- [PluginTab.tsx:116-567](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L116-L567)
- [plugins.ts:78-157](file://app/lib/stores/plugins.ts#L78-L157)
- [service.ts:20-39](file://app/lib/plugins/service.ts#L20-L39)
- [database.ts:86-115](file://app/lib/plugins/database.ts#L86-L115)
- [adapters.ts:80-110](file://app/lib/plugins/adapters.ts#L80-L110)

## Detailed Component Analysis

### Plugin Manifest and Catalog Schemas
The manifest enforces stable identifiers, semantic versions, contribution type, adapter identity, declared tools, and host-rendered settings. The catalog schema validates plugin IDs, version uniqueness, file paths, and SHA-256 digests. Version comparison supports pre-release ordering.

Important constraints:
- Contribution type must be `host-tool` with an approved adapter.
- Tools are restricted to the adapter’s declared set.
- Settings keys are typed and bounded; defaults seed initial configuration.
- Catalog entries require distinct manifest/package paths and valid digests.

```mermaid
classDiagram
class PluginManifest {
+number schemaVersion
+number pluginApiVersion
+string id
+string name
+string description
+string publisher
+string license
+string category
+string version
+string minAppVersion
+string icon
+Contribution contribution
+Array capabilities
+Array tools
+Array settings
}
class Contribution {
+string type
+string adapter
}
class PluginCatalog {
+number schemaVersion
+string updatedAt
+Array plugins
}
class CatalogVersion {
+string version
+string manifestPath
+string manifestSha256
+string packagePath
+string packageSha256
+string changelogPath
}
PluginManifest --> Contribution : "declares"
PluginCatalog --> CatalogVersion : "contains"
```

**Diagram sources**
- [schema.ts:24-151](file://app/lib/plugins/schema.ts#L24-L151)
- [schema.ts:154-211](file://app/lib/plugins/schema.ts#L154-L211)

**Section sources**
- [schema.ts:24-151](file://app/lib/plugins/schema.ts#L24-L151)
- [schema.ts:154-211](file://app/lib/plugins/schema.ts#L154-L211)

### Plugin Registry and Store
The store initializes from IndexedDB, validates each record against the manifest schema and supported adapter check, and exposes lifecycle methods. Installation parses the manifest, rejects unsupported adapters, avoids duplicate installs, preserves previous versions for rollback, and seeds configuration from defaults and existing values.

Lifecycle operations:
- Initialize and refresh load validated records.
- Install creates or updates an installed record and writes an audit log.
- Enable/disable updates the enabled flag and refreshes the store.
- Uninstall removes the record and logs the action.
- Rollback restores the previous verified package and swaps recorded versions.
- Logs can be loaded per plugin and appended by adapters or services.

```mermaid
flowchart TD
Start([Store Operation]) --> Validate["Validate Input and Existing Record"]
Validate --> Supported{"Adapter Supported?"}
Supported --> |No| Reject["Reject Unsupported Adapter"]
Supported --> |Yes| CheckDuplicate{"Same Version and Digest?"}
CheckDuplicate --> |Yes| Abort["Abort Duplicate Install"]
CheckDuplicate --> |No| BuildRecord["Build InstalledPlugin Record"]
BuildRecord --> Persist["Persist via Database.putWithLog"]
Persist --> Refresh["Refresh Store State"]
Refresh --> End([Operation Complete])
Reject --> End
Abort --> End
```

**Diagram sources**
- [plugins.ts:38-46](file://app/lib/stores/plugins.ts#L38-L46)
- [plugins.ts:106-157](file://app/lib/stores/plugins.ts#L106-L157)
- [plugins.ts:158-229](file://app/lib/stores/plugins.ts#L158-L229)
- [plugins.ts:230-264](file://app/lib/stores/plugins.ts#L230-L264)

**Section sources**
- [plugins.ts:72-275](file://app/lib/stores/plugins.ts#L72-L275)

### Persistence Layer
A dedicated IndexedDB database stores installed plugins and bounded activity logs. Records include source origin, commit reference, manifest/package digests, enabled state, timestamps, previous versions, and configuration. Logs are pruned to a bounded size and indexed by plugin ID and time.

Design highlights:
- Separate object stores for installed records and logs.
- Transactional mutations combine record changes with log entries.
- Log pruning keeps recent events without unbounded growth.
- Errors surface storage availability, blocked upgrades, and transaction failures.

**Section sources**
- [database.ts:1-153](file://app/lib/plugins/database.ts#L1-L153)

### Marketplace and Service Layer
The service layer loads the marketplace snapshot, inspects local ZIPs, verifies manifests and digests, and delegates installation to the store. It also exports developer drafts and computes available updates by comparing installed versions with catalog entries.

Integration points:
- `loadMarketplace` returns a validated snapshot.
- `installFromMarketplace` stages verified content and inserts an installed record.
- `installLocalPackage` validates and imports a local ZIP.
- `createDraftManifest` and `exportPluginDraft` support the developer wizard.
- `getPluginUpdates` identifies newer catalog versions for installed plugins.

**Section sources**
- [service.ts:14-109](file://app/lib/plugins/service.ts#L14-L109)

### Adapter Layer and Tool Integration
The adapter layer defines the supported host-tool adapter and maps plugin declarations to deterministic tools. It generates unique tool names scoped by plugin ID, filters disabled tools, and executes validated inputs.

Tool behavior:
- `count` calculates characters, words, and lines with optional space inclusion.
- `transform` applies safe, enumerated text transformations.
- Input schemas enforce maximum lengths and allowed operations.
- Tool descriptions map back to plugin ownership for diagnostics.

```mermaid
flowchart TD
Request(["Tool Invocation"]) --> Lookup["Resolve Plugin and Tool"]
Lookup --> Disabled{"Tool Disabled?"}
Disabled --> |Yes| Deny["Deny Invocation"]
Disabled --> |No| Parse["Parse and Validate Input Schema"]
Parse --> Execute["Execute Deterministic Logic"]
Execute --> Result(["Return Result"])
Deny --> Result
```

**Diagram sources**
- [adapters.ts:67-142](file://app/lib/plugins/adapters.ts#L67-L142)

**Section sources**
- [adapters.ts:67-142](file://app/lib/plugins/adapters.ts#L67-L142)

### Settings UI and Developer Workflow
The Plugins tab provides marketplace browsing, installed management, update detection, detail views, and a developer wizard. It wires store actions for install, enable/disable, configuration, uninstall, rollback, and log viewing. Local ZIP import and draft export complete the development loop.

User flows:
- Discover plugins from the marketplace snapshot.
- Inspect details, view logs, and manage settings.
- Confirm installations with changelog context when available.
- Export a validated draft manifest as a ZIP for review or publication.

**Section sources**
- [PluginTab.tsx:116-567](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L116-L567)
- [PluginTab.tsx:570-665](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L570-L665)
- [PluginTab.tsx:667-800](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L667-L800)

## Dependency Analysis
The plugin subsystem depends on strict schema validation, a dedicated persistence layer, and a controlled adapter interface. The UI composes store actions and service helpers without directly touching IndexedDB or network endpoints.

```mermaid
graph LR
UI["PluginTab.tsx"] --> Store["stores/plugins.ts"]
Store --> Schema["plugins/schema.ts"]
Store --> DB["plugins/database.ts"]
Store --> Adapter["plugins/adapters.ts"]
Store --> Service["plugins/service.ts"]
Service --> Marketplace["plugins/marketplace.ts"]
Service --> Schema
Service --> DB
```

**Diagram sources**
- [PluginTab.tsx:116-567](file://app/components/@settings/tabs/plugins/PluginTab.tsx#L116-L567)
- [plugins.ts:1-10](file://app/lib/stores/plugins.ts#L1-L10)
- [service.ts:1-12](file://app/lib/plugins/service.ts#L1-L12)

**Section sources**
- [plugins.ts:1-10](file://app/lib/stores/plugins.ts#L1-L10)
- [service.ts:1-12](file://app/lib/plugins/service.ts#L1-L12)

## Performance Considerations
- Initialization and refresh read all installed records once and validate them in memory.
- Catalog filtering and update detection run in-memory after fetching the snapshot.
- IndexedDB transactions batch record and log mutations to reduce I/O overhead.
- Tool registration builds a flat tool map filtered by disabled flags, avoiding repeated parsing at call time.
- Log pruning caps retained events to prevent unbounded storage growth.

Recommendations:
- Debounce heavy catalog operations if the UI performs frequent searches.
- Cache parsed manifests and computed tool sets while the store is active.
- Avoid re-parsing large packages; rely on staged bytes and stored digests.
- Monitor IndexedDB transaction latency under concurrent tabs.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Storage unavailable: IndexedDB may be blocked or disabled; the store surfaces a clear error during initialization.
- Unsupported adapter: Packages declaring unknown adapters are rejected before installation.
- Duplicate install: Same manifest version and package digest are prevented.
- Invalid manifest: Zod validation errors indicate missing or malformed fields.
- Update rollback failure: Rollback requires a previous verified version; otherwise it fails explicitly.
- Log access: Logs are loaded per plugin and sorted newest-first; ensure the plugin ID exists.

Operational tips:
- Use the detail view’s logs tab to inspect install, enable, disable, update, and uninstall events.
- Keep plugins disabled until configuration and tool grants are reviewed.
- Re-import a local ZIP only after validating the package against the same schema used by marketplace installs.

**Section sources**
- [plugins.ts:34-46](file://app/lib/stores/plugins.ts#L34-L46)
- [plugins.ts:106-157](file://app/lib/stores/plugins.ts#L106-L157)
- [plugins.ts:230-264](file://app/lib/stores/plugins.ts#L230-L264)
- [database.ts:31-67](file://app/lib/plugins/database.ts#L31-L67)

## Conclusion
Code.Art’s plugin system provides a secure, schema-driven foundation for extending core functionality through deterministic host-tool plugins. The registry, lifecycle, and persistence layers enforce integrity, auditable state transitions, and fine-grained control. The adapter layer integrates cleanly with the application’s tool execution model. Future phases can add additional adapters and executable extensions once confinement, signing, and authorization boundaries are established.

[No sources needed since this section summarizes without analyzing specific files]