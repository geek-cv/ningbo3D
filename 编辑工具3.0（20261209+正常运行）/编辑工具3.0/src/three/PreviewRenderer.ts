/**
 * 模型预览渲染器（模型上传/编辑弹窗内使用）
 * ------------------------------------------------------------
 * 用途：模型缩略图、状态预览、部件名列表、包围盒计算
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import type { ModelItem, ModelStateAspect, StateSelection, BoundingBox } from '@/types'
import { assetUrl, deg2rad } from '@/utils/common'

export class PreviewRenderer {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private loader: GLTFLoader
  private animationId = 0
  private modelRoot: THREE.Group | null = null
  private disposed = false
  hasAnimation = false
  hasTexture = false

  constructor(private canvas: HTMLCanvasElement) {
    const width = canvas.clientWidth || 320
    const height = canvas.clientHeight || 320
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(width, height, false)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.scene.background = new THREE.Color(0x161d27)

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.01, 2000)
    this.camera.position.set(2.2, 1.8, 2.4)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.target.set(0, 0.5, 0)

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x444a55, 2.2))
    const dir = new THREE.DirectionalLight(0xffffff, 2)
    dir.position.set(3, 6, 4)
    this.scene.add(dir)
    const dir2 = new THREE.DirectionalLight(0x9ec8ff, 1)
    dir2.position.set(-4, 2, -3)
    this.scene.add(dir2)
    this.scene.add(new THREE.GridHelper(10, 20, 0x3d516c, 0x28323f))

    const draco = new DRACOLoader()
    draco.setDecoderPath(assetUrl('draco/gltf/'))
    this.loader = new GLTFLoader()
    this.loader.setDRACOLoader(draco)

    this.animate()
  }

  private animate = () => {
    if (this.disposed) return
    this.animationId = requestAnimationFrame(this.animate)
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }

  async load(url: string, options: { rotate?: boolean } = {}) {
    const gltf = await this.loader.loadAsync(url)
    const root = gltf.scene || gltf.scenes[0]
    if (this.modelRoot) this.scene.remove(this.modelRoot)
    this.modelRoot = root as THREE.Group
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) {
        mesh.frustumCulled = false
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const cloned = materials.map((m) => (m ? m.clone() : m)) as THREE.Material[]
        mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0]
        mesh.userData.base = {
          position: mesh.position.clone(),
          rotation: mesh.rotation.clone(),
          colors: cloned.map((m) => ((m as any).color ? (m as any).color.clone() : null))
        }
      }
    })
    this.hasAnimation = Boolean(gltf.animations?.length)
    this.hasTexture = false
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      if (mats.some((m: any) => m?.map)) this.hasTexture = true
    })
    this.scene.add(root)
    this.fit(root, options.rotate)
    return root
  }

  fit(root: THREE.Object3D, rotate = true) {
    const box = new THREE.Box3().setFromObject(root)
    const center = box.getCenter(new THREE.Vector3())
    // 同时考虑竖直/水平两个方向的可视范围，超宽（如站台）与超高模型都不会溢出画面
    this.placeCamera(root, center, this.camera.aspect)
    if (rotate) this.controls.autoRotate = true
    this.controls.autoRotateSpeed = 1.2
  }

  /** 根据给定画幅比重新取景，保证模型完整且居中（封图与实时预览一致） */
  private placeCamera(root: THREE.Object3D, center: THREE.Vector3, aspect: number) {
    const box = new THREE.Box3().setFromObject(root)
    const size = box.getSize(new THREE.Vector3())
    const vFov = (this.camera.fov * Math.PI) / 180
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(aspect, 0.0001))
    // 用各轴半径在对应方向上的投影保守估计所需距离
    const radiusY = Math.max(size.y, size.length() * 0.42) / 2
    const radiusX = Math.max(size.x, size.z, size.length() * 0.42) / 2
    const distV = radiusY / Math.tan(vFov / 2)
    const distH = radiusX / Math.tan(hFov / 2)
    const distance = Math.max(distV, distH, 0.05) * 1.45
    const dir = new THREE.Vector3(1, 0.75, 1.2).normalize()
    this.camera.position.copy(center.clone().add(dir.multiplyScalar(distance)))
    this.camera.near = Math.max(distance / 500, 0.001)
    this.camera.far = distance * 40
    this.camera.updateProjectionMatrix()
    this.controls.target.copy(center)
    this.controls.update()
  }

  getBoundingBox(): BoundingBox {
    if (!this.modelRoot) return { position: [0, 0, 0], size: [1, 1, 1] }
    const box = new THREE.Box3().setFromObject(this.modelRoot)
    const center = box.getCenter(new THREE.Vector3())
    const size = box.getSize(new THREE.Vector3())
    return {
      position: [Number(center.x.toFixed(3)), Number(center.y.toFixed(3)), Number(center.z.toFixed(3))],
      size: [Number(size.x.toFixed(3)), Number(size.y.toFixed(3)), Number(size.z.toFixed(3))]
    }
  }

  /** 获取全部部件名（供状态配置下拉使用） */
  getPartNames(): string[] {
    const names: string[] = []
    this.modelRoot?.traverse((o) => {
      if (o === this.modelRoot) return
      if (o.name) names.push(o.name)
    })
    return [...new Set(names)]
  }

  /** 状态预览：按状态方面的部件设置应用到预览模型 */
  applyPreviewState(aspects: ModelStateAspect[], selections: StateSelection[]) {
    if (!this.modelRoot) return
    const root = this.modelRoot
    aspects.forEach((aspect) => {
      const sel = selections.find((s) => s.aspectName === aspect.aspectName)
      const stateName = sel?.stateValue || aspect.stateValues?.[0]?.name
      const state = aspect.stateValues.find((s) => s.name === stateName)
      if (!state) return
      state.partSettings.forEach((part) => {
        const targets: THREE.Object3D[] = []
        root.traverse((o) => {
          if (o.name === part.targetPartName) targets.push(o)
        })
        targets.forEach((t) => {
          const meshes: THREE.Mesh[] = []
          if ((t as THREE.Mesh).isMesh) meshes.push(t as THREE.Mesh)
          else t.traverse((c) => (c as THREE.Mesh).isMesh && meshes.push(c as THREE.Mesh))
          meshes.forEach((mesh) => {
            const base: any = mesh.userData.base || {}
            if (part.visible !== undefined) mesh.visible = part.visible
            if (part.position && base.position) mesh.position.set(base.position.x + part.position[0], base.position.y + part.position[1], base.position.z + part.position[2])
            if (part.rotation && base.rotation) mesh.rotation.set(base.rotation.x + deg2rad(part.rotation[0]), base.rotation.y + deg2rad(part.rotation[1]), base.rotation.z + deg2rad(part.rotation[2]))
            if (part.color) {
              const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
              materials.forEach((m, i) => {
                const baseColor = base.colors?.[i]
                if (m && (m as any).color && baseColor) (m as any).color.setRGB(part.color![0] / 255, part.color![1] / 255, part.color![2] / 255)
              })
            }
          })
        })
      })
    })
  }

  /** 生成封面缩略图（默认 4:3，与模型库卡片封面框比例一致，避免不同来源封面被裁切或留白不一致） */
  captureCover(width = 480, aspectRatio = 4 / 3): string {
    const original = new THREE.Vector2()
    this.renderer.getSize(original)
    const originalAspect = this.camera.aspect
    const height = Math.round(width / aspectRatio)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    // 按封面画幅重新取景，确保不同尺寸的模型在缩略图里占比一致
    if (this.modelRoot) {
      const box = new THREE.Box3().setFromObject(this.modelRoot)
      this.placeCamera(this.modelRoot, box.getCenter(new THREE.Vector3()), this.camera.aspect)
    }
    this.renderer.render(this.scene, this.camera)
    const url = this.renderer.domElement.toDataURL('image/jpeg', 0.85)
    this.renderer.setSize(original.x, original.y, false)
    this.camera.aspect = originalAspect
    this.camera.updateProjectionMatrix()
    if (this.modelRoot) this.fit(this.modelRoot, false)
    return url
  }

  resize() {
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    if (!width || !height) return
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  resetView() {
    if (this.modelRoot) this.fit(this.modelRoot, true)
  }

  setAutoRotate(v: boolean) {
    this.controls.autoRotate = v
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.animationId)
    this.controls.dispose()
    this.renderer.dispose()
    this.modelRoot = null
  }
}

export function modelToPreviewUrl(model: ModelItem) {
  return model.modelUrl
}
