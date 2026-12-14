/**
 * 浏览器内虚拟文件系统
 * ------------------------------------------------------------
 * 当浏览器不支持 File System Access API（Firefox、Safari、旧内核 / 非安全上下文的
 * 国产浏览器等）时，用 IndexedDB 模拟「数据根目录」，目录结构与磁盘方案完全一致：
 *   <根>/projects.json
 *   <根>/<项目目录>/project.json
 *   <根>/<项目目录>/models/files/<模型id>.glb
 *   <根>/<项目目录>/scenes/data/<场景id>.json
 *
 * 句柄对象实现了 getDirectoryHandle / getFileHandle / values / removeEntry /
 * createWritable / move 等与 FileSystemHandle 同名的方法，因此 workspace.ts 里的
 * 读写逻辑无需分支即可复用。
 *
 * 注意：数据只存在浏览器内（清理站点数据会丢失），界面需要提示用户；
 * 想保存到磁盘请使用 Chrome / Edge。
 */
const DB_NAME = 'scene-editor-3.0-vfs'
const DB_VERSION = 1
const STORE_FILES = 'files'
const STORE_DIRS = 'dirs'

export const VIRTUAL_ROOT_NAME = '浏览器数据仓库'

interface FileRecord {
  data: Blob
  mtime: number
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_FILES)) db.createObjectStore(STORE_FILES)
      if (!db.objectStoreNames.contains(STORE_DIRS)) db.createObjectStore(STORE_DIRS)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => {
      dbPromise = null
      reject(req.error)
    }
    req.onblocked = () => {
      dbPromise = null
      reject(new Error('IndexedDB 升级被其它标签页占用，请关闭其它编辑器页面后重试'))
    }
  })
  return dbPromise
}

function joinPath(base: string, name: string) {
  return base ? `${base}/${name}` : name
}

function childNameOf(path: string) {
  return path.split('/').pop() || path
}

function parentPathOf(path: string) {
  const parts = path.split('/')
  parts.pop()
  return parts.join('/')
}

function scope(prefix: string) {
  return prefix ? `${prefix}/` : ''
}

function keyRange(prefix: string): IDBKeyRange {
  const start = scope(prefix)
  // \uffff 大于任何常规文件名字符，保证前缀命中的键都在范围内
  return IDBKeyRange.bound(`${start}`, `${start}\uffff`)
}

function requestDone<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/* ==================== 底层读写 ==================== */

async function readRecord(path: string): Promise<FileRecord | null> {
  const db = await openDB()
  const rec = await requestDone<FileRecord | undefined>(db.transaction(STORE_FILES, 'readonly').objectStore(STORE_FILES).get(path))
  return rec || null
}

