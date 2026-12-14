<script setup lang="ts">
import { computed, ref } from 'vue'

const visible = defineModel<boolean>({ default: false })
defineEmits<{ (e: 'replay-onboarding'): void }>()

/* ------------------------------ 索引锚点 ------------------------------ */

type SectionKey = 'ops' | 'shortcuts' | 'mouse' | 'steps' | 'tips'

const sectionIndex: { key: SectionKey; label: string; icon: string }[] = [
  { key: 'ops', label: '功能操作索引', icon: 'Menu' },
  { key: 'shortcuts', label: '快捷键', icon: 'Operation' },
  { key: 'mouse', label: '鼠标与拖拽', icon: 'Mouse' },
  { key: 'steps', label: '场景搭建流程', icon: 'Guide' },
  { key: 'tips', label: '注意事项', icon: 'Warning' }
]

const activeSection = ref<SectionKey>('ops')
const activeLabel = computed(() => sectionIndex.find((s) => s.key === activeSection.value)?.label || '')
const showIndex = ref(true)

function goto(key: SectionKey) {
  activeSection.value = key
}

function jumpTo(key: SectionKey) {
  activeSection.value = key
}

/* ------------------------------ 功能操作索引 ------------------------------ */

interface OpItem {
  name: string
  where: string
  desc: string
}

interface OpGroup {
  id: string
  title: string
  items: OpItem[]
}

