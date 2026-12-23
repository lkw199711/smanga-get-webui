<template>
  <div class="audit-tool">
    <section class="tool-card" aria-labelledby="gentleman-audit-title">
      <h1 id="gentleman-audit-title">{{ archiveMode ? 'Gentleman 归档漫画数量校验' : 'Gentleman 漫画完整性校验' }}</h1>
      <form class="audit-form" @submit.prevent="start">
        <label for="gentleman-library">{{ archiveMode ? '漫画库或单部漫画目录' : '漫画父目录' }}</label>
        <div class="path-input">
          <el-input
            id="gentleman-library"
            v-model="directory"
            placeholder="输入服务端的绝对路径"
            :disabled="running || submitting"
            clearable
          />
          <el-button
            native-type="submit"
            type="primary"
            :loading="submitting"
            :disabled="loading || running || !directory.trim()"
          >
            开始校验
          </el-button>
        </div>
        <template v-if="archiveMode">
          <label for="gentleman-archive-source">来源链接（可选）</label>
          <el-input
            id="gentleman-archive-source"
            v-model="source"
            :disabled="running || submitting"
            placeholder="单部漫画可填写 Gentleman 搜索页或图库链接"
            clearable
          />
          <el-switch
            v-model="autoFetchMetadata"
            active-text="自动获取漫画元数据"
            aria-label="自动获取漫画元数据"
            :disabled="running || submitting"
          />
          <div>
            <el-button
              :loading="addingMetadata"
              :disabled="running || submitting || !directory.trim()"
              @click="addMetadataTask"
            >
              添加任务(漫画元数据获取)
            </el-button>
          </div>
          <p class="hint">校验优先使用已有清单。缺少清单时先比较总张数，开启后仅在线上张数更多时获取图库列表并逐话核对。也可为单部漫画手动添加元数据任务。Docker 部署请填写容器内路径。</p>
        </template>
        <p v-else class="hint">逐部检查父目录下的漫画子目录。仅报告结果，保留原文件。如果使用 Docker，请填容器内的路径。</p>
      </form>
      <el-alert v-if="requestError" :title="requestError" type="error" :closable="false" show-icon />
    </section>

    <section v-if="run" class="tool-card" aria-labelledby="gentleman-audit-result">
      <div class="result-heading">
        <h2 id="gentleman-audit-result">校验结果</h2>
        <span class="result-path">{{ run.directory }}</span>
      </div>
      <p v-if="run.status === 'running'" class="run-status" role="status">
        <el-icon class="is-loading"><Loading /></el-icon>
        <span>{{ run.message }}</span>
        <span v-if="run.total" class="hint">已扫描目录 {{ run.current }} / {{ run.total }}</span>
      </p>
      <el-alert v-else-if="run.status === 'failed'" :title="run.message" type="error" :closable="false" show-icon />
      <template v-else-if="run.result">
        <dl class="audit-summary">
          <div v-for="metric in metrics" :key="metric.label">
            <dt>{{ metric.label }}</dt>
            <dd :class="{ 'has-issues': metric.warning && metric.value }">{{ metric.value }}</dd>
          </div>
        </dl>
        <template v-if="archiveResult">
          <el-alert
            v-if="archiveResult.interruption"
            :title="`校验中断（已检查 ${run.current} / ${run.total}）`"
            :description="archiveResult.interruption"
            type="warning"
            :closable="false"
            show-icon
          />
          <el-table v-if="archiveResult.books.length" :data="archiveResult.books" row-key="directory" class="archive-results" max-height="540">
            <el-table-column type="expand">
              <template #default="{ row }">
                <section class="chapter-findings" aria-label="章节校验明细">
                  <p v-if="row.chapterLookup" class="hint">{{ row.chapterLookup }}</p>
                  <p v-if="row.comparison?.covers" class="hint">已扣除图库中的 {{ row.comparison.covers }} 张封面。</p>
                  <p v-if="row.comparison?.unmatchedArchives.length" class="hint">
                    未对上线上话号的压缩包（{{ row.comparison.unmatchedArchives.length }} 个）为
                    {{ row.comparison.unmatchedArchives.join('、') }}。
                  </p>
                  <p v-if="row.withoutChapterCount" class="hint">
                    {{ row.archives - row.withoutChapterCount }} / {{ row.archives }} 个压缩包已配到章节页数，其余压缩包仍会检查可识别的断号。
                  </p>
                  <el-table v-if="row.chapters?.length" :data="row.chapters" size="small">
                    <el-table-column prop="archive" label="章节压缩包" min-width="175" />
                    <el-table-column label="本地／预期张数" width="130">
                      <template #default="{ row: chapter }">
                        {{ chapter.localPages }} / {{ chapter.expectedPages ?? '未知' }}
                      </template>
                    </el-table-column>
                    <el-table-column label="缺页明细" min-width="240">
                      <template #default="{ row: chapter }">
                        <div v-if="chapter.missingPages.length">{{ chapter.missingPages.join('、') }}</div>
                        <div v-if="chapter.detail" class="hint">{{ chapter.detail }}</div>
                      </template>
                    </el-table-column>
                    <el-table-column label="修复" width="130">
                      <template #default="{ row: chapter }">
                        <el-button
                          v-if="chapter.repairId"
                          type="primary"
                          size="small"
                          :disabled="pendingRepairs.has(chapter.repairId) || queuedRepairs.has(chapter.repairId)"
                          @click="repairChapter(chapter)"
                        >
                          {{ queuedRepairs.has(chapter.repairId) ? '已加入队列' : '修复章节' }}
                        </el-button>
                        <span v-else class="hint">缺少可靠映射</span>
                      </template>
                    </el-table-column>
                  </el-table>
                  <p v-else class="hint">
                    {{ row.withoutChapterCount === row.archives && row.archives ? '当前没有能对应到本地 ZIP 的线上章节页数。' : '已核对的章节包中未发现张数差异或包内断号。' }}
                  </p>
                </section>
              </template>
            </el-table-column>
            <el-table-column label="漫画" min-width="220">
              <template #default="{ row }">
                <span :title="row.directory">{{ row.name }}</span>
              </template>
            </el-table-column>
            <el-table-column label="本地图片" width="104">
              <template #default="{ row }">{{ row.comparison?.localPages ?? row.localPages ?? '—' }}</template>
            </el-table-column>
            <el-table-column label="站点图片" width="104">
              <template #default="{ row }">{{ row.comparison?.onlinePages ?? row.onlinePages ?? '—' }}</template>
            </el-table-column>
            <el-table-column label="结果" min-width="220">
              <template #default="{ row }">
                {{ describeArchiveResult(row) }}
                <span v-if="row.chapters?.length" class="hint"> · {{ row.chapters.length }} 条章节明细</span>
                <span v-else-if="row.comparison?.unmatchedArchives.length" class="hint">
                  · {{ row.comparison.unmatchedArchives.length }} 个包待核对
                </span>
              </template>
            </el-table-column>
          </el-table>
          <p v-else class="hint">未找到包含 ZIP 或 CBZ 的漫画目录。</p>
          <p class="hint">重编号后的 ZIP 可核对每话张数和包内断号。定位到原图需要保留原文件名或可信的页映射。</p>
        </template>
        <template v-else-if="localResult">
          <ul v-if="localResult.details.length" class="findings" aria-label="校验明细" tabindex="0">
            <li v-for="(detail, index) in localResult.details" :key="index">{{ detail }}</li>
          </ul>
          <p v-else class="hint">{{ emptyResultMessage }}</p>
          <p v-if="localResult.summary.withoutCount" class="hint">
            缺少预期页数或页清单的章节，仍会检查可识别的断号和异常文件。
          </p>
        </template>
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { isAxiosError } from 'axios'
import { ElMessageBox } from 'element-plus'
import { Loading } from '@element-plus/icons-vue'
import taskApi from '@/api/task'
import useTaskStore from '@/stores/task'
import {
  getGentlemanAudit, repairGentlemanArchiveChapter, startGentlemanAudit,
  type ArchiveAuditBook, type ArchiveAuditChapter, type GentlemanAuditMode, type GentlemanAuditRun,
} from '@/api/tools'

