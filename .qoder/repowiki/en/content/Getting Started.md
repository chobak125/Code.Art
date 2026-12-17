# Getting Started

<cite>
**Referenced Files in This Document**
- [package.json](file://package.json)
- [README.md](file://README.md)
- [DEPLOY.md](file://DEPLOY.md)
- [docker-compose.yaml](file://docker-compose.yaml)
- [Start-CodeArt-Local.bat](file://Start-CodeArt-Local.bat)
- [Start-CodeArt-Desktop.bat](file://Start-CodeArt-Desktop.bat)
- [deploy/install-server.sh](file://deploy/install-server.sh)
- [app/routes/api.configured-providers.ts](file://app/routes/api.configured-providers.ts)
- [worker-configuration.d.ts](file://worker-configuration.d.ts)
- [electron/main/index.ts](file://electron/main/index.ts)
- [electron/main/utils/store.ts](file://electron/main/utils/store.ts)
- [app/lib/desktop/codex-client.ts](file://app/lib/desktop/codex-client.ts)
- [app/components/header/ReportBugPanel.tsx](file://app/components/header/ReportBugPanel.tsx)
</cite>

## Table of Contents
1. [Introduction](#introduction)
2. [System Requirements](#system-requirements)
3. [Installation](#installation)
4. [Environment Setup and API Keys](#environment-setup-and-api-keys)
5. [Quick Start Tutorial](#quick-start-tutorial)
6. [Basic Usage Patterns](#basic-usage-patterns)
7. [Architecture Overview](#architecture-overview)
8. [Troubleshooting Guide](#troubleshooting-guide)
9. [Conclusion](#conclusion)

## Introduction
This guide helps you install, configure, and run Code.Art AI Full-Stack Developer Workspace on both web and desktop. You will set up your environment, connect an AI provider, create your first project, and learn the core workflows including the chat interface, workbench, and deployment options.

## System Requirements
- Node.js >= 22.12.0
- pnpm >= 9.15.9
- A modern browser for the web version
- Optional: Docker Desktop (for sandboxed runtime and production stacks)
- Optional: Electron runtime for the desktop app

**Section sources**
- [package.json:60-63](file://package.json#L60-L63)
- [README.md:33-35](file://README.md#L33-L35)

## Installation

### Web Version
1. Clone the repository and install dependencies with pnpm.
2. Start the development server.
3. Open the local URL in your browser.

```bash
git clone https://github.com/stackblitz-labs/bolt.diy.git
cd bolt.diy
pnpm install
pnpm run dev
```

Open http://localhost:5173 in your browser.

**Section sources**
- [README.md:37-51](file://README.md#L37-L51)
- [package.json:13-18](file://package.json#L13-L18)

### Desktop Version (Electron)
- Download pre-built installers from the latest releases page.
- Build from source using the provided scripts.

```bash
pnpm electron:build:dist
```

On Windows, you can also use the provided batch launcher to start the desktop app or a menu-driven workflow.

**Section sources**
- [README.md:76-84](file://README.md#L76-L84)
- [package.json:48-58](file://package.json#L48-L58)
- [Start-CodeArt-Desktop.bat:1-10](file://Start-CodeArt-Desktop.bat#L1-L10)

### Running with Docker
- Configure environment variables by copying the example file.
- Use Compose profiles for development or production.

```bash
cp .env.example .env.local
docker compose --profile development up
```

For production builds:

```bash
pnpm run dockerbuild:prod
docker compose --profile production up
```

The compose file exposes port 5173 and loads environment files.

**Section sources**
- [README.md:57-72](file://README.md#L57-L72)
- [docker-compose.yaml:25-68](file://docker-compose.yaml#L25-L68)
- [docker-compose.yaml:72-125](file://docker-compose.yaml#L72-L125)

## Environment Setup and API Keys

You can configure model providers either through the UI or via environment variables.

### Option A: In the UI (Recommended)
- Open Settings → Providers.
- Enter your API keys or configure local endpoints (Ollama, LM Studio, OpenAI-compatible).
- The UI validates keys in real time and stores them securely.

### Option B: Environment Variables
Copy `.env.example` to `.env.local` and add your keys or local endpoints. Example keys include cloud provider tokens and local base URLs.

Common environment variables include:
- Cloud provider tokens such as ANTHROPIC_API_KEY, OPENAI_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY
- Local provider base URLs such as OLLAMA_BASE_URL, LMSTUDIO_BASE_URL

The application checks these values and reports configured providers.

```mermaid
flowchart TD
Start(["User opens Settings"]) --> Choose["Choose Provider"]
Choose --> |UI Entry| ValidateUI["Validate key in UI"]
Choose --> |Env File| ReadEnv["Read .env.local"]
ValidateUI --> Report["Report configured providers"]
ReadEnv --> Report
Report --> End(["Ready to chat"])
```

**Diagram sources**
- [app/routes/api.configured-providers.ts:29-102](file://app/routes/api.configured-providers.ts#L29-L102)

**Section sources**
- [README.md:88-107](file://README.md#L88-L107)
- [app/routes/api.configured-providers.ts:29-102](file://app/routes/api.configured-providers.ts#L29-L102)
- [worker-configuration.d.ts:1-22](file://worker-configuration.d.ts#L1-L22)

## Quick Start Tutorial

### Step 1: Install Dependencies
Run pnpm install to install all dependencies.

### Step 2: Configure an AI Provider
- Add your API key in Settings → Providers, or
- Set environment variables in .env.local.

### Step 3: Start the Development Server
Run pnpm run dev and open http://localhost:5173.

### Step 4: Create Your First Project
- Start a new chat and describe what you want to build.
- The workspace will scaffold starter files and detect install/dev commands.
- Open the Workbench to edit code, run the terminal, and preview the app.

### Step 5: Deploy
Use the built-in deployment options to publish to Netlify, Vercel, or GitHub Pages.

**Section sources**
- [README.md:37-51](file://README.md#L37-L51)
- [README.md:111-120](file://README.md#L111-L120)

## Basic Usage Patterns

- Chat Interface: Ask questions, generate code, and iterate on prompts.
- Workbench: Integrated editor, terminal, live preview, and diff viewer.
- Providers: Switch between cloud and local models; validate connections in Settings.
- Deployment: One-click publishing to supported platforms.

```mermaid
sequenceDiagram
participant User as "User"
participant UI as "Chat UI"
participant API as "API Routes"
participant Runtime as "Runtime / Sandbox"
participant Provider as "AI Provider"
User->>UI : "Send prompt"
UI->>API : "POST /api/chat"
API->>Provider : "Call LLM with context"
Provider-->>API : "Stream response"
API-->>UI : "Messages + tool calls"
UI->>Runtime : "Open Workbench / run commands"
Runtime-->>UI : "Preview / terminal output"
```

[No diagram sources needed since this diagram shows conceptual workflow, not actual code structure]

## Architecture Overview

The workspace runs a React-based frontend with a Node server and optional Docker-backed sandbox runtime. The desktop app wraps the same web app in Electron and adds secure IPC and auto-update support.

```mermaid
graph TB
Browser["Browser"] --> App["React App (Web)"]
App --> API["Node API Routes"]
API --> DB["PostgreSQL"]
API --> Runtime["Docker Orchestrator"]
Runtime --> Sandbox["Sandbox Container"]
Electron["Electron Main"] --> App
Electron --> API
```

**Diagram sources**
- [docker-compose.yaml:25-68](file://docker-compose.yaml#L25-L68)
- [docker-compose.yaml:72-125](file://docker-compose.yaml#L72-L125)
- [electron/main/index.ts:449-634](file://electron/main/index.ts#L449-L634)

## Troubleshooting Guide

- Connection issues: The app periodically checks connection status and lets you acknowledge issues.
- Bug reporting: Use the built-in bug report panel to submit issues and download debug logs.
- Desktop token and headers: The desktop client attaches a header and token for same-origin API requests.
- Store encryption: Desktop store uses a machine-derived key for secure persistence.

```mermaid
flowchart TD
Detect["Detect connection issue"] --> Notify["Notify user"]
Notify --> Acknowledge{"Acknowledge?"}
Acknowledge --> |Yes| Clear["Clear notification"]
Acknowledge --> |No| Keep["Keep warning visible"]
Clear --> End(["Continue working"])
Keep --> End
```

**Diagram sources**
- [app/lib/hooks/useConnectionStatus.ts:39-61](file://app/lib/hooks/useConnectionStatus.ts#L39-L61)

**Section sources**
- [app/components/header/ReportBugPanel.tsx:16-68](file://app/components/header/ReportBugPanel.tsx#L16-L68)
- [app/lib/desktop/codex-client.ts:257-293](file://app/lib/desktop/codex-client.ts#L257-L293)
- [electron/main/utils/store.ts:1-13](file://electron/main/utils/store.ts#L1-L13)

## Conclusion
You now have Code.Art AI Full-Stack Developer Workspace installed and configured. Start chatting, build projects in the workbench, and deploy with confidence. For advanced setups, refer to the deployment guide and Docker Compose configuration.