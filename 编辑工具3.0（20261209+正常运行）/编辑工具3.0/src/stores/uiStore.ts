/**
 * 全局交互状态：耗时操作的 Loading 遮罩
 * ------------------------------------------------------------
 * 用法：withLoading('正在打开场景…', async () => { ... })
 * 需要分阶段进度时：
 *   beginLoading('正在打开项目…', '准备项目上下文…')
 *   updateLoading('正在读取模型库…', 35, '模型库 / 场景库并行加载')
 *   endLoading()
 * 多个耗时操作叠加时用计数管理，只有全部结束才关闭遮罩。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export const useUiStore = defineStore('ui', () => {
  const pending = ref(0)
  const label = ref('正在处理…')
  const tip = ref('')
  /** 0-100；null 表示不确定进度（显示循环动画） */
  const percent = ref<number | null>(null)
  const elapsedMs = ref(0)
  const startedAt = ref(0)
  let clock: ReturnType<typeof setInterval> | null = null

  const loading = computed(() => pending.value > 0)
  const hasProgress = computed(() => percent.value !== null)
  const elapsedLabel = computed(() => {
    const ms = elapsedMs.value
    if (ms < 1000) return `${Math.max(0, Math.floor(ms / 100)) / 10}s`
    return `${(ms / 1000).toFixed(1)}s`
  })

  function startClock() {
    if (clock) return
    startedAt.value = performance.now()
    elapsedMs.value = 0
    clock = setInterval(() => {
      elapsedMs.value = performance.now() - startedAt.value
    }, 100)
  }

  function stopClock() {
    if (!clock) return
    clearInterval(clock)
    clock = null
    elapsedMs.value = 0
  }

  function beginLoading(text = '正在处理…', tipText = '') {
    if (pending.value === 0) {
      label.value = text
      tip.value = tipText
      percent.value = null
      startClock()
    } else {
      label.value = text
      if (tipText) tip.value = tipText
    }
    pending.value++
  }

  /** 更新当前阶段；percent 省略或传 null 时保持不确定进度 */
  function updateLoading(text?: string, nextPercent?: number | null, tipText?: string) {
    if (text) label.value = text
    if (nextPercent !== undefined) {
      percent.value = nextPercent === null ? null : Math.max(0, Math.min(100, nextPercent))
    }
    if (tipText !== undefined) tip.value = tipText
  }

  function endLoading() {
    pending.value = Math.max(0, pending.value - 1)
    if (pending.value === 0) {
      stopClock()
      percent.value = null
      tip.value = ''
    }
  }

  async function withLoading<T>(text: string, task: () => Promise<T> | T, tipText = ''): Promise<T> {
    beginLoading(text, tipText)
    try {
      return await task()
    } finally {
      endLoading()
    }
  }

  return {
    pending,
    label,
    tip,
    percent,
    elapsedMs,
    elapsedLabel,
    hasProgress,
    loading,
    beginLoading,
    updateLoading,
    endLoading,
    withLoading
  }
})
