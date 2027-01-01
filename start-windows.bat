@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 or later is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)
node server\start.mjs
if errorlevel 1 pause
