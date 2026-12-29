@echo off
cd /d "%~dp0"
where node >nul 2>nul && (start "" http://localhost:8080 & node server.mjs 8080) || (start "" http://localhost:8080 & python -m http.server 8080 --bind 127.0.0.1)
pause
