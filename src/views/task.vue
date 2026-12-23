<template>
  <div class="task-page" @dragover.prevent @drop.prevent="onTaskPageDrop">
    <mForm />

    <div class="section-card">
      <div class="section-header">
        <div class="section-title-group">
          <el-icon class="section-icon" :size="20"><List /></el-icon>
          <h3 class="section-title">任务队列</h3>
          <el-tag v-if="taskStore.snapshot" size="small" effect="plain">
            {{ mode === 'serial' ? '串行' : mode === 'parallel' ? '按站点并行' : '正在切回串行' }}
          </el-tag>
        </div>
        <div class="section-actions">
          <el-button
            type="success"
            size="small"
            plain
            :loading="importingTasks"
            @click="openTaskImportDialog"
          >
            <el-icon><DocumentCopy /></el-icon>
            导入任务
          </el-button>
          <label class="auto-refresh-control">
            <span>自动刷新</span>
            <el-switch v-model="autoRefresh" size="small" />
          </label>
          <el-button v-if="!autoRefresh" size="small" plain @click="refreshTasks">刷新</el-button>
          <el-button
            type="danger"
            size="small"
            plain
            :loading="clearingTasks"
            :disabled="totalTaskCount === 0"
            @click="clearTasks()"
          >
            <el-icon><Delete /></el-icon>
            清空全部等待任务
          </el-button>
          <el-tag type="info" round effect="plain">
            等待 {{ totalTaskCount }}
          </el-tag>
        </div>
      </div>

      <p v-if="mode === 'draining'" class="queue-notice">已启动的任务继续执行，收尾后恢复串行。</p>
      <p v-if="mode !== 'serial' && taskStore.snapshot" class="queue-notice">
        执行中 {{ runningCount }} · 名额 {{ taskStore.snapshot.occupied }} / {{ taskStore.snapshot.limit }}
        · 待认证 {{ taskStore.snapshot.paused }}
      </p>
      <el-alert
        v-if="taskStore.snapshot?.completionAction"
        class="queue-notice"
        :title="completionMessage"
        type="info"
        :closable="false"
      />

      <section class="task-action-panel" aria-labelledby="quick-task-title">
        <h4 id="quick-task-title" class="group-title">常用任务</h4>
        <div class="quick-task-actions">
          <el-button
            v-for="action in quickTaskActions"
            :key="action.type"
            type="primary"
            size="small"
            plain
            :loading="triggeringTask === action.type"
            :disabled="triggeringTask !== null && triggeringTask !== action.type"
            @click="triggerQuickTask(action.type)"
          >
            <el-icon><VideoPlay /></el-icon>
            {{ action.label }}
          </el-button>
        </div>
      </section>

      <section class="task-action-panel" aria-labelledby="image-audit-title">
        <div class="image-audit-header">
          <h4 id="image-audit-title" class="group-title">缺图检测</h4>
          <el-button link type="primary" @click="router.push({ name: 'log', query: { category: 'image-audit' } })">
            查看检测日志
          </el-button>
        </div>
        <p>
          原图完整时会重新压缩缺图 ZIP。原图缺失或不完整时会保留旧 ZIP，
          标记待修复，可使用下方的修复下载补齐。
        </p>
        <div class="quick-task-actions">
          <el-button
            v-for="action in imageAuditActions"
            :key="action.type"
            type="primary"
            size="small"
            plain
            :loading="triggeringTask === action.type"
            :disabled="triggeringTask !== null || queuedMangaJobs.has(action.type)"
            @click="triggerQuickTask(action.type)"
          >
            <el-icon><VideoPlay /></el-icon>
            {{ action.label }}
          </el-button>
        </div>
      </section>

      <section class="task-action-panel" aria-labelledby="chapter-repair-title">
        <h4 id="chapter-repair-title" class="group-title">修复下载</h4>
        <div class="quick-task-actions">
          <el-button
            v-for="action in chapterRepairDownloadActions"
            :key="action.type"
            type="primary"
            size="small"
            :loading="triggeringTask === action.type"
            :disabled="triggeringTask !== null || queuedMangaJobs.has(action.type)"
            @click="triggerQuickTask(action.type)"
          >
            <el-icon><VideoPlay /></el-icon>
            {{ action.label }}
          </el-button>
        </div>
      </section>

      <el-empty v-if="isEmpty" description="暂无任务，快去添加吧">
        <template #image>
          <el-icon :size="60" color="var(--text-muted)"><FolderOpened /></el-icon>
        </template>
      </el-empty>

      <div v-else-if="taskStore.snapshot" class="task-groups" :class="{ 'task-groups-parallel': mode !== 'serial' }">
          <section v-for="group in taskGroups" :key="group.key" class="task-group">
            <div class="group-header">
              <h4 class="group-title">{{ queueLabels[group.key] }}</h4>
              <el-tag size="small" round>等待 {{ group.waiting.length }}</el-tag>
              <template v-if="mode !== 'serial' && group.waiting.length">
                <el-button link size="small" :aria-expanded="!collapsedQueues.has(group.key)" @click="toggleQueue(group.key)">
                  {{ collapsedQueues.has(group.key) ? '展开' : '收起' }}
                </el-button>
                <el-button link size="small" type="danger" :disabled="clearingTasks" @click="clearTasks(group.key)">
                  清空等待
                </el-button>
              </template>
            </div>
            <div v-if="group.current" class="current-task-progress">
              <div class="progress-header">
                <p class="progress-name">
                  {{ group.current.task.name || group.current.task.website }}
                </p>
                <el-tag :type="statusTags[group.current.status]" size="small" round>
                  {{ statusLabels[group.current.status] }}
                </el-tag>
              </div>
              <div class="progress-detail">
                <el-tag size="small" effect="plain">{{ group.current.task.website }}</el-tag>
                <el-tag v-if="group.current.task.gentlemanMetadata" size="small" effect="plain">漫画元数据</el-tag>
                <el-tag v-if="group.current.task.repairOnly" size="small" effect="plain">修复下载</el-tag>
                <span>{{ group.current.progress.stage }}</span>
                <span v-if="group.current.progress.current != null && group.current.progress.total">
                  {{ group.current.progress.current }} / {{ group.current.progress.total }}
                </span>
              </div>
              <el-progress
                :percentage="group.current.progress.percent"
                :stroke-width="10"
                :status="progressStatuses[group.current.status]"
              />
              <div v-if="group.current.progress.subTotal && group.current.progress.subCurrent != null" class="sub-progress">
                <div class="sub-progress-label">
                  <span>{{ group.current.task.gentlemanMetadata ? '清单条目' : '图片下载' }}</span>
                  <span>{{ group.current.progress.subCurrent }} / {{ group.current.progress.subTotal }}</span>
                </div>
                <el-progress
                  :percentage="Math.min(100, Math.round(group.current.progress.subCurrent / group.current.progress.subTotal * 100))"
                  :stroke-width="6"
                  color="var(--primary-light, #79bbff)"
                />
              </div>
              <p class="progress-message">{{ group.current.progress.message }}</p>
              <el-button
                v-if="group.current.status === 'paused' && authSite(group.current)"
                type="warning"
                size="small"
                plain
                @click="openManualAuth(group.current)"
              >
                前往手动认证
              </el-button>
            </div>
            <p v-if="group.authenticating" class="progress-message">手动认证进行中</p>
            <p v-else-if="group.stopped && group.waiting.length" class="progress-message">队列已停止，等待重新调度</p>
            <p v-else-if="group.waiting.length && group.current?.status !== 'running' && group.current?.status !== 'paused'" class="progress-message">
              {{ mode === 'parallel' && taskStore.snapshot.occupied >= taskStore.snapshot.limit ? '等待空闲名额' : '等待调度' }}
            </p>
            <p v-else-if="!group.current && !group.waiting.length" class="progress-message">暂无任务</p>
            <div v-if="group.waiting.length && (mode === 'serial' || !collapsedQueues.has(group.key))" class="task-grid" @dragover.prevent @drop.prevent="onTaskPageDrop">
              <div
                v-for="(item, index) in group.waiting"
                :key="item.taskId || `${group.key}-${item.website}-${item.id}-${item.name}`"
                class="task-card"
                :class="{
                  'is-dragging': isTaskDragging(group.key, item.taskId),
                  'is-drag-over': isTaskDragOver(group.key, index),
                }"
                draggable="true"
                @dragstart="onTaskDragStart(group.key, item.taskId, index, $event)"
                @dragover.prevent="onTaskDragOver(group.key, index)"
                @dragleave="onTaskDragLeave(group.key, index)"
                @drop.stop.prevent="onTaskDrop(group.key, item.taskId)"
                @dragend="onTaskDragEnd"
              >
                <el-tooltip content="拖拽排序" placement="top">
                  <el-icon class="drag-handle"><Rank /></el-icon>
                </el-tooltip>
                <div v-if="group.key === 'manga'" class="card-badge">{{ item.website }}</div>
                <div class="card-body">
                  <h5 class="card-name">{{ item.name }}</h5>
                  <div class="card-meta">
                    <el-tag v-if="item.gentlemanMetadata" size="small" effect="plain">漫画元数据</el-tag>
                    <el-tag v-if="item.repairOnly" size="small" effect="plain">修复下载</el-tag>
                    <el-tag v-if="item.chapterCount" size="small" type="success" effect="plain">
                      {{ item.chapterCount }} 话
                    </el-tag>
                  </div>
                </div>
                <div class="card-footer">
                  <el-button
                    type="danger"
                    size="small"
                    plain
                    @click="task_delete(item)"
                  >
                    <el-icon><Delete /></el-icon>
                    删除
                  </el-button>
                </div>
              </div>
            </div>
          </section>
      </div>
    </div>

    <el-dialog
      v-model="taskImportDialogVisible"
      title="导入任务"
      width="min(680px, 92vw)"
      :close-on-click-modal="!importingTasks"
      :close-on-press-escape="!importingTasks"
    >
      <el-alert
        class="task-import-tip"
        title="请粘贴以数组为根节点的任务 JSON；校验通过后会立即加入任务队列。"
        type="info"
        :closable="false"
        show-icon
      />
      <el-input
        v-model="taskImportText"
        type="textarea"
        :rows="14"
        resize="vertical"
        placeholder='例如：[{"website":"gentleman","id":1,"name":"漫画名称","url":"https://example.com"}]'
        :disabled="importingTasks"
      />
      <template #footer>
        <el-button :disabled="importingTasks" @click="taskImportDialogVisible = false">
          取消
        </el-button>
        <el-button
          type="primary"
          :loading="importingTasks"
          :disabled="!taskImportText.trim()"
          @click="importTasksFromText"
        >
          确认导入
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import mForm from './form.vue'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { List, Delete, FolderOpened, Rank, VideoPlay, DocumentCopy } from '@element-plus/icons-vue'
import useTaskStore from '@/stores/task'
import useAutoRefreshStore from '@/stores/autoRefresh'
import type { ChapterRepairDownloadTaskType, ImageAuditTaskType, TaskTriggerType } from '@/api/task'
import type { runningTaskType, subscribeType, TaskQueueKey } from '@/type/index'

