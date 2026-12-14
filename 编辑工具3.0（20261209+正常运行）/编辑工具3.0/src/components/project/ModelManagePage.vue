<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useModelStore } from '@/stores/modelStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { useProjectStore } from '@/stores/projectStore'
import { useUiStore } from '@/stores/uiStore'
import { FALLBACK_COVER, formatBytes, resolveAssetUrl } from '@/utils/common'
const ModelUploadDialog = defineAsyncComponent(() => import('@/components/model/ModelUploadDialog.vue'))
const ModelEditDialog = defineAsyncComponent(() => import('@/components/model/ModelEditDialog.vue'))
import CategoryManagerDialog from '@/components/model/CategoryManagerDialog.vue'
import ManagePager from './ManagePager.vue'

const store = useModelStore()
const workspace = useWorkspaceStore()
const projectStore = useProjectStore()
const ui = useUiStore()

const keyword = ref('')
const groupName = ref('')
const itemName = ref('')
const selected = ref<string[]>([])
const layout = ref<'card' | 'list'>('card')
const page = ref(1)
const pageSize = ref(20)
const paged = computed(() => filtered.value.slice((page.value - 1) * pageSize.value, page.value * pageSize.value))
const pageIds = computed(() => paged.value.map((m) => m.id))
const allPageSelected = computed(() => pageIds.value.length > 0 && pageIds.value.every((id) => selected.value.includes(id) ))
const uploadVisible = ref(false)
const editVisible = ref(false)
const editingId = ref('')
const categoryVisible = ref(false)

const groups = computed(() => store.categoryGroups || [])
const groupItems = computed(() => groups.value.find((g) => g.name === groupName.value)?.categoryItems || [])

const filtered = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return store.models.filter((m) => {
    if (kw) {
      const tags = Object.values(m.categories || {}).join(' ')
      if (!`${m.name} ${m.id} ${m.description || ''} ${tags}`.toLowerCase().includes(kw)) return false
    }
    if (groupName.value) {
      const tag = m.categories?.[groupName.value]
      if (!tag) return false
      if (itemName.value && tag !== itemName.value) return false
    }
    return true
  })
})

watch([keyword, groupName, itemName, layout], () => {
  page.value = 1
})
watch(
  () => filtered.value.length,
  (total) => {
    const max = Math.max(1, Math.ceil(total / pageSize.value))
    if (page.value > max) page.value = max
  }
)

const uploadedCount = computed(() => store.models.filter((m) => m.uploaded).length)
const statefulCount = computed(() => store.models.filter((m) => (m.stateAspects || []).some((a) => (a.stateValues || []).length)).length)

function coverUrl(m: { cover?: string }) {
  return resolveAssetUrl(m.cover)
}

/** 卡片标签最多显示 2 个，其余用 +N 折叠，保证所有卡片高度一致 */
function chipList(m: { categories?: Record<string, string> }) {
  return Object.values(m.categories || {}).filter(Boolean)
}

function onCoverError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img.src !== FALLBACK_COVER) img.src = FALLBACK_COVER
}

function selectGroup(v: string) {
  groupName.value = v
  itemName.value = ''
}

function toggleSelect(id: string) {
  selected.value = selected.value.includes(id) ? selected.value.filter((x) => x !== id) : [...selected.value, id]
}

function toggleAll() {
  if (allPageSelected.value) {
    selected.value = selected.value.filter((id) => !pageIds.value.includes(id))
  } else {
    selected.value = Array.from(new Set([...selected.value, ...pageIds.value]))
  }
}

function openEdit(id: string) {
  editingId.value = id
  editVisible.value = true
}

async function onDownload(id: string) {
  await ui.withLoading('正在读取模型文件…', () => store.downloadModel(id))
}

