<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import * as XLSX from 'xlsx'
import { useProjectStore } from '@/stores/projectStore'
import { useModelStore } from '@/stores/modelStore'
import { useEditorStore } from '@/stores/editorStore'
import { useUiStore } from '@/stores/uiStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import { assetUrl, downloadJson, downloadText, readFileText } from '@/utils/common'
import { buildCabinetScene, buildStationScene, buildTrackScene, type CabinetRow } from '@/services/generate'

const visible = defineModel<boolean>({ default: false })
const projectStore = useProjectStore()
const modelStore = useModelStore()
const editor = useEditorStore()
const ui = useUiStore()

const tab = ref<'cabinet' | 'station' | 'track'>('cabinet')
const loading = ref(false)

/* ---------------- 设备室 ---------------- */
const cabinetModelId = ref('')
const rows = ref<CabinetRow[]>([])
const capacity = ref(5)
const stepX = ref(0.8)
const stepZ = ref(2)
const boardTypes = ref<{ typeName: string; modelId: string }[]>([])
const fileName = ref('')

const cabinetModels = computed(() => modelStore.models.filter((m) => m.categories?.['机柜类型'] || /GuiTi|机柜|Cabinet/i.test(m.name)))
const allModels = computed(() => modelStore.models)

const boardOptions = computed(() => modelStore.models.filter((m) => /BanKa|板卡/i.test(m.name)))

watch(
  visible,
  (v) => {
    if (!v) return
    const cfg = projectStore.config.generate
    cabinetModelId.value =
      modelStore.models.find((m) => m.name === 'ATS_GuiTi')?.id ||
      cabinetModels.value[0]?.id ||
      modelStore.models[0]?.id ||
      ''
    boardTypes.value = cfg.cabinet.boardTypes?.length
      ? cfg.cabinet.boardTypes.map((b) => ({ ...b }))
      : [
          { typeName: 'MIC', modelId: modelStore.models.find((m) => m.name === 'BanKa_MIC')?.id || '' },
          { typeName: 'SDI', modelId: modelStore.models.find((m) => m.name === 'BanKa_SDI')?.id || '' },
          { typeName: 'SDOV', modelId: modelStore.models.find((m) => m.name === 'BanKa_SDOV')?.id || '' }
        ]
    capacity.value = cfg.cabinet.cabinetCapacityPerRow || 5
    stepX.value = cfg.cabinet.cabinetStep?.x || 0.8
    stepZ.value = cfg.cabinet.cabinetStep?.z || 2
    if (!rows.value.length) {
      rows.value = [
        { name: '机柜_CI主机柜', type: 'ATS', boards: 'MIC×2,SDI×1' },
        { name: '机柜_DCS-01', type: 'DCS', boards: 'SDI×2,SDOV×1' },
        { name: '机柜_ZC-01', type: 'ZC', boards: 'SMG×1,KB×2' }
      ]
    }
  },
  { immediate: true }
)

function downloadCabinetTemplate() {
  downloadText('信号设备室-样板.csv', '机柜名称,机柜类型,板卡配置,备注\n机柜_CI主机柜,ATS,"MIC×2,SDI×1",示例\n', 'text/csv')
}

async function onExcelChange(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  fileName.value = file.name
  try {
    const buf = await file.arrayBuffer()
    const wb = XLSX.read(buf, { type: 'array' })
    const sheet = wb.Sheets[wb.SheetNames[0]]
    const matrix = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, blankrows: false })
    if (!matrix.length) throw new Error('表格为空')
    const header = matrix[0].map((c) => String(c ?? '').trim())
    const findColumn = (patterns: RegExp[], fallback: number) => {
      const idx = header.findIndex((h) => patterns.some((p) => p.test(h)))
      return idx >= 0 ? idx : fallback
    }
    const nameCol = findColumn([/机柜名称/, /柜名/, /^名称/], 0)
    const typeCol = findColumn([/机柜类型/, /^类型/], 1)
    const boardCol = findColumn([/板卡/, /配置/], 2)
    rows.value = matrix
      .slice(1)
      .map((r) => ({
        name: String(r[nameCol] ?? '').trim(),
        type: String(r[typeCol] ?? '').trim(),
        boards: String(r[boardCol] ?? '').trim()
      }))
      .filter((r) => r.name)
    ElMessage.success(`已解析 ${rows.value.length} 行机柜数据`)
  } catch (err: any) {
    ElMessage.error(`Excel 解析失败：${err?.message || err}`)
  } finally {
    input.value = ''
  }
}

