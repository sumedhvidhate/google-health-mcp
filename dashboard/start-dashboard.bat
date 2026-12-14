@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed. Install it with:  winget install OpenJS.NodeJS.LTS
  echo Then close this window and double-click this file again.
  pause
  exit /b 1
)
node dashboard.mjs --open %*
pause