async function writeRecord(path: string, data: Blob) {
  const db = await openDB()
  await ensureDir(parentPathOf(path))
  const record: FileRecord = { data, mtime: Date.now() }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FILES, 'readwrite')
    tx.objectStore(STORE_FILES).put(record, path)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function deletePath(path: string) {
  const db = await openDB()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_FILES, STORE_DIRS], 'readwrite')
    const files = tx.objectStore(STORE_FILES)
    const dirs = tx.objectStore(STORE_DIRS)
    // 删除目标本身 + 其下所有子文件 / 子目录（前缀必须带 /，避免误删同前缀的兄弟目录）
    const targetRange = IDBKeyRange.only(path)
    const childRange = keyRange(path)
    const fileKeysReq = files.getAllKeys(childRange)
    fileKeysReq.onsuccess = () => {
      for (const key of fileKeysReq.result as string[]) files.delete(key)
    }
    const dirKeysReq = dirs.getAllKeys(childRange)
    dirKeysReq.onsuccess = () => {
      for (const key of dirKeysReq.result as string[]) dirs.delete(key)
    }
    files.delete(targetRange)
    dirs.delete(targetRange)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function ensureDir(path: string) {
  if (!path) return
  const db = await openDB()
  const parts = path.split('/')
  let current = ''
  const tx = db.transaction(STORE_DIRS, 'readwrite')
  const store = tx.objectStore(STORE_DIRS)
  for (const part of parts) {
    current = current ? `${current}/${part}` : part
    store.put({ name: part }, current)
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function dirExists(path: string) {
  if (!path) return true
  const db = await openDB()
  const rec = await requestDone<unknown>(db.transaction(STORE_DIRS, 'readonly').objectStore(STORE_DIRS).get(path))
  return Boolean(rec)
}

/** 是否为本目录的直接子项（排除更深层的孙目录 / 文件） */
function isDirectChild(parent: string, key: string) {
  const prefix = scope(parent)
  if (!key.startsWith(prefix) || key === parent) return false
  return !key.slice(prefix.length).includes('/')
}

function assertName(name: string) {
  if (!name || name.includes('/') || name.includes('\\')) throw new DOMException('文件名不合法', 'TypeMismatchError')
}

/* ==================== 虚拟句柄 ==================== */

export class VirtualFileHandle {
  readonly kind = 'file' as const
  readonly virtual = true
  readonly name: string
  readonly path: string

  constructor(name: string, path: string) {
    this.name = name
    this.path = path
  }

  async queryPermission() {
    return 'granted' as const
  }

  async requestPermission() {
    return 'granted' as const
  }

  async isSameEntry(other: any) {
    return Boolean(other) && other.path === this.path
  }

  async getFile(): Promise<File> {
    const record = await readRecord(this.path)
    if (!record) throw new DOMException(`文件不存在：${this.name}`, 'NotFoundError')
    const file = new File([record.data], this.name, { lastModified: record.mtime })
    return file
  }

  createWritable() {
    const target = this.path
    let chunks: BlobPart[] = []
    const flush = async () => {
      const blob = new Blob(chunks)
      chunks = []
      await writeRecord(target, blob)
    }
    return {
      async write(data: Blob | BufferSource | string) {
        chunks.push(data as BlobPart)
      },
      async close() {
        await flush()
      },
      async abort() {
        chunks = []
      }
    }
  }

  /** 与 FileSystemFileHandle.move 对齐：改名 / 移动，用于原子写入 */
  async move(newName: string, destDir?: VirtualDirHandle) {
    assertName(newName)
    const nextPath = joinPath(destDir?.path || parentPathOf(this.path), newName)
    if (nextPath === this.path) return
    const record = await readRecord(this.path)
    if (!record) throw new DOMException('源文件不存在', 'NotFoundError')
    await writeRecord(nextPath, record.data)
    await deletePath(this.path)
  }
}

export class VirtualDirHandle {
  readonly kind = 'directory' as const
  readonly virtual = true
  readonly name: string
  readonly path: string

  constructor(name: string, path: string) {
    this.name = name
    this.path = path
  }

  async queryPermission() {
    return 'granted' as const
  }

  async requestPermission() {
    return 'granted' as const
  }

  async isSameEntry(other: any) {
    return Boolean(other) && other.path === this.path
  }

  async getDirectoryHandle(name: string, options: { create?: boolean } = {}): Promise<VirtualDirHandle> {
    assertName(name)
    const path = joinPath(this.path, name)
    if (!(await dirExists(path))) {
      if (!options.create) throw new DOMException(`目录不存在：${name}`, 'NotFoundError')
      await ensureDir(path)
    }
    return new VirtualDirHandle(name, path)
  }

  async getFileHandle(name: string, options: { create?: boolean } = {}): Promise<VirtualFileHandle> {
    assertName(name)
    const path = joinPath(this.path, name)
    const record = await readRecord(path)
    if (!record) {
      if (!options.create) throw new DOMException(`文件不存在：${name}`, 'NotFoundError')
      await writeRecord(path, new Blob())
    }
    return new VirtualFileHandle(name, path)
  }

  async removeEntry(name: string, options: { recursive?: boolean } = {}) {
    const path = joinPath(this.path, name)
    if (await dirExists(path)) {
      const db = await openDB()
      const keys = await requestDone<IDBValidKey[]>(db.transaction(STORE_FILES, 'readonly').objectStore(STORE_FILES).getAllKeys(keyRange(path)))
      if (keys.length && !options.recursive) throw new DOMException('目录非空', 'InvalidModificationError')
      await deletePath(path)
      return
    }
    if (!(await readRecord(path))) throw new DOMException(`文件不存在：${name}`, 'NotFoundError')
    await deletePath(path)
  }

  async *values(): AsyncGenerator<VirtualDirHandle | VirtualFileHandle> {
    const db = await openDB()
    const dirKeys = await requestDone<IDBValidKey[]>(db.transaction(STORE_DIRS, 'readonly').objectStore(STORE_DIRS).getAllKeys(keyRange(this.path)))
    for (const key of dirKeys.map(String).sort()) {
      if (!isDirectChild(this.path, key)) continue
      yield new VirtualDirHandle(childNameOf(key), key)
    }
    const fileKeys = await requestDone<IDBValidKey[]>(db.transaction(STORE_FILES, 'readonly').objectStore(STORE_FILES).getAllKeys(keyRange(this.path)))
    for (const key of fileKeys.map(String).sort()) {
      if (!isDirectChild(this.path, key)) continue
      yield new VirtualFileHandle(childNameOf(key), key)
    }
  }

  async *entries() {
    yield* this.values()
  }

  async *keys() {
    for await (const entry of this.values()) yield entry.name
  }
}

/** 创建虚拟根目录（数据仓库）；名称固定，便于 UI 区分「磁盘目录」与「浏览器仓库」 */
export async function createVirtualRoot(name = VIRTUAL_ROOT_NAME) {
  await ensureDir('')
  return new VirtualDirHandle(name, '')
}