defineOptions({
  name: 'TaskView',
})

const taskStore = useTaskStore()
const autoRefreshStore = useAutoRefreshStore()
const router = useRouter()
const draggingTask = ref<{ queue: TaskQueueKey; taskId: string } | null>(null)
const dragOverTask = ref<{ queue: TaskQueueKey; index: number } | null>(null)
const collapsedQueues = ref(new Set<TaskQueueKey>())
const triggeringTask = ref<TaskTriggerType | null>(null)
const clearingTasks = ref(false)
const importingTasks = ref(false)
const taskImportDialogVisible = ref(false)
const taskImportText = ref('')

const quickTaskActions: Array<{ type: TaskTriggerType; label: string }> = [
  { type: 'toomics', label: '玩漫订阅' },
  { type: 'toptoon', label: '顶通订阅' },
  { type: 'omegascans', label: 'OmegaScans订阅' },
  { type: 'gentleman', label: 'Gentleman订阅' },
]

const imageAuditActions: Array<{ type: ImageAuditTaskType; label: string }> = [
  { type: 'toomics-image-audit', label: '检测 Toomics' },
  { type: 'omegascans-image-audit', label: '检测 OmegaScans' },
  { type: 'gentleman-image-audit', label: '检测 Gentleman' },
]

const chapterRepairDownloadActions: Array<{ type: ChapterRepairDownloadTaskType; label: string }> = [
  { type: 'toomics-repair-download', label: '修复 Toomics' },
  { type: 'omegascans-repair-download', label: '修复 OmegaScans' },
  { type: 'gentleman-repair-download', label: '修复 Gentleman' },
]

