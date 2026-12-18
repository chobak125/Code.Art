# Codex Integration API

<cite>
**Referenced Files in This Document**
- [api.codex.chat.ts](file://app/routes/api.codex.chat.ts)
- [api.codex.runs.$runId.ts](file://app/routes/api.codex.runs.$runId.ts)
- [api.codex.ts](file://app/routes/api.codex.ts)
- [server-codex.ts](file://app/lib/.server/codex/server-codex.ts)
- [run-journal.ts](file://app/lib/.server/orchestration/run-journal.ts)
- [execution-product-contract.ts](file://shared/execution-product-contract.ts)
- [canonical-request.ts](file://shared/canonical-request.ts)
- [codex-protocol.ts](file://app/lib/desktop/codex-protocol.ts)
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
This document provides detailed API documentation for the Codex integration endpoints that power AI-assisted coding sessions and execution status monitoring. It covers:
- POST /api/codex/chat: initiating or resuming a streaming coding session, including workspace seeding, model routing, rules and skills compilation, design direction injection, and NDJSON event streaming.
- GET /api/codex/runs/:runId: retrieving an execution run snapshot with incremental replay support.
- DELETE /api/codex/runs/:runId: cancelling an active run.
- Run lifecycle management, code generation workflows, build process integration, deployment coordination, execution contexts, workspace management, result handling, and canonical prompt serialization.

The endpoints are implemented as React Router server routes backed by server-side orchestration utilities, a persistent execution journal, and shared canonical request serialization used by both web and desktop Codex transports.

## Project Structure
The Codex integration is organized around three route files and supporting server libraries:
- Route handlers:
  - app/routes/api.codex.chat.ts
  - app/routes/api.codex.runs.$runId.ts
  - app/routes/api.codex.ts
- Server orchestration and persistence:
  - app/lib/.server/codex/server-codex.ts
  - app/lib/.server/orchestration/run-journal.ts
- Shared execution contract and canonical request serialization:
  - shared/execution-product-contract.ts
  - shared/canonical-request.ts
- Desktop and CLI protocol bridge:
  - app/lib/desktop/codex-protocol.ts

```mermaid
graph TB
Client["Client App"] --> ChatRoute["POST /api/codex/chat<br/>Route Handler"]
Client --> RunsGet["GET /api/codex/runs/:runId<br/>Loader"]
Client --> RunsDelete["DELETE /api/codex/runs/:runId<br/>Action"]
ChatRoute --> ServerCodex["createWebCodexStream()<br/>server-codex.ts"]
ChatRoute --> Journal["ExecutionRunJournal<br/>run-journal.ts"]
ChatRoute --> Contract["Execution Product Contract<br/>execution-product-contract.ts"]
ChatRoute --> CanonicalRequest["serializeCanonicalRequest<br/>canonical-request.ts"]
ChatRoute --> Protocol["buildCodexOrchestratedPrompt<br/>codex-protocol.ts"]
RunsGet --> Journal
RunsDelete --> ServerCodex
ServerCodex --> Workspace["Workspace Paths & Docker Touch<br/>workspace-paths + docker orchestrator"]
ServerCodex --> Journal
Protocol --> CanonicalRequest
```

**Diagram sources**
- [api.codex.chat.ts:84-268](file://app/routes/api.codex.chat.ts#L84-L268)
- [api.codex.runs.$runId.ts:7-53](file://app/routes/api.codex.runs.$runId.ts#L7-L53)
- [server-codex.ts:652-724](file://app/lib/.server/codex/server-codex.ts#L652-L724)
- [run-journal.ts:101-195](file://app/lib/.server/orchestration/run-journal.ts#L101-L195)
- [execution-product-contract.ts:106-138](file://shared/execution-product-contract.ts#L106-L138)
- [canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)
- [codex-protocol.ts:441-535](file://app/lib/desktop/codex-protocol.ts#L441-L535)

**Section sources**
- [api.codex.chat.ts:1-269](file://app/routes/api.codex.chat.ts#L1-L269)
- [api.codex.runs.$runId.ts:1-54](file://app/routes/api.codex.runs.$runId.ts#L1-L54)
- [api.codex.ts:1-81](file://app/routes/api.codex.ts#L1-L81)
- [server-codex.ts:1-800](file://app/lib/.server/codex/server-codex.ts#L1-L800)
- [run-journal.ts:1-211](file://app/lib/.server/orchestration/run-journal.ts#L1-L211)
- [execution-product-contract.ts:1-457](file://shared/execution-product-contract.ts#L1-L457)
- [canonical-request.ts:1-189](file://shared/canonical-request.ts#L1-L189)
- [codex-protocol.ts:1-536](file://app/lib/desktop/codex-protocol.ts#L1-L536)

## Core Components
- POST /api/codex/chat
  - Validates request body using a strict schema.
  - Normalizes canonical requests and merges stored rules and skills into the prompt.
  - Accepts an optional `designDirectionBlock` string up to 4000 characters.
  - Optionally seeds starter files atomically on the server to avoid browser races.
  - Resolves effective file paths and builds an orchestrated prompt through `buildCodexOrchestratedPrompt`.
  - Routes to an appropriate model via hybrid router and auto-heal detection.
  - Streams NDJSON events from `createWebCodexStream`, which manages workspaces, images, snapshots, and the execution journal.
- GET /api/codex/runs/:runId
  - Loads owner context, validates runId, supports after query parameter for incremental replay, and returns a JSON snapshot of the run and its events.
- DELETE /api/codex/runs/:runId
  - Cancels an active server-side Codex run if possible.

Key responsibilities:
- Request validation and normalization
- Design direction block acceptance and propagation
- Workspace initialization and file seeding
- Model routing and capability selection
- Execution journaling and event replay
- Streaming NDJSON responses for real-time progress

**Section sources**
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.codex.chat.ts:84-268](file://app/routes/api.codex.chat.ts#L84-L268)
- [api.codex.runs.$runId.ts:7-53](file://app/routes/api.codex.runs.$runId.ts#L7-L53)
- [server-codex.ts:652-724](file://app/lib/.server/codex/server-codex.ts#L652-L724)
- [run-journal.ts:101-195](file://app/lib/.server/orchestration/run-journal.ts#L101-L195)

## Architecture Overview
The Codex integration follows a layered architecture:
- Route layer: React Router server routes handle HTTP requests, validate inputs, resolve ownership, and return responses.
- Orchestration layer: `server-codex.ts` coordinates spawning the Codex CLI, managing workspaces, saving images, building prompts, and streaming events.
- Persistence layer: `run-journal.ts` persists execution snapshots and events to disk with atomic writes and in-memory caching.
- Contract layer: `execution-product-contract.ts` defines the canonical event vocabulary, run descriptors, and replay utilities.
- Canonical prompt layer: `canonical-request.ts` serializes mode directives, architect mandate, design direction, rules and skills, conversation history, and current user request into a single prompt text consumed by both API and desktop Codex transports.
- Desktop protocol layer: `codex-protocol.ts` builds the orchestrated prompt, injects architect mandate, execution contract, platform policy, and design direction before delegating to the shared serializer.

```mermaid
sequenceDiagram
participant C as "Client"
participant R as "POST /api/codex/chat"
participant P as "buildCodexOrchestratedPrompt"
participant S as "serializeCanonicalRequest"
participant SC as "server-codex.createWebCodexStream"
participant J as "ExecutionRunJournal"
participant W as "Workspace & Docker"
participant E as "Codex CLI Process"
C->>R : POST {prompt, workspaceId, chatMode, designDirectionBlock, ...}
R->>R : Validate & normalize request
R->>P : Build orchestrated prompt with designDirectionBlock
P->>S : Serialize modeDirective, architectMandate, designDirection, rulesAndSkillsPrompt, conversation, current_user_request
S-->>P : Canonical prompt text
P-->>R : fullPrompt
R->>W : Ensure workspace dir exists
R->>SC : Create stream with prompt, filesSnapshot, images
SC->>J : Create or load execution journal
SC->>W : Seed files if build mode
SC->>E : Spawn codex with args
E-->>SC : Stream events (thinking, tool, text.delta, usage, completion)
SC-->>R : NDJSON stream of canonical events
R-->>C : application/x-ndjson stream
```

**Diagram sources**
- [api.codex.chat.ts:84-268](file://app/routes/api.codex.chat.ts#L84-L268)
- [codex-protocol.ts:441-535](file://app/lib/desktop/codex-protocol.ts#L441-L535)
- [canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)
- [server-codex.ts:652-724](file://app/lib/.server/codex/server-codex.ts#L652-L724)
- [run-journal.ts:101-195](file://app/lib/.server/orchestration/run-journal.ts#L101-L195)

## Detailed Component Analysis

### POST /api/codex/chat
Purpose:
- Start or resume a streaming AI-assisted coding session.
- Supports both “build” (full-auto) and “discuss” modes.
- Accepts conversation history, rules and skills, optional files snapshot, images, and an optional design direction block.
- Returns an NDJSON stream of canonical execution events.

Request:
- Method: POST
- Content-Type: application/json
- Body fields:
  - runId: string, optional. If present, resumes an existing run and replays events starting at afterSequence.
  - afterSequence: number, default 0. Used when resuming a run to fetch new events since last sequence.
  - prompt: string, required, max length enforced.
  - model: string, optional. Defaults to auto model; can be overridden.
  - provider: string, optional.
  - workspaceId: string, optional, default 'default'.
  - chatMode: enum 'build' | 'discuss', optional, default 'build'.
  - designDirectionBlock: string, optional, maximum 4000 characters. Passed into the orchestrated prompt for build-mode identity guidance.
  - projectId: string, optional. Used to resolve stored rules and skills.
  - internalDbActive: boolean, optional.
  - webSearchEnabled: boolean, optional, default true.
  - conversationHistory: array of { role, text }, optional, up to 200 items.
  - rulesSkills: array, optional, up to 100 items.
  - filesSnapshot: array of { relativePath, content }, optional, up to 120 items.
  - images: array of { label, dataUrl }, optional, up to 4 items.
  - capabilities: record<string, boolean>, optional.
  - canonicalRequest: object with version, prompt, model, provider, mode, projectId, workspaceId, conversation, rulesSkills, images, capabilities, optional.

Response:
- Status: 200
- Headers:
  - Content-Type: application/x-ndjson; charset=utf-8
  - Cache-Control: no-cache, no-transform
- Body: NDJSON lines where each line is a JSON object representing a canonical event. When resuming a run, events include a contract envelope with runId and event payload.

Error responses:
- 405: Method not allowed.
- 400: Invalid body or parameters; also returned if Codex CLI is not installed or user is not logged in.
- 401: Not logged in.

Processing flow:
- Validate method and parse JSON body.
- Resolve workspace owner and check Codex CLI status.
- Normalize canonical request and merge stored rules and skills into prompt.
- Compute effective file paths by combining provided filesSnapshot with disk snapshot.
- Build orchestrated prompt including conversation turns, rules and skills, flags, and design direction block.
- Detect auto-heal attempts from prompt pattern.
- Route task to model using hybrid router with classifier fallback.
- Create NDJSON stream via createWebCodexStream, which handles workspace seeding, image saving, journal creation, and event streaming.

```mermaid
flowchart TD
Start(["POST /api/codex/chat"]) --> Validate["Validate method and JSON body"]
Validate --> Owner["Resolve workspace owner"]
Owner --> Status{"Codex installed and logged in?"}
Status --> |No| Error400["Return 400/401 error"]
Status --> |Yes| Normalize["Normalize canonical request"]
Normalize --> Rules["Load stored rules and skills"]
Rules --> Snapshot["Read workspace files snapshot"]
Snapshot --> StarterPlan["Resolve unified starter files"]
StarterPlan --> EffectiveFiles["Compute effective file paths"]
EffectiveFiles --> Prompt["Build orchestrated prompt with designDirectionBlock"]
Prompt --> AutoHeal["Detect auto-heal attempt"]
AutoHeal --> RouteModel["Route task to model"]
RouteModel --> Stream["Create NDJSON stream"]
Stream --> End(["Send NDJSON events"])
```

**Diagram sources**
- [api.codex.chat.ts:84-268](file://app/routes/api.codex.chat.ts#L84-L268)
- [codex-protocol.ts:441-535](file://app/lib/desktop/codex-protocol.ts#L441-L535)
- [canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)

Example usage patterns:
- Initiate a new build session:
  - Provide prompt, workspaceId, and optionally filesSnapshot, images, and designDirectionBlock.
  - The server will seed starter files if needed and start a new run.
- Resume an interrupted session:
  - Provide runId and afterSequence to receive only new events since the last sequence.
- Discuss-only mode:
  - Set chatMode to 'discuss' to avoid workspace write operations.
- Include project design direction:
  - Pass designDirectionBlock to guide generated output with locked per-project visual identity while keeping build-mode behavior.

**Section sources**
- [api.codex.chat.ts:23-82](file://app/routes/api.codex.chat.ts#L23-L82)
- [api.codex.chat.ts:84-268](file://app/routes/api.codex.chat.ts#L84-L268)
- [codex-protocol.ts:441-535](file://app/lib/desktop/codex-protocol.ts#L441-L535)
- [canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)

### GET /api/codex/runs/:runId
Purpose:
- Retrieve a complete execution run snapshot with all events.
- Supports incremental replay via the after query parameter.

Request:
- Method: GET
- Path: /api/codex/runs/:runId
- Query parameters:
  - after: number, default 0. Only events with sequence greater than this value are included.

Response:
- Status: 200
- Headers:
  - Cache-Control: no-store
- Body: JSON object containing:
  - run: ExecutionRunDescriptor
  - events: ExecutionEvent[]

Error responses:
- 400: Missing runId.
- 404: Run not found.

Behavior:
- Resolves workspace owner and validates runId.
- Loads the execution snapshot from the journal.
- Replays events starting after the provided sequence.
- Returns the run descriptor and filtered events.

```mermaid
sequenceDiagram
participant C as "Client"
participant L as "GET /api/codex/runs/ : runId"
participant J as "loadExecutionRun"
participant R as "replayExecutionRun"
C->>L : GET /api/codex/runs/ : runId?after=N
L->>L : Resolve owner and validate runId
L->>J : Load snapshot by ownerKey and runId
J-->>L : ExecutionRunSnapshot or null
alt Found
L->>R : Replay events after N
R-->>L : { run, events }
L-->>C : JSON { run, events }
else Not Found
L-->>C : 404 { error : true, message : "Run not found." }
end
```

**Diagram sources**
- [api.codex.runs.$runId.ts:7-30](file://app/routes/api.codex.runs.$runId.ts#L7-L30)
- [run-journal.ts:60-99](file://app/lib/.server/orchestration/run-journal.ts#L60-L99)
- [run-journal.ts:182-195](file://app/lib/.server/orchestration/run-journal.ts#L182-L195)

**Section sources**
- [api.codex.runs.$runId.ts:7-30](file://app/routes/api.codex.runs.$runId.ts#L7-L30)
- [run-journal.ts:60-99](file://app/lib/.server/orchestration/run-journal.ts#L60-L99)
- [run-journal.ts:182-195](file://app/lib/.server/orchestration/run-journal.ts#L182-L195)

### DELETE /api/codex/runs/:runId
Purpose:
- Cancel an active server-side Codex run.

Request:
- Method: DELETE
- Path: /api/codex/runs/:runId

Response:
- Status: 200 if cancelled, 409 if already completed or not cancellable.
- Body: JSON with cancelled boolean.

Error responses:
- 405: Method not allowed.
- 400: Missing runId.

Behavior:
- Resolves workspace owner and validates runId.
- Calls cancelServerCodexRun with ownerKey and runId.
- Returns cancellation result.

```mermaid
sequenceDiagram
participant C as "Client"
participant A as "DELETE /api/codex/runs/ : runId"
participant S as "cancelServerCodexRun"
C->>A : DELETE /api/codex/runs/ : runId
A->>A : Resolve owner and validate runId
A->>S : Cancel run
S-->>A : cancelled boolean
A-->>C : { cancelled }
```

**Diagram sources**
- [api.codex.runs.$runId.ts:32-53](file://app/routes/api.codex.runs.$runId.ts#L32-L53)

**Section sources**
- [api.codex.runs.$runId.ts:32-53](file://app/routes/api.codex.runs.$runId.ts#L32-L53)

### Execution Contexts and Workspace Management
- Workspace directories are resolved per ownerKey and workspaceId.
- In build mode, the server seeds starter files atomically to avoid browser navigation races.
- FilesSnapshot entries are validated and written under the workspace root with path traversal protection.
- Images are saved under .codeart/audit within the workspace and passed to the Codex CLI.
- Docker orchestrator touch ensures workspace containers are aware of activity.

Key behaviors:
- readWorkspaceFilesSnapshot scans the workspace, ignoring large or binary files beyond thresholds.
- seedWorkspaceFilesIfPresent writes up to 120 files safely.
- getUserCodexHomeDir isolates Codex home directories per owner.

**Section sources**
- [server-codex.ts:162-186](file://app/lib/.server/codex/server-codex.ts#L162-L186)
- [server-codex.ts:564-650](file://app/lib/.server/codex/server-codex.ts#L564-L650)
- [server-codex.ts:652-724](file://app/lib/.server/codex/server-codex.ts#L652-L724)

### Code Generation Workflows and Build Process Integration
- The orchestrated prompt includes conversation turns, compiled rules and skills, effective file paths, feature flags such as internal database and web search availability, and design direction block.
- Hybrid model routing selects an appropriate model based on available models, prompt characteristics, and auto-heal state.
- CanonicalExecutionCore integrates tool calls, verification, and completion evidence into the execution journal.
- Completion reports capture outcome, summary, verification status, criteria, and usage metrics.

Integration points:
- Unified build pipeline resolves starter files based on existing paths and chat mode.
- Rules and skills store is queried per project or workspace to enrich prompts.
- Docker orchestrator ensures runtime environment readiness.
- Desktop protocol builds the orchestrated prompt and delegates to the shared canonical serializer so API, Web Codex, and Desktop Codex obey the same prompt policy.

**Section sources**
- [api.codex.chat.ts:161-217](file://app/routes/api.codex.chat.ts#L161-L217)
- [api.codex.chat.ts:220-259](file://app/routes/api.codex.chat.ts#L220-L259)
- [codex-protocol.ts:441-535](file://app/lib/desktop/codex-protocol.ts#L441-L535)
- [canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)
- [server-codex.ts:652-724](file://app/lib/.server/codex/server-codex.ts#L652-L724)

### Deployment Coordination
- The endpoint does not directly trigger deployments but prepares the workspace and artifacts necessary for downstream deployment steps.
- Generated files and build outputs reside in the workspace directory, accessible via workspace APIs.
- Usage and completion events provide telemetry for billing and audit purposes.

**Section sources**
- [server-codex.ts:652-724](file://app/lib/.server/codex/server-codex.ts#L652-L724)
- [execution-product-contract.ts:98-104](file://shared/execution-product-contract.ts#L98-L104)

### Result Handling and Event Streaming
- Events are emitted as NDJSON lines conforming to the canonical execution product contract.
- Clients should parse each line and handle types such as thinking.started, tool.started, text.delta, usage, files.snapshot, completion, and error.
- After completing a run, clients can poll GET /api/codex/runs/:runId with after to fetch remaining events or final completion report.

**Section sources**
- [execution-product-contract.ts:106-138](file://shared/execution-product-contract.ts#L106-L138)
- [execution-product-contract.ts:328-330](file://shared/execution-product-contract.ts#L328-L330)
- [api.codex.chat.ts:259-267](file://app/routes/api.codex.chat.ts#L259-L267)

### Design Direction Block Propagation
The desktop Codex client and protocol now accept and pass `designDirectionBlock` into orchestrated prompts. The change affects:
- Request schema: `designDirectionBlock` is accepted as an optional string with a maximum length of 4000 characters.
- Prompt construction: `buildCodexOrchestratedPrompt` receives `designDirectionBlock` and passes it into the shared canonical serializer as `context.designDirection`.
- Canonical serialization: `serializeCanonicalRequest` renders `context.architectMandate`, then `context.designDirection`, then `context.rulesAndSkillsPrompt`, ensuring design direction appears between architect mandate and rules/skills in the final prompt.
- Desktop protocol behavior: `designDirection` is set only in build mode, preserving discuss-mode semantics while still allowing API consumers to supply design guidance.

Usage guidance:
- Include `designDirectionBlock` when you want generated output to follow a locked per-project visual identity or style directive.
- Keep the block concise and focused on identity, layout conventions, color tokens, typography, or component structure.
- Combine with `chatMode: 'build'` for full agent behavior; in discuss mode, the block is not injected into the serialized prompt.

```mermaid
flowchart TD
Input["POST /api/codex/chat<br/>designDirectionBlock"] --> Schema["Zod validation<br/>max 4000 chars"]
Schema --> BuildPrompt["buildCodexOrchestratedPrompt"]
BuildPrompt --> Serialize["serializeCanonicalRequest"]
Serialize --> Order["architectMandate → designDirection → rulesAndSkillsPrompt"]
Order --> FullPrompt["Final canonical prompt"]
FullPrompt --> Stream["createWebCodexStream"]
```

**Diagram sources**
- [api.codex.chat.ts:31-31](file://app/routes/api.codex.chat.ts#L31-L31)
- [api.codex.chat.ts:208-217](file://app/routes/api.codex.chat.ts#L208-L217)
- [codex-protocol.ts:517-534](file://app/lib/desktop/codex-protocol.ts#L517-L534)
- [canonical-request.ts:174-187](file://shared/canonical-request.ts#L174-L187)

**Section sources**
- [api.codex.chat.ts:31-31](file://app/routes/api.codex.chat.ts#L31-L31)
- [api.codex.chat.ts:208-217](file://app/routes/api.codex.chat.ts#L208-L217)
- [codex-protocol.ts:517-534](file://app/lib/desktop/codex-protocol.ts#L517-L534)
- [canonical-request.ts:174-187](file://shared/canonical-request.ts#L174-L187)

## Dependency Analysis
The Codex integration depends on several modules:
- Route handlers depend on:
  - Validation and body reading utilities.
  - Workspace authentication and path resolution.
  - Rules and skills store.
  - Canonical request normalization.
  - Execution journal and product contract.
  - Desktop protocol builder for orchestrated prompts.
- server-codex.ts depends on:
  - Child process spawning for Codex CLI.
  - File system operations for workspace and audit directories.
  - Docker orchestrator for workspace lifecycle.
  - Execution journal for persistence.
  - Product contract for event normalization and replay.
- Desktop protocol depends on:
  - Shared canonical request serializer.
  - Architect mandate, execution contract, and canonical context builders.
- Canonical request serializer depends on:
  - Conversation formatting, Unicode truncation, and context envelope rendering.

```mermaid
graph LR
ChatRoute["api.codex.chat.ts"] --> ServerCodex["server-codex.ts"]
ChatRoute --> Journal["run-journal.ts"]
ChatRoute --> Contract["execution-product-contract.ts"]
ChatRoute --> Protocol["codex-protocol.ts"]
ChatRoute --> CanonicalRequest["canonical-request.ts"]
RunsRoute["api.codex.runs.$runId.ts"] --> Journal
RunsRoute --> ServerCodex
Protocol --> CanonicalRequest
ServerCodex --> Workspace["Workspace Paths"]
ServerCodex --> Docker["Docker Orchestrator"]
Journal --> Contract
```

**Diagram sources**
- [api.codex.chat.ts:1-269](file://app/routes/api.codex.chat.ts#L1-L269)
- [api.codex.runs.$runId.ts:1-54](file://app/routes/api.codex.runs.$runId.ts#L1-L54)
- [server-codex.ts:1-800](file://app/lib/.server/codex/server-codex.ts#L1-L800)
- [run-journal.ts:1-211](file://app/lib/.server/orchestration/run-journal.ts#L1-L211)
- [execution-product-contract.ts:1-457](file://shared/execution-product-contract.ts#L1-L457)
- [codex-protocol.ts:1-536](file://app/lib/desktop/codex-protocol.ts#L1-L536)
- [canonical-request.ts:1-189](file://shared/canonical-request.ts#L1-L189)

**Section sources**
- [api.codex.chat.ts:1-269](file://app/routes/api.codex.chat.ts#L1-L269)
- [api.codex.runs.$runId.ts:1-54](file://app/routes/api.codex.runs.$runId.ts#L1-L54)
- [server-codex.ts:1-800](file://app/lib/.server/codex/server-codex.ts#L1-L800)
- [run-journal.ts:1-211](file://app/lib/.server/orchestration/run-journal.ts#L1-L211)
- [execution-product-contract.ts:1-457](file://shared/execution-product-contract.ts#L1-L457)
- [codex-protocol.ts:1-536](file://app/lib/desktop/codex-protocol.ts#L1-L536)
- [canonical-request.ts:1-189](file://shared/canonical-request.ts#L1-L189)

## Performance Considerations
- Request body size limit for chat endpoint is 4 MB to prevent oversized payloads.
- Workspace file scanning is capped at 250 files and 3 MB total bytes to avoid heavy I/O.
- FilesSnapshot is limited to 120 entries to reduce disk writes.
- Images are limited to 4 entries and saved under audit directory.
- Status cache for Codex CLI avoids repeated checks within TTL window.
- Execution journal uses atomic writes and in-memory snapshots to ensure consistency and fast reads.
- `designDirectionBlock` is limited to 4000 characters to keep prompt size predictable.

Recommendations:
- Use afterSequence to minimize event transfer during reconnection.
- Prefer discuss mode when no workspace changes are needed.
- Avoid sending large filesSnapshot; rely on workspace contents instead.
- Keep designDirectionBlock concise and focused on identity or style constraints.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Codex CLI not installed:
  - Endpoint returns 400 with code 'codex_not_installed'. Install the CLI and retry.
- Not logged in:
  - Endpoint returns 401 with code 'codex_not_logged_in'. Complete OAuth login flow via /api/codex status and actions.
- Invalid request body:
  - Endpoint returns 400 with validation error. Check field types and lengths.
- Run not found:
  - GET /api/codex/runs/:runId returns 404. Verify runId and ownership.
- Cancel failed:
  - DELETE /api/codex/runs/:runId returns 409 if already terminal. Check run status before cancelling.
- Design direction block ignored:
  - Ensure `chatMode` is 'build' when relying on design direction injection.
  - Keep `designDirectionBlock` under 4000 characters.
  - Confirm the block is part of the canonical prompt order: architect mandate, design direction, rules and skills.

Operational tips:
- Monitor NDJSON stream for 'error' type events and handle reconnection using afterSequence.
- Inspect completion report for outcome, summary, and usage metrics.
- Use workspace APIs to inspect generated files and build artifacts after completion.
- Validate canonical prompt ordering when debugging unexpected rule or design direction placement.

**Section sources**
- [api.codex.chat.ts:95-131](file://app/routes/api.codex.chat.ts#L95-L131)
- [api.codex.chat.ts:31-31](file://app/routes/api.codex.chat.ts#L31-L31)
- [api.codex.runs.$runId.ts:17-30](file://app/routes/api.codex.runs.$runId.ts#L17-L30)
- [api.codex.runs.$runId.ts:32-53](file://app/routes/api.codex.runs.$runId.ts#L32-L53)
- [canonical-request.ts:174-187](file://shared/canonical-request.ts#L174-L187)
- [codex-protocol.ts:517-534](file://app/lib/desktop/codex-protocol.ts#L517-L534)

## Conclusion
The Codex integration endpoints provide a robust foundation for AI-assisted coding sessions with strong lifecycle management, secure workspace handling, reliable event streaming, and consistent canonical prompt serialization across API, Web Codex, and Desktop Codex transports. The addition of `designDirectionBlock` allows clients to inject locked per-project design guidance into build-mode prompts while preserving discuss-mode behavior. By leveraging the canonical execution contract, persistent journal, and shared canonical serializer, clients can initiate tasks, monitor progress, retrieve generated code, coordinate build and deployment processes, and apply consistent design direction. Proper use of runId and afterSequence enables resilient reconnection and incremental updates, while workspace isolation and file safeguards ensure safe operation across multi-user environments.

[No sources needed since this section summarizes without analyzing specific files]