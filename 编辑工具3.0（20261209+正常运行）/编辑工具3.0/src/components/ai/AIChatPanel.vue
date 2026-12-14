<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Close, Document, Paperclip, View } from '@element-plus/icons-vue'
import { EXCEL_ACCEPT, MAX_EXCEL_FILES, excelColumnLabel, formatBytes, parseExcelFile } from '@/ai/excel'
import { loadAIConfig, loadAPIKey, saveAIConfig, isAIConfigured } from '@/ai/config'
import { callMCPTool, listMCPTools } from '@/ai/mcpBridge'
import { formatToolResult } from '@/ai/format'
import { TOOL_CATEGORIES, categoryOfTool } from '@/ai/toolCategories'
import {
  MAX_TOOL_ROUNDS,
  runAgent,
  type AgentPhase,
  type AgentProgress,
  type AgentToolEnd,
  type AgentToolStart
} from '@/ai/agent'
import type { ChatEntry, ChatExcelAttachment, MCPToolProperty, ToolCallRecord } from '@/ai/types'
import type { WebMCPResult } from '@/webmcp/result'
import { useToolConfirmStore } from '@/stores/toolConfirmStore'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>()

const confirmStore = useToolConfirmStore()

const tools = listMCPTools()
const entries = ref<ChatEntry[]>([])
const input = ref('')
const busy = ref(false)
const settingsOpen = ref(false)
const config = reactive(loadAIConfig())
const apiKey = ref(loadAPIKey())
const configured = computed(() => isAIConfigured(config))
const bodyRef = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const attachments = ref<ChatExcelAttachment[]>([])
const parsing = ref(false)
const parsingName = ref('')
const previewAttachment = ref<ChatExcelAttachment | null>(null)
const previewSheetIndex = ref(0)

const draft = reactive({ baseUrl: '', model: '', apiKey: '' })
const activeToolName = ref('')
const activeCategory = ref('query')
const toolQuery = ref('')
const toolsOpen = ref(true)
const quickValues = reactive<Record<string, any>>({})
const quickRunning = ref(false)

interface RunStatus {
  phase: AgentPhase
  title: string
  message: string
  round: number
  maxRounds: number
}

const runStatus = ref<RunStatus | null>(null)
const elapsedMs = ref(0)
let clockTimer: ReturnType<typeof setInterval> | null = null
let runStartedAt = 0

const elapsedLabel = computed(() => {
  const ms = elapsedMs.value
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`
  const total = Math.floor(ms / 1000)
  if (total < 60) return `${total}s`
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`
})

const activeTool = computed(() => tools.find((tool) => tool.name === activeToolName.value))
const previewSheet = computed(() => previewAttachment.value?.sheets[previewSheetIndex.value] || null)
const previewColumns = computed(() => {
  const sheet = previewSheet.value
  if (!sheet) return []
  const count = Math.max(sheet.columnCount, ...sheet.preview.map((row) => row.length))
  return Array.from({ length: Math.min(count, 20) }, (_, index) => excelColumnLabel(index))
})
const categoryGroups = computed(() =>
  TOOL_CATEGORIES.map((category) => ({
    ...category,
    count: tools.filter((tool) => tool.category === category.id).length
  }))
)
const activeCategoryInfo = computed(() => categoryGroups.value.find((category) => category.id === activeCategory.value))
const visibleTools = computed(() => {
  const query = toolQuery.value.trim().toLowerCase()
  return tools.filter((tool) => {
    if (tool.category !== activeCategory.value) return false
    if (!query) return true
    return `${tool.name} ${tool.title} ${tool.description}`.toLowerCase().includes(query)
  })
})
const toolProps = computed(() => {
  const properties = activeTool.value?.inputSchema?.properties || {}
  return Object.entries(properties).map(([key, prop]) => ({
    key,
    ...(prop as MCPToolProperty)
  }))
})

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value)
})

/* ------------------------------ 面板尺寸（拖拽调宽 / 放大） ------------------------------ */

const PANEL_MIN_WIDTH = 360
const PANEL_MAX_WIDTH = 920
const WIDTH_KEY = 'ai-panel-width'
const CHAT_INPUT_MIN_HEIGHT = 56
const CHAT_INPUT_MAX_HEIGHT = 360
const CHAT_INPUT_HEIGHT_KEY = 'ai-chat-input-height'
const CHAT_BODY_MIN_HEIGHT = 96

const expanded = ref(false)
const panelWidth = ref(Number(localStorage.getItem(WIDTH_KEY)) || 432)
const resizing = ref(false)
const panelRef = ref<HTMLElement | null>(null)
const composerRef = ref<HTMLElement | null>(null)
const composerInputRef = ref<HTMLTextAreaElement | null>(null)
const composerResizing = ref(false)

function readChatInputHeight() {
  try {
    const stored = Number(localStorage.getItem(CHAT_INPUT_HEIGHT_KEY))
    if (!Number.isFinite(stored) || stored <= 0) return CHAT_INPUT_MIN_HEIGHT
    return Math.min(CHAT_INPUT_MAX_HEIGHT, Math.max(CHAT_INPUT_MIN_HEIGHT, stored))
  } catch {
    return CHAT_INPUT_MIN_HEIGHT
  }
}

const chatInputHeight = ref(readChatInputHeight())
const composerInputStyle = computed(() => ({ height: `${chatInputHeight.value}px` }))
let layoutObserver: ResizeObserver | null = null
let composerResizeCleanup: (() => void) | null = null

const panelStyle = computed(() => {
  if (expanded.value) return {}
  return { width: `${Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, panelWidth.value))}px` }
})

function persistWidth() {
  try {
    localStorage.setItem(WIDTH_KEY, String(panelWidth.value))
  } catch {
    // 隐私模式等场景写不进 localStorage，忽略即可
  }
}

