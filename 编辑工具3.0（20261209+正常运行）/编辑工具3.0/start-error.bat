@echo off
REM ======================================================
REM 三维场景编辑工具 - 一键启动脚本 (Windows)
REM 用法: 双击 start.bat
REM ======================================================


setlocal enabledelayedexpansion
cd /d "%~dp0"

set "PORT=5173"
set "URL=http://localhost:%PORT%"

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

REM 2. 检查 npm
where npm >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 npm，请重新安装 Node.js。
  pause
  exit /b 1
)

REM 3. 安装依赖（首次运行或依赖缺失时）
if not exist "node_modules" (
  echo [信息] 未找到 node_modules，正在安装依赖（首次运行可能需要几分钟）...
  call npm install
  if errorlevel 1 (
    echo [错误] 依赖安装失败，请检查网络或 npm 源配置。
    pause
    exit /b 1
  )
  echo [信息] 依赖安装完成。
) else (
  echo [信息] 依赖已存在，跳过安装。
)

echo [信息] 正在启动开发服务器: %URL%
echo ------------------------------------------
echo [提示] 服务启动后浏览器会自动打开，若未打开请手动访问 %URL%
echo [提示] 按 Ctrl + C 可停止服务。

REM 4. 延迟打开浏览器
start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 4; Start-Process '%URL%'"

REM 5. 启动 Vite 开发服务器
call npm run dev

echo.
echo [信息] 开发服务器已停止。
pause
endlocal