const props = defineProps<{ mode: GentlemanAuditMode }>()
const archiveMode = computed(() => props.mode === 'archive')
const directory = ref('')
const source = ref('')
const autoFetchKey = 'gentleman-archive-auto-fetch-metadata'
const autoFetchMetadata = ref(localStorage.getItem(autoFetchKey) !== 'false')
watch(autoFetchMetadata, (enabled) => localStorage.setItem(autoFetchKey, String(enabled)))
const run = ref<GentlemanAuditRun | null>(null)
const loading = ref(true)
const submitting = ref(false)
const addingMetadata = ref(false)
const taskStore = useTaskStore()
const requestError = ref('')
const pendingRepairs = ref(new Set<string>())
const queuedRepairs = ref(new Set<string>())
const running = computed(() => run.value?.status === 'running')
const localResult = computed(() => {
  const result = run.value?.result
  return result && 'details' in result ? result : undefined
})
const archiveResult = computed(() => {
  const result = run.value?.result
  return result && 'books' in result ? result : undefined
})
const metrics = computed(() => {
  const archive = archiveResult.value?.summary
  if (archive) return [
    { label: '数量一致', value: archive.matched },
    { label: '比站点少', value: archive.fewer, warning: true },
    { label: '比站点多', value: archive.more },
    { label: '无法核对', value: archive.unmatched },
    { label: '读写错误', value: archive.error, warning: true },
    { label: '已补齐元数据', value: archive.metadataUpdated },
  ]
  const summary = localResult.value?.summary
  if (!summary) return []
  return [
    { label: '漫画目录', value: run.value?.total },
    { label: '已核对章节', value: summary.checked },
    { label: '缺图或缺章节', value: summary.incomplete, warning: true },
    { label: '图片异常', value: summary.warnings, warning: true },
    { label: '总页数未核对', value: summary.withoutCount },
    { label: '读取错误', value: summary.errors, warning: true },
  ]
})
const emptyResultMessage = computed(() =>
  localResult.value?.summary.checked ? '已检查的章节未发现异常。' : '未找到可校验的漫画章节。',
)