const queuedMangaJobs = computed(() => {
  const pending = new Set<string>()
  for (const queue of taskGroups.value) {
    for (const task of queue.waiting) pending.add(task.website)
    if (queue.current?.status === 'running' || queue.current?.status === 'paused') {
      pending.add(queue.current.task.website)
    }
  }
  return pending
})

const autoRefresh = computed({
  get: () => autoRefreshStore.taskEnabled,
  set: (val) => autoRefreshStore.setTaskAutoRefresh(val),
})

const queueLabels: Record<TaskQueueKey, string> = {
  manga: '主任务',
  toomics: 'Toomics',
  omegascans: 'OmegaScans',
  gentleman: 'Gentleman',
  bilibili: 'Bilibili',
}

const statusLabels = { running: '执行中', success: '已完成', failed: '执行失败', paused: '待认证' }
const statusTags = { running: 'primary', success: 'success', failed: 'danger', paused: 'warning' } as const
const progressStatuses = { running: undefined, success: 'success', failed: 'exception', paused: 'warning' } as const

const mode = computed(() => taskStore.snapshot?.mode ?? 'serial')
const totalTaskCount = computed(() => taskStore.snapshot?.waiting ?? 0)
const taskGroups = computed(() => (taskStore.snapshot?.queues ?? []).filter((queue) =>
  mode.value === 'serial' ? queue.key === 'manga' : queue.key !== 'manga' || queue.waiting.length || queue.current
))
const runningCount = computed(() => taskGroups.value.filter((queue) => queue.current?.status === 'running').length)
const isEmpty = computed(() => mode.value === 'serial' && taskStore.snapshot !== null &&
  totalTaskCount.value === 0 && !taskGroups.value.some((queue) => queue.current || queue.authenticating)
)

