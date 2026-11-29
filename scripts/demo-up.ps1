[CmdletBinding()]
param(
  [switch]$CheckOnly,
  [switch]$SkipInstall,
  [switch]$NoDocker,
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs = @()
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false

foreach ($arg in $ExtraArgs) {
  switch ($arg) {
    "--check"        { $CheckOnly = $true }
    "--skip-install" { $SkipInstall = $true }
    "--no-docker"    { $NoDocker = $true }
    "--"             { }
    default {
      Write-Host "[EigenSauna Demo] Unknown option: $arg" -ForegroundColor Red
      Write-Host "Usage: .\scripts\demo-up.cmd [-CheckOnly|--check] [-SkipInstall|--skip-install] [-NoDocker|--no-docker]" -ForegroundColor Yellow
      exit 1
    }
  }
}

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

function Invoke-Native {
  param(
    [Parameter(Mandatory = $true)][string]$FilePath,
    [string[]]$Arguments = @(),
    [switch]$Quiet
  )

  $previousPreference = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    $global:LASTEXITCODE = 0
    if ($Quiet) {
      $rawOutput = & $FilePath @Arguments 2>&1
    } else {
      & $FilePath @Arguments
      $rawOutput = $null
    }
    $exitCode = if ($null -eq $LASTEXITCODE) { 0 } else { [int]$LASTEXITCODE }
    return [PSCustomObject]@{
      ExitCode = $exitCode
      Output   = if ($null -eq $rawOutput) { "" } else { ($rawOutput | Out-String).Trim() }
    }
  } finally {
    $ErrorActionPreference = $previousPreference
  }
}

function Invoke-Checked([string]$FilePath, [string[]]$Arguments) {
  $result = Invoke-Native -FilePath $FilePath -Arguments $Arguments
  if ($result.ExitCode -ne 0) {
    Fail "Command failed ($FilePath $($Arguments -join ' ')) with exit code $($result.ExitCode)."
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
$nodeResult = Invoke-Native -FilePath "node" -Arguments @("-v") -Quiet
if ($nodeResult.ExitCode -ne 0) {
  Fail "Failed to check Node.js version (exit code $($nodeResult.ExitCode))."
}
$nodeVersionRaw = ($nodeResult.Output -split '\r?\n' | Where-Object { $_.Trim() -ne "" } | Select-Object -Last 1).Trim()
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
$pnpmResult = Invoke-Native -FilePath "pnpm" -Arguments @("-v") -Quiet
if ($pnpmResult.ExitCode -ne 0) {
  Fail "Failed to check pnpm version (exit code $($pnpmResult.ExitCode))."
}
$pnpmVersion = ($pnpmResult.Output -split '\r?\n' | Where-Object { $_.Trim() -ne "" } | Select-Object -Last 1).Trim()
Write-Host "  pnpm:    v$pnpmVersion"

if (-not $NoDocker) {
  $dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
  if (-not $dockerCmd) {
    Fail "Docker Desktop is required. Install Docker Desktop for Windows and start it before running the demo."
  }
  $dockerInfo = Invoke-Native -FilePath "docker" -Arguments @("info") -Quiet
  if ($dockerInfo.ExitCode -ne 0) {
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

  $composeWait = Invoke-Native -FilePath "docker" -Arguments @("compose", "up", "-d", "--wait")
  if ($composeWait.ExitCode -ne 0) {
    Write-Host "  docker compose --wait unavailable or exited early; retrying with standard start + health wait..."
    Invoke-Checked "docker" @("compose", "up", "-d")

    $maxAttempts = 30
    for ($i = 1; $i -le $maxAttempts; $i++) {
      $pgCheck = Invoke-Native -FilePath "docker" -Arguments @("compose", "exec", "-T", "postgres", "sh", "-c", 'pg_isready -h 127.0.0.1 -U ${POSTGRES_USER:-privesauna} -d ${POSTGRES_DB:-privesauna}') -Quiet
      $redisCheck = Invoke-Native -FilePath "docker" -Arguments @("compose", "exec", "-T", "redis", "redis-cli", "ping") -Quiet
      $pgOk = ($pgCheck.ExitCode -eq 0)
      $redisOk = ($redisCheck.ExitCode -eq 0) -and ($redisCheck.Output -match "PONG")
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
Write-Host "    PAYMENTS_PROVIDER=stub | CALENDAR_PROVIDER_MODE=stub | ANALYTICS_PROVIDER=stub"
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