function addRow() {
  rows.value.push({ name: `机柜_${rows.value.length + 1}`, type: 'ATS', boards: '' })
}

function removeRow(i: number) {
  rows.value.splice(i, 1)
}

async function genCabinet() {
  if (!rows.value.length) return ElMessage.warning('请先导入 Excel 或添加机柜行')
  loading.value = true
  try {
    await ui.withLoading('正在生成信号设备室（机柜与板卡）…', async () => {
      const result = buildCabinetScene({
        rows: rows.value,
        cabinetModelId: cabinetModelId.value,
        boardTypes: boardTypes.value.filter((b) => b.modelId),
        cfg: {
          boardTypes: boardTypes.value,
          cabinetStep: { x: stepX.value, z: stepZ.value },
          firstCabinetPos: { x: 0, y: 0, z: 0 },
          cabinetCapacityPerRow: capacity.value,
          boardWidth: 0.0245,
          boardNamePrefix: 'BanKa_'
        }
      })
      // 记住本次排布参数，下次打开自动带出
      const cfg = projectStore.config
      cfg.generate.cabinet.boardTypes = boardTypes.value
      cfg.generate.cabinet.cabinetStep = { x: stepX.value, z: stepZ.value }
      cfg.generate.cabinet.cabinetCapacityPerRow = capacity.value
      projectStore.saveConfig()
      projectStore.touchProject()
      ElMessage.success(`已生成 ${result.cabinets} 个机柜、${result.boards} 块板卡`)
      visible.value = false
      // 等三维场景重建完成（模型首次加载较慢）
      await nextTick()
      await getSceneManager()?.awaitReady()
    })
    getSceneManager()?.frameAll()
  } catch (e: any) {
    ElMessage.error(e.message)
  } finally {
    loading.value = false
  }
}

/* ---------------- 全景车站 / 轨道 ---------------- */
const stationJson = ref('')
const trackJson = ref('')

async function loadTemplate(kind: 'station' | 'track') {
  try {
    const res = await fetch(assetUrl(`templates/${kind}-template.json`))
    const text = await res.text()
    if (kind === 'station') stationJson.value = text
    else trackJson.value = text
    ElMessage.success('样板已载入')
  } catch {
    ElMessage.error('样板载入失败')
  }
}

function downloadTemplate(kind: 'station' | 'track') {
  const text = kind === 'station' ? stationJson.value : trackJson.value
  if (!text.trim()) return ElMessage.warning('当前没有可下载的配置')
  downloadText(`${kind === 'station' ? '全景车站' : '轨道车站'}-样板.json`, text)
}

async function importJsonFile(kind: 'station' | 'track', e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await readFileText(file)
    if (kind === 'station') stationJson.value = text
    else trackJson.value = text
    ElMessage.success(`已导入 ${file.name}`)
  } catch (err: any) {
    ElMessage.error(`读取失败：${err?.message || err}`)
  } finally {
    input.value = ''
  }
}

async function genStation() {
  try {
    await ui.withLoading('正在生成全景车站场景…', async () => {
      const config = JSON.parse(stationJson.value)
      if (!config.station) throw new Error('缺少 station 字段')
      const r = buildStationScene(config)
      projectStore.touchProject()
      ElMessage.success(`已生成车站「${r.main}」及 ${r.devices} 个设备`)
      visible.value = false
      await nextTick()
      await getSceneManager()?.awaitReady()
    })
    getSceneManager()?.frameAll()
  } catch (e: any) {
    ElMessage.error(`生成失败：${e?.message || e}`)
  }
}

