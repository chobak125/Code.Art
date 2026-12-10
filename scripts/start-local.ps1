param(
  [ValidateSet('menu', 'web', 'desktop', 'prod', 'stop')]
  [string]$Mode = 'menu'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "   CodeArt - One-Click Local Launcher     " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

function Ensure-EnvLocal {
  $envPath = Join-Path $RootDir '.env.local'
  $examplePath = Join-Path $RootDir '.env.example'

  if (-not (Test-Path $envPath)) {
    if (Test-Path $examplePath) {
      Copy-Item $examplePath $envPath
      Write-Host "[+] Created .env.local from .env.example." -ForegroundColor Green
    } else {
      New-Item -ItemType File -Path $envPath -Force | Out-Null
    }
  }

  $existingLines = Get-Content $envPath -ErrorAction SilentlyContinue
  $existingKeys = @{}
  foreach ($line in $existingLines) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=') {
      $existingKeys[$Matches[1]] = $true
    }
  }

  $requiredDefaults = [ordered]@{
    'DATABASE_URL'                  = 'postgres://codeart:codeart@127.0.0.1:5435/codeart'
    'SESSION_SECRET'                = 'local-dev-codeart-session-secret-32chars-min'
    'APP_BASE_URL'                  = 'http://localhost:5173'
    'CODEART_BILLING_MODE'          = 'credits'
    'CODEART_ADMIN_EMAIL'           = 'admin@codeart.local'
    'CODEART_ADMIN_PASSWORD'        = 'ChangeMeAdmin123!'
    'CODEART_ADMIN_NAME'            = 'CodeArt Admin'
    'CODEART_SIGNUP_BONUS_CREDITS'  = '100'
    'ZARINPAL_MERCHANT_ID'          = '00000000-0000-0000-0000-000000000000'
    'ZARINPAL_SANDBOX'              = 'true'
    'CODEART_RUNTIME_BACKEND'       = 'docker'
    'CODEART_SANDBOX_IMAGE'         = 'codeart-sandbox:latest'
    'CODEART_WORKSPACES_DIR'        = './data/workspaces'
    'PROJECT_DB_ADMIN_URL'          = 'postgres://codeart:codeart@127.0.0.1:5435/codeart'
    'PROJECT_DB_CONTAINER_HOST'     = 'host.docker.internal'
    'PROJECT_DB_CONTAINER_PORT'     = '5435'
    'CODEART_CODEX_HOMES_DIR'       = './data/codex-homes'
  }

  $toAppend = @()
  foreach ($kv in $requiredDefaults.GetEnumerator()) {
    if (-not $existingKeys.ContainsKey($kv.Key)) {
      $toAppend += "$($kv.Key)=$($kv.Value)"
    }
  }

  if ($toAppend.Count -gt 0) {
    $block = @('', '# --- Auto-configured by CodeArt One-Click Launcher ---') + $toAppend
    Add-Content -Path $envPath -Value $block -Encoding UTF8
    Write-Host "[+] Added $($toAppend.Count) required settings to .env.local (existing AI keys preserved)." -ForegroundColor Green
  } else {
    Write-Host "[OK] .env.local is already configured." -ForegroundColor DarkGreen
  }

  New-Item -ItemType Directory -Path (Join-Path $RootDir 'data\workspaces') -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $RootDir 'data\codex-homes') -Force | Out-Null
}

function Ensure-DockerRunning {
  $null = docker info 2>$null
  if ($LASTEXITCODE -eq 0) {
    Write-Host "[OK] Docker Desktop is running." -ForegroundColor DarkGreen
    return
  }

  Write-Host "[*] Docker Desktop is stopped. Starting it automatically..." -ForegroundColor Yellow
  $dockerExeCandidates = @(
    "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
    "$Env:LocalAppData\Docker\Docker Desktop.exe"
  )
  $dockerExe = $dockerExeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

  if ($dockerExe) {
    Start-Process -FilePath $dockerExe | Out-Null
  } else {
    Write-Host "[!] Docker Desktop executable not found. Please launch Docker Desktop manually." -ForegroundColor Red
  }

  for ($i = 0; $i -lt 90; $i++) {
    $null = docker info 2>$null
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[OK] Docker Desktop is ready." -ForegroundColor Green
      return
    }
    Start-Sleep -Seconds 2
  }

  throw "Docker Desktop did not become ready in time. Please check Docker Desktop and try again."
}

