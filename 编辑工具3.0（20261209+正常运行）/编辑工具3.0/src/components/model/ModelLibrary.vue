<script setup lang="ts">
import { ref, computed, defineAsyncComponent } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useModelStore } from '@/stores/modelStore'
import { useEditorStore } from '@/stores/editorStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import { FALLBACK_COVER, resolveAssetUrl } from '@/utils/common'
const ModelUploadDialog = defineAsyncComponent(() => import('./ModelUploadDialog.vue'))
const BatchImportDialog = defineAsyncComponent(() => import('./BatchImportDialog.vue'))
const ModelEditDialog = defineAsyncComponent(() => import('./ModelEditDialog.vue'))
import CategoryManagerDialog from './CategoryManagerDialog.vue'

const store = useModelStore()
const editor = useEditorStore()
const workspace = useWorkspaceStore()

const uploadVisible = ref(false)
const batchVisible = ref(false)
const editVisible = ref(false)
const categoryVisible = ref(false)

function onCoverError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img.src !== FALLBACK_COVER) img.src = FALLBACK_COVER
}
const editingId = ref('')
const batchMode = ref(false)
const checked = ref<string[]>([])
const relinkInput = ref<HTMLInputElement>()
const relinkTarget = ref('')

function onRelink(id: string) {
  relinkTarget.value = id
  relinkInput.value?.click()
}

async function onRelinkFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !relinkTarget.value) return
  try {
    await store.relinkModelFile(relinkTarget.value, file)
    ElMessage.success('模型文件已重新关联')
  } catch (err: any) {
    ElMessage.error(`重新关联失败：${err?.message || err}`)
  } finally {
    input.value = ''
    relinkTarget.value = ''
  }
}

const currentGroup = computed(() => store.categoryGroups.find((g) => g.name === store.activeGroup) || store.categoryGroups[0])
const total = computed(() => store.filteredModels.length)

function onDragStart(e: DragEvent, id: string) {
  if (!e.dataTransfer) return
  e.dataTransfer.setData('application/x-model-id', id)
  e.dataTransfer.setData('text/plain', id)
  e.dataTransfer.effectAllowed = 'copy'
}

function addToScene(id: string) {
  const target = getSceneManager()?.getCameraState()
  const position = target ? [target.target[0], 0, target.target[2]] : ([0, 0, 0] as [number, number, number])
  const inst = editor.addInstance(id, position as [number, number, number])
  if (inst) {
    editor.setSelection([inst.id])
    ElMessage.success(`「${inst.name}」已加入场景`)
  }
}

function openEdit(id: string) {
  if (batchMode.value) return
  editingId.value = id
  editVisible.value = true
}

async function removeChecked() {
  if (!checked.value.length) return ElMessage.warning('请先勾选要删除的模型')
  await ElMessageBox.confirm(`删除 ${checked.value.length} 个模型？所有引用它们的场景中这些模型会消失。`, '批量删除模型', { type: 'warning' })
  await store.removeModels(checked.value)
  checked.value = []
  ElMessage.success('已批量删除')
}

function toggleCheck(id: string) {
  checked.value = checked.value.includes(id) ? checked.value.filter((x) => x !== id) : [...checked.value, id]
}

function onSearch() {
  // 计算属性自动刷新，无需额外处理
}
</script>

