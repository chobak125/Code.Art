# System Architecture Overview

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [react-router.config.ts](file://react-router.config.ts)
- [vite.config.ts](file://vite.config.ts)
- [app/root.tsx](file://app/root.tsx)
- [app/entry.client.tsx](file://app/entry.client.tsx)
- [app/entry.server.tsx](file://app/entry.server.tsx)
- [app/routes.ts](file://app/routes.ts)
- [load-context.ts](file://load-context.ts)
- [server/index.mjs](file://server/index.mjs)
- [server/runtime-gateway.mjs](file://server/runtime-gateway.mjs)
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/main/utils/serve.ts](file://electron/main/utils/serve.ts)
- [app/lib/orchestrator/design-direction.ts](file://app/lib/orchestrator/design-direction.ts)
- [shared/canonical-request.ts](file://shared/canonical-request.ts)
- [app/lib/.server/llm/stream-text.ts](file://app/lib/.server/llm/stream-text.ts)
- [app/routes/api.chat.ts](file://app/routes/api.chat.ts)
- [app/lib/quality/static-code-audit.ts](file://app/lib/quality/static-code-audit.ts)
- [app/lib/orchestrator/auto-heal-controller.ts](file://app/lib/orchestrator/auto-heal-controller.ts)
- [app/lib/orchestrator/plan-sections.ts](file://app/lib/orchestrator/plan-sections.ts)
- [app/routes/api.plan.section.ts](file://app/routes/api.plan.section.ts)
- [app/lib/orchestrator/plan-research-contract.ts](file://app/lib/orchestrator/plan-research-contract.ts)
- [app/lib/.server/llm/plan-research.ts](file://app/lib/.server/llm/plan-research.ts)
- [app/lib/orchestrator/unified-build-pipeline.ts](file://app/lib/orchestrator/unified-build-pipeline.ts)
- [app/components/chat/Chat.client.tsx](file://app/components/chat/Chat.client.tsx)
- [app/lib/desktop/codex-client.ts](file://app/lib/desktop/codex-client.ts)
- [tests/unit/phase15-build-stuck-state.spec.ts](file://tests/unit/phase15-build-stuck-state.spec.ts)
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

Code.Art is a full-stack AI developer workspace that runs as:

- A React frontend built with React Router v8 and Vite.
- A Node.js backend that serves the application, routes API requests, proxies previews, and manages runtime containers.
- An Electron desktop client that embeds the same server build, provides native IPC handlers, manages local workspaces, and can proxy requests to a remote Code.Art server.

The system uses a three-layer architecture:

| Layer | Responsibility | Primary Implementation |
|---|---|---|
| Frontend | UI, routing, chat, editor, preview, settings, and user interactions | `app/*`, `app/routes.ts`, `app/root.tsx` |
| Backend | SSR, API routes, preview proxying, runtime gateway, static assets, security headers | `server/index.mjs`, `server/runtime-gateway.mjs` |
| Desktop Client | Native process, IPC, vault, workspace sync, Codex execution, asset serving | `electron/main/index.ts`, `electron/main/utils/serve.ts` |

The project supports multiple deployment targets through shared configuration:

- Web development via Vite and React Router dev server.
- Production Node.js server via `server/index.mjs`.
- Cloudflare Workers via Wrangler scripts.
- Electron desktop builds via `electron-builder` and Vite Electron configuration.

**Section sources**
- [package.json:13-58](file://package.json#L13-L58)
- [react-router.config.ts:1-6](file://react-router.config.ts#L1-L6)
- [vite.config.ts:17-252](file://vite.config.ts#L17-L252)

## Project Structure

The repository separates concerns by environment and feature:

```mermaid
graph TB
App["React Application<br/>app/*"]
Routes["File-Based Routes<br/>app/routes.ts"]
Server["Node Server<br/>server/index.mjs"]
Gateway["Runtime Gateway<br/>server/runtime-gateway.mjs"]
Electron["Electron Main Process<br/>electron/main/index.ts"]
Serve["Desktop Asset Loader<br/>electron/main/utils/serve.ts"]
DesignDirection["Design Direction Module<br/>app/lib/orchestrator/design-direction.ts"]
CanonicalRequest["Canonical Request Serializer<br/>shared/canonical-request.ts"]
StaticAudit["Static Code Audit<br/>app/lib/quality/static-code-audit.ts"]
AutoHeal["Silent Auto-Heal Controller<br/>app/lib/orchestrator/auto-heal-controller.ts"]
PlanSections["Plan Sections Manager<br/>app/lib/orchestrator/plan-sections.ts"]
PlanResearch["Plan Research Contract<br/>app/lib/orchestrator/plan-research-contract.ts"]
Config["Build Configuration<br/>vite.config.ts<br/>react-router.config.ts"]
Config --> App
Config --> Server
Config --> Electron
Routes --> App
App --> Server
App --> DesignDirection
App --> StaticAudit
App --> AutoHeal
App --> PlanSections
App --> PlanResearch
DesignDirection --> CanonicalRequest
StaticAudit --> AutoHeal
Server --> Gateway
Electron --> Server
Electron --> Serve
```

**Diagram sources**
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)
- [server/runtime-gateway.mjs:1-800](file://server/runtime-gateway.mjs#L1-L800)
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [shared/canonical-request.ts:110-189](file://shared/canonical-request.ts#L110-L189)
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)
- [app/lib/orchestrator/auto-heal-controller.ts:1-153](file://app/lib/orchestrator/auto-heal-controller.ts#L1-L153)
- [app/lib/orchestrator/plan-sections.ts:1-299](file://app/lib/orchestrator/plan-sections.ts#L1-L299)
- [app/lib/orchestrator/plan-research-contract.ts:1-315](file://app/lib/orchestrator/plan-research-contract.ts#L1-L315)
- [vite.config.ts:17-252](file://vite.config.ts#L17-L252)
- [react-router.config.ts:1-6](file://react-router.config.ts#L1-L6)

### Directory Responsibilities

| Path | Purpose |
|---|---|
| `app/` | React components, routes, stores, hooks, styles, types, and utilities |
| `app/routes/` | File-based route modules for pages and API endpoints |
| `app/lib/` | Shared libraries including services, stores, orchestrator, persistence, and runtime helpers |
| `app/lib/quality/` | Static code audit and design adherence enforcement |
| `server/` | Node.js HTTP server, request listener, preview proxy, and runtime gateway |
| `electron/` | Electron main process, preload script, menu, window management, and desktop utilities |
| `scripts/` | Build, performance, bundle analysis, and environment setup scripts |
| `deploy/` | Docker, Nginx, Caddy, backup, and restore configurations |
| `tests/` | Unit, integration, performance, and end-to-end tests |

**Section sources**
- [package.json:1-247](file://package.json#L1-L247)
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)

## Core Components

### React Router v8 File-Based Routing

The application uses React Router v8 with file-based routing. The explicit route configuration avoids CommonJS dependency issues during the ESM config runner while preserving flat URL paths.

Key routing characteristics:

- Pages are defined under `app/routes/*.tsx`.
- API endpoints are defined under `app/routes/api.*.ts`.
- Nested routes use children arrays.
- Dynamic segments use `$id` or `$runId` naming conventions.
- The root layout is exported from `app/root.tsx`.

```mermaid
flowchart TD
Root["Root Layout<br/>app/root.tsx"]
Index["Home Route<br/>routes/_index.tsx"]
ChatHome["Chat Home<br/>routes/chat-home.tsx"]
ChatById["Chat By ID<br/>routes/chat.$id.tsx"]
Git["Git Page<br/>routes/git.tsx"]
Login["Login Page<br/>routes/login.tsx"]
ApiRoutes["API Routes<br/>routes/api.*.ts"]
PlanSection["Plan Section Route<br/>routes/api.plan.section.ts"]
Root --> Index
Index --> ChatHome
Index --> ChatById
Root --> Git
Root --> Login
Root --> ApiRoutes
ApiRoutes --> PlanSection
```

**Diagram sources**
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/routes/api.plan.section.ts:1-302](file://app/routes/api.plan.section.ts#L1-L302)

**Section sources**
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)

### Deterministic Visual Identity Generation

The design direction module generates a deterministic visual identity per project using FNV-1a hashing over the normalized prompt, detected domain, and optional seed. The generated identity includes layout, typography, palette, shape, background, motion, and density directives. It is persisted in browser localStorage under the key `codeart.designDirection.v1` so follow-up turns stay visually consistent.

The generation pipeline:

1. Normalize the prompt by lowercasing, removing zero-width characters, collapsing whitespace, and truncating to 2000 characters.
2. Detect the project domain when not explicitly provided.
3. Compute an FNV-1a hash over the normalized prompt, domain, and seed.
4. Select curated options using affinity-aware selection with deterministic indices.
5. Optionally override primary and accent colors when the user supplies hex swatches.
6. Persist the resulting `DesignDirection` object alongside the source prompt length.
7. Upgrade weak identities when a short initial prompt is later replaced by a detailed one.

```mermaid
flowchart TD
Prompt["User Prompt"]
Normalize["Normalize Prompt"]
Domain["Detect Domain"]
Hash["FNV-1a Hash"]
Affinity["Affinity-Aware Selection"]
Options["Curated Options"]
Persist["localStorage<br/>codeart.designDirection.v1"]
Render["renderDesignDirectionBlock"]
Inject["Canonical Request<br/>designDirection"]
Prompt --> Normalize
Normalize --> Domain
Domain --> Hash
Hash --> Affinity
Options --> Affinity
Affinity --> Persist
Persist --> Render
Render --> Inject
```

**Diagram sources**
- [app/lib/orchestrator/design-direction.ts:344-473](file://app/lib/orchestrator/design-direction.ts#L344-L473)
- [app/lib/orchestrator/design-direction.ts:507-581](file://app/lib/orchestrator/design-direction.ts#L507-L581)
- [shared/canonical-request.ts:114-119](file://shared/canonical-request.ts#L114-L119)

The stored structure tracks both the locked `DesignDirection` and the original prompt length. Weak entries created from prompts shorter than 60 characters are regenerated once a longer prompt arrives. Explicit resets remove the stored entry, and read-only access is available for synthetic turns that must reuse an existing identity without generating a new one.

**Section sources**
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)

### Static Code Audit and Advisory Design Adherence Enforcement

The static code audit system enforces design adherence by scanning generated React/TypeScript source files for quality gate violations. When a locked design direction is present, component-level stylistic drifts are reported as warnings so the build completes in one pass. Only token-layer failures such as `identity-not-applied` remain blocking errors because they leave the generic scaffold look unless corrected.

Key audit capabilities include:

- **Token Layer Detection**: Identifies CSS custom properties and theme modules that define the project's design tokens.
- **Advisory Color Validation**: Detects hard-coded hex colors, Tailwind arbitrary values, rgb/hsl functions, and named CSS colors that bypass the token layer as warnings.
- **Advisory UI Primitive Prevention**: Flags native controls consumed instead of project primitives as warnings.
- **Advisory Inline Style Override Detection**: Reports static design values written inline instead of as tokens as warnings.
- **Blocking Identity Check**: Treats missing locked palette application as a blocking error.
- **Scope-Based Analysis**: Runs only on files touched during the current turn to avoid retroactively rewriting shipped projects.

```mermaid
flowchart TD
Files["Source Files"]
Normalization["Path Normalization"]
TokenLayer["Token Layer Detection"]
ColorValidation["Advisory Color Literal Detection"]
PrimitiveCheck["Advisory UI Primitive Check"]
InlineStyle["Advisory Inline Style Detection"]
IdentityCheck["Blocking Identity Check"]
Issues["Audit Issues"]
Format["Auto-Heal Formatting"]
Files --> Normalization
Normalization --> TokenLayer
TokenLayer --> ColorValidation
ColorValidation --> PrimitiveCheck
PrimitiveCheck --> InlineStyle
InlineStyle --> IdentityCheck
IdentityCheck --> Issues
Issues --> Format
```

**Diagram sources**
- [app/lib/quality/static-code-audit.ts:226-531](file://app/lib/quality/static-code-audit.ts#L226-L531)

The advisory/blocking split changes how the silent auto-heal loop behaves. `formatStaticAuditForAutoHeal` filters the result to only blocking findings before constructing the repair diagnostic. As a result, off-token-color, inline-style-override, and reimplemented-ui-primitive no longer trigger a full-screen rewrite; only structural errors and missing token-layer application reach the automated repair turn.

**Section sources**
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)
- [app/lib/orchestrator/unified-build-pipeline.ts:170-226](file://app/lib/orchestrator/unified-build-pipeline.ts#L170-L226)

### Silent Auto-Heal Loop Receives Blocking Errors Only

The silent auto-heal controller receives diagnostics produced by `formatStaticAuditForAutoHeal`, which now excludes advisory design-adherence warnings. The generated prompt asks the model to fix only the listed blocking issues with minimal, surgical edits rather than restyling every screen.

Updated prompt behavior includes:

- Explicitly listing blocking issues instead of all detected problems.
- Restricting fixes to referenced files.
- Requiring H S% L% triples in the token layer when scaffold values remain.
- Avoiding blanket instructions to wire every control or eliminate every console exception.
- Keeping turn cost low by preventing unnecessary full-project rewrites.

```mermaid
flowchart TD
Audit["Static Code Audit"]
Filter["formatStaticAuditForAutoHeal<br/>blocking filter"]
Diagnostic["Blocking Diagnostic"]
Controller["evaluateAutoHealAttempt"]
Prompt["buildSilentAutoHealPrompt"]
Model["Repair Model Call"]
Result["One-Pass Build Result"]
Audit --> Filter
Filter --> Diagnostic
Diagnostic --> Controller
Controller --> Prompt
Prompt --> Model
Model --> Result
```

**Diagram sources**
- [app/lib/quality/static-code-audit.ts:491-531](file://app/lib/quality/static-code-audit.ts#L491-L531)
- [app/lib/orchestrator/auto-heal-controller.ts:137-152](file://app/lib/orchestrator/auto-heal-controller.ts#L137-L152)

Under normal conditions, the build is expected to complete in one pass. The auto-heal loop remains available for genuine blocking failures such as TypeScript suppressions, unwired interactive controls, placeholder text, monolithic app structure, or a token layer that never received the locked palette.

**Section sources**
- [app/lib/quality/static-code-audit.ts:491-531](file://app/lib/quality/static-code-audit.ts#L491-L531)
- [app/lib/orchestrator/auto-heal-controller.ts:1-153](file://app/lib/orchestrator/auto-heal-controller.ts#L1-L153)

### Enhanced Infrastructure Failure Handling and Actionable User Messaging

The auto-heal controller still decides whether another silent repair round is warranted, but infrastructure failures are no longer treated as ordinary code defects. When the isolated runtime engine is unavailable, the build banner shows a ready state, a toast warning explains that static quality passed while the browser audit could not run, and a timeline narration records why the container was skipped. The controller then returns `shouldHeal: false` and clears the build stage instead of dispatching a repair turn.

This policy change prevents repeated diagnostic turns that produce zero file changes when the underlying problem is a stopped container rather than editable source code. The Phase 15 follow-up also ensures that cancelled or failed builds clear the build banner on every error path and emit a visible stream-recovery progress event before any bounded polling loop begins.

Key behaviors include:

- Skip post-build quality gates when the turn was cancelled.
- Show a ready banner and toast warning when `audit.browserState === 'unavailable'`.
- Record a runtime-unavailable timeline entry with the verification token and summary.
- Clear the build stage after the temporary notice expires.
- Reject empty diagnostics, stale verification tokens, maximum attempts, and duplicate error loops.
- Escalate to a stronger model on attempt two or later.
- Emit a stream-recovery progress event before polling the server journal.
- Keep healing limited to actionable, file-scoped blocking issues.

```mermaid
flowchart TD
Audit["Post-Build Audit"]
Unavailable["Browser State Unavailable"]
Banner["Ready Banner"]
Toast["Toast Warning"]
Timeline["Timeline Narration"]
Decision["evaluateAutoHealAttempt"]
Heal["Silent Repair Turn"]
Clear["Clear Build Stage"]
StreamRecovery["Stream-Recovery Progress Event"]
Poll["Bounded Journal Poll"]
Audit --> Unavailable
Unavailable --> Banner
Unavailable --> Toast
Unavailable --> Timeline
Audit --> Decision
Decision --> Heal
Decision --> Clear
StreamRecovery --> Poll
```

**Diagram sources**
- [app/components/chat/Chat.client.tsx:470-524](file://app/components/chat/Chat.client.tsx#L470-L524)
- [app/lib/orchestrator/auto-heal-controller.ts:51-135](file://app/lib/orchestrator/auto-heal-controller.ts#L51-L135)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)
- [tests/unit/phase15-build-stuck-state.spec.ts:15-67](file://tests/unit/phase15-build-stuck-state.spec.ts#L15-L67)

**Section sources**
- [app/components/chat/Chat.client.tsx:470-524](file://app/components/chat/Chat.client.tsx#L470-L524)
- [app/lib/orchestrator/auto-heal-controller.ts:1-153](file://app/lib/orchestrator/auto-heal-controller.ts#L1-L153)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)
- [tests/unit/phase15-build-stuck-state.spec.ts:1-68](file://tests/unit/phase15-build-stuck-state.spec.ts#L1-L68)

### Enhanced Plan Research Subsystem

The plan research subsystem implements a bounded investigation framework with three specialized agents that run concurrently to gather evidence before planning. Each agent operates in its own fresh, bounded context and fails softly — a dead search provider degrades the report but never blocks the plan.

The three specialized agents are:

- **Workspace Investigator**: Inspects existing project files to understand stack, framework, entry points, and existing conventions.
- **Domain Researcher**: Performs live web research about what real products in this exact domain require — data-model constraints, mandatory flows, regional/legal rules.
- **Technical Benchmark Researcher**: Conducts live web research about current, version-sensitive technical facts the plan would otherwise get wrong.

```mermaid
flowchart TD
Planner["Research Planner<br/>Light Model Call"]
Agents["Selected Agents"]
Workspace["Workspace Investigator"]
Domain["Domain Researcher"]
Technical["Technical Benchmark Researcher"]
Synthesis["Research Synthesizer"]
Report["Plan Research Report"]
Planner --> Agents
Agents --> Workspace
Agents --> Domain
Agents --> Technical
Workspace --> Synthesis
Domain --> Synthesis
Technical --> Synthesis
Synthesis --> Report
```

**Diagram sources**
- [app/lib/orchestrator/plan-research-contract.ts:13-86](file://app/lib/orchestrator/plan-research-contract.ts#L13-L86)
- [app/lib/.server/llm/plan-research.ts:1-90](file://app/lib/.server/llm/plan-research.ts#L1-L90)

The system includes defensive parsing, bounded summaries (max 1200 chars per finding, 6000 chars total), evidence validation, and timeout handling. Failed and skipped investigations are stated explicitly rather than silently dropped, so the plan knows what was not checked.

**Section sources**
- [app/lib/orchestrator/plan-research-contract.ts:1-315](file://app/lib/orchestrator/plan-research-contract.ts#L1-L315)
- [app/lib/.server/llm/plan-research.ts:1-90](file://app/lib/.server/llm/plan-research.ts#L1-L90)

### Surgical Plan Editing with Section-Based Management

The surgical plan editing system makes plan comments surgical by ensuring a comment changes only one section. The target section is the only region the model may touch, the merge is a deterministic slice splice, and every other section is verified byte-for-byte before the new revision is accepted.

Key features include:

- **Section Parsing**: Splits plans into sections while skipping fenced code blocks to avoid mistaking `#` inside snippets for headings.
- **Deterministic IDs**: Generates stable section IDs derived from heading text and position.
- **Bounded Revision Prompts**: Creates narrow prompts that show the whole document for context but restrict output to the target block.
- **Byte-for-Byte Verification**: Proves that every other section survived unchanged after merging.
- **Stable Re-Merge**: Ensures committed bytes are exactly the previewed bytes.

```mermaid
flowchart TD
Original["Original Plan"]
Split["Split into Sections"]
Target["Target Section"]
Model["Model Revision"]
Validate["Validate & Normalize"]
Merge["Deterministic Merge"]
Verify["Byte-for-Byte Verify"]
Result["Verified Result"]
Original --> Split
Split --> Target
Target --> Model
Model --> Validate
Validate --> Merge
Merge --> Verify
Verify --> Result
```

**Diagram sources**
- [app/lib/orchestrator/plan-sections.ts:59-299](file://app/lib/orchestrator/plan-sections.ts#L59-L299)

The `/api/plan/section` route handles both preview and commit modes, with the commit mode performing server-side verification and storing revisions. Stale base revisions fail closed to prevent rewriting wrong text.

**Section sources**
- [app/lib/orchestrator/plan-sections.ts:1-299](file://app/lib/orchestrator/plan-sections.ts#L1-L299)
- [app/routes/api.plan.section.ts:1-302](file://app/routes/api.plan.section.ts#L1-L302)

### Server-Side Rendering Setup

SSR is enabled through React Router configuration and Vite configuration. The server entry point renders the React tree into a readable stream and sets required headers for cross-origin isolation.

SSR behavior includes:

- Full HTML rendering for bots and SPA mode.
- Streaming response body.
- Cross-Origin-Embedder-Policy set to `credentialless`.
- Cross-Origin-Opener-Policy set to `same-origin`.
- Error handling that updates the response status code.

```mermaid
sequenceDiagram
participant Browser as "Browser"
participant Server as "Node Server"
participant Router as "React Router"
participant Entry as "Server Entry"
Browser->>Server : HTTP Request
Server->>Router : createRequestListener
Router->>Entry : handleRequest
Entry->>Entry : renderToReadableStream
Entry-->>Router : HTML Stream
Router-->>Server : Response with Headers
Server-->>Browser : HTML Response
```

**Diagram sources**
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [server/index.mjs:137-210](file://server/index.mjs#L137-L210)

**Section sources**
- [react-router.config.ts:1-6](file://react-router.config.ts#L1-L6)
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)

### Client Hydration

The client entry hydrates the server-rendered HTML using React DOM's `hydrateRoot`. It also clears locks and initializes the hydrated router.

Hydration flow:

1. Import hydration utilities.
2. Start a React transition.
3. Hydrate the root document.
4. Initialize application state and stores.

**Section sources**
- [app/entry.client.tsx:1-9](file://app/entry.client.tsx#L1-L9)

### Electron Desktop Client

The Electron main process loads the server build, serves static assets, handles IPC calls, manages workspace synchronization, and proxies requests to a remote Code.Art server when configured.

Desktop responsibilities include:

- Loading the compiled server build.
- Serving built client assets.
- Registering secure IPC handlers.
- Managing local workspace directories.
- Synchronizing workspace snapshots with the remote server.
- Running Codex execution processes.
- Injecting authentication headers for remote API calls.

```mermaid
sequenceDiagram
participant Renderer as "Renderer Process"
participant Main as "Electron Main"
participant Vault as "Local Vault"
participant Remote as "Remote CodeArt Server"
participant Workspace as "Local Workspace"
Renderer->>Main : IPC call
Main->>Vault : Read or write secret
Main->>Workspace : Read or write file
Main->>Remote : Proxy API request
Remote-->>Main : API response
Main-->>Renderer : IPC result
```

**Diagram sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)

**Section sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)
- [electron/main/utils/serve.ts:1-73](file://electron/main/utils/serve.ts#L1-L73)

## Architecture Overview

The system follows a layered architecture where each layer has clear boundaries and integration points.

```mermaid
graph TB
subgraph "Frontend Layer"
ReactApp["React Application"]
Router["React Router v8"]
Stores["Client Stores"]
Components["Feature Components"]
DesignDirection["Design Direction Module"]
StaticAudit["Static Code Audit"]
AutoHeal["Silent Auto-Heal Controller"]
PlanSections["Plan Sections Manager"]
end
subgraph "Backend Layer"
HttpServer["Node HTTP Server"]
ApiRoutes["API Route Handlers"]
PreviewProxy["Preview Proxy"]
RuntimeGateway["Runtime Gateway"]
StaticAssets["Static Asset Server"]
StreamText["LLM Stream Builder"]
PlanResearch["Plan Research Subsystem"]
end
subgraph "Desktop Layer"
ElectronMain["Electron Main Process"]
IpcBridge["IPC Bridge"]
LocalVault["Local Vault"]
WorkspaceSync["Workspace Sync"]
CodexRunner["Codex Runner"]
end
subgraph "External Systems"
Database["Database"]
Docker["Docker Containers"]
RemoteServer["Remote CodeArt Server"]
Storage["File System"]
LocalStorage["Browser localStorage"]
end
ReactApp --> Router
Router --> ApiRoutes
Components --> Stores
Components --> DesignDirection
Components --> StaticAudit
Components --> AutoHeal
Components --> PlanSections
DesignDirection --> LocalStorage
StaticAudit --> AutoHeal
AutoHeal --> ApiRoutes
PlanSections --> ApiRoutes
ApiRoutes --> HttpServer
HttpServer --> PreviewProxy
HttpServer --> RuntimeGateway
HttpServer --> StaticAssets
StreamText --> ApiRoutes
PlanResearch --> ApiRoutes
ElectronMain --> IpcBridge
IpcBridge --> LocalVault
IpcBridge --> WorkspaceSync
IpcBridge --> CodexRunner
RuntimeGateway --> Docker
ApiRoutes --> Database
WorkspaceSync --> Storage
ElectronMain --> RemoteServer
```

**Diagram sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/routes.ts:1-100](file://app/routes.ts#L1-L100)
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)
- [app/lib/orchestrator/auto-heal-controller.ts:1-153](file://app/lib/orchestrator/auto-heal-controller.ts#L1-L153)
- [app/lib/orchestrator/plan-sections.ts:1-299](file://app/lib/orchestrator/plan-sections.ts#L1-L299)
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)
- [server/runtime-gateway.mjs:1-800](file://server/runtime-gateway.mjs#L1-L800)
- [app/lib/.server/llm/stream-text.ts:260-280](file://app/lib/.server/llm/stream-text.ts#L260-L280)
- [app/lib/.server/llm/plan-research.ts:1-90](file://app/lib/.server/llm/plan-research.ts#L1-L90)
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)

### Data Flow Between Layers

The data flow follows these patterns:

1. **User Interaction**: React components trigger actions through stores or API calls.
2. **Design Direction Resolution**: The frontend resolves or regenerates a deterministic visual identity per project and persists it under `codeart.designDirection.v1`.
3. **Static Code Audit**: Generated code is scanned for design adherence violations against the locked design direction.
4. **Advisory vs Blocking Classification**: Component-level stylistic drifts become warnings; missing token-layer application remains a blocking error.
5. **Infrastructure Guard**: When the isolated runtime engine is unavailable, the UI surfaces a ready banner, toast warning, and timeline narration instead of attempting repair.
6. **Auto-Heal Filtering**: Only blocking findings reach the silent repair loop.
7. **Surgical Repair Prompt**: The model receives minimal, file-scoped instructions for blocking issues.
8. **Plan Research Investigation**: Three specialized agents run concurrently to gather evidence before planning.
9. **Surgical Plan Editing**: Comments target specific sections with deterministic merge verification.
10. **API Communication**: Client calls `/api/*` endpoints handled by route files, optionally including the rendered design direction block.
11. **Server Processing**: Node server applies security headers, handles CORS, and routes to appropriate handlers.
12. **System Prompt Injection**: LLM streaming builders inject the design direction block into build-mode system prompts.
13. **Runtime Operations**: Runtime gateway manages Docker containers, previews, and terminal sessions.
14. **Desktop Integration**: Electron IPC bridges native operations with the renderer process.
15. **Remote Synchronization**: Desktop client synchronizes workspace snapshots with the remote server.
16. **Stream Recovery**: If a Codex stream ends without a terminal event, the client emits a visible recovery progress event and polls the server journal before giving up.

**Section sources**
- [app/lib/orchestrator/design-direction.ts:552-581](file://app/lib/orchestrator/design-direction.ts#L552-L581)
- [shared/canonical-request.ts:114-119](file://shared/canonical-request.ts#L114-L119)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)
- [app/lib/quality/static-code-audit.ts:226-531](file://app/lib/quality/static-code-audit.ts#L226-L531)
- [app/components/chat/Chat.client.tsx:470-524](file://app/components/chat/Chat.client.tsx#L470-L524)
- [app/lib/orchestrator/auto-heal-controller.ts:137-152](file://app/lib/orchestrator/auto-heal-controller.ts#L137-L152)
- [app/lib/orchestrator/plan-sections.ts:147-299](file://app/lib/orchestrator/plan-sections.ts#L147-L299)
- [app/lib/.server/llm/plan-research.ts:1-90](file://app/lib/.server/llm/plan-research.ts#L1-L90)
- [server/index.mjs:86-135](file://server/index.mjs#L86-L135)
- [server/runtime-gateway.mjs:420-596](file://server/runtime-gateway.mjs#L420-L596)
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)

## Detailed Component Analysis

### React Application Layer

The React application layer consists of the root layout, entry points, route definitions, and the enhanced orchestration modules.

#### Root Layout and Theme Management

The root layout manages theme attributes, global styles, toast notifications, and application initialization. It sets up the HTML structure with proper metadata and scripts.

Key features:

- Theme store integration for dark/light mode.
- Inline theme script for pre-hydration theme setting.
- Global toast container with custom icons.
- Scroll restoration and script injection.
- Performance metrics collection and WebContainer preboot.

#### Client and Server Entry Points

The client entry hydrates the application using React DOM's hydration API. The server entry renders the React tree to a readable stream and sets cross-origin isolation headers required for WebContainer functionality.

#### Environment Context Augmentation

The load context file augments React Router's `RouterContextProvider` to include Cloudflare environment context. This allows route loaders and actions to access platform-specific environment variables.

```mermaid
classDiagram
class RootLayout {
+links() LinksFunction
+Layout(children) ReactNode
+App() ReactNode
-themeStore
-logStore
}
class ClientEntry {
+hydrateRoot(document, HydratedRouter)
+startTransition(callback)
}
class ServerEntry {
+handleRequest(request, statusCode, headers, context, loadContext)
+renderToReadableStream(element, options)
}
class LoadContext {
+cloudflare BoltCloudflare
}
RootLayout --> ClientEntry : "hydrates"
RootLayout --> ServerEntry : "renders"
LoadContext --> RootLayout : "augments"
```

**Diagram sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/entry.client.tsx:1-9](file://app/entry.client.tsx#L1-L9)
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [load-context.ts:1-18](file://load-context.ts#L1-L18)

**Section sources**
- [app/root.tsx:1-157](file://app/root.tsx#L1-L157)
- [app/entry.client.tsx:1-9](file://app/entry.client.tsx#L1-L9)
- [app/entry.server.tsx:1-39](file://app/entry.server.tsx#L1-L39)
- [load-context.ts:1-18](file://load-context.ts#L1-L18)

### Design Direction Orchestration

The design direction module is a dedicated orchestration layer that converts prompt and project context into a locked visual identity. It is consumed by chat flows, canonical request serialization, and LLM system prompt construction.

Key responsibilities:

- Generate deterministic layouts, typography, palettes, shapes, backgrounds, motion, and density.
- Apply domain affinity so similar projects receive compatible but nonidentical directions.
- Honor explicit user color swatches when present.
- Persist the locked identity under `codeart.designDirection.v1`.
- Upgrade weak identities when prompt detail increases.
- Provide read-only access for synthetic turns.
- Render a strict `<design_direction locked="true">` block for downstream consumption.

The rendered block now describes hard-coded colors outside the token layer as discouraged rather than forbidden, and notes that an untouched scaffold palette is corrected automatically. This wording aligns with the advisory severity applied to most design-adherence checks.

```mermaid
flowchart TD
Resolve["resolveDesignDirectionForProject"]
Generate["generateDesignDirection"]
Store["readStore / writeStore"]
Render["renderDesignDirectionBlock"]
Canonical["serializeCanonicalRequest"]
SystemPrompt["stream-text system prompt"]
Resolve --> Store
Resolve --> Generate
Generate --> Store
Store --> Resolve
Generate --> Render
Render --> Canonical
Canonical --> SystemPrompt
```

**Diagram sources**
- [app/lib/orchestrator/design-direction.ts:388-473](file://app/lib/orchestrator/design-direction.ts#L388-L473)
- [app/lib/orchestrator/design-direction.ts:479-501](file://app/lib/orchestrator/design-direction.ts#L479-L501)
- [app/lib/orchestrator/design-direction.ts:552-581](file://app/lib/orchestrator/design-direction.ts#L552-L581)
- [shared/canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)

**Section sources**
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [shared/canonical-request.ts:114-119](file://shared/canonical-request.ts#L114-L119)
- [shared/canonical-request.ts:145-188](file://shared/canonical-request.ts#L145-L188)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)

### Static Code Audit and Quality Gate

The static code audit system provides comprehensive design adherence enforcement through pattern matching and scope-based analysis.

Key audit codes include:

- `ts-suppression`: Detects `@ts-nocheck` / `@ts-ignore` suppressions.
- `unwired-control`: Finds interactive controls not wired to the design system.
- `placeholder-text`: Identifies placeholder or coming-soon strings.
- `monolithic-app`: Detects monolithic component structures.
- `off-token-color`: Flags colors outside the token layer as warnings.
- `inline-style-override`: Prevents static inline style overrides as warnings.
- `reimplemented-ui-primitive`: Detects native controls re-implemented while primitives exist as warnings.
- `identity-not-applied`: Verifies the locked identity was applied to the token layer as a blocking error.

```mermaid
flowchart TD
Scan["Source File Scan"]
Patterns["Pattern Matching"]
TokenLayer["Token Layer Check"]
ColorCheck["Advisory Color Validation"]
PrimitiveCheck["Advisory Primitive Check"]
InlineCheck["Advisory Inline Style Check"]
IdentityCheck["Blocking Identity Check"]
ScopeCheck["Scope Validation"]
Issues["Quality Issues"]
AutoHeal["Auto-Heal Formatting"]
Scan --> Patterns
Patterns --> TokenLayer
TokenLayer --> ColorCheck
ColorCheck --> PrimitiveCheck
PrimitiveCheck --> InlineCheck
InlineCheck --> IdentityCheck
IdentityCheck --> ScopeCheck
ScopeCheck --> Issues
Issues --> AutoHeal
```

**Diagram sources**
- [app/lib/quality/static-code-audit.ts:226-531](file://app/lib/quality/static-code-audit.ts#L226-L531)

The advisory/blocking split is enforced in `formatStaticAuditForAutoHeal`. Structural errors and missing token-layer application remain blocking; component-level design-adherence deviations are advisory and excluded from the automated repair diagnostic. This keeps normal builds fast and predictable while still correcting scaffold token layers.

**Section sources**
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)
- [app/lib/orchestrator/unified-build-pipeline.ts:170-226](file://app/lib/orchestrator/unified-build-pipeline.ts#L170-L226)

### Silent Auto-Heal Controller

The silent auto-heal controller decides whether another repair round is warranted, prevents duplicate loops, and produces surgical prompts for blocking issues.

Key behaviors:

- Reject empty diagnostics.
- Require a fresh verification token when supplied.
- Fail closed on stale or invalid tokens.
- Respect maximum attempt limits.
- Detect repeated identical diagnostics.
- Escalate to a stronger model on later attempts.
- Build prompts that restrict edits to referenced files.

```mermaid
flowchart TD
Input["Diagnostic Input"]
Empty["Empty Diagnostic"]
Verification["Verification Token"]
Attempts["Attempt Counter"]
Signature["Error Signature"]
Decision["Should Heal Decision"]
Prompt["Surgical Prompt"]
Input --> Empty
Empty --> Decision
Input --> Verification
Verification --> Attempts
Attempts --> Signature
Signature --> Decision
Decision --> Prompt
```

**Diagram sources**
- [app/lib/orchestrator/auto-heal-controller.ts:51-135](file://app/lib/orchestrator/auto-heal-controller.ts#L51-L135)
- [app/lib/orchestrator/auto-heal-controller.ts:137-152](file://app/lib/orchestrator/auto-heal-controller.ts#L137-L152)

Because `formatStaticAuditForAutoHeal` now passes only blocking findings, the generated prompt focuses on fixing those specific issues rather than enforcing every component-level design preference.

**Section sources**
- [app/lib/orchestrator/auto-heal-controller.ts:1-153](file://app/lib/orchestrator/auto-heal-controller.ts#L1-L153)

### Enhanced Infrastructure Failure Policy

The updated policy treats infrastructure failures differently from code defects. When the isolated runtime engine is unavailable, the build banner becomes ready, a toast warning explains the situation, and a timeline narration records the reason. The auto-heal decision is then rejected before any repair turn is dispatched.

Phase 15 follow-up details include:

- Cancelled builds skip the post-build quality gate.
- Every build error path clears the build banner.
- A failed or disconnected build must never leave the UI frozen.
- Stream recovery emits a visible progress event before bounded polling.
- Repeated diagnostic turns with zero file changes are prevented by distinguishing infrastructure unavailability from actionable code issues.
- The guard sits before the heal dispatch decision so unavailable browser audits cannot be mistaken for fixable code errors.

**Section sources**
- [app/components/chat/Chat.client.tsx:470-524](file://app/components/chat/Chat.client.tsx#L470-L524)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)
- [tests/unit/phase15-build-stuck-state.spec.ts:1-68](file://tests/unit/phase15-build-stuck-state.spec.ts#L1-L68)

### Plan Research Subsystem

The plan research subsystem implements a sophisticated investigation framework with three specialized agents that operate concurrently.

Agent capabilities:

- **Workspace Investigator**: Reads-only workspace snapshot analysis with path validation.
- **Domain Researcher**: Live web research synthesis with evidence tracking.
- **Technical Benchmark Researcher**: Current technical fact gathering with version sensitivity.

The system includes:

- Defensive JSON parsing with malformed input handling.
- Bounded summaries (1200 chars per finding, 6000 chars total).
- Evidence validation against known paths or URLs.
- Timeout handling with soft failure degradation.
- Explicit reporting of failed/skipped investigations.

**Section sources**
- [app/lib/orchestrator/plan-research-contract.ts:1-315](file://app/lib/orchestrator/plan-research-contract.ts#L1-L315)
- [app/lib/.server/llm/plan-research.ts:1-90](file://app/lib/.server/llm/plan-research.ts#L1-L90)

### Surgical Plan Editing System

The surgical plan editing system ensures precise, verifiable plan modifications through section-scoped operations.

Core components:

- **Section Parser**: Handles fenced code blocks and generates deterministic IDs.
- **Revision Prompt Builder**: Creates narrow prompts with strict scope rules.
- **Section Merger**: Performs deterministic splice operations with byte-for-byte verification.
- **Route Handler**: Manages preview and commit modes with stale revision protection.

Security features:

- Server-side verification prevents forged section lists.
- Stale base revision detection prevents rewriting wrong text.
- Byte-for-byte proof ensures untouched sections remain unchanged.
- Bounded retry limits prevent infinite loops.

**Section sources**
- [app/lib/orchestrator/plan-sections.ts:1-299](file://app/lib/orchestrator/plan-sections.ts#L1-L299)
- [app/routes/api.plan.section.ts:1-302](file://app/routes/api.plan.section.ts#L1-L302)

### Backend Server Layer

The Node.js server handles HTTP requests, serves static assets, proxies previews, and manages runtime operations.

#### Request Processing Pipeline

The server processes requests through a well-defined pipeline:

1. Apply security headers.
2. Handle desktop CORS requests.
3. Check for published app requests.
4. Handle preview requests.
5. Serve static assets.
6. Route to React Router handler.

#### Security Headers and CORS

The server applies comprehensive security headers including content type options, referrer policy, permissions policy, and frame options. Desktop CORS handling allows requests from Electron clients and localhost origins.

#### Preview Proxy System

The preview proxy system handles application previews running in Docker containers. It resolves host ports, sanitizes headers, rewrites URLs, and manages WebSocket connections for terminal sessions.

```mermaid
flowchart TD
Request["HTTP Request"]
Security["Apply Security Headers"]
Cors["Handle Desktop CORS"]
Published["Check Published App"]
Preview["Handle Preview Request"]
Static["Serve Static Assets"]
Router["Route to React Router"]
Error["Handle Errors"]
Request --> Security
Security --> Cors
Cors --> Published
Published --> Preview
Preview --> Static
Static --> Router
Router --> Error
```

**Diagram sources**
- [server/index.mjs:137-210](file://server/index.mjs#L137-L210)

**Section sources**
- [server/index.mjs:1-210](file://server/index.mjs#L1-L210)

### Runtime Gateway

The runtime gateway manages Docker containers, preview proxying, and terminal WebSocket connections.

#### Container Management

The gateway creates deterministic container names based on owner keys and workspace IDs. It resolves host ports for containerized applications and manages container lifecycle operations.

#### Preview Request Handling

Preview requests are resolved by parsing URLs and referer headers. The gateway forwards requests to containerized applications, rewrites URLs for proper base paths, and injects inspector scripts.

#### Terminal WebSocket Gateway

The terminal gateway establishes WebSocket connections to Docker containers, manages PTY sessions, and handles terminal resize events. It supports both Python-based PTY and shell fallback modes.

```mermaid
sequenceDiagram
participant Client as "Client"
participant Gateway as "Runtime Gateway"
participant Docker as "Docker Engine"
participant Container as "Application Container"
Client->>Gateway : Preview Request
Gateway->>Gateway : Resolve Owner
Gateway->>Docker : Get Host Port
Docker-->>Gateway : Host Port
Gateway->>Container : Forward Request
Container-->>Gateway : Response
Gateway-->>Client : Rewritten Response
```

**Diagram sources**
- [server/runtime-gateway.mjs:420-596](file://server/runtime-gateway.mjs#L420-L596)

**Section sources**
- [server/runtime-gateway.mjs:1-800](file://server/runtime-gateway.mjs#L1-L800)

### Desktop Client Layer

The Electron desktop client provides native capabilities and workspace management.

#### IPC Handler Registration

The main process registers secure IPC handlers that validate the sender is from the trusted renderer process. Handlers manage API keys, authentication, workspace operations, and Codex execution.

#### Workspace Synchronization

Workspace synchronization compares local and server snapshots, plans changes, and applies updates safely. It handles conflicts, deletions, and maintains binding state between local and remote workspaces.

#### Asset Serving and Request Routing

In production, the desktop client serves built assets and routes requests through the React Router handler. In development, it proxies to the Vite development server.

```mermaid
stateDiagram-v2
[*] --> Initializing
Initializing --> Ready : "App Ready"
Ready --> Connected : "Connect to Server"
Ready --> Disconnected : "Disconnect"
Connected --> Syncing : "Sync Workspace"
Syncing --> Connected : "Sync Complete"
Syncing --> Conflict : "Conflicts Detected"
Conflict --> Connected : "Resolve Conflicts"
Disconnected --> Connected : "Reconnect"
Connected --> [*] : "Quit"
Disconnected --> [*] : "Quit"
```

**Diagram sources**
- [electron/main/index.ts:109-459](file://electron/main/index.ts#L109-L459)

**Section sources**
- [electron/main/index.ts:1-652](file://electron/main/index.ts#L1-L652)

## Dependency Analysis

The system has clear dependency boundaries between layers.

```mermaid
graph TB
subgraph "Frontend Dependencies"
React["React 19"]
Router["React Router 8"]
Vite["Vite 8"]
UnoCSS["UnoCSS"]
Stores["Nanostores/Zustand"]
DesignDirection["Design Direction Module"]
StaticAudit["Static Code Audit"]
AutoHeal["Silent Auto-Heal Controller"]
PlanSections["Plan Sections Manager"]
PlanResearch["Plan Research Contract"]
end
subgraph "Backend Dependencies"
Express["@react-router/node"]
Ws["WebSocket Server"]
Pg["PostgreSQL Client"]
Mime["Mime Types"]
StreamText["LLM Stream Builder"]
end
subgraph "Desktop Dependencies"
Electron["Electron 44"]
Log["electron-log"]
Store["electron-store"]
Updater["electron-updater"]
end
subgraph "Shared Dependencies"
Dotenv["dotenv"]
Zod["Zod Validation"]
Isbot["isbot Detection"]
Canonical["Canonical Request Serializer"]
end
React --> Router
Router --> Vite
Vite --> UnoCSS
Router --> Stores
DesignDirection --> Canonical
StaticAudit --> DesignDirection
StaticAudit --> AutoHeal
AutoHeal --> PlanSections
PlanResearch --> Canonical
Express --> Ws
Express --> Pg
Electron --> Log
Electron --> Store
Electron --> Updater
Express --> Dotenv
Router --> Isbot
StreamText --> Canonical
```

**Diagram sources**
- [package.json:64-218](file://package.json#L64-L218)
- [app/lib/orchestrator/design-direction.ts:1-612](file://app/lib/orchestrator/design-direction.ts#L1-L612)
- [app/lib/quality/static-code-audit.ts:1-531](file://app/lib/quality/static-code-audit.ts#L1-L531)
- [app/lib/orchestrator/auto-heal-controller.ts:1-153](file://app/lib/orchestrator/auto-heal-controller.ts#L1-L153)
- [app/lib/orchestrator/plan-sections.ts:1-299](file://app/lib/orchestrator/plan-sections.ts#L1-L299)
- [app/lib/orchestrator/plan-research-contract.ts:1-315](file://app/lib/orchestrator/plan-research-contract.ts#L1-L315)
- [shared/canonical-request.ts:114-189](file://shared/canonical-request.ts#L114-L189)
- [app/lib/.server/llm/stream-text.ts:267-270](file://app/lib/.server/llm/stream-text.ts#L267-L270)

### Build and Development Dependencies

The project uses modern tooling for development and production:

- **Development**: Vite with React Router plugin, UnoCSS, and browser polyfills.
- **Testing**: Vitest for unit tests, Playwright for E2E tests.
- **TypeScript**: Full type checking across all environments.
- **Linting**: ESLint with Prettier for code formatting.
- **Packaging**: Electron Builder for cross-platform desktop builds.

**Section sources**
- [package.json:169-218](file://package.json#L169-L218)

## Performance Considerations

The system implements several performance optimizations:

### Bundle Optimization

- Manual chunk splitting for React, AI SDK, UI libraries, editor, and terminal dependencies.
- CSS code splitting for modular styles.
- Pre-bundling frequently used dependencies.
- Warmup configuration for critical client files.

### Runtime Optimizations

- WebContainer prebooting in background.
- Background refresh for authentication sessions.
- Performance metrics collection and Web Vitals observation.
- Frame rate monitoring and performance tracking.
- Deterministic design direction generation avoids repeated randomization and expensive regeneration when a stored identity exists.
- Concurrent plan research agents reduce planning latency.
- Scoped static code audit limits analysis to changed files only.
- Advisory design-adherence classification prevents unnecessary full-screen auto-heals.
- Infrastructure guards prevent wasted repair turns when the runtime engine is unavailable.
- Stream recovery emits visible progress before bounded polling instead of leaving the UI frozen.

### Server Optimizations

- Static asset caching with immutable headers for assets.
- WebSocket gateway for real-time communication.
- Connection pooling for database operations.
- Graceful shutdown with resource cleanup.
- Bounded timeouts for plan research operations.

### Desktop Optimizations

- Lazy loading of server build in production.
- Secure IPC validation to prevent unauthorized calls.
- Efficient workspace snapshot comparison and diffing.

## Troubleshooting Guide

### Common Issues and Solutions

#### Development Server Problems

- **Chrome 129 Compatibility**: The development server detects Chrome 129 and redirects to a compatibility message. Use Chrome Canary for development.
- **Optimize Dep Outdated**: Pre-bundled dependencies prevent invalidation issues during first page load.
- **Worker Script Issues**: Cross-Origin-Embedder-Policy header ensures worker scripts can load properly.

#### Design Direction Persistence Issues

- **Private Mode Storage**: When localStorage is unavailable, design direction degrades to per-turn generation instead of failing.
- **Weak Prompt Upgrade**: Short initial prompts are regenerated once a longer prompt arrives.
- **Explicit Reset**: Removing the stored entry forces regeneration on the next resolution.
- **Storage Key Version**: The module uses `codeart.designDirection.v1`; schema changes should increment the version rather than mutate existing entries.

#### Static Code Audit Issues

- **False Positives**: Use `codeart-keep-color:` comments with reasons to opt out of color validation when genuinely necessary.
- **Scope Limitations**: Design rules only run on files touched during the current turn to avoid retroactive changes.
- **Token Layer Recognition**: Ensure CSS custom properties are defined in recognized token layer files.
- **UI Primitive Detection**: The system scans for `src/components/ui/` directory to identify existing primitives.
- **Advisory Severity**: Off-token-color, inline-style-override, and reimplemented-ui-primitive are warnings and do not block the build.
- **Blocking Severity**: Only `identity-not-applied` among design-adherence checks blocks completion.
- **Auto-Heal Filtering**: The silent repair loop receives only blocking findings, so advisory warnings will not trigger a full rewrite.

#### Silent Auto-Heal Issues

- **No Healing Triggered**: Advisory design-adherence warnings are intentionally excluded from the repair diagnostic.
- **Duplicate Diagnostics**: Repeated identical blocking diagnostics stop further healing attempts.
- **Stale Verification Tokens**: A heal attempt requires a fresh verification token.
- **Maximum Attempts**: Healing stops after the configured attempt limit.
- **Prompt Scope**: The model is instructed to make minimal, file-scoped edits rather than restyle unrelated screens.
- **Infrastructure Unavailable**: When the isolated runtime engine is stopped, the UI shows a ready banner, toast warning, and timeline narration instead of attempting repair.

#### Infrastructure Failure Handling

- **Stopped Container**: A browser audit marked unavailable does not trigger auto-heal.
- **Cancelled Build**: Exit code 130 skips the post-build quality gate.
- **Failed Build Banner**: Every error path must call `clearBuildStage()` after showing the toast.
- **Stream Recovery**: A visible stream-recovery progress event appears before the bounded polling loop starts.
- **Zero File Changes**: Repeated diagnostic turns are blocked when the underlying issue is infrastructure rather than editable code.

#### Plan Research Issues

- **Agent Selection**: The planner may select zero agents if research wouldn't change the plan.
- **Timeout Handling**: Individual agents have 12-second timeouts; failures degrade gracefully.
- **Evidence Validation**: Workspace investigator only accepts paths present in the snapshot.
- **Summary Limits**: Findings are capped at 1200 characters per finding and 6000 characters total.

#### Surgical Plan Editing Issues

- **Stale Revisions**: Base revision mismatches require reloading the plan.
- **Section Validation**: Model responses must start with the correct heading level and contain only one section.
- **Byte Verification**: Any unintended changes to other sections cause the merge to fail.
- **Retry Limits**: Maximum 2 attempts for section revision to prevent infinite loops.

#### Desktop Client Issues

- **Workspace Directory Selection**: Ensure the selected directory is absolute and accessible.
- **Remote Server Connection**: Verify HTTPS protocol and valid credentials.
- **IPC Validation Errors**: Only renderer process from trusted origin can call IPC handlers.

#### Preview and Runtime Issues

- **Container Port Resolution**: Docker must be installed and running for preview functionality.
- **Loopback Bridge**: Automatic bridge creation handles localhost binding issues.
- **Terminal Resize**: WebSocket resize commands maintain terminal dimensions.

#### Authentication and Security

- **CORS Configuration**: Desktop clients require specific headers for API access.
- **Session Management**: Cookies and tokens are validated for preview access.
- **Security Headers**: All responses include security headers for protection.

**Section sources**
- [vite.config.ts:254-278](file://vite.config.ts#L254-L278)
- [app/lib/orchestrator/design-direction.ts:534-544](file://app/lib/orchestrator/design-direction.ts#L534-L544)
- [app/lib/orchestrator/design-direction.ts:558-581](file://app/lib/orchestrator/design-direction.ts#L558-L581)
- [app/lib/quality/static-code-audit.ts:74-78](file://app/lib/quality/static-code-audit.ts#L74-L78)
- [app/lib/quality/static-code-audit.ts:189-191](file://app/lib/quality/static-code-audit.ts#L189-L191)
- [app/lib/quality/static-code-audit.ts:491-531](file://app/lib/quality/static-code-audit.ts#L491-L531)
- [app/components/chat/Chat.client.tsx:470-524](file://app/components/chat/Chat.client.tsx#L470-L524)
- [app/lib/orchestrator/auto-heal-controller.ts:137-152](file://app/lib/orchestrator/auto-heal-controller.ts#L137-L152)
- [app/lib/desktop/codex-client.ts:1076-1121](file://app/lib/desktop/codex-client.ts#L1076-L1121)
- [tests/unit/phase15-build-stuck-state.spec.ts:15-67](file://tests/unit/phase15-build-stuck-state.spec.ts#L15-L67)
- [app/lib/orchestrator/plan-research-contract.ts:46-54](file://app/lib/orchestrator/plan-research-contract.ts#L46-L54)
- [app/lib/orchestrator/plan-sections.ts:297-299](file://app/lib/orchestrator/plan-sections.ts#L297-L299)
- [app/routes/api.plan.section.ts:121-127](file://app/routes/api.plan.section.ts#L121-L127)
- [electron/main/index.ts:75-107](file://electron/main/index.ts#L75-L107)
- [server/index.mjs:86-135](file://server/index.mjs#L86-L135)

## Conclusion

Code.Art's system architecture provides a robust foundation for an AI-powered development workspace. The three-layer design with clear separation between frontend, backend, and desktop client enables scalability and maintainability.

Key architectural strengths include:

- **Modular Design**: Clear boundaries between layers with well-defined interfaces.
- **Deterministic Visual Identity**: Per-project design direction generation produces stable, reproducible visual output while still allowing domain-appropriate diversity.
- **Advisory Design Adherence Enforcement**: Component-level stylistic drifts are reported as warnings so builds complete quickly, while missing token-layer application remains a blocking error.
- **Filtered Auto-Heal Loop**: Only blocking findings reach the silent repair turn, and prompts request minimal, file-scoped edits.
- **Infrastructure Failure Policy**: Stopped containers and unavailable runtime engines surface actionable banners, toast warnings, and timeline entries instead of triggering repeated diagnostic turns with zero file changes.
- **Intelligent Planning**: Enhanced plan research subsystem with three specialized agents provides evidence-based planning with bounded contexts and concurrent execution.
- **Surgical Plan Editing**: Section-based management with deterministic merge operations ensures precise, verifiable plan modifications.
- **Resilient Stream Recovery**: Visible progress events and bounded polling prevent frozen UI states when Codex streams disconnect.
- **Flexible Deployment**: Support for web, cloud workers, and desktop environments.
- **Security Focus**: Comprehensive security headers, CORS handling, and IPC validation.
- **Performance Optimization**: Bundle splitting, caching strategies, runtime optimizations, deterministic storage-backed generation, bounded research operations, advisory-driven healing, and infrastructure guards.
- **Developer Experience**: Hot reload, debugging support, and comprehensive testing infrastructure.

The system successfully balances complexity with usability, providing powerful features while maintaining clean architectural principles. The file-based routing, SSR setup, cross-platform considerations, deterministic design direction pipeline, advisory versus blocking static code audit, filtered auto-heal loop, infrastructure failure policy, enhanced plan research subsystem, resilient stream recovery, and surgical plan editing capabilities demonstrate mature engineering practices suitable for enterprise-scale applications.