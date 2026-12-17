# Deployment Workflow & Process

<cite>
**Referenced Files in This Document**
- [DEPLOY.md](file://DEPLOY.md)
- [install-server.sh](file://deploy/install-server.sh)
- [docker-compose.production.yml](file://docker-compose.production.yml)
- [ci.yaml](file://.github/workflows/ci.yaml)
- [docker.yaml](file://.github/workflows/docker.yaml)
- [preview.yaml](file://.github/workflows/preview.yaml)
- [update-stable.yml](file://.github/workflows/update-stable.yml)
- [api.deploy.publish.ts](file://app/routes/api.deploy.publish.ts)
- [publish-manager.ts](file://app/lib/.server/deployments/publish-manager.ts)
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
This document explains the end-to-end deployment workflow for CodeArt, from local validation through CI, preview deployments, Docker image publishing, and production rollout. It covers pre-deployment validation, build processes, environment preparation, post-deployment verification, state management, progress tracking, error handling, rollback mechanisms, orchestration across platforms, authentication flows, credential management, customization points, monitoring, failure handling, performance optimization, caching strategies, and parallel execution patterns.

## Project Structure
The deployment surface spans several layers:
- GitHub Actions workflows orchestrate testing, preview deployment, Docker publishing, and release promotion.
- A server-side publish API coordinates workspace snapshots, builds, health checks, artifact manifests, domain mapping, and rollback.
- Production infrastructure is defined by Docker Compose with isolated networks, a hardened Docker socket proxy, primary and project databases, application server, and edge reverse proxy.
- A one-click installer prepares secrets, configures environment variables, builds the sandbox image, secures the firewall, starts the stack, and verifies readiness.

```mermaid
graph TB
subgraph "CI and Automation"
CI[".github/workflows/ci.yaml"]
PREVIEW[".github/workflows/preview.yaml"]
DOCKER[".github/workflows/docker.yaml"]
STABLE[".github/workflows/update-stable.yml"]
end
subgraph "Server Runtime"
API["app/routes/api.deploy.publish.ts"]
PM["app/lib/.server/deployments/publish-manager.ts"]
end
subgraph "Production Stack"
COMPOSE["docker-compose.production.yml"]
INSTALLER["deploy/install-server.sh"]
end
CI --> PREVIEW
CI --> DOCKER
PREVIEW --> API
DOCKER --> COMPOSE
INSTALLER --> COMPOSE
API --> PM
PM --> COMPOSE
```

**Diagram sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)

**Section sources**
- [DEPLOY.md:1-107](file://DEPLOY.md#L1-L107)
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)

## Core Components
- CI pipeline validates TypeScript types, linting, tests, and Docker targets.
- Preview workflow builds the app and deploys to Cloudflare Workers per pull request, posting comments and running smoke checks.
- Docker workflow builds multi-arch images and pushes them to GHCR with tags derived from branches and tags.
- Release workflow bumps version, generates changelog, tags releases, updates stable branch, and creates GitHub Releases.
- Publish API enforces ownership, slug uniqueness, snapshot isolation, build execution, artifact validation, database health checks (for fullstack), immutable release records, and rollback support.
- Production compose defines secure networking, database isolation, runtime limits, and readiness endpoints.
- Installer script provisions secrets, configures environment, builds sandbox image, sets firewall rules, starts services, and polls readiness.

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)
- [install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)

## Architecture Overview
The deployment lifecycle integrates CI, preview, Docker publishing, and production orchestration. The publish manager acts as the central orchestrator for workspace snapshots, builds, health checks, artifact manifests, domain mapping, and rollback.

```mermaid
sequenceDiagram
participant Dev as "Developer"
participant GH as "GitHub Actions"
participant CF as "Cloudflare Workers"
participant API as "Publish API"
participant PM as "Publish Manager"
participant DB as "Primary DB"
participant FS as "Filesystem"
participant NGINX as "Nginx/Caddy"
Dev->>GH : Push / PR
GH->>GH : ci.yaml (typecheck, lint, test, docker validate)
GH->>CF : preview.yaml deploy
CF-->>GH : Preview URL
GH->>Dev : Comment with preview URL
GH->>API : POST /api/deploy/publish
API->>PM : publishWorkspaceApp(...)
PM->>FS : Create snapshot + copy workspace
PM->>PM : Build dependencies + run build
PM->>DB : Resolve project DB reference (fullstack)
PM->>PM : Health check staged release
PM->>FS : Write immutable release + manifest
PM->>DB : Record release history
PM-->>API : Deployment record + publicUrl
API-->>Dev : ok + deployment + baseDomain
NGINX->>API : Domain routing
API->>PM : getWorkspaceDeployment()
PM-->>NGINX : Slug -> live release mapping
```

**Diagram sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

## Detailed Component Analysis

### CI Pipeline Validation
- Runs type checking, ESLint, unit tests, uploads coverage artifacts, and validates Docker targets and compose configuration.
- Uses caching for TypeScript compilation and ESLint to speed up repeated runs.

```mermaid
flowchart TD
Start(["PR or push"]) --> Checkout["Checkout code"]
Checkout --> SetupBuild["Setup and build"]
SetupBuild --> CacheTS["Cache TS build info"]
CacheTS --> TypeCheck["Run typecheck"]
TypeCheck --> CacheLint["Cache ESLint"]
CacheLint --> Lint["Run ESLint"]
Lint --> Tests["Run tests"]
Tests --> Coverage["Upload coverage"]
Coverage --> DockerValidate["Validate Docker targets"]
DockerValidate --> ComposeValidate["Validate docker-compose"]
ComposeValidate --> End(["Done"])
```

**Diagram sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)

### Preview Deployment Orchestration
- Triggers on PR events, checks for required Cloudflare secrets, builds the app, deploys via Wrangler, posts a comment with the preview URL, and performs a basic HTTP smoke test.
- On PR close, it marks deployments inactive and removes preview comments.

```mermaid
sequenceDiagram
participant PR as "Pull Request"
participant GH as "GitHub Actions"
participant CF as "Cloudflare"
participant Script as "Preview Script"
PR->>GH : Open/Synchronize/Reopen
GH->>GH : Check secrets
GH->>GH : Setup and build
GH->>CF : Deploy preview environment
CF-->>GH : Deployment URL
GH->>Script : Update PR comment with URL
GH->>Script : Run smoke test
PR->>GH : Close
GH->>GH : Cleanup preview status and comments
```

**Diagram sources**
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)

**Section sources**
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)

### Docker Image Publishing
- Builds multi-architecture images targeting production, pushes to GHCR, and inspects the manifest.
- Tags include latest/stable based on branches, tag refs, short SHA, and ref names.

```mermaid
flowchart TD
Trigger(["Push main/stable or tag"]) --> Checkout["Checkout code"]
Checkout --> Buildx["Set up Docker Buildx"]
Buildx --> Login["Login to GHCR"]
Login --> Meta["Extract metadata/tags"]
Meta --> BuildPush["Build and push image"]
BuildPush --> Inspect["Inspect manifest"]
Inspect --> Done(["Published"])
```

**Diagram sources**
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)

**Section sources**
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)

### Stable Branch Promotion and Release Creation
- Detects release markers in commit messages, bumps version using semver, updates package.json, generates changelog, commits and tags, pushes stable branch, and creates a GitHub Release.

```mermaid
flowchart TD
PushMain(["Push to main"]) --> CheckMarker{"Contains #release?"}
CheckMarker --> |Yes| Configure["Configure Git + Node + pnpm"]
Configure --> CachePNPM["Cache pnpm store"]
CachePNPM --> Version["Get current version"]
Version --> Bump["Determine bump level"]
Bump --> UpdatePkg["Update package.json"]
UpdatePkg --> Changelog["Generate changelog"]
Changelog --> CommitTag["Commit and tag release"]
CommitTag --> UpdateStable["Merge into stable branch"]
UpdateStable --> CreateRelease["Create GitHub Release"]
CreateRelease --> Done(["Release ready"])
CheckMarker --> |No| Skip(["Skip"])
```

**Diagram sources**
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

**Section sources**
- [update-stable.yml:1-128](file://.github/workflows/update-stable.yml#L1-L128)

### Publish API and State Management
- Validates input schema, resolves workspace owner, retrieves deployment state, supports GET/POST/PATCH/DELETE operations, and returns structured responses including base domain and deployment details.
- Error handling distinguishes database unavailability and migration failures with appropriate HTTP codes.

```mermaid
classDiagram
class PublishAPI {
+loader(request, context) Response
+action(request, context) Response
}
class PublishManager {
+getWorkspaceDeployment(input) PublishedDeploymentRecord
+publishWorkspaceApp(input) PublishedDeploymentRecord
+rollbackWorkspaceApp(input) PublishedDeploymentRecord
+unpublishWorkspaceApp(input) boolean
}
PublishAPI --> PublishManager : "delegates"
```

**Diagram sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)

**Section sources**
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)

### Publish Manager Lifecycle and Rollback
- Creates an isolated snapshot directory per build, copies workspace files while excluding sensitive directories, writes a database reference file for fullstack mode, executes dependency install and build steps, validates static output, performs database health checks, writes immutable release artifacts, records release history, and cleans up snapshots.
- Rollback reverts to previous healthy release; unpublish removes active deployment.

```mermaid
flowchart TD
Start(["Publish request"]) --> Snapshot["Create snapshot dir"]
Snapshot --> CopyWorkspace["Copy workspace (exclude .env, node_modules, .git)"]
CopyWorkspace --> ResolveDB{"Fullstack?"}
ResolveDB --> |Yes| WriteRef["Write DB reference file"]
ResolveDB --> |No| Install["Install dependencies"]
WriteRef --> Install
Install --> Build["Run npm build"]
Build --> Validate["Validate index.html + manifest"]
Validate --> HealthCheck{"Database health OK?"}
HealthCheck --> |No| Fail["Fail before swap"]
HealthCheck --> |Yes| Immutable["Write immutable release + manifest"]
Immutable --> Record["Record release history"]
Record --> Cleanup["Remove snapshot"]
Cleanup --> Return(["Return deployment record"])
Fail --> ReturnError(["Return error with code/status"])
```

**Diagram sources**
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)