/** 覆盖系统每个功能操作，按「页面 / 模块」分组，作为索引查阅 */
const opGroups: OpGroup[] = [
  {
    id: 'workspace',
    title: '数据目录（全局）',
    items: [
      { name: '连接数据目录', where: '项目管理页 · 右上角', desc: '选择本地文件夹作为数据仓库；Chrome/Edge 直接写磁盘，Firefox/Safari 自动改用浏览器内仓库。' },
      { name: '切换到磁盘目录', where: '状态条 / 项目管理页（浏览器仓库模式下）', desc: '把浏览器内仓库切换为真实磁盘文件夹；需 Chromium 内核浏览器。' },
      { name: '重新授权目录', where: '顶部状态条（黄色状态时）', desc: '浏览器重启后目录授权失效，点此重新授权，无需重新选择文件夹。' },
      { name: '查看目录状态', where: '编辑页顶部状态条 / AI 助手「目录状态」', desc: '查看已连接/未连接、根目录名与当前项目文件夹。' }
    ]
  },
  {
    id: 'project',
    title: '项目管理',
    items: [
      { name: '新建项目', where: '项目管理页 · 右上角', desc: '创建独立项目；模型库由公共模型播种，场景库为空。' },
      { name: '进入编辑', where: '项目卡片 / 列表行', desc: '打开该项目进入三维编辑页。' },
      { name: '重命名', where: '项目卡片操作区', desc: '修改项目名称。' },
      { name: '复制项目', where: '项目卡片操作区', desc: '连模型库、上传 GLB、场景库一起复制为副本项目。' },
      { name: '归档 / 恢复', where: '项目卡片操作区 / 归档箱', desc: '项目文件夹整体移入 archive/，可随时恢复；不影响模型与场景文件。' },
      { name: '彻底删除', where: '项目卡片操作区', desc: '删除项目并清理磁盘项目文件夹，需输入项目名确认，不可恢复。' },
      { name: '检索 / 排序 / 布局', where: '项目管理页工具栏', desc: '按名称模糊搜索；按创建/修改时间排序；卡片与列表两种布局。' },
      { name: '模型库 / 场景库管理', where: '项目卡片操作区 / 顶部页签', desc: '不进入编辑页直接管理该项目的模型与场景。' }
    ]
  },
  {
    id: 'model',
    title: '模型库',
    items: [
      { name: '浏览与筛选', where: '左侧「模型库」面板 / 模型库管理页', desc: '按标签组/标签筛选、按名称/ID/描述搜索，卡片与列表布局可切换。' },
      { name: '放置模型', where: '模型卡片拖入视口', desc: '落点投影到地面创建实例；或点卡片「+」按视角中心加入。' },
      { name: '上传模型', where: '模型库工具栏 · 上传按钮', desc: '上传 GLB 文件写入数据目录 models/files，并生成封面与缩略图。' },
      { name: '编辑模型信息', where: '模型卡片操作区', desc: '修改名称、标签、描述；重新生成封面。' },
      { name: '重新关联文件', where: '模型卡片（文件缺失时）', desc: '磁盘 GLB 被删除后，重新选择本地文件恢复关联。' },
      { name: '批量删除', where: '模型库管理页', desc: '多选后一次性删除模型及其文件。' },
      { name: '分类管理', where: '模型库管理页 · 标签组', desc: '维护标签组与标签，用于模型筛选。' }
    ]
  },
  {
    id: 'scene',
    title: '场景库',
    items: [
      { name: '打开场景', where: '场景卡片 / 场景库管理页', desc: '载入场景 JSON 并构建三维实例。' },
      { name: '新建 / 复制 / 重命名 / 移动', where: '场景卡片操作区', desc: '维护场景目录结构；移动到指定文件夹。' },
      { name: '版本备份 / 恢复', where: '场景卡片「版本」', desc: '列出 .bak 历史快照，可恢复或删除；恢复前会再备份当前版本。' },
      { name: '下载 JSON', where: '场景卡片 / 工具栏', desc: '导出实例树、包围盒与相机点位为 JSON 文件。' },
      { name: '导入 JSON', where: '工具栏 · 打开 JSON', desc: '导入外部场景文件继续编辑。' },
      { name: '删除场景', where: '场景卡片操作区', desc: '删除场景 JSON 与封面（含备份）。' }
    ]
  },
  {
    id: 'edit',
    title: '三维编辑 · 视口与工具栏',
    items: [
      { name: '撤销 / 重做', where: '左侧工具栏「历史」或 Ctrl+Z / Ctrl+Shift+Z', desc: '回退或重做最近操作。' },
      { name: '变换模式', where: '左侧工具栏「变换」', desc: '平移(XYZ) / 升降(仅Y) / 旋转(Y轴) / 任意旋转(XYZ) / 取消变换。' },
      { name: '重新摆放', where: '左侧工具栏「视图」', desc: '选中对象的位置、旋转、缩放全部归零。' },
      { name: '框选模式', where: '左侧工具栏', desc: '左键拖拽框选对象，Shift 追加选择。' },
      { name: '网格显示 / 吸附', where: '左侧工具栏', desc: '开关网格；吸附步长 0.5 / 1 / 2m 可切换。' },
      { name: '自适应视角', where: '左侧工具栏「瞄准」图标', desc: '相机自动框选全部对象。' },
      { name: '性能面板', where: '左侧工具栏「曲线」图标', desc: '查看实例数、DrawCall、几何体与纹理统计。' },
      { name: '复制 / 阵列 / 打组 / 解组 / 删除', where: '右侧工具栏「对象」', desc: '复制选中；按行列间距阵列；多选拼组；拆散组；删除。' },
      { name: '批量生成', where: '右侧工具栏「文件」', desc: '设备室（Excel/CSV 机柜清单）/ 全景车站 / 轨道车站，JSON 配置可下载样板。' },
      { name: '保存场景', where: '右侧黄色「保存」按钮', desc: '命名、选目录、标签与封面后写入场景库；未连接目录时置灰。' },
      { name: '导出 / 导入 / 截图 / 清空', where: '右侧工具栏「文件」', desc: '下载场景 JSON；导入 JSON；导出当前视角截图；清空场景（不可撤销）。' }
    ]
  },
  {
    id: 'panels',
    title: '侧边面板',
    items: [
      { name: '世界大纲', where: '右侧面板', desc: '对象层级树：拖拽调整父子、双击定位、勾选控制显隐。' },
      { name: '相机点位', where: '右侧面板', desc: '新增保存当前机位，跳转/同步/重命名；随场景 JSON 导出。' },
      { name: '属性面板', where: '右侧面板', desc: '精确编辑位置/旋转/缩放、默认状态、文字标签与 customJson。' },
      { name: '收起 / 展开面板', where: '左右面板边缘箭头', desc: '收起后变为窄栏，点击还原；状态会记忆。' }
    ]
  },
  {
    id: 'ai',
    title: 'AI 助手',
    items: [
      { name: '打开 AI 对话', where: '视口右下角机器人按钮', desc: '自然语言查场景、定位设备、核对目录状态、执行保存等。' },
      { name: '放大对话区', where: 'AI 面板头部「放大」', desc: '对话区铺满窗口；或拖拽左边缘调整面板宽度（360–920px）。' },
      { name: '执行确认', where: '对话区「待确认」卡片', desc: 'AI 请求写操作时以选项卡片确认：允许执行 / 取消。' },
      { name: 'MCP 工具直连', where: 'AI 面板下部工具库', desc: '按分类浏览全部工具，填参数直接执行，无需配置模型。' },
      { name: 'Excel 分析', where: '对话输入框「表格」按钮', desc: '上传 Excel/CSV 解析预览后让模型分析（最多 3 个文件）。' },
      { name: '模型服务配置', where: 'AI 面板「配置」', desc: '填写 Base URL / 模型名 / API Key（仅存当前浏览器会话）。' }
    ]
  },
  {
    id: 'help',
    title: '帮助与引导',
    items: [
      { name: '使用说明', where: '右上角「使用说明」按钮', desc: '本弹窗：功能操作索引、快捷键、搭建流程与注意事项。' },
      { name: '新手引导', where: '首次进入自动弹出 / 使用说明内可重看', desc: '5 步核心操作引导。' }
    ]
  }
]

