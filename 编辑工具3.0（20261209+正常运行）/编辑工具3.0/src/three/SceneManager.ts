/**
 * Three.js 场景管理器
 * ------------------------------------------------------------
 * 职责边界：
 *  - 只负责「渲染 / 拾取 / 变换 / 模型状态应用 / 相机」，不持有业务数据
 *  - 业务数据（实例树、选中态）全部在 Pinia store 中，由 ViewportPanel 同步
 *  - 双向同步：store -> manager 用 apply* 方法；manager -> store 用回调事件
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { CameraPoint, ModelItem, SceneObjectInstance, TransformMode, Vec3, ViewStats } from '@/types'
import { useModelStore } from '@/stores/modelStore'
import { assetUrl, deg2rad, rad2deg, round } from '@/utils/common'

interface InstanceEntry {
  node: SceneObjectInstance
  root: THREE.Group
  model?: THREE.Group
  helper?: THREE.BoxHelper
  label?: THREE.Sprite
}

export interface SceneManagerEvents {
  onSelectionChange?: (ids: string[], additive: boolean) => void
  onTransform?: (id: string, position: Vec3, rotation: [number, number, number, string], scale: Vec3) => void
  onBounds?: (center: Vec3, size: Vec3) => void
  onLoading?: (loading: boolean) => void
  /** 场景构建进度：已建实例数 / 总实例数（用于进度条，避免长时间无反馈） */
  onBuildProgress?: (built: number, total: number) => void
  /** 三维场景中的对象数量变化（用于空场景提示判断） */
  onStructureChange?: (count: number) => void
  /** 框选结果（完整选中 id 列表） */
  onBoxSelection?: (ids: string[]) => void
}

const MODEL_CACHE = new Map<string, Promise<THREE.Group>>()
/** 已解析的模型根节点，用于销毁时统一释放几何体/纹理 */
const RESOLVED_MODELS = new Set<THREE.Group>()

export class SceneManager {
  private container: HTMLElement
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private transform: TransformControls
  private raycaster = new THREE.Raycaster()
  private pointer = new THREE.Vector2()
  private entries = new Map<string, InstanceEntry>()
  private selected: string[] = []
  private groundPlane: THREE.Mesh
  private grid: THREE.GridHelper
  private renderHandle = 0
  private needsRender = true
  private resizeObserver: ResizeObserver
  private disposed = false
  private dragStart = { x: 0, y: 0, time: 0 }
  private transformDragging = false
  private loader: GLTFLoader
  private events: SceneManagerEvents = {}
  private boxMode = false
  private boxSelecting = false
  private boxStart = { x: 0, y: 0 }
  private boxEl: HTMLDivElement | null = null
  private cameraTween: {
    fromPos: THREE.Vector3
    fromTarget: THREE.Vector3
    toPos: THREE.Vector3
    toTarget: THREE.Vector3
    start: number
    duration: number
  } | null = null

