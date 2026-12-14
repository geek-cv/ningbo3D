<script setup lang="ts">
import { defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import ProjectManagePage from '@/components/project/ProjectManagePage.vue'
import HelpDialog from '@/components/help/HelpDialog.vue'
import OnboardingDialog from '@/components/help/OnboardingDialog.vue'
import WorkspaceStatusBar from '@/components/viewport/WorkspaceStatusBar.vue'

// 管理页不依赖三维视口与编辑面板：异步加载，避免 Three.js / xlsx 进入首屏主包。
const AIChatPanel = defineAsyncComponent(() => import('@/components/ai/AIChatPanel.vue'))
const ModelLibrary = defineAsyncComponent(() => import('@/components/model/ModelLibrary.vue'))
const SceneLibrary = defineAsyncComponent(() => import('@/components/scene/SceneLibrary.vue'))
const EditorToolbar = defineAsyncComponent(() => import('@/components/viewport/EditorToolbar.vue'))
const ViewportPanel = defineAsyncComponent(() => import('@/components/viewport/ViewportPanel.vue'))
const WorldOutline = defineAsyncComponent(() => import('@/components/right/WorldOutline.vue'))
const CameraPoints = defineAsyncComponent(() => import('@/components/right/CameraPoints.vue'))
const PropertyPanel = defineAsyncComponent(() => import('@/components/right/PropertyPanel.vue'))
import { useProjectStore } from '@/stores/projectStore'
import { useModelStore } from '@/stores/modelStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useEditorStore } from '@/stores/editorStore'
import { useUiStore } from '@/stores/uiStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { getSceneManager } from '@/three/sceneManagerRef'
import { assetUrl } from '@/utils/common'
import { useRouterShortcuts } from '@/utils/shortcuts'
import { disposeP0WebMCP, installP0WebMCP } from '@/webmcp/install'
import { setToolConfirmHandler } from '@/webmcp/confirm'
import { useToolConfirmStore } from '@/stores/toolConfirmStore'

const projectStore = useProjectStore()
const modelStore = useModelStore()
const sceneStore = useSceneStore()
const editor = useEditorStore()
const ui = useUiStore()
const workspaceStore = useWorkspaceStore()

const page = ref<'manage' | 'editor'>('manage')

const activeTab = ref<'model' | 'scene'>('model')
const helpVisible = ref(false)
const aiVisible = ref(false)

/* ------------------------------ 初次进入引导 ------------------------------ */

const ONBOARDING_KEY = 'scene-editor-3.0:onboarding-done'
const onboardingVisible = ref(false)

function readOnboardingDone(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_KEY) === '1'
  } catch {
    return false
  }
}

function markOnboardingDone() {
  try {
    localStorage.setItem(ONBOARDING_KEY, '1')
  } catch {
    /* 本地存储不可用时每次仍可手动从使用说明打开 */
  }
}

watch(onboardingVisible, (open, old) => {
  // 引导被关闭（完成或跳过）时标记完成
  if (old && !open) markOnboardingDone()
})

/** 从使用说明里重看引导 */
function reopenOnboarding() {
  helpVisible.value = false
  onboardingVisible.value = true
}

/** 从引导里打开完整使用说明 */
function openHelpFromOnboarding() {
  markOnboardingDone()
  onboardingVisible.value = false
  helpVisible.value = true
}

function readPanelFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

const leftCollapsed = ref(readPanelFlag('scene-editor-3.0:left-panel-collapsed'))
const rightCollapsed = ref(readPanelFlag('scene-editor-3.0:right-panel-collapsed'))

watch(leftCollapsed, (value) => {
  try {
    localStorage.setItem('scene-editor-3.0:left-panel-collapsed', value ? '1' : '0')
  } catch {
    /* 忽略本地存储不可用 */
  }
})
watch(rightCollapsed, (value) => {
  try {
    localStorage.setItem('scene-editor-3.0:right-panel-collapsed', value ? '1' : '0')
  } catch {
    /* 忽略本地存储不可用 */
  }
})

