<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useEditorStore } from '@/stores/editorStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import { askConfirm } from '@/utils/dialog'
import ArrayDialog from './ArrayDialog.vue'
import SaveSceneDialog from '@/components/scene/SaveSceneDialog.vue'
const GenerateDialog = defineAsyncComponent(() => import('@/components/scene/GenerateDialog.vue'))
import PerformancePanel from './PerformancePanel.vue'

const editor = useEditorStore()
const sceneStore = useSceneStore()
const workspace = useWorkspaceStore()

const arrayVisible = ref(false)
const saveVisible = ref(false)
const generateVisible = ref(false)
const gridVisible = ref(true)
const snapEnabled = ref(false)
const snapSteps = [0.5, 1, 2]
const snapStep = ref(1)
const boxSelect = ref(false)
const perfVisible = ref(false)
const canUngroup = computed(() => editor.selectedNodes.length === 1 && Boolean(editor.selectedNodes[0]?.children?.length))
const importInput = ref<HTMLInputElement>()

const MODES = [
  { key: 'translate', label: '平移', icon: 'Rank' },
  { key: 'lift', label: '升降', icon: 'Top' },
  { key: 'rotate', label: '旋转', icon: 'Refresh' },
  { key: 'rotateFree', label: '任意旋转', icon: 'RefreshRight' },
  { key: 'none', label: '取消变换', icon: 'CloseBold' }
] as const

function setMode(mode: (typeof MODES)[number]['key']) {
  editor.transformMode = mode
}

function applySnap() {
  getSceneManager()?.setSnap(snapEnabled.value, snapStep.value)
}

function toggleBoxSelect() {
  boxSelect.value = !boxSelect.value
  getSceneManager()?.setBoxSelectMode(boxSelect.value)
}

function toggleSnap() {
  snapEnabled.value = !snapEnabled.value
  applySnap()
}

function cycleSnapStep() {
  const idx = snapSteps.indexOf(snapStep.value)
  snapStep.value = snapSteps[(idx + 1) % snapSteps.length]
  if (snapEnabled.value) applySnap()
}

watch(
  () => editor.saveRequest,
  (n) => {
    if (n && workspace.connected) saveVisible.value = true
  }
)

function onDuplicate() {
  if (!editor.selectedIds.length) return ElMessage.warning('请先选择对象')
  const ids = editor.duplicateInstances(editor.selectedIds)
  editor.setSelection(ids)
  ElMessage.success(`已复制 ${ids.length} 个对象`)
}

function onGroup() {
  if (editor.selectedIds.length < 2) return ElMessage.warning('至少选择 2 个对象')
  editor.groupInstances(editor.selectedIds)
  ElMessage.success('已打组')
}

function onUngroup() {
  if (editor.selectedIds.length !== 1 || !editor.selectedNodes[0]?.children?.length) return ElMessage.warning('请选择一个组')
  editor.ungroup(editor.selectedIds[0])
  ElMessage.success('已解组')
}

async function onDelete() {
  if (!editor.selectedIds.length) return ElMessage.warning('请先选择对象')
  if (!(await askConfirm(`删除选中的 ${editor.selectedIds.length} 个对象？`, '删除对象'))) return
  editor.removeInstances(editor.selectedIds)
}

async function onClear() {
  if (!(await askConfirm('清空当前场景中的全部对象？该操作不可撤销（已保存的场景不受影响）。', '清空场景'))) return
  editor.newScene()
  ElMessage.success('场景已清空')
}

async function onResetTransform() {
  if (!editor.selectedIds.length) return ElMessage.warning('请先选择对象')
  const manager = getSceneManager()
  editor.selectedNodes.forEach((node) => {
    node.position = [0, 0, 0]
    node.rotation = [0, 0, 0, 'XYZ']
    node.scale = [1, 1, 1]
    manager?.resetTransform(node)
    editor.updateInstance(node.id, { position: node.position, rotation: node.rotation, scale: node.scale })
  })
  ElMessage.success('已重新摆放')
}

function onDownloadJson() {
  sceneStore.downloadScene()
  ElMessage.success('场景 JSON 已导出')
}

function onScreenshot() {
  const manager = getSceneManager()
  if (!manager) return
  const url = manager.screenshot(1600)
  const a = document.createElement('a')
  a.href = url
  a.download = `${editor.currentSceneName || '场景'}.jpg`
  a.click()
  ElMessage.success('截图已下载')
}

function onImport() {
  importInput.value?.click()
}

async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    await sceneStore.importSceneFile(file)
    ElMessage.success(`已导入场景「${file.name}」`)
  } catch (err: any) {
    ElMessage.error(`导入失败：${err?.message || err}`)
  } finally {
    input.value = ''
  }
}

