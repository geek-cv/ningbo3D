<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useProjectStore } from '@/stores/projectStore'
import { useUiStore } from '@/stores/uiStore'
import { assetUrl, formatTime } from '@/utils/common'
import { useModelStore } from '@/stores/modelStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import ModelManagePage from './ModelManagePage.vue'
import SceneManagePage from './SceneManagePage.vue'
import ManagePager from './ManagePager.vue'

const emit = defineEmits<{
  (e: 'enter', id: string): void
  (e: 'help'): void
  (e: 'libraries', id: string): void
  (e: 'open-scene', payload: { projectId: string; sceneId: string }): void
}>()
const store = useProjectStore()
const ui = useUiStore()
const modelStore = useModelStore()
const sceneStore = useSceneStore()
const workspace = useWorkspaceStore()
const logoUrl = assetUrl('favicon.svg')

type ModuleKey = 'project' | 'model' | 'scene'
const module = ref<ModuleKey>('project')

const headerSub = computed(() => {
  if (module.value === 'project') return `项目管理 · 共 ${store.activeProjects.length} 个项目${store.archivedProjects.length ? ` · 归档 ${store.archivedProjects.length}` : ''}`
  return `当前项目：${store.current?.name || '未选择'}`
})

/** 从项目卡片直接进入某个项目的模型库/场景库管理 */
async function manageModule(id: string, key: 'model' | 'scene') {
  await store.switchProject(id)
  module.value = key
  emit('libraries', id)
}

const keyword = ref('')
const sortBy = ref<'updated-desc' | 'updated-asc' | 'created-desc' | 'created-asc'>('updated-desc')
const layout = ref<'card' | 'list'>('card')
const showArchived = ref(false)
const sortOptions = [
  { value: 'updated-desc', label: '最近修改优先' },
  { value: 'updated-asc', label: '最早修改优先' },
  { value: 'created-desc', label: '最近创建优先' },
  { value: 'created-asc', label: '最早创建优先' }
] as const

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const list = (showArchived.value ? store.archivedProjects : store.activeProjects).filter((p) => {
    if (!kw) return true
    return `${p.name} ${p.description || ''}`.toLowerCase().includes(kw)
  })
  const factor = sortBy.value.endsWith('asc') ? 1 : -1
  const field = sortBy.value.startsWith('created') ? 'createdAt' : 'updatedAt'
  return list.slice().sort((a, b) => (a[field] - b[field]) * factor)
})

const page = ref(1)
const pageSize = ref(20)

const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))

watch([keyword, sortBy, layout, showArchived], () => {
  page.value = 1
})
watch(
  () => filtered.value.length,
  (total) => {
    const max = Math.max(1, Math.ceil(total / pageSize.value))
    if (page.value > max) page.value = max
  }
)

/** 连接数据目录：支持磁盘写入时选文件夹；Firefox / Safari 等退化为浏览器内数据仓库 */
async function onConnectWorkspace() {
  try {
    if (workspace.mode === 'virtual' && workspace.nativeFs) {
      try {
        await ElMessageBox.confirm(
          '当前数据保存在浏览器内。切换到本地磁盘目录后，项目、模型与场景将改为保存到所选文件夹；浏览器仓库中的旧数据不会自动迁移，需要时可在磁盘模式下重新上传。是否继续？',
          '切换到磁盘目录',
          { confirmButtonText: '选择文件夹', cancelButtonText: '取消', type: 'info' }
        )
      } catch {
        return
      }
      const ok = await ui.withLoading('正在切换到磁盘目录…', () => workspace.switchToDisk())
      if (!ok) return
    } else {
      const ok = await ui.withLoading('正在连接数据目录…', () => workspace.connect())
      if (!ok) return
    }
    await ui.withLoading('正在读取数据目录…', async () => {
      await store.syncFromWorkspace()
      await workspace.bindCurrentProject()
      await modelStore.init(store.currentId)
      await sceneStore.init(store.currentId)
    })
    ElMessage.success(`数据目录已连接：${workspace.root}`)
  } catch (e: any) {
    if (e?.name === 'AbortError') return
    ElMessage.error(`连接数据目录失败：${e?.message || e}`)
  }
}

