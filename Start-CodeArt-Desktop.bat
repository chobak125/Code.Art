@echo off
chcp 65001 >nul
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -Mode desktop
if errorlevel 1 (
  echo.
  echo [خطا] اجرای نسخه دسکتاپ CodeArt با مشکل مواجه شد.
  pause
)
