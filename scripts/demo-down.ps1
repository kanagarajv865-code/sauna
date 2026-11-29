[CmdletBinding()]
param(
  [switch]$Volumes
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

$dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if (-not $dockerCmd) {
  Write-Host "[EigenSauna Demo] Docker CLI not found; nothing to stop." -ForegroundColor Yellow
  exit 0
}

if ($Volumes) {
  Write-Host "==> Stopping EigenSauna Docker services and resetting local demo volumes..." -ForegroundColor Cyan
  & docker compose down -v
} else {
  Write-Host "==> Stopping EigenSauna Docker services (Postgres + Redis)..." -ForegroundColor Cyan
  & docker compose down
}

if ($LASTEXITCODE -ne 0) {
  Write-Host "[EigenSauna Demo] ERROR: docker compose down failed with exit code $LASTEXITCODE." -ForegroundColor Red
  exit $LASTEXITCODE
}

Write-Host "EigenSauna local demo services stopped." -ForegroundColor Green
