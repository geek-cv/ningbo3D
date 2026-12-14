/**
 * 本地数据目录（File System Access API）
 * ------------------------------------------------------------
 * 用户上传的 GLB 与场景 JSON 直接落到用户选择的磁盘目录，不再写入 IndexedDB：
 *   <数据根目录>/projects.json
 *   <数据根目录>/<项目目录>/project.json
 *   <数据根目录>/<项目目录>/models/library.json
 *   <数据根目录>/<项目目录>/models/files/<模型id>.glb
 *   <数据根目录>/<项目目录>/scenes/index.json
 *   <数据根目录>/<项目目录>/scenes/data/<场景id>.json
 *
 * IndexedDB 只保存「数据根目录」的目录句柄，便于下次一键重连；GLB 与场景数据本身不写浏览器库。
 */
import { idbDelete, idbGet, idbPut } from './idb'
import { VIRTUAL_ROOT_NAME, createVirtualRoot } from './virtualFs'

type DirHandle = any
type FileHandle = any

const HANDLE_STORE = 'workspace-handles'
const ROOT_HANDLE_KEY = 'root'
/** 虚拟数据仓库标记：浏览器不支持 File System Access API 时启用 */
const VIRTUAL_MODE_KEY = 'virtual-root'

export type WorkspaceMode = 'fs-access' | 'virtual'

let rootHandle: DirHandle | null = null
let projectHandle: DirHandle | null = null
let currentFolder = ''
let virtualMode = false
const blobUrlCache = new Map<string, string>()

/** 是否支持把文件真正写到磁盘（Chrome / Edge / 国产 Chromium 内核浏览器） */
export function supportsNativeFsAccess(): boolean {
  return typeof (window as any).showDirectoryPicker === 'function'
}

/**
 * 是否可以使用数据目录：
 * - 支持 File System Access API 时直接选磁盘目录；
 * - Firefox / Safari 等不支持时退化为浏览器内虚拟数据仓库（IndexedDB），
 *   功能（新建项目、上传模型、保存/备份场景）保持一致，只是数据在浏览器里。
 */
export function isWorkspaceSupported() {
  return supportsNativeFsAccess() || typeof indexedDB !== 'undefined'
}

export function workspaceMode(): WorkspaceMode {
  if (virtualMode) return 'virtual'
  return supportsNativeFsAccess() ? 'fs-access' : 'virtual'
}

export function isVirtualWorkspace() {
  return workspaceMode() === 'virtual'
}

export function rootReady() {
  return Boolean(rootHandle)
}

export function workspaceConnected() {
  return Boolean(projectHandle)
}

export function currentProjectFolder() {
  return currentFolder
}

export function rootName() {
  return rootHandle?.name || ''
}

/** 选择数据根目录（必须由用户点击触发） */
export async function pickRootDirectory() {
  if (!isWorkspaceSupported()) throw new Error('当前浏览器不支持数据目录，请使用 Chrome / Edge 或开启无痕模式以外的普通窗口')
  if (supportsNativeFsAccess()) {
    const handle = await (window as any).showDirectoryPicker({ mode: 'readwrite', id: 'scene-editor-root' })
    rootHandle = handle
    virtualMode = false
    try {
      await idbPut(HANDLE_STORE, ROOT_HANDLE_KEY, handle)
      await idbDelete(HANDLE_STORE, VIRTUAL_MODE_KEY)
    } catch (e) {
      // 某些浏览器/隐私模式下目录句柄无法写入 IndexedDB，不影响本次会话使用
      console.warn('[workspace] 目录句柄暂存失败，下次需重新选择目录', e)
    }
    return handle.name as string
  }
  rootHandle = await createVirtualRoot()
  virtualMode = true
  try {
    await idbPut(HANDLE_STORE, VIRTUAL_MODE_KEY, { name: VIRTUAL_ROOT_NAME })
  } catch (e) {
    console.warn('[workspace] 虚拟数据仓库标记写入失败', e)
  }
  return rootHandle.name as string
}

