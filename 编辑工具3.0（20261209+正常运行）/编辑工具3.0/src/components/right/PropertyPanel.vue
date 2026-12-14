<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { askConfirm } from '@/utils/dialog'
import { useEditorStore } from '@/stores/editorStore'
import { useModelStore } from '@/stores/modelStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import type { SceneObjectInstance } from '@/types'

const editor = useEditorStore()
const modelStore = useModelStore()

const node = computed<SceneObjectInstance | null>(() => editor.selectedNode)
const model = computed(() => (node.value ? modelStore.getModel(node.value.modelId) : null))

const form = reactive({
  name: '',
  code: '',
  position: [0, 0, 0] as number[],
  rotation: [0, 0, 0] as number[],
  scale: [1, 1, 1] as number[],
  labelText: '',
  customJson: ''
})

const jsonError = ref('')

const nodeSignature = computed(() => {
  const n = node.value
  if (!n) return ''
  return [n.id, n.name, n.code, ...n.position, ...n.rotation.slice(0, 3), ...n.scale, n.labelText || '', n.customJson || ''].join('|')
})

watch(
  nodeSignature,
  () => {
    const n = node.value
    if (!n) return
    form.name = n.name
    form.code = n.code
    form.position = [...n.position]
    form.rotation = [n.rotation[0], n.rotation[1], n.rotation[2]]
    form.scale = [...n.scale]
    form.labelText = n.labelText || ''
    form.customJson = n.customJson || ''
    jsonError.value = ''
  },
  { immediate: true }
)

function applyTransform() {
  if (!node.value) return
  editor.updateInstance(node.value.id, {
    position: [...form.position] as [number, number, number],
    rotation: [form.rotation[0], form.rotation[1], form.rotation[2], node.value.rotation[3] || 'XYZ'],
    scale: [...form.scale] as [number, number, number]
  })
  editor.commitTransform(node.value.id)
}

function applyMeta() {
  if (!node.value) return
  editor.updateInstance(node.value.id, { name: form.name, code: form.code, labelText: form.labelText })
  getSceneManager()?.applyInstanceState(node.value)
}

function onStateChange(aspectName: string, stateValue: string) {
  if (!node.value) return
  editor.setInstanceState(node.value.id, aspectName, stateValue)
}

function stateValueOf(aspectName: string) {
  return node.value?.defaultStateSettings.find((s) => s.aspectName === aspectName)?.stateValue || ''
}

function validateJson() {
  if (!form.customJson.trim()) {
    jsonError.value = ''
    return true
  }
  try {
    JSON.parse(form.customJson)
    jsonError.value = ''
    return true
  } catch (e: any) {
    jsonError.value = e.message
    return false
  }
}

function applyJson() {
  if (!node.value) return
  if (!validateJson()) return ElMessage.error('JSON 格式不正确')
  editor.updateInstance(node.value.id, { customJson: form.customJson })
  ElMessage.success('扩展数据已保存')
}

function formatJson() {
  if (!form.customJson.trim()) return
  try {
    form.customJson = JSON.stringify(JSON.parse(form.customJson), null, 2)
    jsonError.value = ''
  } catch (e: any) {
    jsonError.value = e.message
  }
}

function focusNode() {
  if (node.value) getSceneManager()?.focusInstance(node.value.id)
}

async function removeNode() {
  if (!node.value) return
  if (!(await askConfirm(`删除对象「${node.value.name}」？`, '删除对象'))) return
  editor.removeInstances([node.value.id])
}

function groupSelected() {
  editor.groupInstances(editor.selectedIds)
  ElMessage.success('已打组')
}

function deleteSelected() {
  editor.removeInstances(editor.selectedIds)
}

const multi = computed(() => editor.selectedNodes.length > 1)
const none = computed(() => editor.selectedNodes.length === 0)
</script>

