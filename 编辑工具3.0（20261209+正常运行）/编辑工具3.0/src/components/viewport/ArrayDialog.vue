<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useEditorStore } from '@/stores/editorStore'

const visible = defineModel<boolean>({ default: false })
const editor = useEditorStore()

const axis = ref<'x' | 'y' | 'z'>('x')
const step = ref(1)
const count = ref(3)

function apply() {
  if (!editor.selectedIds.length) return ElMessage.warning('请先选择要阵列的对象')
  if (count.value < 1) return ElMessage.warning('数量至少为 1')
  if (step.value === 0) return ElMessage.warning('步长不能为 0')
  const ids = editor.arrayInstances({ ids: editor.selectedIds, axis: axis.value, step: step.value, count: count.value })
  editor.setSelection(ids)
  ElMessage.success(`已阵列生成 ${ids.length} 个对象`)
  visible.value = false
}
</script>

<template>
  <el-dialog v-model="visible" title="重复阵列" width="420px" destroy-on-close append-to-body>
    <el-form label-width="72px" size="small" label-position="left">
      <el-form-item label="方向轴">
        <el-radio-group v-model="axis">
          <el-radio-button value="x">X 轴</el-radio-button>
          <el-radio-button value="y">Y 轴</el-radio-button>
          <el-radio-button value="z">Z 轴</el-radio-button>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="步长">
        <el-input-number v-model="step" :step="0.1" :precision="3" controls-position="right" style="width: 160px" />
      </el-form-item>
      <el-form-item label="数量">
        <el-input-number v-model="count" :min="1" :max="200" controls-position="right" style="width: 160px" />
      </el-form-item>
    </el-form>
    <div class="hint">以当前选中对象为起点，沿指定轴按步长复制 N 份（含子对象）。</div>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" @click="apply">生成</el-button>
    </template>
  </el-dialog>
</template>
