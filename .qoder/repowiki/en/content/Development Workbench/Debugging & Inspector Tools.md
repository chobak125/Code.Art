# Debugging & Inspector Tools

<cite>
**Referenced Files in This Document**
- [Inspector.tsx](file://app/components/workbench/Inspector.tsx)
- [InspectorPanel.tsx](file://app/components/workbench/InspectorPanel.tsx)
- [DiffView.tsx](file://app/components/workbench/DiffView.tsx)
- [diff-model.ts](file://app/components/workbench/diff-model.ts)
- [usePreviewInspector.ts](file://app/components/workbench/usePreviewInspector.ts)
- [Workbench.client.tsx](file://app/components/workbench/Workbench.client.tsx)
- [Preview.tsx](file://app/components/workbench/Preview.tsx)
- [inspector-script.js](file://public/inspector-script.js)
- [debugLogger.ts](file://app/utils/debugLogger.ts)
- [diff.ts](file://app/utils/diff.ts)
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
This document explains the debugging and inspection tools integrated into the workbench. It covers:
- The inspector panel for runtime inspection, element selection, style editing, and console output capture.
- The diff viewer for comparing file changes, visual diff rendering, and change tracking.
- Practical examples for adding custom inspectors, extending the diff viewer, and integrating debugging workflows.
- Performance guidance for large objects, diff calculation efficiency, and memory usage during long sessions.

## Project Structure
The debugging and inspection features are implemented across a small set of focused components and utilities:
- Workbench orchestrates views (code, diff, preview) and integrates terminal and database tools.
- Preview hosts an iframe with live application code and communicates with it via postMessage.
- Inspector provides overlay highlighting and element info; InspectorPanel exposes editable styles and text.
- DiffView renders unified diffs with syntax highlighting and change statistics.
- A dedicated debug logger captures console logs, errors, network requests, user actions, and terminal output.

```mermaid
graph TB
WB["Workbench.client.tsx"] --> PV["Preview.tsx"]
PV --> INS_IFRAME["inspector-script.js"]
PV --> IPN["InspectorPanel.tsx"]
PV --> USE_INS["usePreviewInspector.ts"]
WB --> DV["DiffView.tsx"]
DV --> DM["diff-model.ts"]
WB --> DL["debugLogger.ts"]
DV --> DUTIL["diff.ts"]
```

**Diagram sources**
- [Workbench.client.tsx:306-747](file://app/components/workbench/Workbench.client.tsx#L306-L747)
- [Preview.tsx:61-800](file://app/components/workbench/Preview.tsx#L61-L800)
- [inspector-script.js:1-438](file://public/inspector-script.js#L1-L438)
- [InspectorPanel.tsx:56-237](file://app/components/workbench/InspectorPanel.tsx#L56-L237)
- [usePreviewInspector.ts:1-187](file://app/components/workbench/usePreviewInspector.ts#L1-L187)
- [DiffView.tsx:420-550](file://app/components/workbench/DiffView.tsx#L420-L550)
- [diff-model.ts:1-211](file://app/components/workbench/diff-model.ts#L1-L211)
- [debugLogger.ts:53-200](file://app/utils/debugLogger.ts#L53-L200)
- [diff.ts:1-118](file://app/utils/diff.ts#L1-L118)

**Section sources**
- [Workbench.client.tsx:306-747](file://app/components/workbench/Workbench.client.tsx#L306-L747)
- [Preview.tsx:61-800](file://app/components/workbench/Preview.tsx#L61-L800)
- [DiffView.tsx:420-550](file://app/components/workbench/DiffView.tsx#L420-L550)
- [debugLogger.ts:53-200](file://app/utils/debugLogger.ts#L53-L200)

## Core Components
- Inspector: Provides hover/click detection inside the preview iframe and displays an overlay with element info.
- InspectorPanel: UI to edit selected element’s text and common CSS properties, with undo/reset and optional direct apply.
- usePreviewInspector: Hook that manages inspector mode, message passing, edits, undo stack, and synchronization between parent and iframe.
- DiffView: Renders unified diffs with line-level and character-level highlights, stats, and fullscreen view.
- debugLogger: Captures console logs, errors, network requests, user actions, and terminal output; supports debounced terminal logs and exportable summaries.

**Section sources**
- [Inspector.tsx:1-134](file://app/components/workbench/Inspector.tsx#L1-L134)
- [InspectorPanel.tsx:56-237](file://app/components/workbench/InspectorPanel.tsx#L56-L237)
- [usePreviewInspector.ts:1-187](file://app/components/workbench/usePreviewInspector.ts#L1-L187)
- [DiffView.tsx:420-550](file://app/components/workbench/DiffView.tsx#L420-L550)
- [debugLogger.ts:53-200](file://app/utils/debugLogger.ts#L53-L200)

## Architecture Overview
The inspector uses a two-way messaging protocol between the host page and the preview iframe. The diff viewer computes and renders unified diffs using a shared highlighter instance. The debug logger is initialized lazily and can be enabled on demand to capture runtime telemetry.

```mermaid
sequenceDiagram
participant Host as "Host Page"
participant Preview as "Preview.tsx"
participant Iframe as "inspector-script.js"
participant Panel as "InspectorPanel.tsx"
participant Hook as "usePreviewInspector.ts"
Host->>Preview : Open Preview
Preview->>Iframe : Load URL
Iframe-->>Preview : "INSPECTOR_READY"
Preview->>Iframe : "INSPECTOR_ACTIVATE {active : true}"
Iframe-->>Preview : "INSPECTOR_HOVER / INSPECTOR_CLICK"
Preview->>Hook : Update selectedElement
Hook->>Panel : Render InspectorPanel
Panel->>Hook : updateInspectorEdit(property,value)
Hook->>Iframe : "INSPECTOR_EDIT_STYLE / TEXT"
Iframe-->>Hook : Apply inline style/text
Hook->>Panel : Reflect visualEdits
```

**Diagram sources**
- [Preview.tsx:637-680](file://app/components/workbench/Preview.tsx#L637-L680)
- [inspector-script.js:369-438](file://public/inspector-script.js#L369-L438)
- [usePreviewInspector.ts:61-187](file://app/components/workbench/usePreviewInspector.ts#L61-L187)
- [InspectorPanel.tsx:138-237](file://app/components/workbench/InspectorPanel.tsx#L138-L237)

## Detailed Component Analysis

### Inspector Overlay and Element Info
- The inspector listens for messages from the iframe, adjusts coordinates relative to the iframe bounding rect, and shows a highlighted overlay with tag/id/class tooltip.
- ElementInfo includes computed styles, inline styles/priorities, selector, path, source location, and geometry.

```mermaid
flowchart TD
Start(["Inspector mount"]) --> CheckActive{"isActive?"}
CheckActive --> |No| End(["Idle"])
CheckActive --> |Yes| Listen["Listen 'message' events"]
Listen --> Hover{"INSPECTOR_HOVER?"}
Hover --> |Yes| Adjust["Adjust rect by iframe offset"]
Adjust --> SetHover["setHoveredElement"]
Hover --> |No| Click{"INSPECTOR_CLICK?"}
Click --> |Yes| Adjust2["Adjust rect by iframe offset"]
Adjust2 --> OnSelect["onElementSelect(elementInfo)"]
Click --> |No| Leave{"INSPECTOR_LEAVE?"}
Leave --> |Yes| Clear["setHoveredElement(null)"]
Leave --> |No| Listen
```

**Diagram sources**
- [Inspector.tsx:33-107](file://app/components/workbench/Inspector.tsx#L33-L107)

**Section sources**
- [Inspector.tsx:1-134](file://app/components/workbench/Inspector.tsx#L1-L134)

### InspectorPanel: Visual Editing
- Displays current text and editable styles for the selected element.
- Supports color inputs, select dropdowns, and text fields.
- Tracks visual edits and offers undo/reset; optionally applies directly to code.

```mermaid
classDiagram
class InspectorPanel {
+selectedElement
+onStyleChange(property, value)
+onTextChange(value)
+onApplyDirectly()
+onUndo()
+onReset()
+canUndo
+onClose()
}
class ElementInfo {
+tagName
+className
+id
+textContent
+styles
+inlineStyles
+visualEdits
+rect
}
InspectorPanel --> ElementInfo : "renders"
```

**Diagram sources**
- [InspectorPanel.tsx:56-237](file://app/components/workbench/InspectorPanel.tsx#L56-L237)
- [Inspector.tsx:9-31](file://app/components/workbench/Inspector.tsx#L9-L31)

**Section sources**
- [InspectorPanel.tsx:56-237](file://app/components/workbench/InspectorPanel.tsx#L56-L237)

### usePreviewInspector: Message Bridge and Edit State
- Manages inspector activation state, selected element, edits, and undo stack.
- Sends edit messages to iframe and updates local state to reflect visual edits.
- Handles pending changes warnings and deselect behavior.

```mermaid
sequenceDiagram
participant Hook as "usePreviewInspector.ts"
participant Iframe as "inspector-script.js"
Hook->>Iframe : "INSPECTOR_EDIT_STYLE/TEXT"
Iframe-->>Hook : Inline style/text applied
Hook->>Hook : publishInspectorEdit(...)
Hook->>Hook : update undo stack
Hook->>Hook : set visualEdits
```

**Diagram sources**
- [usePreviewInspector.ts:61-187](file://app/components/workbench/usePreviewInspector.ts#L61-L187)
- [inspector-script.js:302-349](file://public/inspector-script.js#L302-L349)

**Section sources**
- [usePreviewInspector.ts:1-187](file://app/components/workbench/usePreviewInspector.ts#L1-L187)

### Diff Viewer: Unified Diff Rendering and Change Tracking
- Computes unified blocks with line and character-level changes.
- Uses a shared Shiki highlighter instance for performance.
- Shows additions/deletions counts and supports fullscreen viewing.
- Tracks file history and limits versions and change logs.

```mermaid
flowchart TD
A["beforeCode, afterCode"] --> B["processChanges(before, after)"]
B --> C{"Binary or identical?"}
C --> |Binary| E["isBinary=true"]
C --> |Identical| F["hasChanges=false"]
C --> |Different| G["Build unifiedBlocks<br/>with charChanges"]
G --> H["Render CodeLine per block"]
H --> I["Highlight with shared Shiki"]
I --> J["Stats: additions/deletions"]
```

**Diagram sources**
- [diff-model.ts:19-167](file://app/components/workbench/diff-model.ts#L19-L167)
- [DiffView.tsx:141-222](file://app/components/workbench/DiffView.tsx#L141-L222)
- [DiffView.tsx:296-337](file://app/components/workbench/DiffView.tsx#L296-L337)
- [DiffView.tsx:420-550](file://app/components/workbench/DiffView.tsx#L420-L550)

**Section sources**
- [DiffView.tsx:420-550](file://app/components/workbench/DiffView.tsx#L420-L550)
- [diff-model.ts:1-211](file://app/components/workbench/diff-model.ts#L1-L211)

### Debug Logger: Console Output and Session Telemetry
- Captures console logs, errors, network requests, user actions, and terminal output.
- Debounces terminal logs to avoid spam.
- Generates a summary and full JSON payload for download.

```mermaid
classDiagram
class DebugLogger {
-_logs
-_errors
-_networkRequests
-_userActions
-_terminalLogs
+enableDebugMode()
+disableDebugMode()
+startCapture()
+stopCapture()
+captureTerminalLog(entry)
+generateDebugLog()
}
```

**Diagram sources**
- [debugLogger.ts:53-200](file://app/utils/debugLogger.ts#L53-L200)
- [debugLogger.ts:483-517](file://app/utils/debugLogger.ts#L483-L517)
- [debugLogger.ts:519-563](file://app/utils/debugLogger.ts#L519-L563)

**Section sources**
- [debugLogger.ts:53-200](file://app/utils/debugLogger.ts#L53-L200)
- [debugLogger.ts:483-517](file://app/utils/debugLogger.ts#L483-L517)
- [debugLogger.ts:519-563](file://app/utils/debugLogger.ts#L519-L563)

## Dependency Analysis
- Workbench.lazy loads DiffView and Preview to reduce initial bundle size.
- DiffView depends on diff-model for processing and utils/diff for unified diff generation.
- Inspector and InspectorPanel depend on usePreviewInspector for cross-frame communication and edit state.
- DebugLogger is independent but integrates with the logger module and circular buffers for bounded memory usage.

```mermaid
graph LR
WB["Workbench.client.tsx"] --> DV["DiffView.tsx"]
DV --> DM["diff-model.ts"]
DV --> DU["diff.ts"]
WB --> PV["Preview.tsx"]
PV --> INS["Inspector.tsx"]
PV --> IPN["InspectorPanel.tsx"]
PV --> UPI["usePreviewInspector.ts"]
WB --> DL["debugLogger.ts"]
```

**Diagram sources**
- [Workbench.client.tsx:37-47](file://app/components/workbench/Workbench.client.tsx#L37-L47)
- [DiffView.tsx:1-16](file://app/components/workbench/DiffView.tsx#L1-L16)
- [diff-model.ts:1-12](file://app/components/workbench/diff-model.ts#L1-L12)
- [diff.ts:1-16](file://app/utils/diff.ts#L1-L16)
- [Preview.tsx:1-15](file://app/components/workbench/Preview.tsx#L1-L15)
- [Inspector.tsx:1-8](file://app/components/workbench/Inspector.tsx#L1-L8)
- [InspectorPanel.tsx:1-3](file://app/components/workbench/InspectorPanel.tsx#L1-L3)
- [usePreviewInspector.ts:1-4](file://app/components/workbench/usePreviewInspector.ts#L1-L4)
- [debugLogger.ts:1-13](file://app/utils/debugLogger.ts#L1-L13)

**Section sources**
- [Workbench.client.tsx:37-47](file://app/components/workbench/Workbench.client.tsx#L37-L47)
- [DiffView.tsx:1-16](file://app/components/workbench/DiffView.tsx#L1-L16)
- [diff-model.ts:1-12](file://app/components/workbench/diff-model.ts#L1-L12)
- [diff.ts:1-16](file://app/utils/diff.ts#L1-L16)
- [Preview.tsx:1-15](file://app/components/workbench/Preview.tsx#L1-L15)
- [Inspector.tsx:1-8](file://app/components/workbench/Inspector.tsx#L1-L8)
- [InspectorPanel.tsx:1-3](file://app/components/workbench/InspectorPanel.tsx#L1-L3)
- [usePreviewInspector.ts:1-4](file://app/components/workbench/usePreviewInspector.ts#L1-L4)
- [debugLogger.ts:1-13](file://app/utils/debugLogger.ts#L1-L13)

## Performance Considerations
- Inspector performance with large objects:
  - Avoid serializing massive DOM trees; rely on computed styles and limited attributes already captured.
  - Keep inspector mode off when not inspecting to prevent continuous event handling and message overhead.
  - Use debounce/throttle if you log heavy object graphs; the debug logger already debounces terminal logs.
- Diff calculation efficiency:
  - Binary files are short-circuited early to avoid expensive processing.
  - Identical content returns quickly without building blocks.
  - Character-level changes are computed only for differing lines; keep language list minimal to speed up Shiki initialization.
- Memory usage during debugging sessions:
  - Circular buffers cap stored entries; adjust maxEntries to balance detail vs memory.
  - Limit retained versions and change logs in file history to prevent unbounded growth.
  - Reuse a single Shiki highlighter instance to avoid repeated allocations.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- Inspector does not activate:
  - Ensure the iframe posts "INSPECTOR_READY" and the host sends "INSPECTOR_ACTIVATE".
  - Verify cross-origin messaging permissions and that the iframe load event triggers activation.
- Styles do not persist:
  - Edits are applied inline; ensure original values are tracked and reset on deselect.
  - For complex cascades, prefer applying direct edits through the provided workflow.
- Diff view shows no changes:
  - Confirm normalization of line endings and trimming before comparison.
  - Check that significant changes exist beyond whitespace-only differences.
- Console logs missing:
  - Enable debug mode explicitly; the logger starts disabled for performance.
  - Ensure terminal logs are flushed; debouncing may delay persistence.

**Section sources**
- [Preview.tsx:637-680](file://app/components/workbench/Preview.tsx#L637-L680)
- [inspector-script.js:369-438](file://public/inspector-script.js#L369-L438)
- [DiffView.tsx:420-550](file://app/components/workbench/DiffView.tsx#L420-L550)
- [debugLogger.ts:195-210](file://app/utils/debugLogger.ts#L195-L210)
- [debugLogger.ts:483-517](file://app/utils/debugLogger.ts#L483-L517)

## Conclusion
The workbench’s debugging and inspection tools provide a cohesive experience for runtime inspection, visual editing, and diff-based change tracking. By leveraging efficient diff algorithms, a shared highlighter, and a bounded debug logger, the system balances usability with performance. Follow the extension patterns described here to add custom inspectors, enhance diff rendering, and integrate robust debugging workflows while maintaining responsiveness and memory efficiency.