const openGroups = ref<string[]>(opGroups.map((g) => g.id))

function toggleGroup(id: string) {
  const idx = openGroups.value.indexOf(id)
  if (idx >= 0) openGroups.value.splice(idx, 1)
  else openGroups.value.push(id)
}

/* ------------------------------ 快捷键 / 鼠标 / 流程 ------------------------------ */

const shortcuts = [
  { keys: ['Delete'], alt: ['Backspace'], title: '删除选中对象', desc: '选中一个或多个实例后直接删除' },
  { keys: ['Ctrl', 'D'], alt: ['⌘', 'D'], title: '复制选中对象', desc: '原位偏移复制，复制结果自动选中' },
  { keys: ['Ctrl', 'G'], alt: ['⌘', 'G'], title: '打组', desc: '至少选中 2 个对象，合并为一个组' },
  { keys: ['Ctrl', 'Shift', 'G'], alt: ['⌘', '⇧', 'G'], title: '解组', desc: '选中一个组后拆散为独立对象' },
  { keys: ['Esc'], alt: [], title: '取消选择', desc: '清空当前选择与变换手柄' }
]

const mouseOps = [
  { keys: ['鼠标左键', '拖拽'], title: '旋转视角', desc: '围绕观察中心旋转相机' },
  { keys: ['滚轮'], title: '缩放视口', desc: '向前放大、向后缩小' },
  { keys: ['鼠标右键', '拖拽'], title: '平移视角', desc: '平移观察中心，不改变朝向' },
  { keys: ['模型卡片', '拖入视口'], title: '放置模型', desc: '按落点投影到地面创建实例' }
]

