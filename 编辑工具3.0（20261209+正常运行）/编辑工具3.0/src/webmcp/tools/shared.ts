import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import type { SceneObjectInstance, Vec3 } from '@/types'
import type { WebMCPResult } from '../result'

export interface FlatNode {
  node: SceneObjectInstance
  pathNames: string[]
  pathIds: string[]
  depth: number
  parentId?: string
  modelName?: string
}

export function flattenTree(
  nodes: SceneObjectInstance[],
  parent?: { names: string[]; ids: string[]; id?: string; depth: number }
): FlatNode[] {
  const out: FlatNode[] = []
  const ms = useModelStore()
  for (const node of nodes) {
    const pathNames = [...(parent?.names || []), node.name || '(未命名)']
    const pathIds = [...(parent?.ids || []), node.id]
    out.push({
      node,
      pathNames,
      pathIds,
      depth: parent?.depth ?? 0,
      parentId: parent?.id,
      modelName: ms.getModel(node.modelId)?.name
    })
    if (node.children?.length) {
      out.push(
        ...flattenTree(node.children, {
          names: pathNames,
          ids: pathIds,
          id: node.id,
          depth: (parent?.depth ?? 0) + 1
        })
      )
    }
  }
  return out
}

export function currentNodes(): FlatNode[] {
  return flattenTree(useEditorStore().instances)
}

export function pathText(item: Pick<FlatNode, 'pathNames'>): string {
  return item.pathNames.join(' / ')
}

export function findFlatNodes(ref: { id?: string; name?: string }): FlatNode[] {
  const all = currentNodes()
  if (ref.id) {
    const byId = all.filter((item) => item.node.id === ref.id)
    if (byId.length) return byId
  }
  if (ref.name) {
    return all.filter((item) => item.node.name === ref.name)
  }
  return []
}

export function requireSingleNode(ref: { id?: string; name?: string }): { item?: FlatNode; error?: WebMCPResult<unknown> } {
  if (!ref.id && !ref.name) {
    return { error: fail('INVALID_INPUT', '必须提供对象 id 或精确 name') }
  }
  const matches = findFlatNodes(ref)
  if (!matches.length) {
    return { error: fail('OBJECT_NOT_FOUND', `未找到对象：${ref.id || ref.name}`) }
  }
  if (matches.length > 1) {
    return {
      error: fail(
        'AMBIGUOUS_NAME',
        `名称「${ref.name}」匹配到 ${matches.length} 个对象，请改用 id`,
        undefined,
        matches.slice(0, 10).map((m) => ({ id: m.node.id, path: pathText(m) }))
      )
    }
  }
  return { item: matches[0] }
}

export function ok<T>(data: T, warnings?: string[]): WebMCPResult<T> {
  return warnings?.length ? { ok: true, data, warnings } : { ok: true, data }
}

export function fail<T = never>(
  code: string,
  message: string,
  warnings?: string[],
  data?: T
): WebMCPResult<T> {
  return warnings?.length ? { ok: false, data, warnings, error: { code, message } } : { ok: false, data, error: { code, message } }
}

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

export function roundVec(v: Vec3): Vec3 {
  return [round3(v[0]), round3(v[1]), round3(v[2])]
}

/** 校验并规范化 [x,y,z]；越界直接返回 null，避免 Agent 传入不合理坐标 */
export function readVec3(value: unknown, label: string, limit = 1e6): Vec3 | null {
  if (!Array.isArray(value) || value.length < 3) return null
  const arr = value.slice(0, 3).map(Number)
  if (arr.some((n) => !Number.isFinite(n) || Math.abs(n) > limit)) {
    console.warn(`[webmcp] ${label} 不是合法三维向量`, value)
    return null
  }
  return [arr[0], arr[1], arr[2]]
}

export function getManagerOrNull() {
  return getSceneManager()
}

export function editorSummary() {
  const editor = useEditorStore()
  return {
    sceneId: editor.currentSceneId,
    sceneName: editor.currentSceneName,
    dirty: editor.dirty,
    selectedIds: [...editor.selectedIds],
    cameras: editor.cameras.map((c) => ({ id: c.id, name: c.name }))
  }
}
