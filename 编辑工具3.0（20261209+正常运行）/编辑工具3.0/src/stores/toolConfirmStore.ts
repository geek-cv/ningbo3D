/**
 * AI 工具执行确认队列
 * ------------------------------------------------------------
 * 有副作用的 MCP 工具执行前需要用户确认。AI 对话面板打开时，
 * 确认不再弹 ElMessageBox，而是直接在对话区以「选项卡片」呈现，
 * 用户点「允许执行 / 取消」即可继续，无需离开当前对话。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export interface ToolConfirmRequest {
  id: string
  toolName: string
  toolTitle: string
  description: string
  /** 参数摘要（JSON 文本，超长已截断） */
  summary: string
}

interface ConfirmTask {
  request: ToolConfirmRequest
  resolve: (approved: boolean) => void
}

let seq = 0

export const useToolConfirmStore = defineStore('toolConfirm', () => {
  /** 队首任务，渲染为对话区内的选项卡片 */
  const current = ref<ConfirmTask | null>(null)
  /** AI 面板是否已挂载（挂载时走内联选项，否则回退 ElMessageBox） */
  const panelMounted = ref(false)

  const queue: ConfirmTask[] = []

  const pendingCount = computed(() => (current.value ? 1 : 0) + queue.length)

  function request(input: { toolName: string; toolTitle: string; description: string; summary: string }): Promise<boolean> {
    return new Promise((resolve) => {
      const task: ConfirmTask = {
        request: {
          id: `confirm-${++seq}-${Date.now()}`,
          toolName: input.toolName,
          toolTitle: input.toolTitle,
          description: input.description,
          summary: input.summary
        },
        resolve
      }
      queue.push(task)
      if (!current.value) shiftNext()
    })
  }

  function shiftNext() {
    current.value = queue.shift() || null
  }

  /** 用户点击选项后调用；approved=false 表示取消 */
  function resolve(approved: boolean) {
    const task = current.value
    current.value = null
    task?.resolve(approved)
    shiftNext()
  }

  function setPanelMounted(value: boolean) {
    panelMounted.value = value
  }

  return { current, panelMounted, pendingCount, request, resolve, setPanelMounted }
})
