@echo off
chcp 65001 >nul
title Monitor de repelentes
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js: descargalo de https://nodejs.org & pause & exit /b 1)
start "" /min cmd /c "timeout /t 3 >nul & start http://localhost:3177"
node servidor.mjs
pause
