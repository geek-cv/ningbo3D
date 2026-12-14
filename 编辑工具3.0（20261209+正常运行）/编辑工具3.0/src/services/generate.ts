/**
 * 批量生成服务
 * ------------------------------------------------------------
 * 数据驱动：Excel / JSON 配置 -> 批量实例化模型库中的模型
 * 扩展点：后续接入后端时，把 parseCabinetExcel / buildXxx 的数据来源换成接口返回即可，
 * 生成逻辑（排布算法）保持不变。
 */
import type { CabinetGenerateConfig, ModelItem, StateSelection, Vec3 } from '@/types'
import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'

export interface CabinetRow {
  name: string
  type: string
  boards: string
}

export interface BoardSpecItem {
  type: string
  count: number
}

export function findModelByRef(ref: { modelId?: string; modelName?: string; name?: string }): ModelItem | null {
  const store = useModelStore()
  if (ref.modelId) {
    const byId = store.getModel(ref.modelId)
    if (byId) return byId
  }
  const name = ref.modelName || ref.name
  if (!name) return null
  return store.models.find((m) => m.name === name) || null
}

export function parseBoardSpec(spec: string): BoardSpecItem[] {
  if (!spec) return []
  return spec
    .split(/[,，;；\s]+/)
    .filter(Boolean)
    .map((token) => {
      const m = /^(.*?)(?:[×x*](\d+))?$/.exec(token.trim())
      return { type: (m?.[1] || token).trim(), count: Number(m?.[2] || 1) }
    })
    .filter((b) => b.type)
}

/** 生成信号设备室：机柜按行列排布，板卡自机柜顶部向下堆叠 */
export function buildCabinetScene(params: {
  rows: CabinetRow[]
  cabinetModelId: string
  boardTypes: { typeName: string; modelId: string }[]
  cfg: CabinetGenerateConfig
}): { cabinets: number; boards: number } {
  const editor = useEditorStore()
  const modelStore = useModelStore()
  const cabinetModel = modelStore.getModel(params.cabinetModelId)
  if (!cabinetModel) throw new Error('未选择机柜模型')
  const capacity = Math.max(1, params.cfg.cabinetCapacityPerRow || 5)
  const step = params.cfg.cabinetStep || { x: 0.8, z: 2 }
  const first = params.cfg.firstCabinetPos || { x: 0, y: 0, z: 0 }
  const cabinetHeight = cabinetModel.boundingBox.size[1] || 2.3

  let cabinetCount = 0
  let boardCount = 0
  params.rows.forEach((row, index) => {
    const col = index % capacity
    const line = Math.floor(index / capacity)
    const position: Vec3 = [first.x + col * step.x, first.y, first.z + line * step.z]
    const cabinet = editor.addInstance(params.cabinetModelId, position)
    if (!cabinet) return
    cabinet.name = row.name || `机柜_${index + 1}`
    cabinet.code = row.type || ''
    cabinetCount++

    // 板卡：从机柜顶部往下排
    let cursorY = cabinetHeight - 0.12
    const items: any[] = []
    parseBoardSpec(row.boards).forEach((spec) => {
      const type = params.boardTypes.find((b) => b.typeName === spec.type)
      const boardModel = type ? modelStore.getModel(type.modelId) : null
      const fallback = modelStore.models.find((m) => m.name === `BanKa_${spec.type}` || m.name.endsWith(spec.type))
      const finalModel = boardModel || fallback
      if (!finalModel) return
      const boardHeight = finalModel.boundingBox.size[1] || 0.04
      for (let i = 0; i < spec.count; i++) {
        cursorY -= boardHeight
        if (cursorY < 0.06) return
        items.push({
          modelId: finalModel.id,
          position: [0.071, cursorY, -0.07] as Vec3,
          scale: [1, 1.1, 1] as Vec3,
          name: `${spec.type}_${i + 1}`,
          parentId: cabinet.id
        })
        boardCount++
        cursorY -= boardHeight * 0.08
      }
    })
    if (items.length) editor.addInstances(items)
  })
  return { cabinets: cabinetCount, boards: boardCount }
}

export interface DeviceSpec {
  modelId?: string
  modelName?: string
  position?: Vec3
  rotation?: [number, number, number]
  scale?: Vec3
  name?: string
  state?: Record<string, string>
}

export interface StationConfig {
  name?: string
  station: DeviceSpec
  devices?: DeviceSpec[]
}

