/**
 * 三维场景编辑工具 · 核心类型定义
 * ------------------------------------------------------------
 * 概念关系：
 *   Project（项目）   ── 每个项目独立一套模型库 + 场景库 + 生成配置
 *   ModelItem（模型） ── 引用一个 GLB 文件 + 分类标签 + 多套状态配置
 *   SceneObjectInstance（场景实例） ── 只保存 modelId 与当前激活状态，不复制模型状态配置
 *   SceneData（场景） ── 实例树 + 相机点位，导出 JSON 与业务系统对接
 */

export type Vec3 = [number, number, number]
export type Vec4 = [number, number, number, number]
export type RotationOrder = 'XYZ' | 'YXZ' | 'ZXY' | 'ZYX' | 'YZX' | 'XZY'
/** 旋转：[x, y, z, 顺序]，单位角度（与参考项目场景 JSON 一致） */
export type ObjectRotation = [number, number, number, RotationOrder]
export type RGB = [number, number, number]
export type AffectingProperty = 'COLOR' | 'POSITION' | 'ROTATION' | 'VISIBLE' | 'TEXT'

/** 模型包围盒（用于预览缩放、阵列步长估算） */
export interface BoundingBox {
  position: Vec3
  size: Vec3
}

/** 文字标签设置（状态方面级） */
export interface TextStateSetting {
  pivotPosition?: Vec3
  fontSize?: number
  fontColor?: RGB
  fontWeight?: 'REGULAR' | 'BOLD'
  defaultContent?: string
  textAlign?: 'left' | 'center' | 'right'
  verticalAlign?: 'top' | 'center' | 'bottom'
  areaSize?: [number, number]
  padding?: [number, number]
  backgroundUrl?: string
}

/** 单个部件在某状态下的表现 */
export interface PartSetting {
  targetPartName: string
  color?: RGB
  position?: Vec3
  rotation?: Vec3
  visible?: boolean
}

/** 状态值，如「开 / 关」「红 / 绿 / 黄」 */
export interface ModelStateValue {
  name: string
  partSettings: PartSetting[]
  /** 该状态下的附加文字（可选，覆盖状态方面的默认文字） */
  text?: string
}

/** 状态方面，如「开关」「方向」「灯色」 */
export interface ModelStateAspect {
  aspectName: string
  dataPropName?: string
  affectingProperties: AffectingProperty[]
  stateValues: ModelStateValue[]
  textStateSetting: TextStateSetting
}

/** 模型库条目 */
export interface ModelItem {
  id: string
  name: string
  categories: Record<string, string>
  boundingBox: BoundingBox
  description: string
  stateAspects: ModelStateAspect[]
  /** GLB 访问地址（相对 BASE_URL） */
  modelUrl: string
  /** 封面图地址 */
  cover?: string
  /** 上传模型的文件体积 */
  size?: number
  /** 是否为用户后台上传（GLB 存本地数据目录） */
  uploaded?: boolean
  /** 上传模型在数据目录中的相对路径，如 models/files/xxxx.glb */
  modelFile?: string
  /** 自动生成的缩略图相对路径，如 models/thumbs/xxxx.webp */
  coverPath?: string
  /** 上传文件的 SHA-256，用于重复文件去重 */
  hash?: string
  /** GLB 是否包含动画 */
  hasAnimation?: boolean
  /** GLB 是否包含贴图 */
  hasTexture?: boolean
  /** 磁盘 GLB 文件是否缺失（可重新关联） */
  missing?: boolean
  tags?: string[]
}

/** 实例上的默认状态选择，如 { aspectName:'开关', stateValue:'关' } */
export interface StateSelection {
  aspectName: string
  stateValue: string
}

/** 场景中的实例（树形） */
export interface SceneObjectInstance {
  id: string
  modelId: string
  name: string
  code: string
  position: Vec3
  rotation: ObjectRotation
  scale: Vec3
  defaultStateSettings: StateSelection[]
  visible: boolean
  locked?: boolean
  /** 文字标签内容，为空则不显示 */
  labelText?: string
  /** 实例扩展业务数据（JSON 字符串） */
  customJson?: string
  children: SceneObjectInstance[]
}

/** 相机点位 */
export interface CameraPoint {
  id: string
  name: string
  position: Vec3
  target: Vec3
}

/** 场景 JSON（导出给业务系统/后端的核心产物） */
export interface SceneData {
  version: number
  boundingBox?: { center: Vec3; size: Vec3 }
  cameras: CameraPoint[]
  models: SceneObjectInstance[]
}

/** 场景库中的一条场景记录 */
export interface SceneRecord {
  id: string
  name: string
  folder: string
  projectId: string
  tags: string[]
  description: string
  cover?: string
  /** 场景封面在数据目录中的相对路径，如 scenes/covers/xxxx.webp */
  coverPath?: string
  updatedAt: number
  data?: SceneData
  /** 示例场景（按需从 public/samples 拉取） */
  sampleUrl?: string
}

/** 分类标签 */
export interface CategoryItem {
  categoryName: string
  categoryIcon: string
}

/** 标签组（第一维分类，如「默认标签组」「机柜类型」） */
export interface CategoryGroup {
  name: string
  categoryItems: CategoryItem[]
  selItemName: string
}

/** 项目 */
export interface Project {
  id: string
  name: string
  description?: string
  createdAt: number
  updatedAt: number
  /** 数据目录中的项目文件夹名（首次连接目录时生成，之后保持不变） */
  workspaceFolder?: string
  /** 是否已归档（归档项目不进入编辑，文件夹移动到 archive/） */
  archived?: boolean
  archivedAt?: number
}

/** 机柜生成配置 */
export interface CabinetGenerateConfig {
  boardTypes: { typeName: string; modelId: string }[]
  cabinetStep: { x: number; z: number }
  firstCabinetPos: { x: number; y: number; z: number }
  cabinetCapacityPerRow: number
  boardWidth: number
  boardNamePrefix?: string
}

/** 车站/轨道生成配置 */
export interface StationGenerateConfig {
  segmentedLoftModels: { name: string; modelId5M: string; modelId20M: string }[]
  stretchableLoftModels: { name: string; modelId: string; originalLength: number }[]
  independentModels: { name: string; modelId: string }[]
}

export interface GenerateConfig {
  cabinet: CabinetGenerateConfig
  station: StationGenerateConfig
}

/** 项目级配置（分类 + 生成参数） */
export interface ProjectConfig {
  categoryGroups: CategoryGroup[]
  generate: GenerateConfig
}

/** 编辑器变换工具模式 */
export type TransformMode = 'translate' | 'lift' | 'rotate' | 'rotateFree' | 'none'

/** 视图状态 */
export interface ViewStats {
  instances: number
  models: number
  triangles: number
  calls?: number
  geometries?: number
  textures?: number
}
