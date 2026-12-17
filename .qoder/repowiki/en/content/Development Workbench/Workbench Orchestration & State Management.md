# Workbench Orchestration & State Management

<cite>
**Referenced Files in This Document**
- [Workbench.client.tsx](file://app/components/workbench/Workbench.client.tsx)
- [workbench.ts](file://app/lib/stores/workbench.ts)
- [DiffView.tsx](file://app/components/workbench/DiffView.tsx)
- [Preview.tsx](file://app/components/workbench/Preview.tsx)
- [LockManager.tsx](file://app/components/workbench/LockManager.tsx)
- [files.ts](file://app/lib/stores/files.ts)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [TerminalTabs.tsx](file://app/components/workbench/terminal/TerminalTabs.tsx)
- [resize-handle.scss](file://app/styles/components/resize-handle.scss)
- [preview-resize.tsx](file://app/components/workbench/preview-resize.tsx)
- [workbench-lifecycle.spec.ts](file://app/lib/stores/workbench-lifecycle.spec.ts)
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
This document explains the workbench orchestration system and its state management. It covers the main workbench component, view switching between code, diff, preview, plan, and details views, panel layout management, resource coordination, artifact lifecycle, lock management for concurrent operations, and view lifecycle. It also provides practical guidance on adding new views, customizing layouts, extending functionality, and addressing common issues such as state synchronization, memory management, and performance optimization for complex projects.

## Project Structure
The workbench is composed of a React client component that orchestrates views, a central nanostores-based store coordinating files, editor, previews, terminal, artifacts, and locks, and specialized panels for diff and preview rendering. The terminal is integrated at the bottom with resizable panels.

```mermaid
graph TB
subgraph "UI Layer"
WB["Workbench.client.tsx"]
DV["DiffView.tsx"]
PV["Preview.tsx"]
LM["LockManager.tsx"]
FT["FileTree.tsx"]
TT["TerminalTabs.tsx"]
end
subgraph "State Layer"
WS["workbench.ts"]
FS["files.ts"]
end
subgraph "Runtime"
WC["webcontainer"]
end
WB --> WS
WB --> DV
WB --> PV
WB --> TT
FT --> WS
LM --> WS
WS --> FS
WS --> WC
PV --> WS
DV --> WS
```

**Diagram sources**
- [Workbench.client.tsx:307-746](file://app/components/workbench/Workbench.client.tsx#L307-L746)
- [workbench.ts:34-1003](file://app/lib/stores/workbench.ts#L34-L1003)
- [DiffView.tsx:420-549](file://app/components/workbench/DiffView.tsx#L420-L549)
- [Preview.tsx:61-1398](file://app/components/workbench/Preview.tsx#L61-L1398)
- [LockManager.tsx:12-264](file://app/components/workbench/LockManager.tsx#L12-L264)
- [FileTree.tsx:401-459](file://app/components/workbench/FileTree.tsx#L401-L459)
- [TerminalTabs.tsx:288-312](file://app/components/workbench/terminal/TerminalTabs.tsx#L288-L312)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)

**Section sources**
- [Workbench.client.tsx:307-746](file://app/components/workbench/Workbench.client.tsx#L307-L746)
- [workbench.ts:34-1003](file://app/lib/stores/workbench.ts#L34-L1003)

## Core Components
- Workbench orchestration component: manages view selection, lazy loading, auto-switching to preview when available, user preference preservation, file sync UI, runtime controls, and panel composition.
- WorkbenchStore: central nanostores-based state for current view, user-selected view, unsaved files, artifacts, alerts, execution queues, file actions, and integration with FilesStore, EditorStore, PreviewsStore, and TerminalStore.
- DiffView: computes diffs, highlights changes, tracks file history, and supports fullscreen inspection.
- Preview: manages iframe previews, device frames, inspector mode, port selection, and visual edits.
- LockManager: UI for browsing and unlocking locked files/folders persisted per chat.
- FilesStore: implements locking/unlocking, persistence per chat, and lock queries used by the workbench.

Key responsibilities:
- View lifecycle and transitions
- Artifact creation, updates, and action execution
- File editing, saving, reset, and unsaved tracking
- Lock management and UI exposure
- Terminal attachment and resize events
- Preview refresh after save

**Section sources**
- [Workbench.client.tsx:307-746](file://app/components/workbench/Workbench.client.tsx#L307-L746)
- [workbench.ts:34-1003](file://app/lib/stores/workbench.ts#L34-L1003)
- [DiffView.tsx:420-549](file://app/components/workbench/DiffView.tsx#L420-L549)
- [Preview.tsx:61-1398](file://app/components/workbench/Preview.tsx#L61-L1398)
- [LockManager.tsx:12-264](file://app/components/workbench/LockManager.tsx#L12-L264)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)

## Architecture Overview
The workbench uses a unidirectional data flow pattern centered around WorkbenchStore. UI components subscribe to nanostores atoms/maps and call store methods to mutate state. Heavy views are lazily loaded and conditionally rendered based on the selected view. Auto-switching logic respects explicit user choices while allowing automatic preview activation.

```mermaid
sequenceDiagram
participant User as "User"
participant WB as "Workbench.client.tsx"
participant Store as "workbench.ts"
participant Files as "files.ts"
participant Term as "TerminalTabs.tsx"
participant Prev as "Preview.tsx"
User->>WB : Click view tab or trigger action
WB->>Store : selectWorkbenchView(view, {userInitiated})
Store-->>WB : currentView updated
WB->>WB : Lazy load view if not loaded
WB->>Prev : Render preview when selected
WB->>Term : Attach terminals and forward resize
WB->>Files : Save file / update unsaved set
Store->>Files : lock/unlock checks and mutations
Store->>Store : queue actions, track streaming, flush pending
```

**Diagram sources**
- [Workbench.client.tsx:354-396](file://app/components/workbench/Workbench.client.tsx#L354-L396)
- [workbench.ts:321-332](file://app/lib/stores/workbench.ts#L321-L332)
- [workbench.ts:738-800](file://app/lib/stores/workbench.ts#L738-L800)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)
- [TerminalTabs.tsx:288-312](file://app/components/workbench/terminal/TerminalTabs.tsx#L288-L312)
- [Preview.tsx:61-1398](file://app/components/workbench/Preview.tsx#L61-L1398)

## Detailed Component Analysis

### Workbench Orchestration Component
Responsibilities:
- Manage show/hide of the workbench panel
- Track and render active view with motion transitions
- Lazy-load heavy views (diff, preview, plan, details)
- Auto-switch to preview when it becomes available and user has not explicitly chosen another view
- Preserve user-selected view across programmatic switches
- Sync documents from files store into editor store
- Handle editor change and scroll position updates
- Save/reset current document and refresh previews after save
- Provide UI for file sync, database modal, runtime container controls, and activity details

View switching behavior:
- `selectWorkbenchView` records user choice when `userInitiated` is true
- Automatic preview switch only occurs when preview first appears and no explicit user choice exists
- If system switched to preview but user previously chose another view, restore user choice

Panel layout:
- Uses vertical resizable panels for main content and terminal
- Terminal height controlled by default size and visibility flag
- Resize handle styling provided by shared SCSS

```mermaid
flowchart TD
Start(["Mount Workbench"]) --> ReadState["Read currentView, showWorkbench, files, previews"]
ReadState --> CheckPreview{"Has preview?"}
CheckPreview --> |Yes & No user choice| AutoSwitch["Set currentView = 'preview'"]
CheckPreview --> |No| KeepCurrent["Keep current view"]
AutoSwitch --> LazyLoad["Lazy load view if needed"]
KeepCurrent --> LazyLoad
LazyLoad --> Render["Render selected view"]
Render --> UserAction{"User selects view?"}
UserAction --> |Yes| RecordChoice["Record userSelectedView"]
UserAction --> |No| SystemSwitch{"System wants preview?"}
SystemSwitch --> |Yes & no choice| AutoSwitch
SystemSwitch --> |No| KeepCurrent
```

**Diagram sources**
- [Workbench.client.tsx:354-396](file://app/components/workbench/Workbench.client.tsx#L354-L396)
- [workbench.ts:321-332](file://app/lib/stores/workbench.ts#L321-L332)

**Section sources**
- [Workbench.client.tsx:307-746](file://app/components/workbench/Workbench.client.tsx#L307-L746)

### WorkbenchStore Implementation
Responsibilities:
- Maintain core state: `showWorkbench`, `currentView`, `userSelectedView`, `unsavedFiles`, `actionAlert`, `projectDatabaseAlert`, `deployAlert`
- Coordinate sub-stores: `PreviewsStore`, `FilesStore`, `EditorStore`, `TerminalStore`
- Manage artifacts map and their runners
- Queue and execute actions globally; support streaming deduplication and generation gating
- Handle file actions: path normalization, safety checks, editor updates, save, and modification reset
- Provide lock/unlock APIs delegating to FilesStore
- Reset workbench lifecycle: abort actions, clear alerts, reset previews, clear artifacts, reset editor documents, reset files

Execution model:
- Global execution queue serializes mutations and actions
- Streaming actions are debounced and flushed when queue settles
- Generation counter invalidates stale actions during resets
- File actions are tracked separately to ensure filesystem writes are ordered

Artifact lifecycle:
- `addArtifact` creates runner and wires alert callbacks
- `updateArtifact` mutates title/closed state
- `abortAllActions` stops all runners and clears alerts

```mermaid
classDiagram
class WorkbenchStore {
+showWorkbench
+currentView
+userSelectedView
+unsavedFiles
+artifacts
+previews
+files
+currentDocument
+selectedFile
+selectWorkbenchView()
+setCurrentDocumentContent()
+saveFile()
+resetWorkbench()
+addArtifact()
+updateArtifact()
+addAction()
+runAction()
+lockFile()
+unlockFile()
+clearAllLocks()
}
class FilesStore {
+lockFile()
+unlockFile()
+isFileLocked()
+lockFolder()
+unlockFolder()
+isFolderLocked()
+clearAllLocksForCurrentChat()
}
class PreviewsStore
class EditorStore
class TerminalStore
WorkbenchStore --> FilesStore : "delegates locks"
WorkbenchStore --> PreviewsStore : "manages previews"
WorkbenchStore --> EditorStore : "manages documents"
WorkbenchStore --> TerminalStore : "manages terminals"
```

**Diagram sources**
- [workbench.ts:34-1003](file://app/lib/stores/workbench.ts#L34-L1003)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)

**Section sources**
- [workbench.ts:34-1003](file://app/lib/stores/workbench.ts#L34-L1003)

### DiffView Component
Responsibilities:
- Compute unified diff blocks using shiki highlighter
- Track file history including original content, versions, and changes
- Show stats (additions/deletions), filename, and modified status
- Support fullscreen overlay for detailed inspection
- Handle binary/error states gracefully

Optimizations:
- Shared highlighter instance created once
- Memoized processing of changes
- Sanitized HTML output for security

```mermaid
flowchart TD
SelectFile["Select file"] --> LoadHistory["Load file history"]
LoadHistory --> Normalize["Normalize line endings"]
Normalize --> Compare{"Has changes?"}
Compare --> |No| ShowIdentical["Show identical view"]
Compare --> |Yes| ComputeDiff["Compute unified blocks"]
ComputeDiff --> Highlight["Highlight lines"]
Highlight --> Render["Render diff rows"]
Render --> Fullscreen{"Toggle fullscreen?"}
Fullscreen --> |Yes| Overlay["Show overlay"]
Fullscreen --> |No| Inline["Inline view"]
```

**Diagram sources**
- [DiffView.tsx:420-549](file://app/components/workbench/DiffView.tsx#L420-L549)

**Section sources**
- [DiffView.tsx:420-549](file://app/components/workbench/DiffView.tsx#L420-L549)

### Preview Component
Responsibilities:
- Manage iframe URL and display path
- Switch among multiple previews and pick minimum port index
- Device frame modes with preset sizes and landscape/portrait handling
- Inspector mode messaging to inject/edit styles/text content
- Undo stack for inspector edits
- Open in new window/tab with proper sizing and sandbox attributes

Integration:
- Subscribes to `workbenchStore.previews`
- Refreshes after file save via preview store API called from Workbench

```mermaid
sequenceDiagram
participant WB as "Workbench.client.tsx"
participant PV as "Preview.tsx"
participant IF as "iframe"
participant INS as "InspectorPanel"
WB->>PV : Render preview with selectedElement
PV->>IF : Set src to baseUrl
IF-->>PV : INSPECTOR_READY
PV->>IF : INSPECTOR_ACTIVATE(active)
IF-->>PV : INSPECTOR_CLICK(elementInfo)
PV->>INS : Update selected element and edits
PV->>IF : INSPECTOR_EDIT_STYLE/TEXT
IF-->>PV : INSPECTOR_PENDING_CHANGES
```

**Diagram sources**
- [Preview.tsx:61-1398](file://app/components/workbench/Preview.tsx#L61-L1398)
- [Workbench.client.tsx:410-421](file://app/components/workbench/Workbench.client.tsx#L410-L421)

**Section sources**
- [Preview.tsx:61-1398](file://app/components/workbench/Preview.tsx#L61-L1398)

### Lock Management
Responsibilities:
- Persist locks per chat ID in localStorage
- Apply locks to files and folders recursively
- Expose query APIs for locked status and cause
- Provide UI to list, filter, search, and unlock items

Workflow:
- LockManager polls workbench files and filters locked entries
- Unlock operations call store methods which delegate to FilesStore
- Toast feedback confirms success or error

```mermaid
flowchart TD
Start(["Open LockManager"]) --> Scan["Scan files for isLocked"]
Scan --> Filter["Filter by type/search"]
Filter --> List["Render list"]
List --> Action{"Unlock selected?"}
Action --> |Yes| CallStore["Call unlockFile/unlockFolder"]
CallStore --> Update["Update UI and toast"]
Action --> |No| End(["Idle"])
```

**Diagram sources**
- [LockManager.tsx:12-264](file://app/components/workbench/LockManager.tsx#L12-L264)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)

**Section sources**
- [LockManager.tsx:12-264](file://app/components/workbench/LockManager.tsx#L12-L264)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)

### Panel Layout Management
- Vertical resizable panels compose the main content area and terminal section
- Default terminal size and visibility are managed by store and UI
- Resize handles styled via shared SCSS for consistent hover/drag states
- Preview resizing utilities provide pointer-based width adjustment within device mode

```mermaid
graph LR
Main["Main Panel"] --- Handle["Resize Handle"]
Handle --- Term["Terminal Panel"]
Style["resize-handle.scss"] -.-> Handle
ResizeUtil["preview-resize.tsx"] -.-> Main
```

**Diagram sources**
- [Workbench.client.tsx:662-739](file://app/components/workbench/Workbench.client.tsx#L662-L739)
- [resize-handle.scss:1-30](file://app/styles/components/resize-handle.scss#L1-L30)
- [preview-resize.tsx:155-220](file://app/components/workbench/preview-resize.tsx#L155-L220)

**Section sources**
- [Workbench.client.tsx:662-739](file://app/components/workbench/Workbench.client.tsx#L662-L739)
- [resize-handle.scss:1-30](file://app/styles/components/resize-handle.scss#L1-L30)
- [preview-resize.tsx:155-220](file://app/components/workbench/preview-resize.tsx#L155-L220)

## Dependency Analysis
- Workbench.client.tsx depends on:
  - workbenchStore for view, files, previews, terminal, and document state
  - Lazy-loaded DiffView, Preview, PlanWorkbenchView, ActivityDetailsPanel
  - TerminalTabs for terminal integration
  - UI primitives and hooks for viewport, slider, dropdowns, popovers
- workbench.ts depends on:
  - PreviewsStore, FilesStore, EditorStore, TerminalStore
  - webcontainer for runtime access
  - ActionRunner for artifact execution
  - Persistence description atom for project metadata
- FilesStore persists locks per chat and exposes lock queries used by UI and store methods

```mermaid
graph TB
WB["Workbench.client.tsx"] --> WS["workbench.ts"]
WB --> DV["DiffView.tsx"]
WB --> PV["Preview.tsx"]
WB --> TT["TerminalTabs.tsx"]
WS --> FS["files.ts"]
WS --> WC["webcontainer"]
PV --> WS
DV --> WS
FT["FileTree.tsx"] --> WS
LM["LockManager.tsx"] --> WS
```

**Diagram sources**
- [Workbench.client.tsx:307-746](file://app/components/workbench/Workbench.client.tsx#L307-L746)
- [workbench.ts:34-1003](file://app/lib/stores/workbench.ts#L34-L1003)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)
- [DiffView.tsx:420-549](file://app/components/workbench/DiffView.tsx#L420-L549)
- [Preview.tsx:61-1398](file://app/components/workbench/Preview.tsx#L61-L1398)
- [LockManager.tsx:12-264](file://app/components/workbench/LockManager.tsx#L12-L264)
- [FileTree.tsx:401-459](file://app/components/workbench/FileTree.tsx#L401-L459)
- [TerminalTabs.tsx:288-312](file://app/components/workbench/terminal/TerminalTabs.tsx#L288-L312)

**Section sources**
- [Workbench.client.tsx:307-746](file://app/components/workbench/Workbench.client.tsx#L307-L746)
- [workbench.ts:34-1003](file://app/lib/stores/workbench.ts#L34-L1003)
- [files.ts:241-560](file://app/lib/stores/files.ts#L241-L560)

## Performance Considerations
- Lazy loading: Heavy views (DiffView, Preview, PlanWorkbenchView, ActivityDetailsPanel) are dynamically imported and rendered only when needed.
- Memoization: DiffView uses memoized diff processing and a shared highlighter instance to avoid repeated initialization.
- Debouncing: Search input in FileModifiedDropdown is debounced to reduce re-renders.
- Execution queue: Global queue serializes actions and prevents race conditions during streaming and file writes.
- Generation gating: Resets increment generation to invalidate stale streamed actions and prevent post-reset side effects.
- Binary handling: Binary files are preserved across hot reloads and excluded from text-only operations like zip export and diff rendering.
- Preview refresh: After saving a file, previews are explicitly refreshed to reflect changes promptly.

Recommendations:
- Keep view-specific state local to components where possible to minimize store churn.
- Use computed selectors for derived state (e.g., hasPreview).
- Limit history length in file history to bound memory usage.
- Avoid unnecessary re-renders by passing stable props and using memoized components.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- State synchronization:
  - Ensure `setDocuments(files)` is called when files change so editor state stays in sync.
  - After saving, call preview refresh to keep previews consistent.
- Memory management:
  - Clear artifacts and alerts during reset to release runners and references.
  - Limit versions and changes in file history to prevent unbounded growth.
- Performance optimization:
  - Use lazy loading for heavy views.
  - Debounce expensive computations like search and diff stats.
  - Serialize actions via the global queue to avoid interleaving.
- Lock management:
  - Verify lock status before write attempts; throw errors for locked files.
  - Use `clearAllLocks` to recover from streaming errors or stuck states.
- View lifecycle:
  - Respect user-selected view to avoid unwanted auto-switches.
  - Restore user choice when system switches to preview programmatically.

**Section sources**
- [workbench.ts:225-278](file://app/lib/stores/workbench.ts#L225-L278)
- [workbench.ts:338-369](file://app/lib/stores/workbench.ts#L338-L369)
- [workbench.ts:409-433](file://app/lib/stores/workbench.ts#L409-L433)
- [workbench.ts:537-539](file://app/lib/stores/workbench.ts#L537-L539)
- [workbench-lifecycle.spec.ts:109-123](file://app/lib/stores/workbench-lifecycle.spec.ts#L109-L123)

## Conclusion
The workbench orchestration system centers around a robust store that coordinates views, artifacts, files, previews, and terminals. View switching respects user intent while enabling automatic preview activation. Lock management ensures safe concurrent operations, and the execution queue guarantees deterministic action processing. With lazy loading, memoization, and careful lifecycle management, the system scales to complex projects while maintaining responsiveness and stability.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Adding a New Workbench View
Steps:
- Extend `WorkbenchViewType` union in the store to include the new view name.
- Add a lazy import and conditional rendering block in the workbench component.
- Implement auto-loading logic if the view should be added to the loaded set automatically.
- Wire any required store subscriptions and handlers.
- Update view transition animations and fallback loaders.

References:
- [workbench.ts:32](file://app/lib/stores/workbench.ts#L32)
- [Workbench.client.tsx:37-46](file://app/components/workbench/Workbench.client.tsx#L37-L46)
- [Workbench.client.tsx:380-392](file://app/components/workbench/Workbench.client.tsx#L380-L392)

### Customizing Panel Layouts
- Adjust default terminal size and visibility through store and UI.
- Modify resize handle styles in shared SCSS for consistent appearance.
- Use preview resize utilities for device-mode width adjustments.

References:
- [Workbench.client.tsx:662-739](file://app/components/workbench/Workbench.client.tsx#L662-L739)
- [resize-handle.scss:1-30](file://app/styles/components/resize-handle.scss#L1-L30)
- [preview-resize.tsx:155-220](file://app/components/workbench/preview-resize.tsx#L155-L220)

### Extending Workbench Functionality
- Integrate new runtime controls by subscribing to relevant stores and exposing UI buttons.
- Add new alerts by setting alert atoms and clearing them appropriately.
- Extend artifact runners by wiring callbacks in `addArtifact`.

References:
- [workbench.ts:681-723](file://app/lib/stores/workbench.ts#L681-L723)
- [workbench.ts:56-61](file://app/lib/stores/workbench.ts#L56-L61)
- [Workbench.client.tsx:508-585](file://app/components/workbench/Workbench.client.tsx#L508-L585)