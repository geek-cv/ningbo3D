<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useProjectStore } from '@/stores/projectStore'
import { formatTime } from '@/utils/common'

const emit = defineEmits<{ (e: 'back'): void }>()
const store = useProjectStore()
const busy = ref(false)

async function onCreate() {
  const { value } = await ElMessageBox.prompt('请输入新项目名称', '新建项目', {
    confirmButtonText: '创建',
    cancelButtonText: '取消',
    inputPattern: /\S+/,
    inputErrorMessage: '项目名称不能为空'
  })
  const p = store.createProject(value)
  await store.switchProject(p.id)
  ElMessage.success('项目已创建，模型库将从公共模型目录自动播种')
}

async function onRename() {
  if (!store.current) return
  const { value } = await ElMessageBox.prompt('修改项目名称', '重命名项目', {
    inputValue: store.current.name,
    inputPattern: /\S+/,
    inputErrorMessage: '项目名称不能为空'
  })
  store.renameProject(store.currentId, value)
  ElMessage.success('已重命名')
}

async function onCopy() {
  if (!store.current) return
  busy.value = true
  try {
    const dup = await store.duplicateProject(store.currentId)
    if (dup) {
      await store.switchProject(dup.id)
      ElMessage.success(`已复制为「${dup.name}」`)
    }
  } finally {
    busy.value = false
  }
}

async function onDelete() {
  if (!store.current) return
  if (store.projects.length <= 1) return ElMessage.warning('至少保留一个项目')
  const name = store.current.name
  const { value } = await ElMessageBox.prompt(`删除项目不可恢复，请输入项目名称「${name}」确认`, '删除项目', {
    confirmButtonText: '确认删除',
    cancelButtonText: '取消',
    inputPattern: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
    inputErrorMessage: '输入的项目名称不一致'
  })
  if (value.trim() === name) {
    store.deleteProject(store.currentId)
    ElMessage.success('项目已删除')
  }
}

async function onSwitch(id: string) {
  await store.switchProject(id)
}
</script>

<template>
  <div class="panel">
    <div class="panel-header">
      <span class="title"><el-icon><Files /></el-icon>项目管理</span>
      <div class="head-actions">
        <el-button size="small" text @click="emit('back')"><el-icon><Back /></el-icon>列表</el-button>
        <el-button size="small" text @click="onCreate"><el-icon><Plus /></el-icon>新建</el-button>
      </div>
    </div>
    <div class="panel-body scroll-y project-body">
      <div
        v-for="p in store.projects"
        :key="p.id"
        class="project-item"
        :class="{ active: p.id === store.currentId }"
        @click="onSwitch(p.id)"
      >
        <div class="row">
          <span class="dot"></span>
          <span class="name" :title="p.name">{{ p.name }}</span>
          <span class="time">{{ formatTime(p.updatedAt).slice(5) }}</span>
        </div>
        <div class="desc" v-if="p.description">{{ p.description }}</div>
      </div>

      <div v-if="store.current" class="current-ops">
        <div class="section-title">当前项目操作</div>
        <div class="row-actions">
          <el-button size="small" @click="onRename"><el-icon><EditPen /></el-icon>改名</el-button>
          <el-button size="small" :loading="busy" @click="onCopy"><el-icon><CopyDocument /></el-icon>复制</el-button>
          <el-button size="small" type="danger" plain @click="onDelete"><el-icon><Delete /></el-icon>删除</el-button>
        </div>
        <div class="desc-line">项目创建于 {{ formatTime(store.current.createdAt) }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.head-actions {
  display: flex;
  gap: 4px;
}
.project-body {
  padding: 6px;
}
.project-item {
  padding: 6px 8px;
  border-radius: 5px;
  border: 1px solid transparent;
  cursor: pointer;
  margin-bottom: 4px;
  background: #131a23;
}
.project-item:hover {
  border-color: #33445a;
}
.project-item.active {
  border-color: rgba(255, 197, 61, 0.65);
  background: rgba(255, 197, 61, 0.08);
}
.project-item .row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #3a4b60;
}
.project-item.active .dot {
  background: var(--se-accent);
}
.name {
  flex: 1;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.time {
  font-size: 10px;
  color: var(--se-text-dim);
}
.desc {
  font-size: 10px;
  color: var(--se-text-dim);
  margin: 2px 0 0 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.current-ops {
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--se-border);
}
.desc-line {
  margin-top: 6px;
  font-size: 10px;
  color: var(--se-text-dim);
}
</style>