async function genTrack() {
  try {
    await ui.withLoading('正在生成轨道车站场景（轨段拼接）…', async () => {
      const config = JSON.parse(trackJson.value)
      const r = buildTrackScene(config)
      projectStore.touchProject()
      ElMessage.success(`已生成 ${r.segments} 段轨道、${r.devices} 个设备`)
      visible.value = false
      await nextTick()
      await getSceneManager()?.awaitReady()
    })
    getSceneManager()?.frameAll()
  } catch (e: any) {
    ElMessage.error(`生成失败：${e?.message || e}`)
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="批量生成场景" width="min(980px, 96vw)" top="4vh" destroy-on-close append-to-body class="generate-dialog">
    <el-tabs v-model="tab">
      <el-tab-pane label="信号设备室" name="cabinet">
        <div class="cabinet-layout">
          <div class="left">
            <div class="section-title">
              <span>1. 机柜数据（Excel / CSV）</span>
              <el-button size="small" text @click="downloadCabinetTemplate"><el-icon><Download /></el-icon>下载样板</el-button>
            </div>
            <div class="row-actions">
              <label class="file-btn">
                <el-icon><Upload /></el-icon>导入 Excel
                <input type="file" accept=".xlsx,.xls,.csv" style="display: none" @change="onExcelChange" />
              </label>
              <el-button size="small" @click="addRow"><el-icon><Plus /></el-icon>添加行</el-button>
              <span class="hint" v-if="fileName">{{ fileName }}</span>
            </div>
            <div class="rows-table">
              <div class="rows-head">
                <span>机柜名称</span><span>类型</span><span>板卡配置（如 MIC×2,SDI×1）</span><span></span>
              </div>
              <div v-for="(r, i) in rows" :key="i" class="rows-item">
                <el-input v-model="r.name" size="small" />
                <el-input v-model="r.type" size="small" />
                <el-input v-model="r.boards" size="small" />
                <el-icon class="del" @click="removeRow(i)"><Delete /></el-icon>
              </div>
              <div v-if="!rows.length" class="empty-tip">导入 Excel 或手动添加机柜行</div>
            </div>
          </div>

          <div class="right">
            <div class="section-title">2. 机柜与板卡模型</div>
            <div class="field">
              <label>机柜模型</label>
              <el-select v-model="cabinetModelId" size="small" filterable style="flex: 1">
                <el-option v-for="m in cabinetModels.length ? cabinetModels : allModels" :key="m.id" :label="`${m.name} (${m.id})`" :value="m.id" />
              </el-select>
            </div>
            <div class="board-list">
              <div v-for="(b, i) in boardTypes" :key="i" class="board-row">
                <el-input v-model="b.typeName" size="small" placeholder="类型" style="width: 76px" />
                <el-select v-model="b.modelId" size="small" filterable style="flex: 1">
                  <el-option v-for="m in boardOptions.length ? boardOptions : allModels" :key="m.id" :label="m.name" :value="m.id" />
                </el-select>
                <el-icon class="del" @click="boardTypes.splice(i, 1)"><Delete /></el-icon>
              </div>
              <el-button size="small" text @click="boardTypes.push({ typeName: '', modelId: '' })"><el-icon><Plus /></el-icon>添加板卡类型</el-button>
            </div>

            <div class="section-title">3. 排布参数</div>
            <div class="param-grid">
              <div class="field"><label>每行容量</label><el-input-number v-model="capacity" size="small" :min="1" :max="50" controls-position="right" /></div>
              <div class="field"><label>X 间距</label><el-input-number v-model="stepX" size="small" :step="0.05" controls-position="right" /></div>
              <div class="field"><label>Z 间距</label><el-input-number v-model="stepZ" size="small" :step="0.1" controls-position="right" /></div>
            </div>
            <div class="hint">机柜按行优先排布，板卡自机柜顶部向下堆叠；板卡模型的高度取自模型包围盒。</div>
          </div>
        </div>
        <div class="dialog-footer">
          <el-button @click="visible = false">取消</el-button>
          <el-button type="primary" :loading="loading" @click="genCabinet">生成设备室场景</el-button>
        </div>
      </el-tab-pane>

      <el-tab-pane label="全景车站" name="station">
        <div class="row-actions" style="margin-bottom: 8px">
          <label class="file-btn">
            <el-icon><Upload /></el-icon>导入 JSON 文件
            <input
              type="file"
              accept=".json"
              style="display: none"
              @change="(e: Event) => importJsonFile('station', e)"
            />
          </label>
          <el-button size="small" @click="loadTemplate('station')"><el-icon><DocumentCopy /></el-icon>载入样板</el-button>
          <el-button size="small" @click="downloadTemplate('station')"><el-icon><Download /></el-icon>下载样板</el-button>
        </div>
        <el-input v-model="stationJson" type="textarea" :rows="14" placeholder='{ "station": { "modelName": "House", "position": [0,0,0] }, "devices": [ { "modelName": "ATS_GuiTi", "position": [2,0,1] } ] }' />
        <div class="hint">字段说明：station 为主模型（可用 modelName 或 modelId），devices 为站内设备，position 相对车站坐标。</div>
        <div class="dialog-footer">
          <el-button @click="visible = false">取消</el-button>
          <el-button type="primary" @click="genStation">生成全景车站</el-button>
        </div>
      </el-tab-pane>

      <el-tab-pane label="轨道车站" name="track">
        <div class="row-actions" style="margin-bottom: 8px">
          <label class="file-btn">
            <el-icon><Upload /></el-icon>导入 JSON 文件
            <input
              type="file"
              accept=".json"
              style="display: none"
              @change="(e: Event) => importJsonFile('track', e)"
            />
          </label>
          <el-button size="small" @click="loadTemplate('track')"><el-icon><DocumentCopy /></el-icon>载入样板</el-button>
          <el-button size="small" @click="downloadTemplate('track')"><el-icon><Download /></el-icon>下载样板</el-button>
        </div>
        <el-input v-model="trackJson" type="textarea" :rows="14" placeholder='{ "axis": "z", "segments": [ { "modelName20M": "XianLu_GuiDao_20", "count20M": 2 } ], "station": {...} }' />
        <div class="hint">字段说明：segments 按顺序沿 axis 拼接 20M/5M 轨道段；station 为车站主体，devices 作为车站子对象。</div>
        <div class="dialog-footer">
          <el-button @click="visible = false">取消</el-button>
          <el-button type="primary" @click="genTrack">生成轨道车站</el-button>
        </div>
      </el-tab-pane>
    </el-tabs>
  </el-dialog>
</template>

<style scoped>
.cabinet-layout {
  display: grid;
  grid-template-columns: 1.15fr 1fr;
  gap: 16px;
}
.file-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 1px solid var(--se-border);
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}
.rows-table {
  margin-top: 8px;
  border: 1px solid var(--se-border);
  border-radius: 5px;
  overflow: hidden;
  max-height: 300px;
  overflow-y: auto;
}
.rows-head,
.rows-item {
  display: grid;
  grid-template-columns: 1.1fr 0.6fr 1.6fr 30px;
  gap: 4px;
  align-items: center;
  padding: 4px 6px;
}
.rows-head {
  background: #18212c;
  font-size: 11px;
  color: var(--se-text-dim);
  position: sticky;
  top: 0;
}
.rows-item {
  border-top: 1px solid #1e2833;
}
.rows-item .del {
  color: #ff8080;
  cursor: pointer;
  justify-self: center;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field label {
  width: 62px;
  font-size: 11px;
  color: var(--se-text-dim);
  flex: 0 0 62px;
}
.board-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 6px;
}
.board-row {
  display: flex;
  gap: 4px;
  align-items: center;
}
.board-row .del {
  color: #ff8080;
  cursor: pointer;
}
.param-grid {
  display: grid;
  grid-template-columns: 1fr;
}
.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 10px;
}
</style>
