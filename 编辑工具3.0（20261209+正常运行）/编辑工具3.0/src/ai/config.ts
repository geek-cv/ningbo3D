import type { AIConfig } from './types'

const CONFIG_KEY = 'scene-editor-3.0:ai-config'
const KEY_KEY = 'scene-editor-3.0:ai-key'

export const DEFAULT_AI_CONFIG: AIConfig = {
  baseUrl: '',
  model: '',
  temperature: 0.2
}

export function loadAIConfig(): AIConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return {
      baseUrl: String(parsed.baseUrl || ''),
      model: String(parsed.model || ''),
      temperature: Number.isFinite(Number(parsed.temperature)) ? Number(parsed.temperature) : 0.2
    }
  } catch {
    return { ...DEFAULT_AI_CONFIG }
  }
}

/** API Key 单独放 sessionStorage：关闭浏览器会话即清空，避免长期落盘 */
export function loadAPIKey(): string {
  try {
    return sessionStorage.getItem(KEY_KEY) || ''
  } catch {
    return ''
  }
}

export function saveAIConfig(config: AIConfig, apiKey: string) {
  localStorage.setItem(
    CONFIG_KEY,
    JSON.stringify({
      baseUrl: config.baseUrl.trim(),
      model: config.model.trim(),
      temperature: config.temperature
    })
  )
  if (apiKey.trim()) sessionStorage.setItem(KEY_KEY, apiKey.trim())
  else sessionStorage.removeItem(KEY_KEY)
}

export function isAIConfigured(config: AIConfig): boolean {
  return Boolean(config.baseUrl.trim() && config.model.trim())
}

/** 兼容 OpenAI 风格的 base URL：可填到 /v1 或 /api/v3，也可直接填完整 /chat/completions */
export function chatCompletionsUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '')
  if (/\/chat\/completions$/.test(base)) return base
  return `${base}/chat/completions`
}