function toggleGrid() {
  gridVisible.value = !gridVisible.value
  getSceneManager()?.setGridVisible(gridVisible.value)
}

async function onFrameAll() {
  const manager = getSceneManager()
  await manager?.awaitReady()
  manager?.frameAll()
}
</script>

<template>
  <div class="editor-toolbar">
    <!-- 左侧：变换 / 视图 -->
    <div class="rail left">
      <div class="rail-group">
        <div class="rail-label">历史</div>
        <el-tooltip content="撤销 Ctrl+Z" placement="right" :show-after="300">
          <button class="rail-btn" :disabled="!editor.canUndo" @click="editor.undo()"><el-icon><RefreshLeft /></el-icon></button>
        </el-tooltip>
        <el-tooltip content="重做 Ctrl+Shift+Z" placement="right" :show-after="300">
          <button class="rail-btn" :disabled="!editor.canRedo" @click="editor.redo()"><el-icon><RefreshRight /></el-icon></button>
        </el-tooltip>
      </div>

      <div class="rail-group">
        <div class="rail-label">变换</div>
        <el-tooltip v-for="m in MODES" :key="m.key" :content="m.label" placement="right" :show-after="300">
          <button
            class="rail-btn"
            :class="{ active: editor.transformMode === m.key }"
            @click="setMode(m.key)"
          >
            <el-icon><component :is="m.icon" /></el-icon>
          </button>
        </el-tooltip>
      </div>

      <div class="rail-group">
        <div class="rail-label">视图</div>
        <el-tooltip content="重新摆放：位置、旋转、缩放归零" placement="right" :show-after="300">
          <button class="rail-btn" :disabled="!editor.selectedIds.length" @click="onResetTransform">
            <el-icon><Guide /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip :content="boxSelect ? '退出框选模式' : '框选模式：左键拖拽框选对象（Shift 追加）'" placement="right" :show-after="300">
          <button class="rail-btn" :class="{ active: boxSelect }" @click="toggleBoxSelect">
            <el-icon><Select /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="性能面板：实例数、DrawCall、几何体与纹理" placement="right" :show-after="300">
          <button class="rail-btn" :class="{ active: perfVisible }" @click="perfVisible = !perfVisible">
            <el-icon><DataLine /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip :content="gridVisible ? '隐藏网格' : '显示网格'" placement="right" :show-after="300">
          <button class="rail-btn" :class="{ active: gridVisible }" @click="toggleGrid">
            <el-icon><Grid /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip :content="snapEnabled ? `网格吸附已开启（步长 ${snapStep}m）` : '开启网格吸附'" placement="right" :show-after="300">
          <button class="rail-btn" :class="{ active: snapEnabled }" @click="toggleSnap">
            <el-icon><Operation /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="切换吸附步长：0.5m / 1m / 2m" placement="right" :show-after="300">
          <button class="rail-btn step-btn" @click="cycleSnapStep">{{ snapStep }}</button>
        </el-tooltip>
        <el-tooltip content="自适应视角：框选全部对象" placement="right" :show-after="300">
          <button class="rail-btn" @click="onFrameAll">
            <el-icon><Aim /></el-icon>
          </button>
        </el-tooltip>
      </div>
    </div>

    <!-- 右侧：保存 / 对象 / 文件 -->
    <div class="rail right">
      <div class="save-block">
        <el-tooltip :content="workspace.connected ? '保存场景：命名、目录、标签与预览图' : '未连接数据目录，保存已禁用。请先在顶部状态条连接目录'" placement="left" :show-after="300">
          <button class="save-btn" :class="{ dirty: editor.dirty }" :disabled="!workspace.connected" @click="saveVisible = true">
            <span v-if="editor.dirty" class="dirty-dot"></span>
            <el-icon><FolderChecked /></el-icon><span>保存</span>
          </button>
        </el-tooltip>
        <!-- <el-tooltip content="手动保存：仅在点击保存按钮时写入场景 JSON 文件" placement="left" :show-after="300">
          <div class="save-status">
            <span>手动</span>
          </div>
        </el-tooltip> -->
      </div>

      <div class="rail-group cols2">
        <div class="rail-label">对象</div>
        <el-tooltip content="复制选中对象" placement="left" :show-after="300">
          <button class="rail-btn" :disabled="!editor.selectedIds.length" @click="onDuplicate">
            <el-icon><CopyDocument /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="阵列复制" placement="left" :show-after="300">
          <button class="rail-btn" :disabled="!editor.selectedIds.length" @click="arrayVisible = true">
            <el-icon><Grid /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="打组：把选中对象合并为一个组" placement="left" :show-after="300">
          <button class="rail-btn" :disabled="editor.selectedIds.length < 2" @click="onGroup">
            <el-icon><FolderAdd /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="解组：拆散当前组" placement="left" :show-after="300">
          <button class="rail-btn" :disabled="!canUngroup" @click="onUngroup">
            <el-icon><FolderRemove /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="删除选中对象" placement="left" :show-after="300">
          <button class="rail-btn danger" :disabled="!editor.selectedIds.length" @click="onDelete">
            <el-icon><Delete /></el-icon>
          </button>
        </el-tooltip>
      </div>

      <div class="rail-group cols2">
        <div class="rail-label">文件</div>
        <el-tooltip content="批量生成：设备室 / 全景车站 / 轨道" placement="left" :show-after="300">
          <button class="rail-btn" @click="generateVisible = true">
            <el-icon><MagicStick /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="打开本地场景 JSON" placement="left" :show-after="300">
          <button class="rail-btn" @click="onImport">
            <el-icon><Upload /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="下载当前场景 JSON" placement="left" :show-after="300">
          <button class="rail-btn" @click="onDownloadJson">
            <el-icon><Download /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="导出当前视角截图" placement="left" :show-after="300">
          <button class="rail-btn" @click="onScreenshot">
            <el-icon><Camera /></el-icon>
          </button>
        </el-tooltip>
        <el-tooltip content="清空当前场景（不影响已保存场景）" placement="left" :show-after="300">
          <button class="rail-btn danger" @click="onClear">
            <el-icon><DeleteFilled /></el-icon>
          </button>
        </el-tooltip>
      </div>
    </div>

    <PerformancePanel v-if="perfVisible" />
    <input ref="importInput" type="file" accept=".json" style="display: none" @change="onImportFile" />
    <ArrayDialog v-model="arrayVisible" />
    <SaveSceneDialog v-model="saveVisible" />
    <GenerateDialog v-if="generateVisible" v-model="generateVisible" />
  </div>