async function onArchive(id: string) {
  const p = store.projects.find((x) => x.id === id)
  if (!p) return
  if (store.activeProjects.length <= 1) return ElMessage.warning('至少保留一个未归档项目')
  try {
    await ElMessageBox.confirm(
      `归档项目「${p.name}」？项目文件夹会移动到数据目录的 archive/ 下，不会删除任何模型与场景，可随时恢复。`,
      '归档项目',
      { confirmButtonText: '归档', cancelButtonText: '取消', type: 'warning' }
    )
  } catch { return }
  await ui.withLoading('正在归档项目…', () => store.archiveProject(id))
  ElMessage.success('项目已归档，可在归档箱恢复')
}

async function onRestore(id: string) {
  const p = store.projects.find((x) => x.id === id)
  if (!p) return
  await ui.withLoading('正在恢复归档项目…', () => store.restoreProject(id))
  ElMessage.success(`项目「${p.name}」已恢复`)
}

async function onCreate() {
  const { value } = await ElMessageBox.prompt('请输入新项目名称，创建后可在列表中打开编辑', '新建项目', {
    confirmButtonText: '创建',
    cancelButtonText: '取消',
    inputPattern: /\S+/,
    inputErrorMessage: '项目名称不能为空'
  })
  await ui.withLoading('正在创建项目…', () => store.createProject(value))
  ElMessage.success(`项目「${value.trim()}」已创建，模型库将自动播种`)
}

async function onRename(id: string) {
  const p = store.projects.find((x) => x.id === id)
  if (!p) return
  const { value } = await ElMessageBox.prompt('修改项目名称', '重命名项目', {
    inputValue: p.name,
    inputPattern: /\S+/,
    inputErrorMessage: '项目名称不能为空'
  })
  store.renameProject(id, value)
  ElMessage.success('已重命名')
}

async function onCopy(id: string) {
  const p = store.projects.find((x) => x.id === id)
  if (!p) return
  const { value } = await ElMessageBox.prompt('复制后的新项目名称', '复制项目', {
    inputValue: `${p.name} - 副本`,
    inputPattern: /\S+/,
    inputErrorMessage: '项目名称不能为空'
  })
  const dup = await ui.withLoading('正在复制项目（模型库 / 场景库）…', () => store.duplicateProject(id, value))
  if (dup) ElMessage.success(`已复制为「${dup.name}」`)
}

