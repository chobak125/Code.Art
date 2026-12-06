@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -Mode menu
if errorlevel 1 (
  echo.
  echo [ERROR] CodeArt failed to start. See message above.
  pause
)
