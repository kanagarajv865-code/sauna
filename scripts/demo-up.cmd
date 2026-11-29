@echo off
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0demo-up.ps1" %*
exit /b %ERRORLEVEL%