const steps = [
  {
    title: '选择项目',
    detail: '在项目管理页检索/排序后选择项目进入编辑。每个项目的模型库、场景库、生成配置相互独立；进入后可随时点左上角「项目列表」返回。'
  },
  {
    title: '添加模型',
    detail: '左侧「模型库」按标签组/标签筛选或搜索；把模型卡片拖入视口（落点即位置），或点卡片右上角「+」按当前视角中心加入。'
  },
  {
    title: '选中与变换',
    detail: '视口单击选中，Ctrl/Shift 多选；工具栏切换 平移(XYZ) / 升降(仅Y) / 旋转(Y轴) / 任意旋转(XYZ)。也可在右侧属性面板精确输入位置、角度、缩放。'
  },
  {
    title: '状态与文字',
    detail: '模型带有多套状态（开关、灯色等）时，在属性面板「默认状态」逐项选择，视口实时生效；需要标识时填写「文字标签」，会以面向相机的标签显示。'
  },
  {
    title: '组织层级',
    detail: '在「世界大纲」拖拽节点调整父子关系，双击定位；选中多个对象可打组，复制/阵列可快速排布机柜、板卡、轨段等重复构件。'
  },
  {
    title: '批量搭建',
    detail: '工具栏「批量生成」：设备室导入 Excel/CSV（机柜名、类型、板卡配置）；全景车站 / 轨道车站使用 JSON 配置，弹窗内可下载、载入样板后生成。'
  },
  {
    title: '相机点位',
    detail: '调好视角后点「相机点位」右上角「新增」保存当前机位，可跳转、同步更新、重命名；点位随场景 JSON 一起导出，供业务系统调用。'
  },
  {
    title: '保存与导出',
    detail: '「保存场景」写入场景库并自动截取封面，可覆盖或另存；「下载 JSON」导出实例树、包围盒与相机点位；「打开 JSON」可导入外部场景继续编辑。'
  }
]
</script>

