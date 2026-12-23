<template>
  <main class="tools-page">
    <el-segmented v-model="mode" :options="options" aria-label="Gentleman 校验工具" />
    <GentlemanAuditTool :key="mode" :mode="mode" />
  </main>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import GentlemanAuditTool from '@/components/GentlemanAuditTool.vue'
import type { GentlemanAuditMode } from '@/api/tools'

const mode = ref<GentlemanAuditMode>('local')
const options = [
  { label: '下载目录校验', value: 'local' },
  { label: '归档数量校验', value: 'archive' },
]
</script>

<style scoped>
.tools-page {
  display: grid;
  gap: 16px;
}

.tools-page > .el-segmented {
  justify-self: start;
}
</style>