/** 用户点击「转换到磁盘目录」：从虚拟仓库切换到真实文件夹（仅 Chromium 内核可用） */
export async function switchToDiskDirectory() {
  if (!supportsNativeFsAccess()) throw new Error('当前浏览器无法写入本地磁盘，请使用 Chrome / Edge 打开本工具后再转换')
  virtualMode = false
  rootHandle = null
  projectHandle = null
  currentFolder = ''
  blobUrlCache.forEach((url) => URL.revokeObjectURL(url))
  blobUrlCache.clear()
  await idbDelete(HANDLE_STORE, VIRTUAL_MODE_KEY)
  return pickRootDirectory()
}

/** 恢复上次授权过的根目录；权限不足时返回 false，需用户手动重连 */
export async function restoreRootDirectory(): Promise<boolean> {
  if (!isWorkspaceSupported()) return false
  try {
    const handle = (await idbGet<DirHandle>(HANDLE_STORE, ROOT_HANDLE_KEY)) || null
    if (handle) {
      rootHandle = handle
      virtualMode = false
      const permission = await handle.queryPermission?.({ mode: 'readwrite' })
      if (permission === 'granted') return true
    }
    // 曾经使用过浏览器内虚拟数据仓库：直接恢复，无需授权
    const virtual = await idbGet(HANDLE_STORE, VIRTUAL_MODE_KEY)
    if (virtual) {
      rootHandle = await createVirtualRoot((virtual as any)?.name || VIRTUAL_ROOT_NAME)
      virtualMode = true
      return true
    }
    return false
  } catch (e) {
    console.warn('[workspace] 恢复数据目录失败', e)
    return false
  }
}

/** 用户点击后，尝试沿用已有句柄并申请读写权限；失败则重新选择目录 */
export async function requestRootPermission(): Promise<boolean> {
  if (!rootHandle) return false
  if (rootHandle.virtual) {
    virtualMode = true
    return true
  }
  try {
    const permission = await rootHandle.queryPermission?.({ mode: 'readwrite' })
    if (permission === 'granted') return true
    const requested = await rootHandle.requestPermission?.({ mode: 'readwrite' })
    return requested === 'granted'
  } catch {
    return false
  }
}

export function sanitizeFolderName(name: string, id: string) {
  const base = name.replace(/[\\/:*?"<>|]/g, '_').trim() || '项目'
  return `${base.slice(0, 40)}-${id.slice(0, 8)}`
}

export async function attachProjectFolder(folder: string) {
  if (!rootHandle) throw new Error('尚未连接数据目录')
  projectHandle = await rootHandle.getDirectoryHandle(folder, { create: true })
  currentFolder = folder
  return projectHandle
}

async function getDir(path: string, create = true): Promise<DirHandle> {
  if (!projectHandle) throw new Error('尚未连接项目数据目录')
  let dir = projectHandle
  for (const part of path.split('/').filter(Boolean)) {
    dir = await dir.getDirectoryHandle(part, { create })
  }
  return dir
}

async function getFile(path: string, create = false): Promise<FileHandle> {
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop() as string
  const dir = await getDir(parts.join('/'), create)
  return dir.getFileHandle(name, { create })
}

export async function readProjectJson<T>(path: string, fallback: T): Promise<T> {
  try {
    const handle = await getFile(path)
    const file = await handle.getFile()
    const text = await file.text()
    return text ? (JSON.parse(text) as T) : fallback
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn(`[workspace] 读取 ${path} 失败`, e)
    return fallback
  }
}

export async function writeProjectJson(path: string, data: unknown): Promise<void> {
  await writeProjectJsonAtomic(path, data)
}

export async function writeProjectFile(path: string, blob: Blob): Promise<void> {
  const handle = await getFile(path, true)
  const writable = await handle.createWritable()
  await writable.write(blob)
  await writable.close()
  const key = `${currentFolder}/${path}`
  const old = blobUrlCache.get(key)
  if (old) {
    URL.revokeObjectURL(old)
    blobUrlCache.delete(key)
  }
}

export async function readProjectFileUrl(path: string): Promise<string | null> {
  const key = `${currentFolder}/${path}`
  const cached = blobUrlCache.get(key)
  if (cached) return cached
  try {
    const handle = await getFile(path)
    const file = await handle.getFile()
    const url = URL.createObjectURL(file)
    blobUrlCache.set(key, url)
    return url
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn(`[workspace] 读取文件 ${path} 失败`, e)
    return null
  }
}

export async function removeProjectFile(path: string): Promise<void> {
  try {
    const parts = path.split('/').filter(Boolean)
    const name = parts.pop() as string
    const dir = await getDir(parts.join('/'), false)
    await dir.removeEntry(name)
    const key = `${currentFolder}/${path}`
    const old = blobUrlCache.get(key)
    if (old) {
      URL.revokeObjectURL(old)
      blobUrlCache.delete(key)
    }
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn(`[workspace] 删除 ${path} 失败`, e)
  }
}

export async function readRootJson<T>(path: string, fallback: T): Promise<T> {
  if (!rootHandle) return fallback
  try {
    const parts = path.split('/').filter(Boolean)
    const name = parts.pop() as string
    let dir = rootHandle
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: false })
    const handle = await dir.getFileHandle(name)
    const file = await handle.getFile()
    const text = await file.text()
    return text ? (JSON.parse(text) as T) : fallback
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn(`[workspace] 读取根目录 ${path} 失败`, e)
    return fallback
  }
}

