@echo off
REM ============================================================
REM  工程气泡图 & PDF 标注工具 —— 离线依赖初始化
REM  双击运行：下载 pdf.min.mjs / pdf.worker.min.mjs / pdf-lib.min.js 到 vendor\
REM  下载完成后即可完全离线运行（HTML 会优先读取 vendor\）
REM ============================================================
chcp 65001 >nul
setlocal EnableDelayedExpansion
title 工程气泡图 PDF 标注工具 - 初始化离线依赖

echo ============================================================
echo   工程气泡图 ^& PDF 标注工具  ——  离线依赖初始化
echo ============================================================
echo.
echo 本工具首次使用需联网下载 3 个依赖库到 vendor\ 目录：
echo   - pdf.min.mjs / pdf.worker.min.mjs   (PDF 渲染与解析)
echo   - pdf-lib.min.js                     (导出带标注的 PDF)
echo 下载完成后即可完全离线运行，无需再联网。
echo.

set "VENDOR=%~dp0vendor"
if not exist "%VENDOR%" mkdir "%VENDOR%"

REM ---------- 待下载文件：显示名|URL|本地文件名 ----------
REM 注意：本地文件名必须与 bubble-tool.html 中引用的 vendor\ 文件名完全一致
set "PDFJS_VER=4.7.76"
set "BASE=https://cdn.jsdelivr.net/npm/pdfjs-dist@%PDFJS_VER%"
set "LIB=https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js"

call :dl "pdf.min.mjs"         "%BASE%/build/pdf.min.mjs"         "pdf.min.mjs"
call :dl "pdf.worker.min.mjs"  "%BASE%/build/pdf.worker.min.mjs"  "pdf.worker.min.mjs"
call :dl "pdf-lib.min.js"      "%LIB%"                            "pdf-lib.min.js"

echo.
if exist "%VENDOR%\pdf.min.mjs" if exist "%VENDOR%\pdf.worker.min.mjs" if exist "%VENDOR%\pdf-lib.min.js" (
  echo [OK] 所有依赖已就绪，工具可完全离线运行。
) else (
  echo [WARN] 部分依赖下载失败，请检查网络后重新运行 init.bat。
)
echo.
echo vendor 目录内容：
dir /b "%VENDOR%" 2>nul
echo.
echo 现在可以：
echo   1. 双击 start.bat 启动本地服务并打开工具（推荐）
echo   2. 或直接用浏览器打开 bubble-tool.html（需联网）
echo.
pause
exit /b 0

REM ---------- 下载子例程 ----------
REM 用法：call :dl "显示名" "URL" "本地文件名"
:dl
set "NAME=%~1"
set "URL=%~2"
set "FILE=%~3"
if exist "%VENDOR%\%FILE%" (
  echo [SKIP] %NAME% 已存在，跳过。
  goto :eof
)
echo [..] 正在下载 %NAME% ...

REM 优先 PowerShell（更可靠，支持 https + TLS 1.2）
where powershell >nul 2>&1
if !ERRORLEVEL! EQU 0 (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "try { [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri '%URL%' -OutFile '%VENDOR%\%FILE%' -UseBasicParsing; Write-Host '[OK] %NAME% 下载完成' } catch { Write-Host '[ERR] %NAME% 下载失败:' $_.Exception.Message }"
  if exist "%VENDOR%\%FILE%" goto :eof
)

REM 回退：certutil（参数顺序为 -urlcache -f URL outfile，URL 必须在 outfile 之前）
certutil -urlcache -f "%URL%" "%VENDOR%\%FILE%" >nul 2>&1
if exist "%VENDOR%\%FILE%" (
  echo [OK] %NAME% 下载完成 ^(certutil^)
  goto :eof
)

REM 最后回退：bitsadmin
bitsadmin /transfer "dl_%FILE%" "%URL%" "%VENDOR%\%FILE%" >nul 2>&1
if exist "%VENDOR%\%FILE%" (
  echo [OK] %NAME% 下载完成 ^(bitsadmin^)
  goto :eof
)

echo [ERR] %NAME% 下载失败，请检查网络或手动放入 vendor\%FILE%
goto :eof

