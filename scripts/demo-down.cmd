@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0demo-down.ps1" %*
exit /b %ERRORLEVEL%
