export interface AIConfig {
  baseUrl: string
  model: string
  temperature: number
}

export interface MCPToolInfo {
  name: string
  title: string
  description: string
  inputSchema?: {
    type?: string
    properties?: Record<string, MCPToolProperty>
    required?: string[]
    [key: string]: unknown
  }
  readOnly: boolean
  /** 界面分组 */
  category: string
  /** 有副作用，执行前必须弹确认 */
  consequential: boolean
}

export interface MCPToolProperty {
  type?: string
  description?: string
  title?: string
  default?: unknown
  enum?: unknown[]
  minimum?: number
  maximum?: number
  maxLength?: number
  [key: string]: unknown
}

export interface ToolCallRecord {
  name: string
  args: Record<string, unknown>
  ok: boolean
  durationMs: number
  result?: unknown
}

export type ChatEntryRole = 'user' | 'assistant' | 'tool'

export interface ChatExcelSheet {
  name: string
  rowCount: number
  columnCount: number
  /** 预览区使用的前几行，单元格已转为字符串 */
  preview: string[][]
  /** 实际发送给模型的行数 */
  sentRows: number
  truncated: boolean
}

export interface ChatExcelAttachment {
  id: string
  name: string
  size: number
  sheets: ChatExcelSheet[]
  /** 发送给模型的结构化表格文本，不直接展示在气泡中 */
  modelText: string
  warnings: string[]
}

export interface ChatEntry {
  id: string
  role: ChatEntryRole
  content: string
  at: number
  tool?: ToolCallRecord
  pending?: boolean
  /** 仅用于展示的文件摘要 */
  attachments?: ChatExcelAttachment[]
  /** 实际发送给模型的完整内容；用户消息带表格时与展示文本不同 */
  modelContent?: string
}

export interface AgentTurn {
  role: 'user' | 'assistant'
  content: string
}
