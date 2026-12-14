<script setup lang="ts">
import { computed, ref, shallowRef, watch, nextTick } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useModelStore } from '@/stores/modelStore'
import { useEditorStore } from '@/stores/editorStore'
import { PreviewRenderer } from '@/three/PreviewRenderer'
import { clone } from '@/utils/common'
import type { ModelItem, StateSelection } from '@/types'
import ModelStateEditor from './ModelStateEditor.vue'

const props = defineProps<{ modelId: string }>()
const visible = defineModel<boolean>({ default: false })
const store = useModelStore()
const editor = useEditorStore()

const activeTab = ref<'info' | 'state' | 'preview'>('info')
const draft = ref<ModelItem | null>(null)
const previewRef = ref<HTMLCanvasElement>()
/** 需用 shallowRef，避免 Vue 深度代理 three 对象树触发 modelViewMatrix 只读属性报错 */
const preview = shallowRef<PreviewRenderer | null>(null)
const partNames = ref<string[]>([])
const previewSelections = ref<StateSelection[]>([])
const loading = ref(false)

watch(
  () => [visible.value, props.modelId],
  async ([v]) => {
    if (!v) {
      preview.value?.dispose()
      preview.value = null
      return
    }
    const source = store.getModel(props.modelId)
    if (!source) return
    draft.value = clone(source)
    activeTab.value = 'info'
    partNames.value = []
    previewSelections.value = (source.stateAspects || []).map((a) => ({ aspectName: a.aspectName, stateValue: a.stateValues?.[0]?.name || '' }))
    await nextTick()
    initPreview()
  }
)

async function initPreview() {
  await nextTick()
  if (!previewRef.value || !draft.value) return
  try {
    preview.value?.dispose()
    preview.value = new PreviewRenderer(previewRef.value)
    await preview.value.load(draft.value.modelUrl, { rotate: true })
    partNames.value = preview.value.getPartNames()
    preview.value.applyPreviewState(draft.value.stateAspects, previewSelections.value)
  } catch (e: any) {
    ElMessage.error(`模型预览失败：${e?.message || e}`)
  }
}

function onTabChange() {
  if (activeTab.value === 'preview') {
    nextTick(() => {
      if (!preview.value) initPreview()
      else {
        preview.value.resize()
        preview.value.resetView()
      }
    })
  }
  if (activeTab.value === 'state') {
    nextTick(() => preview.value?.resize())
  }
}

function onStateChange() {
  if (!draft.value) return
  preview.value?.applyPreviewState(draft.value.stateAspects, previewSelections.value)
}

function onPreviewState(aspectName: string, stateName: string) {
  const target = previewSelections.value.find((s) => s.aspectName === aspectName)
  if (target) target.stateValue = stateName
  else previewSelections.value.push({ aspectName, stateValue: stateName })
  if (draft.value) preview.value?.applyPreviewState(draft.value.stateAspects, previewSelections.value)
}