async function onDelete(id: string) {
  const p = store.projects.find((x) => x.id === id)
  if (!p) return
  if (store.projects.length <= 1) return ElMessage.warning('至少保留一个项目')
  const hint = p.archived ? '彻底删除归档项目将同时删除 archive/ 下的项目文件夹，不可恢复。' : '彻底删除将同时删除磁盘上的项目文件夹，不可恢复。'
  const { value } = await ElMessageBox.prompt(`${hint}请输入项目名称「${p.name}」确认`, '彻底删除项目', {
    confirmButtonText: '确认删除',
    cancelButtonText: '取消',
    inputPattern: new RegExp(`^${p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    inputErrorMessage: '输入的项目名称不一致'
  })
  if (value.trim() !== p.name) return
  const ok = await ui.withLoading('正在删除项目及磁盘文件…', () => store.deleteProject(id))
  if (!ok) return ElMessage.warning('至少保留一个未归档项目')
  ElMessage.success('项目已彻底删除')
}

function enter(id: string) {
  emit('enter', id)
}

function initials(name: string) {
  return name.slice(0, 1).toUpperCase()
}
</script>

<template>
  <div class="manage-page">
    <header class="manage-header">
      <div class="brand">
        <span class="logo"><img :src="logoUrl" alt="三维场景编辑工具" /></span>
        <div>
          <div class="title">三维场景编辑工具</div>
          <div class="sub">{{ headerSub }}</div>
        </div>
      </div>
      <div class="header-actions">
        <el-tooltip
          :content="
            workspace.mode === 'virtual'
              ? (workspace.nativeFs ? '当前数据保存在浏览器内，点击可切换到本地磁盘目录' : '当前浏览器不支持本地磁盘写入，数据保存在浏览器内')
              : (workspace.connected ? '模型 GLB 与场景 JSON 已保存到磁盘目录' : '选择本地文件夹，上传模型与场景将保存为磁盘文件')
          "
          placement="bottom"
        >
          <el-button size="small" :type="workspace.mode === 'virtual' ? 'primary' : workspace.connected ? 'success' : 'warning'" plain @click="onConnectWorkspace">
            <el-icon><FolderOpened /></el-icon>{{ workspace.connected ? `数据目录：${workspace.root}` : workspace.mode === 'virtual' ? `浏览器仓库：${workspace.root}` : '连接数据目录' }}
          </el-button>
        </el-tooltip>
        <el-button size="small" text @click="$emit('help')"><el-icon><QuestionFilled /></el-icon>使用说明</el-button>
        <el-button v-if="module === 'project'" type="primary" size="small" :disabled="!workspace.connected" @click="onCreate"><el-icon><Plus /></el-icon>新建项目</el-button>
      </div>
    </header>

    <div class="module-tabs">
      <span class="tab" :class="{ active: module === 'project' && !showArchived }" @click="module = 'project'; showArchived = false">
        <el-icon><Files /></el-icon>项目管理<em>{{ store.activeProjects.length }}</em>
      </span>
      <span class="tab" :class="{ active: module === 'model' }" @click="module = 'model'">
        <el-icon><Box /></el-icon>模型库管理<em>{{ modelStore.models.length }}</em>
      </span>
      <span class="tab" :class="{ active: module === 'scene' }" @click="module = 'scene'">
        <el-icon><Picture /></el-icon>场景库管理<em>{{ sceneStore.records.length }}</em>
      </span>
    </div>

    <div v-if="module === 'project'" class="module-pane">
    <div class="toolbar">
      <el-input v-model="keyword" placeholder="按项目名称模糊检索…" clearable class="search">
        <template #prefix><el-icon><Search /></el-icon></template>
      </el-input>
      <el-button size="small" :type="showArchived ? 'warning' : 'default'" plain @click="showArchived = !showArchived">
        <el-icon><Box /></el-icon>{{ showArchived ? '返回项目列表' : `归档箱 ${store.archivedProjects.length}` }}
      </el-button>
      <el-select v-model="sortBy" size="small" style="width: 150px">
        <el-option v-for="o in sortOptions" :key="o.value" :label="o.label" :value="o.value" />
      </el-select>
      <div class="layout-toggle">
        <el-tooltip content="卡片式" placement="top">
          <span :class="{ active: layout === 'card' }" @click="layout = 'card'"><el-icon><Grid /></el-icon></span>
        </el-tooltip>
        <el-tooltip content="列表式" placement="top">
          <span :class="{ active: layout === 'list' }" @click="layout = 'list'"><el-icon><List /></el-icon></span>
        </el-tooltip>
      </div>
      <span class="count">共 {{ filtered.length }} 个{{ showArchived ? '归档项目' : '' }}</span>
    </div>

    <!-- 卡片式 -->
    <div v-if="layout === 'card'" class="project-grid">
      <div v-for="p in paged" :key="p.id" class="project-card" :class="{ current: p.id === store.currentId }">
        <div class="card-top">
          <div class="avatar">{{ initials(p.name) }}</div>
          <div class="info">
            <div class="name" :title="p.name">
              {{ p.name }}
              <el-tag v-if="p.id === store.currentId && !p.archived" size="small" effect="dark" type="warning">当前</el-tag>
              <el-tag v-if="p.archived" size="small" type="info">已归档</el-tag>
            </div>
            <div class="desc">{{ p.description || '暂无项目描述' }}</div>
          </div>
        </div>
        <div class="times">
          <span>创建 {{ formatTime(p.createdAt) }}</span>
          <span>修改 {{ formatTime(p.updatedAt) }}</span>
        </div>
        <div v-if="!p.archived" class="card-actions">
          <el-button type="primary" size="small" @click="enter(p.id)"><el-icon><Edit /></el-icon>进入编辑</el-button>
          <el-button size="small" text @click="onRename(p.id)">重命名</el-button>
          <el-button size="small" text @click="onCopy(p.id)">复制</el-button>
          <el-button size="small" text @click="manageModule(p.id, 'model')">模型库</el-button>
          <el-button size="small" text @click="manageModule(p.id, 'scene')">场景库</el-button>
          <el-button size="small" text @click="onArchive(p.id)">归档</el-button>
          <el-button size="small" text type="danger" class="del-btn" @click="onDelete(p.id)"><el-icon><Delete /></el-icon></el-button>
        </div>
        <div v-else class="card-actions">
          <el-button size="small" type="success" @click="onRestore(p.id)"><el-icon><RefreshLeft /></el-icon>恢复项目</el-button>
          <el-button size="small" text type="danger" @click="onDelete(p.id)"><el-icon><Delete /></el-icon>彻底删除</el-button>
        </div>
      </div>
      <div v-if="!filtered.length" class="empty">
        <el-icon :size="26"><Search /></el-icon>
        <div>没有匹配「{{ keyword }}」的项目</div>
        <el-button size="small" @click="keyword = ''">清空检索</el-button>
      </div>
    </div>

    <!-- 列表式 -->
    <div v-else class="project-table">
      <div class="thead">
        <span class="col-name">项目名称</span>
        <span class="col-desc">描述</span>
        <span class="col-time">创建时间</span>
        <span class="col-time">修改时间</span>
        <span class="col-ops">操作</span>
      </div>
      <div v-for="p in paged" :key="p.id" class="trow" :class="{ current: p.id === store.currentId }">
        <span class="col-name">
          <span class="dot"></span>{{ p.name }}
          <el-tag v-if="p.id === store.currentId && !p.archived" size="small" effect="dark" type="warning">当前</el-tag>
          <el-tag v-if="p.archived" size="small" type="info">已归档</el-tag>
        </span>
        <span class="col-desc">{{ p.description || '—' }}</span>
        <span class="col-time">{{ formatTime(p.createdAt) }}</span>
        <span class="col-time">{{ formatTime(p.updatedAt) }}</span>
        <span class="col-ops">
          <template v-if="!p.archived">
          <el-button size="small" type="primary" link @click="enter(p.id)">进入编辑</el-button>
          <el-button size="small" link @click="onRename(p.id)">重命名</el-button>
          <el-button size="small" link @click="onCopy(p.id)">复制</el-button>
          <el-button size="small" link @click="manageModule(p.id, 'model')">模型库</el-button>
          <el-button size="small" link @click="manageModule(p.id, 'scene')">场景库</el-button>
          <el-button size="small" link @click="onArchive(p.id)">归档</el-button>
          <el-button size="small" link type="danger" @click="onDelete(p.id)">删除</el-button>
          </template>
          <template v-else>
            <el-button size="small" type="success" link @click="onRestore(p.id)">恢复</el-button>
            <el-button size="small" type="danger" link @click="onDelete(p.id)">彻底删除</el-button>
          </template>
        </span>
      </div>
      <div v-if="!filtered.length" class="empty">没有匹配的项目</div>
    </div>

    <ManagePager v-model:page="page" v-model:size="pageSize" :total="filtered.length" />
    </div>

    <ModelManagePage v-else-if="module === 'model'" />
    <SceneManagePage v-else @open="(p) => emit('open-scene', p)" />

    <footer class="manage-footer">
      <span>选择项目进入三维编辑；项目之间模型库、场景库、生成配置相互独立</span>
    </footer>
  </div>
</template>

<style scoped>
.manage-page {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px 22px 10px;
  background: radial-gradient(circle at 50% -20%, #1b2836 0%, #0c1118 62%);
  overflow: hidden;
}
.manage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 auto;
}
.brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.logo img {
  width: 30px;
  height: 30px;
}
.logo {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: rgba(255, 197, 61, 0.1);
  border: 1px solid rgba(255, 197, 61, 0.35);
  color: var(--se-accent);
  font-size: 20px;
}
.brand .title {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 1px;
}
.brand .sub {
  margin-top: 2px;
  font-size: 11px;
  color: var(--se-text-dim);
}
.header-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}
.module-tabs {
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  margin: 14px 0 10px;
  flex-wrap: wrap;
}
.tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 7px;
  border: 1px solid #263345;
  background: #121a24;
  color: #9fb0c2;
  font-size: 12px;
  cursor: pointer;
  transition: 0.15s;
}
.tab em {
  font-style: normal;
  font-size: 10px;
  color: #7f93a9;
  border: 1px solid #33465c;
  border-radius: 8px;
  padding: 0 6px;
}
.tab:hover {
  border-color: #3c5370;
  color: #d8e6f5;
}
.tab.active {
  border-color: rgba(255, 197, 61, 0.65);
  background: rgba(255, 197, 61, 0.1);
  color: #ffd873;
}
.tab.active em {
  color: #ffd873;
  border-color: rgba(255, 197, 61, 0.45);
}
.module-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 12px 0 10px;
  flex-wrap: wrap;
}
.search {
  flex: 1 1 220px;
  max-width: 340px;
  min-width: 170px;
}
.count {
  font-size: 11px;
  color: var(--se-text-dim);
  white-space: nowrap;
}
.layout-toggle {
  margin-left: auto;
  display: flex;
  border: 1px solid var(--se-border);
  border-radius: 5px;
  overflow: hidden;
}
.layout-toggle span {
  padding: 5px 10px;
  cursor: pointer;
  color: var(--se-text-dim);
  background: #121a24;
}
.layout-toggle span.active {
  color: var(--se-accent);
  background: rgba(255, 197, 61, 0.12);
}
.project-grid {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
  gap: 12px;
  align-content: start;
  padding-bottom: 8px;
}
.project-card {
  border: 1px solid #253242;
  border-radius: 9px;
  background: linear-gradient(160deg, #16202b 0%, #111923 100%);
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  transition: 0.18s;
}
.project-card:hover {
  border-color: #3c5370;
  transform: translateY(-2px);
}
.project-card.current {
  border-color: rgba(255, 197, 61, 0.6);
  box-shadow: 0 0 0 1px rgba(255, 197, 61, 0.15) inset;
}
.card-top {
  display: flex;
  gap: 10px;
}
.avatar {
  width: 38px;
  height: 38px;
  border-radius: 8px;
  flex: 0 0 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 700;
  color: #ffe6a8;
  background: linear-gradient(135deg, #3a4d66, #22303f);
  border: 1px solid #3d526b;
}
.info {
  min-width: 0;
}
.name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.desc {
  margin-top: 4px;
  font-size: 11px;
  color: var(--se-text-dim);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 30px;
}
.times {
  display: flex;
  justify-content: space-between;
  font-size: 10px;
  color: #6d8098;
  border-top: 1px dashed #22303f;
  padding-top: 8px;
}
.card-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-wrap: wrap;
  border-top: 1px dashed #22303f;
  padding-top: 5px;
}
.card-actions .el-button {
  height: 22px;
  padding: 0 4px;
  font-size: 11px;
}
.card-actions .del-btn {
  margin-left: auto;
}
.project-table {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid #253242;
  border-radius: 8px;
  background: #111923;
  overflow-x: auto;
}
.thead,
.trow {
  min-width: 880px;
  display: grid;
  grid-template-columns: 1.4fr 1.6fr 150px 150px 260px;
  gap: 10px;
  align-items: center;
  padding: 9px 14px;
  font-size: 12px;
}
.thead {
  position: sticky;
  top: 0;
  background: #17222e;
  color: var(--se-text-dim);
  font-size: 11px;
  border-bottom: 1px solid #253242;
  z-index: 1;
}
.trow {
  border-bottom: 1px solid #1c2733;
}
.trow:hover {
  background: #16202b;
}
.trow.current {
  background: rgba(255, 197, 61, 0.05);
}
.trow .col-name {
  display: flex;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #40556d;
  flex: 0 0 6px;
}
.trow.current .dot {
  background: var(--se-accent);
}
.trow .col-desc {
  color: var(--se-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.trow .col-time {
  color: #8b9db2;
  font-size: 11px;
}
.trow .col-ops {
  display: flex;
  gap: 2px;
  justify-content: flex-end;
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
.manage-footer {
  flex: 0 0 auto;
  display: flex;
  justify-content: space-between;
  color: #5f7289;
  font-size: 10px;
  padding-top: 10px;
  border-top: 1px solid #1b2531;
}
</style>
