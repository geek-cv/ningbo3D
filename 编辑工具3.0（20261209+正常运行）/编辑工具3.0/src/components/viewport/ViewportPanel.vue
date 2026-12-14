<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch, computed } from 'vue'
import { ElMessage } from 'element-plus'
import { SceneManager } from '@/three/SceneManager'
import { setSceneManager } from '@/three/sceneManagerRef'
import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'
import { useUiStore } from '@/stores/uiStore'

const editor = useEditorStore()
const modelStore = useModelStore()
const ui = useUiStore()

const container = ref<HTMLDivElement>()
const dragOver = ref(false)
const loading = ref(false)
const loadingLabel = ref('')
const loadingPercent = ref<number | null>(null)
let manager: SceneManager | null = null
let booted = false

const canvasCount = ref(0)
/** 以编辑器实例数或画布实际对象数为准，任一非空即隐藏空场景提示 */
const isEmpty = computed(() => editor.instanceCount === 0 && canvasCount.value === 0)

onMounted(async () => {
  if (!container.value) return
  manager = new SceneManager(container.value, {
    onStructureChange: (count) => (canvasCount.value = count),
    onSelectionChange: (ids) => editor.setSelection(ids),    onTransform: (id, position, rotation, scale) => editor.syncTransformFromViewport(id, position, rotation, scale),
    onBounds: (center, size) => editor.setBoundingBox({ center, size }),
    onLoading: (v) => {
      loading.value = v
    },
    onBuildProgress: (built, total) => {
      if (!total) {
        loadingPercent.value = null
        loadingLabel.value = '正在构建场景…'
        return
      }
      const pct = Math.round((built / total) * 100)
      // 首个模型还在下载/解析时保持不确定进度动画，避免进度条停在 0% 像卡死
      loadingPercent.value = pct > 0 ? pct : null
      loadingLabel.value = pct > 0 ? `正在构建场景 ${built}/${total}` : `正在加载场景模型…（${total} 个实例）`
      // 打开场景/批量生成时全局遮罩仍在，把同一进度同步到全局，避免遮罩文案长时间不变
      if (ui.loading) {
        const globalPercent = Math.max(ui.percent ?? 0, Math.min(94, 30 + Math.round(pct * 0.64)))
        ui.updateLoading(pct > 0 ? `正在构建场景 ${built}/${total}` : '正在加载场景模型…', globalPercent, '三维实例构建中，界面保持响应')
      }
    }
  })
  setSceneManager(manager)
  await syncScene()
  watchScene()
})

async function syncScene() {
  if (!manager) return
  loadingLabel.value = '正在构建场景…'
  loadingPercent.value = null
  await manager.syncScene(editor.instances)
  manager.setSelection(editor.selectedIds)
  manager.setTransformMode(editor.transformMode)
  booted = true
}

let unwatch: (() => void)[] = []
function watchScene() {
  unwatch.push(
    watch(
      () => editor.structureVersion,
      async () => {
        if (!booted) return
        await syncScene()
      }
    ),
    watch(
      () => editor.selectedIds,
      (ids) => manager?.setSelection(ids),
      { deep: true }
    ),
    watch(
      () => editor.transformMode,
      (mode) => manager?.setTransformMode(mode)
    )
  )
}

function onDragOver(e: DragEvent) {
  if (!e.dataTransfer) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
  dragOver.value = true
}

function onDragLeave() {
  dragOver.value = false
}

function onDrop(e: DragEvent) {
  e.preventDefault()
  dragOver.value = false
  const modelId = e.dataTransfer?.getData('application/x-model-id') || e.dataTransfer?.getData('text/plain')
  if (!modelId) return
  if (!modelStore.getModel(modelId)) return
  const point = manager?.getGroundPoint(e.clientX, e.clientY) || [0, 0, 0]
  const inst = editor.addInstance(modelId, point as [number, number, number])
  if (inst) {
    editor.setSelection([inst.id])
    ElMessage.success(`「${inst.name}」已加入场景`)
  }
}

function onDoubleClickViewport() {
  // 双击空白处聚焦选中对象
  if (editor.selectedIds.length === 1) manager?.focusInstance(editor.selectedIds[0])
}

onBeforeUnmount(() => {
  unwatch.forEach((fn) => fn())
  manager?.dispose()
  setSceneManager(null)
  manager = null
})

defineExpose({ manager })
</script>

