@echo off
cd /d "%~dp0"
echo Starting Haven at http://127.0.0.1:4173
echo Keep this window open while using the application.
node server.mjs
pause
