import type { Project, SceneData } from '@/types'
import type { SceneBackupItem } from '@/utils/workspace'

/** 统一存储接口：业务层只依赖该接口，后续可替换为 HttpApiAdapter */
export interface StorageAdapter {
  readonly mode: 'fs-access' | 'http'
  // 项目
  listProjects(): Promise<Project[]>
  saveProjects(projects: Project[]): Promise<void>
  archiveProject(folder: string): Promise<void>
  restoreProject(folder: string): Promise<void>
  deleteProjectFolder(folder: string, archived?: boolean): Promise<void>

  // 场景
  loadScene(path: string): Promise<SceneData | null>
  saveScene(path: string, data: SceneData, backup?: boolean): Promise<void>
  backupScene(path: string): Promise<string | null>
  listSceneBackups(path: string): Promise<SceneBackupItem[]>
  restoreSceneBackup(path: string, bakName: string): Promise<void>
  deleteSceneBackup(path: string, bakName: string): Promise<void>
  getSceneMtime(path: string): Promise<number>

  // 模型
  uploadModelFile(path: string, file: Blob): Promise<void>
  readFile(path: string): Promise<Blob | null>
  getModelThumbPath(modelId: string): string
}
