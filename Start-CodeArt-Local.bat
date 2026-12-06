@echo off
chcp 65001 >nul
setlocal
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-local.ps1" -Mode menu
if errorlevel 1 (
  echo.
  echo [خطا] اجرای CodeArt با مشکل مواجه شد. پیام بالا را بررسی کنید.
  pause
)
