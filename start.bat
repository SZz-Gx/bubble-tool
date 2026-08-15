@echo off
REM ============================================================
REM  工程气泡图 & PDF 标注工具 —— 一键启动
REM  双击运行：启动本地 HTTP 服务并自动打开浏览器
REM  优先使用 Windows 自带的 PowerShell（无需安装 Python/Node 等环境）
REM ============================================================
chcp 65001 >nul
setlocal EnableDelayedExpansion
title 工程气泡图 PDF 标注工具 - 一键启动
cd /d "%~dp0"

echo ============================================================
echo   工程气泡图 ^& PDF 标注工具  ——  一键启动
echo ============================================================
echo.
echo 正在启动本地服务，浏览器将自动打开（关闭本窗口即停止服务）...
echo.

REM ---------- 首选 PowerShell（Windows 7+ 均自带，无需任何安装） ----------
where powershell >nul 2>&1
if !ERRORLEVEL! EQU 0 (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1"
  exit /b 0
)

REM ---------- 回退 python ----------
where python >nul 2>&1
if !ERRORLEVEL! EQU 0 (
  echo [OK] 使用 python 启动服务...
  start "" "http://127.0.0.1:8123/bubble-tool.html"
  python server.py 8123
  exit /b 0
)

REM ---------- 回退 py (Windows launcher) ----------
where py >nul 2>&1
if !ERRORLEVEL! EQU 0 (
  echo [OK] 使用 py 启动服务...
  start "" "http://127.0.0.1:8123/bubble-tool.html"
  py server.py 8123
  exit /b 0
)

REM ---------- 回退 node ----------
where node >nul 2>&1
if !ERRORLEVEL! EQU 0 (
  start "" "http://127.0.0.1:8123/bubble-tool.html"
  echo [OK] 使用 node 启动服务，按 Ctrl+C 停止...
  node -e "const h=require('http'),f=require('fs'),p=require('path');const rt=p.join(process.cwd(),'');const m={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.pdf':'application/pdf','.json':'application/json'};h.createServer((q,s)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u==='/')u='/bubble-tool.html';const fp=p.join(rt,u);if(!fp.startsWith(rt)||!f.existsSync(fp)){s.writeHead(404);s.end('404');return;}s.writeHead(200,{'Content-Type':m[p.extname(fp)]||'application/octet-stream'});f.createReadStream(fp).pipe(s);}).listen(8123,'127.0.0.1');console.log('listening on http://127.0.0.1:8123/');"
  exit /b 0
)

echo [ERR] 系统缺少 PowerShell，无法启动本地服务。
echo 请直接双击 bubble-tool.html 打开（需联网，依赖 CDN 加载库）。
pause
exit /b 1

