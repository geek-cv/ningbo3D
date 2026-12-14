<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { askConfirm, askInput } from '@/utils/dialog'
import { useSceneStore } from '@/stores/sceneStore'
import { useEditorStore } from '@/stores/editorStore'
import { useUiStore } from '@/stores/uiStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import { FALLBACK_COVER, formatTime, resolveAssetUrl } from '@/utils/common'
import type { SceneRecord } from '@/types'
import SaveSceneDialog from './SaveSceneDialog.vue'

const store = useSceneStore()
const editor = useEditorStore()
const ui = useUiStore()

const saveVisible = ref(false)
const newFolderName = ref('')
const openingId = ref('')

function coverOf(r: { cover?: string }) {
  return resolveAssetUrl(r.cover)
}
function onCoverError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img.src !== FALLBACK_COVER) img.src = FALLBACK_COVER
}

const rootTree = computed(() => [
  {
    label: '根目录',
    value: '',
    children: store.folderTree()
  }
])

async function open(record: SceneRecord) {
  openingId.value = record.id
  try {
    // Loading 覆盖「读取场景数据 + 模型加载 + 场景重建」全过程
    await ui.withLoading(`正在打开场景「${record.name}」…`, async () => {
      await store.openScene(record)
      await nextTick()
      await getSceneManager()?.awaitReady()
    })
    ElMessage.success(`已打开场景「${record.name}」`)
    getSceneManager()?.frameAll()
  } catch (e: any) {
    ElMessage.error(`打开失败：${e?.message || e}`)
  } finally {
    openingId.value = ''
  }
}

async function onNewFolder() {
  const value = await askInput('新建目录（支持 a/b 多级）', '新建场景目录', {
    inputValue: newFolderName.value,
    inputPattern: /\S+/,
    inputErrorMessage: '目录名称不能为空'
  })
  if (value === null) return
  const base = store.activeFolder ? `${store.activeFolder}/` : ''
  store.createFolder(base + value.trim())
  ElMessage.success('目录已创建')
}

async function onRemoveFolder(path: string) {
  if (!(await askConfirm(`删除目录「${path}」及其内部场景？此操作不可恢复。`, '删除目录'))) return
  await store.deleteFolder(path)
  ElMessage.success('目录已删除')
}

async function onRenameFolder(path: string) {
  const value = await askInput('新的目录名称', '重命名目录', { inputValue: path.split('/').pop() })
  if (!value || !value.trim()) return
  const prefix = path.split('/').slice(0, -1).join('/')
  const next = prefix ? `${prefix}/${value.trim()}` : value.trim()
  await store.renameFolder(path, next)
  ElMessage.success('目录已重命名')
}

async function onDeleteRecord(record: SceneRecord) {
  if (!(await askConfirm(`删除场景「${record.name}」？`, '删除场景'))) return
  await store.deleteRecords([record.id])
  ElMessage.success('场景已删除')
}

async function onRenameRecord(record: SceneRecord) {
  const value = await askInput('场景名称', '重命名场景', { inputValue: record.name, inputPattern: /\S+/ })
  if (value === null) return
  await store.renameRecord(record.id, value)
  ElMessage.success('场景已重命名')
}

async function onDuplicate(record: SceneRecord) {
  await store.duplicateRecords([record.id])
  ElMessage.success('场景已复制')
}

async function onMove(record: SceneRecord) {
  const value = await askInput('目标目录（留空表示根目录，多级用 / 分隔）', '移动场景', {
    inputValue: record.folder
  })
  if (value === null) return
  await store.moveRecords([record.id], value.trim())
  ElMessage.success('已移动')
}

function onDownload(record: SceneRecord) {
  if (!record.data) {
    // 示例场景尚未加载时先拉取
    ui.withLoading('正在读取场景数据…', () => store.openScene(record)).then(() => {
      store.downloadScene(record)
      ElMessage.success('场景 JSON 已下载')
    })
    return
  }
  store.downloadScene(record)
  ElMessage.success('场景 JSON 已下载')
}

async function onImport(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    await ui.withLoading('正在导入本地场景…', () => store.importSceneFile(file))
    ElMessage.success('已导入本地场景')
  } catch (err: any) {
    ElMessage.error(`导入失败：${err?.message || err}`)
  } finally {
    input.value = ''
  }
}
</script>

