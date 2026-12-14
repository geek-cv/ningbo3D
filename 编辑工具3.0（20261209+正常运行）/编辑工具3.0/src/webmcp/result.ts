/** WebMCP 工具统一返回结构：保证可 JSON 序列化，Agent 侧无需处理异常栈 */
export interface WebMCPError {
  code: string
  message: string
}

export interface WebMCPResult<T> {
  ok: boolean
  data?: T
  warnings?: string[]
  error?: WebMCPError
}
