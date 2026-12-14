@echo off
REM ======================================================
REM 三维场景编辑工具 - 一键启动脚本 (Windows)
REM 用法: 双击 start.bat
REM 可选: start.bat clean 强制清空重装依赖
REM ======================================================
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "PORT=5173"
set "URL=http://localhost:%PORT%"
set "CLEAN_MODE=0"
if /i "%~1"=="clean" set "CLEAN_MODE=1"

echo ==========================================
echo   三维场景编辑工具 3.0 - 启动中
echo ==========================================

REM 1. 检查 Node.js
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 18 或更高版本。
  echo        下载地址: https://nodejs.org/
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo [信息] Node.js 版本: %NODE_VER%

REM 2. 检查 npm.cmd，避开 powershell npm.ps1
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 npm.cmd，请重新安装 Node.js。
  pause
  exit /b 1
)

REM 强制清理模式
if %CLEAN_MODE% equ 1 (
  echo [信息] 清理模式：删除 node_modules、package-lock.json
  if exist node_modules rmdir /s /q node_modules
  if exist package-lock.json del package-lock.json
)

REM 3. 安装依赖
if not exist "node_modules" (
  echo [信息] 正在安装依赖...
  call npm.cmd install
  if errorlevel 1 (
    echo [警告] npm install 失败，尝试切换淘宝源重试
    call npm.cmd config set registry https://registry.npmmirror.com
    call npm.cmd install
    if errorlevel 1 (
      echo [错误] 依赖安装仍然失败。
      echo       常见原因：Node版本不匹配、网络、rollup可选依赖缺失。
      echo       可以尝试手动执行：npm.cmd install @rollup/rollup-win32-x64-msvc --save-optional
      pause
      exit /b 1
    )
  )
  echo [信息] 依赖安装完成。
) else (
  echo [信息] node_modules 已存在，跳过安装；如需重装请执行 start.bat clean
)

echo [信息] 正在启动开发服务器: %URL%
echo ------------------------------------------
echo [提示] 服务启动后浏览器会自动打开，若未打开请手动访问 %URL%
echo [提示] 按 Ctrl + C 可停止服务。

REM 延迟打开浏览器
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 4; Start-Process '%URL%'"

REM 启动 vite，使用 npm.cmd
call npm.cmd run dev

echo.
echo [信息] 开发服务器已停止。
pause
endlocal