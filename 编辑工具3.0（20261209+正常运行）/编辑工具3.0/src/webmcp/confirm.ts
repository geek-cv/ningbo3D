import type { WebMCP } from '@mcp-b/webmcp-polyfill'

export type ToolConfirmHandler = (tool: WebMCP.ModelContextTool, input: Record<string, unknown>) => Promise<boolean>

let handler: ToolConfirmHandler | null = null

export function setToolConfirmHandler(next: ToolConfirmHandler | null) {
  handler = next
}

/**
 * 有副作用的工具统一走页面确认。
 * 外部 Agent 与页面内对话共用这条路径，调用方无法通过改参数绕过。
 */
export async function confirmToolExecution(
  tool: WebMCP.ModelContextTool,
  input: Record<string, unknown>
): Promise<boolean> {
  if (!tool.annotations?.consequentialHint) return true
  if (!handler) {
    console.warn('[webmcp] 写操作缺少确认处理器，已拒绝执行', tool.name)
    return false
  }
  return handler(tool, input)
}
