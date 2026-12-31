@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0" || exit /b 1
node scripts/blog-main.mjs --upload
set "status=%errorlevel%"
pause
exit /b %status%
