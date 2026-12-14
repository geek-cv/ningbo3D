import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useProjectStore } from './projectStore'
import {
  attachProjectFolder,
  currentProjectFolder,
  isVirtualWorkspace,
  isWorkspaceSupported,
  pickRootDirectory,
  requestRootPermission,
  restoreRootDirectory,
  rootName,
  sanitizeFolderName,
  supportsNativeFsAccess,
  switchToDiskDirectory,
  workspaceConnected,
  writeProjectJson,
  writeRootJson
} from '@/utils/workspace'

export const useWorkspaceStore = defineStore('workspace', () => {
  const supported = ref(isWorkspaceSupported())
  /** 当前浏览器能否把文件真正写到磁盘（Chrome / Edge 等 Chromium 内核） */
  const nativeFs = ref(supportsNativeFsAccess())
  const connected = ref(false)
  const status = ref<'idle' | 'ready' | 'permission' | 'unsupported'>('idle')
  const root = ref('')
  const folder = ref('')
  /** 数据落地方式：磁盘目录 / 浏览器内数据仓库 */
  const mode = ref<'fs-access' | 'virtual'>('fs-access')

  function syncMode() {
    mode.value = isVirtualWorkspace() ? 'virtual' : 'fs-access'
  }

  /** 仅恢复根目录句柄，不绑定项目（项目列表同步后再绑定） */
  async function restoreRootOnly(): Promise<boolean> {
    if (!supported.value) {
      status.value = 'unsupported'
      return false
    }
    const ok = await restoreRootDirectory()
    root.value = rootName()
    syncMode()
    if (!ok) {
      // 有句柄但权限失效 -> 需重新授权；从未选择过目录 -> 未连接
      status.value = root.value ? 'permission' : 'idle'
      connected.value = false
      return false
    }
    status.value = 'ready'
    return true
  }

  /** 启动时恢复上次目录并绑定当前项目 */
  async function restore(): Promise<boolean> {
    if (!(await restoreRootOnly())) return false
    try {
      await bindCurrentProject()
    } catch (e) {
      console.warn('[workspace] 绑定项目目录失败', e)
      connected.value = false
    }
    return connected.value
  }

  /** 用户点击：优先复用已授权目录，否则重新选择 */
  async function connect(): Promise<boolean> {
    if (!supported.value) {
      status.value = 'unsupported'
      throw new Error('当前浏览器不支持数据目录，请使用 Chrome / Edge 打开本工具')
    }
    let ok = await requestRootPermission()
    if (!ok) {
      try {
        await pickRootDirectory()
        ok = true
      } catch (e: any) {
        if (e?.name === 'AbortError') return false
        throw e
      }
    }
    root.value = rootName()
    status.value = 'ready'
    syncMode()
    await bindCurrentProject()
    return true
  }

  /** 把浏览器内数据仓库切换到真实磁盘目录（仅 Chromium 内核可用） */
  async function switchToDisk(): Promise<boolean> {
    if (!nativeFs.value) {
      throw new Error('当前浏览器无法写入本地磁盘，请使用 Chrome / Edge 打开本工具后再切换')
    }
    await switchToDiskDirectory()
    root.value = rootName()
    status.value = 'ready'
    syncMode()
    return true
  }

  /** 把当前项目绑定到根目录下的项目文件夹，并写入 project.json / projects.json */
  async function bindCurrentProject() {
    const ps = useProjectStore()
    const project = ps.current
    if (!project) {
      connected.value = false
      return
    }
    const nextFolder = project.workspaceFolder || sanitizeFolderName(project.name, project.id)
    if (project.workspaceFolder !== nextFolder) ps.setWorkspaceFolder(project.id, nextFolder)
    await attachProjectFolder(nextFolder)
    folder.value = currentProjectFolder()
    connected.value = workspaceConnected()
    const doc = {
      id: project.id,
      name: project.name,
      description: project.description,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
      workspaceFolder: nextFolder
    }
    await writeProjectJson('project.json', doc)
    await ps.persistToWorkspace()
  }

  async function writeRootProjects(projects: unknown[]) {
    if (!connected.value) return
    await writeRootJson('projects.json', projects)
  }

  return {
    supported,
    nativeFs,
    mode,
    connected,
    status,
    root,
    folder,
    restoreRootOnly,
    restore,
    connect,
    switchToDisk,
    bindCurrentProject,
    writeRootProjects
  }
})
