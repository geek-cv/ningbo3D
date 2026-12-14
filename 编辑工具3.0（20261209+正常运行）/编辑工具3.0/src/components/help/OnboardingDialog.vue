<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const visible = defineModel<boolean>({ default: false })
const emit = defineEmits<{ (e: 'open-help'): void }>()

/**
 * 初次进入引导：分步介绍核心操作。
 * 每一步只讲一件事，用户可以「下一步 / 上一步」翻阅，也可以直接「开始使用」跳过。
 */
const steps = [
  {
    title: '欢迎来到三维场景编辑工具',
    icon: 'HomeFilled',
    points: [
      '本工具用于搭建与编辑三维车站 / 机房场景，数据保存在你自己的电脑上。',
      '首次使用建议先点右上角「连接数据目录」，选一个文件夹作为数据仓库。',
      '这份引导只出现一次，之后可在「使用说明」里随时回看。'
    ]
  },
  {
    title: '① 连接数据目录',
    icon: 'FolderOpened',
    points: [
      '项目管理页右上角「连接数据目录」：Chrome / Edge 会让你选择一个本地文件夹，模型与场景直接存为磁盘文件。',
      'Firefox / Safari 等浏览器会自动改用「浏览器内数据仓库」，功能一致，但清理站点数据会丢失。',
      '顶部状态条始终显示目录状态：已连接（绿）/ 需重新授权（黄）/ 未连接（红）。'
    ]
  },
  {
    title: '② 管理项目',
    icon: 'Files',
    points: [
      '「新建项目」创建一个独立项目；每个项目的模型库、场景库、生成配置相互独立。',
      '支持检索、排序、卡片/列表切换；暂时不用的项目可归档，随时恢复。',
      '点项目卡片上的「进入编辑」开始搭建场景。'
    ]
  },
  {
    title: '③ 放置与变换模型',
    icon: 'Box',
    points: [
      '进入项目后，从左侧「模型库」把模型卡片拖入视口，落点即放置位置。',
      '单击选中，Ctrl/Shift 多选；左侧工具栏切换 平移 / 升降 / 旋转 / 任意旋转。',
      '右侧属性面板可精确输入位置、角度、缩放；「世界大纲」里可拖拽调整层级。'
    ]
  },
  {
    title: '④ 保存与导出',
    icon: 'FolderChecked',
    points: [
      '视口右侧黄色「保存」按钮：命名、选目录、截取封面后写入场景库。',
      '「下载 JSON」可导出场景文件；「打开 JSON」可导入外部场景继续编辑。',
      '每次保存自动生成 .bak 备份，可在场景库「版本」里回滚到任意历史版本。'
    ]
  },
  {
    title: '⑤ AI 助手与批量搭建',
    icon: 'MagicStick',
    points: [
      '右下角机器人按钮打开 AI 助手：可以用自然语言查场景、定位设备、执行保存等操作。',
      'AI 执行有副作用的操作时会以「选项卡片」在对话区请你确认，点「允许执行 / 取消」即可。',
      '工具栏「批量生成」支持从 Excel 导入机柜清单，一键生成设备室 / 车站场景。'
    ]
  }
]

const index = ref(0)
const step = computed(() => steps[index.value])
const isFirst = computed(() => index.value === 0)
const isLast = computed(() => index.value === steps.length - 1)

watch(visible, (open) => {
  if (open) index.value = 0
})

function next() {
  if (!isLast.value) index.value += 1
  else visible.value = false
}

function prev() {
  if (!isFirst.value) index.value -= 1
}

function openHelp() {
  visible.value = false
  emit('open-help')
}
</script>

<template>
  <el-dialog v-model="visible" title="新手引导 · 5 步上手" width="min(520px, 94vw)" top="12vh" :close-on-click-modal="false" destroy-on-close>
    <div class="ob-body">
      <div class="ob-progress">
        <span v-for="(s, i) in steps" :key="s.title" class="ob-dot" :class="{ active: i === index, done: i < index }"></span>
      </div>
      <div class="ob-step-head">
        <span class="ob-icon"><el-icon><component :is="step.icon" /></el-icon></span>
        <div class="ob-title">{{ step.title }}</div>
      </div>
      <ul class="ob-points">
        <li v-for="point in step.points" :key="point">{{ point }}</li>
      </ul>
    </div>
    <template #footer>
      <div class="ob-footer">
        <button type="button" class="link" @click="openHelp">查看完整使用说明</button>
        <div class="ob-actions">
          <el-button v-if="!isFirst" size="small" @click="prev">上一步</el-button>
          <el-button size="small" text @click="visible = false">跳过</el-button>
          <el-button size="small" type="primary" @click="next">{{ isLast ? '开始使用' : '下一步' }}</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.ob-body {
  min-height: 190px;
}
.ob-progress {
  display: flex;
  gap: 6px;
  margin-bottom: 14px;
}
.ob-dot {
  flex: 1;
  height: 4px;
  border-radius: 2px;
  background: #26334a;
}
.ob-dot.active {
  background: linear-gradient(90deg, #ffd873, #f0b429);
}
.ob-dot.done {
  background: rgba(255, 197, 61, 0.4);
}
.ob-step-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ob-icon {
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  font-size: 18px;
  color: #ffd873;
  background: rgba(255, 197, 61, 0.12);
  border: 1px solid rgba(255, 197, 61, 0.35);
}
.ob-title {
  font-size: 15px;
  font-weight: 700;
  color: #eaf1f8;
}
.ob-points {
  margin: 14px 0 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ob-points li {
  font-size: 12px;
  line-height: 1.7;
  color: #b7c6d6;
}
.ob-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}
.ob-actions {
  display: flex;
  gap: 6px;
}
.link {
  border: 0;
  background: none;
  color: #7fbdf7;
  cursor: pointer;
  font-size: 11px;
  padding: 0;
}
</style>
