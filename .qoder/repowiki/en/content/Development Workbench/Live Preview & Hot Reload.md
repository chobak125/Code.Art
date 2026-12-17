# Live Preview & Hot Reload

<cite>
**Referenced Files in This Document**
- [Preview.tsx](file://app/components/workbench/Preview.tsx)
- [preview-resize.tsx](file://app/components/workbench/preview-resize.tsx)
- [previews.ts](file://app/lib/stores/previews.ts)
- [webcontainer.preview.$id.tsx](file://app/routes/webcontainer.preview.$id.tsx)
- [runtime-gateway.mjs](file://server/runtime-gateway.mjs)
- [phase1-preview-origin-live.spec.ts](file://tests/integration/phase1-preview-origin-live.spec.ts)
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
This document explains the live preview and hot reload system, including how the preview window is implemented, iframe management, URL routing, automatic refresh mechanisms, the preview store, multiple preview support, resizing, error handling, authentication considerations, debugging strategies, and performance optimizations. It also addresses common issues such as CORS problems, memory leaks in iframes, and preview state persistence across tabs.

## Project Structure
The preview system spans UI components, a global store, a dedicated route for standalone previews, and server-side gateway logic that proxies and secures requests to upstream preview servers.

```mermaid
graph TB
subgraph "UI"
P["Preview.tsx"]
RZ["preview-resize.tsx"]
end
subgraph "Routing"
WPR["webcontainer.preview.$id.tsx"]
end
subgraph "State"
PS["previews.ts"]
end
subgraph "Server"
GW["runtime-gateway.mjs"]
end
P --> PS
P --> WPR
RZ --> P
WPR --> GW
PS --> GW
```

**Diagram sources**
- [Preview.tsx:61-136](file://app/components/workbench/Preview.tsx#L61-L136)
- [preview-resize.tsx:5-156](file://app/components/workbench/preview-resize.tsx#L5-L156)
- [webcontainer.preview.$id.tsx:17-98](file://app/routes/webcontainer.preview.$id.tsx#L17-L98)
- [previews.ts:20-331](file://app/lib/stores/previews.ts#L20-L331)
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)

**Section sources**
- [Preview.tsx:61-136](file://app/components/workbench/Preview.tsx#L61-L136)
- [preview-resize.tsx:5-156](file://app/components/workbench/preview-resize.tsx#L5-L156)
- [webcontainer.preview.$id.tsx:17-98](file://app/routes/webcontainer.preview.$id.tsx#L17-L98)
- [previews.ts:20-331](file://app/lib/stores/previews.ts#L20-L331)
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)

## Core Components
- Preview component: manages the main iframe, message bridge with inspector, device mode, fullscreen, and opening previews in new windows/tabs.
- Preview resize hook: provides pointer-based width resizing for device mode.
- Previews store: tracks available previews, broadcasts file changes, debounces refreshes, and syncs localStorage across tabs.
- Standalone preview route: renders an iframe for a specific preview ID and listens for cross-tab refresh messages.
- Server gateway: sets secure headers, sanitizes headers, injects base and inspector scripts, and routes preview traffic safely.

**Section sources**
- [Preview.tsx:61-136](file://app/components/workbench/Preview.tsx#L61-L136)
- [preview-resize.tsx:5-156](file://app/components/workbench/preview-resize.tsx#L5-L156)
- [previews.ts:20-331](file://app/lib/stores/previews.ts#L20-L331)
- [webcontainer.preview.$id.tsx:17-98](file://app/routes/webcontainer.preview.$id.tsx#L17-L98)
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)

## Architecture Overview
The preview architecture uses a combination of React components, BroadcastChannel for cross-tab coordination, and a server gateway that enforces security and resource isolation.

```mermaid
sequenceDiagram
participant Dev as "Developer Tab"
participant Store as "PreviewsStore"
participant UI as "Preview.tsx"
participant Route as "webcontainer.preview.$id.tsx"
participant Gateway as "runtime-gateway.mjs"
participant Upstream as "Upstream Preview Server"
Dev->>Store : File change / build complete
Store->>Store : broadcastFileChange(previewId)
Store-->>Route : BroadcastChannel "file-change"
Route->>Route : handleRefresh()
Route->>Gateway : Load iframe src (preview URL)
Gateway->>Upstream : Forward request with sanitized headers
Upstream-->>Gateway : HTML + resources
Gateway-->>Route : Inject <base>, inspector, COEP/CORP
Route-->>Dev : Iframe loads preview
Dev->>UI : Inspector events (click/edit)
UI->>Route : postMessage INSPECTOR_*
Route-->>UI : Message from iframe content
```

**Diagram sources**
- [previews.ts:37-52](file://app/lib/stores/previews.ts#L37-L52)
- [previews.ts:236-262](file://app/lib/stores/previews.ts#L236-L262)
- [webcontainer.preview.$id.tsx:23-82](file://app/routes/webcontainer.preview.$id.tsx#L23-L82)
- [runtime-gateway.mjs:460-499](file://server/runtime-gateway.mjs#L460-L499)
- [Preview.tsx:637-668](file://app/components/workbench/Preview.tsx#L637-L668)

## Detailed Component Analysis

### Preview Window Implementation and Iframe Management
- The Preview component holds a reference to the iframe, updates its URL when the active preview changes, and handles fullscreen toggling.
- It opens previews in new windows or tabs, optionally wrapping them in a device frame for mobile/tablet/laptop/desktop sizes.
- A message bridge enables inspector interactions between the host and the iframe content.

```mermaid
flowchart TD
Start(["Mount Preview"]) --> SetURL["Set iframe.src = activePreview.baseUrl"]
SetURL --> ListenMsg["Listen for 'message' events"]
ListenMsg --> HandleReady{"INSPECTOR_READY?"}
HandleReady --> |Yes| Activate["Send INSPECTOR_ACTIVATE"]
HandleReady --> |No| Wait["Wait for click"]
Wait --> Click{"INSPECTOR_CLICK?"}
Click --> |Yes| Select["Select element and track edits"]
Click --> |No| End(["Idle"])
```

**Diagram sources**
- [Preview.tsx:105-116](file://app/components/workbench/Preview.tsx#L105-L116)
- [Preview.tsx:637-668](file://app/components/workbench/Preview.tsx#L637-L668)

**Section sources**
- [Preview.tsx:105-116](file://app/components/workbench/Preview.tsx#L105-L116)
- [Preview.tsx:637-668](file://app/components/workbench/Preview.tsx#L637-L668)

### URL Routing and Standalone Preview Route
- The standalone route constructs a WebContainer preview URL from the preview ID and mounts an iframe.
- It uses BroadcastChannel to listen for refresh signals and performs a clean reload by temporarily clearing the iframe src before reassigning it.

```mermaid
sequenceDiagram
participant Route as "webcontainer.preview.$id.tsx"
participant BC as "BroadcastChannel"
participant IF as "iframe"
Route->>IF : set src to preview URL
Route->>BC : onmessage { type : 'refresh-preview'|'file-change', previewId }
BC-->>Route : event.data matches previewId
Route->>IF : clear src then set src again (clean reload)
```

**Diagram sources**
- [webcontainer.preview.$id.tsx:23-82](file://app/routes/webcontainer.preview.$id.tsx#L23-L82)

**Section sources**
- [webcontainer.preview.$id.tsx:23-82](file://app/routes/webcontainer.preview.$id.tsx#L23-L82)

### Automatic Refresh Mechanisms and Hot Reload
- The PreviewsStore listens for server-ready and port events, maintains a Map of available previews, and broadcasts file-change messages to other tabs.
- It debounces refreshes per preview using timeouts and marks previews as not ready briefly to signal loading states.
- The standalone route responds to these messages by performing a clean reload.

```mermaid
flowchart TD
Change["File change detected"] --> Broadcast["broadcastFileChange(previewId)"]
Broadcast --> OtherTabs["Other tabs receive 'file-change'"]
OtherTabs --> Debounce["Debounce refresh per previewId"]
Debounce --> CleanReload["Clear iframe src then set src again"]
CleanReload --> Ready["Mark preview ready after animation frame"]
```

**Diagram sources**
- [previews.ts:37-52](file://app/lib/stores/previews.ts#L37-L52)
- [previews.ts:236-292](file://app/lib/stores/previews.ts#L236-L292)
- [webcontainer.preview.$id.tsx:23-82](file://app/routes/webcontainer.preview.$id.tsx#L23-L82)

**Section sources**
- [previews.ts:37-52](file://app/lib/stores/previews.ts#L37-L52)
- [previews.ts:236-292](file://app/lib/stores/previews.ts#L236-L292)
- [webcontainer.preview.$id.tsx:23-82](file://app/routes/webcontainer.preview.$id.tsx#L23-L82)

### Multiple Preview Support
- The store tracks multiple previews via port and baseUrl, supports Docker proxy URLs and WebContainer URLs, and exposes helpers to extract preview IDs.
- The Preview component selects the active preview based on the minimum port index when multiple previews are present.

```mermaid
classDiagram
class PreviewsStore {
+atom previews
+getPreviewId(url) string|null
+broadcastFileChange(previewId) void
+refreshPreview(previewId) void
+refreshAllPreviews() void
+reset() void
}
class PreviewComponent {
+activePreviewIndex number
+reloadPreview() void
+openInNewWindow(size) void
}
PreviewsStore --> PreviewComponent : "provides previews[]"
```

**Diagram sources**
- [previews.ts:20-331](file://app/lib/stores/previews.ts#L20-L331)
- [Preview.tsx:118-136](file://app/components/workbench/Preview.tsx#L118-L136)

**Section sources**
- [previews.ts:20-331](file://app/lib/stores/previews.ts#L20-L331)
- [Preview.tsx:118-136](file://app/components/workbench/Preview.tsx#L118-L136)

### Preview Resizing
- The resize hook implements pointer-based width resizing within device mode, clamping percentages and updating both percentage and pixel width synchronously.
- The Preview component integrates this behavior and ensures cleanup of listeners and pointer captures.

```mermaid
flowchart TD
StartResize["Pointer down on handle"] --> Capture["Capture pointer"]
Capture --> Move["Pointer move -> compute dxPercent"]
Move --> Clamp["Clamp width % between 10% and 90%"]
Clamp --> Update["Update width% and currentWidth"]
Update --> Apply["Apply style.width to container"]
Apply --> EndResize["Pointer up -> release capture"]
```

**Diagram sources**
- [preview-resize.tsx:18-156](file://app/components/workbench/preview-resize.tsx#L18-L156)
- [Preview.tsx:162-331](file://app/components/workbench/Preview.tsx#L162-L331)

**Section sources**
- [preview-resize.tsx:18-156](file://app/components/workbench/preview-resize.tsx#L18-L156)
- [Preview.tsx:162-331](file://app/components/workbench/Preview.tsx#L162-L331)

### Error Handling and Security Headers
- The server gateway sets Cross-Origin-Embedder-Policy and Cross-Origin-Resource-Policy headers, strips sensitive headers, removes X-Frame-Options/frame-ancestors, and injects a base tag and inspector script into HTML responses.
- Tests verify that hostile iframe access is blocked while legitimate rendering works.

```mermaid
flowchart TD
Req["Incoming preview request"] --> Sanitize["Sanitize headers"]
Sanitize --> Proxy["Forward to upstream"]
Proxy --> Resp["Response from upstream"]
Resp --> SetHeaders["Set COEP credentialless + CORP cross-origin"]
SetHeaders --> Strip["Strip X-Frame-Options/frame-ancestors"]
Strip --> Inject["Inject <base> and inspector-script.js"]
Inject --> Return["Return to client"]
```

**Diagram sources**
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)
- [runtime-gateway.mjs:460-499](file://server/runtime-gateway.mjs#L460-L499)
- [phase1-preview-origin-live.spec.ts:75-93](file://tests/integration/phase1-preview-origin-live.spec.ts#L75-L93)

**Section sources**
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)
- [runtime-gateway.mjs:460-499](file://server/runtime-gateway.mjs#L460-L499)
- [phase1-preview-origin-live.spec.ts:75-93](file://tests/integration/phase1-preview-origin-live.spec.ts#L75-L93)

## Dependency Analysis
- Preview.tsx depends on workbench store for previews list and uses inspector messaging.
- webcontainer.preview.$id.tsx depends on BroadcastChannel and constructs preview URLs.
- previews.ts depends on nanostores atom and WebContainer events; it orchestrates cross-tab refresh and storage sync.
- runtime-gateway.mjs intercepts preview requests, applies security headers, and forwards to upstream servers.

```mermaid
graph LR
Preview["Preview.tsx"] --> Workbench["workbench store"]
Preview --> Inspect["Inspector messaging"]
Route["webcontainer.preview.$id.tsx"] --> BC["BroadcastChannel"]
Route --> GW["runtime-gateway.mjs"]
Store["previews.ts"] --> BC
Store --> Events["WebContainer events"]
GW --> Upstream["Upstream preview server"]
```

**Diagram sources**
- [Preview.tsx:61-136](file://app/components/workbench/Preview.tsx#L61-L136)
- [webcontainer.preview.$id.tsx:17-98](file://app/routes/webcontainer.preview.$id.tsx#L17-L98)
- [previews.ts:20-331](file://app/lib/stores/previews.ts#L20-L331)
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)

**Section sources**
- [Preview.tsx:61-136](file://app/components/workbench/Preview.tsx#L61-L136)
- [webcontainer.preview.$id.tsx:17-98](file://app/routes/webcontainer.preview.$id.tsx#L17-L98)
- [previews.ts:20-331](file://app/lib/stores/previews.ts#L20-L331)
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)

## Performance Considerations
- Debounced refresh: The store uses per-preview timeouts to avoid excessive reloads during rapid file changes.
- Clean reload pattern: Clearing iframe src before reassignment reduces partial load artifacts and improves reliability.
- Pointer event efficiency: Resize handlers use passive listeners where appropriate and ensure cleanup to prevent leaks.
- Header injection overhead: The gateway injects minimal markup and only processes HTML responses, minimizing overhead.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide

### Configuring Preview URLs
- Use the standalone route to open a preview in a new tab/window by constructing the URL with the preview ID.
- For Docker proxy scenarios, ensure the URL includes the workspace ID and container port path segment.

**Section sources**
- [webcontainer.preview.$id.tsx:66-73](file://app/routes/webcontainer.preview.$id.tsx#L66-L73)
- [previews.ts:211-222](file://app/lib/stores/previews.ts#L211-L222)

### Handling Authentication in Previews
- The gateway strips cookies and authorization headers from forwarded requests to prevent leaking credentials into previews.
- If your preview requires authenticated sessions, implement token-based auth inside the preview app and pass tokens via query parameters or postMessage from the host.

**Section sources**
- [runtime-gateway.mjs:138-153](file://server/runtime-gateway.mjs#L138-L153)

### Debugging Preview Issues
- Open the standalone preview route to isolate the iframe and inspect network requests.
- Verify COEP and CORP headers are present; missing headers can cause cross-origin isolation failures.
- Check that the inspector script is injected and that the base href points to the correct preview prefix.

**Section sources**
- [runtime-gateway.mjs:460-499](file://server/runtime-gateway.mjs#L460-L499)
- [phase1-preview-origin-live.spec.ts:136-161](file://tests/unit/runtime-gateway.test.ts#L136-L161)

### Optimizing Reload Performance
- Reduce file change noise by batching writes at the application level.
- Keep the debounce delay tuned to your project’s rebuild time; the store defaults to a short delay to balance responsiveness and stability.
- Avoid heavy operations in iframe onLoad; prefer lazy initialization inside the preview app.

**Section sources**
- [previews.ts:264-292](file://app/lib/stores/previews.ts#L264-L292)

### Common Issues

#### CORS Problems
- Ensure the gateway sets Cross-Origin-Embedder-Policy: credentialless and Cross-Origin-Resource-Policy: cross-origin.
- Confirm that upstream responses do not include restrictive X-Frame-Options or frame-ancestors directives that block embedding.

**Section sources**
- [runtime-gateway.mjs:68-153](file://server/runtime-gateway.mjs#L68-L153)
- [runtime-gateway.mjs:460-499](file://server/runtime-gateway.mjs#L460-L499)

#### Memory Leaks in Iframes
- Always clear iframe src before reassigning to trigger a clean unload.
- Remove all event listeners and release pointer captures in resize handlers.
- Close BroadcastChannel instances on component unmount.

**Section sources**
- [webcontainer.preview.$id.tsx:23-82](file://app/routes/webcontainer.preview.$id.tsx#L23-L82)
- [preview-resize.tsx:112-128](file://app/components/workbench/preview-resize.tsx#L112-L128)
- [Preview.tsx:146-156](file://app/components/workbench/Preview.tsx#L146-L156)

#### Preview State Persistence
- The store overrides localStorage.setItem to broadcast changes across tabs and triggers a refresh after syncing.
- Be cautious with large storage payloads; consider limiting keys synced to essential state.

**Section sources**
- [previews.ts:65-76](file://app/lib/stores/previews.ts#L65-L76)
- [previews.ts:114-167](file://app/lib/stores/previews.ts#L114-L167)

## Conclusion
The live preview and hot reload system combines a robust React UI layer, a cross-tab store, a dedicated preview route, and a secure server gateway. It supports multiple previews, responsive resizing, and safe cross-origin embedding. By following the configuration, authentication, debugging, and optimization guidelines—and addressing common pitfalls like CORS, memory leaks, and state persistence—you can maintain a fast, reliable, and secure preview experience.