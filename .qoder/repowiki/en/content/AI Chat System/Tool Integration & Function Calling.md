# Tool Integration & Function Calling

<cite>
**Referenced Files in This Document**
- [ToolInvocations.tsx](file://app/components/chat/ToolInvocations.tsx)
- [useChatToolOutput.ts](file://app/components/chat/useChatToolOutput.ts)
- [enhanced-message-parser.ts](file://app/lib/runtime/enhanced-message-parser.ts)
- [toolActivity.ts](file://app/components/chat/toolActivity.ts)
- [messageMigration.ts](file://app/lib/persistence/messageMigration.ts)
- [mcpService.ts](file://app/lib/services/mcpService.ts)
- [toolAccess.ts](file://app/lib/stores/toolAccess.ts)
- [ToolApprovalTray.tsx](file://app/components/chat/ToolApprovalTray.tsx)
- [activityTimeline.ts](file://app/lib/stores/activityTimeline.ts)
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
This document explains the tool integration and function calling system used by the chat interface. It covers how tools are invoked from chat messages, how parameters are parsed, how results are handled, and how the UI displays execution status. It also documents the enhanced message parser that detects code blocks and file patterns, the permission and approval flow, activity tracking, and security considerations for external tool execution.

## Project Structure
The tooling subsystem spans several layers:
- Message parsing and artifact detection
- Tool invocation lifecycle and result handling
- UI components for displaying tool calls and results
- Permission and approval controls
- Activity tracking and timeline updates

```mermaid
graph TB
Parser["EnhancedMessageParser<br/>Detects code blocks and files"] --> ChatUI["ToolInvocations<br/>Displays call status"]
ChatUI --> Approval["ToolApprovalTray<br/>User approvals"]
Approval --> Hook["useChatToolOutput<br/>Executes project/plugin tools"]
Hook --> MCP["MCP Service<br/>Server tool dispatch"]
Hook --> Timeline["Activity Timeline<br/>Tracks duration/status"]
Hook --> Migration["Message Migration<br/>Normalizes states and IDs"]
```

**Diagram sources**
- [enhanced-message-parser.ts:1-562](file://app/lib/runtime/enhanced-message-parser.ts#L1-L562)
- [ToolInvocations.tsx:105-224](file://app/components/chat/ToolInvocations.tsx#L105-L224)
- [ToolApprovalTray.tsx:43-79](file://app/components/chat/ToolApprovalTray.tsx#L43-L79)
- [useChatToolOutput.ts:26-273](file://app/components/chat/useChatToolOutput.ts#L26-L273)
- [mcpService.ts:445-469](file://app/lib/services/mcpService.ts#L445-L469)
- [activityTimeline.ts:301-347](file://app/lib/stores/activityTimeline.ts#L301-L347)
- [messageMigration.ts:578-627](file://app/lib/persistence/messageMigration.ts#L578-L627)

**Section sources**
- [enhanced-message-parser.ts:1-562](file://app/lib/runtime/enhanced-message-parser.ts#L1-L562)
- [ToolInvocations.tsx:1-704](file://app/components/chat/ToolInvocations.tsx#L1-L704)
- [useChatToolOutput.ts:1-274](file://app/components/chat/useChatToolOutput.ts#L1-L274)
- [toolActivity.ts:1-73](file://app/components/chat/toolActivity.ts#L1-L73)
- [messageMigration.ts:578-627](file://app/lib/persistence/messageMigration.ts#L578-L627)
- [mcpService.ts:425-473](file://app/lib/services/mcpService.ts#L425-L473)
- [toolAccess.ts:1-29](file://app/lib/stores/toolAccess.ts#L1-L29)
- [ToolApprovalTray.tsx:43-79](file://app/components/chat/ToolApprovalTray.tsx#L43-L79)
- [activityTimeline.ts:301-347](file://app/lib/stores/activityTimeline.ts#L301-L347)

## Core Components
- EnhancedStreamingMessageParser: Detects code blocks, infers file paths, wraps content as artifacts or shell actions, and normalizes text tool calls into structured artifacts.
- ToolInvocations: Renders tool call and result parts, shows status icons, errors, inputs/outputs, and supports ordered timeline rendering with exploration summaries.
- useChatToolOutput: Orchestrates tool execution for project and plugin tools, handles approvals, records effects, and manages abort controllers tied to project generation changes.
- toolActivity: Derives display state and error messages from normalized tool parts and outputs.
- mcpService: Validates tool names, emits server annotations, and bridges tool calls to MCP servers.
- toolAccess: Stores user preference for full-access vs ask-for-all mode.
- ToolApprovalTray: Presents pending tool approvals and submits approve/reject responses.
- activityTimeline: Tracks per-entry start/completion and durations across turns.

**Section sources**
- [enhanced-message-parser.ts:1-562](file://app/lib/runtime/enhanced-message-parser.ts#L1-L562)
- [ToolInvocations.tsx:1-704](file://app/components/chat/ToolInvocations.tsx#L1-L704)
- [useChatToolOutput.ts:1-274](file://app/components/chat/useChatToolOutput.ts#L1-L274)
- [toolActivity.ts:1-73](file://app/components/chat/toolActivity.ts#L1-L73)
- [mcpService.ts:425-473](file://app/lib/services/mcpService.ts#L425-L473)
- [toolAccess.ts:1-29](file://app/lib/stores/toolAccess.ts#L1-L29)
- [ToolApprovalTray.tsx:43-79](file://app/components/chat/ToolApprovalTray.tsx#L43-L79)
- [activityTimeline.ts:301-347](file://app/lib/stores/activityTimeline.ts#L301-L347)

## Architecture Overview
The end-to-end flow starts when the model returns a message containing tool calls. The enhanced parser may rewrite ambiguous code blocks into explicit artifacts. The UI renders these calls, optionally prompts for approval, and then executes them through the hook. Results are written back into the message stream and displayed.

```mermaid
sequenceDiagram
participant Model as "Model Response"
participant Parser as "EnhancedMessageParser"
participant UI as "ToolInvocations"
participant Tray as "ToolApprovalTray"
participant Hook as "useChatToolOutput"
participant MCP as "MCP Service"
participant Store as "Activity Timeline"
Model->>Parser : Streamed message parts
Parser-->>UI : Normalized parts + artifacts
UI->>Tray : Show pending approvals (if needed)
Tray->>Hook : Approve/Reject response
Hook->>Hook : Validate input, resolve context
Hook->>MCP : Execute project/plugin tool
MCP-->>Hook : Structured result or error
Hook-->>UI : addToolOutput(result)
UI-->>Store : Update entry status/duration
```

**Diagram sources**
- [enhanced-message-parser.ts:37-55](file://app/lib/runtime/enhanced-message-parser.ts#L37-L55)
- [ToolInvocations.tsx:105-224](file://app/components/chat/ToolInvocations.tsx#L105-L224)
- [ToolApprovalTray.tsx:43-79](file://app/components/chat/ToolApprovalTray.tsx#L43-L79)
- [useChatToolOutput.ts:66-273](file://app/components/chat/useChatToolOutput.ts#L66-L273)
- [mcpService.ts:445-469](file://app/lib/services/mcpService.ts#L445-L469)
- [activityTimeline.ts:301-347](file://app/lib/stores/activityTimeline.ts#L301-L347)

## Detailed Component Analysis

### Enhanced Message Parser
The parser extends the base streaming parser to:
- Normalize text-based tool writes into structured artifacts
- Detect code blocks that should be treated as files or shell commands
- Wrap detected content in artifact tags for downstream processing
- Avoid duplicate processing using block hashing and per-message caches

Key behaviors:
- Command pattern map accelerates shell command detection
- Multiple regex patterns handle explicit mentions, comments, and structured files
- File path normalization and validation prevent unsafe or invalid targets
- Shell command heuristics distinguish script files from executable commands

```mermaid
flowchart TD
Start(["parse(messageId, input, isFinal)"]) --> Normalize["Normalize text tool calls"]
Normalize --> BaseParse["Call base parser"]
BaseParse --> HasArtifacts{"Any artifacts detected?"}
HasArtifacts --> |Yes| ReturnBase["Return base output"]
HasArtifacts --> |No| Detect["Detect and wrap code blocks"]
Detect --> Patterns["Apply file/command patterns"]
Patterns --> ValidPath{"Valid file path?"}
ValidPath --> |No| Skip["Skip match"]
ValidPath --> |Yes| Wrap["Wrap as artifact or shell action"]
Wrap --> ReParse["Reset and re-parse"]
ReParse --> ReturnEnhanced["Return enhanced output"]
```

**Diagram sources**
- [enhanced-message-parser.ts:37-55](file://app/lib/runtime/enhanced-message-parser.ts#L37-L55)
- [enhanced-message-parser.ts:89-234](file://app/lib/runtime/enhanced-message-parser.ts#L89-L234)
- [enhanced-message-parser.ts:256-307](file://app/lib/runtime/enhanced-message-parser.ts#L256-L307)
- [enhanced-message-parser.ts:368-553](file://app/lib/runtime/enhanced-message-parser.ts#L368-L553)

**Section sources**
- [enhanced-message-parser.ts:1-562](file://app/lib/runtime/enhanced-message-parser.ts#L1-L562)

### ToolInvocations Component
Renders tool call and result parts with:
- Collapsible details and animated transitions
- Status icons based on normalized state and display logic
- JSON-highlighted input/output panels
- Exploration grouping for read/list/search tools
- Auto-approval in full-access mode for non-server-agent tools

Important interactions:
- Uses migration helpers to extract call ID, name, input, output, and state
- Integrates with tool access store to determine approval behavior
- Displays errors derived from toolActivity utilities
- Supports ordered timeline rendering with summarized exploration entries

```mermaid
classDiagram
class ToolInvocations {
+props : toolInvocations, toolCallAnnotations, addToolResult, orderedParts
+renders : ToolCallsList, ToolResultsList
+uses : getToolCallId, getToolName, getToolInput, getToolOutput, getToolState
}
class ToolCallsList {
+state : runningToolCalls
+autoApprove() : void
+renders : ToolActivityRow
}
class ToolResultsList {
+renders : JsonCodeBlock for input/output
}
ToolInvocations --> ToolCallsList : "renders"
ToolInvocations --> ToolResultsList : "renders"
```

**Diagram sources**
- [ToolInvocations.tsx:105-224](file://app/components/chat/ToolInvocations.tsx#L105-L224)
- [ToolInvocations.tsx:339-510](file://app/components/chat/ToolInvocations.tsx#L339-L510)
- [ToolInvocations.tsx:253-329](file://app/components/chat/ToolResultsList.tsx#L253-L329)

**Section sources**
- [ToolInvocations.tsx:1-704](file://app/components/chat/ToolInvocations.tsx#L1-L704)
- [messageMigration.ts:578-627](file://app/lib/persistence/messageMigration.ts#L578-L627)
- [toolActivity.ts:19-44](file://app/components/chat/toolActivity.ts#L19-L44)

### useChatToolOutput Hook
Orchestrates tool execution with:
- Early return for server-agent tools to avoid local overrides
- Plugin tool resolution via manifest schema and adapter support
- Project tool execution through MCP with effect ledger deduplication
- Abort controller management tied to project generation changes
- Robust error mapping and structured output normalization

Lifecycle highlights:
- Scans messages to register project tool call origins
- Resolves project call context and validates against active generation
- Records effects to prevent duplicate mutations on retries
- Emits structured outputs including isError and error fields

```mermaid
sequenceDiagram
participant UI as "ToolInvocations"
participant Hook as "useChatToolOutput"
participant DB as "Plugin Database"
participant MCP as "Project MCP"
participant Store as "Effect Ledger"
UI->>Hook : addToolOutput({tool, toolCallId, output})
alt Server agent tool
Hook-->>UI : No-op
else Plugin tool
Hook->>DB : Find enabled plugin and tool
DB-->>Hook : Manifest + tool id
Hook->>Hook : executeTextUtility(toolId, input)
Hook-->>UI : addToolOutput(result or error)
else Project tool
Hook->>Hook : Resolve context and check origin
Hook->>Store : findEffect(branchRunIds, tool, input)
alt Recorded effect exists
Hook-->>UI : Replay recorded output
else Not recorded
Hook->>MCP : callProjectMcpTool(tool, input, options)
MCP-->>Hook : Result or error
Hook->>Store : recordEffect(runId, tool, input, output)
Hook-->>UI : addToolOutput(structured output)
end
end
```

**Diagram sources**
- [useChatToolOutput.ts:26-273](file://app/components/chat/useChatToolOutput.ts#L26-L273)

**Section sources**
- [useChatToolOutput.ts:1-274](file://app/components/chat/useChatToolOutput.ts#L1-L274)

### Tool Display State and Error Utilities
Derives consistent display states and human-readable errors:
- Maps internal states to UI-friendly labels
- Recognizes process-running for long-running commands
- Extracts error reasons from structured outputs or part-level fields

**Section sources**
- [toolActivity.ts:1-73](file://app/components/chat/toolActivity.ts#L1-L73)

### MCP Service Integration
Validates tool names and emits server annotations for tool calls:
- Ensures tool exists before processing
- Writes data-toolCall annotations with server name and description
- Provides lookup for server name by tool name

**Section sources**
- [mcpService.ts:425-473](file://app/lib/services/mcpService.ts#L425-L473)

### Permission System and Approval Flow
- Full-access mode auto-approves eligible project tools; ask-for-all requires explicit approval
- Approval tray presents pending calls and sends approve/reject responses
- Non-project tools bypass project-specific checks and pass through directly

**Section sources**
- [toolAccess.ts:1-29](file://app/lib/stores/toolAccess.ts#L1-L29)
- [ToolInvocations.tsx:339-373](file://app/components/chat/ToolInvocations.tsx#L339-L373)
- [ToolApprovalTray.tsx:43-79](file://app/components/chat/ToolApprovalTray.tsx#L43-L79)

### Activity Tracking
- Tracks per-entry startedAt, completedAt, and durationSec
- Marks in-progress entries complete at turn end
- Updates existing entries without losing prior timestamps

**Section sources**
- [activityTimeline.ts:301-347](file://app/lib/stores/activityTimeline.ts#L301-L347)

## Dependency Analysis
```mermaid
graph LR
Parser["EnhancedMessageParser"] --> UI["ToolInvocations"]
UI --> Approval["ToolApprovalTray"]
Approval --> Hook["useChatToolOutput"]
Hook --> MCP["MCP Service"]
Hook --> Migration["Message Migration"]
UI --> Migration
UI --> ToolActivity["toolActivity"]
Hook --> Timeline["Activity Timeline"]
```

**Diagram sources**
- [enhanced-message-parser.ts:1-562](file://app/lib/runtime/enhanced-message-parser.ts#L1-L562)
- [ToolInvocations.tsx:1-704](file://app/components/chat/ToolInvocations.tsx#L1-L704)
- [ToolApprovalTray.tsx:43-79](file://app/components/chat/ToolApprovalTray.tsx#L43-L79)
- [useChatToolOutput.ts:1-274](file://app/components/chat/useChatToolOutput.ts#L1-L274)
- [mcpService.ts:425-473](file://app/lib/services/mcpService.ts#L425-L473)
- [messageMigration.ts:578-627](file://app/lib/persistence/messageMigration.ts#L578-L627)
- [toolActivity.ts:1-73](file://app/components/chat/toolActivity.ts#L1-L73)
- [activityTimeline.ts:301-347](file://app/lib/stores/activityTimeline.ts#L301-L347)

**Section sources**
- [enhanced-message-parser.ts:1-562](file://app/lib/runtime/enhanced-message-parser.ts#L1-L562)
- [ToolInvocations.tsx:1-704](file://app/components/chat/ToolInvocations.tsx#L1-L704)
- [useChatToolOutput.ts:1-274](file://app/components/chat/useChatToolOutput.ts#L1-L274)
- [mcpService.ts:425-473](file://app/lib/services/mcpService.ts#L425-L473)
- [messageMigration.ts:578-627](file://app/lib/persistence/messageMigration.ts#L578-L627)
- [toolActivity.ts:1-73](file://app/components/chat/toolActivity.ts#L1-L73)
- [activityTimeline.ts:301-347](file://app/lib/stores/activityTimeline.ts#L301-L347)

## Performance Considerations
- Use Map-based command pattern lookups to reduce regex overhead during shell detection
- Cache processed code blocks per message to avoid redundant wrapping
- Debounce heavy operations where possible and rely on streaming updates
- Prefer structured outputs to minimize re-parsing and formatting costs
- Keep highlighter instances reused across renders to avoid repeated initialization

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Tool call not executed: Ensure the tool name is valid and registered; verify server annotation presence.
- Approval stuck: Confirm full-access mode or submit an explicit approve/reject response.
- Duplicate executions: Check effect ledger deduplication and ensure run IDs are stable across retries.
- Errors in display: Inspect structured output isError/error fields and part-level errorText.
- Parser misclassification: Review file path validation and shell command heuristics; adjust patterns if needed.

**Section sources**
- [mcpService.ts:445-469](file://app/lib/services/mcpService.ts#L445-L469)
- [ToolInvocations.tsx:339-373](file://app/components/chat/ToolInvocations.tsx#L339-L373)
- [useChatToolOutput.ts:196-212](file://app/components/chat/useChatToolOutput.ts#L196-L212)
- [toolActivity.ts:46-73](file://app/components/chat/toolActivity.ts#L46-L73)
- [enhanced-message-parser.ts:256-307](file://app/lib/runtime/enhanced-message-parser.ts#L256-L307)

## Conclusion
The tool integration system combines robust message parsing, clear approval flows, and reliable execution pipelines. The enhanced parser improves reliability by detecting implicit file and command patterns, while the hook layer ensures safe, auditable execution with effect deduplication. The UI provides transparent status, errors, and summaries, and the permission system balances convenience with safety. Together, these components deliver a secure and user-friendly tool execution experience.

[No sources needed since this section summarizes without analyzing specific files]