import type { WebMCP } from '@mcp-b/webmcp-polyfill'
import type { SceneObjectInstance, Vec3 } from '@/types'
import { findNode, walkTree } from '@/utils/common'
import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'
import { useProjectStore } from '@/stores/projectStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import type { WebMCPResult } from '../result'

/* ------------------------------ 公共索引 ------------------------------ */

interface IndexedNode {
  node: SceneObjectInstance
  pathNames: string[]
  pathIds: string[]
  depth: number
  parentId: string
  modelName: string
}

function indexTree(nodes: SceneObjectInstance[], parentNames: string[] = [], parentIds: string[] = [], depth = 0, parentId = ''): IndexedNode[] {
  const result: IndexedNode[] = []
  for (const node of nodes) {
    const pathNames = [...parentNames, node.name || '未命名对象']
    const pathIds = [...parentIds, node.id]
    result.push({
      node,
      pathNames,
      pathIds,
      depth,
      parentId,
      modelName: useModelStore().getModel(node.modelId)?.name || ''
    })
    if (node.children?.length) {
      result.push(...indexTree(node.children, pathNames, pathIds, depth + 1, node.id))
    }
  }
  return result
}

function pathText(names: string[]): string {
  return names.join(' / ')
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function roundVec(v: Vec3): Vec3 {
  return [round3(v[0]), round3(v[1]), round3(v[2])]
}

/** 近似世界坐标：累加祖先位移，不处理祖先旋转（旋转父节点时以 Three.js 实际呈现为准） */
function approximateWorldPosition(nodes: SceneObjectInstance[], id: string, base: Vec3 = [0, 0, 0]): Vec3 | undefined {
  for (const node of nodes) {
    const next: Vec3 = [base[0] + node.position[0], base[1] + node.position[1], base[2] + node.position[2]]
    if (node.id === id) return next
    if (node.children?.length) {
      const found = approximateWorldPosition(node.children, id, next)
      if (found) return found
    }
  }
  return undefined
}

function subtreeCount(node: SceneObjectInstance): number {
  let count = 0
  walkTree([node], () => count++)
  return count
}

function serializeState(node: SceneObjectInstance) {
  return (node.defaultStateSettings || []).map((s) => ({ aspectName: s.aspectName, stateValue: s.stateValue }))
}

/* ------------------------------ 工具实现 ------------------------------ */

function getSummary(): WebMCPResult<any> {
  const editor = useEditorStore()
  const project = useProjectStore()
  const workspace = useWorkspaceStore()
  const scene = useSceneStore()

  return {
    ok: true,
    data: {
      project: {
        id: project.currentId,
        name: project.current?.name || ''
      },
      scene: {
        id: editor.currentSceneId,
        name: editor.currentSceneName,
        loadedRecordId: scene.loadedSceneId,
        isNewScene: !editor.currentSceneId
      },
      counts: {
        instances: editor.instanceCount,
        rootNodes: editor.instances.length,
        selected: editor.selectedIds.length,
        cameras: editor.cameras.length,
        models: useModelStore().models.length,
        dirty: editor.dirty
      },
      history: {
        canUndo: editor.canUndo,
        canRedo: editor.canRedo
      },
      boundingBox: editor.sceneBounds
        ? {
            center: roundVec(editor.sceneBounds.center),
            size: roundVec(editor.sceneBounds.size)
          }
        : null,
      workspace: {
        supported: workspace.supported,
        mode: workspace.mode,
        connected: workspace.connected,
        status: workspace.status,
        root: workspace.root,
        projectFolder: workspace.folder
      }
    }
  }
}

function findObjects(input: Record<string, unknown>): WebMCPResult<any> {
  const editor = useEditorStore()
  const query = String(input.query ?? '').trim().toLowerCase()
  const modelId = String(input.modelId ?? '').trim()
  const stateAspect = String(input.stateAspect ?? '').trim()
  const stateValue = String(input.stateValue ?? '').trim()
  const hasVisible = typeof input.visible === 'boolean'
  const hasLocked = typeof input.locked === 'boolean'
  const maxResults = Math.min(100, Math.max(1, Number(input.maxResults) || 50))

  const all = indexTree(editor.instances)
  const matched = all.filter((item) => {
    const { node } = item
    if (modelId && node.modelId !== modelId) return false
    if (hasVisible && node.visible !== input.visible) return false
    if (hasLocked && Boolean(node.locked) !== input.locked) return false
    if (stateAspect || stateValue) {
      const states = node.defaultStateSettings || []
      const hit = states.some(
        (s) => (!stateAspect || s.aspectName === stateAspect) && (!stateValue || s.stateValue === stateValue)
      )
      if (!hit) return false
    }
    if (!query) return true
    const haystack = [
      node.name,
      node.code,
      node.labelText,
      node.modelId,
      item.modelName,
      ...(node.defaultStateSettings || []).flatMap((s) => [s.aspectName, s.stateValue])
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(query)
  })

  const items = matched.slice(0, maxResults).map((item) => ({
    id: item.node.id,
    name: item.node.name,
    path: pathText(item.pathNames),
    pathIds: item.pathIds,
    parentId: item.parentId,
    depth: item.depth,
    modelId: item.node.modelId,
    modelName: item.modelName,
    position: roundVec(item.node.position),
    rotation: item.node.rotation,
    scale: roundVec(item.node.scale),
    visible: item.node.visible,
    locked: Boolean(item.node.locked),
    labelText: item.node.labelText || '',
    states: serializeState(item.node),
    childCount: item.node.children?.length || 0
  }))

  return {
    ok: true,
    data: {
      totalMatched: matched.length,
      returned: items.length,
      truncated: matched.length > items.length,
      maxResults,
      items
    },
    warnings: matched.length > items.length ? [`共匹配 ${matched.length} 个对象，仅返回前 ${items.length} 个；可增加查询条件缩小范围`] : undefined
  }
}

function getObject(input: Record<string, unknown>): WebMCPResult<any> {
  const editor = useEditorStore()
  const id = String(input.id ?? '').trim()
  const name = String(input.name ?? '').trim()
  if (!id && !name) {
    return { ok: false, error: { code: 'INVALID_INPUT', message: '需要提供 id 或 name 之一' } }
  }

  const all = indexTree(editor.instances)
  let item: IndexedNode | undefined
  if (id) {
    item = all.find((entry) => entry.node.id === id)
    if (!item) {
      return { ok: false, error: { code: 'NOT_FOUND', message: `未找到 id 为 ${id} 的对象` } }
    }
  } else {
    const lowered = name.toLowerCase()
    const matches = all.filter((entry) => entry.node.name.toLowerCase() === lowered)
    if (!matches.length) {
      return { ok: false, error: { code: 'NOT_FOUND', message: `未找到名称为「${name}」的对象` } }
    }
    if (matches.length > 1) {
      return {
        ok: false,
        error: { code: 'AMBIGUOUS_NAME', message: `名称「${name}」匹配到 ${matches.length} 个对象，请改用 id` },
        data: {
          candidates: matches.slice(0, 20).map((entry) => ({
            id: entry.node.id,
            path: pathText(entry.pathNames),
            modelId: entry.node.modelId
          }))
        }
      }
    }
    item = matches[0]
  }

  const node = item.node
  const model = useModelStore().getModel(node.modelId)
  const rawCustomJson = node.customJson || ''
  const customJsonTruncated = rawCustomJson.length > 2000
  const warnings: string[] = []
  if (customJsonTruncated) warnings.push('customJson 超过 2000 字符，已截断返回')
  if (node.rotation[0] || node.rotation[1] || node.rotation[2]) {
    warnings.push('approxWorldPosition 仅累加祖先位移，未计入父节点旋转')
  }

  return {
    ok: true,
    data: {
      id: node.id,
      name: node.name,
      code: node.code,
      path: pathText(item.pathNames),
      pathIds: item.pathIds,
      parentId: item.parentId,
      depth: item.depth,
      modelId: node.modelId,
      modelName: model?.name || item.modelName,
      position: roundVec(node.position),
      approxWorldPosition: roundVec(approximateWorldPosition(editor.instances, node.id) || node.position),
      rotation: node.rotation,
      scale: roundVec(node.scale),
      visible: node.visible,
      locked: Boolean(node.locked),
      labelText: node.labelText || '',
      states: serializeState(node),
      customJson: customJsonTruncated ? `${rawCustomJson.slice(0, 2000)}…` : rawCustomJson,
      customJsonLength: rawCustomJson.length,
      subtreeCount: subtreeCount(node),
      childCount: node.children?.length || 0,
      children: (node.children || []).map((child) => ({
        id: child.id,
        name: child.name,
        modelId: child.modelId,
        visible: child.visible,
        locked: Boolean(child.locked),
        childCount: child.children?.length || 0
      })),
      model: model
        ? {
            id: model.id,
            name: model.name,
            categories: model.categories,
            boundingBox: model.boundingBox,
            missing: Boolean(model.missing),
            hasAnimation: Boolean(model.hasAnimation),
            hasTexture: Boolean(model.hasTexture),
            stateAspects: (model.stateAspects || []).map((aspect) => ({
              aspectName: aspect.aspectName,
              stateValues: (aspect.stateValues || []).map((value) => value.name)
            }))
          }
        : null
    },
    warnings: warnings.length ? warnings : undefined
  }
}

function getWorkspaceStatus(): WebMCPResult<any> {
  const workspace = useWorkspaceStore()
  const project = useProjectStore()
  const labels: Record<string, string> = {
    ready: '已连接',
    permission: '需重新授权',
    idle: '未连接',
    unsupported: '浏览器不支持'
  }
  return {
    ok: true,
    data: {
      status: workspace.status,
      statusLabel: labels[workspace.status] || workspace.status,
      supported: workspace.supported,
      mode: workspace.mode,
      modeLabel: workspace.mode === 'virtual' ? '浏览器内数据仓库' : '本地磁盘目录',
      connected: workspace.connected,
      root: workspace.root,
      projectFolder: workspace.folder,
      project: {
        id: project.currentId,
        name: project.current?.name || '',
        workspaceFolder: project.current?.workspaceFolder || ''
      },
      canSave: workspace.status === 'ready' && workspace.connected
    }
  }
}

/* ------------------------------ 工具定义 ------------------------------ */

export function createSceneReadTools(): WebMCP.ModelContextTool[] {
  return [
    {
      name: 'scene.get_summary',
      title: '读取当前场景概览',
      description:
        '读取当前项目与场景的名称、实例数量、根节点数量、选中数量、模型数量、是否有未保存改动、包围盒、撤销状态和数据目录连接状态。只读，不修改任何数据。',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false
      },
      annotations: { readOnlyHint: true },
      execute: () => getSummary()
    },
    {
      name: 'scene.find_objects',
      title: '按条件查找场景对象',
      description:
        '在当前场景树中按名称、编码、标签、模型、状态值或显隐/锁定状态查找对象。返回 id、层级路径、模型、位置、旋转、缩放、状态和子节点数量。适合在大场景中定位设备，只读。',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            maxLength: 200,
            description: '模糊匹配对象名称、编码、标签、模型名/ID、状态方面或状态值'
          },
          modelId: { type: 'string', maxLength: 64, description: '精确匹配模型 ID，可选' },
          stateAspect: { type: 'string', maxLength: 64, description: '状态方面名称，如「开关」「灯色」，可选' },
          stateValue: { type: 'string', maxLength: 64, description: '状态值名称，如「开」「红」，可选' },
          visible: { type: 'boolean', description: '按可见性过滤，可选' },
          locked: { type: 'boolean', description: '按锁定状态过滤，可选' },
          maxResults: { type: 'integer', minimum: 1, maximum: 100, default: 50, description: '最多返回条数，默认 50' }
        },
        additionalProperties: false
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: (input) => findObjects(input)
    },
    {
      name: 'scene.get_object',
      title: '读取单个场景对象详情',
      description:
        '按对象 id 或精确名称读取完整详情：层级路径、局部坐标、近似世界坐标、旋转、缩放、可见/锁定、状态配置、标签、customJson、子对象列表，以及模型的分类、包围盒、动画/贴图、可配置状态维度。只读。',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', maxLength: 64, description: '对象 id，优先使用' },
          name: { type: 'string', maxLength: 200, description: '对象精确名称；重名时返回候选列表' }
        },
        additionalProperties: false
      },
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      execute: (input) => getObject(input)
    },
    {
      name: 'workspace.get_status',
      title: '读取数据目录连接状态',
      description:
        '读取本地数据目录是否已连接、是否需要重新授权、当前根目录与项目目录，以及当前项目信息。用于判断为什么不能保存或上传模型。只读。',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false
      },
      annotations: { readOnlyHint: true },
      execute: () => getWorkspaceStatus()
    }
  ]
}
