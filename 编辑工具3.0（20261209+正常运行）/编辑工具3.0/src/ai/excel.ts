import type { ChatExcelAttachment, ChatExcelSheet } from './types'

/** 允许在对话中上传的表格类型 */
export const EXCEL_ACCEPT = '.xlsx,.xls,.csv,.tsv'
export const MAX_EXCEL_FILES = 3
export const MAX_EXCEL_FILE_BYTES = 20 * 1024 * 1024

const MAX_SHEETS = 8
const MAX_MODEL_ROWS = 300
const MAX_PREVIEW_ROWS = 8
const MAX_COLS = 20
const MAX_CELL_CHARS = 100
const MAX_MODEL_CHARS = 40_000

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text =
    value instanceof Date
      ? value.toISOString().replace('T', ' ').slice(0, 19)
      : String(value)
  return text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_CELL_CHARS)
}

function markdownCell(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')
}

export function excelColumnLabel(index: number): string {
  let n = index + 1
  let label = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    n = Math.floor((n - 1) / 26)
  }
  return label
}

function sheetBlock(sheet: ChatExcelSheet, data: string[][], budget: number): { text: string; sentRows: number } {
  if (!sheet.rowCount || !sheet.columnCount) {
    return { text: `工作表「${sheet.name}」：空表。`, sentRows: 0 }
  }
  const header = `| 行 | ${Array.from({ length: Math.min(sheet.columnCount, MAX_COLS) }, (_, i) => excelColumnLabel(i)).join(' | ')} |`
  const divider = `| --- | ${Array.from({ length: Math.min(sheet.columnCount, MAX_COLS) }, () => '---').join(' | ')} |`
  const lines = [`工作表「${sheet.name}」：共 ${sheet.rowCount} 行 × ${sheet.columnCount} 列。`, header, divider]
  let used = lines.join('\n').length
  let sentRows = 0
  for (let i = 0; i < data.length; i += 1) {
    const line = `| ${i + 1} | ${data[i].map((cell) => markdownCell(cell)).join(' | ')} |`
    if (used + line.length + 1 > budget) break
    lines.push(line)
    used += line.length + 1
    sentRows += 1
  }
  const omitted = sheet.rowCount - sentRows
  if (omitted > 0) {
    lines.push(`（以下省略 ${omitted} 行；如需完整数据请缩小文件或指定分析范围）`)
  }
  if (sheet.columnCount > MAX_COLS) {
    lines.push(`（仅提供前 ${MAX_COLS} 列，原表共 ${sheet.columnCount} 列）`)
  }
  return { text: lines.join('\n'), sentRows }
}

/** 浏览器端解析 Excel/CSV：生成用于预览的摘要与发送给模型的结构化文本，不上传文件 */
export async function parseExcelFile(file: File): Promise<Omit<ChatExcelAttachment, 'id'>> {
  if (!/\.(xlsx|xls|csv|tsv)$/i.test(file.name)) {
    throw new Error('仅支持 .xlsx、.xls、.csv、.tsv 格式')
  }
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error(`文件超过 ${formatBytes(MAX_EXCEL_FILE_BYTES)} 限制`)
  }

  // 延迟加载 SheetJS：只有真正上传表格时才拉取解析库，避免拖慢 AI 面板首屏
  const XLSX = await import('xlsx')
  const buffer = await file.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
  const names = workbook.SheetNames
  if (!names.length) throw new Error('文件中没有可读取的工作表')

  const sheets: ChatExcelSheet[] = []
  const blocks: string[] = []
  const warnings: string[] = []
  let usedChars = 0
  let totalRows = 0

  for (let index = 0; index < names.length; index += 1) {
    if (index >= MAX_SHEETS) {
      warnings.push(`仅解析前 ${MAX_SHEETS} 个工作表，其余 ${names.length - MAX_SHEETS} 个未解析`)
      break
    }
    const name = names[index]
    const worksheet = workbook.Sheets[name]
    const raw = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      defval: '',
      blankrows: false,
      raw: false,
      dateNF: 'yyyy-mm-dd hh:mm:ss'
    })
    const rowCount = raw.length
    const columnCount = raw.reduce((max, row) => Math.max(max, row.length), 0)
    const colLimit = Math.min(columnCount, MAX_COLS)
    const previewRows = raw
      .slice(0, MAX_PREVIEW_ROWS)
      .map((row) => Array.from({ length: colLimit }, (_, col) => cellText(row[col])))
    const dataRows = raw
      .slice(0, MAX_MODEL_ROWS)
      .map((row) => Array.from({ length: colLimit }, (_, col) => cellText(row[col])))
    const truncated = rowCount > MAX_MODEL_ROWS || columnCount > MAX_COLS
    const sheet: ChatExcelSheet = {
      name,
      rowCount,
      columnCount,
      preview: previewRows,
      sentRows: 0,
      truncated
    }

    const remaining = MAX_MODEL_CHARS - usedChars
    const block = sheetBlock(sheet, dataRows, remaining)
    if (block.sentRows === 0 && rowCount > 0) {
      warnings.push(`表格内容过长，工作表「${name}」未发送给模型`)
      sheets.push({ ...sheet, sentRows: 0 })
      break
    }
    const text = `${block.text}\n`
    blocks.push(text)
    usedChars += text.length
    sheets.push({ ...sheet, sentRows: block.sentRows })
    totalRows += rowCount

    if (truncated) {
      warnings.push(`工作表「${name}」共 ${rowCount} 行 × ${columnCount} 列，已截取前 ${block.sentRows} 行、前 ${colLimit} 列`)
    }
    if (usedChars >= MAX_MODEL_CHARS) {
      const rest = names.length - index - 1
      if (rest > 0) warnings.push(`表格内容较多，其余 ${rest} 个工作表未发送给模型`)
      break
    }
  }

  const modelText = [
    `【用户上传的 Excel 表格】${file.name}（${formatBytes(file.size)}，${sheets.length} 个工作表，合计约 ${totalRows} 行）`,
    '以下是从文件中解析出的结构化内容，请基于这些数据回答；不要编造表格中不存在的单元格。',
    ...blocks
  ].join('\n\n')

  return { name: file.name, size: file.size, sheets, modelText, warnings }
}
