<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useSceneStore } from '@/stores/sceneStore'
import { useProjectStore } from '@/stores/projectStore'
import { useEditorStore } from '@/stores/editorStore'
import { useUiStore } from '@/stores/uiStore'
import { FALLBACK_COVER, formatTime, humanSize, resolveAssetUrl } from '@/utils/common'
import type { SceneRecord } from '@/types'
import ManagePager from './ManagePager.vue'

const emit = defineEmits<{ (e: 'open', payload: { projectId: string; sceneId: string }): void }>()

const store = useSceneStore()
const projectStore = useProjectStore()
const editor = useEditorStore()
const ui = useUiStore()

const keyword = ref('')
const folder = ref('')
const layout = ref<'card' | 'list'>('card')
const treeRef = ref()

const backupVisible = ref(false)
const backupTarget = ref<SceneRecord | null>(null)
const backups = ref<{ name: string; size: number; lastModified: number }[]>([])
const backupLoading = ref(false)

const treeData = computed(() => [
  {
    label: '根目录',
    value: '',
    children: store.folderTree()
  }
])

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return store.records
    .filter((r) => {
      if (folder.value) {
        const f = r.folder || ''
        if (!(f === folder.value || f.startsWith(`${folder.value}/`))) return false
      }
      if (kw && !`${r.name} ${r.description || ''} ${(r.tags || []).join(' ')}`.toLowerCase().includes(kw)) return false
      return true
    })
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
})

const page = ref(1)
const pageSize = ref(20)
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
watch([keyword, folder, layout], () => {
  page.value = 1
})
watch(
  () => filtered.value.length,
  (total) => {
    const max = Math.max(1, Math.ceil(total / pageSize.value))
    if (page.value > max) page.value = max
  }
)

function coverUrl(r: SceneRecord) {
  return resolveAssetUrl(r.cover)
}

function onCoverError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img.src !== FALLBACK_COVER) img.src = FALLBACK_COVER
}

function open(r: SceneRecord) {
  emit('open', { projectId: store.projectId || projectStore.currentId, sceneId: r.id })
}

async function onRename(r: SceneRecord) {
  const { value } = await ElMessageBox.prompt('场景名称', '重命名场景', { inputValue: r.name, inputPattern: /\S+/ })
  await store.renameRecord(r.id, value)
  ElMessage.success('场景已重命名')
}

async function onCopy(r: SceneRecord) {
  await ui.withLoading('正在复制场景…', () => store.duplicateRecords([r.id]))
  ElMessage.success('场景已复制')
}

async function onMove(r: SceneRecord) {
  const { value } = await ElMessageBox.prompt('目标目录（留空表示根目录，多级用 / 分隔）', '移动场景', { inputValue: r.folder })
  await store.moveRecords([r.id], value.trim())
  ElMessage.success('已移动')
}

async function onDelete(r: SceneRecord) {
  await ElMessageBox.confirm(`删除场景「${r.name}」？此操作不可恢复。`, '删除场景', { type: 'warning' })
  await store.deleteRecords([r.id])
  ElMessage.success('场景已删除')
}

async function openBackups(r: SceneRecord) {
  backupTarget.value = r
  backupVisible.value = true
  backupLoading.value = true
  try {
    backups.value = await store.listBackups(r.id)
  } finally {
    backupLoading.value = false
  }
}

async function restoreBackup(item: { name: string }) {
  if (!backupTarget.value) return
  await ElMessageBox.confirm(`恢复到备份「${item.name}」？当前版本会先自动备份一次。`, '恢复上一版本', { type: 'warning' })
  await ui.withLoading('正在恢复场景历史版本…', () => store.restoreBackup(backupTarget.value!.id, item.name))
  backups.value = await store.listBackups(backupTarget.value.id)
  ElMessage.success('已恢复历史版本')
}

async function deleteBackup(item: { name: string }) {
  if (!backupTarget.value) return
  await ElMessageBox.confirm(`删除备份「${item.name}」？`, '删除备份', { type: 'warning' })
  await store.deleteBackup(backupTarget.value.id, item.name)
  backups.value = await store.listBackups(backupTarget.value.id)
  ElMessage.success('备份已删除')
}

async function onDownload(r: SceneRecord) {
  await ui.withLoading('正在读取场景数据…', async () => {
    if (!r.data) await store.openScene(r)
  })
  store.downloadScene(r)
  ElMessage.success('场景 JSON 已下载')
}

