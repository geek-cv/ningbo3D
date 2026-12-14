import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { CategoryGroup, ModelItem } from '@/types'
import { keys, storage } from '@/utils/storage'
import { STORE_MODEL_FILES, idbGet } from '@/utils/idb'
import { dataUrlToWebpBlob, genId, genUuid, clone, downloadBlob, formatBytes, hashFile } from '@/utils/common'
import { loadModelCatalog } from '@/services/modelCatalog'
import {
  readProjectFileBlob,
  readProjectFileUrl,
  readProjectJson,
  removeProjectFile,
  workspaceConnected,
  writeProjectFile,
  writeProjectJson
} from '@/utils/workspace'
import { useProjectStore } from './projectStore'

/** 上传模型的 objectURL 缓存，避免重复创建 */
const objectUrlCache = new Map<string, string>()

export const useModelStore = defineStore('model', () => {
  const models = ref<ModelItem[]>([])
  const loading = ref(false)
  const search = ref('')
  const activeGroup = ref('')
  const activeItem = ref('全部')
  const projectId = ref('')

  const categoryGroups = computed<CategoryGroup[]>(() => useProjectStore().config.categoryGroups || [])

  const filteredModels = computed(() => {
    const kw = search.value.trim().toLowerCase()
    return models.value.filter((m) => {
      if (kw && !`${m.name} ${m.id} ${m.description || ''}`.toLowerCase().includes(kw)) return false
      if (!activeGroup.value || activeItem.value === '全部') return true
      return m.categories?.[activeGroup.value] === activeItem.value
    })
  })

  /** 模型库元数据写入数据目录；上传的 GLB 单独写入 models/files */
  async function persist() {
    if (!projectId.value || !workspaceConnected()) return
    try {
      await writeProjectJson(
        'models/library.json',
        models.value.map((m) => (m.uploaded ? { ...m, modelUrl: '' } : m))
      )
    } catch (e) {
      console.warn('[modelStore] 模型库写入失败', e)
    }
  }

  async function init(pid: string) {
    projectId.value = pid
    loading.value = true
    try {
      // 公共模型清单与磁盘模型库互不依赖，并行读取，减少进入项目时的串行等待
      const catalogPromise = loadModelCatalog()
      const cachedPromise = workspaceConnected()
        ? readProjectJson<ModelItem[]>('models/library.json', [])
        : Promise.resolve(null)
      const [catalogRaw, cached] = await Promise.all([catalogPromise, cachedPromise])
      const catalog = catalogRaw.map((m) => ({ ...m, categories: { ...(m.categories || {}) } }))
      const catalogById = new Map(catalog.map((m) => [m.id, m]))
      const diskModels: ModelItem[] | null = cached?.length ? cached : null
      if (diskModels?.length) {
        models.value = diskModels.map((m) => {
          if (m.uploaded) return { ...m, modelFile: m.modelFile || `models/files/${m.id}.glb` }
          const base = catalogById.get(m.id)
          return {
            ...m,
            modelUrl: base?.modelUrl || m.modelUrl,
            cover: m.cover || base?.cover
          }
        })
      } else {
        // 首次连接数据目录：把旧版浏览器里的模型库与上传 GLB 一次性迁移到磁盘
        const legacy = workspaceConnected() ? storage.read<ModelItem[] | null>(keys.modelLibrary(pid), null) : null
        if (legacy?.length) {
          models.value = legacy.map((m) => {
            if (m.uploaded) return { ...m, modelFile: `models/files/${m.id}.glb` }
            const base = catalogById.get(m.id)
            return { ...m, modelUrl: base?.modelUrl || m.modelUrl, cover: m.cover || base?.cover }
          })
          for (const m of models.value) {
            if (!m.uploaded) continue
            let blob: Blob | undefined
            try {
              blob = await idbGet<Blob>(STORE_MODEL_FILES, m.id)
            } catch (e) {
              console.warn('[modelStore] 旧模型文件读取失败，跳过迁移', e)
            }
            if (blob) await writeProjectFile(`models/files/${m.id}.glb`, blob)
          }
        } else {
          models.value = catalog
        }
        await persist()
      }
      // 上传 GLB 与缩略图读取互不依赖，并行执行；上传数量多时避免逐张串行等待
      await Promise.all([rehydrateUploaded(), hydrateThumbs()])
      const groups = useProjectStore().config.categoryGroups
      activeGroup.value = groups[0]?.name || ''
      activeItem.value = '全部'
    } finally {
      loading.value = false
    }
  }

  /** 刷新页面后，从数据目录重新载入上传的 GLB */
  async function rehydrateUploaded() {
    const uploaded = models.value.filter((m) => m.uploaded)
    await Promise.all(
      uploaded.map(async (m) => {
        if (objectUrlCache.has(m.id)) {
          m.modelUrl = objectUrlCache.get(m.id)!
          return
        }
        const url = await readProjectFileUrl(m.modelFile || `models/files/${m.id}.glb`)
        if (url) {
          objectUrlCache.set(m.id, url)
          m.modelUrl = url
        } else {
          m.missing = true
          m.modelUrl = ''
          console.warn(`[modelStore] 上传模型「${m.name}」的 GLB 文件缺失，可用「重新关联」恢复`)
        }
      })
    )
  }

  /** 载入上传模型的 WebP 缩略图（索引只存 coverPath） */
  async function hydrateThumbs() {
    const pending = models.value.filter((m) => m.uploaded && m.coverPath && !m.cover?.startsWith('blob:'))
    await Promise.all(
      pending.map(async (m) => {
        const url = await readProjectFileUrl(m.coverPath!)
        if (url) m.cover = url
      })
    )
  }

  function getModel(id: string) {
    return models.value.find((m) => m.id === id) || null
  }

  function sortModels() {
    models.value.sort((a, b) => a.name.localeCompare(b.name))
  }

  function setActiveGroup(name: string) {
    activeGroup.value = name
    activeItem.value = '全部'
  }

  function setActiveItem(name: string) {
    activeItem.value = name
  }

  /** 上传模型：GLB 写入数据目录 models/files，元数据写入 models/library.json */
  async function addUploadedModel(params: {
    file: File
    name: string
    categories: Record<string, string>
    cover?: string
    boundingBox?: ModelItem['boundingBox']
    hasAnimation?: boolean
    hasTexture?: boolean
    onProgress?: (stage: string, percent: number) => void
  }): Promise<ModelItem> {
    if (!workspaceConnected()) throw new Error('请先连接数据目录，上传的 GLB 将直接保存为磁盘文件')
    params.onProgress?.('计算文件 SHA-256…', 8)
    // 非安全上下文下 crypto.subtle 不可用，hashFile 内部会降级为 JS 实现
    const hash = await hashFile(params.file, (percent) =>
      params.onProgress?.('计算文件 SHA-256…', 8 + Math.round(percent * 0.22))
    )
    const duplicate = models.value.find((m) => m.uploaded && m.hash === hash)
    if (duplicate) {
      params.onProgress?.('命中相同哈希，复用已有模型', 100)
      return duplicate
    }
    const existingNames = new Set(models.value.map((m) => m.name))
    if (existingNames.has(params.name)) throw new Error(`模型名称「${params.name}」已存在`)
    const id = genId(new Set(models.value.map((m) => m.id)))
    const modelFile = `models/files/${id}.glb`
    params.onProgress?.('写入 GLB 文件…', 35)
    await writeProjectFile(modelFile, params.file)
    const url = URL.createObjectURL(params.file)
    objectUrlCache.set(id, url)
    params.onProgress?.('生成模型缩略图…', 70)
    let coverPath: string | undefined
    let cover = params.cover
    if (params.cover) {
      try {
        const thumb = await dataUrlToWebpBlob(params.cover, 0.8)
        coverPath = `models/thumbs/${id}.webp`
        await writeProjectFile(coverPath, thumb)
        cover = URL.createObjectURL(thumb)
      } catch (e) {
        console.warn('[modelStore] 模型缩略图转 WebP 失败', e)
      }
    }
    const item: ModelItem = {
      id,
      name: params.name,
      categories: params.categories,
      boundingBox: params.boundingBox || { position: [0, 0, 0], size: [1, 1, 1] },
      description: '',
      stateAspects: [
        {
          aspectName: '默认',
          affectingProperties: ['COLOR'],
          stateValues: [],
          textStateSetting: {
            pivotPosition: [0, 0, 0],
            fontSize: 0.2,
            fontColor: [255, 255, 255],
            fontWeight: 'REGULAR',
            defaultContent: '',
            textAlign: 'center',
            verticalAlign: 'center',
            areaSize: [1, 0.5],
            padding: [0.05, 0.05],
            backgroundUrl: ''
          }
        }
      ],
      modelUrl: url,
      cover,
      coverPath,
      hash,
      hasAnimation: params.hasAnimation,
      hasTexture: params.hasTexture,
      size: params.file.size,
      uploaded: true,
      modelFile,
      tags: []
    }
    models.value.push(item)
    sortModels()
    await persist()
    params.onProgress?.('完成', 100)
    return item
  }

  /** 手动重新关联本地 GLB：磁盘文件被删除后恢复 */
  async function relinkModelFile(id: string, file: File) {
    if (!workspaceConnected()) throw new Error('未连接数据目录')
    const m = models.value.find((x) => x.id === id)
    if (!m?.uploaded) throw new Error('只有用户上传的模型可以重新关联')
    const hash = await hashFile(file)
    const modelFile = m.modelFile || `models/files/${id}.glb`
    await writeProjectFile(modelFile, file)
    if (m.modelUrl?.startsWith('blob:')) URL.revokeObjectURL(m.modelUrl)
    const url = URL.createObjectURL(file)
    objectUrlCache.set(id, url)
    m.modelUrl = url
    m.size = file.size
    m.hash = hash
    m.missing = false
    await persist()
    return m
  }

  /** 修改模型信息/状态配置 */
  function updateModel(id: string, patch: Partial<ModelItem>) {
    const idx = models.value.findIndex((m) => m.id === id)
    if (idx < 0) return
    models.value[idx] = { ...models.value[idx], ...patch }
    sortModels()
    persist()
  }

  /** 修改模型名称（同时保留 id，场景引用不受影响） */
  function renameModel(id: string, name: string) {
    if (!name.trim()) return
    if (models.value.some((m) => m.id !== id && m.name === name)) throw new Error(`模型名称「${name}」已存在`)
    updateModel(id, { name: name.trim() })
  }

  async function removeModels(ids: string[]) {
    for (const id of ids) {
      const m = getModel(id)
      if (m?.uploaded) await removeProjectFile(m.modelFile || `models/files/${m.id}.glb`)
      const cached = objectUrlCache.get(id)
      if (cached) {
        URL.revokeObjectURL(cached)
        objectUrlCache.delete(id)
      }
    }
    models.value = models.value.filter((m) => !ids.includes(m.id))
    void persist()
  }

  /** 下载模型原始 GLB */
  async function downloadModel(id: string) {
    const m = getModel(id)
    if (!m) return
    const resp = await fetch(m.modelUrl)
    const blob = await resp.blob()
    downloadBlob(`${m.name}.glb`, blob)
  }

  /* ---------------- 分类标签管理 ---------------- */

  function saveGroups(groups: CategoryGroup[]) {
    const ps = useProjectStore()
    ps.setConfig({ ...ps.config, categoryGroups: groups })
  }

  function addGroup(name: string) {
    if (!name.trim()) throw new Error('标签组名称不能为空')
    if (categoryGroups.value.some((g) => g.name === name)) throw new Error('标签组已存在')
    saveGroups([...categoryGroups.value, { name, categoryItems: [], selItemName: '全部' }])
  }

  function renameGroup(oldName: string, newName: string) {
    if (!newName.trim()) throw new Error('标签组名称不能为空')
    const groups = clone(categoryGroups.value)
    const g = groups.find((x) => x.name === oldName)
    if (!g) return
    g.name = newName
    // 同步模型分类键
    models.value.forEach((m) => {
      if (m.categories && oldName in m.categories) {
        m.categories[newName] = m.categories[oldName]
        delete m.categories[oldName]
      }
    })
    saveGroups(groups)
    persist()
    if (activeGroup.value === oldName) activeGroup.value = newName
  }

  function deleteGroup(name: string) {
    const groups = clone(categoryGroups.value).filter((g) => g.name !== name)
    models.value.forEach((m) => {
      if (m.categories) delete m.categories[name]
    })
    saveGroups(groups)
    persist()
    if (activeGroup.value === name) activeGroup.value = groups[0]?.name || ''
  }

  function addCategoryItem(groupName: string, itemName: string, icon = '立方体') {
    if (!itemName.trim()) throw new Error('标签名称不能为空')
    const groups = clone(categoryGroups.value)
    const g = groups.find((x) => x.name === groupName)
    if (!g) throw new Error('标签组不存在')
    if (g.categoryItems.some((i) => i.categoryName === itemName)) throw new Error('标签已存在')
    g.categoryItems.push({ categoryName: itemName, categoryIcon: icon })
    saveGroups(groups)
  }

  function renameCategoryItem(groupName: string, oldName: string, newName: string) {
    if (!newName.trim()) throw new Error('标签名称不能为空')
    const groups = clone(categoryGroups.value)
    const g = groups.find((x) => x.name === groupName)
    if (!g) return
    const item = g.categoryItems.find((i) => i.categoryName === oldName)
    if (item) item.categoryName = newName
    models.value.forEach((m) => {
      if (m.categories?.[groupName] === oldName) m.categories[groupName] = newName
    })
    saveGroups(groups)
    persist()
    if (activeItem.value === oldName) activeItem.value = newName
  }

  function deleteCategoryItem(groupName: string, name: string) {
    const groups = clone(categoryGroups.value)
    const g = groups.find((x) => x.name === groupName)
    if (g) g.categoryItems = g.categoryItems.filter((i) => i.categoryName !== name)
    models.value.forEach((m) => {
      if (m.categories?.[groupName] === name) delete m.categories[groupName]
    })
    saveGroups(groups)
    persist()
    if (activeItem.value === name) activeItem.value = '全部'
  }

  /** 统计模型库占用体积（上传文件） */
  const totalUploadSize = computed(() => models.value.reduce((sum, m) => sum + (m.size || 0), 0))

  return {
    models,
    loading,
    projectId,
    search,
    activeGroup,
    activeItem,
    categoryGroups,
    filteredModels,
    totalUploadSize,
    init,
    persist,
    getModel,
    setActiveGroup,
    setActiveItem,
    addUploadedModel,
    relinkModelFile,
    updateModel,
    renameModel,
    removeModels,
    downloadModel,
    addGroup,
    renameGroup,
    deleteGroup,
    addCategoryItem,
    renameCategoryItem,
    deleteCategoryItem,
    formatBytes
  }
})
