<script setup lang="ts">
import { ref, computed } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useModelStore } from '@/stores/modelStore'

const visible = defineModel<boolean>({ default: false })
const store = useModelStore()
const activeGroupName = ref('')
const newItemName = ref('')

const groups = computed(() => store.categoryGroups)
const activeGroup = computed(() => groups.value.find((g) => g.name === activeGroupName.value) || groups.value[0])

watchGroup()

function watchGroup() {
  if (!activeGroupName.value && groups.value.length) activeGroupName.value = groups.value[0].name
}

async function addGroup() {
  const { value } = await ElMessageBox.prompt('新建标签组名称', '新建标签组', {
    inputPattern: /\S+/,
    inputErrorMessage: '名称不能为空'
  })
  try {
    store.addGroup(value.trim())
    activeGroupName.value = value.trim()
    ElMessage.success('标签组已创建')
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function renameGroup(g: any) {
  const { value } = await ElMessageBox.prompt('标签组名称', '重命名标签组', { inputValue: g.name, inputPattern: /\S+/ })
  try {
    store.renameGroup(g.name, value.trim())
    activeGroupName.value = value.trim()
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function removeGroup(g: any) {
  await ElMessageBox.confirm(`删除标签组「${g.name}」后，该组下所有标签与模型分类会一并清除，是否继续？`, '删除标签组', { type: 'warning' })
  store.deleteGroup(g.name)
  ElMessage.success('已删除标签组')
}

function addItem() {
  if (!activeGroup.value) return
  const name = newItemName.value.trim()
  if (!name) return ElMessage.warning('请输入标签名称')
  try {
    store.addCategoryItem(activeGroup.value.name, name)
    newItemName.value = ''
    ElMessage.success('标签已添加')
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function renameItem(item: any) {
  if (!activeGroup.value) return
  const { value } = await ElMessageBox.prompt('标签名称', '重命名标签', { inputValue: item.categoryName, inputPattern: /\S+/ })
  try {
    store.renameCategoryItem(activeGroup.value.name, item.categoryName, value.trim())
  } catch (e: any) {
    ElMessage.error(e.message)
  }
}

async function removeItem(item: any) {
  await ElMessageBox.confirm(`删除标签「${item.categoryName}」？已归入该标签的模型会变为未分类。`, '删除标签', { type: 'warning' })
  store.deleteCategoryItem(activeGroup.value.name, item.categoryName)
}
</script>

<template>
  <el-dialog v-model="visible" title="分类标签管理" width="min(720px, 94vw)" top="6vh" destroy-on-close>
    <div class="manager">
      <div class="groups">
        <div class="section-title">
          <span>标签组</span>
          <el-button size="small" text @click="addGroup"><el-icon><Plus /></el-icon></el-button>
        </div>
        <div
          v-for="g in groups"
          :key="g.name"
          class="group-item"
          :class="{ active: g.name === (activeGroup?.name || '') }"
          @click="activeGroupName = g.name"
        >
          <span class="gname">{{ g.name }}</span>
          <span class="gcount">{{ g.categoryItems.length }}</span>
          <span class="gops">
            <el-icon @click.stop="renameGroup(g)"><EditPen /></el-icon>
            <el-icon @click.stop="removeGroup(g)"><Delete /></el-icon>
          </span>
        </div>
      </div>

      <div class="items">
        <div class="section-title">
          <span>{{ activeGroup?.name || '未选择标签组' }} · 标签</span>
        </div>
        <div class="add-row" v-if="activeGroup">
          <el-input v-model="newItemName" size="small" placeholder="新标签名称，如：宁8_信号设备室" @keyup.enter="addItem" />
          <el-button size="small" @click="addItem">添加</el-button>
        </div>
        <div class="item-list">
          <div v-for="item in activeGroup?.categoryItems || []" :key="item.categoryName" class="item">
            <el-icon><Collection /></el-icon>
            <span>{{ item.categoryName }}</span>
            <span class="ops">
              <el-icon @click="renameItem(item)"><EditPen /></el-icon>
              <el-icon @click="removeItem(item)"><Delete /></el-icon>
            </span>
          </div>
          <div v-if="!activeGroup?.categoryItems.length" class="empty-tip">该标签组暂无标签</div>
        </div>
        <div class="hint">标签组对应模型库顶部的分组维度，标签对应分组下的筛选项。</div>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.manager {
  display: grid;
  grid-template-columns: 1fr 1.2fr;
  gap: 14px;
  min-height: 360px;
}
.groups,
.items {
  border: 1px solid var(--se-border);
  border-radius: 6px;
  padding: 8px;
  background: #101720;
}
.group-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 4px;
  cursor: pointer;
}
.group-item:hover,
.group-item.active {
  background: rgba(255, 197, 61, 0.12);
}
.gname {
  flex: 1;
  font-size: 12px;
}
.gcount {
  font-size: 10px;
  color: var(--se-text-dim);
}
.gops,
.ops {
  display: flex;
  gap: 4px;
  color: var(--se-text-dim);
}
.add-row {
  display: flex;
  gap: 6px;
  margin-bottom: 8px;
}
.item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 6px;
  border-bottom: 1px dashed #222c39;
  font-size: 12px;
}
.item span:nth-child(2) {
  flex: 1;
}
</style>
