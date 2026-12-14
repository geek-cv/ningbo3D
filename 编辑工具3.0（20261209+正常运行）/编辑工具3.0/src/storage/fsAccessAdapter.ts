import type { Project, SceneData } from '@/types'
import type { StorageAdapter } from './types'
import type { SceneBackupItem } from '@/utils/workspace'
import {
  archiveProjectFolder,
  backupProjectFile,
  deleteProjectFolder,
  getProjectFileMeta,
  listProjectBackups,
  readProjectFileBlob,
  readRootJson,
  removeProjectBackup,
  restoreArchivedProjectFolder,
  restoreProjectBackup,
  writeProjectBlobAtomic,
  writeProjectJsonAtomic,
  writeRootJson
} from '@/utils/workspace'

/** File System Access 实现：数据直接写到用户选择的本地目录 */
export class FsAccessAdapter implements StorageAdapter {
  readonly mode = 'fs-access' as const

  async listProjects(): Promise<Project[]> {
    return readRootJson<Project[]>('projects.json', [])
  }

  async saveProjects(projects: Project[]): Promise<void> {
    await writeRootJson('projects.json', projects)
  }

  async archiveProject(folder: string): Promise<void> {
    await archiveProjectFolder(folder)
  }

  async restoreProject(folder: string): Promise<void> {
    await restoreArchivedProjectFolder(folder)
  }

  async deleteProjectFolder(folder: string, archived = false): Promise<void> {
    await deleteProjectFolder(folder, archived)
  }

  async loadScene(path: string): Promise<SceneData | null> {
    // 读取走只读 JSON 即可；空文件/不存在由调用层兜底
    const { readProjectJson } = await import('@/utils/workspace')
    return readProjectJson<SceneData | null>(path, null)
  }

  async saveScene(path: string, data: SceneData, backup = true): Promise<void> {
    if (backup) await backupProjectFile(path, 10)
    await writeProjectJsonAtomic(path, data)
  }

  async backupScene(path: string): Promise<string | null> {
    return backupProjectFile(path, 10)
  }

  async listSceneBackups(path: string): Promise<SceneBackupItem[]> {
    return listProjectBackups(path)
  }

  async restoreSceneBackup(path: string, bakName: string): Promise<void> {
    await restoreProjectBackup(path, bakName)
  }

  async deleteSceneBackup(path: string, bakName: string): Promise<void> {
    await removeProjectBackup(path, bakName)
  }

  async getSceneMtime(path: string): Promise<number> {
    return (await getProjectFileMeta(path)).lastModified
  }

  async uploadModelFile(path: string, file: Blob): Promise<void> {
    await writeProjectBlobAtomic(path, file)
  }

  async readFile(path: string): Promise<Blob | null> {
    return readProjectFileBlob(path)
  }

  getModelThumbPath(modelId: string): string {
    return `models/thumbs/${modelId}.webp`
  }
}
