<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { ModelItem, ModelStateAspect, ModelStateValue, PartSetting, AffectingProperty } from '@/types'

const props = defineProps<{ model: ModelItem; partNames: string[] }>()
const emit = defineEmits<{ (e: 'change'): void; (e: 'preview', aspectName: string, stateName: string): void }>()

const aspectIndex = ref(0)
const stateIndex = ref(0)

const aspects = computed(() => props.model.stateAspects || [])
const aspect = computed<ModelStateAspect | undefined>(() => aspects.value[aspectIndex.value])
const states = computed(() => aspect.value?.stateValues || [])
const state = computed<ModelStateValue | undefined>(() => states.value[stateIndex.value])

watch(aspects, () => {
  if (aspectIndex.value >= aspects.value.length) aspectIndex.value = 0
})

function rgbToHex(rgb?: [number, number, number]) {
  if (!rgb) return '#ffffff'
  const h = (n: number) => n.toString(16).padStart(2, '0')
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return [255, 255, 255]
  const v = parseInt(m[1], 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

function getColor(part: PartSetting) {
  return rgbToHex(part.color)
}

function setColor(part: PartSetting, hex: string) {
  part.color = hexToRgb(hex)
  changed()
}

function changed() {
  emit('change')
}

async function addAspect() {
  const { value } = await ElMessageBox.prompt('状态方面名称，如：开关 / 灯色 / 方向', '新增状态方面', {
    inputValue: '开关',
    inputPattern: /\S+/
  })
  props.model.stateAspects = props.model.stateAspects || []
  props.model.stateAspects.push({
    aspectName: value.trim(),
    affectingProperties: ['COLOR'],
    stateValues: [],
    textStateSetting: {
      pivotPosition: [0, 0, 0],
      fontSize: 0.2,
      fontColor: [255, 255, 255],
      fontWeight: 'REGULAR',
      defaultContent: '',
      textAlign: 'center',
      verticalAlign: 'center',
      areaSize: [1, 0.5],
      padding: [0.05, 0.05]
    }
  })
  aspectIndex.value = props.model.stateAspects.length - 1
  changed()
}

async function removeAspect() {
  if (!aspect.value) return
  await ElMessageBox.confirm(`删除状态方面「${aspect.value.aspectName}」？`, '删除状态方面', { type: 'warning' })
  props.model.stateAspects.splice(aspectIndex.value, 1)
  aspectIndex.value = Math.max(0, aspectIndex.value - 1)
  changed()
}

async function addState() {
  if (!aspect.value) return ElMessage.warning('请先新增状态方面')
  const { value } = await ElMessageBox.prompt('状态名称，如：开 / 关 / 红灯', '新增状态', { inputValue: '开', inputPattern: /\S+/ })
  const name = value.trim()
  if (states.value.some((s) => s.name === name)) return ElMessage.error('状态名称已存在')
  aspects.value[aspectIndex.value].stateValues.push({ name, partSettings: [] })
  stateIndex.value = aspects.value[aspectIndex.value].stateValues.length - 1
  changed()
}

async function renameState() {
  if (!aspect.value || !state.value) return
  const { value } = await ElMessageBox.prompt('状态名称', '重命名状态', { inputValue: state.value.name, inputPattern: /\S+/ })
  state.value.name = value.trim()
  changed()
}

async function removeState() {
  if (!aspect.value || !state.value) return
  await ElMessageBox.confirm(`删除状态「${state.value.name}」？`, '删除状态', { type: 'warning' })
  aspect.value.stateValues.splice(stateIndex.value, 1)
  stateIndex.value = Math.max(0, stateIndex.value - 1)
  changed()
}

function addPart() {
  if (!state.value) return
  const name = props.partNames[0] || ''
  state.value.partSettings.push({ targetPartName: name, color: [254, 254, 254], position: [0, 0, 0], rotation: [0, 0, 0], visible: true })
  changed()
}

function removePart(index: number) {
  state.value?.partSettings.splice(index, 1)
  changed()
}

function previewCurrent() {
  if (!aspect.value || !state.value) return
  emit('preview', aspect.value.aspectName, state.value.name)
}

function toggleProp(prop: AffectingProperty) {
  if (!aspect.value) return
  const list = aspect.value.affectingProperties
  if (list.includes(prop)) aspect.value.affectingProperties = list.filter((p) => p !== prop)
  else aspect.value.affectingProperties = [...list, prop]
  changed()
}

const PROP_LABEL: Record<AffectingProperty, string> = {
  COLOR: '颜色',
  POSITION: '位置',
  ROTATION: '旋转',
  VISIBLE: '显隐',
  TEXT: '文字'
}
</script>

<template>
  <div class="state-editor">
    <div class="aspect-row">
      <el-select v-model="aspectIndex" size="small" placeholder="选择状态方面" style="width: 150px">
        <el-option v-for="(a, i) in aspects" :key="a.aspectName + i" :label="a.aspectName" :value="i" />
      </el-select>
      <el-button size="small" @click="addAspect"><el-icon><Plus /></el-icon>状态方面</el-button>
      <el-button size="small" :disabled="!aspect" @click="removeAspect"><el-icon><Delete /></el-icon>删除方面</el-button>
      <el-divider direction="vertical" />
      <el-button size="small" :disabled="!state" @click="renameState">重命名状态</el-button>
      <el-button size="small" :disabled="!state" @click="removeState">删除状态</el-button>
      <el-button size="small" type="warning" plain :disabled="!state" @click="previewCurrent">预览当前状态</el-button>
    </div>

    <div v-if="aspect" class="aspect-config">
      <div class="cfg-item">
        <label>方面名称</label>
        <el-input v-model="aspect.aspectName" size="small" style="width: 130px" @change="changed" />
      </div>
      <div class="cfg-item">
        <label>影响属性</label>
        <span class="prop-tags">
          <span
            v-for="(label, key) in PROP_LABEL"
            :key="key"
            class="prop-tag"
            :class="{ active: aspect.affectingProperties.includes(key as AffectingProperty) }"
            @click="toggleProp(key as AffectingProperty)"
            >{{ label }}</span
          >
        </span>
      </div>
      <div class="cfg-item">
        <label>默认文字</label>
        <el-input v-model="aspect.textStateSetting.defaultContent" size="small" placeholder="状态文字" style="width: 120px" @change="changed" />
      </div>
      <div class="cfg-item">
        <label>字号</label>
        <el-input-number v-model="aspect.textStateSetting.fontSize" :min="0.02" :step="0.02" size="small" controls-position="right" style="width: 90px" @change="changed" />
      </div>
      <div class="cfg-item">
        <label>字色</label>
        <el-color-picker
          :model-value="rgbToHex(aspect.textStateSetting.fontColor)"
          size="small"
          @change="(v: string | null) => { if (v) { aspect!.textStateSetting.fontColor = hexToRgb(v); changed() } }"
        />
      </div>
    </div>

    <div v-if="aspect" class="states-row">
      <span v-for="(s, i) in states" :key="s.name + i" class="state-chip" :class="{ active: i === stateIndex }" @click="stateIndex = i">
        {{ s.name }}
      </span>
      <span class="state-chip add" @click="addState">+ 状态</span>
    </div>

    <div v-if="state" class="parts-area">
      <div class="section-title">
        <span>部件表现 · {{ state.name }}</span>
        <el-button size="small" text @click="addPart"><el-icon><Plus /></el-icon>添加部件</el-button>
      </div>
      <div class="part-table">
        <div class="part-head">
          <span class="col-part">部件名称</span>
          <span class="col-vis">显隐</span>
          <span class="col-color">颜色</span>
          <span class="col-vec">位置 x / y / z</span>
          <span class="col-vec">旋转 x / y / z</span>
          <span class="col-op">操作</span>
        </div>
        <div v-for="(part, i) in state.partSettings" :key="i" class="part-row">
          <span class="col-part">
            <el-select v-model="part.targetPartName" size="small" filterable allow-create default-first-option placeholder="选择/输入部件名" @change="changed">
              <el-option v-for="n in partNames" :key="n" :label="n" :value="n" />
            </el-select>
          </span>
          <span class="col-vis">
            <el-switch v-model="part.visible" size="small" @change="changed" />
          </span>
          <span class="col-color">
            <el-color-picker :model-value="getColor(part)" size="small" @change="(v: string | null) => v && setColor(part, v)" />
          </span>
          <span class="col-vec">
            <el-input-number v-model="(part.position as number[])[0]" size="small" :step="0.01" :controls="false" @change="changed" />
            <el-input-number v-model="(part.position as number[])[1]" size="small" :step="0.01" :controls="false" @change="changed" />
            <el-input-number v-model="(part.position as number[])[2]" size="small" :step="0.01" :controls="false" @change="changed" />
          </span>
          <span class="col-vec">
            <el-input-number v-model="(part.rotation as number[])[0]" size="small" :step="1" :controls="false" @change="changed" />
            <el-input-number v-model="(part.rotation as number[])[1]" size="small" :step="1" :controls="false" @change="changed" />
            <el-input-number v-model="(part.rotation as number[])[2]" size="small" :step="1" :controls="false" @change="changed" />
          </span>
          <span class="col-op">
            <el-icon class="del" @click="removePart(i)"><Delete /></el-icon>
          </span>
        </div>
        <div v-if="!state.partSettings.length" class="empty-tip">该状态暂未配置部件，点击「添加部件」开始配置颜色/位置/旋转/显隐</div>
      </div>
      <div class="hint">
        部件的 targetPartName 需与 GLB 内的网格节点名称一致（模型预览面板可查看全部部件名）。位置为相对偏移，旋转为角度增量。
      </div>
    </div>
    <div v-else class="empty-tip">请选择或新增一个状态后配置部件表现</div>
  </div>
</template>

<style scoped>
.state-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.aspect-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.aspect-config {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  padding: 8px;
  border: 1px dashed var(--se-border);
  border-radius: 5px;
  background: #101720;
}
.cfg-item {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--se-text-dim);
}
.prop-tags {
  display: flex;
  gap: 4px;
}
.prop-tag {
  padding: 2px 8px;
  border-radius: 10px;
  border: 1px solid var(--se-border);
  cursor: pointer;
  font-size: 11px;
}
.prop-tag.active {
  border-color: rgba(255, 197, 61, 0.7);
  color: #ffd873;
  background: rgba(255, 197, 61, 0.12);
}
.states-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.state-chip {
  padding: 3px 12px;
  border-radius: 12px;
  border: 1px solid var(--se-border);
  cursor: pointer;
  font-size: 11px;
  background: #131a23;
}
.state-chip.active {
  border-color: rgba(74, 163, 255, 0.8);
  background: rgba(74, 163, 255, 0.15);
}
.state-chip.add {
  border-style: dashed;
  color: var(--se-text-dim);
}
.parts-area {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.part-table {
  border: 1px solid var(--se-border);
  border-radius: 5px;
  overflow: hidden;
}
.part-head,
.part-row {
  display: grid;
  grid-template-columns: 1.35fr 60px 60px 1.5fr 1.5fr 44px;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
}
.part-head {
  background: #18212c;
  font-size: 11px;
  color: var(--se-text-dim);
}
.part-row {
  border-top: 1px solid #1e2833;
}
.col-vec {
  display: flex;
  gap: 2px;
}
.col-vec :deep(.el-input-number) {
  width: 100%;
}
.col-vis,
.col-color,
.col-op {
  display: flex;
  justify-content: center;
}
.col-op .del {
  cursor: pointer;
  color: #ff8080;
}
</style>
