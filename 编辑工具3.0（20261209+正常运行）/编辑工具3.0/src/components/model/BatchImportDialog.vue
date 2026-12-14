<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { PreviewRenderer } from '@/three/PreviewRenderer'
import { useModelStore } from '@/stores/modelStore'
import { useUiStore } from '@/stores/uiStore'

const visible = defineModel<boolean>({ default: false })
const store = useModelStore()
const ui = useUiStore()
const canvasRef = ref<HTMLCanvasElement>()
const files = ref<File[]>([])
const running = ref(false)
const results = ref<{ name: string; ok: boolean; reason: string }[]>([])
let preview: PreviewRenderer | null = null

async function ensurePreview() {
  await nextTick()
  if (!preview && canvasRef.value) preview = new PreviewRenderer(canvasRef.value)
}

function onFiles(e: Event) {
  const input = e.target as HTMLInputElement
  const list = Array.from(input.files || []).filter((f) => /\.(glb|gltf)$/i.test(f.name))
  files.value = list
  results.value = []
  if (list.length !== (input.files?.length || 0)) ElMessage.warning('已过滤非 GLB/GLTF 文件')
}

async function run() {
  if (!files.value.length) return ElMessage.warning('请先选择多个 GLB/GLTF 文件')
  running.value = true
  results.value = []
  await ensurePreview()
  const existingCount = store.models.length
  await ui.withLoading(`正在批量导入 ${files.value.length} 个模型…`, async () => {
    for (const file of files.value) {
      const url = URL.createObjectURL(file)
      try {
        const renderer = preview!
        await renderer.load(url, { rotate: false })
        const box = renderer.getBoundingBox()
        const cover = renderer.captureCover(480)
        const name = file.name.replace(/\.(glb|gltf)$/i, '')
        await store.addUploadedModel({
          file,
          name,
          categories: {},
          cover,
          boundingBox: box,
          hasAnimation: renderer.hasAnimation,
          hasTexture: renderer.hasTexture
        })
        results.value.push({ name, ok: true, reason: `动画：${renderer.hasAnimation ? '有' : '无'} · 贴图：${renderer.hasTexture ? '有' : '无'}` })
      } catch (e: any) {
        results.value.push({ name: file.name, ok: false, reason: e?.message || String(e) })
      } finally {
        URL.revokeObjectURL(url)
      }
    }
  })
  running.value = false
  const added = store.models.length - existingCount
  ElMessage.success(`批量导入完成：新增 ${added} 个，失败 ${results.value.filter((r) => !r.ok).length} 个`)
}

onBeforeUnmount(() => preview?.dispose())
</script>

<template>
  <el-dialog v-model="visible" title="批量导入模型" width="min(640px, 94vw)" append-to-body>
    <div class="batch-body">
      <input type="file" accept=".glb,.gltf" multiple @change="onFiles" />
      <div class="hint">支持一次选择多个 GLB/GLTF；导入时自动解析包围盒、动画与贴图，失败项会单独标注原因。</div>
      <div v-if="files.length" class="file-list">已选择 {{ files.length }} 个文件</div>
      <el-table v-if="results.length" :data="results" size="small" max-height="260">
        <el-table-column prop="name" label="文件" min-width="180" />
        <el-table-column label="结果" width="80">
          <template #default="{ row }">
            <el-tag :type="row.ok ? 'success' : 'danger'" size="small">{{ row.ok ? '成功' : '失败' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="reason" label="校验 / 原因" min-width="220" />
      </el-table>
      <canvas ref="canvasRef" class="hidden-preview"></canvas>
    </div>
    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
      <el-button type="primary" :loading="running" :disabled="!files.length" @click="run">开始导入</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.batch-body { display: flex; flex-direction: column; gap: 10px; }
.hint { font-size: 11px; color: var(--se-text-dim); line-height: 18px; }
.file-list { font-size: 12px; color: #a8d3ff; }
.hidden-preview { width: 256px; height: 256px; position: absolute; left: -9999px; top: 0; }
</style>