function stateSelections(spec: DeviceSpec): StateSelection[] | undefined {
  if (!spec.state) return undefined
  return Object.entries(spec.state).map(([aspectName, stateValue]) => ({ aspectName, stateValue }))
}

export function buildStationScene(config: StationConfig): { main: string; devices: number } {
  const editor = useEditorStore()
  const stationModel = findModelByRef(config.station)
  if (!stationModel) throw new Error(`车站主模型不存在：${config.station.modelName || config.station.modelId}`)
  const station = editor.addInstance(stationModel.id, config.station.position || [0, 0, 0])
  if (!station) throw new Error('车站主模型创建失败')
  if (config.station.name) station.name = config.station.name
  station.code = config.name || ''
  if (config.station.rotation) station.rotation = [...config.station.rotation, 'XYZ'] as any
  if (config.station.scale) station.scale = config.station.scale

  const items: any[] = []
  for (const d of config.devices || []) {
    const model = findModelByRef(d)
    if (!model) continue
    items.push({
      modelId: model.id,
      position: d.position || [0, 0, 0],
      rotation: d.rotation ? [...d.rotation, 'XYZ'] : undefined,
      scale: d.scale,
      name: d.name || model.name,
      stateSettings: stateSelections(d),
      parentId: station.id
    })
  }
  if (items.length) editor.addInstances(items)
  return { main: station.name, devices: items.length }
}

export interface TrackConfig {
  name?: string
  start?: Vec3
  axis?: 'x' | 'z'
  segments?: {
    name?: string
    modelName5M?: string
    modelName20M?: string
    modelId5M?: string
    modelId20M?: string
    count20M?: number
    count5M?: number
    offsetY?: number
  }[]
  stretchables?: { modelName?: string; modelId?: string; length: number; position?: Vec3; axis?: 'x' | 'z' }[]
  station?: DeviceSpec
  devices?: DeviceSpec[]
}

export function buildTrackScene(config: TrackConfig): { segments: number; devices: number } {
  const editor = useEditorStore()
  const axis = config.axis || 'z'
  const axisIndex = axis === 'x' ? 0 : 2
  const cursor = (config.start || [0, 0, 0]).slice() as Vec3
  let segmentCount = 0

  for (const seg of config.segments || []) {
    const model20 = findModelByRef({ modelId: seg.modelId20M, modelName: seg.modelName20M })
    const model5 = findModelByRef({ modelId: seg.modelId5M, modelName: seg.modelName5M })
    const offsetY = seg.offsetY || 0
    const place = (model: ModelItem | null, length: number, tag: string) => {
      if (!model) return
      const pos: Vec3 = [cursor[0], (config.start?.[1] || 0) + offsetY, cursor[2]]
      pos[axisIndex] = cursor[axisIndex] + length / 2
      editor.addInstance(model.id, pos)
      segmentCount++
      cursor[axisIndex] += length
      void tag
    }
    for (let i = 0; i < (seg.count20M || 0); i++) place(model20, 20, '20M')
    for (let i = 0; i < (seg.count5M || 0); i++) place(model5, 5, '5M')
  }

  let deviceCount = 0
  let stationId: string | undefined
  if (config.station) {
    const stationModel = findModelByRef(config.station)
    if (stationModel) {
      const station = editor.addInstance(stationModel.id, config.station.position || [0, 0, 0])
      if (station) {
        stationId = station.id
        if (config.station.name) station.name = config.station.name
      }
    }
  }

  // 可拉伸管道：按长度缩放
  for (const s of config.stretchables || []) {
    const model = findModelByRef(s)
    if (!model) continue
    const axis2 = s.axis || axis
    const scale: Vec3 = [1, 1, 1]
    scale[axis2 === 'x' ? 0 : 2] = s.length / (model.boundingBox.size[axis2 === 'x' ? 0 : 2] || s.length)
    const inst = editor.addInstance(model.id, s.position || [0, 0, 0])
    if (inst) {
      inst.scale = scale
      editor.commitTransform(inst.id)
    }
  }

  const items: any[] = []
  for (const d of config.devices || []) {
    const model = findModelByRef(d)
    if (!model) continue
    items.push({
      modelId: model.id,
      position: d.position || [0, 0, 0],
      rotation: d.rotation ? [...d.rotation, 'XYZ'] : undefined,
      scale: d.scale,
      name: d.name || model.name,
      stateSettings: stateSelections(d),
      parentId: stationId
    })
  }
  if (items.length) editor.addInstances(items)
  deviceCount = items.length
  return { segments: segmentCount, devices: deviceCount }
}
