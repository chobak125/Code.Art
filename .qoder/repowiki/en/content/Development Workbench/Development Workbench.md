# Development Workbench

<cite>
**Referenced Files in This Document**
- [Workbench.client.tsx](file://app/components/workbench/Workbench.client.tsx)
- [EditorPanel.tsx](file://app/components/workbench/EditorPanel.tsx)
- [FileTree.tsx](file://app/components/workbench/FileTree.tsx)
- [CodeMirrorEditor.tsx](file://app/components/editor/codemirror/CodeMirrorEditor.tsx)
- [DiffView.tsx](file://app/components/workbench/DiffView.tsx)
- [Preview.tsx](file://app/components/workbench/Preview.tsx)
- [preview-window.ts](file://app/components/workbench/preview-window.ts)
- [TerminalTabs.tsx](file://app/components/workbench/terminal/TerminalTabs.tsx)
- [TerminalManager.tsx](file://app/components/workbench/terminal/TerminalManager.tsx)
- [workbench.ts](file://app/lib/stores/workbench.ts)
- [docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
- [api.runtime.exec.ts](file://app/routes/api.runtime.exec.ts)
- [api.runtime.workspace.ts](file://app/routes/api.runtime.workspace.ts)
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
This document explains the Development Workbench environment: an integrated development experience that includes file tree navigation, a CodeMirror-based editor with syntax highlighting and autocomplete, an Xterm.js terminal, live preview with hot reload, and a file diff viewer. It also covers workbench orchestration, panel management, file operations, Git integration points, workspace state management, terminal command execution, process management, port forwarding, and debugging capabilities. Finally, it provides guidance for extending the workbench with custom panels, integrating additional tools, optimizing performance for large projects, and troubleshooting common issues such as memory usage, file watching performance, and terminal responsiveness.

## Project Structure
The workbench is composed of React components under app/components/workbench and app/components/editor/codemirror, backed by stores and runtime clients under app/lib. Server routes under app/routes handle Docker-backed workspace operations and command execution. The following diagram maps key UI components to their responsibilities and dependencies.

```mermaid
graph TB
subgraph "UI Panels"
WB["Workbench.client.tsx"]
EP["EditorPanel.tsx"]
FT["FileTree.tsx"]
CE["CodeMirrorEditor.tsx"]
DV["DiffView.tsx"]
PV["Preview.tsx"]
TT["TerminalTabs.tsx"]
TM["TerminalManager.tsx"]
end
subgraph "State & Runtime"
WS["workbench.ts"]
DWC["docker-workspace-client.ts"]
end
subgraph "Server APIs"
RE["api.runtime.exec.ts"]
RW["api.runtime.workspace.ts"]
end
WB --> EP
EP --> FT
EP --> CE
WB --> DV
WB --> PV
WB --> TT
TT --> TM
EP --> WS
WB --> WS
WS --> DWC
DWC --> RE
DWC --> RW
```

**Diagram sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)
- [EditorPanel.tsx:1-176](file://app/components/workbench/EditorPanel.tsx#L1-L176)
- [FileTree.tsx:1-726](file://app/components/workbench/FileTree.tsx#L1-L726)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [DiffView.tsx:1-550](file://app/components/workbench/DiffView.tsx#L1-L550)
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [TerminalTabs.tsx:1-439](file://app/components/workbench/terminal/TerminalTabs.tsx#L1-L439)
- [TerminalManager.tsx:1-69](file://app/components/workbench/terminal/TerminalManager.tsx#L1-L69)
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)

**Section sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)
- [EditorPanel.tsx:1-176](file://app/components/workbench/EditorPanel.tsx#L1-L176)
- [FileTree.tsx:1-726](file://app/components/workbench/FileTree.tsx#L1-L726)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [DiffView.tsx:1-550](file://app/components/workbench/DiffView.tsx#L1-L550)
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [TerminalTabs.tsx:1-439](file://app/components/workbench/terminal/TerminalTabs.tsx#L1-L439)
- [TerminalManager.tsx:1-69](file://app/components/workbench/terminal/TerminalManager.tsx#L1-L69)
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)

## Core Components
- Workbench orchestrator: coordinates views (code, diff, preview), manages visibility, lazy loading, and integrates terminal panel.
- Editor panel: hosts FileTree, Search, Locks tabs, and the CodeMirror editor with save/reset actions.
- File tree: hierarchical navigation with context menu operations (create, delete, lock/unlock, copy path).
- CodeMirror editor: syntax highlighting, autocomplete, scroll position persistence, read-only mode when locked or streaming.
- Diff view: unified diffs with Shiki highlighting, change stats, and fullscreen mode.
- Preview: iframe-based live preview, device frames, inspector, port selection, and external window support.
- Terminal: multi-tab Xterm.js terminals with paste handling, resize, and attach/detach lifecycle.
- State store: centralizes files, previews, current document, unsaved changes, artifacts, and action queues.
- Runtime client: Docker-backed workspace client providing FS, spawn/exec, SSE events, and port monitoring.

**Section sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)
- [EditorPanel.tsx:1-176](file://app/components/workbench/EditorPanel.tsx#L1-L176)
- [FileTree.tsx:1-726](file://app/components/workbench/FileTree.tsx#L1-L726)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [DiffView.tsx:1-550](file://app/components/workbench/DiffView.tsx#L1-L550)
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [TerminalTabs.tsx:1-439](file://app/components/workbench/terminal/TerminalTabs.tsx#L1-L439)
- [TerminalManager.tsx:1-69](file://app/components/workbench/terminal/TerminalManager.tsx#L1-L69)
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)

## Architecture Overview
The workbench composes UI panels around a central state store. The store delegates file and preview operations to specialized stores and uses a runtime client to communicate with a Docker-backed server. Terminal sessions use WebSockets; one-shot commands stream via NDJSON. Live preview leverages iframes and optional device frames.

```mermaid
sequenceDiagram
participant User as "User"
participant WB as "Workbench.client.tsx"
participant EP as "EditorPanel.tsx"
participant CE as "CodeMirrorEditor.tsx"
participant WS as "workbench.ts"
participant D as "docker-workspace-client.ts"
participant API as "api.runtime.*"
User->>EP : Select/Edit file
EP->>CE : Provide doc + settings
CE-->>EP : onChange/onScroll
EP->>WS : setCurrentDocumentContent(...)
WS->>D : writeFile/readFile/readdir
D->>API : /api/runtime/fs
API-->>D : JSON result
D-->>WS : updated FS state
WS-->>CE : new doc content
User->>WB : Switch to Preview
WB->>WS : get previews
WS->>D : on('server-ready')
D->>API : /api/runtime/workspace (ensure)
API-->>D : ports + openPorts
D-->>WS : preview URLs
WS-->>WB : active preview URL
WB->>CE : render iframe
```

**Diagram sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)
- [EditorPanel.tsx:1-176](file://app/components/workbench/EditorPanel.tsx#L1-L176)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)

## Detailed Component Analysis

### Workbench Orchestrator
- Manages view switching between code, diff, and preview with user preference preservation.
- Lazy loads heavy panels (diff, preview, plan, details) to improve initial load.
- Integrates terminal panel sizing and toggling.
- Provides sync controls and project database modal integration.

```mermaid
flowchart TD
Start(["Mount Workbench"]) --> Init["Initialize stores and refs"]
Init --> Views{"Which view?"}
Views --> |code| ShowEditor["Render EditorPanel"]
Views --> |diff| ShowDiff["Render DiffView"]
Views --> |preview| ShowPreview["Render Preview"]
ShowEditor --> Term["Attach TerminalTabs below"]
ShowDiff --> Term
ShowPreview --> Term
Term --> End(["Idle until interaction"])
```

**Diagram sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)

**Section sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)

### Editor Panel and File Tree
- EditorPanel hosts three tabs: Files, Search, Locks.
- FileTree renders hierarchical nodes, supports collapse state, and exposes context menus for create/delete/lock/unlock and path copying.
- Unsaved changes are tracked and reflected in the header with Save/Reset buttons.

```mermaid
classDiagram
class EditorPanel {
+files
+unsavedFiles
+editorDocument
+onFileSelect()
+onEditorChange()
+onFileSave()
+onFileReset()
}
class FileTree {
+files
+selectedFile
+onFileSelect()
+contextMenu()
}
class CodeMirrorEditor {
+doc
+theme
+onChange()
+onScroll()
+onSave()
}
EditorPanel --> FileTree : "renders"
EditorPanel --> CodeMirrorEditor : "renders"
```

**Diagram sources**
- [EditorPanel.tsx:1-176](file://app/components/workbench/EditorPanel.tsx#L1-L176)
- [FileTree.tsx:1-726](file://app/components/workbench/FileTree.tsx#L1-L726)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)

**Section sources**
- [EditorPanel.tsx:1-176](file://app/components/workbench/EditorPanel.tsx#L1-L176)
- [FileTree.tsx:1-726](file://app/components/workbench/FileTree.tsx#L1-L726)

### CodeMirror Editor
- Configures extensions: theme, history, autocompletion, bracket matching, line numbers, tooltips, fold gutter, and read-only enforcement.
- Debounces change and scroll callbacks to reduce overhead.
- Persists scroll positions and selection across document switches.
- Enforces read-only when streaming or when a file is locked.

```mermaid
flowchart TD
A["Create EditorView"] --> B["Set extensions (theme, history, autocomplete, etc.)"]
B --> C{"Doc available?"}
C --> |No| D["setNoDocument()"]
C --> |Yes| E["setEditorDocument()"]
E --> F["Apply language compartment"]
F --> G["Update editable state (locked/streaming)"]
G --> H["Restore scroll/selection"]
H --> I["Debounce onChange/onScroll"]
```

**Diagram sources**
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)

**Section sources**
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)

### Diff View
- Computes unified diffs and highlights changed characters using Shiki.
- Tracks versions and limits history size to control memory.
- Offers fullscreen overlay and addition/deletion statistics.

```mermaid
flowchart TD
S["Start DiffView"] --> L["Load selected file + current doc"]
L --> N["Normalize line endings"]
N --> H{"History exists?"}
H --> |No| C1["Compute first diff and store original"]
H --> |Yes| C2["Compare last version vs current"]
C2 --> U{"Significant changes?"}
U --> |Yes| V["Append new version (limit to N)"]
U --> |No| R["Skip update"]
C1 --> R
V --> R
R --> O["Render unified blocks with Shiki"]
```

**Diagram sources**
- [DiffView.tsx:1-550](file://app/components/workbench/DiffView.tsx#L1-L550)

**Section sources**
- [DiffView.tsx:1-550](file://app/components/workbench/DiffView.tsx#L1-L550)

### Preview and Device Frames
- Renders an iframe pointing at the active preview URL.
- Supports device frames, landscape/portrait orientation, and external window opening.
- Integrates inspector messaging and visual edits pipeline.

```mermaid
sequenceDiagram
participant P as "Preview.tsx"
participant W as "preview-window.ts"
participant B as "Browser"
P->>P : Choose device size
alt showDeviceFrame
P->>W : openPreviewWindow(baseUrl, size, landscape, frame)
W->>B : window.open(frame HTML)
B-->>W : iframe loads previewUrl
else no frame
P->>B : window.open(previewUrl)
end
```

**Diagram sources**
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [preview-window.ts:1-219](file://app/components/workbench/preview-window.ts#L1-L219)

**Section sources**
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [preview-window.ts:1-219](file://app/components/workbench/preview-window.ts#L1-L219)

### Terminal Management
- Multi-tab terminal with paste handling, focus management, and resize synchronization.
- Attaches terminals to the workbench store for lifecycle and resizing.
- Provides quick actions like clear, minimize, and attach output to chat context.

```mermaid
sequenceDiagram
participant T as "TerminalTabs.tsx"
participant M as "TerminalManager.tsx"
participant S as "workbench.ts"
T->>T : Create tab
T->>S : attachTerminal(terminal, name)
T->>M : Mount manager with isActive
M->>M : Setup paste handler
M->>M : Focus when active
T->>S : onTerminalResize(cols, rows)
```

**Diagram sources**
- [TerminalTabs.tsx:1-439](file://app/components/workbench/terminal/TerminalTabs.tsx#L1-L439)
- [TerminalManager.tsx:1-69](file://app/components/workbench/terminal/TerminalManager.tsx#L1-L69)
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)

**Section sources**
- [TerminalTabs.tsx:1-439](file://app/components/workbench/terminal/TerminalTabs.tsx#L1-L439)
- [TerminalManager.tsx:1-69](file://app/components/workbench/terminal/TerminalManager.tsx#L1-L69)

### Workspace State Management
- Centralized store coordinates files, previews, current document, unsaved files, and artifacts.
- Queues actions and file mutations to avoid race conditions.
- Exposes methods to save, reset, lock/unlock, and manage documents.

```mermaid
classDiagram
class WorkbenchStore {
+currentView
+selectedFile
+unsavedFiles
+previews
+saveCurrentDocument()
+resetCurrentDocument()
+setDocuments(files)
+selectWorkbenchView(view, options)
+attachTerminal(...)
+onTerminalResize(...)
}
class FilesStore
class PreviewsStore
class EditorStore
class TerminalStore
WorkbenchStore --> FilesStore : "delegates"
WorkbenchStore --> PreviewsStore : "delegates"
WorkbenchStore --> EditorStore : "delegates"
WorkbenchStore --> TerminalStore : "delegates"
```

**Diagram sources**
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)

**Section sources**
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)

### Terminal Command Execution and Process Management
- One-shot exec streams NDJSON from server route, emitting stdout/stderr and exit codes.
- Interactive PTY uses WebSocket with reconnect logic and resize support.
- Port refresh is scheduled when servers indicate readiness.

```mermaid
sequenceDiagram
participant Client as "docker-workspace-client.ts"
participant Route as "api.runtime.exec.ts"
participant OS as "Container Shell"
Client->>Route : POST /api/runtime/exec {command,args,cwd,env}
Route->>OS : spawnExecInContainer(...)
OS-->>Route : stdout/stderr events
Route-->>Client : NDJSON lines {type,data}
Route-->>Client : {type : 'exit',code}
Note over Client,Route : On 'listening'/'ready' -> schedulePortCheck()
```

**Diagram sources**
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)

**Section sources**
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)

### Port Forwarding and Live Preview
- DockerWorkspaceClient connects to SSE events to track open ports and emits server-ready events.
- Preview component listens for server-ready and updates iframe URL accordingly.
- External window helper opens device-framed windows for mobile/tablet/laptop/desktop sizes.

```mermaid
flowchart TD
A["Ensure container"] --> B["Connect EventSource"]
B --> C{"Event type"}
C --> |ready| D["Sync openPorts + emit server-ready"]
C --> |port| E["Emit port open/close"]
C --> |fs-change| F["Read file + emit fs-watch"]
D --> G["Preview subscribes to server-ready"]
G --> H["Update iframe src"]
```

**Diagram sources**
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [preview-window.ts:1-219](file://app/components/workbench/preview-window.ts#L1-L219)

**Section sources**
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [preview-window.ts:1-219](file://app/components/workbench/preview-window.ts#L1-L219)

### Git Integration Points
- The repository includes Git-related routes and utilities (e.g., git-info, branches, proxy), but the core workbench focuses on file operations and Docker runtime. Git-specific flows are exposed through dedicated routes and UI elements outside the immediate workbench panels.

[No sources needed since this section doesn't analyze specific files]

## Dependency Analysis
The workbench depends on:
- UI layer: Workbench, EditorPanel, FileTree, CodeMirrorEditor, DiffView, Preview, TerminalTabs, TerminalManager.
- State layer: WorkbenchStore coordinating FilesStore, PreviewsStore, EditorStore, TerminalStore.
- Runtime layer: DockerWorkspaceClient communicating with server routes for FS, exec, workspace lifecycle, and events.

```mermaid
graph LR
WB["Workbench.client.tsx"] --> EP["EditorPanel.tsx"]
EP --> FT["FileTree.tsx"]
EP --> CE["CodeMirrorEditor.tsx"]
WB --> DV["DiffView.tsx"]
WB --> PV["Preview.tsx"]
WB --> TT["TerminalTabs.tsx"]
TT --> TM["TerminalManager.tsx"]
EP --> WS["workbench.ts"]
WB --> WS
WS --> D["docker-workspace-client.ts"]
D --> RE["api.runtime.exec.ts"]
D --> RW["api.runtime.workspace.ts"]
```

**Diagram sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)
- [EditorPanel.tsx:1-176](file://app/components/workbench/EditorPanel.tsx#L1-L176)
- [FileTree.tsx:1-726](file://app/components/workbench/FileTree.tsx#L1-L726)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [DiffView.tsx:1-550](file://app/components/workbench/DiffView.tsx#L1-L550)
- [Preview.tsx:1-800](file://app/components/workbench/Preview.tsx#L1-L800)
- [TerminalTabs.tsx:1-439](file://app/components/workbench/terminal/TerminalTabs.tsx#L1-L439)
- [TerminalManager.tsx:1-69](file://app/components/workbench/terminal/TerminalManager.tsx#L1-L69)
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [api.runtime.workspace.ts:1-163](file://app/routes/api.runtime.workspace.ts#L1-L163)

**Section sources**
- [Workbench.client.tsx:1-762](file://app/components/workbench/Workbench.client.tsx#L1-L762)
- [workbench.ts:1-800](file://app/lib/stores/workbench.ts#L1-L800)
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)

## Performance Considerations
- Lazy loading: Diff, Preview, Plan, and Details panels are lazily loaded to reduce initial bundle size and render time.
- Debouncing: Editor change and scroll callbacks are debounced to limit frequent state updates.
- History limits: Diff view caps versions and change history to prevent unbounded memory growth.
- Language compartments: CodeMirror dynamically configures language support per file to avoid loading all languages upfront.
- Terminal paste and focus: Minimal event handling avoids aggressive health checks that can cause jank.
- Port polling: Scheduled port refresh only triggers after server readiness signals to avoid excessive requests.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Memory usage spikes:
  - Limit diff history and versions; ensure large files are not kept in memory unnecessarily.
  - Avoid keeping many open terminals; close unused tabs.
- File watching performance:
  - Use server-side FS watch events; avoid redundant reads.
  - Ensure exclude patterns are set where applicable.
- Terminal responsiveness:
  - Check WebSocket connectivity; reconnect logic should recover transient failures.
  - Minimize paste-heavy operations; ensure clipboard access permissions.
- Preview not updating:
  - Verify server-ready events and port mappings; confirm container is running.
  - Refresh ports via workspace API if necessary.
- Editor stuck in read-only:
  - Confirm file is not locked and streaming is not active.
  - Unlock file or wait for streaming to complete.

**Section sources**
- [DiffView.tsx:1-550](file://app/components/workbench/DiffView.tsx#L1-L550)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [TerminalManager.tsx:1-69](file://app/components/workbench/terminal/TerminalManager.tsx#L1-L69)
- [docker-workspace-client.ts:1-759](file://app/lib/runtime/docker-workspace-client.ts#L1-L759)

## Conclusion
The Development Workbench integrates a robust editor, file navigation, live preview, terminal, and diff viewer within a cohesive orchestration layer. Its state store and Docker-backed runtime client provide reliable file operations, command execution, and port forwarding. By leveraging lazy loading, debouncing, and history limits, the system remains performant even with large projects. Extending the workbench involves adding new panels, integrating additional tools via the store and runtime client, and tuning performance characteristics as needed.

[No sources needed since this section summarizes without analyzing specific files]