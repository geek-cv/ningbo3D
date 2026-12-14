/**
 * 本地持久化封装（localStorage）
 * 提示：后续接后端时，仅需把 read/write/remove 三个函数替换为接口请求，
 * 业务逻辑（stores）不感知存储介质。
 */
const PREFIX = 'scene-editor-3.0:'

export const storage = {
  read<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(PREFIX + key)
      if (!raw) return fallback
      return JSON.parse(raw) as T
    } catch (e) {
      console.warn('[storage] 读取失败', key, e)
      return fallback
    }
  },
  write(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value))
      return true
    } catch (e) {
      console.error('[storage] 写入失败（可能超出配额）', key, e)
      return false
    }
  },
  remove(key: string) {
    localStorage.removeItem(PREFIX + key)
  },
  /** 复制某个命名空间下的全部键（用于项目复制） */
  copyNamespace(from: string, to: string) {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(PREFIX)) continue
      const short = k.slice(PREFIX.length)
      if (!short.startsWith(from)) continue
      localStorage.setItem(PREFIX + to + short.slice(from.length), localStorage.getItem(k) || '')
    }
  },
  removeNamespace(ns: string) {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(PREFIX + ns)) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
  }
}

/** 统一 key 生成 */
export const keys = {
  projects: 'projects',
  currentProject: 'current-project',
  modelLibrary: (pid: string) => `model-library:${pid}`,
  projectConfig: (pid: string) => `project-config:${pid}`,
  scenes: (pid: string) => `scenes:${pid}`,
  uiState: (pid: string) => `ui-state:${pid}`
}