<template>
  <div class="panel">
    <div class="panel-header">
      <span class="title"><el-icon><Setting /></el-icon>属性设置</span>
      <span v-if="node" class="mono node-id">{{ node.id }}</span>
    </div>
    <div class="panel-body scroll-y">
      <!-- 单选：完整属性 -->
      <template v-if="node">
        <div class="field">
          <label>名称</label>
          <el-input v-model="form.name" size="small" @change="applyMeta" />
        </div>
        <div class="field">
          <label>编号</label>
          <el-input v-model="form.code" size="small" placeholder="自定义编号，如 GD-01" @change="applyMeta" />
        </div>

        <div class="section-title">
          <span>变换</span>
          <el-button size="small" text @click="focusNode"><el-icon><Aim /></el-icon>定位</el-button>
        </div>
        <div class="vec-block">
          <span class="vec-label">位置</span>
          <div class="num-grid">
            <el-input-number v-for="(_, i) in 3" :key="'p' + i" v-model="form.position[i]" size="small" :step="0.01" :controls="false" @change="applyTransform" />
          </div>
        </div>
        <div class="vec-block">
          <span class="vec-label">旋转°</span>
          <div class="num-grid">
            <el-input-number v-for="(_, i) in 3" :key="'r' + i" v-model="form.rotation[i]" size="small" :step="1" :controls="false" @change="applyTransform" />
          </div>
        </div>
        <div class="vec-block">
          <span class="vec-label">缩放</span>
          <div class="num-grid">
            <el-input-number v-for="(_, i) in 3" :key="'s' + i" v-model="form.scale[i]" size="small" :step="0.1" :precision="3" :controls="false" @change="applyTransform" />
          </div>
        </div>

        <template v-if="model && model.stateAspects.length">
          <div class="section-title">默认状态</div>
          <div v-for="aspect in model.stateAspects" :key="aspect.aspectName" class="field">
            <label>{{ aspect.aspectName }}</label>
            <el-select
              :model-value="stateValueOf(aspect.aspectName)"
              size="small"
              placeholder="无状态"
              clearable
              @change="(v: string) => onStateChange(aspect.aspectName, v || '')"
            >
              <el-option v-for="s in aspect.stateValues" :key="s.name" :label="s.name" :value="s.name" />
            </el-select>
          </div>
        </template>

        <div class="section-title">文字标签</div>
        <div class="field">
          <label>内容</label>
          <el-input v-model="form.labelText" size="small" placeholder="留空不显示标签" @change="applyMeta" />
        </div>

        <div class="section-title">
          <span>扩展数据（JSON）</span>
          <span class="json-actions">
            <el-button size="small" text @click="formatJson">格式化</el-button>
            <el-button size="small" text @click="applyJson">保存</el-button>
          </span>
        </div>
        <el-input v-model="form.customJson" type="textarea" :rows="4" size="small" placeholder='{"deviceId":"xxx","line":"长沙2号线"}' @blur="validateJson" />
        <div v-if="jsonError" class="json-error">{{ jsonError }}</div>

        <div class="section-title">模型信息</div>
        <div class="model-info">
          <div><span>模型</span>{{ model?.name || '（虚拟组）' }}</div>
          <div><span>modelId</span><span class="mono">{{ node.modelId || '-' }}</span></div>
          <div><span>子对象</span>{{ node.children.length }}</div>
        </div>

        <div class="row-actions" style="margin-top: 10px">
          <el-button size="small" type="danger" plain @click="removeNode"><el-icon><Delete /></el-icon>删除对象</el-button>
        </div>
      </template>

      <!-- 多选 -->
      <template v-else-if="multi">
        <div class="section-title">已选 {{ editor.selectedNodes.length }} 个对象</div>
        <div class="multi-list">
          <div v-for="n in editor.selectedNodes" :key="n.id" class="multi-item">
            <span>{{ n.name }}</span>
            <span class="mono">{{ n.id }}</span>
          </div>
        </div>
        <div class="row-actions" style="margin-top: 10px">
          <el-button size="small" @click="groupSelected"><el-icon><FolderAdd /></el-icon>打组</el-button>
          <el-button size="small" type="danger" plain @click="deleteSelected"><el-icon><Delete /></el-icon>删除</el-button>
        </div>
      </template>

      <!-- 未选中：场景概要 -->
      <template v-else>
        <div class="section-title">场景概要</div>
        <div class="scene-summary">
          <div><span>场景名称</span>{{ editor.currentSceneName }}</div>
          <div><span>实例数量</span>{{ editor.instanceCount }}</div>
          <div><span>相机点位</span>{{ editor.cameras.length }}</div>
          <div><span>保存状态</span>{{ editor.dirty ? '有未保存修改' : '已保存/未修改' }}</div>
          <div v-if="editor.sceneBounds">
            <span>包围盒中心</span>{{ editor.sceneBounds.center.map((n) => n.toFixed(2)).join(', ') }}
          </div>
          <div v-if="editor.sceneBounds">
            <span>包围盒尺寸</span>{{ editor.sceneBounds.size.map((n) => n.toFixed(2)).join(', ') }}
          </div>
        </div>
        <div class="empty-tip">
          在视口中单击对象，或在大纲树中选择节点后，这里会显示位置、旋转、缩放、默认状态与扩展数据。
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.node-id {
  font-size: 10px;
  color: var(--se-text-dim);
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 5px;
}
.field label {
  width: 33px;
  flex: 0 0 33px;
  font-size: 11px;
  color: var(--se-text-dim);
}
.field :deep(.el-input),
.field :deep(.el-select) {
  flex: 1;
}
.vec-block {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.vec-label {
  width: 40px;
  flex: 0 0 40px;
  font-size: 11px;
  color: var(--se-text-dim);
}
.num-grid {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 3px;
}
.json-actions {
  display: flex;
  gap: 2px;
}
.json-error {
  color: #ff8080;
  font-size: 10px;
  margin-top: 2px;
}
.model-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11px;
  color: var(--se-text);
}
.model-info div {
  display: flex;
  justify-content: space-between;
  border-bottom: 1px dashed #222c39;
  padding: 2px 0;
}
.model-info span:first-child {
  color: var(--se-text-dim);
}
.multi-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-height: 260px;
  overflow: auto;
}
.multi-item {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  padding: 3px 4px;
  border-bottom: 1px dashed #222c39;
}
.multi-item .mono {
  color: var(--se-text-dim);
  font-size: 10px;
}
.scene-summary {
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 11px;
}
.scene-summary div {
  display: flex;
  justify-content: space-between;
  padding: 2px 0;
  border-bottom: 1px dashed #222c39;
}
.scene-summary span:first-child {
  color: var(--se-text-dim);
}
</style>
