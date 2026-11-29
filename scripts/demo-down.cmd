@echo off
setlocal
where powershell.exe >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0demo-down.ps1" %*
) else (
  pwsh.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0demo-down.ps1" %*
)
exit /b %ERRORLEVEL%
