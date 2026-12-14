import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { registerAll, wrapTools } from './registry'
import { createAllSceneTools } from './tools'

const STORAGE_KEY = 'scene-editor-3.0:webmcp'

let controller: AbortController | null = null
let installed = false
let installPromise: Promise<boolean> | null = null

/**
 * 是否启用 WebMCP：
 * - `?webmcp=1` 强制开启，`?webmcp=0` 强制关闭；
 * - 开发环境默认开启，方便用 Chrome flag / DevTools 调试；
 * - 生产环境默认关闭，可通过 localStorage 打开。
 */
export function isWebMCPEnabled(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const value = new URLSearchParams(window.location.search).get('webmcp')
    if (value === '0' || value === 'false') return false
    if (value === '1' || value === 'true') return true
    if (import.meta.env.DEV) return true
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

async function ensureContext(): Promise<WebMCP.ModelContext | null> {
  // 原生已提供就直接使用，避免无谓加载 Polyfill
  if (document.modelContext) return document.modelContext
  if (!window.isSecureContext) {
    console.warn('[webmcp] 当前页面不是安全上下文（HTTPS / localhost），WebMCP 不可用')
    return null
  }
  try {
    // Polyfill 只负责提供 document.modelContext 与注册能力；不会自带 AI 客户端
    const { installWebMCP } = await import('@mcp-b/webmcp-polyfill')
    installWebMCP()
  } catch (e) {
    console.warn('[webmcp] Polyfill 加载失败', e)
    return null
  }
  return document.modelContext ?? null
}

/**
 * 安装全部 MCP 工具（查询 / 视图 / 编辑 / 模型 / 生成 / 保存）。幂等：重复调用直接返回当前状态。
 * 工具只读取 Pinia store 的实时状态，不复制业务逻辑，也不修改场景。
 */
export async function installP0WebMCP(): Promise<boolean> {
  if (!isWebMCPEnabled()) return false
  if (installed) return true
  if (installPromise) return installPromise

  installPromise = (async () => {
    const context = await ensureContext()
    if (!context) {
      console.info('[webmcp] 浏览器未提供 document.modelContext，已跳过注册')
      return false
    }

    controller = new AbortController()
    const tools = wrapTools(createAllSceneTools())
    const count = await registerAll(context, tools, controller.signal)
    installed = count > 0
    if (installed) {
      console.info(`[webmcp] 已注册 ${count} 个工具：${tools.map((tool) => tool.name).join('、')}`)
    }
    return installed
  })().finally(() => {
    installPromise = null
  })

  return installPromise
}

/** 卸载工具（页面销毁 / HMR 前调用），避免旧工具操作新页面状态 */
export function disposeP0WebMCP() {
  controller?.abort()
  controller = null
  installed = false
}

/** 供页面内调试或后续工具面板使用 */
export async function getRegisteredWebMCPTools(): Promise<WebMCP.RegisteredTool[]> {
  if (!document.modelContext) return []
  try {
    return await document.modelContext.getTools()
  } catch {
    return []
  }
}
