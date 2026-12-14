import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Project, ProjectConfig } from '@/types'
import { keys, storage } from '@/utils/storage'
import { genUuid, clone } from '@/utils/common'
import {
  archiveProjectFolder,
  copyProjectFolder,
  deleteProjectFolder,
  readRootJson,
  restoreArchivedProjectFolder,
  rootReady,
  scanProjectDocs,
  workspaceConnected,
  writeFolderJson,
  writeRootJson
} from '@/utils/workspace'
import seedConfig from '@/data/project-config.seed.json'

const DEFAULT_CONFIG: ProjectConfig = {
  categoryGroups: [
    { name: '默认标签组', categoryItems: [{ categoryName: '未分类', categoryIcon: '立方体' }], selItemName: '全部' }
  ],
  generate: {
    cabinet: {
      boardTypes: [],
      cabinetStep: { x: 0.8, z: 2 },
      firstCabinetPos: { x: 0, y: 0, z: 0 },
      cabinetCapacityPerRow: 5,
      boardWidth: 0.0245,
      boardNamePrefix: 'BanKa_'
    },
    station: { segmentedLoftModels: [], stretchableLoftModels: [], independentModels: [] }
  }
}

export const useProjectStore = defineStore('project', () => {
  const projects = ref<Project[]>([])
  const currentId = ref<string>('')
  const config = ref<ProjectConfig>(clone(DEFAULT_CONFIG))
  const initialized = ref(false)

  const current = computed(() => projects.value.find((p) => p.id === currentId.value) || null)
  const activeProjects = computed(() => projects.value.filter((p) => !p.archived))
  const archivedProjects = computed(() => projects.value.filter((p) => p.archived))

  function persistProjects() {
    storage.write(keys.projects, projects.value)
    storage.write(keys.currentProject, currentId.value)
    // 同时写一份项目索引到磁盘，浏览器数据被清理后可据此恢复项目列表
    void writeRootJson('projects.json', projects.value).catch(() => void 0)
  }

  /** 首次连接数据目录后，用磁盘里的项目索引/项目文件夹恢复项目列表 */
  async function syncFromWorkspace() {
    if (!rootReady()) return
    const indexed = await readRootJson<Project[]>('projects.json', [])
    const scanned = (await scanProjectDocs()) as Project[]
    const all = [...indexed, ...scanned]
    for (const doc of all) {
      const local = projects.value.find((p) => p.id === doc.id)
      if (!local) {
        projects.value.push({ ...doc })
      } else if (!local.workspaceFolder && doc.workspaceFolder) {
        local.workspaceFolder = doc.workspaceFolder
      }
    }
    if (!projects.value.some((p) => p.id === currentId.value && !p.archived)) {
      currentId.value = projects.value.find((p) => !p.archived)?.id || ''
    }
    storage.write(keys.projects, projects.value)
    storage.write(keys.currentProject, currentId.value)
    void writeRootJson('projects.json', projects.value).catch(() => void 0)
  }

  async function persistToWorkspace() {
    await writeRootJson('projects.json', projects.value)
    const p = current.value
    if (p?.workspaceFolder) {
      await writeFolderJson(p.workspaceFolder, 'project.json', {
        id: p.id,
        name: p.name,
        description: p.description,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
        workspaceFolder: p.workspaceFolder
      })
    }
  }

  function setWorkspaceFolder(id: string, folder: string) {
    const p = projects.value.find((x) => x.id === id)
    if (!p || p.workspaceFolder === folder) return
    p.workspaceFolder = folder
    persistProjects()
  }

  async function init() {
    if (initialized.value) return
    projects.value = storage.read<Project[]>(keys.projects, [])
    if (!projects.value.length) {
      const now = Date.now()
      projects.value = [
        {
          id: genUuid(),
          name: '长沙2号线三维场景',
          description: '由参考项目模型库初始化的默认项目',
          createdAt: now,
          updatedAt: now,
          archived: false
        }
      ]
    }
    const savedId = storage.read<string>(keys.currentProject, '')
    const saved = projects.value.find((p) => p.id === savedId && !p.archived)
    currentId.value = saved?.id || projects.value.find((p) => !p.archived)?.id || projects.value[0]?.id || ''
    persistProjects()
    loadConfig()
    initialized.value = true
  }

  function loadConfig() {
    const seed = (seedConfig as unknown as ProjectConfig) || DEFAULT_CONFIG
    config.value = storage.read<ProjectConfig>(keys.projectConfig(currentId.value), clone(seed))
    // 兜底，避免历史数据缺字段
    if (!config.value.categoryGroups) config.value.categoryGroups = clone(DEFAULT_CONFIG.categoryGroups)
    if (!config.value.generate) config.value.generate = clone(DEFAULT_CONFIG.generate)
  }

  function saveConfig() {
    storage.write(keys.projectConfig(currentId.value), config.value)
  }

  function setConfig(next: ProjectConfig) {
    config.value = next
    saveConfig()
  }

  async function switchProject(id: string) {
    if (!projects.value.some((p) => p.id === id)) return false
    currentId.value = id
    persistProjects()
    loadConfig()
    return true
  }

  function createProject(name: string, description = '') {
    const now = Date.now()
    const project: Project = { id: genUuid(), name: name.trim() || `未命名项目-${projects.value.length + 1}`, description, createdAt: now, updatedAt: now }
    projects.value.push(project)
    // 新项目：清空模型库与场景库（模型库由 modelStore.init 从公共模型目录重新播种）
    storage.remove(keys.modelLibrary(project.id))
    storage.remove(keys.scenes(project.id) + ':folders')
    storage.remove(keys.scenes(project.id) + ':sample-seeded')
    storage.write(keys.projectConfig(project.id), clone(seedConfig as unknown as ProjectConfig))
    persistProjects()
    return project
  }

  function renameProject(id: string, name: string) {
    const p = projects.value.find((x) => x.id === id)
    if (!p || !name.trim()) return
    p.name = name.trim()
    p.updatedAt = Date.now()
    persistProjects()
  }

  /** 刷新项目修改时间（保存场景、批量生成、离开编辑页时调用） */
  function touchProject(id = currentId.value) {
    const p = projects.value.find((x) => x.id === id)
    if (!p) return
    p.updatedAt = Date.now()
    persistProjects()
  }

  function setDescription(id: string, description: string) {
    const p = projects.value.find((x) => x.id === id)
    if (!p) return
    p.description = description
    p.updatedAt = Date.now()
    persistProjects()
  }

  /** 复制项目：模型库、生成配置、场景库全部复制 */
  async function duplicateProject(id: string, newName?: string) {
    const src = projects.value.find((p) => p.id === id)
    if (!src) return null
    const now = Date.now()
    const dup: Project = {
      id: genUuid(),
      name: newName?.trim() || `${src.name} - 副本`,
      description: src.description,
      createdAt: now,
      updatedAt: now
    }
    projects.value.push(dup)
    // 复制 localStorage 中的项目配置
    storage.copyNamespace(keys.projectConfig(id), keys.projectConfig(dup.id))
    // 复制数据目录中的模型库、上传 GLB 与场景 JSON
    const srcFolder = src.workspaceFolder
    if (workspaceConnected() && srcFolder) {
      const nextFolder = `${srcFolder}-copy-${dup.id.slice(0, 4)}`
      dup.workspaceFolder = nextFolder
      await copyProjectFolder(srcFolder, nextFolder)
      await writeFolderJson(nextFolder, 'project.json', {
        id: dup.id,
        name: dup.name,
        description: dup.description,
        createdAt: dup.createdAt,
        updatedAt: dup.updatedAt,
        workspaceFolder: nextFolder
      })
    }
    persistProjects()
    return dup
  }

  /** 归档：磁盘目录移到 archive/，索引只标记 archived，可随时恢复 */
  async function archiveProject(id: string) {
    const p = projects.value.find((x) => x.id === id)
    if (!p) return false
    if (activeProjects.value.length <= 1) return false
    if (p.workspaceFolder && workspaceConnected()) {
      await archiveProjectFolder(p.workspaceFolder)
    }
    p.archived = true
    p.archivedAt = Date.now()
    if (currentId.value === id) currentId.value = activeProjects.value[0]?.id || ''
    persistProjects()
    loadConfig()
    return true
  }

  /** 从归档恢复到项目列表与根目录 */
  async function restoreProject(id: string) {
    const p = projects.value.find((x) => x.id === id)
    if (!p?.archived) return false
    if (p.workspaceFolder && workspaceConnected()) {
      await restoreArchivedProjectFolder(p.workspaceFolder)
    }
    p.archived = false
    delete p.archivedAt
    p.updatedAt = Date.now()
    persistProjects()
    return true
  }

  /** 彻底删除：同时清理磁盘项目文件夹，不可恢复 */
  async function deleteProject(id: string) {
    const p = projects.value.find((x) => x.id === id)
    if (!p) return false
    if (!p.archived && activeProjects.value.length <= 1) return false
    if (p.workspaceFolder && workspaceConnected()) {
      await deleteProjectFolder(p.workspaceFolder, Boolean(p.archived))
    }
    projects.value = projects.value.filter((x) => x.id !== id)
    storage.removeNamespace(keys.modelLibrary(id))
    storage.removeNamespace(keys.projectConfig(id))
    storage.removeNamespace(keys.scenes(id))
    if (currentId.value === id) currentId.value = projects.value.find((x) => !x.archived)?.id || projects.value[0]?.id || ''
    persistProjects()
    loadConfig()
    return true
  }

  return {
    projects,
    currentId,
    config,
    initialized,
    current,
    activeProjects,
    archivedProjects,
    init,
    loadConfig,
    saveConfig,
    setConfig,
    switchProject,
    createProject,
    renameProject,
    touchProject,
    setDescription,
    duplicateProject,
    archiveProject,
    restoreProject,
    deleteProject,
    syncFromWorkspace,
    persistToWorkspace,
    setWorkspaceFolder
  }
})
