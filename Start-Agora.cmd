@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer and reopen this launcher.
  pause
  exit /b 1
)
node agora.cjs serve
if errorlevel 1 pause