<template>
  <div class="viewport-shell">
    <div
      ref="container"
      class="viewport"
      :class="{ 'drag-over': dragOver }"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
      @dblclick="onDoubleClickViewport"
    ></div>

    <div class="overlay-top-left">
      <div class="tip-chip">左键旋转 · 滚轮缩放 · 右键平移 · 拖拽模型入场景</div>
    </div>

    <div v-if="isEmpty" class="empty-overlay">
      <div class="empty-card">
        <el-icon :size="30"><Box /></el-icon>
        <div class="t1">场景为空</div>
        <div class="t2">从左侧模型库拖入模型，或使用工具栏「批量生成」快速搭建设备室 / 车站 / 轨道场景</div>
      </div>
    </div>

    <div v-if="loading" class="loading-overlay">
      <div class="loading-box">
        <div class="spinner"></div>
        <div class="loading-body">
          <div class="loading-line">
            <span>{{ loadingLabel || '正在加载模型…' }}</span>
            <span v-if="loadingPercent !== null" class="loading-percent">{{ loadingPercent }}%</span>
          </div>
          <div class="loading-track">
            <i
              v-if="loadingPercent !== null"
              class="loading-bar"
              :style="{ width: `${loadingPercent}%` }"
            ></i>
            <i v-else class="loading-bar loading-bar-indeterminate"></i>
          </div>
        </div>
      </div>
    </div>

    <div class="viewport-footer">
      <span>实例 {{ editor.instanceCount }}</span>
      <span>模型缓存 {{ modelStore.models.length }}</span>
      <span v-if="editor.selectedIds.length">已选 {{ editor.selectedIds.length }}</span>
    </div>
  </div>
</template>

<style scoped>
.viewport-shell {
  position: relative;
  flex: 1;
  min-height: 0;
  border: 1px solid var(--se-border);
  border-radius: var(--se-radius);
  overflow: hidden;
  background: #10161f;
}
.viewport {
  width: 100%;
  height: 100%;
}
.overlay-top-left {
  position: absolute;
  bottom: 26px;
  left: 10px;
  pointer-events: none;
}
.tip-chip {
  background: rgba(10, 15, 22, 0.72);
  border: 1px solid rgba(74, 163, 255, 0.25);
  color: #9fb6cc;
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 3px;
}
.empty-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.empty-card {
  text-align: center;
  color: #8296ac;
  padding: 18px 26px;
  border: 1px dashed rgba(120, 145, 170, 0.3);
  border-radius: 8px;
  background: rgba(14, 20, 28, 0.55);
}
.empty-card .t1 {
  margin-top: 6px;
  font-size: 14px;
  color: #d6e0ec;
}
.empty-card .t2 {
  margin-top: 4px;
  font-size: 11px;
  max-width: 320px;
  line-height: 1.7;
}
.loading-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(9, 13, 19, 0.45);
  pointer-events: none;
}
.loading-box {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 230px;
  background: rgba(12, 18, 26, 0.92);
  border: 1px solid var(--se-border);
  border-radius: 10px;
  padding: 8px 14px;
  font-size: 11px;
  color: #c8d6e6;
}
.loading-body {
  flex: 1;
  min-width: 0;
}
.loading-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.loading-percent {
  color: var(--se-accent);
  font-variant-numeric: tabular-nums;
}
.loading-track {
  position: relative;
  height: 3px;
  margin-top: 6px;
  border-radius: 2px;
  background: rgba(111, 141, 170, 0.22);
  overflow: hidden;
}
.loading-bar {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: linear-gradient(110deg, #ffc53d 0%, #ffe6a8 45%, #ffc53d 90%);
  background-size: 220% 100%;
  transition: width 0.2s ease;
  animation: bar-sheen 1.6s linear infinite;
}
.loading-bar-indeterminate {
  width: 38%;
  animation: loading-slide 1.1s ease-in-out infinite, bar-sheen 1.6s linear infinite;
}
@keyframes loading-slide {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(290%);
  }
}
@keyframes bar-sheen {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -120% 0;
  }
}
.spinner {
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid rgba(255, 197, 61, 0.3);
  border-top-color: var(--se-accent);
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.viewport-footer {
  position: absolute;
  left: 10px;
  bottom: 8px;
  display: flex;
  gap: 14px;
  font-size: 10px;
  color: #6f8199;
  pointer-events: none;
}
</style>
