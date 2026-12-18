# Project Operations API

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [api.projects.ts](file://app/routes/api.projects.ts)
- [project-db-provisioning.ts](file://app/lib/.server/runtime/project-db-provisioning.ts)
- [api.project-db.ts](file://app/routes/api.project-db.ts)
- [api.project-db.env.ts](file://app/routes/api.project-db.env.ts)
- [unified-build-pipeline.ts](file://app/lib/orchestrator/unified-build-pipeline.ts)
- [selectStarterTemplate.ts](file://app/utils/selectStarterTemplate.ts)
- [domain-starter-library.ts](file://app/lib/templates/domain-starter-library.ts)
- [domain-app-templates.ts](file://app/lib/templates/domain-app-templates.ts)
- [StarterTemplateImport.client.tsx](file://app/components/chat/StarterTemplateImport.client.tsx)
- [projectCommands.ts](file://app/utils/projectCommands.ts)
- [fileUtils.ts](file://app/utils/fileUtils.ts)
- [api.vercel-deploy.ts](file://app/routes/api.vercel-deploy.ts)
- [analyze-bundle.js](file://scripts/analyze-bundle.js)
- [performance.yaml](file://.github/workflows/performance.yaml)
</cite>

## Update Summary
**Changes Made**
- Added comprehensive documentation for the new domain-aware starter template system
- Updated project initialization and template import flow sections with domain detection
- Enhanced build orchestration section to include domain-specific scaffolding
- Added new architecture diagrams showing domain detection and template selection
- Updated dependency analysis to include new domain template libraries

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
This document provides detailed API documentation for project-level operations, including project creation, configuration management, dependency handling, and build orchestration. It explains project templates, configuration schemas, validation rules, and the end-to-end lifecycle from initialization to deployment preparation. The guidance is grounded in the repository's server routes, runtime provisioning utilities, and build scripts.

**Updated** The system now includes a domain-aware starter template system that automatically detects project domains (e-commerce, SaaS dashboard, landing page, portfolio, internal tool, booking app, content platform) and generates appropriate scaffolding based on semantic analysis of user prompts.

## Project Structure
The project uses a React Router file-based routing structure under app/routes for API endpoints, with shared runtime logic in app/lib and utilities in app/utils. Build and performance tooling live at the repository root and in scripts.

```mermaid
graph TB
subgraph "API Routes"
A["app/routes/api.projects.ts"]
B["app/routes/api.project-db.ts"]
C["app/routes/api.project-db.env.ts"]
D["app/routes/api.vercel-deploy.ts"]
end
subgraph "Runtime & Orchestration"
E["app/lib/.server/runtime/project-db-provisioning.ts"]
F["app/lib/orchestrator/unified-build-pipeline.ts"]
G["app/lib/templates/domain-starter-library.ts"]
H["app/lib/templates/domain-app-templates.ts"]
end
subgraph "Utilities"
I["app/utils/selectStarterTemplate.ts"]
J["app/utils/projectCommands.ts"]
K["app/utils/fileUtils.ts"]
end
subgraph "Build & CI"
L["package.json"]
M["scripts/analyze-bundle.js"]
N[".github/workflows/performance.yaml"]
end
A --> E
B --> E
C --> E
D --> K
F --> G
F --> H
F --> I
G --> H
L --> M
N --> L
```

**Diagram sources**
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)
- [api.project-db.ts:34-112](file://app/routes/api.project-db.ts#L34-L112)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)
- [project-db-provisioning.ts:242-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L242-L332)
- [unified-build-pipeline.ts:41-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L41-L79)
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [domain-app-templates.ts:1-800](file://app/lib/templates/domain-app-templates.ts#L1-L800)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)
- [projectCommands.ts:1-50](file://app/utils/projectCommands.ts#L1-L50)
- [fileUtils.ts:88-121](file://app/utils/fileUtils.ts#L88-L121)
- [package.json:1-247](file://package.json#L1-L247)
- [analyze-bundle.js:90-138](file://scripts/analyze-bundle.js#L90-L138)
- [performance.yaml:1-59](file://.github/workflows/performance.yaml#L1-L59)

**Section sources**
- [package.json:1-247](file://package.json#L1-L247)
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)
- [api.project-db.ts:34-112](file://app/routes/api.project-db.ts#L34-L112)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)
- [project-db-provisioning.ts:242-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L242-L332)
- [unified-build-pipeline.ts:41-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L41-L79)
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [domain-app-templates.ts:1-800](file://app/lib/templates/domain-app-templates.ts#L1-L800)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)
- [projectCommands.ts:1-50](file://app/utils/projectCommands.ts#L1-L50)
- [fileUtils.ts:88-121](file://app/utils/fileUtils.ts#L88-L121)
- [analyze-bundle.js:90-138](file://scripts/analyze-bundle.js#L90-L138)
- [performance.yaml:1-59](file://.github/workflows/performance.yaml#L1-L59)

## Core Components
- Project CRUD API: Create, list, update, and delete projects with Zod validation and database checks.
- Project Database Provisioning: Idempotent provisioning, environment sync, and workspace .env management.
- Environment Management: Read/write workspace .env with protected managed keys.
- **Domain-Aware Template System**: Semantic prompt analysis for automatic domain detection and scaffold generation.
- Build Orchestration: Starter seeding decision, framework detection, and bundle analysis.
- Template Import: Selecting starter templates and generating initial chat messages and files.

**Section sources**
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)
- [project-db-provisioning.ts:199-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L199-L332)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [unified-build-pipeline.ts:41-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L41-L79)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)

## Architecture Overview
The project operations flow integrates API routes, runtime provisioning, and build orchestration with domain-aware template selection. Requests are validated, persisted or provisioned, then wired into the workspace environment for builds and deployments using semantically detected project scaffolds.

```mermaid
sequenceDiagram
participant Client as "Client"
participant ProjectsAPI as "api.projects.ts"
participant DB as "Persistence Layer"
participant Provision as "project-db-provisioning.ts"
participant EnvAPI as "api.project-db.env.ts"
participant Build as "unified-build-pipeline.ts"
participant DomainDetect as "detectProjectDomain()"
participant DomainLibrary as "getDomainStarterFiles()"
participant Templates as "selectStarterTemplate.ts"
Client->>ProjectsAPI : POST /projects (create)
ProjectsAPI->>DB : createUserProject()
DB-->>ProjectsAPI : project
ProjectsAPI-->>Client : { project }
Client->>EnvAPI : POST /api/project-db/env (set variables)
EnvAPI->>Provision : writeWorkspaceEnvVars()
Provision-->>EnvAPI : ok
Client->>Build : resolveUnifiedStarterFiles()
Build->>Templates : selectStarterTemplate()
Templates-->>Build : template + title
Build->>DomainDetect : detectProjectDomain(message)
DomainDetect-->>Build : domain type
Build->>DomainLibrary : getDomainStarterFiles(domain, rtl, title)
DomainLibrary-->>Build : domain-specific files
Build-->>Client : shouldSeed + files + domain
```

**Diagram sources**
- [api.projects.ts:40-84](file://app/routes/api.projects.ts#L40-L84)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)
- [project-db-provisioning.ts:276-322](file://app/lib/.server/runtime/project-db-provisioning.ts#L276-L322)
- [unified-build-pipeline.ts:55-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L55-L79)
- [domain-starter-library.ts:181-255](file://app/lib/templates/domain-starter-library.ts#L181-L255)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)

## Detailed Component Analysis

### Project Creation and Lifecycle API
- Endpoints:
  - GET lists user projects; returns empty array if database is not configured.
  - POST creates a project with name, optional slug, description, and activeChatId.
  - PATCH updates name and description by id.
  - DELETE removes a project by id (query param or body).
- Validation:
  - Zod schemas enforce required fields and length constraints.
- Error Handling:
  - Returns structured error objects with status codes for invalid input, missing id, and internal errors.
  - Uses ChatRepoError mapping for domain-specific statuses.

```mermaid
flowchart TD
Start(["Request Received"]) --> CheckDB["Check DB Configured?"]
CheckDB --> |No| ReturnEmpty["Return { projects: [] }"]
CheckDB --> |Yes| Auth["Require Authenticated User"]
Auth --> Method{"Method?"}
Method --> |POST| ValidateCreate["Validate createProjectSchema"]
ValidateCreate --> |Invalid| Err400["{ error: true, message } 400"]
ValidateCreate --> |Valid| CreateUser["createUserProject()"]
CreateUser --> Ok201["{ project } 201"]
Method --> |PATCH| ValidatePatch["Validate patchProjectSchema"]
ValidatePatch --> |Invalid| Err400
ValidatePatch --> |Valid| UpdateUser["updateUserProject()"]
UpdateUser --> Ok200["{ project } 200"]
Method --> |DELETE| GetId["Extract projectId"]
GetId --> |Missing| Err400
GetId --> |Present| DeleteUser["deleteUserProject()"]
DeleteUser --> Ok200["{ ok: true }"]
Method --> |Other| Err405["{ error: true, message } 405"]
```

**Diagram sources**
- [api.projects.ts:27-117](file://app/routes/api.projects.ts#L27-L117)

**Section sources**
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)

### Project Database Provisioning and Workspace Environment
- Provisioning:
  - Idempotent provisioning ensures same owner/project returns the same instance without rotation.
  - Requires secret vault configuration; otherwise throws a specific error.
- Environment Sync:
  - Writes DATABASE_URL, CODEART_DB_PROJECT_ID, CODEART_DB_PROJECT_TOKEN, and VITE_* variables into workspace .env.
  - Managed keys are server-owned and cannot be overwritten by clients.
- Schema and Permissions:
  - Creates tenant schema and grants permissions to the tenant user.

```mermaid
flowchart TD
PStart(["Provision Request"]) --> VaultCheck{"Secret Vault Configured?"}
VaultCheck --> |No| ThrowErr["Throw ProjectDatabaseUnavailableError"]
VaultCheck --> |Yes| Registry["Registry.findByProject()"]
Registry --> Exists{"Existing Instance?"}
Exists --> |Yes| ReturnInstance["Return existing instance"]
Exists --> |No| CreateTenant["CREATE SCHEMA + GRANT"]
CreateTenant --> BuildDSN["buildTenantDsn()"]
BuildDSN --> WriteEnv["writeWorkspaceEnvVars()"]
WriteEnv --> Done(["Done"])
```

**Diagram sources**
- [project-db-provisioning.ts:199-248](file://app/lib/.server/runtime/project-db-provisioning.ts#L199-L248)
- [project-db-provisioning.ts:276-322](file://app/lib/.server/runtime/project-db-provisioning.ts#L276-L322)

**Section sources**
- [project-db-provisioning.ts:199-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L199-L332)
- [api.project-db.ts:34-112](file://app/routes/api.project-db.ts#L34-L112)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)

### Configuration Management and Validation Rules
- Workspace .env:
  - parseEnvFile reads key=value pairs, supports quoted values, ignores comments and blank lines.
  - serializeEnvFile writes safe keys and JSON-stringifies values containing special characters.
  - readWorkspaceEnvVars and writeWorkspaceEnvVars operate on the workspace filesystem via orchestrator.
- Protected Keys:
  - MANAGED_PROTECTED_KEYS prevents client overrides for server-managed database credentials.

```mermaid
classDiagram
class EnvManager {
+parseEnvFile(content) Record<string,string>
+serializeEnvFile(vars) string
+readWorkspaceEnvVars(ownerKey, workspaceId, env) Promise<Record<string,string>>
+writeWorkspaceEnvVars(ownerKey, workspaceId, vars, env) Promise<void>
}
class ProtectedKeys {
+MANAGED_PROTECTED_KEYS Set<string>
}
EnvManager --> ProtectedKeys : "validates managed keys"
```

**Diagram sources**
- [project-db-provisioning.ts:218-260](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L260)
- [project-db-provisioning.ts:262-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L262-L283)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)

**Section sources**
- [project-db-provisioning.ts:218-283](file://app/lib/.server/runtime/project-db-provisioning.ts#L218-L283)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)

### Domain-Aware Starter Template System
**New** The system now includes intelligent domain detection that analyzes user prompts to determine the appropriate project scaffold.

- Domain Detection:
  - Analyzes bilingual prompts (Persian/English) using weighted regex patterns.
  - Supports 7 project domains: saas_dashboard, ecommerce, landing_page, portfolio, internal_tool, booking_app, content_platform.
  - Falls back to general starter for ambiguous prompts.
- Template Generation:
  - Each domain has specialized application shells with working state and business logic.
  - Shared infrastructure comes from CodeArt starter base files.
  - RTL support with Persian localization built-in.
- Confidence Thresholds:
  - Domains require minimum score of 3 to be selected.
  - Tie-breaking favors more literal/specific domains.

```mermaid
flowchart TD
Prompt["User Prompt"] --> Detect["detectProjectDomain()"]
Detect --> ScoreCalc["Calculate weighted scores"]
ScoreCalc --> Threshold{"Score >= 3?"}
Threshold --> |No| General["Use general starter"]
Threshold --> |Yes| SelectDomain["Select highest scoring domain"]
SelectDomain --> BuildFiles["getDomainStarterFiles()"]
BuildFiles --> BaseFiles["CodeArt base files"]
BuildFiles --> DomainShell["Domain-specific shell"]
BaseFiles --> Result["Final template files"]
DomainShell --> Result
General --> Result
```

**Diagram sources**
- [domain-starter-library.ts:181-255](file://app/lib/templates/domain-starter-library.ts#L181-L255)
- [domain-app-templates.ts:1-800](file://app/lib/templates/domain-app-templates.ts#L1-L800)

**Section sources**
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [domain-app-templates.ts:1-800](file://app/lib/templates/domain-app-templates.ts#L1-L800)

### Dependency Handling and Framework Detection
- Framework Detection:
  - Inspects dependencies object to determine framework (React, Angular, Vue, SvelteKit, Astro, Nuxt, Qwik, Expo, React Native) and build tools (Vite, Webpack, Parcel, Rollup).
- Utility Helpers:
  - fileUtils detects Node.js vs Static projects and suggests setup commands.
  - projectCommands defines ProjectCommands interface and helpers for relative file collection and command prefixing.

```mermaid
flowchart TD
DStart(["Dependencies Object"]) --> DetectFramework["Detect Framework"]
DetectFramework --> FrameworkFound{"Framework Found?"}
FrameworkFound --> |Yes| ReturnFramework["Return framework type"]
FrameworkFound --> |No| DetectTools["Detect Build Tools"]
DetectTools --> ToolsFound{"Tools Found?"}
ToolsFound --> |Yes| ReturnTool["Return tool type"]
ToolsFound --> |No| Default["Default: Unknown"]
```

**Diagram sources**
- [api.vercel-deploy.ts:48-117](file://app/routes/api.vercel-deploy.ts#L48-L117)
- [fileUtils.ts:88-121](file://app/utils/fileUtils.ts#L88-L121)
- [projectCommands.ts:1-50](file://app/utils/projectCommands.ts#L1-L50)

**Section sources**
- [api.vercel-deploy.ts:48-117](file://app/routes/api.vercel-deploy.ts#L48-L117)
- [fileUtils.ts:88-121](file://app/utils/fileUtils.ts#L88-L121)
- [projectCommands.ts:1-50](file://app/utils/projectCommands.ts#L1-L50)

### Build Orchestration and Starter Seeding
- Unified Starter Decision:
  - If chat mode is build and no source files exist, selects a starter template and generates files.
  - **Updated** Now integrates domain detection to provide semantically appropriate scaffolding.
  - Supports RTL detection and title derivation.
- Build Stage Utilities:
  - clearBuildStage resets UI state.
  - hasProjectSourceFiles identifies common source roots (index.html, src/, app/, pages/).

```mermaid
flowchart TD
BStart(["resolveUnifiedStarterFiles"]) --> ModeCheck{"chatMode == 'build'?"}
ModeCheck --> |No| NoSeed["shouldSeed=false, templateName='none'"]
ModeCheck --> |Yes| HasSrc{"hasProjectSourceFiles(existingFilePaths)?"}
HasSrc --> |Yes| NoSeed
HasSrc --> |No| SelectTemplate["selectStarterTemplate(message)"]
SelectTemplate --> Blank{"template == 'blank'?"}
Blank --> |Yes| BlankSeed["shouldSeed=false, templateName='blank'"]
Blank --> |No| DetectDomain["detectProjectDomain(message)"]
DetectDomain --> GetFiles["getDomainStarterFiles(domain, rtl, title)"]
GetFiles --> SeedResult["shouldSeed=true, files, domain"]
```

**Diagram sources**
- [unified-build-pipeline.ts:41-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L41-L79)
- [domain-starter-library.ts:181-255](file://app/lib/templates/domain-starter-library.ts#L181-L255)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)

**Section sources**
- [unified-build-pipeline.ts:41-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L41-L79)
- [domain-starter-library.ts:181-255](file://app/lib/templates/domain-starter-library.ts#L181-L255)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)

### Project Initialization and Template Import Flow
- Template Selection:
  - Generates assistant and setup messages, includes instructions for importing template files.
  - **Updated** Now includes domain-specific scaffolding with working business logic.
- Chat Creation:
  - Creates a chat from messages and persists starter files as a snapshot to ensure restoration after navigation resets.
- File Mapping:
  - Builds folder entries and file entries with content and binary flags.

```mermaid
sequenceDiagram
participant UI as "StarterTemplateImport"
participant Templates as "selectStarterTemplate.ts"
participant DomainLib as "domain-starter-library.ts"
participant Chat as "createChatFromMessages"
participant FS as "Snapshot Files"
UI->>Templates : generateTemplatePrompt()
Templates-->>UI : { assistantMessage, setupMessage, userMessage, files }
UI->>DomainLib : getDomainStarterFiles(domain, rtl, title)
DomainLib-->>UI : domain-specific files
UI->>Chat : createChatFromMessages(db, title, messages)
Chat-->>UI : urlId
UI->>FS : map files to folders + files
FS-->>UI : snapshotFiles
```

**Diagram sources**
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [StarterTemplateImport.client.tsx:60-92](file://app/components/chat/StarterTemplateImport.client.tsx#L60-L92)

**Section sources**
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [StarterTemplateImport.client.tsx:60-92](file://app/components/chat/StarterTemplateImport.client.tsx#L60-L92)

### Versioning and Deployment Preparation
- Versioning:
  - package.json declares version 1.0.0 and engines for Node and pnpm.
- Build and Deploy Scripts:
  - build uses react-router build.
  - deploy runs build then wrangler deploy.
  - Docker targets and electron build scripts are available.
- Performance and Bundle Analysis:
  - CI workflow installs dependencies, runs performance tests, builds, and analyzes bundles against budgets.

```mermaid
flowchart TD
VStart(["Version & Scripts"]) --> Build["pnpm run build"]
Build --> Deploy["pnpm run deploy"]
Deploy --> Analyze["pnpm run perf:analyze"]
Analyze --> Budgets{"Within Budgets?"}
Budgets --> |Yes| Success["✅ All bundles within budget"]
Budgets --> |No| Fail["❌ Exceeded budget"]
```

**Diagram sources**
- [package.json:1-247](file://package.json#L1-L247)
- [analyze-bundle.js:90-138](file://scripts/analyze-bundle.js#L90-L138)
- [performance.yaml:1-59](file://.github/workflows/performance.yaml#L1-L59)

**Section sources**
- [package.json:1-247](file://package.json#L1-L247)
- [analyze-bundle.js:90-138](file://scripts/analyze-bundle.js#L90-L138)
- [performance.yaml:1-59](file://.github/workflows/performance.yaml#L1-L59)

## Dependency Analysis
- API Routes depend on persistence and runtime provisioning modules.
- Runtime provisioning depends on orchestrator filesystem access and environment serialization.
- **Updated** Build orchestration now depends on domain detection library and domain-specific template generators.
- CI pipeline depends on package scripts and bundle analysis script.

```mermaid
graph LR
ProjectsAPI["api.projects.ts"] --> Persistence["persistence layer"]
EnvAPI["api.project-db.env.ts"] --> Provision["project-db-provisioning.ts"]
Provision --> Orchestrator["dockerOrchestrator.fs*"]
BuildPipeline["unified-build-pipeline.ts"] --> Templates["selectStarterTemplate.ts"]
BuildPipeline --> DomainLib["domain-starter-library.ts"]
DomainLib --> DomainTemplates["domain-app-templates.ts"]
BuildPipeline --> FileUtils["fileUtils.ts"]
CI[".github/workflows/performance.yaml"] --> Scripts["package.json scripts"]
Scripts --> Analyzer["scripts/analyze-bundle.js"]
```

**Diagram sources**
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)
- [project-db-provisioning.ts:276-322](file://app/lib/.server/runtime/project-db-provisioning.ts#L276-L322)
- [unified-build-pipeline.ts:41-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L41-L79)
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [domain-app-templates.ts:1-800](file://app/lib/templates/domain-app-templates.ts#L1-L800)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)
- [fileUtils.ts:88-121](file://app/utils/fileUtils.ts#L88-L121)
- [package.json:1-247](file://package.json#L1-L247)
- [analyze-bundle.js:90-138](file://scripts/analyze-bundle.js#L90-L138)
- [performance.yaml:1-59](file://.github/workflows/performance.yaml#L1-L59)

**Section sources**
- [api.projects.ts:1-118](file://app/routes/api.projects.ts#L1-L118)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)
- [project-db-provisioning.ts:276-322](file://app/lib/.server/runtime/project-db-provisioning.ts#L276-L322)
- [unified-build-pipeline.ts:41-79](file://app/lib/orchestrator/unified-build-pipeline.ts#L41-L79)
- [domain-starter-library.ts:1-255](file://app/lib/templates/domain-starter-library.ts#L1-L255)
- [domain-app-templates.ts:1-800](file://app/lib/templates/domain-app-templates.ts#L1-L800)
- [selectStarterTemplate.ts:1-233](file://app/utils/selectStarterTemplate.ts#L1-L233)
- [fileUtils.ts:88-121](file://app/utils/fileUtils.ts#L88-L121)
- [package.json:1-247](file://package.json#L1-L247)
- [analyze-bundle.js:90-138](file://scripts/analyze-bundle.js#L90-L138)
- [performance.yaml:1-59](file://.github/workflows/performance.yaml#L1-L59)

## Performance Considerations
- Use frozen lockfiles in CI to ensure reproducible installs.
- Cache pnpm store across jobs to speed up dependency resolution.
- Run performance tests before building to catch regressions early.
- Analyze bundle sizes post-build and enforce budgets to prevent bloat.
- **Updated** Domain detection uses efficient regex patterns with weighted scoring for fast prompt analysis.

## Troubleshooting Guide
- Project Creation Errors:
  - Invalid payload returns 400 with structured error messages.
  - Missing project id on delete returns 400.
  - Unauthenticated requests are rejected by session middleware.
- Database Provisioning Errors:
  - Secret vault not configured throws a specific error; ensure server-side configuration.
  - Managed environment variables are read-only from the client; use server-side sync.
- **Updated** Domain Detection Issues:
  - Ambiguous prompts fall back to general starter; refine prompts with specific domain keywords.
  - Bilingual detection requires both Persian and English pattern matching.
  - Domain confidence threshold of 3 prevents false positives.
- Build and Deployment Issues:
  - Ensure build directory exists before running bundle analysis.
  - CI failures may indicate exceeded bundle budgets; review analyzer output.

**Section sources**
- [api.projects.ts:40-117](file://app/routes/api.projects.ts#L40-L117)
- [project-db-provisioning.ts:327-332](file://app/lib/.server/runtime/project-db-provisioning.ts#L327-L332)
- [api.project-db.env.ts:94-129](file://app/routes/api.project-db.env.ts#L94-L129)
- [domain-starter-library.ts:181-255](file://app/lib/templates/domain-starter-library.ts#L181-L255)
- [analyze-bundle.js:131-138](file://scripts/analyze-bundle.js#L131-L138)

## Conclusion
The project operations API provides robust endpoints for creating and managing projects, provisioning isolated databases, and synchronizing workspace environments. **Updated** The new domain-aware starter template system intelligently detects project types from user prompts and generates semantically appropriate scaffolding with working business logic. Build orchestration integrates template selection, domain detection, and framework detection to streamline initialization. CI pipelines enforce performance budgets and consistent builds. Together, these components form a cohesive lifecycle from project creation through deployment preparation with intelligent project scaffolding.