<template>
  <el-dialog v-model="visible" title="使用说明 · 功能索引与场景搭建" width="min(860px, 94vw)" top="4vh" destroy-on-close>
    <div class="help-layout">
      <!-- 左侧索引 -->
      <nav class="help-nav">
        <button
          v-for="section in sectionIndex"
          :key="section.key"
          type="button"
          class="nav-item"
          :class="{ active: activeSection === section.key }"
          @click="goto(section.key)"
        >
          <el-icon><component :is="section.icon" /></el-icon>
          <span>{{ section.label }}</span>
        </button>
      </nav>

      <!-- 右侧内容 -->
      <div class="help-body">
        <!-- 功能操作索引 -->
        <section v-show="activeSection === 'ops'">
          <div class="section-title"><el-icon><Menu /></el-icon>功能操作索引（{{ opGroups.length }} 个模块）</div>
          <div class="op-hint">按模块罗列系统的每个功能操作；点击下方模块标题可展开 / 收起。</div>
          <div v-for="group in opGroups" :key="group.id" class="op-group">
            <button type="button" class="op-group-head" @click="toggleGroup(group.id)">
              <span class="op-group-title">{{ group.title }}</span>
              <span class="op-group-count">{{ group.items.length }}</span>
              <el-icon class="op-arrow" :class="{ open: openGroups.includes(group.id) }"><ArrowDown /></el-icon>
            </button>
            <table v-show="openGroups.includes(group.id)" class="op-table">
              <thead>
                <tr><th>操作</th><th>位置</th><th>说明</th></tr>
              </thead>
              <tbody>
                <tr v-for="item in group.items" :key="item.name">
                  <td class="op-name">{{ item.name }}</td>
                  <td class="op-where">{{ item.where }}</td>
                  <td class="op-desc">{{ item.desc }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- 快捷键 -->
        <section v-show="activeSection === 'shortcuts'">
          <div class="section-title"><el-icon><Operation /></el-icon>快捷键（macOS 使用 ⌘ / ⇧ 替代 Ctrl / Shift）</div>
          <div class="shortcut-grid">
            <div v-for="s in shortcuts" :key="s.title" class="shortcut-card">
              <div class="keys">
                <template v-for="(k, i) in s.keys" :key="k">
                  <span class="keycap">{{ k }}</span>
                  <span v-if="i < s.keys.length - 1" class="plus">+</span>
                </template>
                <span v-if="s.alt.length" class="or">/</span>
                <template v-if="s.alt.length">
                  <template v-for="(k, i) in s.alt" :key="'a' + k">
                    <span class="keycap alt">{{ k }}</span>
                    <span v-if="i < s.alt.length - 1" class="plus">+</span>
                  </template>
                </template>
              </div>
              <div class="shortcut-title">{{ s.title }}</div>
              <div class="shortcut-desc">{{ s.desc }}</div>
            </div>
          </div>
        </section>

        <!-- 鼠标与拖拽 -->
        <section v-show="activeSection === 'mouse'">
          <div class="section-title"><el-icon><Mouse /></el-icon>鼠标与拖拽</div>
          <div class="shortcut-grid mouse-grid">
            <div v-for="m in mouseOps" :key="m.title" class="shortcut-card">
              <div class="keys">
                <template v-for="(k, i) in m.keys" :key="k">
                  <span class="keycap wide">{{ k }}</span>
                  <span v-if="i < m.keys.length - 1" class="plus">+</span>
                </template>
              </div>
              <div class="shortcut-title">{{ m.title }}</div>
              <div class="shortcut-desc">{{ m.desc }}</div>
            </div>
          </div>
        </section>

        <!-- 场景搭建流程 -->
        <section v-show="activeSection === 'steps'">
          <div class="section-title"><el-icon><Guide /></el-icon>场景搭建标准流程</div>
          <ol class="steps">
            <li v-for="(s, i) in steps" :key="s.title">
              <span class="step-index">{{ i + 1 }}</span>
              <div class="step-content">
                <div class="step-title">{{ s.title }}</div>
                <div class="step-detail">{{ s.detail }}</div>
              </div>
            </li>
          </ol>
        </section>

        <!-- 注意事项 -->
        <section v-show="activeSection === 'tips'" class="tips">
          <div class="section-title"><el-icon><Warning /></el-icon>注意事项</div>
          <ul>
            <li>导出 JSON 的 rotation 为角度制 <code>[x, y, z, "XYZ"]</code>，与参考项目场景格式一致；实例只保存 modelId 与激活状态，不复制模型状态配置。</li>
            <li>Chrome / Edge 等 Chromium 内核浏览器支持把 GLB 与场景 JSON 直接写入本地数据目录（项目管理页右上角「连接数据目录」），清理浏览器数据不会丢失；Firefox、Safari 等不支持该接口的浏览器会自动改用「浏览器内数据仓库」，功能一致但数据存在浏览器里，清理站点数据会丢失，可在状态条点「切换到磁盘目录」迁移。</li>
            <li>耗时操作（打开场景、批量生成、复制项目、上传模型）会显示 Loading 遮罩，请等待完成后再继续操作。</li>
            <li>想重新看看新手引导？<button type="button" class="link-inline" @click="$emit('replay-onboarding')">点此重看引导</button>。</li>
          </ul>
        </section>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.help-layout {
  display: flex;
  gap: 14px;
  min-height: 380px;
}
.help-nav {
  flex: 0 0 150px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 8px 10px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: #93a9c1;
  font-size: 12px;
  cursor: pointer;
  text-align: left;
  transition: 0.15s;
}
.nav-item:hover {
  background: #17222e;
  color: #d8e6f5;
}
.nav-item.active {
  background: rgba(255, 197, 61, 0.1);
  border-color: rgba(255, 197, 61, 0.45);
  color: #ffd873;
}
.help-body {
  flex: 1;
  min-width: 0;
  max-height: 74vh;
  overflow: auto;
  padding-right: 6px;
}
.section-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #ffd873;
  margin: 4px 0 10px;
  font-weight: 600;
}
section + section {
  margin-top: 18px;
}

