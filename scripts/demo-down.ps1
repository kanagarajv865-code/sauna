[CmdletBinding()]
param(
  [switch]$Volumes,
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$ExtraArgs = @()
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false

foreach ($arg in $ExtraArgs) {
  switch ($arg) {
    "--volumes" { $Volumes = $true }
    "-v"        { $Volumes = $true }
    "--"        { }
    default {
      Write-Host "[EigenSauna Demo] Unknown option: $arg" -ForegroundColor Red
      Write-Host "Usage: .\scripts\demo-down.cmd [-Volumes|--volumes|-v]" -ForegroundColor Yellow
      exit 1
    }
  }
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

$dockerCmd = Get-Command docker -ErrorAction SilentlyContinue
if (-not $dockerCmd) {
  Write-Host "[EigenSauna Demo] Docker CLI not found; nothing to stop." -ForegroundColor Yellow
  exit 0
}

$previousPreference = $ErrorActionPreference
$ErrorActionPreference = "Continue"
try {
  $global:LASTEXITCODE = 0
  if ($Volumes) {
    Write-Host "==> Stopping EigenSauna Docker services and resetting local demo volumes..." -ForegroundColor Cyan
    & docker compose down -v
  } else {
    Write-Host "==> Stopping EigenSauna Docker services (Postgres + Redis)..." -ForegroundColor Cyan
    & docker compose down
  }
  $exitCode = if ($null -eq $LASTEXITCODE) { 0 } else { [int]$LASTEXITCODE }
} finally {
  $ErrorActionPreference = $previousPreference
}

if ($exitCode -ne 0) {
  Write-Host "[EigenSauna Demo] ERROR: docker compose down failed with exit code $exitCode." -ForegroundColor Red
  exit $exitCode
}

Write-Host "EigenSauna local demo services stopped." -ForegroundColor Green
