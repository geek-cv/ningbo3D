/** 工具调用审计：只保留最近 100 条，避免 Agent 高频调用造成内存增长 */
export interface WebMCPAuditEntry {
  at: number
  tool: string
  input: string
  ok: boolean
  durationMs: number
}

const MAX_AUDIT = 100
const entries: WebMCPAuditEntry[] = []

export function recordAudit(tool: string, input: unknown, ok: boolean, durationMs: number) {
  let inputText = ''
  try {
    inputText = JSON.stringify(input ?? {})
  } catch {
    inputText = '[unserializable input]'
  }
  entries.push({
    at: Date.now(),
    tool,
    input: inputText.length > 500 ? `${inputText.slice(0, 500)}…` : inputText,
    ok,
    durationMs
  })
  if (entries.length > MAX_AUDIT) entries.splice(0, entries.length - MAX_AUDIT)
  // 调试用：不输出完整入参，避免把用户数据刷到控制台
  if (!ok) console.warn('[webmcp]', tool, 'failed', inputText.slice(0, 200))
}

export function getWebMCPAuditLog(): WebMCPAuditEntry[] {
  return entries.map((item) => ({ ...item }))
}