function startResize(event: PointerEvent) {
  if (expanded.value) return
  event.preventDefault()
  resizing.value = true
  const startY = event.clientY
  const startWidth = panelWidth.value
  const move = (e: PointerEvent) => {
    // 从左边缘向左拖 = 变宽
    panelWidth.value = Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, startWidth + (startY - e.clientY)))
  }
  const up = () => {
    resizing.value = false
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    persistWidth()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function toggleExpand() {
  expanded.value = !expanded.value
}

/* ------------------------------ 输入窗口高度（向上拖拽放大） ------------------------------ */

function persistChatInputHeight() {
  try {
    localStorage.setItem(CHAT_INPUT_HEIGHT_KEY, String(chatInputHeight.value))
  } catch {
    // 隐私模式等场景写不进 localStorage，忽略即可
  }
}

function maxChatInputHeight() {
  const panel = panelRef.value
  const composer = composerRef.value
  const textarea = composerInputRef.value
  if (!panel || !composer || !textarea || getComputedStyle(panel).display === 'none' || panel.clientHeight <= 0) {
    return CHAT_INPUT_MAX_HEIGHT
  }
  const head = panel.querySelector<HTMLElement>('.ai-head')?.getBoundingClientRect().height || 0
  const quick = panel.querySelector<HTMLElement>('.ai-quick')?.getBoundingClientRect().height || 0
  const textareaHeight = textarea.getBoundingClientRect().height
  const fixedComposerHeight = Math.max(0, composer.getBoundingClientRect().height - textareaHeight)
  const available = panel.clientHeight - head - quick - fixedComposerHeight - CHAT_BODY_MIN_HEIGHT
  return Math.max(CHAT_INPUT_MIN_HEIGHT, Math.min(CHAT_INPUT_MAX_HEIGHT, available))
}

function clampChatInputHeight() {
  chatInputHeight.value = Math.min(chatInputHeight.value, maxChatInputHeight())
}

function startComposerResize(event: PointerEvent) {
  if (event.pointerType === 'mouse' && event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  clampChatInputHeight()
  const startY = event.clientY
  const startHeight = chatInputHeight.value
  const maxHeight = maxChatInputHeight()
  composerResizing.value = true
  const move = (e: PointerEvent) => {
    // 向上拖动（Y 变小）时增加输入窗口高度，聊天记录区域相应收缩
    chatInputHeight.value = Math.max(CHAT_INPUT_MIN_HEIGHT, Math.min(maxHeight, startHeight + (startY - e.clientY)))
  }
  const up = () => {
    composerResizing.value = false
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    composerResizeCleanup = null
    clampChatInputHeight()
    persistChatInputHeight()
  }
  composerResizeCleanup = up
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

function resetComposerHeight() {
  chatInputHeight.value = CHAT_INPUT_MIN_HEIGHT
  persistChatInputHeight()
}

function setupLayoutObserver() {
  if (typeof ResizeObserver === 'undefined' || layoutObserver || !panelRef.value) return
  const observer = new ResizeObserver(() => {
    if (composerResizing.value || !visible.value) return
    const max = maxChatInputHeight()
    if (chatInputHeight.value > max) chatInputHeight.value = max
  })
  layoutObserver = observer
  observer.observe(panelRef.value)
  const quick = panelRef.value.querySelector<HTMLElement>('.ai-quick')
  if (quick) observer.observe(quick)
  if (composerRef.value) observer.observe(composerRef.value)
}

function handleWindowResize() {
  clampChatInputHeight()
}

watch(visible, (value) => {
  if (!value) return
  nextTick(() => {
    clampChatInputHeight()
    setupLayoutObserver()
  })
})
watch(expanded, () => {
  nextTick(clampChatInputHeight)
})
watch([toolsOpen, activeToolName, () => attachments.value.length, parsing, configured], () => {
  nextTick(clampChatInputHeight)
})

onMounted(() => {
  confirmStore.setPanelMounted(true)
  window.addEventListener('resize', handleWindowResize)
  nextTick(() => {
    clampChatInputHeight()
    setupLayoutObserver()
  })
})
onBeforeUnmount(() => {
  composerResizeCleanup?.()
  window.removeEventListener('resize', handleWindowResize)
  layoutObserver?.disconnect()
  layoutObserver = null
  confirmStore.setPanelMounted(false)
})

const pendingEntries = new Map<string, string>()

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function scrollBottom() {
  nextTick(() => {
    const element = bodyRef.value
    if (element) element.scrollTop = element.scrollHeight
  })
}

function addEntry(entry: ChatEntry) {
  entries.value.push(entry)
  scrollBottom()
}

function toolSummary(name: string, result: WebMCPResult<unknown>): string {
  return formatToolResult(name, result)
}

function findEntry(id: string): ChatEntry | undefined {
  return entries.value.find((entry) => entry.id === id)
}

function stop() {
  abortController?.abort()
}

function startRunClock() {
  stopRunClock()
  runStartedAt = performance.now()
  elapsedMs.value = 0
  clockTimer = setInterval(() => {
    elapsedMs.value = Math.round(performance.now() - runStartedAt)
  }, 200)
}

function stopRunClock() {
  if (clockTimer) {
    clearInterval(clockTimer)
    clockTimer = null
  }
}

function toolTitle(name: string): string {
  return tools.find((tool) => tool.name === name)?.title || name
}

function onProgress(event: AgentProgress) {
  const titles: Record<AgentPhase, string> = {
    thinking: '模型正在分析',
    tool: `正在执行 ${event.toolName || 'MCP 工具'}`,
    observing: '正在整理工具结果',
    finalizing: '正在汇总结果'
  }
  const message =
    event.phase === 'tool' && event.toolIndex && event.toolTotal
      ? `第 ${event.toolIndex}/${event.toolTotal} 个工具 · ${event.toolName || ''}`
      : event.message
  runStatus.value = {
    phase: event.phase,
    title: titles[event.phase],
    message,
    round: event.round,
    maxRounds: event.maxRounds
  }
  scrollBottom()
}

/* ------------------------------ 对话 ------------------------------ */

let abortController: AbortController | null = null

function historyTurns() {
  return entries.value
    .filter((entry) => entry.role === 'user' || entry.role === 'assistant')
    .slice(-20)
    .map((entry) => ({
      role: entry.role as 'user' | 'assistant',
      content: entry.modelContent || entry.content
    }))
}

function attachmentRows(file: ChatExcelAttachment): number {
  return file.sheets.reduce((sum, sheet) => sum + sheet.rowCount, 0)
}

function attachmentMeta(file: ChatExcelAttachment): string {
  return `${file.sheets.length} 表 · ${attachmentRows(file)} 行`
}

function openFilePicker() {
  if (busy.value || parsing.value) return
  fileInput.value?.click()
}

async function addFiles(files: File[]) {
  if (busy.value || parsing.value || !files.length) return
  const slots = MAX_EXCEL_FILES - attachments.value.length
  if (slots <= 0) {
    ElMessage.warning(`每条消息最多上传 ${MAX_EXCEL_FILES} 个表格文件`)
    return
  }
  const queue = files.slice(0, slots)
  if (files.length > slots) ElMessage.warning(`仅添加前 ${slots} 个文件，每条消息最多 ${MAX_EXCEL_FILES} 个`)
  parsing.value = true
  for (const file of queue) {
    parsingName.value = file.name
    try {
      const parsed = await parseExcelFile(file)
      attachments.value.push({ ...parsed, id: uid('xls') })
      if (parsed.warnings.length) ElMessage.warning(`${file.name}：${parsed.warnings[0]}`)
    } catch (e: any) {
      ElMessage.error(`${file.name} 解析失败：${e?.message || e}`)
    }
  }
  parsing.value = false
  parsingName.value = ''
}

async function onFileChange(event: Event) {
  const element = event.target as HTMLInputElement
  if (element.files) await addFiles(Array.from(element.files))
  element.value = ''
}

function removeAttachment(id: string) {
  attachments.value = attachments.value.filter((file) => file.id !== id)
}

function openAttachment(file: ChatExcelAttachment) {
  previewAttachment.value = file
  previewSheetIndex.value = 0
}

function closePreview() {
  previewAttachment.value = null
}

function onToolStart(event: AgentToolStart) {
  const id = uid('tool')
  pendingEntries.set(event.id, id)
  addEntry({
    id,
    role: 'tool',
    content: `正在执行「${toolTitle(event.name)}」…`,
    at: Date.now(),
    pending: true,
    tool: { name: event.name, args: event.args, ok: true, durationMs: 0 }
  })
}

function onToolEnd(event: AgentToolEnd) {
  const id = pendingEntries.get(event.id)
  if (!id) return
  pendingEntries.delete(event.id)
  const entry = findEntry(id)
  if (!entry) return
  entry.pending = false
  entry.tool = {
    name: event.name,
    args: event.args,
    ok: event.ok,
    durationMs: event.durationMs,
    result: event.result
  }
  entry.content = toolSummary(event.name, (event.result || {
    ok: false,
    error: { code: 'EMPTY_RESULT', message: '工具未返回结果' }
  }) as WebMCPResult<unknown>)
  scrollBottom()
}

async function send() {
  const text = input.value.trim()
  const files = attachments.value.slice()
  if ((!text && !files.length) || busy.value) return
  if (!configured.value) {
    openSettings()
    ElMessage.warning('请先配置模型服务（Base URL、模型名，按需填 API Key）')
    return
  }

  const displayText = text || '请分析我上传的表格。'
  const userText = [displayText, ...files.map((file) => file.modelText)].join('\n\n')
  const history = historyTurns()
  addEntry({
    id: uid('user'),
    role: 'user',
    content: displayText,
    modelContent: userText,
    attachments: files.length ? files : undefined,
    at: Date.now()
  })
  input.value = ''
  attachments.value = []
  busy.value = true
  abortController = new AbortController()
  startRunClock()
  runStatus.value = {
    phase: 'thinking',
    title: '正在启动对话',
    message: '正在连接模型服务…',
    round: 1,
    maxRounds: MAX_TOOL_ROUNDS
  }

  try {
    const answer = await runAgent({
      userText,
      history,
      config: { ...config },
      apiKey: apiKey.value,
      signal: abortController.signal,
      callbacks: { onToolStart, onToolEnd, onProgress }
    })
    addEntry({ id: uid('assistant'), role: 'assistant', content: answer, at: Date.now() })
  } catch (e: any) {
    const stopped = e?.name === 'AbortError'
    for (const entry of entries.value) {
      if (entry.pending) {
        entry.pending = false
        if (entry.tool) entry.tool = { ...entry.tool, ok: false }
        entry.content = stopped ? '已停止调用' : '调用中断'
      }
    }
    addEntry({
      id: uid('assistant'),
      role: 'assistant',
      content: stopped
        ? '已停止本次回答。'
        : `对话失败：${e?.message || e}\n\n可检查模型 Base URL、模型名称、API Key，或确认该服务允许浏览器跨域调用。仍可使用下方「MCP 工具」直接调用。`,
      at: Date.now()
    })
  } finally {
    stopRunClock()
    busy.value = false
    runStatus.value = null
    abortController = null
  }
}

function clearChat() {
  entries.value = []
  pendingEntries.clear()
}

/* ------------------------------ MCP 工具直连 ------------------------------ */

function propsOf(name: string) {
  const tool = tools.find((item) => item.name === name)
  const properties = tool?.inputSchema?.properties || {}
  return Object.entries(properties).map(([key, prop]) => ({ key, ...(prop as MCPToolProperty) }))
}

function resetQuickValues(name: string) {
  for (const key of Object.keys(quickValues)) delete quickValues[key]
  for (const prop of propsOf(name)) {
    if (prop.default !== undefined) {
      quickValues[prop.key] = prop.default
    } else if (prop.type === 'boolean') {
      quickValues[prop.key] = ''
    } else if (prop.type === 'number' || prop.type === 'integer') {
      quickValues[prop.key] = undefined
    } else {
      quickValues[prop.key] = ''
    }
  }
}

function openTool(name: string, preset: Record<string, unknown> = {}) {
  const tool = tools.find((item) => item.name === name)
  if (!tool) return
  activeCategory.value = tool.category
  toolsOpen.value = true
  if (propsOf(name).length === 0) {
    void callTool(name, {})
    return
  }
  activeToolName.value = name
  resetQuickValues(name)
  for (const [key, value] of Object.entries(preset)) quickValues[key] = value
}

function buildQuickInput(): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const prop of propsOf(activeToolName.value)) {
    const value = quickValues[prop.key]
    if (value === '' || value === undefined || value === null) continue
    if (prop.type === 'number' || prop.type === 'integer') {
      const num = Number(value)
      if (Number.isFinite(num)) result[prop.key] = num
    } else if (prop.type === 'boolean') {
      result[prop.key] = value === true || value === 'true'
    } else if (prop.type === 'array' || prop.type === 'object') {
      try {
        result[prop.key] = JSON.parse(String(value))
      } catch {
        result[prop.key] = String(value)
      }
    } else {
      result[prop.key] = String(value)
    }
  }
  return result
}

async function callTool(name: string, args: Record<string, unknown>) {
  quickRunning.value = true
  const startedAt = performance.now()
  try {
    const result = await callMCPTool(name, args)
    const record: ToolCallRecord = {
      name,
      args,
      ok: Boolean(result.ok),
      durationMs: Math.round(performance.now() - startedAt),
      result
    }
    addEntry({
      id: uid('tool'),
      role: 'tool',
      content: toolSummary(name, result),
      at: Date.now(),
      tool: record
    })
  } catch (e: any) {
    const result: WebMCPResult<unknown> = {
      ok: false,
      error: { code: 'TOOL_EXCEPTION', message: e?.message || String(e) }
    }
    addEntry({
      id: uid('tool'),
      role: 'tool',
      content: toolSummary(name, result),
      at: Date.now(),
      tool: {
        name,
        args,
        ok: false,
        durationMs: Math.round(performance.now() - startedAt),
        result
      }
    })
  } finally {
    quickRunning.value = false
  }
}

async function runQuickTool() {
  if (!activeToolName.value || quickRunning.value) return
  const name = activeToolName.value
  await callTool(name, buildQuickInput())
}

/* ------------------------------ 配置 ------------------------------ */

function openSettings() {
  draft.baseUrl = config.baseUrl
  draft.model = config.model
  draft.apiKey = apiKey.value
  settingsOpen.value = true
}

function saveSettings() {
  if (!draft.baseUrl.trim() || !draft.model.trim()) {
    ElMessage.warning('Base URL 与模型名不能为空')
    return
  }
  if (!/^https?:\/\//.test(draft.baseUrl.trim())) {
    ElMessage.warning('Base URL 必须以 http:// 或 https:// 开头')
    return
  }
  config.baseUrl = draft.baseUrl.trim()
  config.model = draft.model.trim()
  apiKey.value = draft.apiKey.trim()
  saveAIConfig(config, apiKey.value)
  settingsOpen.value = false
  ElMessage.success('模型服务已保存；API Key 仅保留在当前浏览器会话')
}

function pretty(value: unknown): string {
  try {
    const text = JSON.stringify(value, null, 2)
    return text.length > 30000 ? `${text.slice(0, 30000)}…` : text
  } catch {
    return String(value)
  }
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) nextTick(scrollBottom)
    else previewAttachment.value = null
  }
)
</script>

