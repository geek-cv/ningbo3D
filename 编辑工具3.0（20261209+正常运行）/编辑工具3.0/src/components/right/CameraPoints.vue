<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { askConfirm, askInput } from '@/utils/dialog'
import { useEditorStore } from '@/stores/editorStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import { round } from '@/utils/common'

const editor = useEditorStore()
const renamingId = ref('')

async function addPoint() {
  const manager = getSceneManager()
  if (!manager) return
  const value = await askInput('相机点位名称', '新增相机点位', {
    inputValue: `点位 ${editor.cameras.length + 1}`,
    inputPattern: /\S+/
  })
  if (value === null) return
  const cam = manager.getCameraState()
  editor.addCameraPoint(value.trim(), cam.position, cam.target)
  ElMessage.success('相机点位已新增')
}

async function syncCurrent(pointId: string) {
  const manager = getSceneManager()
  if (!manager) return
  const cam = manager.getCameraState()
  editor.updateCameraPoint(pointId, { position: cam.position, target: cam.target })
  ElMessage.success('已同步为当前视角')
}

function jump(pointId: string) {
  const point = editor.cameras.find((c) => c.id === pointId)
  if (point) getSceneManager()?.jumpToCameraPoint(point)
}

async function rename(pointId: string) {
  const point = editor.cameras.find((c) => c.id === pointId)
  if (!point) return
  const value = await askInput('相机点位名称', '重命名点位', { inputValue: point.name, inputPattern: /\S+/ })
  if (value === null) return
  editor.updateCameraPoint(pointId, { name: value.trim() })
}

async function remove(pointId: string) {
  if (!(await askConfirm('删除该相机点位？', '删除点位'))) return
  editor.removeCameraPoint(pointId)
}

function fmt(v: number[]) {
  return v.map((n) => round(n, 2)).join(', ')
}
</script>

<template>
  <div class="panel">
    <div class="panel-header">
      <span class="title"><el-icon><Camera /></el-icon>相机点位（{{ editor.cameras.length }}）</span>
      <el-button size="small" text @click="addPoint"><el-icon><Plus /></el-icon>新增</el-button>
    </div>
    <div class="panel-body scroll-y">
      <div v-for="c in editor.cameras" :key="c.id" class="camera-item">
        <div class="row">
          <el-icon class="pin"><Location /></el-icon>
          <span class="name" @click="jump(c.id)" :title="`位置 ${fmt(c.position)} / 目标 ${fmt(c.target)}`">{{ c.name }}</span>
          <span class="ops">
            <el-icon title="跳转视角" @click="jump(c.id)"><View /></el-icon>
            <el-icon title="同步当前视角" @click="syncCurrent(c.id)"><RefreshRight /></el-icon>
            <el-icon title="重命名" @click="rename(c.id)"><EditPen /></el-icon>
            <el-icon title="删除" @click="remove(c.id)"><Delete /></el-icon>
          </span>
        </div>
      </div>
      <div v-if="!editor.cameras.length" class="empty-tip">
        <div>暂无相机点位</div>
        <div>调好视角后点击「新增」保存，随场景 JSON 一起导出</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.camera-item {
  border-bottom: 1px dashed #222c39;
  padding: 4px 2px;
}
.camera-item .row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
}
.pin {
  color: #6f88a3;
}
.name {
  flex: 1;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.name:hover {
  color: var(--se-accent);
}
.ops {
  display: flex;
  gap: 7px;
  color: #7b8da4;
  opacity: 0;
}
.camera-item:hover .ops {
  opacity: 1;
}
</style>