</template>

<style scoped>
.editor-toolbar {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 30;
}
.rail {
  position: absolute;
  top: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: auto;
}
.rail.left {
  left: 8px;
  width: 40px;
}
.rail.right {
  right: 8px;
  width: 68px;
  align-items: stretch;
}
.rail-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 3px;
  border: 1px solid rgba(43, 56, 71, 0.9);
  border-radius: 8px;
  background: rgba(15, 23, 33, 0.86);
  backdrop-filter: blur(6px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);
}
.rail-group.cols2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
}
.rail-label {
  grid-column: 1 / -1;
  text-align: center;
  font-size: 9px;
  line-height: 12px;
  letter-spacing: 2px;
  color: #6f8199;
  padding-bottom: 1px;
}
.rail-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 27px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: rgba(30, 43, 57, 0.9);
  color: #c8d6e5;
  cursor: pointer;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.rail-group.cols2 .rail-btn {
  width: 27px;
}
.rail-btn:hover:not(:disabled) {
  background: #263a4d;
  border-color: #3a5570;
  color: #ffffff;
}
.rail-btn.active {
  background: rgba(255, 159, 26, 0.16);
  border-color: #ff9f1a;
  color: #ffc247;
}
.rail-btn.danger:hover:not(:disabled) {
  background: rgba(255, 107, 107, 0.16);
  border-color: rgba(255, 107, 107, 0.45);
  color: #ff8c8c;
}
.rail-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.rail-btn.step-btn { font-size: 10px; font-weight: 700; color: #8fd0ff; }
.rail-btn :deep(.el-icon) {
  font-size: 13px;
}
.save-block {
  padding: 4px;
  border: 1px solid rgba(255, 178, 36, 0.42);
  border-radius: 8px;
  background: rgba(30, 23, 12, 0.86);
  backdrop-filter: blur(6px);
  box-shadow: 0 4px 16px rgba(255, 159, 26, 0.22);
}
.save-btn {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  height: 31px;
  padding: 0;
  border: 1px solid #ffc247;
  border-radius: 5px;
  background: linear-gradient(135deg, #ffcf5c 0%, #ff9f1a 100%);
  color: #241705;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: filter 0.15s, transform 0.15s;
}
.save-btn:disabled { filter: grayscale(0.7); opacity: 0.5; cursor: not-allowed; transform: none; }
.save-btn:hover:not(:disabled) {
  filter: brightness(1.08);
  transform: translateY(-1px);
}
.save-btn :deep(.el-icon) {
  font-size: 14px;
}
.dirty-dot {
  position: absolute;
  left: 4px;
  top: 4px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #b04a00;
}
.save-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  height: 18px;
  margin-top: 3px;
  border-radius: 4px;
  color: #8fb3d8;
  font-size: 9px;
  white-space: nowrap;
}


</style>