  constructor(container: HTMLElement, events: SceneManagerEvents = {}) {
    this.container = container
    this.events = events
    const width = container.clientWidth || 800
    const height = container.clientHeight || 600

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(width, height)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.setClearColor(0x10161f, 1)
    container.appendChild(this.renderer.domElement)

    this.scene.background = new THREE.Color(0x10161f)
    this.scene.fog = new THREE.Fog(0x10161f, 260, 900)

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.02, 3000)
    this.camera.position.set(14, 11, 14)

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.controls.target.set(0, 1, 0)
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN
    }
    this.controls.maxPolarAngle = Math.PI * 0.495
    this.controls.minDistance = 0.1
    this.controls.maxDistance = 2000
    this.controls.addEventListener('start', this.requestRender)
    this.controls.addEventListener('change', this.requestRender)

    // 灯光：半球光提供环境色，方向光提供结构感
    const hemi = new THREE.HemisphereLight(0xdfefff, 0x2b3442, 1.6)
    this.scene.add(hemi)
    const dir = new THREE.DirectionalLight(0xffffff, 2.2)
    dir.position.set(18, 28, 12)
    this.scene.add(dir)
    const dir2 = new THREE.DirectionalLight(0x9fc6ff, 0.6)
    dir2.position.set(-16, 12, -18)
    this.scene.add(dir2)

    this.grid = new THREE.GridHelper(400, 400, 0x3a516e, 0x263442)
    ;(this.grid.material as THREE.Material).transparent = true
    ;(this.grid.material as THREE.Material).opacity = 0.55
    this.scene.add(this.grid)
    this.scene.add(new THREE.AxesHelper(3))

    // 拖拽入场景时的地面拾取平面
    this.groundPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(2000, 2000),
      new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    )
    this.groundPlane.rotation.x = -Math.PI / 2
    this.scene.add(this.groundPlane)

    const draco = new DRACOLoader()
    draco.setDecoderPath(assetUrl('draco/gltf/'))
    this.loader = new GLTFLoader()
    this.loader.setDRACOLoader(draco)

    this.transform = new TransformControls(this.camera, this.renderer.domElement)
    this.transform.setSize(0.85)
    this.scene.add(this.transform.getHelper())
    this.transform.addEventListener('dragging-changed', (e: any) => {
      this.transformDragging = Boolean(e.value)
      this.controls.enabled = !e.value
    })
    this.transform.addEventListener('objectChange', () => this.emitTransform())
    this.transform.addEventListener('mouseUp', () => this.updateHelpers())

    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove)
    this.renderer.domElement.addEventListener('pointerup', this.onPointerUp)

    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.requestRender()
  }

  /* ------------------------ 按需渲染 ------------------------
   * 编辑器绝大多数时间处于静止状态。持续 requestAnimationFrame + 全场景重绘会让
   * 大场景（1000+ 实例）在空闲时仍占用大量 CPU/GPU。这里改为「有变化才渲染」：
   * - 相机阻尼/相机动画期间持续排帧，稳定后自动停止；
   * - 场景重建、选中、变换、显隐、材质状态等改动显式 requestRender。 */
  private requestRender = () => {
    this.needsRender = true
    this.scheduleRender()
  }

  private scheduleRender = () => {
    if (this.disposed || this.renderHandle) return
    this.renderHandle = requestAnimationFrame(this.renderFrame)
  }

  private renderFrame = () => {
    this.renderHandle = 0
    if (this.disposed) return
    let cameraChanged = false
    if (this.cameraTween) {
      const t = Math.min(1, (performance.now() - this.cameraTween.start) / this.cameraTween.duration)
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      this.camera.position.lerpVectors(this.cameraTween.fromPos, this.cameraTween.toPos, ease)
      this.controls.target.lerpVectors(this.cameraTween.fromTarget, this.cameraTween.toTarget, ease)
      if (t >= 1) this.cameraTween = null
      cameraChanged = true
    }
    // OrbitControls.update() 在有阻尼位移时返回 true，稳定后返回 false
    if (this.controls.update()) cameraChanged = true
    if (this.needsRender || cameraChanged) {
      this.renderer.render(this.scene, this.camera)
      this.needsRender = false
    }
    if (this.cameraTween || cameraChanged) this.scheduleRender()
  }

  /** 大场景降低绘制分辨率上限，避免 1000+ 实例时像素填充成为主要瓶颈 */
  private applyRenderQuality() {
    const count = this.entries.size
    const cap = count > 1500 ? 1.25 : count > 500 ? 1.5 : 2
    const target = Math.min(window.devicePixelRatio || 1, cap)
    if (Math.abs(this.renderer.getPixelRatio() - target) > 0.01) {
      this.renderer.setPixelRatio(target)
      this.resize()
    }
  }

  private resize() {
    const width = this.container.clientWidth
    const height = this.container.clientHeight
    if (!width || !height) return
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(width, height)
    this.requestRender()
  }

  /* ------------------------ 场景重建 ------------------------ */
  private syncChain: Promise<void> = Promise.resolve()
  private buildSeq = 0
  private expectedNodes = 0
  private builtNodes = 0
  private lastBuildPercent = -1

  /** 只在百分比变化时通知界面，避免 1000+ 实例时高频刷新 Vue 状态 */
  private reportBuildProgress(force = false) {
    const total = this.expectedNodes
    const percent = total > 0 ? Math.min(100, Math.floor((this.builtNodes / total) * 100)) : 100
    if (!force && percent === this.lastBuildPercent) return
    this.lastBuildPercent = percent
    this.events.onBuildProgress?.(this.builtNodes, total)
  }

  /** 依据实例树重建三维对象（结构变化时调用；模型有缓存，重建成本可控） */
  async syncScene(instances: SceneObjectInstance[]): Promise<void> {
    // 串行化重建，避免多次结构变更导致的并发构建互相覆盖 entries
    this.buildSeq += 1
    const countNodes = (nodes: SceneObjectInstance[]): number =>
      nodes.reduce((sum, n) => sum + 1 + (n.children?.length ? countNodes(n.children) : 0), 0)
    this.expectedNodes = countNodes(instances)
    const task = this.syncChain.then(() => this.doBuild(instances))
    this.syncChain = task.catch(() => void 0)
    return task
  }

  /** 等待当前及随后排队的重建任务全部完成（相机自适应、截图需在模型加载完之后执行） */
  async awaitReady(): Promise<void> {
    // 必须同时满足：队列稳定、全部节点已建出；否则取景会发生在半成品场景上（大场景相机会停在原点）
    for (let i = 0; i < 100; i += 1) {
      const seq = this.buildSeq
      await this.syncChain
      if (seq === this.buildSeq && this.entries.size >= this.expectedNodes) {
        // 结构回调可能再触发一次重建，给下一轮微任务/渲染留出时间
        await new Promise((r) => setTimeout(r, 0))
        if (seq === this.buildSeq && this.entries.size >= this.expectedNodes) return
      }
    }
  }

  private async doBuild(instances: SceneObjectInstance[]) {
    this.clearObjects()
    this.builtNodes = 0
    this.lastBuildPercent = -1
    this.events.onLoading?.(true)
    this.reportBuildProgress(true)
    try {
      await this.buildNodes(instances, this.scene)
    } finally {
      this.reportBuildProgress(true)
      this.events.onLoading?.(false)
    }
    this.applyRenderQuality()
    this.setSelection(this.selected)
    this.updateBounds()
    this.events.onStructureChange?.(this.entries.size)
    this.requestRender()
  }

  private async buildNodes(nodes: SceneObjectInstance[], parent: THREE.Object3D) {
    for (const node of nodes) {
      const root = await this.buildInstance(node)
      parent.add(root)
      this.builtNodes += 1
      this.reportBuildProgress()
      this.requestRender()
      if (node.children?.length) await this.buildNodes(node.children, root)
      this.applyInstanceState(node)
      // 每 40 个实例让出一次主线程，保证大场景构建时进度条和界面仍能刷新
      if (this.builtNodes % 40 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  private async buildInstance(node: SceneObjectInstance): Promise<THREE.Group> {
    const root = new THREE.Group()
    root.name = node.name
    root.userData.instanceId = node.id
    root.userData.locked = Boolean(node.locked)
    root.position.fromArray(node.position)
    root.rotation.set(deg2rad(node.rotation[0]), deg2rad(node.rotation[1]), deg2rad(node.rotation[2]), node.rotation[3] as THREE.EulerOrder)
    root.scale.fromArray(node.scale)
    root.visible = node.visible
    const entry: InstanceEntry = { node, root }
    this.entries.set(node.id, entry)

    if (node.modelId) {
      const model = useModelStore().getModel(node.modelId)
      if (!model) {
        console.warn('[SceneManager] 模型库缺失 modelId，已跳过渲染：', node.modelId, node.name)
      } else {
        try {
          const source = await this.loadModel(model)
          const instanceModel = skeletonClone(source) as unknown as THREE.Group
          this.prepareModelInstance(instanceModel)
          root.add(instanceModel)
          entry.model = instanceModel
        } catch (e) {
          console.warn('[SceneManager] 模型加载失败：', model.name, e)
        }
      }
    }
    return root
  }

  /** 加载并缓存 GLB（同一模型只请求一次，实例之间共享几何体） */
  private loadModel(model: ModelItem): Promise<THREE.Group> {
    const key = model.modelUrl
    let cached = MODEL_CACHE.get(key)
    if (!cached) {
      cached = this.loader.loadAsync(key).then((gltf) => {
        const scene = gltf.scene || gltf.scenes[0]
        scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            o.frustumCulled = false
          }
        })
        RESOLVED_MODELS.add(scene)
        return scene
      })
      MODEL_CACHE.set(key, cached)
    }
    return cached
  }

  /** 克隆材质并记录基态，保证每个实例可以独立改色/改位姿 */
  private prepareModelInstance(model: THREE.Object3D) {
    model.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const cloned = materials.map((m) => (m ? m.clone() : m)) as THREE.Material[]
      mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0]
      mesh.userData.base = {
        position: mesh.position.clone(),
        rotation: mesh.rotation.clone(),
        visible: mesh.visible,
        colors: cloned.map((m) => ((m as any).color ? (m as any).color.clone() : null))
      }
    })
  }

  private clearObjects() {
    this.transform.detach()
    this.entries.forEach((entry) => {
      if (entry.root.parent) entry.root.parent.remove(entry.root)
      entry.helper && this.scene.remove(entry.helper)
      if (entry.model) this.disposeMaterials(entry.model)
    })
    this.entries.clear()
    this.selected = []
  }

  private disposeMaterials(root: THREE.Object3D) {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach((m) => m && m.dispose())
    })
  }

  /* ------------------------ 选择与拾取 ------------------------ */
  private onPointerDown = (e: PointerEvent) => {
    this.dragStart = { x: e.clientX, y: e.clientY, time: performance.now() }
    if (!this.boxMode || e.button !== 0) return
    if ((this.transform as any).axis) return
    this.boxSelecting = true
    this.boxStart = { x: e.clientX, y: e.clientY }
    this.renderer.domElement.setPointerCapture?.(e.pointerId)
    this.controls.enabled = false
    this.updateBox(e.clientX, e.clientY)
  }

  private onPointerMove = (e: PointerEvent) => {
    if (!this.boxSelecting) return
    this.updateBox(e.clientX, e.clientY)
  }

  private onPointerUp = (e: PointerEvent) => {
    if (e.button !== 0) return
    if (this.boxSelecting) {
      const dist = Math.hypot(e.clientX - this.boxStart.x, e.clientY - this.boxStart.y)
      this.boxSelecting = false
      this.controls.enabled = true
      this.removeBox()
      if (dist > 6) {
        this.finishBoxSelection(this.boxStart.x, this.boxStart.y, e.clientX, e.clientY, e.shiftKey)
        return
      }
    }
    if (this.transformDragging) return
    const dist = Math.hypot(e.clientX - this.dragStart.x, e.clientY - this.dragStart.y)
    if (dist > 4) return // 拖拽旋转视角，不算点击
    if (performance.now() - this.dragStart.time > 600) return

    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const roots = Array.from(this.entries.values()).map((x) => x.root)
    const hits = this.raycaster.intersectObjects(roots, true)
    const hit = hits.find((h) => {
      const id = this.findInstanceId(h.object)
      return id && !this.isLocked(id)
    })
    const additive = e.ctrlKey || e.metaKey || e.shiftKey
    if (!hit) {
      if (!additive) this.events.onSelectionChange?.([], false)
      return
    }
    const id = this.findInstanceId(hit.object)!
    const ids = additive
      ? this.selected.includes(id)
        ? this.selected.filter((s) => s !== id)
        : [...this.selected, id]
      : [id]
    this.events.onSelectionChange?.(ids, additive)
  }

  /** 开启/关闭框选模式（开启后左键拖拽绘制选区，不再旋转视角） */
  setBoxSelectMode(enabled: boolean) {
    this.boxMode = enabled
    if (!enabled) {
      this.boxSelecting = false
      this.controls.enabled = true
      this.removeBox()
    }
  }

  private updateBox(x: number, y: number) {
    if (!this.boxEl) {
      this.boxEl = document.createElement('div')
      this.boxEl.style.cssText = 'position:fixed;pointer-events:none;border:1px solid #4aa3ff;background:rgba(74,163,255,.14);z-index:50;'
      document.body.appendChild(this.boxEl)
    }
    const left = Math.min(this.boxStart.x, x)
    const top = Math.min(this.boxStart.y, y)
    Object.assign(this.boxEl.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${Math.abs(x - this.boxStart.x)}px`,
      height: `${Math.abs(y - this.boxStart.y)}px`
    })
  }

  private removeBox() {
    this.boxEl?.remove()
    this.boxEl = null
  }

  private finishBoxSelection(x1: number, y1: number, x2: number, y2: number, additive: boolean) {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const minX = Math.min(x1, x2)
    const maxX = Math.max(x1, x2)
    const minY = Math.min(y1, y2)
    const maxY = Math.max(y1, y2)
    const ids: string[] = []
    const box = new THREE.Box3()
    const center = new THREE.Vector3()
    for (const [id, entry] of this.entries) {
      if (this.isLocked(id) || entry.node.visible === false) continue
      box.setFromObject(entry.root)
      box.getCenter(center)
      const p = center.clone().project(this.camera)
      if (p.z < -1 || p.z > 1) continue
      const sx = rect.left + ((p.x + 1) / 2) * rect.width
      const sy = rect.top + ((1 - p.y) / 2) * rect.height
      if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) ids.push(id)
    }
    const base = additive ? [...this.selected] : []
    const merged = Array.from(new Set([...base, ...ids]))
    this.events.onBoxSelection?.(merged)
    this.events.onSelectionChange?.(merged, additive)
  }

  /** 网格吸附：TransformControls 平移吸附到指定步长 */
  setSnap(enabled: boolean, step = 1) {
    const control = this.transform as any
    control.translationSnap = enabled ? Math.max(0.01, step) : null
  }

  private findInstanceId(obj: THREE.Object3D | null): string | null {
    let cur: THREE.Object3D | null = obj
    while (cur) {
      if (cur.userData?.instanceId) return cur.userData.instanceId as string
      cur = cur.parent
    }
    return null
  }

  private isLocked(id: string): boolean {
    let node = this.entries.get(id)?.node
    if (!node) return false
    if (node.locked) return true
    // 检查祖先锁
    let cur: THREE.Object3D | null = this.entries.get(id)?.root.parent || null
    while (cur) {
      const pid = cur.userData?.instanceId
      if (pid && this.entries.get(pid)?.node.locked) return true
      cur = cur.parent
    }
    return false
  }

  setSelection(ids: string[]) {
    this.selected = [...ids]
    this.entries.forEach((entry) => {
      if (entry.helper) {
        this.scene.remove(entry.helper)
        entry.helper.dispose()
        entry.helper = undefined
      }
    })
    ids.forEach((id) => {
      const entry = this.entries.get(id)
      if (!entry) return
      const helper = new THREE.BoxHelper(entry.root, 0xffc53d)
      ;(helper.material as THREE.LineBasicMaterial).depthTest = false
      helper.renderOrder = 3
      this.scene.add(helper)
      entry.helper = helper
    })
    this.requestRender()
    const single = ids.length === 1 ? this.entries.get(ids[0]) : null
    if (single && this.transformMode !== 'none' && this.isInScene(single.root)) {
      this.transform.attach(single.root)
      this.applyTransformMode()
    } else {
      this.transform.detach()
    }
  }

  /** 判断对象是否已挂载到当前场景（异步构建期间避免 TransformControls 警告） */
  private isInScene(obj: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = obj
    while (cur) {
      if (cur === this.scene) return true
      cur = cur.parent
    }
    return false
  }

  private updateHelpers() {
    this.entries.forEach((entry) => entry.helper?.update())
    this.requestRender()
  }

  focusInstance(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    this.scene.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(entry.root)
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    const radius = Math.max(size.length(), 1)
    const pos = center.clone().add(new THREE.Vector3(radius, radius * 0.8, radius))
    this.animateCamera([pos.x, pos.y, pos.z], [center.x, center.y, center.z])
  }

  /* ------------------------ 变换工具 ------------------------ */
  private transformMode: TransformMode = 'translate'

  setTransformMode(mode: TransformMode) {
    this.transformMode = mode
    if (mode === 'none') {
      this.transform.detach()
      return
    }
    const single = this.selected.length === 1 ? this.entries.get(this.selected[0]) : null
    if (single) this.transform.attach(single.root)
    this.applyTransformMode()
    this.requestRender()
  }

  private applyTransformMode() {
    if (this.transformMode === 'translate') {
      this.transform.setMode('translate')
      this.transform.showX = true
      this.transform.showY = true
      this.transform.showZ = true
    } else if (this.transformMode === 'lift') {
      this.transform.setMode('translate')
      this.transform.showX = false
      this.transform.showY = true
      this.transform.showZ = false
    } else if (this.transformMode === 'rotate') {
      this.transform.setMode('rotate')
      this.transform.showX = false
      this.transform.showY = true
      this.transform.showZ = false
    } else if (this.transformMode === 'rotateFree') {
      this.transform.setMode('rotate')
      this.transform.showX = true
      this.transform.showY = true
      this.transform.showZ = true
    }
  }

  /** TransformControls 变化 -> 回写 store */
  private emitTransform() {
    const id = this.selected.length === 1 ? this.selected[0] : null
    if (!id) return
    const entry = this.entries.get(id)
    if (!entry) return
    const rot = entry.root.rotation
    this.events.onTransform?.(id, [round(entry.root.position.x, 4), round(entry.root.position.y, 4), round(entry.root.position.z, 4)], [round(rad2deg(rot.x), 3), round(rad2deg(rot.y), 3), round(rad2deg(rot.z), 3), rot.order], [round(entry.root.scale.x, 4), round(entry.root.scale.y, 4), round(entry.root.scale.z, 4)])
    entry.helper?.update()
    this.requestRender()
  }

  /** 属性面板修改 -> 应用到三维对象 */
  applyInstanceTransform(node: SceneObjectInstance) {
    const entry = this.entries.get(node.id)
    if (!entry) return
    entry.root.position.fromArray(node.position)
    entry.root.rotation.set(deg2rad(node.rotation[0]), deg2rad(node.rotation[1]), deg2rad(node.rotation[2]), node.rotation[3] as THREE.EulerOrder)
    entry.root.scale.fromArray(node.scale)
    entry.helper?.update()
    this.requestRender()
  }

  applyVisibility(id: string, visible: boolean) {
    const entry = this.entries.get(id)
    if (entry) entry.root.visible = visible
    this.requestRender()
  }

  applyLock(id: string, locked: boolean) {
    const entry = this.entries.get(id)
    if (entry) entry.root.userData.locked = locked
    this.requestRender()
  }

  /** 重新摆放：清空位移旋转缩放 */
  resetTransform(node: SceneObjectInstance) {
    node.position = [0, 0, 0]
    node.rotation = [0, 0, 0, 'XYZ']
    node.scale = [1, 1, 1]
    this.applyInstanceTransform(node)
  }

  /* ------------------------ 模型状态应用 ------------------------ */
  /**
   * 应用实例状态：读取模型库中的状态配置，遍历子部件更新颜色/位置/旋转/显隐/文字
   * 这是「模型状态在实例上不生效」专项的最终实现位置。
   */
  applyInstanceState(node: SceneObjectInstance) {
    const entry = this.entries.get(node.id)
    if (!entry?.model) return
    const model = useModelStore().getModel(node.modelId)
    if (!model) return

    const settings = node.defaultStateSettings || []
    let activeText: string | undefined
    let textSetting: any = null

    for (const aspect of model.stateAspects || []) {
      const sel = settings.find((s) => s.aspectName === aspect.aspectName)
      const stateValue = sel?.stateValue || aspect.stateValues?.[0]?.name || ''
      const state = aspect.stateValues?.find((s) => s.name === stateValue)
      textSetting = textSetting || aspect.textStateSetting
      if (state?.text) activeText = state.text
      if (!state) continue
      for (const part of state.partSettings || []) {
        const targets = this.findParts(entry.model, part.targetPartName)
        targets.forEach((mesh) => {
          const base = (mesh.userData.base || {}) as any
          if (part.visible !== undefined) mesh.visible = part.visible
          if (part.position && base.position) {
            mesh.position.set(base.position.x + part.position[0], base.position.y + part.position[1], base.position.z + part.position[2])
          }
          if (part.rotation && base.rotation) {
            mesh.rotation.set(base.rotation.x + deg2rad(part.rotation[0]), base.rotation.y + deg2rad(part.rotation[1]), base.rotation.z + deg2rad(part.rotation[2]))
          }
          if (part.color) {
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            materials.forEach((m, i) => {
              const color = base.colors?.[i]
              if (m && (m as any).color && color) {
                ;(m as any).color.setRGB(part.color![0] / 255, part.color![1] / 255, part.color![2] / 255)
              }
            })
          }
        })
      }
    }

    const label = activeText ?? node.labelText
    this.applyLabel(node, entry, label, textSetting)
    entry.helper?.update()
    this.requestRender()
  }

  private findParts(root: THREE.Object3D, partName: string): THREE.Mesh[] {
    const result: THREE.Mesh[] = []
    const targets: THREE.Object3D[] = []
    root.traverse((o) => {
      if (o.name === partName) targets.push(o)
    })
    targets.forEach((t) => {
      if ((t as THREE.Mesh).isMesh) result.push(t as THREE.Mesh)
      else
        t.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) result.push(c as THREE.Mesh)
        })
    })
    return result
  }

  /** 文字标签：使用 CanvasTexture 生成 Sprite */
  private applyLabel(node: SceneObjectInstance, entry: InstanceEntry, text: string | undefined, setting: any) {
    if (entry.label) {
      entry.root.remove(entry.label)
      ;(entry.label.material as THREE.SpriteMaterial).map?.dispose()
      ;(entry.label.material as THREE.SpriteMaterial).dispose()
      entry.label = undefined
    }
    if (!text) return
    const fontSize = setting?.fontSize || 0.2
    const color = setting?.fontColor || [255, 255, 255]
    const bold = setting?.fontWeight === 'BOLD'
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    canvas.width = 512
    canvas.height = 128
    ctx.fillStyle = 'rgba(0,0,0,0)'
    ctx.fillRect(0, 0, 512, 128)
    ctx.font = `${bold ? '700' : '400'} 52px "Noto Sans SC", "Microsoft YaHei", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`
    ctx.fillText(text, 256, 64)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
    const sprite = new THREE.Sprite(material)
    const box = new THREE.Box3().setFromObject(entry.root)
    const size = box.getSize(new THREE.Vector3())
    const height = fontSize * 3
    sprite.scale.set(height * 4, height, 1)
    const pivot = setting?.pivotPosition || [0, 0, 0]
    sprite.position.set(pivot[0], (isFinite(size.y) ? box.max.y - entry.root.position.y : 0) + height * 0.7 + pivot[1], pivot[2])
    sprite.renderOrder = 4
    entry.root.add(sprite)
    entry.label = sprite
  }

  /* ------------------------ 相机 ------------------------ */
  getCameraState(): { position: Vec3; target: Vec3 } {
    const t = this.controls.target
    return {
      position: [round(this.camera.position.x, 3), round(this.camera.position.y, 3), round(this.camera.position.z, 3)],
      target: [round(t.x, 3), round(t.y, 3), round(t.z, 3)]
    }
  }

  animateCamera(position: Vec3, target: Vec3, duration = 600) {
    this.cameraTween = {
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos: new THREE.Vector3(...position),
      toTarget: new THREE.Vector3(...target),
      start: performance.now(),
      duration
    }
    this.requestRender()
  }

  jumpToCameraPoint(point: CameraPoint) {
    this.animateCamera(point.position, point.target)
  }

  frameAll() {
    // 新构建的对象世界矩阵可能尚未刷新，直接算 Box3 会得到原点包围盒，导致相机飞到错误位置
    this.scene.updateMatrixWorld(true)
    const roots = Array.from(this.entries.values()).map((e) => e.root)
    // 场景尚未构建出对象时不要移动相机，否则会把视角拉到原点并显示成空网格
    if (!roots.length) return
    const box = new THREE.Box3()
    roots.forEach((r) => box.expandByObject(r))
    const overallCenter = box.getCenter(new THREE.Vector3())
    const overallSize = box.getSize(new THREE.Vector3())
    const overallRadius = Math.max(overallSize.length() / 2, 0.5)
    const maxDim = Math.max(overallSize.x, overallSize.y, overallSize.z)
    let center = overallCenter.clone()
    let size = overallSize.clone()
    let radius = overallRadius

    // 超长条状场景（如全景站台）：整体取景会缩成一条细线，
    // 改为聚焦体量最大的主体（车站建筑），让打开场景时先看到可辨识的结构。
    const isStrip = maxDim > 300 && maxDim > Math.max(overallSize.y, 1) * 20
    if (isStrip) {
      let bestBox: THREE.Box3 | null = null
      let bestVolume = 0
      roots.forEach((root) => {
        const b = new THREE.Box3().setFromObject(root)
        const s = b.getSize(new THREE.Vector3())
        // 用「体积 × 高度」打分，避免选中铺满整条线路的扁平地面/轨道面
        const score = s.x * Math.max(s.y, 0.01) * s.z * Math.max(s.y, 0.5)
        if (score > bestVolume) {
          bestVolume = score
          bestBox = b
        }
      })
      if (bestBox && bestVolume > 0) {
        center = (bestBox as THREE.Box3).getCenter(new THREE.Vector3())
        size = (bestBox as THREE.Box3).getSize(new THREE.Vector3())
        radius = Math.max(size.length() / 2, 0.5)
      }
    }

    // 同时考虑垂直与水平视场（竖屏画布水平视场更窄），否则长条场景会被左右裁掉
    const vFov = (this.camera.fov * Math.PI) / 180
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * this.camera.aspect)
    const fitFov = Math.min(vFov, hFov)
    // 条状长场景需要更高、更远的俯视角度，否则前景的隧道/底座会挡住主体并占满画面
    const distance = radius / Math.tan(fitFov / 2) * (isStrip ? 1.35 : 0.9)
    const dir = (isStrip ? new THREE.Vector3(0.75, 1.6, 1.1) : new THREE.Vector3(1, 0.85, 1)).normalize()
    const pos = center.clone().add(dir.multiplyScalar(distance))
    const target = center.clone()
    // 先按目标包围盒适配雾与远裁剪面，避免大坐标场景整片被雾化成背景色
    const focusMax = Math.max(size.x, size.y, size.z)
    const fog = this.scene.fog as THREE.Fog | null
    if (fog) {
      const fogFar = Math.max(900, distance + focusMax * 4)
      fog.near = Math.min(Math.max(50, distance - focusMax * 1.2), fogFar * 0.9)
      fog.far = fogFar
    }
    this.camera.far = Math.max(3000, distance + maxDim * 2)
    this.camera.updateProjectionMatrix()
    this.animateCamera([pos.x, pos.y, pos.z], [target.x, target.y, target.z])
  }

  /** 屏幕坐标 -> 地面交点（拖拽入场景用） */
  getGroundPoint(clientX: number, clientY: number): Vec3 {
    const rect = this.renderer.domElement.getBoundingClientRect()
    this.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointer, this.camera)
    const hits = this.raycaster.intersectObject(this.groundPlane)
    if (hits.length) {
      const p = hits[0].point
      return [round(p.x, 2), 0, round(p.z, 2)]
    }
    // 没有命中地面时，投射到相机前方的水平面
    const dir = new THREE.Vector3()
    this.camera.getWorldDirection(dir)
    const distance = 10
    const p = this.camera.position.clone().add(dir.multiplyScalar(distance))
    return [round(p.x, 2), 0, round(p.z, 2)]
  }

  setGridVisible(visible: boolean) {
    this.grid.visible = visible
    this.requestRender()
  }

  /** 视口截图（JPEG，降低体积） */
  /** 生成场景预览图（固定 16:9，与卡片比例一致，避免窄视口生成超长竖图） */
  screenshot(width = 640): string {
    const original = new THREE.Vector2()
    this.renderer.getSize(original)
    const pixelRatio = this.renderer.getPixelRatio()
    const height = Math.round((width * 9) / 16)
    try {
      this.renderer.setSize(width, height, false)
      this.camera.aspect = 16 / 9
      this.camera.updateProjectionMatrix()
      this.renderer.render(this.scene, this.camera)
      const dataUrl = this.renderer.domElement.toDataURL('image/jpeg', 0.82)
      return dataUrl && dataUrl.length > 1000 ? dataUrl : ''
    } finally {
      this.renderer.setSize(original.x, original.y, false)
      this.camera.aspect = original.x / original.y
      this.camera.updateProjectionMatrix()
      this.renderer.setPixelRatio(pixelRatio)
      this.requestRender()
    }
  }

  /** 计算场景包围盒（写入场景 JSON） */
  updateBounds() {
    this.scene.updateMatrixWorld(true)
    const roots = Array.from(this.entries.values()).filter((e) => e.node.children.length === 0 || true).map((e) => e.root)
    if (!roots.length) {
      this.events.onBounds?.([0, 0, 0], [0, 0, 0])
      return
    }
    const box = new THREE.Box3()
    roots.forEach((r) => box.expandByObject(r))
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    this.events.onBounds?.([round(center.x, 2), round(center.y, 2), round(center.z, 2)], [round(size.x, 2), round(size.y, 2), round(size.z, 2)])
  }

  getStats(): ViewStats {
    const info = this.renderer.info
    return {
      instances: this.entries.size,
      models: MODEL_CACHE.size,
      triangles: info.render.triangles,
      calls: info.render.calls,
      geometries: info.memory.geometries,
      textures: info.memory.textures
    }
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.renderHandle)
    this.resizeObserver.disconnect()
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown)
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove)
    this.renderer.domElement.removeEventListener('pointerup', this.onPointerUp)
    this.removeBox()
    this.transform.detach()
    this.transform.disconnect()
    const helper = this.transform.getHelper?.()
    if (helper) {
      this.scene.remove(helper)
      helper.traverse((child) => {
        const mesh = child as THREE.Mesh
        mesh.geometry?.dispose?.()
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
        mats.forEach((m) => m.dispose?.())
      })
    }
    this.controls.dispose()
    this.clearObjects()
    // 离开项目时一并释放模型缓存中的几何体与纹理，避免显存持续上涨
    RESOLVED_MODELS.forEach((root) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        mesh.geometry?.dispose?.()
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
        mats.forEach((m) => {
          Object.values(m as any).forEach((v: any) => {
            if (v?.isTexture) v.dispose?.()
          })
          m.dispose?.()
        })
      })
    })
    MODEL_CACHE.clear()
    RESOLVED_MODELS.clear()
    this.renderer.dispose()
    this.renderer.forceContextLoss?.()
    this.renderer.domElement.remove()
  }
}