<template>
  <div
    v-show="visible"
    ref="panelRef"
    class="ai-panel"
    :class="{ expanded, resizing, 'composer-resizing': composerResizing }"
    :style="panelStyle"
  >
    <div class="resize-handle" @pointerdown="startResize"></div>
    <div class="ai-head">
      <div class="ai-title">
        <span class="ai-dot"></span>
        <span>场景 AI 助手</span>
        <span class="ai-badge">MCP · {{ tools.length }}</span>
      </div>
      <div class="ai-head-actions">
        <el-tooltip :content="expanded ? '还原为侧边面板' : '放大对话区域'" placement="bottom">
          <el-button size="small" text @click="toggleExpand">{{ expanded ? '还原' : '放大' }}</el-button>
        </el-tooltip>
        <el-button size="small" text @click="clearChat">清空</el-button>
        <el-button size="small" text @click="openSettings">配置</el-button>
        <el-button size="small" text @click="visible = false">关闭</el-button>
      </div>
    </div>

    <div ref="bodyRef" class="ai-body">
      <div v-if="!entries.length" class="ai-welcome">
        <div class="hello">可以帮你读取当前场景，快速定位设备、核对坐标和数据目录状态。</div>
        <div class="suggestions">
          <button type="button" @click="openTool('scene.get_summary')">场景概览</button>
          <button type="button" @click="openTool('scene.find_objects', { query: '隧道' })">查找隧道</button>
          <button type="button" @click="openTool('workspace.get_status')">目录状态</button>
        </div>
        <div class="muted">支持上传 Excel / CSV 表格，解析后可预览并让模型分析；未配置模型服务时，仍可通过下方 MCP 工具直接调用。</div>
      </div>

      <div v-for="entry in entries" :key="entry.id" class="msg" :class="`msg-${entry.role}`">
        <div v-if="entry.role === 'tool'" class="tool-card" :class="{ pending: entry.pending, failed: entry.tool && !entry.tool.ok }">
          <div class="tool-head">
            <span class="tool-tag">MCP</span>
            <span class="tool-name">{{ entry.tool?.name || 'tool' }}</span>
            <span v-if="entry.pending" class="tool-state">执行中…</span>
            <span v-else-if="entry.tool" class="tool-state">{{ entry.tool.ok ? '成功' : '失败' }} · {{ entry.tool.durationMs }}ms</span>
          </div>
          <div v-if="entry.tool && Object.keys(entry.tool.args).length" class="tool-args">
            {{ pretty(entry.tool.args) }}
          </div>
          <div class="tool-content">{{ entry.content }}</div>
          <details v-if="entry.tool?.result" class="tool-raw">
            <summary>查看原始 JSON</summary>
            <pre>{{ pretty(entry.tool.result) }}</pre>
          </details>
        </div>
        <div v-else-if="entry.role === 'user' && entry.attachments?.length" class="bubble-stack">
          <div class="bubble">{{ entry.content }}</div>
          <div class="bubble-files">
            <button
              v-for="file in entry.attachments"
              :key="file.id"
              type="button"
              class="bubble-file"
              :title="`查看 ${file.name} 的解析结果`"
              @click="openAttachment(file)"
            >
              <el-icon><Document /></el-icon>
              <span class="bubble-file-name">{{ file.name }}</span>
              <span class="bubble-file-meta">{{ attachmentMeta(file) }}</span>
            </button>
          </div>
        </div>
        <div v-else class="bubble">{{ entry.content }}</div>
      </div>

      <div v-if="busy && runStatus" class="msg msg-assistant msg-running" aria-live="polite" aria-busy="true">
        <div class="running-card" :data-phase="runStatus.phase">
          <div class="running-head">
            <span class="running-dot"></span>
            <div class="running-copy">
              <div class="running-title">{{ runStatus.title }}</div>
              <div class="running-detail">{{ runStatus.message }}</div>
            </div>
            <div class="running-meta">
              <span>第 {{ runStatus.round }}/{{ runStatus.maxRounds }} 轮</span>
              <span>{{ elapsedLabel }}</span>
            </div>
          </div>
          <div class="running-progress"><i></i></div>
        </div>
      </div>

      <!-- 内联确认卡片：AI 请求执行有副作用的工具时，直接以选项方式让用户确认 -->
      <div v-if="confirmStore.current" class="msg msg-confirm">
        <div class="confirm-card">
          <div class="confirm-head">
            <span class="confirm-tag">待确认</span>
            <span class="confirm-title">AI 请求执行「{{ confirmStore.current.request.toolTitle }}」</span>
          </div>
          <div class="confirm-tool">{{ confirmStore.current.request.toolName }}</div>
          <div v-if="confirmStore.current.request.description" class="confirm-desc">{{ confirmStore.current.request.description }}</div>
          <div class="confirm-args">
            <div class="confirm-args-label">参数</div>
            <pre>{{ confirmStore.current.request.summary }}</pre>
          </div>
          <div class="confirm-options">
            <el-button size="small" type="primary" @click="confirmStore.resolve(true)">允许执行</el-button>
            <el-button size="small" @click="confirmStore.resolve(false)">取消</el-button>
          </div>
          <div v-if="confirmStore.pendingCount > 1" class="confirm-queue">还有 {{ confirmStore.pendingCount - 1 }} 个操作排队等待确认</div>
        </div>
      </div>
    </div>

    <div class="ai-quick">
      <div class="quick-head">
        <div class="quick-title-row">
          <span class="quick-title">MCP 工具库</span>
          <span class="quick-count">{{ tools.length }}</span>
        </div>
        <button type="button" class="link" @click="toolsOpen = !toolsOpen">{{ toolsOpen ? '收起' : '展开' }}</button>
      </div>

      <div v-show="toolsOpen" class="quick-tools">
        <el-input
          v-model="toolQuery"
          size="small"
          clearable
          class="tool-search"
          placeholder="搜索工具名或能力，如 保存 / 机柜 / 相机"
        />
        <div class="quick-tabs">
          <button
            v-for="cat in categoryGroups"
            :key="cat.id"
            type="button"
            class="category-tab"
            :class="{ active: activeCategory === cat.id }"
            @click="activeCategory = cat.id; activeToolName = ''"
          >
            {{ cat.label }}
            <span class="tab-count">{{ cat.count }}</span>
          </button>
        </div>
        <div class="category-desc">{{ activeCategoryInfo?.description }}</div>
        <div class="quick-tool-grid">
          <button
            v-for="tool in visibleTools"
            :key="tool.name"
            type="button"
            class="tool-chip"
            :class="{ active: activeToolName === tool.name, risky: tool.consequential }"
            :title="tool.description"
            @click="openTool(tool.name)"
          >
            <span class="chip-title">{{ tool.title }}</span>
            <span class="chip-meta">{{ tool.consequential ? '需确认' : tool.readOnly ? '只读' : '视图' }}</span>
          </button>
        </div>
        <div v-if="!visibleTools.length" class="tool-empty">该分类下没有匹配的工具，换个关键词试试。</div>
      </div>

      <div v-if="activeTool" class="quick-form">
        <div class="quick-form-head">
          <div>
            <div>{{ activeTool.title }}</div>
            <div class="quick-form-name">{{ activeTool.name }}</div>
          </div>
          <button type="button" class="link" @click="activeToolName = ''">收起</button>
        </div>
        <div v-if="activeTool.consequential" class="form-risk">该工具会修改场景数据，执行前会弹出确认框。</div>
        <div v-for="prop in toolProps" :key="prop.key" class="field">
          <label>{{ prop.title || prop.key }}</label>
          <el-select v-if="prop.enum" v-model="quickValues[prop.key]" size="small" clearable placeholder="请选择">
            <el-option v-for="option in prop.enum" :key="String(option)" :label="String(option)" :value="String(option)" />
          </el-select>
          <el-select v-else-if="prop.type === 'boolean'" v-model="quickValues[prop.key]" size="small" clearable placeholder="不限制">
            <el-option label="是" value="true" />
            <el-option label="否" value="false" />
          </el-select>
          <el-input-number
            v-else-if="prop.type === 'number' || prop.type === 'integer'"
            v-model="quickValues[prop.key]"
            size="small"
            :min="prop.minimum"
            :max="prop.maximum"
            controls-position="right"
          />
          <el-input
            v-else-if="prop.type === 'array' || prop.type === 'object'"
            v-model="quickValues[prop.key]"
            type="textarea"
            :rows="2"
            size="small"
            :placeholder="prop.description || '请输入 JSON'"
          />
          <el-input v-else v-model="quickValues[prop.key]" size="small" :placeholder="prop.description || ''" />
          <div v-if="prop.description" class="field-hint">{{ prop.description }}</div>
        </div>
        <el-button size="small" type="primary" :loading="quickRunning" @click="runQuickTool">执行工具</el-button>
      </div>
    </div>

    <div ref="composerRef" class="ai-composer">
      <div
        class="composer-resize-handle"
        title="向上拖动可放大输入框；双击恢复默认高度"
        @pointerdown="startComposerResize"
        @dblclick.stop="resetComposerHeight"
      ></div>
      <input
        ref="fileInput"
        class="excel-file-input"
        type="file"
        :accept="EXCEL_ACCEPT"
        multiple
        :disabled="busy"
        @change="onFileChange"
      />
      <div v-if="attachments.length || parsing" class="composer-files">
        <div v-for="file in attachments" :key="file.id" class="composer-file">
          <el-icon class="composer-file-icon"><Document /></el-icon>
          <span class="composer-file-name" :title="file.name">{{ file.name }}</span>
          <span class="composer-file-meta">{{ attachmentMeta(file) }}</span>
          <button type="button" class="file-icon-btn" title="预览解析结果" @click="openAttachment(file)">
            <el-icon><View /></el-icon>
          </button>
          <button type="button" class="file-icon-btn" title="移除附件" @click="removeAttachment(file.id)">
            <el-icon><Close /></el-icon>
          </button>
        </div>
        <div v-if="parsing" class="composer-file parsing">
          <span class="file-spinner"></span>
          <span class="composer-file-name">正在解析 {{ parsingName }}…</span>
        </div>
      </div>
      <div v-if="!configured" class="config-tip">
        未配置模型服务。可先 <button type="button" class="link" @click="openSettings">配置 Base URL / 模型</button>，或直接用上方 MCP 工具。
      </div>
      <textarea
        ref="composerInputRef"
        v-model="input"
        rows="2"
        class="chat-input"
        :style="composerInputStyle"
        placeholder="问：当前场景有多少实例？或上传 Excel / CSV 表格让我分析…（Enter 发送，Shift+Enter 换行）"
        :disabled="busy"
        @keydown.enter.exact.prevent="send"
      ></textarea>
      <div class="composer-actions">
        <button
          type="button"
          class="attach-btn"
          :disabled="busy || parsing"
          title="上传并解析 Excel / CSV 表格（最多 3 个，单个不超过 20MB）"
          @click="openFilePicker"
        >
          <el-icon><Paperclip /></el-icon>
          <span>表格</span>
        </button>
        <span class="hint">{{ busy ? `执行中 · ${elapsedLabel}` : configured ? `模型 ${config.model}` : '对话未启用' }}</span>
        <el-button v-if="busy" size="small" @click="stop">停止</el-button>
        <el-button v-else size="small" type="primary" :disabled="!input.trim() && !attachments.length" @click="send">发送</el-button>
      </div>
    </div>

    <div v-if="previewAttachment" class="excel-preview-layer" @click.self="closePreview">
      <div class="excel-preview-card">
        <div class="excel-preview-head">
          <div class="excel-preview-title">
            <el-icon><Document /></el-icon>
            <span :title="previewAttachment.name">{{ previewAttachment.name }}</span>
          </div>
          <button type="button" class="link" @click="closePreview">关闭</button>
        </div>
        <div class="excel-preview-sub">
          {{ formatBytes(previewAttachment.size) }} · {{ previewAttachment.sheets.length }} 个工作表 · 合计 {{ attachmentRows(previewAttachment) }} 行
        </div>
        <div class="excel-tabs">
          <button
            v-for="(sheet, index) in previewAttachment.sheets"
            :key="sheet.name"
            type="button"
            class="excel-tab"
            :class="{ active: previewSheetIndex === index }"
            @click="previewSheetIndex = index"
          >
            <span class="excel-tab-name">{{ sheet.name }}</span>
            <span class="excel-tab-meta">{{ sheet.rowCount }} 行</span>
          </button>
        </div>
        <div v-if="previewSheet" class="excel-table-wrap">
          <table v-if="previewColumns.length" class="excel-table">
            <thead>
              <tr>
                <th>行</th>
                <th v-for="column in previewColumns" :key="column">{{ column }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, rowIndex) in previewSheet.preview" :key="rowIndex">
                <th>{{ rowIndex + 1 }}</th>
                <td v-for="(cell, cellIndex) in row" :key="cellIndex">{{ cell || '—' }}</td>
              </tr>
            </tbody>
          </table>
          <div v-else class="excel-empty">该工作表为空。</div>
        </div>
        <div v-if="previewSheet?.truncated" class="excel-preview-note">
          文件较大，预览仅展示前 {{ previewSheet.preview.length }} 行；发送给模型的内容也会按行列上限截取，并附省略提示。
        </div>
        <div v-if="previewAttachment.warnings.length" class="excel-preview-warnings">
          <div v-for="warning in previewAttachment.warnings" :key="warning">{{ warning }}</div>
        </div>
      </div>
    </div>

    <div v-if="settingsOpen" class="settings-layer">
      <div class="settings-card">
        <div class="settings-head">
          <span>模型服务配置</span>
          <button type="button" class="link" @click="settingsOpen = false">关闭</button>
        </div>
        <div class="field">
          <label>Base URL</label>
          <el-input v-model="draft.baseUrl" size="small" placeholder="https://api.openai.com/v1 或 https://ark.cn-beijing.volces.com/api/v3" />
          <div class="field-hint">填到版本根路径即可，会自动补 /chat/completions；服务需兼容 OpenAI Chat Completions 与 function calling。</div>
        </div>
        <div class="field">
          <label>模型名</label>
          <el-input v-model="draft.model" size="small" placeholder="例如 gpt-4o-mini / doubao-seed-…" />
        </div>
        <div class="field">
          <label>API Key</label>
          <el-input v-model="draft.apiKey" size="small" type="password" show-password placeholder="没有鉴权的内网网关可留空" />
          <div class="field-hint">只写入 sessionStorage，关闭浏览器会话即清除；不会写入项目文件。</div>
        </div>
        <div class="settings-actions">
          <el-button size="small" @click="settingsOpen = false">取消</el-button>
          <el-button size="small" type="primary" @click="saveSettings">保存</el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ai-panel {
  position: fixed;
  top: 84px;
  right: 0;
  bottom: 8px;
  z-index: 4000;
  width: 432px;
  height: auto;
  display: flex;
  flex-direction: column;
  border-radius: 10px 0 0 10px;
  border: 1px solid #2b3a4c;
  border-right: 0;
  background: linear-gradient(165deg, #17222e 0%, #101821 100%);
  box-shadow: -10px 0 32px rgba(0, 0, 0, 0.36);
  overflow: hidden;
  color: #cfe0f2;
  font-size: 12px;
}

.ai-head {
  flex: 0 0 auto;
  height: 42px;
  padding: 0 10px 0 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid #253344;
  background: rgba(27, 36, 49, 0.9);
}
.ai-title {
  display: flex;
  align-items: center;
  gap: 7px;
  font-weight: 700;
  color: #eaf3ff;
}
.ai-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #38c98a;
  box-shadow: 0 0 8px rgba(56, 201, 138, 0.7);
}
.ai-badge {
  font-size: 10px;
  font-weight: 400;
  color: #8fb8e6;
  border: 1px solid rgba(74, 163, 255, 0.35);
  border-radius: 8px;
  padding: 1px 6px;
}
.ai-head-actions {
  display: flex;
  gap: 2px;
}
.ai-head-actions :deep(.el-button) {
  color: #93a9c1;
  padding: 4px 6px;
}