**Section sources**
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)

### Production Environment Preparation and Verification
- One-click installer ensures Docker and Compose are present, prompts or reads configuration, generates strong secrets, backs up existing PostgreSQL data if upgrading, writes `.env.production`, builds sandbox image, configures firewall, starts stack with Caddy or Nginx, and polls `/api/ready` until healthy.
- Backup and restore scripts archive both PostgreSQL instances and storage volumes, with explicit confirmation for destructive restores.

```mermaid
flowchart TD
Start(["Run installer"]) --> CheckDocker["Ensure Docker + Compose"]
CheckDocker --> Config["Prompt/read env vars"]
Config --> Secrets["Generate secrets + write .env.production"]
Secrets --> Backup["Backup existing DB if present"]
Backup --> BuildSandbox["Build sandbox image"]
BuildSandbox --> Firewall["Configure UFW rules"]
Firewall --> Launch["Start stack (Caddy/Nginx)"]
Launch --> Ready["Poll /api/ready"]
Ready --> Success(["Service ready"])
Ready --> Failure(["Exit with container status"])
```

**Diagram sources**
- [install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)

**Section sources**
- [install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [DEPLOY.md:1-107](file://DEPLOY.md#L1-L107)

### Infrastructure Security and Isolation
- Hardened Docker socket proxy restricts allowed operations.
- Primary and project databases are isolated on internal networks; user sandboxes cannot reach each other or internal services.
- Application server uses strict environment variables, volume mounts, and health checks.

```mermaid
graph TB
Proxy["docker-socket-proxy"] --> App["app-prod"]
App --> PG["postgres (internal)"]
App --> PDB["project-db (internal)"]
Edge["nginx"] --> App
Sandbox["codeart_sandbox network"] -.no ICC.-> Internal["codeart-internal"]
```

**Diagram sources**
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

**Section sources**
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

## Dependency Analysis
- CI depends on setup-and-build action, caches, and standard tooling.
- Preview depends on Cloudflare secrets and Wrangler action.
- Docker publishing depends on Buildx, GHCR login, metadata extraction, and multi-platform builds.
- Publish API depends on workspace auth, database client, publish executor, runtime launcher, and filesystem operations.
- Production compose depends on health checks, environment files, and secure networking.

```mermaid
graph LR
CI["ci.yaml"] --> Action["setup-and-build"]
CI --> Cache["actions/cache"]
Preview["preview.yaml"] --> Wrangler["wrangler-action"]
Docker["docker.yaml"] --> Buildx["docker/setup-buildx-action"]
Docker --> GHCR["docker/login-action"]
API["api.deploy.publish.ts"] --> PM["publish-manager.ts"]
PM --> FS["filesystem"]
PM --> DB["database client"]
Compose["docker-compose.production.yml"] --> Services["postgres, project-db, app-prod, nginx"]
```

**Diagram sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)
- [docker-compose.production.yml:1-191](file://docker-compose.production.yml#L1-L191)

## Performance Considerations
- CI caching:
  - TypeScript compilation cache keyed by OS and source hashes.
  - ESLint cache keyed by linter config and source changes.
- Docker builds:
  - Multi-architecture builds with Buildx.
  - Targeted production stage reduces overhead.
- Publish build:
  - Timeout bounds enforced for install and build steps.
  - Artifact manifest computation avoids secret-like files and symbolic links.
- Production:
  - Health checks prevent serving unhealthy releases.
  - Network isolation prevents cross-container probing.
  - Resource limits configured for sandbox containers.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
- CI failures:
  - Review typecheck, lint, and test logs; ensure caches are invalidated when tsconfig or ESLint config changes.
- Preview not configured:
  - Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets; verify Wrangler command outputs a URL.
- Docker publish issues:
  - Confirm Buildx setup, GHCR permissions, and platform flags; inspect manifest after push.
- Publish errors:
  - Input validation errors return 400; database unavailability or migration failures return 503; other errors return 500.
  - Rollback returns previous deployment record; unpublish removes active deployment.
- Production readiness:
  - Installer polls `/api/ready`; if failing, inspect container status and environment variables.
  - Use backup/restore scripts with explicit confirmation for destructive operations.

**Section sources**
- [ci.yaml:1-91](file://.github/workflows/ci.yaml#L1-L91)
- [preview.yaml:1-194](file://.github/workflows/preview.yaml#L1-L194)
- [docker.yaml:1-67](file://.github/workflows/docker.yaml#L1-L67)
- [api.deploy.publish.ts:1-133](file://app/routes/api.deploy.publish.ts#L1-L133)
- [publish-manager.ts:1-800](file://app/lib/.server/deployments/publish-manager.ts#L1-L800)
- [install-server.sh:1-218](file://deploy/install-server.sh#L1-L218)
- [DEPLOY.md:1-107](file://DEPLOY.md#L1-L107)

## Conclusion
CodeArt’s deployment workflow combines robust CI validation, automated preview deployments, reliable Docker publishing, and a secure production stack. The publish manager enforces strict ownership, snapshot isolation, build validation, database health checks, immutable releases, and rollback capabilities. With clear orchestration across GitHub Actions, Cloudflare Workers, and Docker Compose, teams can customize stages, monitor progress, handle failures gracefully, and optimize performance through caching and parallel execution.

[No sources needed since this section summarizes without analyzing specific files]