const logoUrl = assetUrl('favicon.svg')
const aiButtonUrl = assetUrl('images/ai-chat-robot.gif')

/** 已经完成初始化的项目 id，避免同一项目在列表/编辑页之间往返时重置场景 */
let bootedFor = ''
/** 已经在管理页初始化完成的模型库/场景库所属项目，进入编辑时直接复用 */
let librariesFor = ''

type StageReporter = (text: string, percent: number, tip?: string) => void

/** 编辑页各面板按需加载；进入项目时提前预热，与项目切换重叠 */
function preloadEditorChunks(onProgress?: (loaded: number, total: number) => void): Promise<unknown> {
  const loaders = [
    () => import('@/components/model/ModelLibrary.vue'),
    () => import('@/components/scene/SceneLibrary.vue'),
    () => import('@/components/viewport/EditorToolbar.vue'),
    () => import('@/components/viewport/ViewportPanel.vue'),
    () => import('@/components/right/WorldOutline.vue'),
    () => import('@/components/right/CameraPoints.vue'),
    () => import('@/components/right/PropertyPanel.vue'),
    () => import('@/components/ai/AIChatPanel.vue')
  ]
  let loaded = 0
  return Promise.allSettled(
    loaders.map(async (load) => {
      try {
        await load()
      } finally {
        loaded += 1
        onProgress?.(loaded, loaders.length)
      }
    })
  ).then((results) => {
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length) console.warn('[editor] 部分编辑页面板加载失败', failed)
  })
}

/** 模型库与场景库互不依赖，并行初始化；已初始化过的项目直接复用 */
async function initLibraries(pid: string, onStage?: StageReporter) {
  const alreadyLoaded =
    librariesFor === pid ||
    (modelStore.projectId === pid && sceneStore.projectId === pid && modelStore.models.length > 0)
  if (alreadyLoaded) {
    librariesFor = pid
    onStage?.('复用已加载的项目资源', 60, '模型库 / 场景库已在管理页完成初始化')
    return
  }
  onStage?.('正在读取模型库…', 32, '模型库与场景库并行加载')
  const modelTask = modelStore.init(pid).then(() => onStage?.('模型库已就绪', 50, '正在等待场景库'))
  onStage?.('正在读取场景库…', 38, '读取场景索引与封面')
  const sceneTask = sceneStore.init(pid).then(() => onStage?.('场景库已就绪', 64, '正在整理项目资源'))
  await Promise.all([modelTask, sceneTask])
  librariesFor = pid
  onStage?.('项目资源加载完成', 68, '正在准备编辑场景')
}

/** 管理页所需：仅初始化当前项目的模型库与场景库，不动编辑中的场景 */
async function ensureLibraries(pid: string) {
  if (!pid || librariesFor === pid) return
  await ui.withLoading(
    '正在加载项目模型库与场景库…',
    () => initLibraries(pid),
    '模型库与场景库并行加载，进度和耗时实时更新'
  )
}

async function boot(pid: string, onStage?: StageReporter) {
  if (!pid || bootedFor === pid) return
  await initLibraries(pid, onStage)
  onStage?.('正在准备空白场景…', 72, '初始化编辑器状态')
  editor.newScene()
  bootedFor = pid
}