function Ensure-NodeDeps {
  if (-not (Test-Path (Join-Path $RootDir 'node_modules'))) {
    Write-Host "[*] Installing dependencies (pnpm install)..." -ForegroundColor Yellow
    pnpm install
    if ($LASTEXITCODE -ne 0) { throw "pnpm install failed." }
  }
}

function Ensure-CodexCli {
  $codex = Get-Command codex -ErrorAction SilentlyContinue

  if ($codex) {
    $version = (& $codex.Source --version 2>$null | Select-Object -First 1)
    Write-Host "[OK] Codex CLI is installed: $version" -ForegroundColor DarkGreen
    return
  }

  $npm = Get-Command npm -ErrorAction SilentlyContinue

  if (-not $npm) {
    throw "Codex CLI is not installed and npm was not found. Install Node.js >= 22.12.0, then run this launcher again."
  }

  Write-Host "[*] Codex CLI was not found. Installing @openai/codex globally..." -ForegroundColor Yellow
  & $npm.Source install --global '@openai/codex@latest'

  if ($LASTEXITCODE -ne 0) {
    throw "Failed to install @openai/codex. Check internet access and npm permissions, then try again."
  }

  # npm global executables are not always added to PATH in an existing shell.
  $npmPrefix = (& $npm.Source prefix --global 2>$null | Select-Object -First 1).Trim()
  if ($npmPrefix -and ($env:Path -notlike "*$npmPrefix*")) {
    $env:Path = "$npmPrefix;$env:Path"
  }

  $codex = Get-Command codex -ErrorAction SilentlyContinue
  if (-not $codex) {
    throw "@openai/codex was installed but the codex command is not available in PATH. Restart this launcher or add the npm global bin directory to PATH."
  }

  $version = (& $codex.Source --version 2>$null | Select-Object -First 1)
  Write-Host "[OK] Codex CLI installed: $version" -ForegroundColor Green
  Write-Host "     Browser login will be requested from CodeArt when you connect ChatGPT." -ForegroundColor DarkGray
}

function Ensure-PostgresAndSandbox {
  Write-Host "[*] Starting PostgreSQL container..." -ForegroundColor Yellow
  docker compose up -d postgres
  if ($LASTEXITCODE -ne 0) { throw "Failed to start postgres container." }

  for ($i = 0; $i -lt 30; $i++) {
    docker exec codeart-postgres pg_isready -U codeart -d codeart 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[OK] PostgreSQL is ready on port 5435." -ForegroundColor Green
      break
    }
    Start-Sleep -Seconds 1
  }

  $hasSandbox = docker images -q codeart-sandbox:latest 2>$null
  if (-not $hasSandbox) {
    Write-Host "[*] Building sandbox image codeart-sandbox:latest (first time only)..." -ForegroundColor Yellow
    pnpm run docker:build-sandbox
    if ($LASTEXITCODE -ne 0) { throw "Failed to build codeart-sandbox:latest." }
    Write-Host "[OK] Sandbox image built." -ForegroundColor Green
  } else {
    Write-Host "[OK] Sandbox image codeart-sandbox:latest is ready." -ForegroundColor DarkGreen
  }
}

function Open-UrlWhenReady {
  param([string]$HealthUrl, [string]$OpenUrl)

  Start-Job -ScriptBlock {
    param($hUrl, $oUrl)
    for ($i = 0; $i -lt 60; $i++) {
      try {
        $resp = Invoke-WebRequest -Uri $hUrl -TimeoutSec 2 -UseBasicParsing
        if ($resp.StatusCode -eq 200) {
          Start-Process $oUrl
          break
        }
      } catch {}
      Start-Sleep -Seconds 1
    }
  } -ArgumentList $HealthUrl, $OpenUrl | Out-Null
}

function Test-Port5173Open {
  try {
    $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:5173/api/health' -TimeoutSec 2 -UseBasicParsing
    return ($resp.StatusCode -eq 200)
  } catch {
    return $false
  }
}

