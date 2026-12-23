@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer with npm and run this launcher again.
  if /i not "%~1"=="--smoke-test" pause
  exit /b 1
)
node.exe "%~dp0start-local.mjs" %*
if errorlevel 1 (
  if /i not "%~1"=="--smoke-test" pause
  exit /b 1
)
