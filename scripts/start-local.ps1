param(
  [ValidateSet('menu', 'web', 'desktop', 'prod', 'stop')]
  [string]$Mode = 'menu'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
chcp 65001 | Out-Null

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "   CodeArt - راه‌انداز خودکار و یک‌کلیکه   " -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

function Ensure-EnvLocal {
  $envPath = Join-Path $RootDir '.env.local'
  $examplePath = Join-Path $RootDir '.env.example'

  if (-not (Test-Path $envPath)) {
    if (Test-Path $examplePath) {
      Copy-Item $examplePath $envPath
      Write-Host "[+] فایل .env.local از .env.example ساخته شد." -ForegroundColor Green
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
    'CODEART_ADMIN_NAME'            = 'مدیر سیستم CodeArt'
    'CODEART_SIGNUP_BONUS_CREDITS'  = '100'
    'ZARINPAL_MERCHANT_ID'          = '00000000-0000-0000-0000-000000000000'
    'ZARINPAL_SANDBOX'              = 'true'
    'CODEART_RUNTIME_BACKEND'       = 'docker'
    'CODEART_SANDBOX_IMAGE'         = 'codeart-sandbox:latest'
    'CODEART_WORKSPACES_DIR'        = './data/workspaces'
    'PROJECT_DB_ADMIN_URL'          = 'postgres://codeart:codeart@127.0.0.1:5435/codeart'
    'PROJECT_DB_CONTAINER_HOST'     = 'host.docker.internal'
    'PROJECT_DB_CONTAINER_PORT'     = '5435'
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
    Write-Host "[+] $($toAppend.Count) متغیر موردنیاز به انتهای .env.local اضافه شد (کلیدهای AI قبلی دست نخوردند)." -ForegroundColor Green
  } else {
    Write-Host "[✓] تنظیمات .env.local کامل است." -ForegroundColor DarkGreen
  }

  New-Item -ItemType Directory -Path (Join-Path $RootDir 'data\workspaces') -Force | Out-Null
}

function Ensure-DockerRunning {
  $null = docker info 2>$null
  if ($LASTEXITCODE -eq 0) {
    Write-Host "[✓] Docker Desktop فعال است." -ForegroundColor DarkGreen
    return
  }

  Write-Host "[*] Docker Desktop خاموش است؛ در حال راه‌اندازی خودکار..." -ForegroundColor Yellow
  $dockerExeCandidates = @(
    "$Env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
    "$Env:LocalAppData\Docker\Docker Desktop.exe"
  )
  $dockerExe = $dockerExeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

  if ($dockerExe) {
    Start-Process -FilePath $dockerExe | Out-Null
  } else {
    Write-Host "[!] فایل Docker Desktop پیدا نشد. لطفاً Docker Desktop را دستی باز کنید." -ForegroundColor Red
  }

  for ($i = 0; $i -lt 90; $i++) {
    $null = docker info 2>$null
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[✓] Docker Desktop آماده شد." -ForegroundColor Green
      return
    }
    Start-Sleep -Seconds 2
  }

  throw "Docker Desktop در زمان موردانتظار آماده نشد. لطفاً وضعیت آن را بررسی کنید و دوباره اجرا کنید."
}

function Ensure-NodeDeps {
  if (-not (Test-Path (Join-Path $RootDir 'node_modules'))) {
    Write-Host "[*] نصب پکیج‌های پروژه (pnpm install)..." -ForegroundColor Yellow
    pnpm install
    if ($LASTEXITCODE -ne 0) { throw "نصب وابستگی‌ها ناموفق بود." }
  }
}

function Ensure-PostgresAndSandbox {
  Write-Host "[*] راه‌اندازی دیتابیس PostgreSQL..." -ForegroundColor Yellow
  docker compose up -d postgres
  if ($LASTEXITCODE -ne 0) { throw "اجرای کانتینر postgres ناموفق بود." }

  for ($i = 0; $i -lt 30; $i++) {
    docker exec codeart-postgres pg_isready -U codeart -d codeart 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
      Write-Host "[✓] PostgreSQL آماده است (پورت 5435)." -ForegroundColor Green
      break
    }
    Start-Sleep -Seconds 1
  }

  $hasSandbox = docker images -q codeart-sandbox:latest 2>$null
  if (-not $hasSandbox) {
    Write-Host "[*] ساخت ایمیج سندباکس codeart-sandbox:latest (فقط بار اول)..." -ForegroundColor Yellow
    pnpm run docker:build-sandbox
    if ($LASTEXITCODE -ne 0) { throw "ساخت ایمیج codeart-sandbox ناموفق بود." }
    Write-Host "[✓] ایمیج codeart-sandbox آماده شد." -ForegroundColor Green
  } else {
    Write-Host "[✓] ایمیج سندباکس codeart-sandbox:latest آماده است." -ForegroundColor DarkGreen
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
  Write-Host "حالت اجرا را انتخاب کنید:" -ForegroundColor White
  Write-Host "  [1] وب کامل CodeArt (سرور لوکال + پیش‌نمایش Docker) [پیشنهادی]"
  Write-Host "  [2] اپلیکیشن دسکتاپ CodeArt (Electron + Codex CLI + کلید شخصی)"
  Write-Host "  [3] شبیه‌سازی کامل سرور پروداکشن روی Docker (Nginx + Socket Proxy + 2x Postgres)"
  Write-Host "  [4] توقف همه سرویس‌ها و کانتینرهای لوکال"
  Write-Host ""
  $choice = Read-Host "شماره گزینه را بزنید (Enter = گزینه 1)"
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
  Write-Host "[*] در حال متوقف کردن سرویس‌ها..." -ForegroundColor Yellow
  docker compose -f docker-compose.production.yml down 2>$null | Out-Null
  docker compose down 2>$null | Out-Null
  $ws = docker ps -aq --filter "name=codeart-ws-"
  if ($ws) { docker rm -f $ws | Out-Null }
  Write-Host "[✓] همه سرویس‌ها و کانتینرهای CodeArt متوقف و پاک‌سازی شدند." -ForegroundColor Green
  exit 0
}

Ensure-EnvLocal
Ensure-DockerRunning
Ensure-NodeDeps
Ensure-PostgresAndSandbox

if ($Mode -eq 'prod') {
  $wsHost = (Resolve-Path (Join-Path $RootDir 'data\workspaces')).Path -replace '\\', '/'
  $env:CODEART_WORKSPACES_HOST_DIR = $wsHost
  Write-Host "[*] راه‌اندازی پشته کامل پروداکشن روی http://localhost ..." -ForegroundColor Yellow
  Open-UrlWhenReady -HealthUrl 'http://127.0.0.1/api/health' -OpenUrl 'http://localhost'
  docker compose -f docker-compose.production.yml up -d --build
  if ($LASTEXITCODE -ne 0) { throw "اجرای docker-compose.production.yml ناموفق بود." }
  Write-Host "[✓] سرویس پروداکشن روی http://localhost در حال اجراست." -ForegroundColor Green
  Write-Host "    ورود ادمین: admin@codeart.local / ChangeMeAdmin123!" -ForegroundColor Cyan
  exit 0
}

if ($Mode -eq 'desktop') {
  if (-not (Test-Port5173Open)) {
    Write-Host "[*] در حال روشن کردن سرور وب لوکال (پورت 5173) در پس‌زمینه برای اتصال دسکتاپ..." -ForegroundColor Yellow
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'pnpm run dev' -WorkingDirectory $RootDir -WindowStyle Minimized | Out-Null
    for ($i = 0; $i -lt 45; $i++) {
      if (Test-Port5173Open) { break }
      Start-Sleep -Seconds 1
    }
  } else {
    Write-Host "[✓] سرور لوکال روی پورت 5173 از قبل روشن است." -ForegroundColor DarkGreen
  }

  $exePath = Join-Path $RootDir 'dist\win-unpacked\CodeArt.exe'
  if (Test-Path $exePath) {
    Write-Host "[*] اجرای اپلیکیشن دسکتاپ CodeArt.exe ..." -ForegroundColor Green
    Start-Process -FilePath $exePath | Out-Null
  } else {
    Write-Host "[*] اجرای Electron در حالت توسعه (pnpm run electron:dev)..." -ForegroundColor Green
    pnpm run electron:dev
  }
  exit 0
}

# Mode -eq 'web'
Write-Host ""
Write-Host "[✓] همه‌چیز آماده است! در حال اجرای سرور روی http://localhost:5173 ..." -ForegroundColor Green
Write-Host "    ورود ادمین: admin@codeart.local / ChangeMeAdmin123!" -ForegroundColor Cyan
Write-Host "    (برای بستن سرور در پایان کار، این پنجره را ببندید یا Ctrl+C بزنید)" -ForegroundColor DarkGray
Write-Host ""

Open-UrlWhenReady -HealthUrl 'http://127.0.0.1:5173/api/health' -OpenUrl 'http://localhost:5173'
pnpm run dev