<template>
  <div class="model-library">
    <div class="lib-toolbar">
      <el-input v-model="store.search" size="small" placeholder="搜索模型名称 / ID" clearable @input="onSearch">
        <template #prefix><el-icon><Search /></el-icon></template>
      </el-input>
      <el-tooltip :content="workspace.connected ? '上传模型文件' : '未连接数据目录，上传已禁用'" placement="bottom" :show-after="300">
        <el-button size="small" :disabled="!workspace.connected" @click="uploadVisible = true"><el-icon><UploadFilled /></el-icon></el-button>
      </el-tooltip>
      <el-tooltip content="批量导入多个 GLB 并校验" placement="bottom" :show-after="300">
        <el-button size="small" :disabled="!workspace.connected" @click="batchVisible = true"><el-icon><FolderAdd /></el-icon></el-button>
      </el-tooltip>
      <el-tooltip content="分类管理：分组与标签" placement="bottom" :show-after="300">
        <el-button size="small" @click="categoryVisible = true"><el-icon><Collection /></el-icon></el-button>
      </el-tooltip>
      <el-tooltip :content="batchMode ? '退出批量选择' : '批量选择模型'" placement="bottom" :show-after="300">
        <el-button size="small" :type="batchMode ? 'warning' : 'default'" @click="batchMode = !batchMode">
          <el-icon><Operation /></el-icon>
        </el-button>
      </el-tooltip>
    </div>

    <div class="group-tabs">
      <span
        v-for="g in store.categoryGroups"
        :key="g.name"
        class="group-tab"
        :class="{ active: g.name === (currentGroup?.name || '') }"
        @click="store.setActiveGroup(g.name)"
        >{{ g.name }}</span
      >
    </div>

    <div class="chips" v-if="currentGroup">
      <span class="chip" :class="{ active: store.activeItem === '全部' }" @click="store.setActiveItem('全部')">全部</span>
      <span
        v-for="item in currentGroup.categoryItems"
        :key="item.categoryName"
        class="chip"
        :class="{ active: store.activeItem === item.categoryName }"
        @click="store.setActiveItem(item.categoryName)"
        >{{ item.categoryName }}</span
      >
    </div>

    <div class="grid-wrap">
      <div class="card-grid" v-if="total">
        <div
          v-for="m in store.filteredModels"
          :key="m.id"
          class="model-card"
          draggable="true"
          @dragstart="onDragStart($event, m.id)"
          @dblclick="openEdit(m.id)"
        >
          <img class="cover" :src="resolveAssetUrl(m.cover)" :alt="m.name" loading="lazy" @error="onCoverError" />
          <div v-if="m.missing" class="missing-badge">GLB 文件缺失</div>
          <div class="meta">
            <div class="name" :title="`${m.name}（${m.id}）`">{{ m.name }}</div>
            <div class="id">{{ m.id }}</div>
          </div>
          <div class="hover-actions">
            <el-tooltip content="加入当前场景" placement="top" :show-after="300">
              <div class="icon-btn" @click.stop="addToScene(m.id)"><el-icon><Plus /></el-icon></div>
            </el-tooltip>
            <el-tooltip content="编辑模型配置" placement="top" :show-after="300">
              <div class="icon-btn" @click.stop="openEdit(m.id)"><el-icon><Setting /></el-icon></div>
            </el-tooltip>
            <el-tooltip v-if="m.missing" content="重新关联本地 GLB 文件" placement="top" :show-after="300">
              <div class="icon-btn" @click.stop="onRelink(m.id)"><el-icon><Link /></el-icon></div>
            </el-tooltip>
            <el-tooltip :content="checked.includes(m.id) ? '取消勾选' : '勾选以便批量操作'" placement="top" :show-after="300">
              <div class="icon-btn" :class="{ checked: checked.includes(m.id) }" @click.stop="toggleCheck(m.id)">
                <el-icon><Check /></el-icon>
              </div>
            </el-tooltip>
          </div>
        </div>
      </div>
      <div v-else class="empty-tip">
        <el-icon :size="22"><Search /></el-icon>
        <div>没有匹配的模型</div>
      </div>
    </div>

    <div class="lib-footer">
      <span>共 {{ total }} 个模型 · 拖拽入视口</span>
      <span v-if="checked.length" class="checked-actions">
        已选 {{ checked.length }}
        <el-button link type="danger" size="small" @click="removeChecked">删除</el-button>
      </span>
    </div>

    <input ref="relinkInput" type="file" accept=".glb,.gltf" style="display: none" @change="onRelinkFile" />
    <ModelUploadDialog v-model="uploadVisible" />
    <BatchImportDialog v-model="batchVisible" />
    <ModelEditDialog v-model="editVisible" :model-id="editingId" />
    <CategoryManagerDialog v-if="categoryVisible" v-model="categoryVisible" />
  </div>
</template>

<style scoped>
.model-library {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.lib-toolbar {
  display: flex;
  gap: 4px;
  padding: 6px;
  border-bottom: 1px solid var(--se-border);
}
.lib-toolbar :deep(.el-input) {
  flex: 1;
}
.group-tabs {
  display: flex;
  gap: 4px;
  padding: 6px 6px 0;
  overflow-x: auto;
  flex: 0 0 auto;
}
.group-tab {
  white-space: nowrap;
  padding: 3px 8px;
  font-size: 11px;
  border-radius: 3px;
  color: var(--se-text-dim);
  cursor: pointer;
  border-bottom: 2px solid transparent;
}
.group-tab.active {
  color: #ffd873;
  border-bottom-color: var(--se-accent);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px;
  max-height: 78px;
  overflow: auto;
}
.chip {
  padding: 2px 8px;
  font-size: 10px;
  border-radius: 10px;
  border: 1px solid var(--se-border);
  cursor: pointer;
  color: var(--se-text-dim);
  background: #131a23;
}
.chip.active {
  border-color: rgba(74, 163, 255, 0.7);
  color: #a8d3ff;
  background: rgba(74, 163, 255, 0.12);
}
.grid-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 6px;
}
.missing-badge { position: absolute; left: 4px; bottom: 38px; padding: 1px 5px; border-radius: 3px; background: rgba(160, 52, 52, 0.82); color: #ffd6d6; font-size: 9px; }
.model-card {
  position: relative;
}
.hover-actions {
  position: absolute;
  top: 3px;
  right: 3px;
  display: none;
  gap: 2px;
}
.model-card:hover .hover-actions {
  display: flex;
}
.icon-btn {
  width: 19px;
  height: 19px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 3px;
  background: rgba(10, 15, 22, 0.82);
  color: #cfe0f3;
  cursor: pointer;
  font-size: 11px;
}
.icon-btn:hover {
  background: rgba(255, 197, 61, 0.6);
  color: #101720;
}
.icon-btn.checked {
  background: rgba(74, 163, 255, 0.7);
}
.lib-footer {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  border-top: 1px solid var(--se-border);
  font-size: 10px;
  color: var(--se-text-dim);
}
</style>
