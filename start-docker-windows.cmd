@echo off
setlocal
cd /d "%~dp0"
call "%~dp0start-local.cmd" --docker %*
exit /b %errorlevel%