.ai-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ai-welcome {
  border: 1px dashed #2e4053;
  border-radius: 10px;
  padding: 12px;
  background: rgba(74, 163, 255, 0.05);
}
.ai-welcome .hello {
  line-height: 1.6;
  color: #cfe0f2;
}
.suggestions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 10px 0 8px;
}
.suggestions button {
  cursor: pointer;
  border-radius: 12px;
  border: 1px solid rgba(74, 163, 255, 0.35);
  background: rgba(74, 163, 255, 0.1);
  color: #9ccaff;
  padding: 3px 9px;
  font-size: 11px;
}
.suggestions button:hover {
  background: rgba(74, 163, 255, 0.2);
}
.muted {
  color: #73879d;
  font-size: 11px;
  line-height: 1.5;
}

.msg {
  display: flex;
}
.msg-user {
  justify-content: flex-end;
}
.msg-assistant {
  justify-content: flex-start;
}
.msg-tool {
  justify-content: stretch;
}
.msg-running {
  justify-content: flex-start;
}
.running-card {
  width: 100%;
  border-radius: 9px;
  border: 1px solid #2b4257;
  background: linear-gradient(180deg, rgba(25, 41, 57, 0.96), rgba(16, 27, 39, 0.96));
  padding: 9px 10px 8px;
  box-sizing: border-box;
}
.running-head {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.running-dot {
  flex: 0 0 auto;
  width: 8px;
  height: 8px;
  margin-top: 3px;
  border-radius: 50%;
  background: #5fb0ff;
  box-shadow: 0 0 0 0 rgba(74, 163, 255, 0.5);
  animation: running-pulse 1.2s ease-out infinite;
}
.running-copy {
  flex: 1;
  min-width: 0;
}
.running-title {
  color: #d8e9fb;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.35;
}
.running-detail {
  margin-top: 2px;
  color: #91a9c0;
  font-size: 10px;
  line-height: 1.45;
  word-break: break-word;
  white-space: pre-wrap;
}
.running-meta {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  color: #71879d;
  font-size: 9px;
  line-height: 1.2;
  white-space: nowrap;
}
.running-progress {
  height: 2px;
  margin-top: 8px;
  border-radius: 2px;
  overflow: hidden;
  background: #1a2b3c;
}
.running-progress i {
  display: block;
  width: 36%;
  height: 100%;
  border-radius: 2px;
  background: linear-gradient(90deg, transparent, #5fb0ff, transparent);
  animation: running-slide 1.5s ease-in-out infinite;
}
@keyframes running-pulse {
  0% { box-shadow: 0 0 0 0 rgba(74, 163, 255, 0.45); }
  70% { box-shadow: 0 0 0 6px rgba(74, 163, 255, 0); }
  100% { box-shadow: 0 0 0 0 rgba(74, 163, 255, 0); }
}
@keyframes running-slide {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(310%); }
}
.bubble {
  max-width: 92%;
  padding: 9px 11px;
  border-radius: 10px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}
.msg-user .bubble {
  background: linear-gradient(135deg, #2f6fb8, #3a8ad6);
  color: #fff;
  border: 1px solid rgba(126, 190, 255, 0.4);
}
.msg-assistant .bubble {
  background: #192431;
  border: 1px solid #27384a;
  color: #dce9f7;
}
.bubble-stack {
  max-width: 92%;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
}
.bubble-stack .bubble {
  max-width: 100%;
}
.bubble-files {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.bubble-file {
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 7px;
  border: 1px solid rgba(130, 190, 255, 0.35);
  background: rgba(8, 24, 40, 0.55);
  color: #dcecff;
  font-size: 10px;
  cursor: pointer;
  text-align: left;
}
.bubble-file:hover {
  border-color: rgba(150, 205, 255, 0.65);
  background: rgba(8, 24, 40, 0.78);
}
.bubble-file .el-icon {
  flex: 0 0 auto;
  color: #8cc4ff;
}
.bubble-file-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bubble-file-meta {
  flex: 0 0 auto;
  margin-left: auto;
  color: #8fb0cd;
  font-size: 9px;
}

.tool-card {
  width: 100%;
  border-radius: 9px;
  border: 1px solid #2b4257;
  background: rgba(16, 27, 39, 0.9);
  padding: 8px 10px;
}
.tool-card.pending {
  border-color: #3c6288;
}
.tool-card.failed {
  border-color: #7c3a3a;
}
.tool-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.tool-tag {
  font-size: 9px;
  letter-spacing: 0.5px;
  color: #0d1822;
  background: #6fb6ff;
  border-radius: 4px;
  padding: 1px 4px;
  font-weight: 700;
}
.tool-name {
  color: #9fc8f5;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.tool-state {
  margin-left: auto;
  color: #7f93a9;
  font-size: 10px;
}
.tool-args {
  margin-top: 6px;
  color: #7f93a9;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
  white-space: pre-wrap;
  word-break: break-all;
}
.tool-content {
  margin-top: 6px;
  white-space: pre-wrap;
  line-height: 1.55;
  color: #c9d9ea;
  font-size: 11px;
}
.tool-raw {
  margin-top: 6px;
  color: #7f93a9;
}
.tool-raw summary {
  cursor: pointer;
  font-size: 10px;
}
.tool-raw pre {
  max-height: 180px;
  overflow: auto;
  margin: 6px 0 0;
  padding: 6px;
  border-radius: 6px;
  background: #0d151e;
  border: 1px solid #223244;
  color: #9db4ca;
  font-size: 10px;
  white-space: pre-wrap;
  word-break: break-all;
}

.ai-quick {
  flex: 0 0 auto;
  border-top: 1px solid #253344;
  padding: 8px 10px 6px;
  background: rgba(19, 28, 39, 0.95);
}
.quick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 5px;
}
.quick-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.quick-title {
  color: #8198b0;
  font-size: 10px;
}
.quick-count {
  border-radius: 8px;
  border: 1px solid #2d4a66;
  color: #7fbdf7;
  font-size: 9px;
  line-height: 14px;
  padding: 0 5px;
}
.quick-tools {
  max-height: 248px;
  overflow: auto;
}
.tool-search {
  margin-bottom: 6px;
}
.quick-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}
.category-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  cursor: pointer;
  border-radius: 6px;
  border: 1px solid #2c4056;
  background: #16222e;
  color: #93a9c0;
  font-size: 10px;
  line-height: 22px;
  padding: 0 4px;
}
.category-tab:hover,
.category-tab.active {
  border-color: #4a9ef0;
  color: #b8dcff;
  background: #1a3046;
}
.tab-count {
  color: #62809d;
  font-size: 9px;
}
.category-tab.active .tab-count {
  color: #7fbdf7;
}
.category-desc {
  color: #657a91;
  font-size: 9px;
  line-height: 15px;
  margin: 4px 1px 5px;
}
.quick-tool-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 5px;
}
.tool-chip {
  min-width: 0;
  cursor: pointer;
  border-radius: 7px;
  border: 1px solid #2c4056;
  background: #192533;
  color: #b9d4ee;
  font-size: 10px;
  padding: 5px 7px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  text-align: left;
}
.tool-chip:hover,
.tool-chip.active {
  border-color: #4a9ef0;
  color: #a9d5ff;
  background: #1a3046;
}
.tool-chip.risky {
  border-color: #564334;
}
.tool-chip.active.risky {
  border-color: #c58a55;
}
.chip-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chip-meta {
  flex: 0 0 auto;
  color: #6c839a;
  font-size: 9px;
}
.tool-chip.risky .chip-meta {
  color: #c58a55;
}
.tool-empty {
  color: #657a91;
  font-size: 10px;
  line-height: 1.5;
  padding: 6px 2px 2px;
}

