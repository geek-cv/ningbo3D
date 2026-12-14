@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "PORT=5173"
set "URL=http://localhost:%PORT%"
set "CLEAN_MODE=0"
if /i "%~1"=="clean" set "CLEAN_MODE=1"

echo ==========================================
echo   3D Editor Tool 3.0 - Starting
echo ==========================================

REM Check Node.js
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found, please install Node.js 18+.
  pause
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo [INFO] Node version: %NODE_VER%

REM Check npm.cmd
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm.cmd not found, reinstall Node.js.
  pause
  exit /b 1
)

if %CLEAN_MODE% equ 1 (
  echo [INFO] Clean mode: remove node_modules and lock file
  if exist node_modules rmdir /s /q node_modules
  if exist package-lock.json del package-lock.json
)

if not exist "node_modules" (
  echo [INFO] Installing dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo [WARN] npm install failed, try npmmirror
    call npm.cmd config set registry https://registry.npmmirror.com
    call npm.cmd install
    if errorlevel 1 (
      echo [ERROR] Install failed.
      pause
      exit /b 1
    )
  )
  echo [INFO] Dependencies installed.
) else (
  echo [INFO] node_modules exists, skip install. Use "start.bat clean" to reinstall.
)

echo [INFO] Dev server: %URL%
echo ------------------------------------------
echo [TIP] Browser will open automatically after a few seconds.
echo [TIP] Press Ctrl + C to stop server.

start "" /b powershell -NoProfile -Command "Start-Sleep -Seconds 4; Start-Process '%URL%'"

call npm.cmd run dev

echo.
echo [INFO] Server stopped.
pause
endlocal