/** 等编辑页异步组件真正挂载出三维视口，避免遮罩先消失、页面却还没可用 */
async function waitForViewportReady(onStage: StageReporter) {
  onStage('正在初始化三维视口…', 84, '创建渲染器与相机')
  const started = performance.now()
  while (!getSceneManager() && performance.now() - started < 2500) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  const manager = getSceneManager()
  if (manager) {
    onStage('正在同步场景…', 92, '等待实例与模型加载')
    await manager.awaitReady()
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  onStage('编辑器已就绪', 100, '画布与面板可以开始操作')
}

let cleanupShortcuts: (() => void) | null = null

async function enterProject(id: string) {
  if (!projectStore.projects.some((p) => p.id === id)) return
  let reportedPercent = 0
  const report: StageReporter = (text, nextPercent, tip) => {
    reportedPercent = Math.max(reportedPercent, nextPercent)
    ui.updateLoading(text, reportedPercent, tip)
  }
  ui.beginLoading('正在打开项目…', '准备项目上下文与编辑器界面')
  let chunkLoaded = 0
  let chunkTotal = 0
  // 提前加载编辑面板，和项目切换/模型库读取并行；进入 80% 阶段后逐个面板回报
  const editorChunks = preloadEditorChunks((loaded, total) => {
    chunkLoaded = loaded
    chunkTotal = total
    if (reportedPercent >= 80) {
      report(
        `正在加载编辑面板 ${loaded}/${total}…`,
        80 + Math.round((loaded / total) * 15),
        '模型库 / 场景库 / 属性面板'
      )
    }
  })
  try {
    report('正在切换项目…', 8, '读取项目配置')
    await projectStore.switchProject(id)
    if (workspaceStore.status === 'ready') {
      const targetFolder = projectStore.current?.workspaceFolder
      // 启动时通常已经绑定过当前项目；同目录不重复写入 project.json / projects.json
      if (!workspaceStore.connected || !targetFolder || workspaceStore.folder !== targetFolder) {
        report('正在绑定数据目录…', 18, '检查本地工作区')
        try {
          await workspaceStore.bindCurrentProject()
        } catch (e) {
          console.warn('[workspace] 切换项目目录失败', e)
        }
      } else {
        report('数据目录已就绪', 20, '复用当前项目目录')
      }
    }
    report('正在加载编辑器界面…', 26, '模型库与场景库并行初始化')
    page.value = 'editor'
    await boot(id, report)
    report(
      '正在等待编辑面板…',
      80,
      chunkTotal ? `已加载 ${chunkLoaded}/${chunkTotal} 个面板` : '异步面板加载中'
    )
    await editorChunks
    await nextTick()
    await waitForViewportReady(report)
    if (!cleanupShortcuts) cleanupShortcuts = useRouterShortcuts()
    ElMessage.success(`已进入项目「${projectStore.current?.name}」`)
  } catch (e: any) {
    page.value = 'manage'
    ElMessage.error(`项目打开失败：${e?.message || e}`)
  } finally {
    ui.endLoading()
  }
}

async function backToProjects() {
  if (editor.dirty) {
    try {
      await ElMessageBox.confirm('当前场景有未保存修改，返回项目列表后仍保留在内存中，再次进入本项目可继续编辑；刷新页面会丢失。是否返回？', '返回项目列表', {
        confirmButtonText: '返回列表',
        cancelButtonText: '继续编辑',
        type: 'warning'
      })
    } catch {
      return
    }
  }
  cleanupShortcuts?.()
  cleanupShortcuts = null
  page.value = 'manage'
  getSceneManager()?.dispose()
  projectStore.touchProject()
}

onMounted(async () => {
  setToolConfirmHandler(async (tool, input) => {
    let summary = ''
    try {
      summary = JSON.stringify(input)
    } catch {
      summary = String(input)
    }
    if (summary.length > 600) summary = `${summary.slice(0, 600)}…`
    // AI 对话面板打开时，确认直接以「选项卡片」呈现在对话区；否则回退弹窗
    const confirmStore = useToolConfirmStore()
    if (confirmStore.panelMounted) {
      return confirmStore.request({
        toolName: tool.name,
        toolTitle: tool.title || tool.name,
        description: tool.description || '',
        summary: summary || '（无）'
      })
    }
    try {
      await ElMessageBox.confirm(
        `AI 请求执行「${tool.title || tool.name}」（${tool.name}）。\n\n${tool.description}\n\n参数：${summary || '（无）'}`,
        '确认 AI 操作',
        { confirmButtonText: '允许执行', cancelButtonText: '取消', type: 'warning', distinguishCancelAndClose: true }
      )
      return true
    } catch {
      return false
    }
  })
  try {
    await ui.withLoading('正在读取项目列表…', () => projectStore.init())
    // 恢复本地数据目录，并用磁盘索引补回项目列表（浏览器数据被清理后仍可恢复）
    await workspaceStore.restoreRootOnly()
    await projectStore.syncFromWorkspace()
    if (workspaceStore.status === 'ready') {
      try {
        await workspaceStore.bindCurrentProject()
      } catch (e) {
        console.warn('[workspace] 启动绑定项目失败', e)
      }
    }
    await ensureLibraries(projectStore.currentId)
  } catch (e: any) {
    ElMessage.error(`项目列表加载失败：${e?.message || e}`)
  }
  // 首次使用：弹出新手引导（只弹一次，之后可在「使用说明」里重看）
  if (!readOnboardingDone()) onboardingVisible.value = true
  // WebMCP 渐进增强：默认只在开发环境 / ?webmcp=1 时注册，失败不影响主流程
  void installP0WebMCP().catch((e) => console.warn('[webmcp] 安装失败', e))
})

/** 管理页切换到某个项目（同步其模型库/场景库） */
async function onManageLibraries(pid: string) {
  if (!pid) return
  await projectStore.switchProject(pid)
  if (workspaceStore.status === 'ready') {
    try {
      await workspaceStore.bindCurrentProject()
    } catch (e) {
      console.warn('[workspace] 切换项目目录失败', e)
    }
  }
  await ensureLibraries(pid)
}

/** 从场景库管理页直接打开场景：先进入项目，再载入指定场景 */
async function onOpenScene(payload: { projectId: string; sceneId: string }) {
  await enterProject(payload.projectId)
  const record = sceneStore.records.find((r) => r.id === payload.sceneId)
  if (!record) return
  let reportedPercent = 0
  const report: StageReporter = (text, nextPercent, tip) => {
    reportedPercent = Math.max(reportedPercent, nextPercent)
    ui.updateLoading(text, reportedPercent, tip)
  }
  ui.beginLoading(`正在打开场景「${record.name}」…`, '读取场景数据并构建三维实例')
  try {
    report('正在读取场景数据…', 12, '从项目目录载入 JSON')
    await sceneStore.openScene(record)
    report('正在构建三维场景…', 26, '实例较多时会在画布中央显示构建进度')
    await nextTick()
    await getSceneManager()?.awaitReady()
    report('正在调整视图…', 96, '适配相机视角')
    getSceneManager()?.frameAll()
    report('场景已打开', 100, '画布与对象树已就绪')
  } catch (e: any) {
    ElMessage.error(`场景打开失败：${e?.message || e}`)
  } finally {
    ui.endLoading()
  }
}

watch(
  () => projectStore.currentId,
  async (pid, old) => {
    if (!pid || pid === old) return
    if (page.value !== 'editor') return
    await boot(pid)
    ElMessage.success(`已切换到项目「${projectStore.current?.name}」`)
  }
)

onBeforeUnmount(() => {
  cleanupShortcuts?.()
  setToolConfirmHandler(null)
  disposeP0WebMCP()
  getSceneManager()?.dispose()
})

/** 未保存提示 */
window.addEventListener('beforeunload', (e) => {
  if (editor.dirty) {
    e.preventDefault()
    e.returnValue = ''
  }
})
</script>

<template>
  <div class="app-shell">
    <!-- 独立项目管理页 -->
    <ProjectManagePage
      v-if="page === 'manage'"
      class="manage-full"
      @enter="enterProject"
      @help="helpVisible = true"
      @libraries="onManageLibraries"
      @open-scene="onOpenScene"
    />

    <!-- 三维编辑页 -->
    <template v-else>
      <header class="app-header">
        <div class="brand">
          <img class="logo-img" :src="logoUrl" alt="三维场景编辑工具" />
          <span class="brand-name">三维场景编辑工具</span>
          <span class="badge">Web 3.0</span>
        </div>
        <div class="header-center">
          <el-button size="small" text class="back-btn" @click="backToProjects">
            <el-icon><Back /></el-icon>&nbsp;项目列表
          </el-button>
          <span class="project-chip">
            <el-icon><FolderOpened /></el-icon>
            {{ projectStore.current?.name || '未选择项目' }}
          </span>
          <span class="stat">实例 {{ editor.instanceCount }}</span>
          <span class="stat">模型库 {{ modelStore.models.length }}</span>
          <span class="stat" v-if="editor.dirty">● 未保存</span>
        </div>
        <div class="header-actions">
          <el-button size="small" text @click="helpVisible = true">
            <el-icon><QuestionFilled /></el-icon>&nbsp;使用说明
          </el-button>
        </div>
      </header>

      <WorkspaceStatusBar />

      <main
        class="workspace"
        :class="{ 'left-collapsed': leftCollapsed, 'right-collapsed': rightCollapsed }"
      >
        <aside class="left-col">
          <div v-show="!leftCollapsed" class="panel library-panel">
            <el-tabs v-model="activeTab" class="library-tabs" stretch>
              <el-tab-pane label="模型库" name="model">
                <ModelLibrary />
              </el-tab-pane>
              <el-tab-pane label="场景库" name="scene">
                <SceneLibrary />
              </el-tab-pane>
            </el-tabs>
          </div>
          <button
            v-if="!leftCollapsed"
            type="button"
            class="panel-toggle panel-toggle-left"
            title="收起左侧面板"
            aria-label="收起左侧面板"
            @click="leftCollapsed = true"
          >
            <el-icon><DArrowLeft /></el-icon>
          </button>
          <button
            v-else
            type="button"
            class="panel-rail"
            title="展开左侧面板"
            aria-label="展开左侧面板"
            @click="leftCollapsed = false"
          >
            <el-icon><DArrowRight /></el-icon>
            <span class="rail-text">资源库</span>
          </button>
        </aside>

        <section class="center-col">
          <div
            class="canvas-area"
            :class="{ 'ai-open': aiVisible, 'right-collapsed': rightCollapsed }"
          >
            <ViewportPanel />
            <EditorToolbar />
            <button
              type="button"
              class="ai-float-btn"
              :class="{ active: aiVisible }"
              aria-label="AI 对话"
              title="AI 对话"
              @click="aiVisible = !aiVisible"
            >
              <img :src="aiButtonUrl" alt="" aria-hidden="true" />
            </button>
          </div>
        </section>

        <aside class="right-col">
          <WorldOutline v-show="!rightCollapsed" class="outline-panel" />
          <CameraPoints v-show="!rightCollapsed" class="camera-panel" />
          <PropertyPanel v-show="!rightCollapsed" class="property-panel" />
          <button
            v-if="!rightCollapsed"
            type="button"
            class="panel-toggle panel-toggle-right"
            title="收起右侧面板"
            aria-label="收起右侧面板"
            @click="rightCollapsed = true"
          >
            <el-icon><DArrowRight /></el-icon>
          </button>
          <button
            v-else
            type="button"
            class="panel-rail"
            title="展开右侧面板"
            aria-label="展开右侧面板"
            @click="rightCollapsed = false"
          >
            <el-icon><DArrowLeft /></el-icon>
            <span class="rail-text">对象属性</span>
          </button>
        </aside>
      </main>

      <AIChatPanel v-model="aiVisible" />
    </template>

    <!-- 全局 Loading：所有耗时操作统一入口 -->
    <div v-if="ui.loading" class="loading-mask">
      <div class="loading-box">
        <div class="spinner"></div>
        <div class="loading-text">
          <div class="loading-title-row">
            <div class="loading-label">{{ ui.label }}</div>
            <div v-if="ui.percent !== null" class="loading-percent">{{ Math.round(ui.percent) }}%</div>
          </div>
          <div class="loading-track">
            <i
              v-if="ui.percent !== null"
              class="loading-bar"
              :style="{ width: `${ui.percent}%` }"
            ></i>
            <i v-else class="loading-bar loading-bar-indeterminate"></i>
          </div>
          <div class="loading-tip">
            <span>{{ ui.tip || '正在处理，进度与耗时实时更新…' }}</span>
            <span class="loading-elapsed">已用 {{ ui.elapsedLabel }}</span>
          </div>
        </div>
      </div>
    </div>

    <HelpDialog v-model="helpVisible" @replay-onboarding="reopenOnboarding" />
    <OnboardingDialog v-model="onboardingVisible" @open-help="openHelpFromOnboarding" />
  </div>
</template>

<style scoped>
.app-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: radial-gradient(circle at 50% -20%, #1a2634 0%, #0d1219 60%);
}

.manage-full {
  flex: 1;
  min-height: 0;
}

.app-header {
  height: 44px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
  border-bottom: 1px solid var(--se-border);
  background: linear-gradient(90deg, #151e29 0%, #101720 100%);
}

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
}
.logo-img {
  width: 20px;
  height: 20px;
  display: block;
}
.brand-name {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 1px;
  white-space: nowrap;
}
@media (max-width: 980px) {
  .brand-name,
  .badge {
    display: none;
  }
}
.badge {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 8px;
  border: 1px solid rgba(74, 163, 255, 0.5);
  color: #7fc0ff;
}

.header-center {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--se-text-dim);
  font-size: 11px;
}
.back-btn {
  color: #bcd9ff;
}
.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ai-float-btn {
  position: absolute;
  right: 18px;
  bottom: 20px;
  z-index: 30;
  width: 58px;
  height: 58px;
  padding: 0;
  border: 2px solid rgba(102, 196, 255, 0.8);
  border-radius: 50%;
  background: #fff;
  box-shadow:
    0 10px 28px rgba(0, 0, 0, 0.46),
    0 0 20px rgba(48, 178, 255, 0.55);
  cursor: pointer;
  transition: right 0.25s ease, transform 0.18s ease, box-shadow 0.18s ease;
}
.ai-float-btn img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  object-fit: cover;
  pointer-events: none;
}
.ai-float-btn:hover,
.ai-float-btn:focus-visible {
  transform: translateY(-3px) scale(1.07);
  box-shadow:
    0 14px 32px rgba(0, 0, 0, 0.52),
    0 0 30px rgba(72, 210, 255, 0.78);
}
.ai-float-btn.active {
  border-color: rgba(135, 230, 255, 0.95);
  box-shadow:
    0 10px 28px rgba(0, 0, 0, 0.46),
    0 0 30px rgba(72, 210, 255, 0.85);
}
.canvas-area.ai-open .ai-float-btn {
  right: 104px;
}
.canvas-area.ai-open.right-collapsed .ai-float-btn {
  right: 440px;
}
.project-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 12px;
  background: rgba(74, 163, 255, 0.12);
  border: 1px solid rgba(74, 163, 255, 0.35);
  color: #bcd9ff;
  max-width: 260px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.stat {
  white-space: nowrap;
}

