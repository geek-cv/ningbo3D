<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { ViewStats } from '@/types'
import { getSceneManager } from '@/three/sceneManagerRef'

const stats = ref<ViewStats>({ instances: 0, models: 0, triangles: 0 })
let timer = 0

function refresh() {
  const s = getSceneManager()?.getStats()
  if (s) stats.value = { ...s }
}

onMounted(() => {
  refresh()
  timer = window.setInterval(refresh, 1000)
})
onBeforeUnmount(() => window.clearInterval(timer))
</script>

<template>
  <div class="perf-panel">
    <div class="perf-title">性能</div>
    <div class="perf-row"><span>实例</span><b>{{ stats.instances }}</b></div>
    <div class="perf-row"><span>DrawCall</span><b>{{ stats.calls ?? '—' }}</b></div>
    <div class="perf-row"><span>三角面</span><b>{{ (stats.triangles || 0).toLocaleString() }}</b></div>
    <div class="perf-row"><span>几何体</span><b>{{ stats.geometries ?? '—' }}</b></div>
    <div class="perf-row"><span>纹理</span><b>{{ stats.textures ?? '—' }}</b></div>
  </div>
</template>

<style scoped>
.perf-panel {
  position: absolute;
  left: 54px;
  bottom: 10px;
  width: 136px;
  padding: 7px 9px;
  border: 1px solid rgba(74, 163, 255, 0.35);
  border-radius: 7px;
  background: rgba(10, 18, 27, 0.9);
  color: #b8cbe0;
  font-size: 10px;
  pointer-events: none;
  z-index: 35;
}
.perf-title { color: #5cc8ff; font-weight: 700; margin-bottom: 3px; letter-spacing: 1px; }
.perf-row { display: flex; justify-content: space-between; line-height: 16px; }
.perf-row b { color: #e8f2ff; font-weight: 600; }
</style>
