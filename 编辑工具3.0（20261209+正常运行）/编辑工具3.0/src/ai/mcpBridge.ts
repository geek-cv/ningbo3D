import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { wrapTools } from '@/webmcp/registry'
import { createAllSceneTools } from '@/webmcp/tools'
import { categoryOfTool } from './toolCategories'
import type { WebMCPResult } from '@/webmcp/result'
import type { MCPToolInfo } from './types'

/**
 * 页面内 MCP 工具桥接层。
 * 直接复用 WebMCP 工具定义（同一套名称、描述、JSON Schema、审计与错误结构），
 * 页面内对话不需要依赖 document.modelContext 是否可用，也不影响外部 Agent 的注册开关。
 */
const tools: WebMCP.ModelContextTool[] = wrapTools(createAllSceneTools())

export function listMCPTools(): MCPToolInfo[] {
  return tools.map((tool) => ({
    name: tool.name,
    title: tool.title || tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema as MCPToolInfo['inputSchema'],
    readOnly: Boolean(tool.annotations?.readOnlyHint),
    category: categoryOfTool(tool.name)?.id || 'query',
    consequential: Boolean(tool.annotations?.consequentialHint)
  }))
}

export function getMCPTool(name: string): WebMCP.ModelContextTool | undefined {
  return tools.find((tool) => tool.name === name)
}

export async function callMCPTool(
  name: string,
  input: Record<string, unknown> = {},
  signal?: AbortSignal
): Promise<WebMCPResult<unknown>> {
  const tool = getMCPTool(name)
  if (!tool) {
    return { ok: false, error: { code: 'TOOL_NOT_FOUND', message: `未找到 MCP 工具「${name}」` } }
  }
  const fallback = new AbortController().signal
  const result = (await tool.execute(input, { signal: signal || fallback })) as WebMCPResult<unknown>
  return result ?? { ok: false, error: { code: 'EMPTY_RESULT', message: '工具未返回结果' } }
}
