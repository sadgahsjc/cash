@echo off
setlocal
cd /d "%~dp0"
set "PATH=%CD%\.runtime;%PATH%"
where node >nul 2>nul || (echo Install Node.js 24 LTS first. & pause & exit /b 1)
if not exist node_modules\express (call npm ci --omit=dev || (pause & exit /b 1))
set PORT=3001
set HOST=127.0.0.1
start "" "http://127.0.0.1:3001/"
node server.js
if errorlevel 1 pause
