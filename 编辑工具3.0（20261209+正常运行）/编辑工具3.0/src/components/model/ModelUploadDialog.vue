<script setup lang="ts">
import { ref, shallowRef, watch, nextTick, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { PreviewRenderer } from '@/three/PreviewRenderer'
import { useModelStore } from '@/stores/modelStore'
import { useUiStore } from '@/stores/uiStore'

const visible = defineModel<boolean>({ default: false })
const store = useModelStore()
const ui = useUiStore()

const name = ref('')
const file = ref<File | null>(null)
const categories = ref<Record<string, string>>({})
const previewRef = ref<HTMLCanvasElement>()
/** 必须用 shallowRef：PreviewRenderer 内部持有 three 对象树，
 * 被 Vue 深度代理后访问 Object3D.modelViewMatrix 等只读属性会触发 Proxy 不变量报错 */
const preview = shallowRef<PreviewRenderer | null>(null)
const loading = ref(false)
const extent = ref<string>('')
const autoRotate = ref(true)
const progress = ref(0)
const progressStage = ref('')

/** 每个标签组一项下拉，允许直接输入新标签（由用户先到标签管理中新增） */
function defaultCategories() {
  const result: Record<string, string> = {}
  store.categoryGroups.forEach((g) => (result[g.name] = g.categoryItems[0]?.categoryName || ''))
  return result
}

watch(visible, async (v) => {
  if (v) {
    name.value = ''
    file.value = null
    extent.value = ''
    categories.value = defaultCategories()
    await nextTick()
    if (!preview.value && previewRef.value) preview.value = new PreviewRenderer(previewRef.value)
  } else {
    preview.value?.dispose()
    preview.value = null
  }
})

async function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement
  const f = input.files?.[0]
  if (!f) return
  if (!/\.(glb|gltf)$/i.test(f.name)) return ElMessage.error('请选择 .glb 或 .gltf 文件')
  file.value = f
  if (!name.value) name.value = f.name.replace(/\.(glb|gltf)$/i, '')
  loading.value = true
  try {
    await nextTick()
    if (!preview.value && previewRef.value) preview.value = new PreviewRenderer(previewRef.value)
    const objectUrl = URL.createObjectURL(f)
    await preview.value!.load(objectUrl, { rotate: autoRotate.value })
    const box = preview.value!.getBoundingBox()
    extent.value = box.size.map((n) => n.toFixed(2)).join(' × ')
    setTimeout(() => preview.value?.resetView(), 100)
  } catch (err: any) {
    ElMessage.error(`模型解析失败：${err?.message || err}`)
  } finally {
    loading.value = false
  }
}

function toggleRotate() {
  preview.value?.setAutoRotate(autoRotate.value)
}

async function confirm() {
  if (!file.value) return ElMessage.warning('请先选择 GLB/GLTF 文件')
  if (!name.value.trim()) return ElMessage.warning('请填写模型名称')
  loading.value = true
  progress.value = 0
  progressStage.value = '准备上传…'
  try {
    const cover = preview.value?.captureCover(480)
    const box = preview.value?.getBoundingBox() || { position: [0, 0, 0], size: [1, 1, 1] }
    await ui.withLoading('正在写入模型文件与元数据…', () =>
      store.addUploadedModel({
        file: file.value!,
        name: name.value.trim(),
        categories: { ...categories.value },
        cover,
        boundingBox: box,
        hasAnimation: preview.value?.hasAnimation,
        hasTexture: preview.value?.hasTexture,
        onProgress: (stage, percent) => {
          progressStage.value = stage
          progress.value = percent
        }
      })
    )
    ElMessage.success('模型已上传到模型库')
    visible.value = false
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}

async function captureAndPreview() {
  if (!preview.value) return
  preview.value.captureCover(480)
}

onBeforeUnmount(() => preview.value?.dispose())
</script>

<template>
  <el-dialog v-model="visible" title="上传 GLB / GLTF 模型" width="min(820px, 94vw)" destroy-on-close>
    <div class="upload-layout">
      <div class="preview-col">
        <canvas ref="previewRef" class="preview-canvas"></canvas>
        <div class="preview-tools">
          <el-checkbox v-model="autoRotate" size="small" @change="toggleRotate">自动旋转</el-checkbox>
          <el-button size="small" text @click="preview?.resetView()"><el-icon><RefreshRight /></el-icon>重置视角</el-button>
        </div>
      </div>
      <div class="form-col">
        <el-form label-width="76px" label-position="left" size="small">
          <el-form-item label="模型文件" required>
            <input type="file" accept=".glb,.gltf" @change="onFileChange" />
            <div class="hint" v-if="file">{{ file.name }}</div>
          </el-form-item>
          <el-form-item label="模型名称" required>
            <el-input v-model="name" placeholder="模型库中的唯一名称" />
          </el-form-item>
          <el-form-item v-for="g in store.categoryGroups" :key="g.name" :label="g.name">
            <el-select v-model="categories[g.name]" placeholder="选择标签" clearable filterable allow-create>
              <el-option v-for="item in g.categoryItems" :key="item.categoryName" :label="item.categoryName" :value="item.categoryName" />
            </el-select>
          </el-form-item>
          <el-form-item label="包围盒">
            <span class="mono hint">{{ extent || '上传后自动计算' }}</span>
          </el-form-item>
          <el-form-item label="封面">
            <span class="hint">保存时自动从当前预览视角截取缩略图</span>
          </el-form-item>
        </el-form>
        <div v-if="loading || progress > 0" class="progress-box">
          <el-progress :percentage="progress" :stroke-width="6" />
          <span>{{ progressStage }}</span>
        </div>
        <div class="hint">提示：GLB 支持内嵌材质与贴图；.gltf 需保证外部资源已内嵌，否则预览缺贴图。上传前请先在项目管理页连接数据目录；GLB 会直接写入该目录的 models/files，清理浏览器数据不会丢失。</div>
      </div>
    </div>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="loading" @click="confirm">上传并入库</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.upload-layout {
  display: grid;
  grid-template-columns: 1fr 1.05fr;
  gap: 16px;
}
.preview-col {
  border: 1px solid var(--se-border);
  border-radius: 6px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.preview-canvas {
  width: 100%;
  height: 320px;
  display: block;
  background: #161d27;
}
.preview-tools {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  border-top: 1px solid var(--se-border);
  background: #101720;
}
.progress-box { display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #8fa2b6; }
.form-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