/* 功能操作索引 */
.op-hint {
  font-size: 10px;
  color: #6f8199;
  margin-bottom: 10px;
}
.op-group {
  border: 1px solid #263345;
  border-radius: 8px;
  background: #111923;
  margin-bottom: 8px;
  overflow: hidden;
}
.op-group-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: 0;
  background: #16202b;
  color: #d8e6f5;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
}
.op-group-head:hover {
  background: #1b2836;
}
.op-group-count {
  font-size: 10px;
  color: #7f93a9;
  border: 1px solid #33465c;
  border-radius: 8px;
  padding: 0 6px;
}
.op-arrow {
  margin-left: auto;
  color: #6f8199;
  transition: transform 0.15s;
  font-size: 11px;
}
.op-arrow.open {
  transform: rotate(180deg);
}
.op-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}
.op-table th {
  text-align: left;
  padding: 6px 12px;
  color: #6f8199;
  font-weight: 500;
  font-size: 10px;
  border-bottom: 1px solid #22303f;
  background: #131c27;
}
.op-table td {
  padding: 6px 12px;
  border-bottom: 1px solid #1c2733;
  vertical-align: top;
}
.op-table tr:last-child td {
  border-bottom: 0;
}
.op-name {
  color: #eaf1f8;
  font-weight: 600;
  white-space: nowrap;
}
.op-where {
  color: #8fb0cd;
  white-space: nowrap;
}
.op-desc {
  color: #9fb0c2;
  line-height: 1.6;
}

/* 快捷键 */
.shortcut-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
}
.mouse-grid {
  grid-template-columns: repeat(2, 1fr);
}
.shortcut-card {
  border: 1px solid #263345;
  border-radius: 7px;
  background: #131b25;
  padding: 9px 11px;
}
.keys {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  min-height: 30px;
}
.keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: #eaf1f8;
  background: linear-gradient(180deg, #2b3a4d 0%, #1d2836 100%);
  border: 1px solid #41566e;
  border-bottom-width: 3px;
  border-bottom-color: #17212c;
  box-shadow: 0 2px 0 rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
.keycap.alt {
  color: #9fb6cc;
  background: linear-gradient(180deg, #243244 0%, #18222e 100%);
}
.keycap.wide {
  font-family: inherit;
  font-size: 11px;
  color: #ffd873;
  border-color: #6b5a33;
}
.plus,
.or {
  color: #6f8199;
  font-size: 11px;
}
.shortcut-title {
  margin-top: 6px;
  font-size: 12px;
  font-weight: 600;
}
.shortcut-desc {
  margin-top: 2px;
  font-size: 10px;
  color: var(--se-text-dim);
  line-height: 1.6;
}
.steps {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.steps li {
  display: flex;
  gap: 10px;
  border: 1px solid #223040;
  border-radius: 7px;
  padding: 10px 12px;
  background: #111923;
}
.step-index {
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 11px;
  font-weight: 700;
  color: #141b24;
  background: linear-gradient(135deg, #ffd873, #f0b429);
}
.step-title {
  font-size: 12px;
  font-weight: 600;
}
.step-detail {
  margin-top: 3px;
  font-size: 11px;
  line-height: 1.8;
  color: #a7b7c8;
}
.tips {
  border-top: 1px dashed #263345;
  padding-top: 12px;
}
.tips ul {
  margin: 0;
  padding-left: 18px;
  font-size: 11px;
  line-height: 1.9;
  color: #9fb0c2;
}
.tips code {
  color: #ffd873;
  background: rgba(255, 197, 61, 0.1);
  padding: 0 4px;
  border-radius: 3px;
}
.link-inline {
  border: 0;
  background: none;
  color: #7fbdf7;
  cursor: pointer;
  font-size: 11px;
  padding: 0;
  text-decoration: underline;
}

@media (max-width: 720px) {
  .help-layout {
    flex-direction: column;
  }
  .help-nav {
    flex-direction: row;
    flex-wrap: wrap;
    flex: 0 0 auto;
  }
}
</style>