export async function writeRootJson(path: string, data: unknown): Promise<void> {
  if (!rootHandle) return
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop() as string
  let dir = rootHandle
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
  const handle = await dir.getFileHandle(name, { create: true })
  const text = JSON.stringify(data, null, 2)
  if (!handleMoveDisabled) {
    const tmp = await dir.getFileHandle(`${name}.tmp`, { create: true })
    const writable = await tmp.createWritable()
    await writable.write(text)
    await writable.close()
    const move = (tmp as any).move
    if (typeof move === 'function') {
      try {
        await move.call(tmp, name, dir)
        return
      } catch {
        handleMoveDisabled = true
        console.warn('[workspace] 当前浏览器不支持临时文件改名，根索引改用事务写入')
      }
    } else {
      handleMoveDisabled = true
    }
    await dir.removeEntry(`${name}.tmp`).catch(() => void 0)
  }
  const dest = await handle.createWritable()
  await dest.write(text)
  await dest.close()
}

/** 扫描根目录下的项目文件夹（用于浏览器清空后从磁盘恢复项目列表） */
export async function scanProjectDocs(): Promise<any[]> {
  if (!rootHandle) return []
  const docs: any[] = []
  try {
    for await (const entry of rootHandle.values()) {
      if (entry.kind !== 'directory') continue
      try {
        const handle = await entry.getFileHandle('project.json')
        const file = await handle.getFile()
        const doc = JSON.parse(await file.text())
        if (doc?.id) docs.push(doc)
      } catch {
        // 不是项目目录，忽略
      }
    }
  } catch (e) {
    console.warn('[workspace] 扫描项目目录失败', e)
  }
  return docs
}

/** 复制项目目录内的模型库与场景数据（项目复制） */
export async function copyProjectFolder(fromFolder: string, toFolder: string): Promise<void> {
  if (!rootHandle || !fromFolder || !toFolder || fromFolder === toFolder) return
  const from = await rootHandle.getDirectoryHandle(fromFolder)
  const to = await rootHandle.getDirectoryHandle(toFolder, { create: true })
  await copyDir(from, to)
}

async function copyDir(from: DirHandle, to: DirHandle) {
  for await (const entry of from.values()) {
    if (entry.kind === 'directory') {
      await copyDir(entry, await to.getDirectoryHandle(entry.name, { create: true }))
    } else {
      const file = await entry.getFile()
      const dest = await to.getFileHandle(entry.name, { create: true })
      const writable = await dest.createWritable()
      await writable.write(file)
      await writable.close()
    }
  }
}

export async function writeFolderJson(folder: string, path: string, data: unknown): Promise<void> {
  if (!rootHandle) return
  let dir = await rootHandle.getDirectoryHandle(folder, { create: true })
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop() as string
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
  const handle = await dir.getFileHandle(name, { create: true })
  const text = JSON.stringify(data, null, 2)
  if (!handleMoveDisabled) {
    const tmp = await dir.getFileHandle(`${name}.tmp`, { create: true })
    const writable = await tmp.createWritable()
    await writable.write(text)
    await writable.close()
    const move = (tmp as any).move
    if (typeof move === 'function') {
      try {
        await move.call(tmp, name, dir)
        return
      } catch {
        handleMoveDisabled = true
        console.warn('[workspace] 当前浏览器不支持临时文件改名，根索引改用事务写入')
      }
    } else {
      handleMoveDisabled = true
    }
    await dir.removeEntry(`${name}.tmp`).catch(() => void 0)
  }
  const dest = await handle.createWritable()
  await dest.write(text)
  await dest.close()
}


