import type { SceneManager } from './SceneManager'

/** 全局唯一的场景管理器引用，供右侧面板/工具栏直接调用（避免多层事件总线） */
let current: SceneManager | null = null

export function setSceneManager(m: SceneManager | null) {
  current = m
}

export function getSceneManager(): SceneManager | null {
  return current
}