async function onDelete(ids: string[]) {
  if (!ids.length) return ElMessage.warning('请先选择模型')
  await ElMessageBox.confirm(`删除 ${ids.length} 个模型？所有引用这些模型的场景中将无法显示对应对象。`, '删除模型', { type: 'warning' })
  await ui.withLoading('正在删除模型文件…', () => store.removeModels(ids))
  selected.value = []
  ElMessage.success('模型已删除')
}
</script>

<template>
  <div class="model-manage">
    <div class="module-head">
      <div class="head-info">
        <span class="project-tag">当前项目：{{ projectStore.current?.name }}</span>
        <span class="stat">模型 {{ store.models.length }}</span>
        <span class="stat">用户上传 {{ uploadedCount }}</span>
        <span class="stat">带状态 {{ statefulCount }}</span>
      </div>
      <div class="head-actions">
        <el-button size="small" @click="categoryVisible = true"><el-icon><Collection /></el-icon>分类管理</el-button>
        <el-button type="primary" size="small" :disabled="!workspace.connected" @click="uploadVisible = true"><el-icon><Upload /></el-icon>上传模型</el-button>
      </div>
    </div>

    <div class="module-toolbar">
      <el-input v-model="keyword" placeholder="按模型名称 / ID / 描述 / 标签检索…" clearable class="search">
        <template #prefix><el-icon><Search /></el-icon></template>
      </el-input>
      <el-select :model-value="groupName" placeholder="全部标签组" clearable style="width: 150px" @change="selectGroup">
        <el-option label="全部标签组" value="" />
        <el-option v-for="g in groups" :key="g.name" :label="g.name" :value="g.name" />
      </el-select>
      <el-select v-model="itemName" placeholder="全部标签" clearable style="width: 170px" :disabled="!groupName">
        <el-option label="全部标签" value="" />
        <el-option v-for="it in groupItems" :key="it.categoryName" :label="it.categoryName" :value="it.categoryName" />
      </el-select>
      <el-checkbox :model-value="allPageSelected" @change="toggleAll">全选本页</el-checkbox>
      <div class="layout-toggle">
        <el-tooltip content="卡片式" placement="top">
          <span :class="{ active: layout === 'card' }" @click="layout = 'card'"><el-icon><Grid /></el-icon></span>
        </el-tooltip>
        <el-tooltip content="列表式" placement="top">
          <span :class="{ active: layout === 'list' }" @click="layout = 'list'"><el-icon><List /></el-icon></span>
        </el-tooltip>
      </div>
      <el-button size="small" type="danger" plain :disabled="!selected.length" @click="onDelete(selected)">
        <el-icon><Delete /></el-icon>批量删除{{ selected.length ? `(${selected.length})` : '' }}
      </el-button>
      <span class="count">共 {{ filtered.length }} 个</span>
    </div>

    <div v-if="layout === 'card'" class="model-grid scroll-y">
      <div
        v-for="m in paged"
        :key="m.id"
        class="model-card"
        :class="{ checked: selected.includes(m.id) }"
        @dblclick="openEdit(m.id)"
      >
        <div class="cover-wrap">
          <img :src="coverUrl(m)" :alt="m.name" loading="lazy" @error="onCoverError" />
          <el-checkbox
            class="check"
            :model-value="selected.includes(m.id)"
            @change="toggleSelect(m.id)"
            @click.stop
            @dblclick.stop
          />
          <span v-if="m.uploaded" class="badge-upload">上传</span>
          <span v-if="(m.stateAspects || []).some((a) => (a.stateValues || []).length)" class="badge-state">多状态</span>
        </div>
        <div class="card-body">
          <div class="name" :title="`${m.name}（${m.id}）`">{{ m.name }}</div>
          <div class="chip-row" :title="chipList(m).join(' ') || '未分类'">
            <template v-if="chipList(m).length">
              <span v-for="v in chipList(m).slice(0, 2)" :key="v" class="chip">{{ v }}</span>
              <span v-if="chipList(m).length > 2" class="chip more">+{{ chipList(m).length - 2 }}</span>
            </template>
            <span v-else class="chip muted">未分类</span>
          </div>
          <div class="meta-line">
            <span class="mono">{{ m.id }}</span>
            <span class="size">{{ m.size ? formatBytes(m.size) : '—' }}</span>
          </div>
          <div class="card-actions" @dblclick.stop>
            <el-button size="small" text @click.stop="openEdit(m.id)"><el-icon><EditPen /></el-icon>编辑</el-button>
            <el-button size="small" text @click.stop="onDownload(m.id)"><el-icon><Download /></el-icon>下载</el-button>
            <el-button size="small" text type="danger" @click.stop="onDelete([m.id])"><el-icon><Delete /></el-icon>删除</el-button>
          </div>
        </div>
      </div>
      <div v-if="!filtered.length" class="empty">
        <el-icon :size="24"><Box /></el-icon>
        <div>没有匹配的模型</div>
      </div>
    </div>

    <div v-else class="model-table scroll-y">
      <div class="m-thead">
        <span class="c-check"></span>
        <span class="c-cover">封面</span>
        <span class="c-name">模型名称 / ID</span>
        <span class="c-tags">标签</span>
        <span class="c-size">大小</span>
        <span class="c-ops">操作</span>
      </div>
      <div
        v-for="m in paged"
        :key="m.id"
        class="m-trow"
        :class="{ checked: selected.includes(m.id) }"
        @dblclick="openEdit(m.id)"
      >
        <span class="c-check">
          <el-checkbox :model-value="selected.includes(m.id)" @change="toggleSelect(m.id)" @click.stop />
        </span>
        <span class="c-cover"><img :src="coverUrl(m)" :alt="m.name" loading="lazy" @error="onCoverError" /></span>
        <span class="c-name">
          <span class="nm">{{ m.name }}</span>
          <span class="sid mono">{{ m.id }}</span>
        </span>
        <span class="c-tags">
          <span v-for="(v, k) in m.categories" :key="k" class="chip">{{ v }}</span>
          <span v-if="!Object.keys(m.categories || {}).length" class="chip muted">未分类</span>
          <span v-if="m.uploaded" class="chip upload">上传</span>
        </span>
        <span class="c-size">{{ m.size ? formatBytes(m.size) : '—' }}</span>
        <span class="c-ops">
          <el-button size="small" link @click.stop="openEdit(m.id)">编辑</el-button>
          <el-button size="small" link @click.stop="onDownload(m.id)">下载</el-button>
          <el-button size="small" link type="danger" @click.stop="onDelete([m.id])">删除</el-button>
        </span>
      </div>
      <div v-if="!filtered.length" class="empty">没有匹配的模型</div>
    </div>

    <ManagePager v-model:page="page" v-model:size="pageSize" :total="filtered.length" />

    <ModelUploadDialog v-model="uploadVisible" />
    <ModelEditDialog v-model="editVisible" :model-id="editingId" />
    <CategoryManagerDialog v-if="categoryVisible" v-model="categoryVisible" />
  </div>
