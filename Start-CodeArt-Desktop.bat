@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -Mode desktop
if errorlevel 1 (
  echo.
  echo [ERROR] CodeArt Desktop failed to start. See message above.
  pause
)