.quick-form {
  margin-top: 8px;
  border-radius: 8px;
  border: 1px solid #2a3c50;
  background: #121c27;
  padding: 8px;
  max-height: 220px;
  overflow: auto;
}
.quick-form-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  color: #cfe4fb;
  font-weight: 600;
  margin-bottom: 6px;
}
.quick-form-name {
  color: #657a91;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 9px;
  font-weight: 400;
  margin-top: 2px;
}
.form-risk {
  border-radius: 5px;
  border: 1px solid #5a4632;
  background: rgba(120, 82, 38, 0.18);
  color: #d8a86d;
  font-size: 9px;
  line-height: 1.4;
  padding: 4px 6px;
  margin-bottom: 6px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-bottom: 7px;
}
.field label {
  color: #8da6be;
  font-size: 10px;
}
.field-hint {
  color: #657a91;
  font-size: 10px;
  line-height: 1.4;
}
.link {
  border: 0;
  background: none;
  color: #7fbdf7;
  cursor: pointer;
  font-size: 10px;
  padding: 0;
}

.ai-composer {
  position: relative;
  flex: 0 0 auto;
  border-top: 1px solid #253344;
  padding: 12px 10px 10px;
  background: #0e1620;
}
.composer-resize-handle {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 10px;
  z-index: 5;
  cursor: ns-resize;
  touch-action: none;
}
.composer-resize-handle::after {
  content: '';
  position: absolute;
  top: 4px;
  left: 50%;
  width: 36px;
  height: 2px;
  border-radius: 2px;
  background: rgba(120, 160, 200, 0.24);
  transform: translateX(-50%);
  transition: background 0.15s;
}
.ai-composer:hover .composer-resize-handle::after,
.ai-panel.composer-resizing .composer-resize-handle::after {
  background: rgba(111, 182, 255, 0.72);
}
.config-tip {
  margin-bottom: 6px;
  padding: 5px 7px;
  border-radius: 6px;
  background: rgba(255, 197, 61, 0.08);
  border: 1px solid rgba(255, 197, 61, 0.25);
  color: #d9bd7a;
  font-size: 10px;
  line-height: 1.5;
}
.chat-input {
  width: 100%;
  height: 56px;
  min-height: 56px;
  max-height: 360px;
  display: block;
  overflow-y: auto;
  resize: none;
  outline: none;
  border-radius: 8px;
  border: 1px solid #2b3e52;
  background: #14202c;
  color: #dbe9f7;
  padding: 7px 9px;
  font: inherit;
  line-height: 1.5;
  box-sizing: border-box;
  transition: height 0.08s ease-out;
}
.ai-panel.composer-resizing .chat-input {
  transition: none;
}
.chat-input:focus {
  border-color: #4a9ef0;
}
.chat-input:disabled {
  opacity: 0.6;
}
.composer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
}
.composer-actions .hint {
  flex: 1;
  color: #657a91;
  font-size: 10px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.excel-file-input {
  display: none;
}
.composer-files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 6px;
}
.composer-file {
  min-width: 0;
  max-width: 100%;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 5px 4px 7px;
  border-radius: 6px;
  border: 1px solid #2d4a66;
  background: #152435;
  color: #c7dcf1;
  font-size: 10px;
}
.composer-file-icon {
  flex: 0 0 auto;
  color: #7fbdf7;
}
.composer-file-name {
  min-width: 0;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.composer-file-meta {
  flex: 0 0 auto;
  color: #7c95ad;
  font-size: 9px;
}
.file-icon-btn {
  flex: 0 0 auto;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: #8da9c3;
  cursor: pointer;
  padding: 0;
}
.file-icon-btn:hover {
  background: #22384d;
  color: #b8dcff;
}
.file-spinner {
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid #33506d;
  border-top-color: #6fb6ff;
  animation: excel-spin 0.8s linear infinite;
}
.attach-btn {
  flex: 0 0 auto;
  height: 24px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 6px;
  border: 1px solid #2d4a66;
  background: #152435;
  color: #9fc8f5;
  font-size: 10px;
  padding: 0 7px;
  cursor: pointer;
}
.attach-btn:hover:not(:disabled) {
  border-color: #4a9ef0;
  color: #cfe8ff;
  background: #1a3046;
}
.attach-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
@keyframes excel-spin {
  to { transform: rotate(360deg); }
}

.excel-preview-layer {
  position: absolute;
  inset: 0;
  z-index: 6;
  background: rgba(7, 11, 16, 0.94);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
}
.excel-preview-card {
  width: 100%;
  max-height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 10px;
  border: 1px solid #2c4056;
  background: #131d29;
  padding: 10px;
  box-sizing: border-box;
}
.excel-preview-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.excel-preview-title {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  color: #e6f1fc;
  font-weight: 700;
}
.excel-preview-title span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.excel-preview-title .el-icon {
  flex: 0 0 auto;
  color: #7fbdf7;
}
.excel-preview-sub {
  margin-top: 4px;
  color: #71879d;
  font-size: 9px;
}
.excel-tabs {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  margin: 8px 0 6px;
  padding-bottom: 2px;
}
.excel-tab {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 5px;
  border-radius: 6px;
  border: 1px solid #2c4056;
  background: #16222e;
  color: #93a9c0;
  font-size: 10px;
  padding: 3px 7px;
  cursor: pointer;
}
.excel-tab.active {
  border-color: #4a9ef0;
  background: #1a3046;
  color: #cfe8ff;
}
.excel-tab-name {
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.excel-tab-meta {
  color: #6f8aa3;
  font-size: 9px;
}
.excel-table-wrap {
  flex: 1;
  min-height: 80px;
  max-height: 300px;
  overflow: auto;
  border-radius: 7px;
  border: 1px solid #26384a;
  background: #0f1822;
}
.excel-table {
  border-collapse: collapse;
  min-width: 100%;
  width: max-content;
  font-size: 10px;
  color: #c9d9ea;
}
.excel-table th,
.excel-table td {
  border-right: 1px solid #223244;
  border-bottom: 1px solid #223244;
  padding: 5px 7px;
  text-align: left;
  white-space: nowrap;
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.excel-table thead th {
  position: sticky;
  top: 0;
  z-index: 1;
  background: #1a2a3a;
  color: #8fb8e6;
  font-weight: 600;
}
.excel-table tbody th {
  position: sticky;
  left: 0;
  background: #152232;
  color: #71879d;
  font-weight: 400;
  text-align: right;
  min-width: 30px;
}
.excel-table thead th:first-child {
  left: 0;
  z-index: 2;
}
.excel-empty {
  padding: 20px;
  color: #71879d;
  font-size: 10px;
  text-align: center;
}
.excel-preview-note,
.excel-preview-warnings {
  margin-top: 7px;
  padding: 6px 7px;
  border-radius: 6px;
  border: 1px solid rgba(255, 197, 61, 0.22);
  background: rgba(255, 197, 61, 0.08);
  color: #d9bd7a;
  font-size: 9px;
  line-height: 1.45;
}
.excel-preview-warnings {
  margin-top: 5px;
}

.settings-layer {
  position: absolute;
  inset: 0;
  background: rgba(7, 11, 16, 0.92);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
}
.settings-card {
  width: 100%;
  max-height: 100%;
  overflow: auto;
  border-radius: 10px;
  border: 1px solid #2c4056;
  background: #131d29;
  padding: 12px;
}
.settings-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
  color: #e6f1fc;
  font-weight: 700;
}
.settings-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 10px;
}

@media (max-width: 640px) {
  .ai-panel {
    right: 0;
    bottom: 0;
    width: 100% !important;
    height: calc(100vh - 44px);
    border-radius: 0;
  }
}

/* ------------------------------ 面板尺寸 / 放大 ------------------------------ */

.ai-panel {
  transition: width 0.08s ease-out;
}
.ai-panel.expanded {
  top: 44px;
  left: 0;
  width: 100vw;
  height: calc(100vh - 52px);
  border-radius: 0;
  border-right: 1px solid #2b3a4c;
}
.ai-panel.expanded .resize-handle {
  display: none;
}
.resize-handle {
  position: absolute;
  top: 0;
  left: -3px;
  width: 7px;
  height: 100%;
  z-index: 10;
  cursor: ew-resize;
}
.resize-handle::after {
  content: '';
  position: absolute;
  top: 15%;
  left: 2px;
  width: 3px;
  height: 70%;
  border-radius: 2px;
  background: rgba(120, 160, 200, 0.16);
  transition: background 0.15s;
}
.ai-panel:hover .resize-handle::after,
.ai-panel.resizing .resize-handle::after {
  background: rgba(111, 182, 255, 0.6);
}
.ai-panel.resizing,
.ai-panel.composer-resizing {
  transition: none;
  user-select: none;
}
.ai-panel.composer-resizing,
.ai-panel.composer-resizing * {
  cursor: ns-resize !important;
}

/* ------------------------------ 内联确认卡片 ------------------------------ */

.msg-confirm {
  justify-content: stretch;
}
.confirm-card {
  width: 100%;
  border-radius: 9px;
  border: 1px solid rgba(255, 197, 61, 0.5);
  background: linear-gradient(180deg, rgba(58, 44, 18, 0.5), rgba(30, 24, 14, 0.72));
  padding: 9px 10px;
  box-sizing: border-box;
  box-shadow: 0 2px 14px rgba(0, 0, 0, 0.3);
}
.confirm-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.confirm-tag {
  flex: 0 0 auto;
  font-size: 9px;
  font-weight: 700;
  color: #231602;
  background: linear-gradient(135deg, #ffd873, #f0b429);
  border-radius: 4px;
  padding: 1px 5px;
}
.confirm-title {
  color: #ffe2a1;
  font-weight: 600;
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.confirm-tool {
  margin-top: 4px;
  color: #a89a7d;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 10px;
}
.confirm-desc {
  margin-top: 4px;
  color: #cdbf9c;
  font-size: 10px;
  line-height: 1.5;
}
.confirm-args {
  margin-top: 6px;
}
.confirm-args-label {
  color: #93835e;
  font-size: 9px;
  margin-bottom: 2px;
}
.confirm-args pre {
  margin: 0;
  max-height: 120px;
  overflow: auto;
  padding: 6px;
  border-radius: 6px;
  border: 1px solid #3d3623;
  background: rgba(12, 10, 5, 0.6);
  color: #d5c69a;
  font-size: 10px;
  white-space: pre-wrap;
  word-break: break-all;
}
.confirm-options {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.confirm-queue {
  margin-top: 5px;
  color: #a89a7d;
  font-size: 9px;
}
</style>
