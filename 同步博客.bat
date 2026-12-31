@echo off
chcp 65001 >nul
setlocal

cd /d "%~dp0" || exit /b 1
node scripts/blog-main.mjs
set "status=%errorlevel%"
if not "%status%"=="0" goto finish
if not exist "node_modules\" (
    echo [obsidian-sync] 正在按锁文件安装依赖，请稍候...
    call npm.cmd ci --prefer-offline --no-audit --no-fund
    if errorlevel 1 goto papers
)
call npm.cmd run sync:obsidian

:papers
set "status=%errorlevel%"
call npm.cmd run sync:zotero
if errorlevel 1 (
    echo [zotero-sync] 论文同步失败，已保留原快照。若无法连接，请打开 Zotero 并启用本地 API。
    set "status=1"
)

:finish
pause
exit /b %status%
