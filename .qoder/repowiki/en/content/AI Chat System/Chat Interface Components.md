# Chat Interface Components

<cite>
**Referenced Files in This Document**
- [BaseChat.tsx](file://app/components/chat/BaseChat.tsx)
- [ChatBox.tsx](file://app/components/chat/ChatBox.tsx)
- [Messages.client.tsx](file://app/components/chat/Messages.client.tsx)
- [UserMessage.tsx](file://app/components/chat/UserMessage.tsx)
- [AssistantMessage.tsx](file://app/components/chat/AssistantMessage.tsx)
- [Markdown.tsx](file://app/components/chat/Markdown.tsx)
- [CodeBlock.tsx](file://app/components/chat/CodeBlock.tsx)
- [Artifact.tsx](file://app/components/chat/Artifact.tsx)
- [ToolInvocations.tsx](file://app/components/chat/ToolInvocations.tsx)
- [Thinking.tsx](file://app/components/chat/Thinking.tsx)
- [PlanArtifactCard.tsx](file://app/components/chat/PlanArtifactCard.tsx)
- [message-attachments.ts](file://app/components/chat/message-attachments.ts)
- [toolActivity.ts](file://app/components/chat/toolActivity.ts)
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
This document explains the chat interface components with a focus on BaseChat, ChatBox message handling, and the message rendering system. It covers UserMessage and AssistantMessage props, styling, interaction patterns, Markdown rendering, code blocks, attachments, tool calls, plan research integration, message state management, loading indicators, error states, responsive design, customization points, and integration hooks for extending the UI.

## Project Structure
The chat UI is composed of a top-level container (BaseChat), an input area (ChatBox), a message list renderer (Messages), and specialized message bubbles (UserMessage, AssistantMessage). Rendering is powered by a custom Markdown component that integrates code highlighting, artifacts, quick actions, streaming optimizations, and plan research views. Tooling and execution are surfaced through Artifact and ToolInvocations. Plan research is coordinated through PlanArtifactCard and its active-plan store.

```mermaid
graph TB
Base["BaseChat"] --> Box["ChatBox"]
Base --> Msg["Messages"]
Msg --> UMsg["UserMessage"]
Msg --> AMsg["AssistantMessage"]
AMsg --> MD["Markdown"]
MD --> CB["CodeBlock"]
MD --> Art["Artifact"]
AMsg --> TI["ToolInvocations"]
TI --> TA["toolActivity"]
Base --> Think["Thinking"]
Base --> PlanHost["ActivePlanHost"]
Base --> PlanView["PlanWorkbenchView"]
PlanView --> PlanStore["activePlanStore"]
Box --> Attach["message-attachments"]
```

**Diagram sources**
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)
- [ChatBox.tsx:92-620](file://app/components/chat/ChatBox.tsx#L92-L620)
- [Messages.client.tsx:51-208](file://app/components/chat/Messages.client.tsx#L51-L208)
- [UserMessage.tsx:45-227](file://app/components/chat/UserMessage.tsx#L45-L227)
- [AssistantMessage.tsx:98-377](file://app/components/chat/AssistantMessage.tsx#L98-L377)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [CodeBlock.tsx:39-155](file://app/components/chat/CodeBlock.tsx#L39-L155)
- [Artifact.tsx:19-168](file://app/components/chat/Artifact.tsx#L19-L168)
- [ToolInvocations.tsx:105-225](file://app/components/chat/ToolInvocations.tsx#L105-L225)
- [toolActivity.ts:19-73](file://app/components/chat/toolActivity.ts#L19-L73)
- [Thinking.tsx:3-76](file://app/components/chat/Thinking.tsx#L3-L76)
- [PlanArtifactCard.tsx:140-250](file://app/components/chat/PlanArtifactCard.tsx#L140-L250)
- [message-attachments.ts:3-59](file://app/components/chat/message-attachments.ts#L3-L59)

**Section sources**
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)
- [ChatBox.tsx:92-620](file://app/components/chat/ChatBox.tsx#L92-L620)
- [Messages.client.tsx:51-208](file://app/components/chat/Messages.client.tsx#L51-L208)
- [PlanArtifactCard.tsx:140-250](file://app/components/chat/PlanArtifactCard.tsx#L140-L250)

## Core Components
- BaseChat orchestrates layout, model/provider selection, alerts, suggestions, workbench visibility, speech recognition, file upload/paste, and delegates to ChatBox and Messages. It now also mounts the workbench when an active plan exists and uses a catalog-aware model loader that tolerates rate-limited or unauthorized responses.
- ChatBox renders the prompt textarea, attachment previews, send button, model settings, connectors, MCP tools, design dialog, speech button, and mode selector.
- Messages iterates over messages, computes run status, and renders UserMessage or AssistantMessage. It also shows a thinking indicator when appropriate.
- UserMessage displays user text, images, edit controls, and metadata like revision and branch.
- AssistantMessage renders reasoning, usage/cost, conversation actions, tool invocations, and Markdown content.
- Markdown provides optimized streaming rendering, code blocks, artifacts, thought boxes, and quick action buttons.
- CodeBlock handles syntax highlighting, copy-to-clipboard, and streaming fallback.
- Artifact shows project setup and action lists.
- ToolInvocations visualizes tool calls/results, approval flows, errors, and agent plans.
- Thinking exposes thinking detection and UI.
- PlanArtifactCard exposes ActivePlanHost and PlanWorkbenchView, including per-section comments, deterministic merge preview, acceptance, server-side revision history browsing, and restore.
- message-attachments converts files and images into message parts.
- toolActivity normalizes display state and errors for tool results.

**Section sources**
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)
- [ChatBox.tsx:92-620](file://app/components/chat/ChatBox.tsx#L92-L620)
- [Messages.client.tsx:51-208](file://app/components/chat/Messages.client.tsx#L51-L208)
- [UserMessage.tsx:45-227](file://app/components/chat/UserMessage.tsx#L45-L227)
- [AssistantMessage.tsx:98-377](file://app/components/chat/AssistantMessage.tsx#L98-L377)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [CodeBlock.tsx:39-155](file://app/components/chat/CodeBlock.tsx#L39-L155)
- [Artifact.tsx:19-168](file://app/components/chat/Artifact.tsx#L19-L168)
- [ToolInvocations.tsx:105-225](file://app/components/chat/ToolInvocations.tsx#L105-L225)
- [Thinking.tsx:3-76](file://app/components/chat/Thinking.tsx#L3-L76)
- [PlanArtifactCard.tsx:140-250](file://app/components/chat/PlanArtifactCard.tsx#L140-L250)
- [message-attachments.ts:3-59](file://app/components/chat/message-attachments.ts#L3-L59)
- [toolActivity.ts:19-73](file://app/components/chat/toolActivity.ts#L19-L73)

## Architecture Overview
BaseChat composes the chat surface, manages global state such as provider/model, alerts, suggestions, and workbench toggles. It passes messages and callbacks down to Messages, which renders each bubble. ChatBox encapsulates all input-related interactions and options. AssistantMessage and UserMessage render their respective content using Markdown and specialized subcomponents. The active plan is surfaced through ActivePlanHost and can be opened in the main workbench via PlanWorkbenchView; BaseChat ensures the workbench mounts when a plan is active even if no other workbench content exists.

```mermaid
sequenceDiagram
participant User as "User"
participant Box as "ChatBox"
participant Base as "BaseChat"
participant Msg as "Messages"
participant A as "AssistantMessage"
participant M as "Markdown"
participant T as "ToolInvocations"
participant Plan as "PlanArtifactCard"
User->>Box : Type / paste / attach
Box->>Base : handleSendMessage(event, text)
Base->>Msg : append(message)
Msg->>A : render assistant bubble
A->>M : render markdown + code
A->>T : render tool calls/results
M-->>A : rendered content
T-->>A : tool UI
Plan->>Base : activePlanStore updates
Base->>Base : shouldLoadWorkbench includes activePlan
Base->>Plan : mount ActivePlanHost / PlanWorkbenchView
```

**Diagram sources**
- [ChatBox.tsx:331-389](file://app/components/chat/ChatBox.tsx#L331-L389)
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)
- [Messages.client.tsx:118-208](file://app/components/chat/Messages.client.tsx#L118-L208)
- [AssistantMessage.tsx:98-377](file://app/components/chat/AssistantMessage.tsx#L98-L377)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [ToolInvocations.tsx:105-225](file://app/components/chat/ToolInvocations.tsx#L105-L225)
- [PlanArtifactCard.tsx:140-250](file://app/components/chat/PlanArtifactCard.tsx#L140-L250)

## Detailed Component Analysis

### BaseChat
BaseChat is the root container for the chat UI. Responsibilities include:
- Layout and responsive behavior, sidebar toggle, and scroll-to-bottom behavior.
- Model and provider selection, API key management, and dynamic model fetching.
- Alerts (deploy, LLM error, project database), suggestion chips, progress compilation, and tool approval tray.
- File upload and paste handling for images; speech recognition integration.
- Workbench lazy loading and conditional visibility based on chat state and content.
- Delegation of message rendering to Messages and input handling to ChatBox.
- Plan research integration: it imports `activePlanStore`, treats an open plan as workbench content, and ensures the workbench mounts when a plan is active.

Key props include messages, archivedMessages, sendMessage, handleInputChange, handleStop, provider/model state, alerts, progress annotations, chatMode, agentMode, addToolOutput, and conversation actions (edit, regenerate, retry, continue, branch).

Styling uses utility classes and SCSS modules for consistent theming. Responsive layout adapts between stacked and side-by-side modes.

Model loading was updated to use a catalog reader that returns `null` for rate-limited or unauthorized responses. When the catalog is unavailable, existing models are preserved instead of clearing the selector. Provider-specific model refreshes also guard against undefined lists before updating state.

**Updated** Integrated active plan awareness into workbench mounting logic and hardened model catalog loading to avoid empty selectors during transient failures.

**Section sources**
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)

### ChatBox
ChatBox renders the prompt input area and surrounding controls:
- Textarea with drag-and-drop, paste handling, Enter to send, and Stop during streaming/enhancement.
- Attachment menu, connector toggles, MCP tools, design color scheme dialog, speech recognition button, and mode selector dropdown.
- File preview and terminal context attachments.
- Send button visibility logic based on input, streaming, enhancement, attachments, and terminal context.
- Collapsible model settings panel showing provider, model list, and API key manager.

It receives props for provider/model state, uploaded files, image data, handlers, and UI flags.

**Section sources**
- [ChatBox.tsx:47-90](file://app/components/chat/ChatBox.tsx#L47-L90)
- [ChatBox.tsx:92-620](file://app/components/chat/ChatBox.tsx#L92-L620)

### Messages
Messages is responsible for:
- Combining archived and live messages into a transcript.
- Parsing assistant content via EnhancedStreamingMessageParser to extract artifacts/actions without leaking raw tags.
- Computing run status from runStatusStore and getMessageRunInfo.
- Rendering UserMessage or AssistantMessage per role.
- Handling rewind, fork/branch, and conversation actions.
- Showing ThinkingIndicator when pending activity or model thinking is detected.

It defines DisplayMessage type and passes append, chatMode, model, provider, and addToolResult to AssistantMessage.

**Section sources**
- [Messages.client.tsx:18-47](file://app/components/chat/Messages.client.tsx#L18-L47)
- [Messages.client.tsx:51-208](file://app/components/chat/Messages.client.tsx#L51-L208)

### UserMessage
UserMessage renders user messages with:
- Support for both legacy `content` and v5+ `parts`.
- Image extraction and rendering from file parts.
- Editable draft mode with submit/cancel actions.
- Metadata display for run status, revision, rootRunId, and edited flag.
- Markdown rendering for text content.

Props include content, parts, messageId, onEdit, runStatus, revision, rootRunId, and edited.

Styling uses accent-themed bubbles aligned to the right. Images are constrained and styled with rounded corners.

**Section sources**
- [UserMessage.tsx:15-34](file://app/components/chat/UserMessage.tsx#L15-L34)
- [UserMessage.tsx:45-227](file://app/components/chat/UserMessage.tsx#L45-L227)

### AssistantMessage
AssistantMessage renders assistant responses with:
- Reasoning details via ThinkingDetails.
- Usage token counts and estimated cost display.
- Conversation actions: rewind, fork, regenerate, retry, continue.
- Tool invocations and results, including approval flow and error display.
- Markdown rendering for main content, with streaming support.

Props include content, annotations, messageId, onRewind, onFork, onRegenerate, onRetry, onContinue, runStatus, revision, rootRunId, append, chatMode, setChatMode, model, provider, parts, addToolResult, and isStreaming.

Styling includes collapsible context popover for chat summary and code context, and action buttons with tooltips.

**Section sources**
- [AssistantMessage.tsx:23-57](file://app/components/chat/AssistantMessage.tsx#L23-L57)
- [AssistantMessage.tsx:98-377](file://app/components/chat/AssistantMessage.tsx#L98-L377)

### Markdown
Markdown provides:
- Streaming optimization by splitting content into frozen blocks and a live tail block.
- Custom components for artifacts, selected elements, thought boxes, and quick action buttons.
- Code block integration with CodeBlock, including language detection and streaming fallback.
- Remark and rehype plugin configuration for limited markdown and HTML rendering.
- Quick action handling for implementing, appending messages, and opening links.

Props include children, html, limitedMarkdown, append, chatMode, setChatMode, model, provider, and isStreaming.

**Section sources**
- [Markdown.tsx:23-39](file://app/components/chat/Markdown.tsx#L23-L39)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)

### CodeBlock
CodeBlock handles:
- Syntax highlighting via highlightCode, with theme support.
- Streaming fallback that escapes HTML and defers full highlighting until streaming ends.
- Copy-to-clipboard functionality with visual feedback.
- Special languages (ansi, plaintext, plain, text, txt) rendering without highlighting.

Props include className, code, language, theme, disableCopy, and isStreaming.

**Section sources**
- [CodeBlock.tsx:24-37](file://app/components/chat/CodeBlock.tsx#L24-L37)
- [CodeBlock.tsx:39-155](file://app/components/chat/CodeBlock.tsx#L39-L155)

### Artifact
Artifact displays:
- Project setup status and description for bundled artifacts.
- Action list with running, pending, complete, aborted, and failed states.
- Click-to-open file in workbench and preview navigation.

Props include messageId and artifactId. It reads artifacts from workbench store and filters out project-db actions.

**Section sources**
- [Artifact.tsx:12-15](file://app/components/chat/Artifact.tsx#L12-L15)
- [Artifact.tsx:19-168](file://app/components/chat/Artifact.tsx#L19-L168)

### ToolInvocations
ToolInvocations renders:
- Tool call and result lists with status icons and labels.
- Approval flow for input-available tools unless full access is enabled.
- JSON input/output display with syntax highlighting.
- Agent plan details and exploration summaries.
- Error display normalization via toolActivity helpers.

Props include toolInvocations, toolCallAnnotations, addToolResult, and orderedParts.

**Section sources**
- [ToolInvocations.tsx:98-103](file://app/components/chat/ToolInvocations.tsx#L98-L103)
- [ToolInvocations.tsx:105-225](file://app/components/chat/ToolInvocations.tsx#L105-L225)
- [ToolInvocations.tsx:339-510](file://app/components/chat/ToolInvocations.tsx#L339-L510)
- [toolActivity.ts:19-73](file://app/components/chat/toolActivity.ts#L19-L73)

### Thinking
Thinking exposes:
- isModelThinking helper to determine if the last assistant message is still processing.
- ThinkingIndicator with accessible status role and animated ellipsis.
- ThinkingDetails collapsible section for reasoning summary.

**Section sources**
- [Thinking.tsx:3-35](file://app/components/chat/Thinking.tsx#L3-L35)
- [Thinking.tsx:37-76](file://app/components/chat/Thinking.tsx#L37-L76)

### PlanArtifactCard
PlanArtifactCard coordinates plan research within the chat UI:
- ActivePlanHost renders a compact banner with title, version, “Show plan” navigation, and approve-and-build action.
- PlanWorkbenchView renders the full plan inside the left workbench pane with crisp Markdown typography, inline editing, per-section comment-driven revision, deterministic merge preview, acceptance, and browsable server-side revision history.
- Per-section affordances allow selecting text inside a section, submitting a focused comment, viewing a merged preview, accepting the new section, and restoring previous revisions.
- State includes draft markdown, editing mode, saving/approval errors, comment target, revision preview, revision error, history list, and current viewing revision.
- Workspace ID is derived from the active plan’s chat key, and model selection cookies are passed to server endpoints.
- Revision statuses are labeled for draft, approved, and superseded entries.

Props and stores:
- Uses `activePlanStore` for current plan state.
- Exports `persistActivePlan`, `persistActivePlanRevision`, `approveActivePlanRevision`, and `loadPersistedPlan` for persistence and lifecycle control.
- Integrates with plan persistence utilities for revise, commit, list history, restore, and save operations.

**Section sources**
- [PlanArtifactCard.tsx:21-25](file://app/components/chat/PlanArtifactCard.tsx#L21-L25)
- [PlanArtifactCard.tsx:27-92](file://app/components/chat/PlanArtifactCard.tsx#L27-L92)
- [PlanArtifactCard.tsx:113-135](file://app/components/chat/PlanArtifactCard.tsx#L113-L135)
- [PlanArtifactCard.tsx:140-207](file://app/components/chat/PlanArtifactCard.tsx#L140-L207)
- [PlanArtifactCard.tsx:209-250](file://app/components/chat/PlanArtifactCard.tsx#L209-L250)

### Message Attachments
message-attachments provides:
- createMessageParts to build text and file parts for messages.
- filesToFileParts to convert File objects into file parts with mediaType, filename, and data URL.

These utilities ensure compatibility with v5 message shape where attachments travel as file parts.

**Section sources**
- [message-attachments.ts:3-28](file://app/components/chat/message-attachments.ts#L3-L28)
- [message-attachments.ts:30-59](file://app/components/chat/message-attachments.ts#L30-L59)

## Dependency Analysis
The chat components form a layered dependency graph:
- BaseChat depends on ChatBox, Messages, and various alert/indicator components. It also consumes `activePlanStore` to decide whether to mount the workbench.
- Messages depends on UserMessage and AssistantMessage.
- AssistantMessage depends on Markdown, ToolInvocations, and Thinking.
- Markdown depends on CodeBlock and Artifact.
- ToolInvocations depends on toolActivity for display state and error normalization.
- ChatBox depends on message-attachments for building file parts.
- PlanArtifactCard depends on plan persistence utilities and plan section utilities, and exposes store-based coordination for BaseChat.

```mermaid
classDiagram
class BaseChat
class ChatBox
class Messages
class UserMessage
class AssistantMessage
class Markdown
class CodeBlock
class Artifact
class ToolInvocations
class Thinking
class PlanArtifactCard
class message_attachments
class tool_activity
BaseChat --> ChatBox : "renders input"
BaseChat --> Messages : "renders transcript"
BaseChat --> PlanArtifactCard : "active plan host/view"
Messages --> UserMessage : "role=user"
Messages --> AssistantMessage : "role=assistant"
AssistantMessage --> Markdown : "renders content"
AssistantMessage --> ToolInvocations : "renders tools"
Markdown --> CodeBlock : "code fences"
Markdown --> Artifact : "artifacts"
ToolInvocations --> tool_activity : "display state/errors"
ChatBox --> message_attachments : "builds parts"
PlanArtifactCard --> tool_activity : "plan revision/status"
```

**Diagram sources**
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)
- [ChatBox.tsx:92-620](file://app/components/chat/ChatBox.tsx#L92-L620)
- [Messages.client.tsx:51-208](file://app/components/chat/Messages.client.tsx#L51-L208)
- [UserMessage.tsx:45-227](file://app/components/chat/UserMessage.tsx#L45-L227)
- [AssistantMessage.tsx:98-377](file://app/components/chat/AssistantMessage.tsx#L98-L377)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [CodeBlock.tsx:39-155](file://app/components/chat/CodeBlock.tsx#L39-L155)
- [Artifact.tsx:19-168](file://app/components/chat/Artifact.tsx#L19-L168)
- [ToolInvocations.tsx:105-225](file://app/components/chat/ToolInvocations.tsx#L105-L225)
- [toolActivity.ts:19-73](file://app/components/chat/toolActivity.ts#L19-L73)
- [PlanArtifactCard.tsx:140-250](file://app/components/chat/PlanArtifactCard.tsx#L140-L250)
- [message-attachments.ts:3-59](file://app/components/chat/message-attachments.ts#L3-L59)

**Section sources**
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)
- [Messages.client.tsx:51-208](file://app/components/chat/Messages.client.tsx#L51-L208)
- [AssistantMessage.tsx:98-377](file://app/components/chat/AssistantMessage.tsx#L98-L377)
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [ToolInvocations.tsx:105-225](file://app/components/chat/ToolInvocations.tsx#L105-L225)
- [PlanArtifactCard.tsx:140-250](file://app/components/chat/PlanArtifactCard.tsx#L140-L250)

## Performance Considerations
- Streaming optimization: Markdown splits content into frozen blocks and a live tail block to avoid re-rendering entire messages on every token.
- CodeBlock defers Shiki highlighting during streaming and renders escaped HTML instead, reducing CPU load.
- Memoization: UserMessage, AssistantMessage, Markdown, CodeBlock, Artifact, ToolInvocations, and PlanWorkbenchView sections use memoization to prevent unnecessary re-renders.
- Lazy loading: Workbench and some dialogs are lazily loaded to reduce initial bundle size.
- Efficient parsing: Archived transcripts are parsed once and cached; live messages stream updates efficiently.
- Model catalog resilience: BaseChat preserves existing model lists when the catalog response is missing, avoiding selector resets during transient 429 or authorization errors.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Markdown rendering leaks raw tags: Ensure assistant content uses parsedContent from EnhancedStreamingMessageParser; do not pass raw parts directly to Markdown.
- Code highlighting fails during streaming: CodeBlock falls back to escaped HTML; full highlighting runs after streaming ends.
- Tool invocation errors: Use getToolDisplayState and getToolDisplayError to normalize and display errors; check output fields like reason, error, exitCode.
- Thinking indicator not shown: Verify isModelThinking returns true only when streaming and last message is assistant with pending activity.
- Attachments not appearing: Build file parts using filesToFileParts or createMessageParts; ensure mediaType and url are present.
- Plan view does not mount after refresh: BaseChat now includes `Boolean(activePlan)` in `shouldLoadWorkbench`; confirm `activePlanStore` is populated and the workbench is visible.
- Model selector empties under rate limits: BaseChat now guards against null catalogs and retains previously loaded models; verify catalog response and provider-specific fetch paths.
- Section revision rejected due to stale base: PlanWorkbenchView reloads the current plan when receiving a stale revision code and clears the error once a new interaction starts.

**Section sources**
- [Markdown.tsx:141-382](file://app/components/chat/Markdown.tsx#L141-L382)
- [CodeBlock.tsx:39-155](file://app/components/chat/CodeBlock.tsx#L39-L155)
- [toolActivity.ts:19-73](file://app/components/chat/toolActivity.ts#L19-L73)
- [Thinking.tsx:3-35](file://app/components/chat/Thinking.tsx#L3-L35)
- [message-attachments.ts:3-59](file://app/components/chat/message-attachments.ts#L3-L59)
- [BaseChat.tsx:180-379](file://app/components/chat/BaseChat.tsx#L180-L379)
- [PlanArtifactCard.tsx:209-250](file://app/components/chat/PlanArtifactCard.tsx#L209-L250)

## Conclusion
The chat interface components provide a robust, extensible foundation for rendering conversations with rich content types. BaseChat and ChatBox manage orchestration and input, while Messages, UserMessage, and AssistantMessage handle rendering and interactions. Markdown, CodeBlock, Artifact, and ToolInvocations deliver advanced features like streaming optimization, syntax highlighting, artifacts, and tool execution UI. Plan research is integrated through PlanArtifactCard, enabling per-section comments, deterministic merge previews, acceptance, and server-side revision history. The system supports responsive design, error handling, and customization through well-defined props and integration points.

[No sources needed since this section summarizes without analyzing specific files]