# Code Editor & Syntax Highlighting

<cite>
**Referenced Files in This Document**
- [CodeMirrorEditor.tsx](file://app/components/editor/codemirror/CodeMirrorEditor.tsx)
- [languages.ts](file://app/components/editor/codemirror/languages.ts)
- [cm-theme.ts](file://app/components/editor/codemirror/cm-theme.ts)
- [editor.ts](file://app/lib/stores/editor.ts)
- [EditorPanel.tsx](file://app/components/workbench/EditorPanel.tsx)
- [syntax-highlighter-client.ts](file://app/utils/syntax-highlighter-client.ts)
- [syntax-highlighter.worker.ts](file://app/workers/syntax-highlighter.worker.ts)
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
This document explains the CodeMirror-based code editor system, including the editor panel implementation, syntax highlighting configuration, language support, theme customization, and autocomplete features. It also details the editor store management, document lifecycle, content synchronization, scroll position handling, and provides guidance for adding languages, customizing themes, implementing extensions, and optimizing performance.

## Project Structure
The editor is implemented as a React component that wraps a CodeMirror instance. Language support is dynamically loaded via CodeMirror’s LanguageDescription API. Themes are applied through a compartment-based approach to allow runtime switching. The editor state is managed by a dedicated store that tracks documents, selection, and scroll positions. A separate worker-based syntax highlighter offloads heavy work from the main thread.

```mermaid
graph TB
subgraph "UI Layer"
EP["EditorPanel.tsx"]
CME["CodeMirrorEditor.tsx"]
end
subgraph "State Layer"
ES["editor.ts (EditorStore)"]
end
subgraph "Editor Engine"
CM["@codemirror/*"]
LANG["languages.ts"]
THEME["cm-theme.ts"]
end
subgraph "Highlighting"
SHC["syntax-highlighter-client.ts"]
SHW["syntax-highlighter.worker.ts"]
end
EP --> CME
CME --> CM
CME --> LANG
CME --> THEME
EP --> ES
ES --> CME
SHC --> SHW
```

**Diagram sources**
- [EditorPanel.tsx:27-175](file://app/components/workbench/EditorPanel.tsx#L27-L175)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)
- [syntax-highlighter-client.ts:1-196](file://app/utils/syntax-highlighter-client.ts#L1-L196)
- [syntax-highlighter.worker.ts:1-168](file://app/workers/syntax-highlighter.worker.ts#L1-L168)

**Section sources**
- [EditorPanel.tsx:27-175](file://app/components/workbench/EditorPanel.tsx#L27-L175)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)
- [syntax-highlighter-client.ts:1-196](file://app/utils/syntax-highlighter-client.ts#L1-L196)
- [syntax-highlighter.worker.ts:1-168](file://app/workers/syntax-highlighter.worker.ts#L1-L168)

## Core Components
- CodeMirrorEditor: React wrapper around CodeMirror with document lifecycle, theme switching, language compartments, autocomplete, tooltips, keymaps, and scroll handling.
- EditorStore: Manages documents map, selected file, current document computation, scroll position updates, and file content updates with lock awareness.
- languages.ts: Declares supported languages and resolves them lazily based on file extension.
- cm-theme.ts: Provides theme creation, dark/light mode selection, and CSS variables for editor UI elements.
- EditorPanel: Wires the editor into the workbench, passing props like theme, editable flag, settings, and callbacks.
- Syntax Highlighter Client + Worker: Offloads Shiki-based highlighting to a Web Worker with caching and fallbacks.

**Section sources**
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)
- [EditorPanel.tsx:27-175](file://app/components/workbench/EditorPanel.tsx#L27-L175)
- [syntax-highlighter-client.ts:1-196](file://app/utils/syntax-highlighter-client.ts#L1-L196)
- [syntax-highlighter.worker.ts:1-168](file://app/workers/syntax-highlighter.worker.ts#L1-L168)

## Architecture Overview
The editor integrates three layers:
- UI layer: EditorPanel renders the CodeMirrorEditor and binds events.
- State layer: EditorStore holds documents and computed currentDocument; it reacts to changes and persists scroll positions.
- Engine layer: CodeMirror handles editing, while languages and themes are applied via compartments. A separate worker performs syntax highlighting for non-edit contexts.

```mermaid
sequenceDiagram
participant User as "User"
participant Panel as "EditorPanel"
participant Store as "EditorStore"
participant Editor as "CodeMirrorEditor"
participant CM as "CodeMirror View"
participant Lang as "languages.ts"
participant Theme as "cm-theme.ts"
User->>Panel : Select file / type
Panel->>Store : setSelectedFile(filePath)
Store-->>Panel : currentDocument
Panel->>Editor : doc={value, filePath, scroll}
Editor->>CM : setState(newEditorState(...))
Editor->>Lang : getLanguage(filePath)
Lang-->>Editor : languageSupport
Editor->>Theme : reconfigureTheme(theme)
CM-->>Editor : onUpdate(selection,content)
Editor->>Store : updateFile(filePath, content)
Store-->>Panel : currentDocument updated
Panel->>Editor : doc updated (debounced)
```

**Diagram sources**
- [EditorPanel.tsx:27-175](file://app/components/workbench/EditorPanel.tsx#L27-L175)
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)

## Detailed Component Analysis

### CodeMirrorEditor
Responsibilities:
- Create and manage an EditorView instance.
- Maintain a Map of EditorState per filePath to avoid recreating states.
- Apply theme and language via Compartment reconfiguration.
- Handle debounced onChange and onScroll callbacks.
- Manage read-only state and tooltip feedback when locked.
- Preserve and restore scroll positions (line/column or top/left).

Key behaviors:
- Debounced change handler emits {selection, content}.
- Scroll effects handle both line-based and pixel-based positioning.
- Language resolution is async; once resolved, the language compartment is reconfigured.
- Theme reconfiguration uses a dedicated compartment to switch light/dark without full rebuild.
- Read-only enforcement uses a StateField and StateEffect, showing a contextual tooltip.

```mermaid
flowchart TD
Start(["Mount"]) --> InitView["Create EditorView"]
InitView --> SetState["setState(newEditorState)"]
SetState --> ApplyTheme["Apply theme compartment"]
ApplyTheme --> ResolveLang["Resolve language by filePath"]
ResolveLang --> |Found| ReconfigLang["Reconfigure language compartment"]
ResolveLang --> |Not Found| NoLang["No language support"]
ReconfigLang --> SyncDoc["Sync doc content if changed"]
SyncDoc --> RestoreScroll["Restore scroll position"]
RestoreScroll --> End(["Ready"])
NoLang --> End
```

**Diagram sources**
- [CodeMirrorEditor.tsx:125-320](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L125-L320)
- [CodeMirrorEditor.tsx:326-418](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L326-L418)
- [CodeMirrorEditor.tsx:433-521](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L433-L521)

**Section sources**
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)

### EditorStore
Responsibilities:
- Track selected file and compute currentDocument from documents map.
- Reconcile documents when files change, preserving draft values and scroll positions.
- Update file content and prevent updates for locked files.
- Persist scroll positions per file path.

Lifecycle highlights:
- setDocuments compares previous vs next files and keeps existing document objects when unchanged.
- updateFile checks lock status before updating content.
- updateScrollPosition writes scroll coordinates back into the documents map.

```mermaid
classDiagram
class EditorStore {
-filesStore
-previousFiles
+selectedFile
+documents
+currentDocument
+setDocuments(files)
+setSelectedFile(filePath)
+updateScrollPosition(filePath, position)
+updateFile(filePath, newContent)
}
```

**Diagram sources**
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)

**Section sources**
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)

### EditorPanel
Responsibilities:
- Provide editor settings and bind callbacks for change, scroll, save, and reset.
- Compute active file segments and unsaved indicator.
- Pass theme, editable flag, autoFocus behavior, and document to CodeMirrorEditor.

Integration points:
- Uses theme store to pass theme.
- Disables editing during streaming.
- Wraps CodeMirrorEditor inside a resizable panel.

**Section sources**
- [EditorPanel.tsx:27-175](file://app/components/workbench/EditorPanel.tsx#L27-L175)

### Languages
Responsibilities:
- Declare supported languages with lazy loading via LanguageDescription.
- Match filename to language description and load asynchronously.

Adding a new language:
- Add a new LanguageDescription entry with name, extensions, and async load function returning the language support.
- Ensure the import path matches the installed @codemirror/lang-* package.

**Section sources**
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)

### Themes
Responsibilities:
- Provide getTheme and reconfigureTheme functions.
- Use a compartment to switch between light and dark themes.
- Define editor-specific CSS variables for colors, fonts, and panels.

Customizing themes:
- Extend CSS variables in getEditorTheme to adjust appearance.
- Switch themes by changing the Theme value passed to CodeMirrorEditor; reconfigureTheme will swap the theme compartment.

**Section sources**
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)

### Syntax Highlighting (Client + Worker)
Responsibilities:
- Client manages worker lifecycle, request queue, timeouts, and cache.
- Worker initializes Shiki highlighter with default languages/themes and processes requests off the main thread.
- Fallback rendering escapes HTML to prevent XSS.

Usage patterns:
- Call highlightCode(code, language, theme) to get highlighted HTML.
- Use clearCache and dispose to manage memory.

```mermaid
sequenceDiagram
participant App as "App"
participant Client as "SyntaxHighlighterClient"
participant Worker as "Worker"
participant Shiki as "Shiki"
App->>Client : highlight(code, lang, theme)
Client->>Client : check cache
alt Cache hit
Client-->>App : cached HTML
else Cache miss
Client->>Worker : postMessage({id, code, lang, theme})
Worker->>Shiki : createHighlighter/loadLanguage/loadTheme
Shiki-->>Worker : HTML
Worker-->>Client : postMessage({id, html})
Client->>Client : cache result
Client-->>App : HTML
end
```

**Diagram sources**
- [syntax-highlighter-client.ts:1-196](file://app/utils/syntax-highlighter-client.ts#L1-L196)
- [syntax-highlighter.worker.ts:1-168](file://app/workers/syntax-highlighter.worker.ts#L1-L168)

**Section sources**
- [syntax-highlighter-client.ts:1-196](file://app/utils/syntax-highlighter-client.ts#L1-L196)
- [syntax-highlighter.worker.ts:1-168](file://app/workers/syntax-highlighter.worker.ts#L1-L168)

## Dependency Analysis
- CodeMirrorEditor depends on:
  - @codemirror/* packages for core editor functionality.
  - languages.ts for dynamic language support.
  - cm-theme.ts for theme application.
  - EditorStore indirectly via EditorPanel for document state.
- EditorPanel depends on:
  - CodeMirrorEditor for rendering.
  - EditorStore for currentDocument and unsaved state.
- Syntax highlighting client depends on:
  - Web Worker for off-main-thread processing.
  - Shiki for tokenization and HTML generation.

```mermaid
graph LR
EP["EditorPanel.tsx"] --> CME["CodeMirrorEditor.tsx"]
CME --> LANG["languages.ts"]
CME --> THEME["cm-theme.ts"]
EP --> ES["editor.ts"]
SHC["syntax-highlighter-client.ts"] --> SHW["syntax-highlighter.worker.ts"]
```

**Diagram sources**
- [EditorPanel.tsx:27-175](file://app/components/workbench/EditorPanel.tsx#L27-L175)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)
- [syntax-highlighter-client.ts:1-196](file://app/utils/syntax-highlighter-client.ts#L1-L196)
- [syntax-highlighter.worker.ts:1-168](file://app/workers/syntax-highlighter.worker.ts#L1-L168)

**Section sources**
- [EditorPanel.tsx:27-175](file://app/components/workbench/EditorPanel.tsx#L27-L175)
- [CodeMirrorEditor.tsx:1-563](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L1-L563)
- [editor.ts:1-140](file://app/lib/stores/editor.ts#L1-L140)
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)
- [syntax-highlighter-client.ts:1-196](file://app/utils/syntax-highlighter-client.ts#L1-L196)
- [syntax-highlighter.worker.ts:1-168](file://app/workers/syntax-highlighter.worker.ts#L1-L168)

## Performance Considerations
- Debounce editor updates:
  - Change callback is debounced to reduce store updates and re-renders.
  - Scroll callback is debounced to avoid excessive position updates.
- Compartment-based language/theme switching:
  - Avoids full view rebuilds when switching languages or themes.
- Lazy language loading:
  - Languages are imported only when needed, reducing initial bundle size.
- Worker-based highlighting:
  - Moves expensive Shiki operations off the main thread.
  - Includes timeout handling and fallback rendering.
- Cache management:
  - Client caches results up to a maximum size to balance memory and speed.
- Large files:
  - Prefer line/column scroll restoration over full reflows.
  - Avoid unnecessary content syncs; compare current doc string before dispatching changes.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Memory leaks with large files:
  - Ensure EditorView.destroy is called on unmount; the component already destroys the view in its cleanup effect.
  - Clear syntax highlighter cache and terminate worker when no longer needed using client.clearCache() and client.dispose().
- Syntax highlighting performance:
  - Use the worker-based highlighter for large blocks; rely on caching to avoid repeated work.
  - Limit concurrent requests; the client queues and times out long-running tasks.
- Editor responsiveness during streaming updates:
  - Debounce onChange and onScroll to minimize re-renders.
  - Keep editable=false during streaming to prevent conflicting edits.
  - Use line/column scroll restoration to avoid layout thrashing.
- Locked files:
  - Editor enforces read-only state and shows a tooltip explaining why editing is disabled.
  - Store prevents updates to locked files; verify lock status in files store.

**Section sources**
- [CodeMirrorEditor.tsx:234-238](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L234-L238)
- [CodeMirrorEditor.tsx:203-207](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L203-L207)
- [CodeMirrorEditor.tsx:339-345](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L339-L345)
- [editor.ts:115-121](file://app/lib/stores/editor.ts#L115-L121)
- [syntax-highlighter-client.ts:144-169](file://app/utils/syntax-highlighter-client.ts#L144-L169)

## Conclusion
The editor system combines a robust CodeMirror integration with efficient state management, dynamic language support, and theme switching. A worker-based syntax highlighter ensures smooth user experience even under heavy loads. By following the guidelines for adding languages, customizing themes, and optimizing performance, teams can extend and maintain the editor effectively.

[No sources needed since this section summarizes without analyzing specific files]

## Appendices

### Adding a New Programming Language
Steps:
- Open languages.ts and add a new LanguageDescription entry with name, extensions, and async load function.
- Ensure the corresponding @codemirror/lang-* package is installed.
- Verify getLanguage resolves the new extension correctly.

**Section sources**
- [languages.ts:1-113](file://app/components/editor/codemirror/languages.ts#L1-L113)

### Customizing Themes
Steps:
- Modify CSS variables in cm-theme.ts getEditorTheme to adjust colors, fonts, and panels.
- Switch themes by updating the Theme prop passed to CodeMirrorEditor; reconfigureTheme will apply the new theme compartment.

**Section sources**
- [cm-theme.ts:1-194](file://app/components/editor/codemirror/cm-theme.ts#L1-L194)

### Implementing Custom Extensions
Approach:
- Use CodeMirrorEditor’s extensions array to inject additional features.
- For environment masking or other context-aware behavior, use the env masking extension pattern shown in the component.

**Section sources**
- [CodeMirrorEditor.tsx:144-146](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L144-L146)
- [CodeMirrorEditor.tsx:283-289](file://app/components/editor/codemirror/CodeMirrorEditor.tsx#L283-L289)

### Optimizing Editor Performance
Recommendations:
- Keep debounce intervals tuned for your workload.
- Use line/column scroll restoration to avoid full reflows.
- Leverage worker-based highlighting and cache management.
- Avoid unnecessary content syncs by comparing current doc strings.

[No sources needed since this section provides general guidance]