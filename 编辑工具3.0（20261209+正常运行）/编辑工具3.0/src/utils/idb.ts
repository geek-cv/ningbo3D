/**
 * 轻量 IndexedDB 封装
 * ------------------------------------------------------------
 * 用途：
 *  1) model-files：保存用户上传的 GLB 原始文件（localStorage 无法承载大文件）
 *  2) scenes：保存场景记录（含封面 dataURL 与场景 JSON，避免 localStorage 5MB 配额）
 */
const DB_NAME = 'scene-editor-3.0'
const DB_VERSION = 2
export const STORE_MODEL_FILES = 'model-files'
export const STORE_SCENES = 'scenes'
export const STORE_WORKSPACE_HANDLES = 'workspace-handles'

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_MODEL_FILES)) db.createObjectStore(STORE_MODEL_FILES)
      if (!db.objectStoreNames.contains(STORE_SCENES)) db.createObjectStore(STORE_SCENES)
      if (!db.objectStoreNames.contains(STORE_WORKSPACE_HANDLES)) db.createObjectStore(STORE_WORKSPACE_HANDLES)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      dbPromise = null
      reject(req.error)
    }
    // 其它标签页仍占用旧版本数据库时，升级会被阻塞；直接失败并降级，避免启动流程一直等待
    req.onblocked = () => {
      dbPromise = null
      reject(new Error('IndexedDB 升级被其它标签页占用，请关闭其它编辑器页面后重试'))
    }
  })
  return dbPromise
}

export async function idbPut(store: string, key: string, value: unknown): Promise<void> {
  const db = await openDB()
  // Vue 的响应式代理 / Proxy 无法被结构化克隆，写入前转成普通数据
  const plain = toPlain(value)
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).put(plain, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

/** 深拷贝为可结构化克隆的普通对象；Blob/File/ArrayBuffer 等二进制原样保留 */
function toPlain(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (value instanceof Blob || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value
  // 目录句柄必须原样保存（JSON 深拷贝会把它变成空对象）
  if (typeof FileSystemHandle !== 'undefined' && value instanceof FileSystemHandle) return value
  return JSON.parse(JSON.stringify(value))
}

export async function idbGet<T = unknown>(store: string, key: string): Promise<T | undefined> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).get(key)
    req.onsuccess = () => resolve(req.result as T)
    req.onerror = () => reject(req.error)
  })
}

export async function idbDelete(store: string, key: string): Promise<void> {
  const db = await openDB()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    tx.objectStore(store).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function idbGetAll<T = unknown>(store: string): Promise<T[]> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, 'readonly').objectStore(store).getAll()
    req.onsuccess = () => resolve(req.result as T[])
    req.onerror = () => reject(req.error)
  })
}
