#!/usr/bin/env bash
# ======================================================
# 三维场景编辑工具 - 一键启动脚本 (macOS / Linux)
# 用法: ./start.sh  或  bash start.sh
# ======================================================

set -e

# 切换到脚本所在目录（项目根目录）
cd "$(dirname "$0")"

PORT=5173
URL="http://localhost:${PORT}"

echo "=========================================="
echo "  三维场景编辑工具 3.0 - 启动中"
echo "=========================================="

# 1. 检查 Node.js
if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 18 或更高版本。"
  echo "       下载地址: https://nodejs.org/"
  exit 1
fi

NODE_VER=$(node -v)
echo "[信息] Node.js 版本: ${NODE_VER}"

# 2. 检查 npm
if ! command -v npm >/dev/null 2>&1; then
  echo "[错误] 未检测到 npm，请重新安装 Node.js。"
  exit 1
fi

# 3. 安装依赖（首次运行或依赖缺失时）
if [ ! -d "node_modules" ]; then
  echo "[信息] 未找到 node_modules，正在安装依赖（首次运行可能需要几分钟）..."
  npm install
  if [ $? -ne 0 ]; then
    echo "[错误] 依赖安装失败，请检查网络或 npm 源配置。"
    exit 1
  fi
  echo "[信息] 依赖安装完成。"
else
  echo "[信息] 依赖已存在，跳过安装。"
fi

# 4. 打开浏览器（服务启动后）
open_browser() {
  sleep 4
  if command -v open >/dev/null 2>&1; then
    open "${URL}"          # macOS
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "${URL}"      # Linux
  fi
}
open_browser &
BROWSER_PID=$!

echo "[信息] 正在启动开发服务器: ${URL}"
echo "------------------------------------------"

# 5. 启动 Vite 开发服务器
npm run dev

# 启动失败时关闭后台浏览器 opener
kill "${BROWSER_PID}" >/dev/null 2>&1 || true