const completionMessage = computed(() => {
  const snapshot = taskStore.snapshot
  const action = snapshot?.completionAction === 'shutdown' ? '关机' : '退出'
  if (snapshot?.paused) return `还有 ${snapshot.paused} 个任务待认证，所有队列收尾后${action}`
  return `等待所有队列收尾后${action}`
})

function authSite(current: runningTaskType) {
  if (current.task.website.startsWith('toomics')) return 'toomics'
  if (current.task.website === 'gentleman') return 'gentleman'
}

function openManualAuth(current: runningTaskType) {
  router.push({ name: 'config', query: { tab: 'sites', site: authSite(current) } })
}

function toggleQueue(key: TaskQueueKey) {
  if (collapsedQueues.value.has(key)) collapsedQueues.value.delete(key)
  else collapsedQueues.value.add(key)
}

async function refreshTasks() {
  try {
    await taskStore.get()
  } catch {
    ElMessage.error('读取任务队列失败')
  }
}

onMounted(() => {
  if (autoRefreshStore.taskEnabled) {
    autoRefreshStore.setTaskAutoRefresh(true)
  } else {
    void refreshTasks()
  }
})

function task_delete(item: subscribeType) {
  taskStore.delete(item)
}

function openTaskImportDialog() {
  taskImportDialogVisible.value = true
}

