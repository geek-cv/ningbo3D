<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useEditorStore } from '@/stores/editorStore'
import { useProjectStore } from '@/stores/projectStore'
import { useUiStore } from '@/stores/uiStore'
import { useSceneStore } from '@/stores/sceneStore'
import { useWorkspaceStore } from '@/stores/workspaceStore'
import { getSceneManager } from '@/three/sceneManagerRef'

const visible = defineModel<boolean>({ default: false })
const editor = useEditorStore()
const projectStore = useProjectStore()
const ui = useUiStore()
const sceneStore = useSceneStore()
const workspace = useWorkspaceStore()

const name = ref('')
const folder = ref('')
const newFolder = ref('')
const tags = ref<string[]>([])
const description = ref('')
const mode = ref<'new' | 'update'>('new')
const saving = ref(false)

const hasCurrent = computed(() => Boolean(editor.currentSceneId))

watch(visible, (v) => {
  if (!v) return
  const current = editor.currentSceneId ? sceneStore.records.find((r) => r.id === editor.currentSceneId) : undefined
  // 编辑现有场景时回填原信息，避免「覆盖保存」把标签、描述、目录清空
  name.value = current?.name || (editor.currentSceneId ? editor.currentSceneName : `场景-${new Date().toLocaleDateString()}`)
  folder.value = current ? current.folder : sceneStore.activeFolder || ''
  newFolder.value = ''
  tags.value = current ? [...current.tags] : []
  description.value = current?.description || ''
  // 已有场景默认覆盖保存，减少误存成重复场景
  mode.value = current ? 'update' : 'new'
})

function finalFolder() {
  return (newFolder.value.trim() || folder.value || '').trim()
}

async function save() {
  if (!name.value.trim()) return ElMessage.warning('请填写场景名称')
  const existing = sceneStore.records.find((r) => r.name === name.value.trim() && r.folder === finalFolder() && r.id !== editor.currentSceneId)
  if (mode.value === 'new' && existing) return ElMessage.warning('该目录下已存在同名场景')
  saving.value = true
  try {
    let cover: string | undefined
    try {
      cover = getSceneManager()?.screenshot(640) || undefined
    } catch (e) {
      console.warn('[save] 场景预览图生成失败，将使用缺省图占位', e)
      cover = undefined
    }
    const record = await ui.withLoading('正在保存场景（截图 / 写入场景库）…', () =>
      sceneStore.saveCurrentScene({
        name: name.value.trim(),
        folder: finalFolder(),
        tags: tags.value,
        description: description.value,
        cover,
        mode: mode.value,
        id: editor.currentSceneId
      })
    )
    projectStore.touchProject()
    ElMessage.success(`场景「${record.name}」已保存${record.folder ? `到 /${record.folder}` : ''}`)
    visible.value = false
  } catch (e: any) {
    if (e?.code === 'SCENE_CONFLICT') {
      try {
        await ElMessageBox.confirm('磁盘版本已更新，其他标签页已修改该场景。要加载最新磁盘版本，还是强制覆盖？', '版本冲突', {
          confirmButtonText: '强制覆盖',
          cancelButtonText: '加载最新版本',
          distinguishCancelAndClose: true,
          type: 'warning'
        })
        await ui.withLoading('正在强制覆盖…', async () => {
          await sceneStore.saveCurrentScene({
            name: name.value.trim(),
            folder: finalFolder(),
            tags: tags.value,
            description: description.value,
            mode: mode.value,
            id: editor.currentSceneId,
            force: true
          })
        })
        visible.value = false
        ElMessage.success('已强制覆盖磁盘版本')
      } catch {
        // 用户选择加载最新版本（或关闭弹窗）：按当前场景 id 从磁盘重载
        const record = sceneStore.records.find((r) => r.id === editor.currentSceneId)
        if (record) {
          await ui.withLoading('正在加载磁盘最新版本…', () => sceneStore.openScene(record))
          ElMessage.success('已加载磁盘最新版本')
        }
        visible.value = false
      }
      return
    }
    ElMessage.error(`保存失败：${e?.message || e}`)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="保存场景" width="540px" destroy-on-close append-to-body>
    <el-alert
      v-if="!workspace.connected"
      type="warning"
      :closable="false"
      show-icon
      title="尚未连接数据目录，保存会失败"
      description="请先回到项目管理页，点击右上角「连接数据目录」；场景将保存为磁盘 JSON，不会因清理浏览器数据而丢失。"
      style="margin-bottom: 12px"
    />
    <el-form label-width="82px" size="small" label-position="left">
      <el-form-item label="保存方式" v-if="hasCurrent">
        <el-radio-group v-model="mode">
          <el-radio-button value="update">覆盖「{{ editor.currentSceneName }}」</el-radio-button>
          <el-radio-button value="new">另存为新场景</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="场景名称" required>
        <el-input v-model="name" placeholder="如：信号设备室-光达站" />
      </el-form-item>
      <el-form-item label="所属目录">
        <el-select v-model="folder" clearable placeholder="根目录" style="width: 220px">
          <el-option label="根目录" value="" />
          <el-option v-for="f in sceneStore.folders" :key="f" :label="f" :value="f" />
        </el-select>
        <el-input v-model="newFolder" placeholder="或输入新目录，多级用 / 分隔" style="width: 200px; margin-left: 6px" />
      </el-form-item>
      <el-form-item label="标签">
        <el-select v-model="tags" multiple filterable allow-create default-first-option placeholder="回车创建标签" style="width: 100%" />
      </el-form-item>
      <el-form-item label="描述">
        <el-input v-model="description" type="textarea" :rows="2" placeholder="场景用途/说明" />
      </el-form-item>
      <el-form-item label="封面">
        <span class="hint">保存时自动截取当前视口画面作为封面</span>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="save">保存到场景库</el-button>
    </template>
  </el-dialog>
</template>
