@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0" || exit /b 1
node scripts/blog-main.mjs
if errorlevel 1 goto finish
if not exist "node_modules\" (
    echo [obsidian-sync] 正在按锁文件安装依赖，请稍候...
    call npm.cmd ci --prefer-offline --no-audit --no-fund
    if errorlevel 1 goto finish
)
call npm.cmd run sync:obsidian:review

:finish
set "status=%errorlevel%"
pause
exit /b %status%
