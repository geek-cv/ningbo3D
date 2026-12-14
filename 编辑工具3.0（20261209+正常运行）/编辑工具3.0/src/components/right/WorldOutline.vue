<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useEditorStore } from '@/stores/editorStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import type { SceneObjectInstance } from '@/types'

const editor = useEditorStore()

interface TreeRow {
  id: string
  name: string
  modelId: string
  visible: boolean
  locked: boolean
  isGroup: boolean
  instance: SceneObjectInstance
  children?: TreeRow[]
}

function buildRows(nodes: SceneObjectInstance[]): TreeRow[] {
  return nodes.map((n) => ({
    id: n.id,
    name: n.name,
    modelId: n.modelId,
    visible: n.visible,
    locked: Boolean(n.locked),
    isGroup: !n.modelId,
    instance: n,
    children: n.children?.length ? buildRows(n.children) : undefined
  }))
}

const treeData = computed(() => buildRows(editor.instances))
const treeKey = ref(0)
const defaultExpandAll = ref(true)
const defaultExpandedKeys = ref<string[]>([])
const autoFolded = ref(false)
const AUTO_FOLD_THRESHOLD = 300

/** 大场景默认只展开第一层，避免 1000+ 节点一次性铺满 DOM；用户仍可点「全部展开」。 */
function applyAutoFold(force = false) {
  const shouldFold = editor.instanceCount > AUTO_FOLD_THRESHOLD
  if (!force && shouldFold === autoFolded.value) return
  autoFolded.value = shouldFold
  defaultExpandAll.value = !shouldFold
  defaultExpandedKeys.value = shouldFold && treeData.value.length === 1 ? [treeData.value[0].id] : []
  treeKey.value += 1
}

watch(
  () => editor.currentSceneId,
  () => applyAutoFold(true)
)
watch(
  () => editor.instanceCount,
  (count, old) => {
    if (count > AUTO_FOLD_THRESHOLD !== old > AUTO_FOLD_THRESHOLD) applyAutoFold()
  }
)

function onNodeClick(data: TreeRow, _node: any, _comp: any, event: MouseEvent) {
  const additive = event.ctrlKey || event.metaKey || event.shiftKey
  if (additive) editor.toggleSelection(data.id, true)
  else editor.setSelection([data.id])
}

function toggleVisible(data: TreeRow, e: Event) {
  e.stopPropagation()
  editor.setVisible(data.id, !data.visible)
}

function toggleLock(data: TreeRow, e: Event) {
  e.stopPropagation()
  editor.setLocked(data.id, !data.locked)
}

function focus(data: TreeRow) {
  editor.setSelection([data.id])
  getSceneManager()?.focusInstance(data.id)
}

/** 查找父节点：undefined=未找到，null=根级 */
function findParent(id: string, nodes: SceneObjectInstance[] = editor.instances, parent: SceneObjectInstance | null = null): SceneObjectInstance | null | undefined {
  for (const n of nodes) {
    if (n.id === id) return parent
    if (n.children?.length) {
      const r = findParent(id, n.children, n)
      if (r !== undefined) return r
    }
  }
  return undefined
}

async function onDrop(dragging: any, drop: any, dropType: 'inner' | 'before' | 'after') {
  const dragId = dragging?.data?.id as string
  const dropId = drop?.data?.id as string
  if (!dragId || !dropId || dragId === dropId) return
  if (dropType === 'inner') {
    editor.moveInstance(dragId, dropId)
  } else {
    const parent = findParent(dropId)
    const siblings = parent ? parent.children : editor.instances
    const index = siblings.findIndex((s) => s.id === dropId)
    const insertIndex = dropType === 'before' ? index : index + 1
    editor.moveInstance(dragId, parent?.id || null, insertIndex)
  }
  ElMessage.success('层级已调整')
}

function allowDrop(_dragging: any, _drop: any, type: string) {
  return type === 'inner' || type === 'prev' || type === 'next'
}

function expandAll(v: boolean) {
  defaultExpandAll.value = v
  defaultExpandedKeys.value = []
  treeKey.value++
}
</script>

<template>
  <div class="panel">
    <div class="panel-header">
      <span class="title"><el-icon><Share /></el-icon>世界大纲（{{ editor.instanceCount }}）</span>
      <div class="head-ops">
        <el-icon :title="autoFolded ? '全部展开（大场景默认折叠以保持流畅）' : '全部展开'" @click="expandAll(true)"><Expand /></el-icon>
        <el-icon title="全部收起" @click="expandAll(false)"><Fold /></el-icon>
      </div>
    </div>
    <div class="panel-body scroll-y outline-body">
      <el-tree
        v-if="treeData.length"
        :key="treeKey"
        :data="treeData"
        node-key="id"
        :props="{ label: 'name', children: 'children' }"
        :default-expand-all="defaultExpandAll"
        :default-expanded-keys="defaultExpandedKeys"
        :expand-on-click-node="false"
        draggable
        :allow-drop="allowDrop"
        highlight-current
        @node-click="onNodeClick"
        @node-drop="onDrop"
      >
        <template #default="{ data }">
          <div class="node-row" @dblclick="focus(data)">
            <el-icon v-if="data.isGroup" class="group-icon"><Folder /></el-icon>
            <el-icon v-else class="mesh-icon"><Box /></el-icon>
            <span class="node-name" :title="`${data.name} (${data.id})`">{{ data.name }}</span>
            <span class="node-ops">
              <el-icon :class="{ off: !data.visible }" title="显隐" @click="toggleVisible(data, $event)">
                <View v-if="data.visible" />
                <Hide v-else />
              </el-icon>
              <el-icon :class="{ locked: data.locked }" title="锁定" @click="toggleLock(data, $event)">
                <Lock v-if="data.locked" />
                <Unlock v-else />
              </el-icon>
            </span>
          </div>
        </template>
      </el-tree>
      <div v-else class="empty-tip">
        <div>场景中暂无对象</div>
        <div>拖拽模型到中间视口即可创建实例</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.outline-body {
  padding: 4px;
}
.node-row {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  font-size: 11px;
  padding-right: 4px;
}
.node-name {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.node-ops {
  display: flex;
  gap: 8px;
  color: #7b8da4;
  opacity: 0;
  transition: opacity 0.15s;
}
.node-row:hover .node-ops {
  opacity: 1;
}
.node-ops .off {
  color: #55647a;
}
.node-ops .locked {
  color: var(--se-accent);
}
.group-icon {
  color: #ffd873;
}
.mesh-icon {
  color: #8ea9c8;
}
.head-ops {
  display: flex;
  gap: 8px;
  color: var(--se-text-dim);
  cursor: pointer;
}
</style>