<template>
  <div class="scene-library">
    <div class="lib-toolbar">
      <el-tooltip content="保存当前场景" placement="bottom" :show-after="300">
        <el-button size="small" @click="saveVisible = true"><el-icon><FolderAdd /></el-icon></el-button>
      </el-tooltip>
      <el-tooltip content="新建场景目录" placement="bottom" :show-after="300">
        <el-button size="small" @click="onNewFolder"><el-icon><Plus /></el-icon></el-button>
      </el-tooltip>
      <el-tooltip content="导入本地场景 JSON" placement="bottom" :show-after="300">
        <label class="import-btn">
          <el-icon><Upload /></el-icon>
          <input type="file" accept=".json" style="display: none" @change="onImport" />
        </label>
      </el-tooltip>
    </div>

    <div class="folder-tree">
      <el-tree
        :data="rootTree"
        node-key="value"
        :props="{ label: 'label', children: 'children' }"
        highlight-current
        :default-expanded-keys="['']"
        @node-click="(data: any) => (store.activeFolder = data.value)"
      >
        <template #default="{ node, data }">
          <div class="tree-row">
            <span class="tree-label">{{ data.label }}</span>
            <span class="tree-ops" v-if="data.value">
              <el-icon @click.stop="onRenameFolder(data.value)"><EditPen /></el-icon>
              <el-icon @click.stop="onRemoveFolder(data.value)"><Delete /></el-icon>
            </span>
          </div>
        </template>
      </el-tree>
    </div>

    <div class="scene-tools">
      <el-input v-model="store.keywords" size="small" placeholder="搜索场景名称 / 标签" clearable />
    </div>

    <div class="scene-grid">
      <div v-for="r in store.visibleRecords" :key="r.id" class="scene-card" @click="open(r)">
        <img :src="coverOf(r)" :alt="r.name" loading="lazy" @error="onCoverError" />
        <div class="meta">
          <div class="name" :title="r.name">
            <el-icon v-if="openingId === r.id" class="is-loading"><Loading /></el-icon>
            {{ r.name }}
          </div>
          <div class="sub">
            <span>{{ r.folder ? `/${r.folder}` : '根目录' }}</span>
            <span>{{ formatTime(r.updatedAt).slice(5, 16) }}</span>
          </div>
          <div class="card-ops" @click.stop>
            <span title="下载 JSON" @click="onDownload(r)"><el-icon><Download /></el-icon></span>
            <span title="重命名" @click="onRenameRecord(r)"><el-icon><EditPen /></el-icon></span>
            <span title="复制" @click="onDuplicate(r)"><el-icon><CopyDocument /></el-icon></span>
            <span title="移动" @click="onMove(r)"><el-icon><Rank /></el-icon></span>
            <span title="删除" @click="onDeleteRecord(r)"><el-icon><Delete /></el-icon></span>
          </div>
        </div>
      </div>
      <div v-if="!store.visibleRecords.length" class="empty-tip">
        <div>该目录暂无场景</div>
        <div>点击「保存当前」把视口场景存入场景库</div>
      </div>
    </div>

    <div class="lib-footer">
      <span>共 {{ store.records.length }} 个场景</span>
      <span>{{ store.activeFolder ? `当前目录 /${store.activeFolder}` : '根目录' }}</span>
    </div>

    <SaveSceneDialog v-model="saveVisible" />
  </div>
</template>

<style scoped>
.scene-library {
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.lib-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px;
  border-bottom: 1px solid var(--se-border);
}
.lib-toolbar .el-button {
  margin-left: 0;
  flex: 0 0 auto;
}
.import-btn {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: var(--el-button-bg-color, transparent);
  cursor: pointer;
  color: var(--se-text);
  transition: background 0.15s, border-color 0.15s;
}
.import-btn:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.folder-tree {
  max-height: 132px;
  overflow: auto;
  padding: 4px 6px;
  border-bottom: 1px dashed var(--se-border);
  flex: 0 0 auto;
}
.tree-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  font-size: 11px;
}
.tree-ops {
  display: flex;
  gap: 6px;
  color: var(--se-text-dim);
}
.scene-tools {
  padding: 6px;
  flex: 0 0 auto;
}
.scene-grid {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 6px 6px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-auto-rows: max-content;
  align-items: start;
  gap: 6px;
  align-content: start;
}
.card-ops {
  display: flex;
  gap: 8px;
  margin-top: 3px;
  color: var(--se-text-dim);
  font-size: 11px;
}
.card-ops span:hover {
  color: var(--se-accent);
}
.scene-card .meta .name {
  display: flex;
  align-items: center;
  gap: 4px;
}
.lib-footer {
  flex: 0 0 auto;
  display: flex;
  justify-content: space-between;
  padding: 4px 8px;
  border-top: 1px solid var(--se-border);
  font-size: 10px;
  color: var(--se-text-dim);
}
</style>
