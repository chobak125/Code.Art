# Command Execution API

<cite>
**Referenced Files in This Document**
- [api.runtime.exec.ts](file://app/routes/api.runtime.exec.ts)
- [docker-orchestrator.ts](file://app/lib/.server/runtime/docker-orchestrator.ts)
- [workspace-auth.ts](file://app/lib/.server/runtimeworkspace-auth.ts)
- [docker-workspace-client.ts](file://app/lib/runtime/docker-workspace-client.ts)
- [shell.ts](file://app/utils/shell.ts)
- [terminal.ts](file://app/types/terminal.ts)
- [action-runner.ts](file://app/lib/runtime/action-runner.ts)
- [terminalContext.ts](file://app/lib/stores/terminalContext.ts)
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
This document provides detailed API documentation for command execution functionality, focusing on terminal command execution endpoints, input handling, output streaming, process management, and timeout controls. It explains execution context isolation, resource limits, security measures, and lifecycle management for long-running processes. It also covers streaming protocols, real-time output updates, and error handling patterns used across the system.

## Project Structure
The command execution feature spans server-side route handlers, Docker orchestration utilities, client runtime wrappers, and terminal integration utilities:

- Server endpoint: POST /api/runtime/exec
- Docker orchestrator: container lifecycle, environment filtering, and exec spawning
- Client runtime wrapper: fetches the endpoint and parses NDJSON stream into a process-like interface
- Terminal shell abstraction: WebContainer-based interactive shell with OSC markers and command result extraction
- Security and auth: workspace owner resolution and hardened container configuration

```mermaid
graph TB
Client["Client Runtime<br/>docker-workspace-client.ts"] --> Endpoint["Server Route<br/>POST /api/runtime/exec"]
Endpoint --> Orchestrator["Docker Orchestrator<br/>spawnExecInContainer"]
Orchestrator --> Container["Isolated Container<br/>resource limits + env filter"]
Endpoint --> Stream["NDJSON Stream<br/>stdout/stderr/exit"]
Stream --> Client
Shell["BoltShell (WebContainer)<br/>shell.ts"] -.->|"interactive commands"| Client
```

**Diagram sources**
- [api.runtime.exec.ts:16-163](file://app/routes/api.runtime.exec.ts#L16-L163)
- [docker-orchestrator.ts:1024-1092](file://app/lib/.server/runtime/docker-orchestrator.ts#L1024-L1092)
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)
- [shell.ts:141-473](file://app/utils/shell.ts#L141-L473)

**Section sources**
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [docker-orchestrator.ts:172-260](file://app/lib/.server/runtime/docker-orchestrator.ts#L172-L260)
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)
- [shell.ts:1-537](file://app/utils/shell.ts#L1-L537)

## Core Components
- Command execution endpoint: Validates inputs, resolves workspace ownership, spawns an isolated container exec, and streams NDJSON events to the client.
- Docker orchestrator: Builds hardened run arguments, filters environment variables, and executes commands inside the container with safe working directory resolution.
- Client runtime wrapper: Calls the endpoint, reads NDJSON lines, forwards stdout/stderr, and exposes exit code via a process-like interface.
- Interactive shell abstraction: Provides a WebContainer-based shell with OSC markers to capture command output and exit codes, plus cleanup and formatting helpers.

Key responsibilities:
- Input validation and size limits
- Workspace owner resolution and authorization
- Isolation via Docker container with CPU/memory/PID limits and capability drops
- Streaming protocol using NDJSON with explicit event types
- Process lifecycle: start, stream, abort, and exit
- Error propagation and termination signaling

**Section sources**
- [api.runtime.exec.ts:8-163](file://app/routes/api.runtime.exec.ts#L8-L163)
- [docker-orchestrator.ts:201-260](file://app/lib/.server/runtime/docker-orchestrator.ts#L201-L260)
- [docker-orchestrator.ts:1024-1092](file://app/lib/.server/runtime/docker-orchestrator.ts#L1024-L1092)
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)
- [shell.ts:141-473](file://app/utils/shell.ts#L141-L473)

## Architecture Overview
The command execution flow uses a server-side route that validates requests, ensures workspace ownership, and spawns a Docker exec process. The route streams NDJSON events back to the client, which parses them into a unified process interface. For interactive shells, a separate WebContainer-based shell abstraction handles OSC markers to extract command outputs and exit codes.

```mermaid
sequenceDiagram
participant C as "Client Runtime"
participant R as "Route /api/runtime/exec"
participant O as "Docker Orchestrator"
participant D as "Container Exec"
C->>R : POST {workspaceId, command, args, cwd, env}
R->>R : Validate payload and size limit
R->>R : Resolve workspace owner
R->>O : spawnExecInContainer(...)
O->>D : docker exec -i -w <cwd> ...
D-->>R : stdout/stderr chunks
R-->>C : NDJSON {type : "stdout", data}
R-->>C : NDJSON {type : "stderr", data}
D-->>R : close(code)
R-->>C : NDJSON {type : "exit", code}
Note over C,R : Abort signal kills child on cancel
```

**Diagram sources**
- [api.runtime.exec.ts:16-163](file://app/routes/api.runtime.exec.ts#L16-L163)
- [docker-orchestrator.ts:1024-1092](file://app/lib/.server/runtime/docker-orchestrator.ts#L1024-L1092)
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)

## Detailed Component Analysis

### Command Execution Endpoint: POST /api/runtime/exec
- Method: POST
- Content-Type: application/json
- Request body schema:
  - workspaceId: string (min 1, max 80)
  - command: string (min 1, max 400)
  - args: string[] (max 128), optional
  - cwd: string (max 400), optional
  - env: Record<string, string | number | boolean>, optional
- Response:
  - Streaming response with Content-Type: application/x-ndjson; charset=utf-8
  - Events:
    - { type: "stdout", data: string }
    - { type: "stderr", data: string }
    - { type: "exit", code: number }
- Behavior:
  - Validates method and payload size
  - Checks Docker mode is enabled
  - Resolves workspace owner
  - Spawns container exec with safe cwd and filtered env
  - Streams stdout/stderr as NDJSON lines
  - Emits exit code on close or error
  - Supports request abort to kill the child process

```mermaid
flowchart TD
Start(["Request Received"]) --> Validate["Validate method and JSON body"]
Validate --> ModeCheck{"Docker mode enabled?"}
ModeCheck --> |No| ErrMode["Return 400 error"]
ModeCheck --> |Yes| Auth["Resolve workspace owner"]
Auth --> Spawn["Spawn container exec with safe cwd/env"]
Spawn --> Stream["Stream stdout/stderr as NDJSON"]
Stream --> Exit["Emit exit code on close/error"]
Exit --> End(["Response closed"])
```

**Diagram sources**
- [api.runtime.exec.ts:16-163](file://app/routes/api.runtime.exec.ts#L16-L163)

**Section sources**
- [api.runtime.exec.ts:8-163](file://app/routes/api.runtime.exec.ts#L8-L163)

### Docker Orchestration and Isolation
- Resource limits:
  - CPU: configurable via environment
  - Memory: configured with memory and memory-swap
  - PID limit: enforced per container
- Security hardening:
  - Drop all capabilities
  - no-new-privileges
  - Non-root user
  - Network policy via bridge and bind IP
- Environment safety:
  - Reads .env from workspace host path
  - Filters keys/values to safe patterns
  - Merges with caller-provided env safely
- Working directory:
  - Resolves cwd relative to workspace host path
  - Maps to container workdir

```mermaid
classDiagram
class DockerOrchestrator {
+getDockerRuntimeConfig(env)
+buildHardenedDockerRunArgs(input)
+spawnExecInContainer(input)
+refreshPorts(ownerKey, workspaceId, env)
}
class DockerRunArgs {
+cpus
+memory
+pidsLimit
+network
+nonRootUser
}
DockerOrchestrator --> DockerRunArgs : "uses"
```

**Diagram sources**
- [docker-orchestrator.ts:172-260](file://app/lib/.server/runtime/docker-orchestrator.ts#L172-L260)
- [docker-orchestrator.ts:1024-1092](file://app/lib/.server/runtime/docker-orchestrator.ts#L1024-L1092)

**Section sources**
- [docker-orchestrator.ts:172-260](file://app/lib/.server/runtime/docker-orchestrator.ts#L172-L260)
- [docker-orchestrator.ts:1024-1092](file://app/lib/.server/runtime/docker-orchestrator.ts#L1024-L1092)

### Client Runtime Wrapper: One-Shot Exec
- Calls POST /api/runtime/exec with workspace-scoped parameters
- Parses NDJSON stream:
  - Forwards stdout/stderr data to consumer
  - Captures final exit code
- Exposes a process-like interface:
  - input (no-op for one-shot)
  - output (ReadableStream<string>)
  - exit (Promise<number>)
  - kill() (abort controller)
  - resize() (no-op)

```mermaid
sequenceDiagram
participant WR as "Workspace Runtime"
participant API as "/api/runtime/exec"
participant S as "NDJSON Stream"
WR->>API : POST {workspaceId, command, args, cwd, env}
API-->>S : {type : "stdout", data}
API-->>S : {type : "stderr", data}
API-->>S : {type : "exit", code}
S-->>WR : forward data and resolve exit
```

**Diagram sources**
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)

**Section sources**
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)

### Interactive Shell Abstraction: BoltShell
- Initializes a WebContainer shell process with OSC markers
- Tracks interactive state and captures command output until exit marker
- Handles:
  - Output buffering and pump
  - Stale OSC marker cleanup
  - Background Expo URL detection
  - Command preparation queue to avoid overlapping executions
  - Abort signals and Ctrl-C handling
- Provides:
  - ready()
  - executeCommand(sessionId, command, abort?, abortSignal?)
  - getCurrentExecutionResult()
  - waitTillOscCode(waitCode)
  - stop(expectedSessionId?)

```mermaid
flowchart TD
Init["Initialize WebContainer shell"] --> Ready["Wait for 'interactive' OSC"]
Ready --> Queue["Queue command preparation"]
Queue --> Send["Send command to terminal"]
Send --> Capture["Capture output until 'exit' OSC"]
Capture --> Clean["Clean and format output"]
Clean --> Record["Record terminal command metadata"]
Record --> Done(["Return {output, exitCode}"])
```

**Diagram sources**
- [shell.ts:141-473](file://app/utils/shell.ts#L141-L473)

**Section sources**
- [shell.ts:1-537](file://app/utils/shell.ts#L1-L537)
- [terminal.ts:1-10](file://app/types/terminal.ts#L1-L10)

### Action Runner Integration
- Sanitizes container shell commands before execution
- Validates common issues (e.g., rm without -f, cp/mv missing source)
- Auto-heals start actions by running dependency checks and retries
- Integrates with BoltShell for interactive commands and error enhancement

```mermaid
flowchart TD
Start(["ActionRunner shell action"]) --> Sanitize["Sanitize command"]
Sanitize --> Validate["Validate and possibly modify"]
Validate --> Execute["Execute via BoltShell"]
Execute --> CheckExit{"exitCode == 0?"}
CheckExit --> |No| Enhance["Enhance error details"]
CheckExit --> |Yes| Continue["Continue workflow"]
Enhance --> End(["Throw ActionCommandError"])
Continue --> End
```

**Diagram sources**
- [action-runner.ts:356-402](file://app/lib/runtime/action-runner.ts#L356-L402)
- [action-runner.ts:785-879](file://app/lib/runtime/action-runner.ts#L785-L879)

**Section sources**
- [action-runner.ts:356-402](file://app/lib/runtime/action-runner.ts#L356-L402)
- [action-runner.ts:785-879](file://app/lib/runtime/action-runner.ts#L785-L879)

## Dependency Analysis
- Route depends on:
  - Body reader utility for JSON parsing with size limits
  - Docker orchestrator for container exec and port refresh
  - Workspace auth resolver for ownership and admin flags
- Client runtime depends on:
  - Base URL and client headers
  - Fetch API with AbortController for cancellation
- Shell abstraction depends on:
  - WebContainer API for process and terminal I/O
  - Terminal interface contract for write/input/onData
- Action runner depends on:
  - Shell abstraction for command execution
  - Sanitization and validation utilities

```mermaid
graph LR
Route["/api/runtime/exec"] --> Orchestrator["Docker Orchestrator"]
Route --> Auth["Workspace Auth"]
Client["docker-workspace-client"] --> Route
Shell["BoltShell"] --> Client
Runner["ActionRunner"] --> Shell
```

**Diagram sources**
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [docker-orchestrator.ts:1024-1092](file://app/lib/.server/runtime/docker-orchestrator.ts#L1024-L1092)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtimeworkspace-auth.ts#L1-L40)
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)
- [shell.ts:141-473](file://app/utils/shell.ts#L141-L473)
- [action-runner.ts:356-402](file://app/lib/runtime/action-runner.ts#L356-L402)

**Section sources**
- [api.runtime.exec.ts:1-163](file://app/routes/api.runtime.exec.ts#L1-L163)
- [docker-orchestrator.ts:1024-1092](file://app/lib/.server/runtime/docker-orchestrator.ts#L1024-L1092)
- [workspace-auth.ts:1-40](file://app/lib/.server/runtimeworkspace-auth.ts#L1-L40)
- [docker-workspace-client.ts:582-689](file://app/lib/runtime/docker-workspace-client.ts#L582-L689)
- [shell.ts:141-473](file://app/utils/shell.ts#L141-L473)
- [action-runner.ts:356-402](file://app/lib/runtime/action-runner.ts#L356-L402)

## Performance Considerations
- Streaming NDJSON avoids buffering entire outputs in memory on the server side.
- Client runtime buffers partial lines and decodes incrementally to reduce latency.
- Output buffer limits in shell abstraction prevent unbounded growth during long-running commands.
- Port refresh scheduling throttles network probes after detecting listening indicators.
- Resource limits (CPU, memory, PIDs) constrain container impact on host performance.

[No sources needed since this section provides general guidance]

## Troubleshooting Guide
Common issues and resolutions:
- Invalid payload: Ensure command length and args count are within limits; check field types.
- Docker mode disabled: Verify runtime backend configuration is set to Docker.
- Unauthorized access: Confirm session or billing mode allows workspace execution.
- Child process errors: Inspect stderr events and exit code; handle non-zero exits in client runtime.
- Long-running processes: Use abort signal to terminate; ensure cancel propagates to child kill.
- Output formatting: Use terminal output cleaning utilities to remove ANSI/OSC sequences when needed.
- Command validation: Review sanitization and validation logic for rm/cp/mv/cd edge cases.

**Section sources**
- [api.runtime.exec.ts:34-43](file://app/routes/api.runtime.exec.ts#L34-L43)
- [api.runtime.exec.ts:100-122](file://app/routes/api.runtime.exec.ts#L100-L122)
- [docker-workspace-client.ts:614-669](file://app/lib/runtime/docker-workspace-client.ts#L614-L669)
- [shell.ts:479-532](file://app/utils/shell.ts#L479-L532)
- [action-runner.ts:785-879](file://app/lib/runtime/action-runner.ts#L785-L879)

## Conclusion
The command execution API provides a secure, isolated, and streamable interface for running shell commands within Docker containers. It enforces strict input validation, workspace ownership, and resource limits while exposing a simple NDJSON protocol for real-time output and lifecycle control. Clients can integrate either through one-shot exec calls or interactive shell abstractions, with robust error handling and termination support.

[No sources needed since this section summarizes without analyzing specific files]