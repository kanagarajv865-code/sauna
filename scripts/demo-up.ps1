[CmdletBinding()]
param(
  [switch]$CheckOnly,
  [switch]$SkipInstall,
  [switch]$NoDocker
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

function Write-Step([string]$Message) {
  Write-Host ""
  Write-Host "==> $Message" -ForegroundColor Cyan
}

function Fail([string]$Message) {
  Write-Host ""
  Write-Host "[EigenSauna Demo] ERROR: $Message" -ForegroundColor Red
  exit 1
}

function Invoke-Checked([string]$FilePath, [string[]]$Arguments) {
  & $FilePath @Arguments
  if ($LASTEXITCODE -ne 0) {
    Fail "Command failed ($FilePath $($Arguments -join ' ')) with exit code $LASTEXITCODE."
  }
}

Write-Host "======================================================================" -ForegroundColor DarkCyan
Write-Host "  EigenSauna - Local Demo Launcher (Windows / Free Sandbox Mode)" -ForegroundColor White
Write-Host "======================================================================" -ForegroundColor DarkCyan

Write-Step "Checking prerequisites (Node.js 22+, pnpm, Docker Desktop)"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Fail "Node.js 22+ is required. Install Node.js LTS (22+) from https://nodejs.org/ and re-run."
}
$nodeVersionRaw = (& node -v).Trim()
$nodeMajor = 0
if ($nodeVersionRaw -match '^v(\d+)\.') {
  $nodeMajor = [int]$Matches[1]
}
if ($nodeMajor -lt 22) {
  Fail "Node.js 22+ is required (found $nodeVersionRaw). Upgrade Node.js and re-run."
}
Write-Host "  Node.js: $nodeVersionRaw"

$pnpmCmd = Get-Command pnpm -ErrorAction SilentlyContinue
if (-not $pnpmCmd) {
  Fail "pnpm is required. Enable it via 'corepack enable' or 'npm install -g pnpm' and re-run."
}
$pnpmVersion = (& pnpm -v).Trim()
Write-Host "  pnpm:    v$pnpmVersion"

if (-not $NoDocker) {
  $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
  if (-not $dockerCmd) {
    Fail "Docker Desktop is required. Install Docker Desktop for Windows and start it before running the demo."
  }
  & docker info *> $null
  if ($LASTEXITCODE -ne 0) {
    Fail "Docker Desktop is installed but not running. Start Docker Desktop, wait until the engine is ready, and re-run."
  }
  Write-Host "  Docker:  running"
} else {
  Write-Host "  Docker:  skipped (-NoDocker; expecting local Postgres/Redis)"
}

Write-Step "Preparing local demo environment (.env)"

$envFile = Join-Path $RepoRoot ".env"
$envDemoFile = Join-Path $RepoRoot ".env.demo"

if (-not (Test-Path $envFile)) {
  if (-not (Test-Path $envDemoFile)) {
    Fail "Missing .env.demo template at $envDemoFile."
  }
  Copy-Item -Path $envDemoFile -Destination $envFile
  Write-Host "  Created .env from .env.demo (DEMO_MODE=true, all external adapters mocked)."
} else {
  Write-Host "  Found existing .env (preserved; enforcing DEMO_MODE=true for this demo session)."
}

# Guarantee safe mock/stub adapters for the entire demo session (zero live payments/emails)
$env:DEMO_MODE = "true"
if (-not $env:NODE_ENV -or $env:NODE_ENV -eq "production") {
  $env:NODE_ENV = "development"
}

if (-not $NoDocker) {
  Write-Step "Starting PostgreSQL 16 (PostGIS + btree_gist) and Redis 7 via Docker Compose"

  & docker compose up -d --wait
  if ($LASTEXITCODE -ne 0) {
    Write-Host "  docker compose --wait unavailable or exited early; retrying with standard start + health wait..."
    Invoke-Checked "docker" @("compose", "up", "-d")

    $maxAttempts = 30
    for ($i = 1; $i -le $maxAttempts; $i++) {
      $pgReady = & docker compose exec -T postgres pg_isready -U privesauna -d privesauna 2>$null
      $pgOk = ($LASTEXITCODE -eq 0)
      $redisReady = & docker compose exec -T redis redis-cli ping 2>$null
      $redisOk = ($LASTEXITCODE -eq 0) -and ($redisReady -match "PONG")
      if ($pgOk -and $redisOk) {
        break
      }
      if ($i -eq $maxAttempts) {
        Fail "Postgres/Redis did not become healthy in time. Inspect logs with 'docker compose logs'."
      }
      Start-Sleep -Seconds 2
    }
  }
  Write-Host "  PostgreSQL and Redis are healthy."
}

if (-not $SkipInstall) {
  Write-Step "Installing workspace dependencies (pnpm install)"
  Invoke-Checked "pnpm" @("install")
}

Write-Step "Generating Prisma client, applying migrations, and seeding demo data"
Invoke-Checked "pnpm" @("db:generate")
Invoke-Checked "pnpm" @("db:migrate:deploy")
Invoke-Checked "pnpm" @("db:seed")

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "  EigenSauna Local Demo Ready (DEMO_MODE=true)" -ForegroundColor White
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "  URLs:"
Write-Host "    Storefront (NL):   http://localhost:3000"
Write-Host "    Sign-in:           http://localhost:3000/inloggen"
Write-Host "    Partner Portal:    http://localhost:3000/partner"
Write-Host "    Admin Console:     http://localhost:3000/admin"
Write-Host "    Health & Mocks:    http://localhost:3000/api/v1/health"
Write-Host ""
Write-Host "  Demo Accounts (password for all: LocalDevPassword123!):"
Write-Host "    Customer:          klant@example.local"
Write-Host "    Partner Alpha:     partner-alpha@example.local  (Utrecht + Amsterdam, 3 suites)"
Write-Host "    Partner Beta:      partner-beta@example.local   (Rotterdam + Eindhoven, 2 suites)"
Write-Host "    Admin:             admin@example.local"
Write-Host ""
Write-Host "  Active Local Mocks (no API keys, no real payments, no real emails):"
Write-Host "    PAYMENTS_PROVIDER=stub | CALENDAR_PROVIDER_MODE=stub"
Write-Host "    EMAIL_PROVIDER=console | STORAGE_PROVIDER=local | MAPS_PROVIDER=stub"
Write-Host ""
Write-Host "  To stop:"
Write-Host "    Press Ctrl+C to stop web & worker, then run 'pnpm demo:down' or '.\scripts\demo-down.cmd'"
Write-Host "======================================================================" -ForegroundColor Green

if ($CheckOnly) {
  Write-Step "Running worker connectivity check (-CheckOnly)"
  Invoke-Checked "pnpm" @("--filter", "@privesauna/worker", "check")
  Write-Host "  Demo check passed." -ForegroundColor Green
  exit 0
}

Write-Step "Starting EigenSauna web app (:3000) and BullMQ worker"
Invoke-Checked "pnpm" @("dev")