async function importTasksFromText() {
  importingTasks.value = true

  try {
    const parsed: unknown = JSON.parse(taskImportText.value)
    if (!Array.isArray(parsed)) {
      throw new Error('粘贴内容的根节点必须是任务数组')
    }

    const result = await taskStore.importTasks(parsed)
    ElMessage.success(`成功导入 ${result.imported} 个任务`)
    taskImportDialogVisible.value = false
    taskImportText.value = ''
  } catch (error) {
    const message = error instanceof SyntaxError
      ? 'JSON 格式无效，请检查后重试'
      : error instanceof Error ? error.message : '任务导入失败'
    ElMessage.error(message)
  } finally {
    importingTasks.value = false
  }
}

async function triggerQuickTask(type: TaskTriggerType) {
  triggeringTask.value = type

  try {
    await taskStore.trigger(type)
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (!message || message === 'Request failed') {
      ElMessage.error('任务触发失败')
    }
  } finally {
    if (triggeringTask.value === type) {
      triggeringTask.value = null
    }
  }
}

async function clearTasks(queue?: TaskQueueKey) {
  const scope = queue ? `${queueLabels[queue]} 的` : '所有'
  try {
    await ElMessageBox.confirm(`确定清空${scope}等待任务吗？`, '清空等待任务', {
      type: 'warning',
      confirmButtonText: '清空',
      cancelButtonText: '取消',
    })
  } catch {
    return
  }

  clearingTasks.value = true

  try {
    await taskStore.clear(queue)
  } catch {
    ElMessage.error('任务清空失败')
  } finally {
    clearingTasks.value = false
  }
}

function moveTaskItem(items: subscribeType[], fromIndex: number, toIndex: number) {
  const next = [...items]
  const [moved] = next.splice(fromIndex, 1)
  if (!moved) return items

  next.splice(toIndex, 0, moved)

  return next
}

function clearTaskDragState() {
  draggingTask.value = null
  dragOverTask.value = null
}

function isTaskDragging(queue: TaskQueueKey, taskId?: string) {
  return draggingTask.value?.queue === queue && draggingTask.value.taskId === taskId
}

function isTaskDragOver(queue: TaskQueueKey, index: number) {
  return dragOverTask.value?.queue === queue && dragOverTask.value.index === index
}

function onTaskDragStart(queue: TaskQueueKey, taskId: string | undefined, index: number, event: DragEvent) {
  if (!taskId) return
  draggingTask.value = { queue, taskId }
  dragOverTask.value = { queue, index }

  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('application/x-smanga-task-id', taskId)
  }
}

function onTaskDragOver(queue: TaskQueueKey, index: number) {
  if (draggingTask.value?.queue !== queue) {
    return
  }

  dragOverTask.value = { queue, index }
}

function onTaskDragLeave(queue: TaskQueueKey, index: number) {
  if (dragOverTask.value?.queue === queue && dragOverTask.value.index === index) {
    dragOverTask.value = null
  }
}

async function onTaskDrop(queue: TaskQueueKey, targetId?: string) {
  const source = draggingTask.value
  clearTaskDragState()

  if (!source || source.queue !== queue || !targetId || source.taskId === targetId) return

  const items = taskGroups.value.find((group) => group.key === queue)?.waiting
  if (!items) return
  const from = items.findIndex((item) => item.taskId === source.taskId)
  const to = items.findIndex((item) => item.taskId === targetId)
  if (from < 0 || to < 0) return

  try {
    await taskStore.reorder(queue, moveTaskItem(items, from, to))
  } catch {
    ElMessage.error('任务顺序保存失败')
    await taskStore.get().catch(() => {})
  }
}

function onTaskDragEnd() {
  clearTaskDragState()
}

function onTaskPageDrop() {
  clearTaskDragState()
}
</script>