/* ==================== 原子写入 / 备份快照 / 文件元信息 ==================== */

function stamp(date = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

/**
 * 原子写入：先写 <path>.tmp，写完再改名为正式文件。
 * 浏览器若没有 FileSystemFileHandle.move，退化为「完整写入正式文件后删 tmp」，
 * 仍能保证 JSON 序列化在写入前完成，不会留下半截 JSON。
 */
/**
 * 原子写：优先「临时文件 + 改名」；若浏览器不支持 FileSystemFileHandle.move，
 * 则退回 createWritable 直写——该 API 本身在 close() 时才提交，仍是事务性写入，
 * 不会出现写一半的正式文件。move 失败只提示一次，避免每次保存刷告警。
 */
let handleMoveDisabled = false

async function writeBlobAtomic(path: string, blob: Blob): Promise<void> {
  const target = await getFile(path, true)
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop() as string
  const dir = await getDir(parts.join('/'), false)
  if (!handleMoveDisabled) {
    const tmpHandle = await dir.getFileHandle(`${name}.tmp`, { create: true })
    const writable = await tmpHandle.createWritable()
    await writable.write(blob)
    await writable.close()
    const move = (tmpHandle as any).move
    if (typeof move === 'function') {
      try {
        await move.call(tmpHandle, name, dir)
        return
      } catch {
        handleMoveDisabled = true
        console.warn('[workspace] 当前浏览器不支持临时文件改名，改用 createWritable 事务写入')
      }
    } else {
      handleMoveDisabled = true
    }
    await dir.removeEntry(`${name}.tmp`).catch(() => void 0)
  }
  const dest = await target.createWritable()
  await dest.write(blob)
  await dest.close()
}

export async function writeProjectJsonAtomic(path: string, data: unknown): Promise<void> {
  // 先序列化：序列化失败时不会碰正式文件
  const text = JSON.stringify(data, null, 2)
  await writeBlobAtomic(path, new Blob([text], { type: 'application/json' }))
}

export async function writeProjectBlobAtomic(path: string, blob: Blob): Promise<void> {
  await writeBlobAtomic(path, blob)
}

export interface ProjectFileMeta {
  exists: boolean
  lastModified: number
  size: number
}

export async function getProjectFileMeta(path: string): Promise<ProjectFileMeta> {
  try {
    const handle = await getFile(path)
    const file = await handle.getFile()
    return { exists: true, lastModified: file.lastModified, size: file.size }
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn(`[workspace] 读取文件信息 ${path} 失败`, e)
    return { exists: false, lastModified: 0, size: 0 }
  }
}

function backupPrefix(path: string) {
  const name = path.split('/').pop() || path
  return name.replace(/\.json$/i, '')
}

/** 备份正式文件，返回备份文件名；文件不存在时不生成备份 */
export async function backupProjectFile(path: string, maxBackups = 10): Promise<string | null> {
  const meta = await getProjectFileMeta(path)
  if (!meta.exists) return null
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop() as string
  const dir = await getDir(parts.join('/'), false)
  const handle = await dir.getFileHandle(name)
  const content = await (await handle.getFile()).blob()
  const bakName = `${backupPrefix(path)}_${stamp()}.bak`
  const bakHandle = await dir.getFileHandle(bakName, { create: true })
  const writable = await bakHandle.createWritable()
  await writable.write(content)
  await writable.close()
  await pruneBackups(path, maxBackups)
  return bakName
}

export interface SceneBackupItem {
  name: string
  size: number
  lastModified: number
}

/** 列出同名正式文件的历史 .bak 快照（按时间倒序） */
export async function listProjectBackups(path: string): Promise<SceneBackupItem[]> {
  try {
    const parts = path.split('/').filter(Boolean)
    parts.pop()
    const dir = await getDir(parts.join('/'), false)
    const prefix = `${backupPrefix(path)}_`
    const items: SceneBackupItem[] = []
    for await (const entry of dir.values()) {
      if (entry.kind !== 'file' || !entry.name.startsWith(prefix) || !entry.name.endsWith('.bak')) continue
      const file = await entry.getFile()
      items.push({ name: entry.name, size: file.size, lastModified: file.lastModified })
    }
    return items.sort((a, b) => b.lastModified - a.lastModified)
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn('[workspace] 读取备份列表失败', e)
    return []
  }
}

async function pruneBackups(path: string, maxBackups: number) {
  const backups = await listProjectBackups(path)
  const extra = backups.slice(maxBackups)
  for (const item of extra) {
    const parts = path.split('/').filter(Boolean)
    parts.pop()
    const dir = await getDir(parts.join('/'), false)
    await dir.removeEntry(item.name).catch(() => void 0)
  }
}

/** 用指定 .bak 覆盖正式文件（覆盖前会再备份当前版本一次） */
export async function restoreProjectBackup(path: string, bakName: string): Promise<void> {
  const parts = path.split('/').filter(Boolean)
  const name = parts.pop() as string
  const dir = await getDir(parts.join('/'), false)
  const bakHandle = await dir.getFileHandle(bakName)
  const blob = await (await bakHandle.getFile()).blob()
  await backupProjectFile(path, 10)
  await writeBlobAtomic(path, blob)
}

export async function removeProjectBackup(path: string, bakName: string): Promise<void> {
  const parts = path.split('/').filter(Boolean)
  parts.pop()
  const dir = await getDir(parts.join('/'), false)
  await dir.removeEntry(bakName)
}

/** 删除某个场景/模型的备份集合 */
export async function removeProjectBackups(path: string): Promise<void> {
  for (const item of await listProjectBackups(path)) await removeProjectBackup(path, item.name)
}

/** 读取文件为 Blob（用于封面复制、模型重新关联） */
export async function readProjectFileBlob(path: string): Promise<Blob | null> {
  try {
    const handle = await getFile(path)
    return await (await handle.getFile()).blob()
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn(`[workspace] 读取文件 ${path} 失败`, e)
    return null
  }
}

/* ==================== 项目归档 / 彻底删除 ==================== */

/** 把项目文件夹整体移动到 archive/<folder>，用于归档 */
export async function archiveProjectFolder(folder: string): Promise<void> {
  if (!rootHandle || !folder) return
  const source = await rootHandle.getDirectoryHandle(folder)
  const archiveRoot = await rootHandle.getDirectoryHandle('archive', { create: true })
  let target: any = null
  try {
    target = await archiveRoot.getDirectoryHandle(folder)
  } catch {
    target = await archiveRoot.getDirectoryHandle(folder, { create: true })
  }
  await copyDir(source, target)
  await rootHandle.removeEntry(folder, { recursive: true })
}

/** 从 archive/<folder> 移回根目录 */
export async function restoreArchivedProjectFolder(folder: string): Promise<void> {
  if (!rootHandle || !folder) return
  const archiveRoot = await rootHandle.getDirectoryHandle('archive')
  const source = await archiveRoot.getDirectoryHandle(folder)
  let target: any
  try {
    target = await rootHandle.getDirectoryHandle(folder)
  } catch {
    target = await rootHandle.getDirectoryHandle(folder, { create: true })
  }
  await copyDir(source, target)
  await archiveRoot.removeEntry(folder, { recursive: true })
}

/** 彻底删除根目录下的项目文件夹，或 archive 下的归档文件夹 */
export async function deleteProjectFolder(folder: string, archived = false): Promise<void> {
  if (!rootHandle || !folder) return
  try {
    if (archived) {
      const archiveRoot = await rootHandle.getDirectoryHandle('archive')
      await archiveRoot.removeEntry(folder, { recursive: true })
    } else {
      await rootHandle.removeEntry(folder, { recursive: true })
    }
  } catch (e: any) {
    if (e?.name !== 'NotFoundError') console.warn('[workspace] 删除项目目录失败', e)
  }
}

export async function clearRootHandle() {
  await idbDelete(HANDLE_STORE, ROOT_HANDLE_KEY)
  await idbDelete(HANDLE_STORE, VIRTUAL_MODE_KEY)
}