async function save() {
  if (!draft.value) return
  if (!draft.value.name.trim()) return ElMessage.warning('模型名称不能为空')
  loading.value = true
  try {
    store.renameModel(draft.value.id, draft.value.name.trim())
    store.updateModel(draft.value.id, {
      categories: { ...draft.value.categories },
      description: draft.value.description,
      stateAspects: clone(draft.value.stateAspects)
    })
    // 同步已放入场景的实例表现
    editor.refreshInstancesByModel(draft.value.id)
    ElMessage.success('模型信息与状态配置已保存')
    visible.value = false
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}

async function removeModel() {
  if (!draft.value) return
  await ElMessageBox.confirm(
    `删除模型「${draft.value.name}」后，所有引用该模型的场景中该模型会消失，且不可恢复。是否继续？`,
    '删除模型',
    { type: 'warning', confirmButtonText: '确认删除' }
  )
  await store.removeModels([draft.value.id])
  ElMessage.success('模型已删除')
  visible.value = false
}

async function downloadModel() {
  if (!draft.value) return
  await store.downloadModel(draft.value.id)
}

const cover = computed(() => draft.value?.cover)
</script>

<template>
  <el-dialog v-model="visible" width="min(960px, 94vw)" top="6vh" destroy-on-close :title="`模型详情 · ${draft?.name || ''}`">
    <el-tabs v-model="activeTab" @tab-change="onTabChange">
      <el-tab-pane label="基本信息" name="info">
        <div v-if="draft" class="info-layout">
          <div class="cover-box">
            <img v-if="cover" :src="cover" alt="cover" />
            <div v-else class="no-cover">无封面</div>
            <div class="cover-meta mono">ID {{ draft.id }}</div>
          </div>
          <el-form label-width="82px" label-position="left" size="small" class="info-form">
            <el-form-item label="模型名称" required>
              <el-input v-model="draft.name" />
            </el-form-item>
            <el-form-item v-for="g in store.categoryGroups" :key="g.name" :label="g.name">
              <el-select v-model="draft.categories[g.name]" clearable filterable allow-create placeholder="未分类">
                <el-option v-for="item in g.categoryItems" :key="item.categoryName" :label="item.categoryName" :value="item.categoryName" />
              </el-select>
            </el-form-item>
            <el-form-item label="描述">
              <el-input v-model="draft.description" type="textarea" :rows="2" placeholder="模型用途说明" />
            </el-form-item>
            <el-form-item label="包围盒">
              <span class="mono hint">{{ draft.boundingBox.size.map((n) => n.toFixed(2)).join(' × ') }}</span>
            </el-form-item>
            <el-form-item label="来源">
              <span class="hint">{{ draft.uploaded ? '用户上传（本地数据目录）' : '参考项目模型库' }}</span>
            </el-form-item>
            <el-form-item label="操作">
              <div class="row-actions">
                <el-button size="small" @click="downloadModel"><el-icon><Download /></el-icon>下载原始模型</el-button>
                <el-button size="small" type="danger" plain @click="removeModel"><el-icon><Delete /></el-icon>删除模型</el-button>
              </div>
            </el-form-item>
          </el-form>
        </div>
      </el-tab-pane>

      <el-tab-pane label="模型状态" name="state">
        <ModelStateEditor v-if="draft" :model="draft" :part-names="partNames" @change="onStateChange" @preview="onPreviewState" />
        <div v-else class="empty-tip">加载中…</div>
      </el-tab-pane>

      <el-tab-pane label="模型预览" name="preview">
        <div class="preview-wrap">
          <canvas ref="previewRef" class="preview-canvas"></canvas>
          <div class="preview-side">
            <div class="section-title">状态切换</div>
            <div v-for="s in previewSelections" :key="s.aspectName" class="state-select">
              <span>{{ s.aspectName }}</span>
              <el-select v-model="s.stateValue" size="small" style="width: 130px" @change="() => preview?.applyPreviewState(draft!.stateAspects, previewSelections)">
                <el-option
                  v-for="v in (draft?.stateAspects.find((a) => a.aspectName === s.aspectName)?.stateValues || [])"
                  :key="v.name"
                  :label="v.name"
                  :value="v.name"
                /></el-select>
            </div>
            <div class="section-title">部件（{{ partNames.length }}）</div>
            <div class="part-names mono">
              <span v-for="n in partNames" :key="n">{{ n }}</span>
            </div>
            <div class="hint">拖动鼠标左键旋转预览，滚轮缩放。</div>
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="loading" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.info-layout {
  display: grid;
  grid-template-columns: 220px 1fr;
  gap: 16px;
}
.cover-box {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.cover-box img {
  width: 220px;
  height: 220px;
  object-fit: contain;
  background: #0d131b;
  border: 1px solid var(--se-border);
  border-radius: 6px;
}
.no-cover {
  width: 220px;
  height: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #4d5c70;
  border: 1px dashed var(--se-border);
  border-radius: 6px;
}
.cover-meta {
  font-size: 10px;
  color: var(--se-text-dim);
}
.info-form {
  max-width: 560px;
}
.preview-wrap {
  display: grid;
  grid-template-columns: 1fr 240px;
  gap: 12px;
}
.preview-canvas {
  width: 100%;
  height: 420px;
  background: #161d27;
  border: 1px solid var(--se-border);
  border-radius: 6px;
  display: block;
}
.preview-side {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.state-select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
  color: var(--se-text-dim);
}
.part-names {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 200px;
  overflow: auto;
  font-size: 10px;
  color: #8fa3ba;
  border: 1px solid var(--se-border);
  border-radius: 4px;
  padding: 6px;
}
</style>