if ($Mode -eq 'menu') {
  Write-Host "Select launch mode:" -ForegroundColor White
  Write-Host "  [1] Web App + Docker Sandbox (http://localhost:5173) [Recommended]"
  Write-Host "  [2] Desktop App (Electron + Codex CLI + Personal API Keys)"
  Write-Host "  [3] Full Production Stack on Docker (Nginx + Socket Proxy + 2x Postgres)"
  Write-Host "  [4] Stop all CodeArt containers and services"
  Write-Host ""
  $choice = Read-Host "Enter choice number (Press Enter for 1)"
  switch ($choice.Trim()) {
    ''  { $Mode = 'web' }
    '1' { $Mode = 'web' }
    '2' { $Mode = 'desktop' }
    '3' { $Mode = 'prod' }
    '4' { $Mode = 'stop' }
    default { $Mode = 'web' }
  }
}

if ($Mode -eq 'stop') {
  Ensure-DockerRunning
  Write-Host "[*] Stopping CodeArt services and containers..." -ForegroundColor Yellow
  docker compose -f docker-compose.production.yml down 2>$null | Out-Null
  docker compose down 2>$null | Out-Null
  $ws = docker ps -aq --filter "name=codeart-ws-"
  if ($ws) { docker rm -f $ws | Out-Null }
  Write-Host "[OK] All CodeArt services and sandbox containers stopped." -ForegroundColor Green
  exit 0
}

Ensure-EnvLocal
Ensure-DockerRunning
Ensure-NodeDeps
Ensure-CodexCli
Ensure-PostgresAndSandbox

if ($Mode -eq 'prod') {
  $wsHost = (Resolve-Path (Join-Path $RootDir 'data\workspaces')).Path -replace '\\', '/'
  $env:CODEART_WORKSPACES_HOST_DIR = $wsHost
  Write-Host "[*] Starting full production simulation on http://localhost ..." -ForegroundColor Yellow
  Open-UrlWhenReady -HealthUrl 'http://127.0.0.1/api/health' -OpenUrl 'http://localhost'
  docker compose -f docker-compose.production.yml up -d --build
  if ($LASTEXITCODE -ne 0) { throw "Failed to start docker-compose.production.yml." }
  Write-Host "[OK] Production stack is running at http://localhost" -ForegroundColor Green
  Write-Host "     Admin Login: admin@codeart.local / ChangeMeAdmin123!" -ForegroundColor Cyan
  exit 0
}

if ($Mode -eq 'desktop') {
  if (-not (Test-Port5173Open)) {
    Write-Host "[*] Starting local server on port 5173 in background for Desktop client..." -ForegroundColor Yellow
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'pnpm run dev' -WorkingDirectory $RootDir -WindowStyle Minimized | Out-Null
    for ($i = 0; $i -lt 45; $i++) {
      if (Test-Port5173Open) { break }
      Start-Sleep -Seconds 1
    }
  } else {
    Write-Host "[OK] Local server on port 5173 is already running." -ForegroundColor DarkGreen
  }

  $exePath = Join-Path $RootDir 'dist\win-unpacked\CodeArt.exe'
  if (Test-Path $exePath) {
    Write-Host "[*] Launching CodeArt.exe ..." -ForegroundColor Green
    Start-Process -FilePath $exePath | Out-Null
  } else {
    Write-Host "[*] Launching Electron dev mode (pnpm run electron:dev)..." -ForegroundColor Green
    pnpm run electron:dev
  }
  exit 0
}

# Mode -eq 'web'
Write-Host ""
Write-Host "[OK] Everything is ready! Starting server at http://localhost:5173 ..." -ForegroundColor Green
Write-Host "     Admin Login: admin@codeart.local / ChangeMeAdmin123!" -ForegroundColor Cyan
Write-Host "     (Browser will open automatically. Press Ctrl+C or close window to stop.)" -ForegroundColor DarkGray
Write-Host ""

Open-UrlWhenReady -HealthUrl 'http://127.0.0.1:5173/api/health' -OpenUrl 'http://localhost:5173'
pnpm run dev
