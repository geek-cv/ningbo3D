<script setup lang="ts">
import { computed } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { useProjectStore } from '@/stores/projectStore'
import { useModelStore } from '@/stores/modelStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useUiStore } from '@/stores/uiStore'

const workspace = useWorkspaceStore()
const projectStore = useProjectStore()
const modelStore = useModelStore()
const sceneStore = useSceneStore()
const ui = useUiStore()

const state = computed(() => {
  if (workspace.mode === 'virtual') {
    return {
      key: 'virtual',
      icon: 'InfoFilled',
      title: '当前使用浏览器内数据仓库',
      desc: workspace.nativeFs
        ? '功能已全部可用（项目/模型/场景保存到浏览器），可一键切换到本地磁盘目录'
        : '当前浏览器不支持本地磁盘写入，数据保存在浏览器内；清理站点数据会丢失，建议使用 Chrome / Edge 后切换到磁盘目录'
    }
  }
  if (!workspace.supported || workspace.status === 'unsupported') {
    return { key: 'unsupported', icon: 'WarningFilled', title: '浏览器不支持数据目录', desc: '请使用 Chrome / Edge，或改用支持 IndexedDB 的普通窗口' }
  }
  if (workspace.status === 'ready' && workspace.connected) {
    return { key: 'ready', icon: 'CircleCheckFilled', title: '已连接数据目录', desc: workspace.root || '当前项目目录已绑定' }
  }
  if (workspace.status === 'permission') {
    return { key: 'permission', icon: 'WarningFilled', title: '目录授权已失效，需要重新授权', desc: workspace.root ? `上次目录：${workspace.root}` : '' }
  }
  return { key: 'idle', icon: 'CircleCloseFilled', title: '未连接数据目录', desc: '上传模型、保存场景、新建项目需要先选择本地数据目录' }
})

const actionText = computed(() => {
  if (state.value.key === 'ready') return ''
  if (state.value.key === 'virtual') return workspace.nativeFs ? '切换到磁盘目录' : ''
  return state.value.key === 'permission' ? '重新授权目录' : '选择数据目录'
})

async function connect() {
  try {
    const virtual = state.value.key === 'virtual'
    if (virtual) {
      try {
        await ElMessageBox.confirm(
          '当前数据保存在浏览器内。切换到本地磁盘目录后，项目、模型与场景将改为保存到所选文件夹；浏览器仓库中的旧数据不会自动迁移。是否继续？',
          '切换到磁盘目录',
          { confirmButtonText: '选择文件夹', cancelButtonText: '取消', type: 'info' }
        )
      } catch {
        return
      }
    }
    const ok = await ui.withLoading(virtual ? '正在切换磁盘目录…' : '正在连接数据目录…', () =>
      virtual ? workspace.switchToDisk() : workspace.connect()
    )
    if (!ok) return
    await projectStore.syncFromWorkspace()
    await workspace.bindCurrentProject()
    await modelStore.init(projectStore.currentId)
    await sceneStore.init(projectStore.currentId)
    ElMessage.success(`已连接数据目录：${workspace.root}`)
  } catch (e: any) {
    if (e?.name === 'AbortError') return
    ElMessage.error(`连接目录失败：${e?.message || e}`)
  }
}
</script>

<template>
  <div class="workspace-status" :class="state.key">
    <el-icon class="ws-icon"><component :is="state.icon" /></el-icon>
    <div class="ws-text">
      <strong>{{ state.title }}</strong>
      <span v-if="state.desc">{{ state.desc }}</span>
    </div>
    <el-button v-if="actionText" size="small" :type="state.key === 'virtual' ? 'primary' : 'warning'" plain @click="connect">
      {{ actionText }}
    </el-button>
    <span v-else-if="state.key === 'ready'" class="ws-badge">磁盘直写 · 可备份/归档</span>
    <span v-else-if="state.key === 'virtual'" class="ws-badge">浏览器内存储 · 功能完整</span>
  </div>
</template>

<style scoped>
.workspace-status {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 0 16px;
  border-bottom: 1px solid #1f2c3b;
  background: #101821;
  font-size: 11px;
}
.workspace-status.ready { background: rgba(32, 74, 52, 0.55); border-color: rgba(63, 145, 93, 0.35); color: #9fe0b6; }
.workspace-status.permission { background: rgba(96, 66, 20, 0.45); border-color: rgba(214, 151, 43, 0.35); color: #ffd27a; }
.workspace-status.idle, .workspace-status.unsupported { background: rgba(90, 36, 36, 0.42); border-color: rgba(190, 74, 74, 0.32); color: #ffb0b0; }
.workspace-status.virtual { background: rgba(26, 58, 88, 0.55); border-color: rgba(64, 128, 182, 0.35); color: #a9d3f2; }
.ws-icon { font-size: 15px; }
.ws-text { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.ws-text span { color: #8fa2b6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ws-badge { color: #7fae91; font-size: 10px; border: 1px solid rgba(80, 150, 105, 0.3); border-radius: 9px; padding: 1px 8px; }
.workspace-status.virtual .ws-badge { color: #a9d3f2; border-color: rgba(90, 150, 200, 0.35); }
</style>