async function onNewFolder() {
  const { value } = await ElMessageBox.prompt('新建目录（支持 a/b 多级）', '新建场景目录', {
    inputPattern: /\S+/,
    inputErrorMessage: '目录名称不能为空'
  })
  const base = folder.value ? `${folder.value}/` : ''
  store.createFolder(base + value.trim())
  ElMessage.success('目录已创建')
}

async function onRenameFolder() {
  if (!folder.value) return ElMessage.warning('请在左侧选择要重命名的目录')
  const { value } = await ElMessageBox.prompt('新的目录名称', '重命名目录', { inputValue: folder.value.split('/').pop() })
  if (!value.trim()) return
  const prefix = folder.value.split('/').slice(0, -1).join('/')
  const next = prefix ? `${prefix}/${value.trim()}` : value.trim()
  await store.renameFolder(folder.value, next)
  folder.value = next
  ElMessage.success('目录已重命名')
}

async function onDeleteFolder() {
  if (!folder.value) return ElMessage.warning('请在左侧选择要删除的目录')
  await ElMessageBox.confirm(`删除目录「${folder.value}」及其内部场景？此操作不可恢复。`, '删除目录', { type: 'warning' })
  await store.deleteFolder(folder.value)
  folder.value = ''
  ElMessage.success('目录已删除')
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
  <div class="scene-manage">
    <div class="module-head">
      <div class="head-info">
        <span class="project-tag">当前项目：{{ projectStore.current?.name }}</span>
        <span class="stat">场景 {{ store.records.length }}</span>
        <span class="stat">目录 {{ store.folders.length }}</span>
        <span class="stat" v-if="editor.dirty">编辑页有未保存修改</span>
      </div>
      <div class="head-actions">
        <label class="import-btn">
          <el-icon><Upload /></el-icon>导入 JSON
          <input type="file" accept=".json" style="display: none" @change="onImport" />
        </label>
        <el-button type="primary" size="small" @click="onNewFolder"><el-icon><Plus /></el-icon>新建目录</el-button>
      </div>
    </div>

    <div class="scene-layout">
      <aside class="folder-col">
        <div class="folder-title">
          <span>场景目录</span>
          <span class="folder-ops">
            <el-tooltip content="重命名选中目录" placement="top">
              <el-icon :class="{ disabled: !folder }" @click="onRenameFolder"><EditPen /></el-icon>
            </el-tooltip>
            <el-tooltip content="删除选中目录" placement="top">
              <el-icon :class="{ disabled: !folder }" @click="onDeleteFolder"><Delete /></el-icon>
            </el-tooltip>
          </span>
        </div>
        <el-tree
          ref="treeRef"
          :data="treeData"
          node-key="value"
          :props="{ label: 'label', children: 'children' }"
          :current-node-key="folder"
          highlight-current
          default-expand-all
          @node-click="(n: any) => (folder = n.value)"
        />
      </aside>

      <section class="scene-main">
        <div class="module-toolbar">
          <el-input v-model="keyword" placeholder="按场景名称 / 标签 / 描述检索…" clearable class="search">
            <template #prefix><el-icon><Search /></el-icon></template>
          </el-input>
          <span class="folder-hint">{{ folder || '全部目录' }}</span>
          <div class="layout-toggle">
            <el-tooltip content="卡片式" placement="top">
              <span :class="{ active: layout === 'card' }" @click="layout = 'card'"><el-icon><Grid /></el-icon></span>
            </el-tooltip>
            <el-tooltip content="列表式" placement="top">
              <span :class="{ active: layout === 'list' }" @click="layout = 'list'"><el-icon><List /></el-icon></span>
            </el-tooltip>
          </div>
          <span class="count">共 {{ filtered.length }} 个场景</span>
        </div>

        <div v-if="layout === 'card'" class="scene-grid scroll-y">
          <div v-for="r in paged" :key="r.id" class="scene-card" @dblclick="open(r)">
            <div class="cover-wrap">
              <img :src="coverUrl(r)" :alt="r.name" loading="lazy" @error="onCoverError" />
              <span class="folder-badge">{{ r.folder || '根目录' }}</span>
            </div>
            <div class="card-body">
              <div class="name" :title="r.name">{{ r.name }}</div>
              <div class="tags">
                <span v-for="t in r.tags" :key="t" class="chip">{{ t }}</span>
                <span v-if="!r.tags?.length" class="chip muted">无标签</span>
              </div>
              <div class="time">{{ formatTime(r.updatedAt) }}</div>
              <div class="card-actions">
                <el-button size="small" type="primary" link @click="open(r)"><el-icon><TopRight /></el-icon>打开</el-button>
                <el-button size="small" link @click="onRename(r)">重命名</el-button>
                <el-button size="small" link @click="onCopy(r)">复制</el-button>
                <el-button size="small" link @click="onMove(r)">移动</el-button>
                <el-button size="small" link @click="onDownload(r)">下载</el-button>
                <el-button size="small" link @click="openBackups(r)">版本</el-button>
                <el-button size="small" link type="danger" @click="onDelete(r)">删除</el-button>
              </div>
            </div>
          </div>
          <div v-if="!filtered.length" class="empty">
            <el-icon :size="24"><Picture /></el-icon>
            <div>当前目录下没有匹配的场景</div>
          </div>
        </div>

        <div v-else class="scene-table scroll-y">
          <div class="s-thead">
            <span class="c-cover">预览</span>
            <span class="c-name">场景名称</span>
            <span class="c-folder">目录</span>
            <span class="c-tags">标签</span>
            <span class="c-time">更新时间</span>
            <span class="c-ops">操作</span>
          </div>
          <div v-for="r in paged" :key="r.id" class="s-trow" @dblclick="open(r)">
            <span class="c-cover"><img :src="coverUrl(r)" :alt="r.name" loading="lazy" @error="onCoverError" /></span>
            <span class="c-name" :title="r.name">{{ r.name }}</span>
            <span class="c-folder">{{ r.folder || '根目录' }}</span>
            <span class="c-tags">
              <span v-for="t in r.tags" :key="t" class="chip">{{ t }}</span>
              <span v-if="!r.tags?.length" class="chip muted">无标签</span>
            </span>
            <span class="c-time">{{ formatTime(r.updatedAt) }}</span>
            <span class="c-ops">
              <el-button size="small" type="primary" link @click.stop="open(r)">打开</el-button>
              <el-button size="small" link @click.stop="onRename(r)">重命名</el-button>
              <el-button size="small" link @click.stop="onCopy(r)">复制</el-button>
              <el-button size="small" link @click.stop="onMove(r)">移动</el-button>
              <el-button size="small" link @click.stop="onDownload(r)">下载</el-button>
              <el-button size="small" link @click.stop="openBackups(r)">版本</el-button>
              <el-button size="small" link type="danger" @click.stop="onDelete(r)">删除</el-button>
            </span>
          </div>
          <div v-if="!filtered.length" class="empty">当前目录下没有匹配的场景</div>
        </div>

        <ManagePager v-model:page="page" v-model:size="pageSize" :total="filtered.length" />
      </section>
    </div>

    <el-dialog v-model="backupVisible" title="场景历史版本" width="min(620px, 94vw)" append-to-body>
      <div class="backup-tip">覆盖保存前会自动生成时间戳 .bak 快照，每个场景最多保留 10 份。</div>
      <el-table :data="backups" size="small" v-loading="backupLoading" empty-text="暂无历史备份">
        <el-table-column prop="name" label="备份文件" min-width="230" />
        <el-table-column label="体积" width="90">
          <template #default="{ row }">{{ humanSize(row.size) }}</template>
        </el-table-column>
        <el-table-column label="生成时间" width="170">
          <template #default="{ row }">{{ formatTime(row.lastModified) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="140">
          <template #default="{ row }">
            <el-button size="small" link type="primary" @click="restoreBackup(row)">恢复</el-button>
            <el-button size="small" link type="danger" @click="deleteBackup(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <template #footer><el-button @click="backupVisible = false">关闭</el-button></template>
    </el-dialog>
  </div>
</template>

<style scoped>
.scene-manage {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.module-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.head-info {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 11px;
  color: var(--se-text-dim);
}
.project-tag {
  color: #bcd9ff;
  border: 1px solid rgba(74, 163, 255, 0.35);
  background: rgba(74, 163, 255, 0.1);
  border-radius: 12px;
  padding: 2px 10px;
  max-width: 260px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.head-actions {
  display: flex;
  gap: 6px;
  align-items: center;
}
.import-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 10px;
  border-radius: 4px;
  border: 1px solid #36475c;
  background: #141d27;
  color: #d8e3ef;
  font-size: 12px;
  cursor: pointer;
}
.import-btn:hover {
  border-color: #4d6a8b;
}
.scene-layout {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 210px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
}
.folder-col {
  border: 1px solid #253242;
  border-radius: 8px;
  background: #111923;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
.folder-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  height: 32px;
  font-size: 11px;
  color: var(--se-text-dim);
  border-bottom: 1px solid #22303f;
  background: #151f2a;
}
.folder-ops {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 19px;
  color: #8fa8c2;
}
.folder-ops .el-icon {
  cursor: pointer;
}
.folder-ops .el-icon:hover {
  color: #ffd873;
}
.folder-ops .el-icon.disabled {
  color: #4a5a6d;
  cursor: not-allowed;
}
.folder-col :deep(.el-tree) {
  flex: 1;
  overflow: auto;
  background: transparent;
  color: #cbd9e8;
}
.scene-main {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.module-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.layout-toggle {
  margin-left: auto;
  display: flex;
  border: 1px solid #2b3a4b;
  border-radius: 4px;
  overflow: hidden;
}
.layout-toggle span {
  width: 26px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #7f93a9;
  cursor: pointer;
  background: #111923;
}
.layout-toggle span.active {
  background: rgba(74, 163, 255, 0.22);
  color: #8ec8ff;
}
.scene-table {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid #253242;
  border-radius: 8px;
  background: #111923;
}
.s-thead,
.s-trow {
  display: grid;
  grid-template-columns: 80px minmax(150px, 1.3fr) minmax(90px, 0.7fr) minmax(110px, 0.8fr) 104px 300px;
  align-items: center;
  min-width: 760px;
  padding: 0 10px;
}
.s-thead {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 32px;
  font-size: 11px;
  color: var(--se-text-dim);
  background: #151f2a;
  border-bottom: 1px solid #22303f;
}
.s-trow {
  min-height: 64px;
  border-bottom: 1px solid #1c2836;
  font-size: 12px;
}
.s-trow:hover {
  background: #151f2b;
}
.s-trow .c-cover img {
  width: 68px;
  height: 42px;
  object-fit: cover;
  border-radius: 4px;
  background: #0d131b;
  display: block;
}
.s-trow .c-name {
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding-right: 8px;
}
.s-trow .c-folder {
  color: #8fb3d8;
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding-right: 8px;
}
.s-trow .c-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.s-trow .c-time {
  font-size: 10px;
  color: #6d8098;
}
.s-trow .c-ops {
  display: flex;
  flex-wrap: wrap;
  gap: 0;
}
.search {
  flex: 1 1 200px;
  max-width: 320px;
  min-width: 170px;
}
.folder-hint {
  font-size: 11px;
  color: #8fb3d8;
  border: 1px solid #2b4056;
  border-radius: 10px;
  padding: 1px 8px;
}
.count {
  font-size: 11px;
  color: var(--se-text-dim);
  white-space: nowrap;
}
.scene-grid {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 10px;
  align-content: start;
  grid-auto-rows: max-content;
  padding-bottom: 8px;
}
.scene-card {
  min-height: 232px;
  border: 1px solid #253242;
  border-radius: 8px;
  background: #121a24;
  overflow: hidden;
  transition: 0.16s;
}
.scene-card:hover {
  border-color: #3c5370;
  transform: translateY(-2px);
}
.cover-wrap {
  position: relative;
  aspect-ratio: 16 / 9;
  background: #0d141c;
  cursor: pointer;
}
.cover-wrap img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.cover-fallback {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #4c6077;
  font-size: 24px;
}
.folder-badge {
  position: absolute;
  left: 6px;
  bottom: 6px;
  font-size: 9px;
  color: #cfe2f5;
  background: rgba(9, 16, 24, 0.72);
  border: 1px solid rgba(74, 163, 255, 0.3);
  border-radius: 8px;
  padding: 1px 7px;
  max-width: 70%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-body {
  padding: 8px 9px 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.name {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-height: 16px;
}
.chip {
  font-size: 9px;
  padding: 1px 6px;
  border-radius: 8px;
  color: #9fc2e6;
  background: rgba(74, 163, 255, 0.12);
  border: 1px solid rgba(74, 163, 255, 0.25);
}
.chip.muted {
  color: #6d8098;
  background: transparent;
  border-color: #2b3a4b;
}
.time {
  font-size: 10px;
  color: #6d8098;
}
.card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  border-top: 1px dashed #22303f;
  padding-top: 4px;
}
.card-actions .el-button {
  padding: 2px 3px;
  height: 22px;
  font-size: 11px;
}
.empty {
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: var(--se-text-dim);
  font-size: 12px;
  padding: 60px 0;
}
</style>

<style scoped>
.backup-tip { font-size: 11px; color: var(--se-text-dim); margin-bottom: 8px; }
</style>