<style scoped>
.task-page {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.section-card {
  background: var(--bg-card);
  border-radius: var(--radius-md);
  padding: 24px;
  box-shadow: var(--shadow-sm);
  border: 1px solid var(--border-light);
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--border-light);
}

.section-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.section-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.task-import-tip {
  margin-bottom: 14px;
}

.auto-refresh-control {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
  font-size: 13px;
}

.section-icon {
  color: var(--primary);
}

.section-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.quick-task-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.quick-task-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.task-action-panel {
  margin-bottom: 20px;
  padding: 14px 16px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
}

.task-action-panel > h4 {
  margin-bottom: 8px;
}

.image-audit-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.task-action-panel p {
  margin: 4px 0 12px;
  color: var(--text-secondary);
  font-size: 13px;
}

.current-task-progress {
  margin-bottom: 20px;
  padding: 16px;
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
}

.progress-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.progress-name {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 13px;
  word-break: break-all;
}

.progress-detail {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
  color: var(--text-secondary);
  font-size: 13px;
}

.progress-message {
  margin-top: 8px;
  color: var(--text-secondary);
  font-size: 13px;
  word-break: break-all;
}

.queue-notice {
  margin: 0 0 12px;
  font-size: 13px;
}

.sub-progress {
  margin-top: 10px;
  padding: 8px 12px;
  background: var(--bg-card);
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-light);
}

.sub-progress-label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--text-secondary);
}

.task-groups {
  display: flex;
  flex-direction: column;
  gap: 24px;
}

.task-groups-parallel {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 16px;
}

.task-group {
  min-width: 0;
  background: var(--bg-hover);
  border-radius: var(--radius-sm);
  padding: 16px;
  border: 1px solid var(--border-light);
}

.group-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.group-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.group-header .group-title {
  margin-right: auto;
}

.task-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
}

.task-card {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-sm);
  overflow: hidden;
  transition: all var(--transition-normal);
  display: flex;
  flex-direction: column;
  position: relative;
  cursor: grab;
}

.task-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-md);
  border-color: var(--primary-light);
}

.task-card:active {
  cursor: grabbing;
}

.task-card.is-dragging {
  opacity: 0.55;
  transform: scale(0.98);
  border-color: var(--primary);
  box-shadow: var(--shadow-sm);
}

.task-card.is-drag-over {
  border-color: var(--primary);
  box-shadow: inset 0 0 0 2px var(--primary-light);
}

.drag-handle {
  position: absolute;
  top: 14px;
  right: 14px;
  z-index: 1;
  color: var(--text-muted);
  cursor: grab;
  transition: color var(--transition-fast);
}

.task-card:hover .drag-handle,
.task-card.is-drag-over .drag-handle {
  color: var(--primary);
}

.card-badge {
  display: inline-block;
  align-self: flex-start;
  padding: 3px 10px;
  margin: 12px 42px 0 12px;
  background: linear-gradient(135deg, var(--primary), var(--primary-dark));
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  border-radius: 20px;
  letter-spacing: 0.5px;
}

.card-body {
  flex: 1;
  padding: 12px 16px 8px;
}

.task-groups-parallel .card-body {
  padding-right: 40px;
}

.card-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 8px;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-all;
}

.card-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.card-footer {
  padding: 10px 16px 14px;
  display: flex;
  justify-content: flex-end;
  border-top: 1px solid var(--border-light);
}

@media (max-width: 768px) {
  .section-card {
    padding: 16px;
  }

  .section-header {
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 14px;
    padding-bottom: 12px;
  }

  .section-title {
    font-size: 16px;
  }

  .current-task-progress {
    padding: 12px;
    margin-bottom: 14px;
  }

  .task-groups {
    gap: 16px;
  }
  .task-groups-parallel {
    grid-template-columns: minmax(0, 1fr);
  }

  .task-group {
    padding: 12px;
  }

  .task-grid {
    grid-template-columns: 1fr;
    gap: 10px;
  }
}
</style>
