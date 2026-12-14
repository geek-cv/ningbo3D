import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { CameraPoint, ModelItem, SceneData, SceneObjectInstance, StateSelection, TransformMode, Vec3 } from '@/types'
import { clone, findNode, genId, genUuid, removeNode, walkTree } from '@/utils/common'
import { getSceneManager } from '@/three/sceneManagerRef'
import { useModelStore } from './modelStore'

function createInstance(model: ModelItem, position: Vec3): SceneObjectInstance {
  const defaultStateSettings: StateSelection[] = (model.stateAspects || []).map((a) => ({
    aspectName: a.aspectName,
    stateValue: a.stateValues?.[0]?.name || ''
  }))
  return {
    id: genId(),
    modelId: model.id,
    name: model.name,
    code: '',
    position: [...position] as Vec3,
    rotation: [0, 0, 0, 'XYZ'],
    scale: [1, 1, 1],
    defaultStateSettings,
    visible: true,
    locked: false,
    labelText: '',
    customJson: '',
    children: []
  }
}

export const useEditorStore = defineStore('editor', () => {
  const instances = ref<SceneObjectInstance[]>([])
  const cameras = ref<CameraPoint[]>([])
  const selectedIds = ref<string[]>([])
  const transformMode = ref<TransformMode>('translate')
  const structureVersion = ref(0)
  const sceneBounds = ref<SceneData['boundingBox']>(undefined)
  const currentSceneId = ref('')
  const currentSceneName = ref('未命名场景')
  const dirty = ref(false)
  /** 是否正在应用历史快照，避免再记录历史 */
  let historyLocked = false

  /* ---------------- 撤销 / 重做 ---------------- */
  const history = ref<string[]>([])
  const historyIndex = ref(-1)
  const MAX_HISTORY = 50
  let lastHistoryAt = 0
  const canUndo = computed(() => historyIndex.value > 0)
  const canRedo = computed(() => historyIndex.value >= 0 && historyIndex.value < history.value.length - 1)

  function snapshot() {
    return JSON.stringify({ instances: instances.value, cameras: cameras.value, boundingBox: sceneBounds.value })
  }

  /** 记录改动后的状态（与前面的 pre 快照组成完整可重做链） */
  function commitHistory() {
    if (historyLocked) return
    const snap = snapshot()
    if (history.value[historyIndex.value] === snap) return
    history.value = history.value.slice(0, historyIndex.value + 1)
    history.value.push(snap)
    if (history.value.length > MAX_HISTORY) history.value.shift()
    historyIndex.value = history.value.length - 1
  }

  function resetHistory() {
    history.value = []
    historyIndex.value = -1
  }

  /** 在改动前记录当前状态；debounce 用于数值输入/拖拽等高频操作 */
  function pushHistory(debounce = false) {
    if (historyLocked) return
    const now = Date.now()
    if (debounce && now - lastHistoryAt < 350 && historyIndex.value >= 0) return
    lastHistoryAt = now
    const snap = snapshot()
    if (history.value[historyIndex.value] === snap) return
    history.value = history.value.slice(0, historyIndex.value + 1)
    history.value.push(snap)
    if (history.value.length > MAX_HISTORY) history.value.shift()
    historyIndex.value = history.value.length - 1
  }

  function applySnapshot(snap: string) {
    try {
      const data = JSON.parse(snap)
      historyLocked = true
      instances.value = data.instances || []
      cameras.value = data.cameras || []
      sceneBounds.value = data.boundingBox
      selectedIds.value = []
      dirty.value = true
      touchStructure()
      getSceneManager()?.updateBounds()
    } finally {
      historyLocked = false
    }
  }

  function undo() {
    if (!canUndo.value) return false
    historyIndex.value--
    applySnapshot(history.value[historyIndex.value])
    return true
  }

  function redo() {
    if (!canRedo.value) return false
    historyIndex.value++
    applySnapshot(history.value[historyIndex.value])
    return true
  }

  /** Ctrl+S 由全局快捷键触发，工具条监听该计数打开保存弹窗 */
  const saveRequest = ref(0)
  function requestSave() {
    saveRequest.value++
  }

  /* ---------------- 复制 / 粘贴 ---------------- */
  const clipboard = ref<SceneObjectInstance[]>([])
  function copySelection() {
    clipboard.value = clone(selectedNodes.value)
    return clipboard.value.length
  }

  function pasteClipboard() {
    if (!clipboard.value.length) return []
    pushHistory()
    const existing = new Set<string>()
    walkTree(instances.value, (n) => existing.add(n.id))
    const newIds: string[] = []
    for (const raw of clipboard.value) {
      const copy = clone(raw)
      const regen = (n: SceneObjectInstance) => {
        n.id = genId(existing)
        existing.add(n.id)
        n.children ||= []
        n.children.forEach(regen)
      }
      regen(copy)
      copy.position = [copy.position[0] + 0.35, copy.position[1], copy.position[2] + 0.35]
      instances.value.push(copy)
      newIds.push(copy.id)
    }
    selectedIds.value = newIds
    touchStructure()
    return newIds
  }

  const selectedNodes = computed(() => {
    const map = new Map<string, SceneObjectInstance>()
    walkTree(instances.value, (n) => map.set(n.id, n))
    return selectedIds.value.map((id) => map.get(id)).filter(Boolean) as SceneObjectInstance[]
  })

  const selectedNode = computed(() => (selectedNodes.value.length === 1 ? selectedNodes.value[0] : null))

  const instanceCount = computed(() => {
    let count = 0
    walkTree(instances.value, () => count++)
    return count
  })

  function touchStructure(markAsDirty = true) {
    structureVersion.value++
    if (markAsDirty) dirty.value = true
    commitHistory()
  }

  function markDirty() {
    dirty.value = true
    commitHistory()
  }

  /** 生成实例并加入场景（parentId 为空则加到根） */
  function addInstance(modelId: string, position: Vec3 = [0, 0, 0], parentId?: string): SceneObjectInstance | null {
    const model = useModelStore().getModel(modelId)
    if (!model) return null
    pushHistory()
    const inst = createInstance(model, position)
    if (parentId) {
      const parent = findNode(instances.value, parentId)
      if (parent) parent.children.push(inst)
      else instances.value.push(inst)
    } else {
      instances.value.push(inst)
    }
    touchStructure()
    return inst
  }

  /** 批量加入场景（批量生成用），一次性递增版本，避免逐条重建 */
  function addInstances(items: { modelId: string; position: Vec3; name?: string; rotation?: [number, number, number, string]; scale?: Vec3; stateSettings?: StateSelection[]; code?: string; parentId?: string }[]) {
    const ms = useModelStore()
    const created: SceneObjectInstance[] = []
    pushHistory()
    for (const item of items) {
      const model = ms.getModel(item.modelId)
      if (!model) continue
      const inst = createInstance(model, item.position)
      if (item.name) inst.name = item.name
      if (item.code) inst.code = item.code
      if (item.rotation) inst.rotation = item.rotation as SceneObjectInstance['rotation']
      if (item.scale) inst.scale = item.scale
      if (item.stateSettings) inst.defaultStateSettings = item.stateSettings
      if (item.parentId) {
        const p = findNode(instances.value, item.parentId)
        ;(p ? p.children : instances.value).push(inst)
      } else instances.value.push(inst)
      created.push(inst)
    }
    if (created.length) touchStructure()
    return created
  }

  function removeInstances(ids: string[]) {
    if (!ids.length) return
    pushHistory()
    ids.forEach((id) => removeNode(instances.value, id))
    selectedIds.value = selectedIds.value.filter((sid) => {
      const map = new Map<string, boolean>()
      walkTree(instances.value, (n) => map.set(n.id, true))
      return map.has(sid)
    })
    touchStructure()
  }

  /** 复制实例（含子树），返回新实例 id 列表 */
  function duplicateInstances(ids: string[], offset: Vec3 = [0.3, 0, 0.3]) {
    const newIds: string[] = []
    pushHistory()
    const existing = new Set<string>()
    walkTree(instances.value, (n) => existing.add(n.id))
    for (const id of ids) {
      const node = findNode(instances.value, id)
      if (!node) continue
      const copy = clone(node)
      const regen = (n: SceneObjectInstance) => {
        n.id = genId(existing)
        existing.add(n.id)
        n.children.forEach(regen)
      }
      regen(copy)
      copy.position = [copy.position[0] + offset[0], copy.position[1] + offset[1], copy.position[2] + offset[2]]
      newIds.push(copy.id)
      const parent = findParentNode(instances.value, id)
      ;(parent ? parent.children : instances.value).push(copy)
    }
    if (newIds.length) touchStructure()
    return newIds
  }

  /** 重复阵列：沿指定轴以固定步长批量复制 */
  function arrayInstances(params: { ids: string[]; axis: 'x' | 'y' | 'z'; step: number; count: number }) {
    const { ids, axis, step, count } = params
    const newIds: string[] = []
    pushHistory()
    const existing = new Set<string>()
    walkTree(instances.value, (n) => existing.add(n.id))
    const axisIndex = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
    for (const id of ids) {
      const node = findNode(instances.value, id)
      if (!node) continue
      for (let i = 1; i <= count; i++) {
        const copy = clone(node)
        const regen = (n: SceneObjectInstance) => {
          n.id = genId(existing)
          existing.add(n.id)
          n.children.forEach(regen)
        }
        regen(copy)
        copy.position[axisIndex] = node.position[axisIndex] + step * i
        newIds.push(copy.id)
        const parent = findParentNode(instances.value, id)
        ;(parent ? parent.children : instances.value).push(copy)
      }
    }
    if (newIds.length) touchStructure()
    return newIds
  }

  /** 查找父节点：undefined=未找到，null=根级 */
  function findParentNode(nodes: SceneObjectInstance[], id: string, parent: SceneObjectInstance | null = null): SceneObjectInstance | null | undefined {
    for (const n of nodes) {
      if (n.id === id) return parent
      if (n.children?.length) {
        const r = findParentNode(n.children, id, n)
        if (r !== undefined) return r
      }
    }
    return undefined
  }

  /** 打组：把选中对象放入一个 Group 实例（保持局部坐标不跳变） */
  function groupInstances(ids: string[]) {
    if (ids.length < 2) return null
    pushHistory()
    const nodes = ids.map((id) => findNode(instances.value, id)).filter(Boolean) as SceneObjectInstance[]
    if (!nodes.length) return null
    const group: SceneObjectInstance = {
      id: genId(),
      modelId: '',
      name: '组',
      code: '',
      position: [0, 0, 0],
      rotation: [0, 0, 0, 'XYZ'],
      scale: [1, 1, 1],
      defaultStateSettings: [],
      visible: true,
      children: [],
      labelText: '',
      customJson: ''
    }
    // 以第一个节点的父级作为组的父级（同一层级打组）
    const firstId = nodes[0].id
    const parent = findParentNode(instances.value, firstId)
    nodes.forEach((n) => removeNode(instances.value, n.id))
    group.children = nodes
    ;(parent ? parent.children : instances.value).push(group)
    selectedIds.value = [group.id]
    touchStructure()
    return group
  }

  /** 解组：子对象回到组的父级，并叠加组的位移 */
  function ungroup(id: string) {
    const group = findNode(instances.value, id)
    if (!group || !group.children?.length) return
    pushHistory()
    const parent = findParentNode(instances.value, id)
    const siblings = parent ? parent.children : instances.value
    const children = group.children.map((c) => {
      c.position = [c.position[0] + group.position[0], c.position[1] + group.position[1], c.position[2] + group.position[2]]
      return c
    })
    removeNode(instances.value, id)
    siblings.push(...children)
    selectedIds.value = children.map((c) => c.id)
    touchStructure()
  }

  /** 世界大纲拖拽改父子关系（保留位置近似不变） */
  function moveInstance(id: string, newParentId: string | null, index?: number) {
    const node = findNode(instances.value, id)
    if (!node) return
    if (newParentId === id) return
    // 禁止把节点移动到自己的子孙下
    let invalid = false
    walkTree(node.children || [], (c) => {
      if (c.id === newParentId) invalid = true
    })
    if (invalid) return
    pushHistory()
    const oldParent = findParentNode(instances.value, id)
    const oldWorld = accumulatePosition(instances.value, id) || ([0, 0, 0] as Vec3)
    removeNode(instances.value, id)
    const target = newParentId ? findNode(instances.value, newParentId) : null
    const targetWorld = (newParentId ? accumulatePosition(instances.value, newParentId) : [0, 0, 0]) || ([0, 0, 0] as Vec3)
    node.position = [node.position[0] + oldWorld[0] - targetWorld[0], node.position[1] + oldWorld[1] - targetWorld[1], node.position[2] + oldWorld[2] - targetWorld[2]]
    if (target) {
      if (typeof index === 'number' && index >= 0) target.children.splice(index, 0, node)
      else target.children.push(node)
    } else {
      if (typeof index === 'number' && index >= 0) instances.value.splice(index, 0, node)
      else instances.value.push(node)
    }
    void oldParent
    touchStructure()
  }

  /** 累积祖先位移（不处理旋转，用于层级拖拽保持大致位置）；未找到返回 undefined */
  function accumulatePosition(nodes: SceneObjectInstance[], id: string, base: Vec3 = [0, 0, 0]): Vec3 | undefined {
    for (const n of nodes) {
      const next: Vec3 = [base[0] + n.position[0], base[1] + n.position[1], base[2] + n.position[2]]
      if (n.id === id) return next
      if (n.children?.length) {
        const found = accumulatePosition(n.children, id, next)
        if (found) return found
      }
    }
    return undefined
  }

  /** 更新实例字段（属性面板） */
  function updateInstance(id: string, patch: Partial<SceneObjectInstance>) {
    const node = findNode(instances.value, id)
    if (!node) return
    pushHistory(true)
    Object.assign(node, patch)
    markDirty()
  }

  /** 视口拖拽 Gizmo 后同步数据（不触发重建） */
  function syncTransformFromViewport(id: string, position: Vec3, rotation: [number, number, number, string], scale: Vec3) {
    const node = findNode(instances.value, id)
    if (!node) return
    pushHistory(true)
    node.position = [...position] as Vec3
    node.rotation = [...rotation] as SceneObjectInstance['rotation']
    node.scale = [...scale] as Vec3
    markDirty()
  }

  /** 属性面板修改变换后，回写到三维视口 */
  function commitTransform(id: string) {
    const node = findNode(instances.value, id)
    if (node) getSceneManager()?.applyInstanceTransform(node)
    markDirty()
  }

  function setVisible(id: string, visible: boolean) {
    const node = findNode(instances.value, id)
    if (!node) return
    pushHistory()
    node.visible = visible
    getSceneManager()?.applyVisibility(id, visible)
    markDirty()
  }

  function setLocked(id: string, locked: boolean) {
    const node = findNode(instances.value, id)
    if (!node) return
    pushHistory()
    node.locked = locked
    getSceneManager()?.applyLock(id, locked)
    markDirty()
  }

  /** 切换实例默认状态（读取模型库配置） */
  function setInstanceState(id: string, aspectName: string, stateValue: string) {
    const node = findNode(instances.value, id)
    if (!node) return
    pushHistory()
    const setting = node.defaultStateSettings.find((s) => s.aspectName === aspectName)
    if (setting) setting.stateValue = stateValue
    else node.defaultStateSettings.push({ aspectName, stateValue })
    getSceneManager()?.applyInstanceState(node)
    markDirty()
  }

  function setSelection(ids: string[]) {
    selectedIds.value = [...new Set(ids)]
  }

  /** 模型库状态配置变更后，刷新所有引用该模型的实例表现 */
  function refreshInstancesByModel(modelId: string) {
    const manager = getSceneManager()
    if (!manager) return
    walkTree(instances.value, (n) => {
      if (n.modelId === modelId) manager.applyInstanceState(n)
    })
  }

  function toggleSelection(id: string, additive = true) {
    if (!additive) {
      selectedIds.value = [id]
      return
    }
    if (selectedIds.value.includes(id)) selectedIds.value = selectedIds.value.filter((s) => s !== id)
    else selectedIds.value.push(id)
  }

  function clearSelection() {
    selectedIds.value = []
  }

  /* ---------------- 相机点位 ---------------- */
  function addCameraPoint(name: string, position: Vec3, target: Vec3) {
    pushHistory()
    const point: CameraPoint = { id: genUuid(), name: name || `点位 ${cameras.value.length + 1}`, position, target }
    cameras.value.push(point)
    markDirty()
    return point
  }

  function updateCameraPoint(id: string, patch: Partial<CameraPoint>) {
    pushHistory(true)
    const p = cameras.value.find((c) => c.id === id)
    if (!p) return
    Object.assign(p, patch)
    markDirty()
  }

  function removeCameraPoint(id: string) {
    pushHistory()
    cameras.value = cameras.value.filter((c) => c.id !== id)
    markDirty()
  }

  /* ---------------- 场景 ---------------- */
  function serialize(): SceneData {
    return {
      version: 1,
      boundingBox: sceneBounds.value,
      cameras: clone(cameras.value),
      models: clone(instances.value)
    }
  }

  /** 场景文件中可能没有 id（参考项目导出的 JSON 即不带 id），载入时统一补齐 */
  function normalizeLoadedNode(raw: any, existing: Set<string>): SceneObjectInstance {
    const id = typeof raw.id === 'string' && raw.id && !existing.has(raw.id) ? raw.id : genId(existing)
    existing.add(id)
    const model = raw.modelId ? useModelStore().getModel(raw.modelId) : undefined
    const settings: StateSelection[] =
      Array.isArray(raw.defaultStateSettings) && raw.defaultStateSettings.length
        ? raw.defaultStateSettings
        : (model?.stateAspects || []).map((a) => ({ aspectName: a.aspectName, stateValue: a.stateValues?.[0]?.name || '' }))
    return {
      id,
      modelId: raw.modelId || '',
      name: raw.name || model?.name || '未命名对象',
      code: raw.code || '',
      position: (raw.position || [0, 0, 0]).slice(0, 3) as Vec3,
      rotation: (raw.rotation || [0, 0, 0, 'XYZ']) as SceneObjectInstance['rotation'],
      scale: (raw.scale || [1, 1, 1]).slice(0, 3) as Vec3,
      defaultStateSettings: settings,
      visible: raw.visible !== false,
      locked: Boolean(raw.locked),
      labelText: raw.labelText || '',
      customJson: raw.customJson || '',
      children: Array.isArray(raw.children) ? raw.children.map((c: any) => normalizeLoadedNode(c, existing)) : []
    }
  }

  function loadScene(data: SceneData, meta?: { id?: string; name?: string }) {
    const existing = new Set<string>()
    instances.value = clone(data.models || []).map((m: any) => normalizeLoadedNode(m, existing))
    cameras.value = clone(data.cameras || []).map((c) => ({ ...c, id: c.id || genUuid() }))
    sceneBounds.value = data.boundingBox
    selectedIds.value = []
    currentSceneId.value = meta?.id || ''
    currentSceneName.value = meta?.name || '未命名场景'
    dirty.value = false
    resetHistory()
    touchStructure(false)
  }

  function newScene() {
    instances.value = []
    cameras.value = []
    sceneBounds.value = undefined
    selectedIds.value = []
    currentSceneId.value = ''
    currentSceneName.value = '未命名场景'
    dirty.value = false
    resetHistory()
    touchStructure(false)
  }

  function setBoundingBox(b: SceneData['boundingBox']) {
    sceneBounds.value = b
  }

  function setSceneMeta(id: string, name: string) {
    currentSceneId.value = id
    currentSceneName.value = name
  }

  function markSaved(id: string, name: string) {
    currentSceneId.value = id
    currentSceneName.value = name
    dirty.value = false
  }

  return {
    instances,
    cameras,
    selectedIds,
    selectedNodes,
    selectedNode,
    transformMode,
    structureVersion,
    sceneBounds,
    currentSceneId,
    currentSceneName,
    dirty,
    instanceCount,
    canUndo,
    canRedo,
    undo,
    redo,
    pushHistory,
    saveRequest,
    requestSave,
    clipboard,
    copySelection,
    pasteClipboard,
    addInstance,
    addInstances,
    removeInstances,
    duplicateInstances,
    arrayInstances,
    groupInstances,
    ungroup,
    moveInstance,
    updateInstance,
    syncTransformFromViewport,
    commitTransform,
    setVisible,
    setLocked,
    setInstanceState,
    refreshInstancesByModel,
    setSelection,
    toggleSelection,
    clearSelection,
    addCameraPoint,
    updateCameraPoint,
    removeCameraPoint,
    serialize,
    loadScene,
    newScene,
    setBoundingBox,
    setSceneMeta,
    markSaved
  }
})