.canvas-area {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
}
.canvas-area > .viewport-shell {
  flex: 1;
  min-width: 0;
}
.workspace {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 322px minmax(360px, 1fr) 332px;
  gap: 8px;
  padding: 8px;
  overflow-x: auto;
  transition: grid-template-columns 0.25s ease;
}
.workspace.left-collapsed {
  grid-template-columns: 40px minmax(360px, 1fr) 332px;
}
.workspace.right-collapsed {
  grid-template-columns: 322px minmax(360px, 1fr) 40px;
}
.workspace.left-collapsed.right-collapsed {
  grid-template-columns: 40px minmax(360px, 1fr) 40px;
}

@media (max-width: 1440px) {
  .workspace {
    grid-template-columns: 292px minmax(340px, 1fr) 300px;
  }
}

@media (max-width: 1200px) {
  .workspace {
    grid-template-columns: 258px minmax(320px, 1fr) 266px;
  }
}


.left-col,
.center-col,
.right-col {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  position: relative;
}

.panel-toggle {
  position: absolute;
  top: 50%;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 52px;
  padding: 0;
  border: 1px solid rgba(102, 170, 230, 0.5);
  background: linear-gradient(180deg, #1b2a3a, #101821);
  color: #9ed2ff;
  cursor: pointer;
  transform: translateY(-50%);
  transition: background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
}
.panel-toggle:hover {
  background: linear-gradient(180deg, #24405a, #142638);
  color: #ffffff;
  box-shadow: 0 0 14px rgba(64, 170, 255, 0.35);
}
.panel-toggle-left {
  right: -13px;
  border-radius: 0 10px 10px 0;
}
.panel-toggle-right {
  left: -13px;
  border-radius: 10px 0 0 10px;
}
.panel-rail {
  flex: 1;
  width: 100%;
  min-height: 0;
  padding: 12px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  border: 1px solid var(--se-border);
  border-radius: 10px;
  background: linear-gradient(180deg, #172433 0%, #0f161f 100%);
  color: #9ed2ff;
  cursor: pointer;
  transition: border-color 0.18s ease, color 0.18s ease, background 0.18s ease;
}
.panel-rail:hover {
  border-color: rgba(102, 190, 255, 0.55);
  color: #ffffff;
  background: linear-gradient(180deg, #1d3348 0%, #102131 100%);
}
.panel-rail .rail-text {
  writing-mode: vertical-rl;
  letter-spacing: 3px;
  font-size: 12px;
  font-weight: 600;
}

.library-panel {
  flex: 1;
  min-height: 0;
}

.library-tabs {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.library-tabs :deep(.el-tabs__header) {
  margin: 0;
  padding: 0 8px;
  background: var(--se-panel-2);
  border-bottom: 1px solid var(--se-border);
}
.library-tabs :deep(.el-tabs__content) {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
.library-tabs :deep(.el-tab-pane) {
  height: 100%;
}

.center-col {
  gap: 0;
}

.outline-panel {
  flex: 1.15;
  min-height: 0;
}
.camera-panel {
  flex: 0.62;
  min-height: 0;
}
.property-panel {
  flex: 1;
  min-height: 0;
}

/* 全局 Loading */
.loading-mask {
  position: fixed;
  inset: 0;
  background: rgba(8, 12, 18, 0.78);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 5000;
}
.loading-box {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 340px;
  max-width: min(440px, calc(100vw - 32px));
  padding: 18px 24px;
  border-radius: 10px;
  border: 1px solid #2c3d52;
  background: linear-gradient(160deg, #17222e 0%, #101821 100%);
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
}
.spinner {
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
  border-radius: 50%;
  border: 2px solid rgba(255, 197, 61, 0.25);
  border-top-color: var(--se-accent);
  animation: spin 0.8s linear infinite;
}
.loading-text {
  flex: 1;
  min-width: 0;
}
.loading-title-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.loading-label {
  font-size: 13px;
  color: #e8f0f8;
}
.loading-percent {
  flex: 0 0 auto;
  font-size: 13px;
  font-weight: 600;
  color: var(--se-accent);
  font-variant-numeric: tabular-nums;
}
.loading-track {
  position: relative;
  height: 4px;
  margin-top: 9px;
  border-radius: 2px;
  background: rgba(111, 141, 170, 0.22);
  overflow: hidden;
}
.loading-bar {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: linear-gradient(110deg, #ffc53d 0%, #ffe6a8 45%, #ffc53d 90%);
  background-size: 220% 100%;
  transition: width 0.22s ease;
  animation: bar-sheen 1.6s linear infinite;
}
.loading-bar-indeterminate {
  width: 36%;
  animation: loading-slide 1.1s ease-in-out infinite, bar-sheen 1.6s linear infinite;
}
.loading-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 7px;
  font-size: 10px;
  color: #7f93a9;
}
.loading-elapsed {
  flex: 0 0 auto;
  color: #9fb6cc;
  font-variant-numeric: tabular-nums;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes loading-slide {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(290%);
  }
}
@keyframes bar-sheen {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: -120% 0;
  }
}

/* 窄窗口：隐藏右侧属性栏（原本已在视口外），保证画布浮层完整可见 */
@media (max-width: 900px) {
  .workspace {
    grid-template-columns: 238px minmax(0, 1fr);
  }
  .right-col {
    display: none;
  }
}
</style>

<style>
.generate-dialog {
  display: flex;
  flex-direction: column;
  max-height: 92vh;
}
.generate-dialog .el-dialog__body {
  overflow: auto;
  max-height: calc(92vh - 96px);
}
</style>