function describeArchiveResult(book: ArchiveAuditBook) {
  const local = book.comparison?.localPages ?? book.localPages
  const online = book.comparison?.onlinePages ?? book.onlinePages
  switch (book.status) {
    case 'matched': return book.comparison ? '已比对章节数量一致' : '数量一致'
    case 'fewer': return `比站点少 ${online! - local!} 张`
    case 'more': return `比站点多 ${local! - online!} 张`
    default: return book.detail || '无法核对'
  }
}

async function repairChapter(chapter: ArchiveAuditChapter) {
  const id = chapter.repairId
  if (!id || pendingRepairs.value.has(id) || queuedRepairs.value.has(id)) return
  pendingRepairs.value.add(id)
  try {
    await ElMessageBox.confirm(
      `重新下载「${chapter.archive}」对应的章节，整理并校验通过后替换。旧包会备份到同目录。`,
      '修复章节',
      { type: 'warning', confirmButtonText: '加入修复队列', cancelButtonText: '取消' },
    )
    await repairGentlemanArchiveChapter(id)
    queuedRepairs.value.add(id)
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      requestError.value = isAxiosError(error) ? error.response?.data?.message || '无法加入修复队列' : '无法加入修复队列'
    }
  } finally {
    pendingRepairs.value.delete(id)
  }
}

let pollTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false

function scheduleRefresh() {
  if (!disposed && running.value) pollTimer = setTimeout(refresh, 1500)
}

async function refresh() {
  try {
    run.value = await getGentlemanAudit(props.mode)
    if (!directory.value && run.value) directory.value = run.value.directory
    requestError.value = ''
  } catch {
    requestError.value = '暂时无法读取校验状态'
  } finally {
    loading.value = false
    scheduleRefresh()
  }
}

async function start() {
  if (!directory.value.trim() || loading.value || submitting.value || running.value) return
  requestError.value = ''
  submitting.value = true
  try {
    run.value = await startGentlemanAudit(
      props.mode, directory.value.trim(), source.value.trim() || undefined,
      archiveMode.value ? autoFetchMetadata.value : undefined,
    )
    scheduleRefresh()
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 409) {
      await refresh()
    } else {
      requestError.value = isAxiosError(error)
        ? error.response?.data?.message || '无法启动校验，请检查服务连接'
        : '无法启动校验'
    }
  } finally {
    submitting.value = false
  }
}

async function addMetadataTask() {
  addingMetadata.value = true
  requestError.value = ''
  try {
    await taskApi.addGentlemanMetadata({ directory: directory.value.trim(), mangaUrl: source.value.trim() })
    void taskStore.get()
  } catch (error) {
    requestError.value = isAxiosError(error) ? error.response?.data?.message || '无法添加元数据任务' : '无法添加元数据任务'
  } finally {
    addingMetadata.value = false
  }
}

onMounted(refresh)
onUnmounted(() => {
  disposed = true
  clearTimeout(pollTimer)
})
</script>

<style scoped>
.audit-tool {
  display: grid;
  gap: 16px;
}

.tool-card {
  padding: 24px;
  background: var(--bg-card);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-sm);
}

h1 { font-size: 20px; }
h2 { font-size: 16px; }

.audit-form {
  display: grid;
  gap: 8px;
  margin-top: 16px;
}

.tool-card > .el-alert { margin-top: 12px; }

.audit-form label { font-weight: 600; }

.path-input, .run-status {
  display: flex;
  align-items: center;
  gap: 12px;
}

.hint, .result-path { color: var(--text-secondary); }

.result-path { overflow-wrap: anywhere; }

.result-heading, .audit-summary, .findings { margin-bottom: 12px; }

.audit-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
  gap: 8px;
}

.audit-summary > div {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-hover);
}

.audit-summary dt { color: var(--text-secondary); }
.audit-summary dd { font-size: 20px; font-weight: 600; }
.has-issues { color: var(--el-color-danger); }

.findings {
  list-style: none;
  max-height: 26rem;
  overflow: auto;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
}

.findings > li {
  padding: 8px 12px;
  overflow-wrap: anywhere;
}

.findings > li + li { border-top: 1px solid var(--border-light); }
.archive-results { margin-bottom: 12px; }
.chapter-findings { padding: 12px 18px; }

@media (max-width: 768px) {
  .tool-card { padding: 16px; }
  .path-input { align-items: stretch; flex-direction: column; }
  .run-status { flex-wrap: wrap; }
}
</style>
