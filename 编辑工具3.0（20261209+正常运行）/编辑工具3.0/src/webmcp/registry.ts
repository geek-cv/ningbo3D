import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import { recordAudit } from './audit'
import { confirmToolExecution } from './confirm'
import type { WebMCPResult } from './result'

/** 统一包装工具执行：确认 → 异常转结构化错误 → 记录审计 → 保证返回值可序列化 */
export function wrapTools(tools: WebMCP.ModelContextTool[]): WebMCP.ModelContextTool[] {
  return tools.map((tool) => ({
    ...tool,
    execute: async (input: Record<string, unknown>, options: WebMCP.ToolExecuteCallbackOptions) => {
      const startedAt = performance.now()
      try {
        const approved = await confirmToolExecution(tool, input)
        if (!approved) {
          const result: WebMCPResult<unknown> = {
            ok: false,
            error: { code: 'USER_CANCELLED', message: '用户取消了本次操作' }
          }
          recordAudit(tool.name, input, false, performance.now() - startedAt)
          return result
        }
        const result = (await tool.execute(input, options)) as WebMCPResult<unknown>
        recordAudit(tool.name, input, Boolean(result?.ok), performance.now() - startedAt)
        return result
      } catch (e: any) {
        const result: WebMCPResult<unknown> = {
          ok: false,
          error: {
            code: 'TOOL_EXCEPTION',
            message: e?.message || String(e)
          }
        }
        recordAudit(tool.name, input, false, performance.now() - startedAt)
        return result
      }
    }
  }))
}

export async function registerAll(
  context: WebMCP.ModelContext,
  tools: WebMCP.ModelContextTool[],
  signal: AbortSignal
): Promise<number> {
  let registered = 0
  for (const tool of tools) {
    try {
      await context.registerTool(tool, { signal })
      registered += 1
    } catch (e) {
      console.warn(`[webmcp] 工具「${tool.name}」注册失败`, e)
    }
  }
  return registered
}
