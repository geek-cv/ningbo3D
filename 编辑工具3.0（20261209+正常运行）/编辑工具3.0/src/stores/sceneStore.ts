import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { SceneData, SceneRecord } from '@/types'
import { clone, dataUrlToWebpBlob, downloadJson, genUuid, readFileText } from '@/utils/common'
import { loadSampleManifest } from '@/services/modelCatalog'
import {
  backupProjectFile,
  getProjectFileMeta,
  listProjectBackups,
  readProjectFileBlob,
  readProjectFileUrl,
  readProjectJson,
  removeProjectBackup,
  removeProjectBackups,
  removeProjectFile,
  restoreProjectBackup,
  workspaceConnected,
  writeProjectFile,
  writeProjectJson
} from '@/utils/workspace'
import { getStorageAdapter } from '@/storage'
import { STORE_SCENES, idbGetAll } from '@/utils/idb'
import { keys, storage } from '@/utils/storage'
import { useEditorStore } from './editorStore'
import { getSceneManager } from '@/three/sceneManagerRef'

type SceneIndexRecord = Omit<SceneRecord, 'data'>
interface SceneIndex {
  version: 1
  folders: string[]
  records: SceneIndexRecord[]
}

export const useSceneStore = defineStore('scene', () => {
  const records = ref<SceneRecord[]>([])
  const folders = ref<string[]>([])
  const projectId = ref('')
  const loading = ref(false)
  const activeFolder = ref('') // '' 表示根目录
  const keywords = ref('')
  /** 打开场景时磁盘文件的 mtime，用于多标签冲突检测 */
  const loadedMtime = ref(0)
  const loadedSceneId = ref('')

  const visibleRecords = computed(() =>
    records.value
      .filter((r) => (activeFolder.value === '' ? true : r.folder === activeFolder.value || r.folder.startsWith(activeFolder.value + '/')) )
      .filter((r) => {
        if (!keywords.value.trim()) return true
        const kw = keywords.value.toLowerCase()
        return `${r.name} ${r.description} ${r.tags.join(' ')}`.toLowerCase().includes(kw)
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  )

  function indexPayload(): SceneIndex {
    return {
      version: 1,
      folders: folders.value,
      records: records.value.map(({ data: _data, cover, ...meta }) => ({
        ...meta,
        // base64 / objectURL 只用于当前会话显示，不写入索引
        cover: cover && /^(https?:|\/)/.test(cover) ? cover : undefined
      }))
    }
  }

  /** 场景列表写入 scenes/index.json；场景内容单独写 scenes/data/<id>.json */
  async function persistIndex() {
    if (!workspaceConnected()) return
    try {
      await writeProjectJson('scenes/index.json', indexPayload())
    } catch (e) {
      console.warn('[sceneStore] 场景索引写入失败', e)
    }
  }

  async function seedSamples() {
    const samples = await loadSampleManifest()
    if (!samples.length) return
    const now = Date.now()
    samples.forEach((s, i) => {
      records.value.push({
        id: genUuid(),
        name: s.name,
        folder: s.folder || '',
        projectId: projectId.value,
        tags: ['示例'],
        description: '来自参考项目的示例场景',
        cover: s.cover || undefined,
        updatedAt: now - i,
        sampleUrl: s.url
      })
      if (s.folder) ensureFolder(s.folder)
    })
  }

  async function init(pid: string) {
    projectId.value = pid
    loading.value = true
    try {
      records.value = []
      folders.value = []
      loadedSceneId.value = ''
      loadedMtime.value = 0
      if (workspaceConnected()) {
        const idx = await readProjectJson<SceneIndex | null>('scenes/index.json', null)
        if (idx) {
          records.value = idx.records.map((r) => ({ ...r, projectId: pid }))
          folders.value = idx.folders || []
          await hydrateCovers()
        } else {
          // 首次连接数据目录：把旧版 IndexedDB 中的场景一次性迁移成 JSON 文件
          let legacy: SceneRecord[] = []
          try {
            legacy = (await idbGetAll<SceneRecord>(STORE_SCENES)).filter((r) => r.projectId === pid)
          } catch (e) {
            // 旧库被其它标签页占用或版本不匹配时不阻塞新目录的使用
            console.warn('[sceneStore] 旧场景数据读取失败，跳过迁移', e)
          }
          if (legacy.length) {
            records.value = legacy
            folders.value = storage.read<string[]>(keys.scenes(pid) + ':folders', [])
            for (const r of records.value) {
              if (r.data) await writeProjectJson(`scenes/data/${r.id}.json`, r.data)
            }
            await persistIndex()
          } else {
            // 没有旧数据：播种示例场景索引
            await seedSamples()
            await persistIndex()
          }
        }
      } else {
        // 未连接数据目录时仍可浏览示例场景，但不持久化
        await seedSamples()
      }
      activeFolder.value = ''
    } finally {
      loading.value = false
    }
  }

  /** 载入封面/缩略图文件为 objectURL（索引里只存相对路径） */
  async function hydrateCovers() {
    const pending = records.value.filter((r) => r.coverPath)
    await Promise.all(
      pending.map(async (r) => {
        const url = await readProjectFileUrl(r.coverPath!)
        if (url) r.cover = url
      })
    )
  }

  async function saveRecord(record: SceneRecord) {
    const idx = records.value.findIndex((r) => r.id === record.id)
    if (idx >= 0) records.value[idx] = record
    else records.value.push(record)
    await persistIndex()
  }

  /** 保存当前场景到场景库（JSON 直接落到数据目录） */
  async function saveCurrentScene(params: {
    name: string
    folder: string
    tags: string[]
    description: string
    cover?: string
    mode: 'new' | 'update'
    id?: string
    /** 用户确认冲突后强制覆盖 */
    force?: boolean
  }) {
    if (!workspaceConnected()) throw new Error('未连接数据目录。请先在项目管理页连接数据目录，场景将保存为磁盘 JSON 文件')
    const editor = useEditorStore()
    // 保存前按视口当前变换重算包围盒，避免场景文件里仍是打开时的旧范围
    getSceneManager()?.updateBounds()
    const data = editor.serialize()
    let id = params.id || editor.currentSceneId
    if (params.mode === 'new' || !id) id = genUuid()
    const dataPath = `scenes/data/${id}.json`
    if (!params.force && id === loadedSceneId.value && loadedMtime.value) {
      const meta = await getProjectFileMeta(dataPath)
      if (meta.exists && meta.lastModified > loadedMtime.value + 500) {
        const err = new Error('磁盘版本已更新，其他标签页已修改该场景') as Error & { code?: string }
        err.code = 'SCENE_CONFLICT'
        throw err
      }
    }
    const previous = records.value.find((r) => r.id === id)
    const record: SceneRecord = {
      id,
      name: params.name,
      folder: params.folder || '',
      projectId: projectId.value,
      tags: params.tags || [],
      description: params.description || '',
      cover: params.cover ?? previous?.cover,
      updatedAt: Date.now(),
      data
    }
    // 原子写入 + 覆盖前生成时间戳 .bak 快照（最多保留 10 份）
    await getStorageAdapter().saveScene(dataPath, data, true)
    // 封面独立存为 scenes/covers/<id>.webp，不再把 base64 写入 index.json
    if (params.cover) {
      try {
        const coverBlob = await dataUrlToWebpBlob(params.cover)
        const coverPath = `scenes/covers/${id}.webp`
        await writeProjectFile(coverPath, coverBlob)
        record.coverPath = coverPath
      } catch (e) {
        console.warn('[sceneStore] 场景封面转 WebP 失败，保留原截图并回退缺省图', e)
      }
    } else if (previous?.coverPath) {
      record.coverPath = previous.coverPath
    }
    loadedSceneId.value = id
    loadedMtime.value = await getFileMtime(dataPath)
    await saveRecord(record)
    if (params.folder) ensureFolder(params.folder)
    editor.markSaved(id, params.name)
    return record
  }

  /** 打开场景：示例场景按需拉取，自建场景从磁盘 JSON 读取 */
  async function openScene(record: SceneRecord): Promise<SceneData> {
    let data = record.data
    const dataPath = `scenes/data/${record.id}.json`
    if (!data && record.sampleUrl) {
      const res = await fetch(record.sampleUrl)
      if (!res.ok) throw new Error('示例场景载入失败')
      data = (await res.json()) as SceneData
      record.data = data
      if (workspaceConnected()) {
        await getStorageAdapter().saveScene(dataPath, data, false)
        await persistIndex()
      }
    }
    if (!data && workspaceConnected()) {
      data = await readProjectJson<SceneData | null>(dataPath, null) || undefined
      if (data) record.data = data
    }
    if (!data) throw new Error('场景数据不存在，请检查数据目录中的 scenes/data 文件')
    if (record.coverPath && !record.cover) {
      const url = await readProjectFileUrl(record.coverPath)
      if (url) record.cover = url
    }
    loadedSceneId.value = record.id
    loadedMtime.value = workspaceConnected() ? await getFileMtime(dataPath) : 0
    const editor = useEditorStore()
    editor.loadScene(data, { id: record.id, name: record.name })
    activeFolder.value = record.folder
    return data
  }

  async function getFileMtime(path: string) {
    try {
      return await getStorageAdapter().getSceneMtime(path)
    } catch {
      return 0
    }
  }

  /** 场景历史备份列表（.bak 时间戳快照） */
  async function listBackups(id: string) {
    if (!workspaceConnected()) return []
    return getStorageAdapter().listSceneBackups(`scenes/data/${id}.json`)
  }

  /** 恢复某个历史版本，并用恢复后的数据重新载入编辑器 */
  async function restoreBackup(id: string, bakName: string) {
    if (!workspaceConnected()) throw new Error('未连接数据目录')
    const path = `scenes/data/${id}.json`
    await getStorageAdapter().restoreSceneBackup(path, bakName)
    loadedMtime.value = await getFileMtime(path)
    const record = records.value.find((r) => r.id === id)
    if (record) {
      const data = await getStorageAdapter().loadScene(path)
      if (data) {
        record.data = data
        const editor = useEditorStore()
        if (editor.currentSceneId === id) editor.loadScene(data, { id, name: record.name })
      }
    }
  }

  async function deleteBackup(id: string, bakName: string) {
    if (!workspaceConnected()) return
    await getStorageAdapter().deleteSceneBackup(`scenes/data/${id}.json`, bakName)
  }

  async function deleteRecords(ids: string[]) {
    for (const id of ids) {
      if (workspaceConnected()) {
        await removeProjectFile(`scenes/data/${id}.json`)
        await removeProjectBackups(`scenes/data/${id}.json`)
        await removeProjectFile(`scenes/covers/${id}.webp`)
      }
    }
    records.value = records.value.filter((r) => !ids.includes(r.id))
    await persistIndex()
    const editor = useEditorStore()
    if (ids.includes(editor.currentSceneId)) editor.setSceneMeta('', '未命名场景')
  }

  async function duplicateRecords(ids: string[]) {
    for (const id of ids) {
      const src = records.value.find((r) => r.id === id)
      if (!src) continue
      let data = src.data
      if (!data && workspaceConnected()) {
        data = await readProjectJson<SceneData | null>(`scenes/data/${id}.json`, null) || undefined
      }
      const copy: SceneRecord = {
        ...clone({ ...src, data: undefined }),
        id: genUuid(),
        name: `${src.name}(2)`,
        projectId: projectId.value,
        updatedAt: Date.now(),
        data
      }
      if (data && workspaceConnected()) await writeProjectJson(`scenes/data/${copy.id}.json`, data)
      await saveRecord(copy)
    }
  }

  async function moveRecords(ids: string[], folder: string) {
    for (const id of ids) {
      const rec = records.value.find((r) => r.id === id)
      if (rec) rec.folder = folder
    }
    if (folder) ensureFolder(folder)
    await persistIndex()
  }

  async function renameRecord(id: string, name: string) {
    const rec = records.value.find((r) => r.id === id)
    if (!rec || !name.trim()) return
    rec.name = name.trim()
    rec.updatedAt = Date.now()
    await persistIndex()
    const editor = useEditorStore()
    if (editor.currentSceneId === id) editor.setSceneMeta(id, rec.name)
  }

  function ensureFolder(path: string) {
    const parts = path.split('/').filter(Boolean)
    for (let i = 1; i <= parts.length; i++) {
      const p = parts.slice(0, i).join('/')
      if (!folders.value.includes(p)) folders.value.push(p)
    }
    void persistIndex()
  }

  function createFolder(path: string) {
    if (path.trim()) ensureFolder(path.trim())
  }

  async function deleteFolder(path: string) {
    const affected = records.value.filter((r) => r.folder === path || r.folder.startsWith(path + '/'))
    await deleteRecords(affected.map((r) => r.id))
    folders.value = folders.value.filter((f) => f !== path && !f.startsWith(path + '/'))
    if (activeFolder.value.startsWith(path)) activeFolder.value = ''
    await persistIndex()
  }

  async function renameFolder(oldPath: string, newPath: string) {
    if (!newPath.trim() || newPath === oldPath) return
    const affected = records.value.filter((r) => r.folder === oldPath || r.folder.startsWith(oldPath + '/'))
    for (const r of affected) r.folder = r.folder.replace(oldPath, newPath)
    folders.value = folders.value.map((f) => (f === oldPath || f.startsWith(oldPath + '/') ? f.replace(oldPath, newPath) : f))
    ensureFolder(newPath)
    await persistIndex()
  }

  /** 导入本地场景 JSON 到当前视口 */
  async function importSceneFile(file: File) {
    const text = await readFileText(file)
    const data = JSON.parse(text) as SceneData
    if (!data || !Array.isArray(data.models)) throw new Error('场景 JSON 格式不正确：缺少 models 数组')
    const editor = useEditorStore()
    editor.loadScene(data, { id: '', name: file.name.replace(/\.json$/i, '') })
    return data
  }

  async function downloadScene(record?: SceneRecord) {
    let data = record?.data
    if (!data && record && workspaceConnected()) {
      data = await readProjectJson<SceneData | null>(`scenes/data/${record.id}.json`, null) || undefined
    }
    if (!data) {
      const editor = useEditorStore()
      data = editor.serialize()
    }
    downloadJson(`${record?.name || useEditorStore().currentSceneName || '场景'}.json`, data)
  }

  function folderTree() {
    const roots: { label: string; value: string; children?: any[] }[] = []
    const map = new Map<string, any>()
    folders.value
      .slice()
      .sort((a, b) => a.localeCompare(b))
      .forEach((path) => {
        const parts = path.split('/')
        let parentList = roots
        let acc = ''
        parts.forEach((part) => {
          acc = acc ? `${acc}/${part}` : part
          let node = map.get(acc)
          if (!node) {
            node = { label: part, value: acc, children: [] }
            map.set(acc, node)
            parentList.push(node)
          }
          parentList = node.children
        })
      })
    return roots
  }

  return {
    records,
    folders,
    loadedMtime,
    loadedSceneId,
    projectId,
    loading,
    activeFolder,
    keywords,
    visibleRecords,
    init,
    saveCurrentScene,
    openScene,
    deleteRecords,
    duplicateRecords,
    moveRecords,
    renameRecord,
    createFolder,
    deleteFolder,
    renameFolder,
    importSceneFile,
    downloadScene,
    listBackups,
    restoreBackup,
    deleteBackup,
    folderTree,
    ensureFolder
  }
})
