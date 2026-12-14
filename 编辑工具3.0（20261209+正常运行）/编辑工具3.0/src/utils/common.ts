/** 通用工具函数 */
import { sha256HexOfBlob } from './hash'

/** 生成 8 位十六进制 id，与参考项目模型 id 格式保持一致（如 24764f40） */
export function genId(existing?: Set<string>): string {
  const hex = '0123456789abcdef'
  let id = ''
  do {
    id = ''
    for (let i = 0; i < 8; i++) id += hex[Math.floor(Math.random() * 16)]
  } while (existing?.has(id))
  return id
}

export function genUuid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

export function deg2rad(deg: number): number {
  return (deg * Math.PI) / 180
}

export function rad2deg(rad: number): number {
  return (rad * 180) / Math.PI
}

export function round(n: number, digits = 3): number {
  const p = Math.pow(10, digits)
  return Math.round(n * p) / p
}

/** 拼接静态资源地址，兼容 Vite 的 base 配置与中文文件名 */
/** 缺省封面（预览图缺失或加载失败时使用） */
export const FALLBACK_COVER = assetUrl('images/cover-placeholder.png')

/** 解析资源地址：data/blob/http 原样返回，已编码的路径先解码再按段编码，避免二次编码 */
export function resolveAssetUrl(path?: string): string {
  if (!path) return FALLBACK_COVER
  if (/^(data:|blob:|https?:\/\/)/.test(path)) return path
  try {
    return assetUrl(path.includes('%') ? decodeURIComponent(path) : path)
  } catch {
    return assetUrl(path)
  }
}

export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const clean = path.replace(/^\/+/, '')
  return `${base}${clean.split('/').map(encodeURIComponent).join('/')}`
}

/** 触发浏览器下载 */
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export function downloadText(filename: string, text: string, type = 'application/json') {
  downloadBlob(filename, new Blob([text], { type: `${type};charset=utf-8` }))
}

export function downloadJson(filename: string, data: unknown) {
  downloadText(filename, JSON.stringify(data, null, 2))
}

/** dataURL -> Blob，用于截图/封面落盘 */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, b64] = dataUrl.split(',')
  const mime = /data:(.*?);base64/.exec(meta)?.[1] || 'image/png'
  const bin = atob(b64)
  const buf = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
  return new Blob([buf], { type: mime })
}

export function formatBytes(bytes = 0): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}

export function formatTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 树形遍历（通用） */
export function walkTree<T extends { children?: T[] }>(nodes: T[], fn: (node: T, parent: T | null) => void, parent: T | null = null) {
  for (const node of nodes) {
    fn(node, parent)
    if (node.children?.length) walkTree(node.children, fn, node)
  }
}

export function findNode<T extends { id: string; children?: T[] }>(nodes: T[], id: string): T | null {
  for (const node of nodes) {
    if (node.id === id) return node
    if (node.children?.length) {
      const found = findNode(node.children, id)
      if (found) return found
    }
  }
  return null
}

/** 直接从对象中移除节点（树形） */
export function removeNode<T extends { id: string; children?: T[] }>(nodes: T[], id: string): T | null {
  const idx = nodes.findIndex((n) => n.id === id)
  if (idx >= 0) return nodes.splice(idx, 1)[0]
  for (const node of nodes) {
    if (node.children?.length) {
      const found = removeNode(node.children, id)
      if (found) return found
    }
  }
  return null
}

/** 深拷贝时生成全新实例 id，保证副本不重复 */
export function reid(node: any, existing: Set<string>): any {
  const copy = clone(node)
  const regen = (n: any) => {
    n.id = genId(existing)
    existing.add(n.id)
    if (Array.isArray(n.children)) n.children.forEach(regen)
  }
  regen(copy)
  return copy
}

/** 读取文件文本（File API） */
export function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result || ''))
    fr.onerror = () => reject(fr.error)
    fr.readAsText(file, 'utf-8')
  })
}

export function readFileDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result || ''))
    fr.onerror = () => reject(fr.error)
    fr.readAsDataURL(file)
  })
}

/** 计算文件 SHA-256（用于上传模型去重）
 * 注意：非安全上下文（http + 局域网 IP）下 crypto.subtle 不可用，
 * 由 sha256HexOfBlob 内部降级为纯 JS 实现，避免 "reading 'digest'" 报错 */
export function hashFile(file: Blob, onProgress?: (percent: number) => void): Promise<string> {
  return sha256HexOfBlob(file, onProgress)
}

/** 把 dataURL 转成 WebP Blob（封面/缩略图统一存储格式） */
export async function dataUrlToWebpBlob(dataUrl: string, quality = 0.82): Promise<Blob> {
  const source = await (await fetch(dataUrl)).blob()
  const bitmap = await createImageBitmap(source)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建画布上下文')
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close?.()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
  if (!blob) throw new Error('WebP 转换失败')
  return blob
}

/** 字节数格式化，兼容未引入 formatBytes 的场景 */
export function humanSize(bytes: number): string {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`
}