</template>

<style scoped>
.model-manage {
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
.model-table {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid #253242;
  border-radius: 8px;
  background: #111923;
}
.m-thead,
.m-trow {
  display: grid;
  grid-template-columns: 34px 64px minmax(180px, 1.4fr) minmax(150px, 1fr) 80px 140px;
  align-items: center;
  min-width: 620px;
  padding: 0 10px;
}
.m-thead {
  position: sticky;
  top: 0;
  z-index: 2;
  height: 32px;
  font-size: 11px;
  color: var(--se-text-dim);
  background: #151f2a;
  border-bottom: 1px solid #22303f;
}
.m-trow {
  min-height: 58px;
  border-bottom: 1px solid #1c2836;
  font-size: 12px;
}
.m-trow:hover {
  background: #151f2b;
}
.m-trow.checked {
  background: rgba(255, 197, 61, 0.07);
}
.m-trow .c-cover img {
  width: 52px;
  height: 38px;
  object-fit: cover;
  border-radius: 4px;
  background: #0d131b;
  display: block;
}
.m-trow .c-name {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.m-trow .nm {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.m-trow .sid {
  font-size: 10px;
  color: #6d8098;
}
.m-trow .c-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.chip.upload {
  color: #7fd4ff;
}
.m-trow .c-ops {
  display: flex;
  gap: 2px;
}
.search {
  max-width: 300px;
}
.count {
  font-size: 11px;
  color: var(--se-text-dim);
  white-space: nowrap;
}
.model-grid {
  flex: 1;
  min-height: 0;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
  gap: 10px;
  align-content: start;
  /* Fixed row height keeps covers, metadata, and operations aligned on every card. */
  grid-auto-rows: 264px;
  align-items: stretch;
  padding-bottom: 8px;
}
.model-card {
  min-width: 0;
  height: 264px;
  /* The global .model-card rule targets sidebar drag cards; disable its offscreen sizing here. */
  content-visibility: visible;
  contain-intrinsic-size: none;
  cursor: default;
  border: 1px solid #253242;
  border-radius: 8px;
  background: #121a24;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  transition: 0.16s;
}
.model-card:hover {
  border-color: #3c5370;
  transform: none;
}
.model-card.checked {
  border-color: rgba(255, 197, 61, 0.6);
  box-shadow: 0 0 0 1px rgba(255, 197, 61, 0.15) inset;
}
.cover-wrap {
  position: relative;
  /* Fixed cover height keeps all cards identical even when grid columns stretch. */
  height: 150px;
  flex: 0 0 150px;
  background: #0d141c;
  cursor: pointer;
  overflow: hidden;
}
.cover-wrap img {
  width: 100%;
  height: 100%;
  /* Show the full preview instead of cropping models with unusual proportions. */
  object-fit: contain;
  object-position: center;
  display: block;
}
.cover-fallback {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #4c6077;
  font-size: 26px;
}
.check {
  position: absolute;
  top: 4px;
  left: 6px;
  z-index: 2;
}
.badge-upload,
.badge-state {
  position: absolute;
  top: 5px;
  right: 6px;
  font-size: 9px;
  padding: 1px 6px;
  border-radius: 7px;
  color: #7fd4ff;
  border: 1px solid rgba(74, 163, 255, 0.5);
  background: rgba(9, 16, 24, 0.72);
}
.badge-state {
  right: auto;
  left: 6px;
  top: 34px;
  color: #ffd873;
  border-color: rgba(255, 197, 61, 0.45);
}
.card-body {
  padding: 8px 9px 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1 1 auto;
  min-width: 0;
}
.name {
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  height: 16px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.chip-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  height: 18px;
  overflow: hidden;
  min-width: 0;
}
.chip {
  font-size: 9px;
  line-height: 14px;
  padding: 1px 6px;
  border-radius: 8px;
  color: #9fc2e6;
  background: rgba(74, 163, 255, 0.12);
  border: 1px solid rgba(74, 163, 255, 0.25);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 92px;
  flex: 0 0 auto;
}
.chip.more {
  color: #8fa2b6;
  background: transparent;
  border-color: #2b3a4b;
  max-width: none;
}
.chip.muted {
  color: #6d8098;
  background: transparent;
  border-color: #2b3a4b;
}
.meta-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 14px;
  font-size: 10px;
  color: #6d8098;
}
.meta-line .size {
  white-space: nowrap;
  flex: 0 0 auto;
}
.card-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 30px;
  flex: 0 0 30px;
  border-top: 1px dashed #22303f;
  padding-top: 4px;
  /* Push operations to the bottom so every card has the same action baseline. */
  margin-top: auto;
}
.card-actions :deep(.el-button) {
  flex: 1 1 0;
  min-width: 0;
  margin-left: 0;
  padding: 0 2px;
  height: 24px;
  font-size: 10px;
}
.card-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.card-actions :deep(.el-button .el-icon) {
  margin-right: 2px;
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
