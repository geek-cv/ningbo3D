<script setup lang="ts">
withDefaults(defineProps<{ total: number }>(), { total: 0 })
const page = defineModel<number>('page', { default: 1 })
const pageSize = defineModel<number>('size', { default: 20 })

const sizes = [10, 20, 50, 100]

function onSize(v: number) {
  pageSize.value = v
  page.value = 1
}
</script>

<template>
  <div class="manage-pager">
    <span class="total">共 {{ total }} 条</span>
    <div class="pager-right">
      <el-select :model-value="pageSize" size="small" class="size-select" @change="onSize">
        <el-option v-for="s in sizes" :key="s" :label="`${s} 条/页`" :value="s" />
      </el-select>
      <el-pagination
        v-model:current-page="page"
        :page-size="pageSize"
        :total="total"
        :pager-count="5"
        layout="prev, pager, next"
        background
        small
      />
    </div>
  </div>
</template>

<style scoped>
.manage-pager {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 8px;
  border-top: 1px dashed #22303f;
}
.total {
  font-size: 11px;
  color: var(--se-text-dim);
}
.pager-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.size-select {
  width: 100px;
}
.manage-pager :deep(.el-pagination) {
  --el-pagination-bg-color: #141d27;
  --el-pagination-button-color: #a8bccf;
  --el-pagination-hover-color: #ffd873;
}
</style>
