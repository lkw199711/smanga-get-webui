<template>
  <main class="subscribe-page">
    <header class="toolbar">
      <div>
        <h1>订阅</h1>
        <nav class="site-links" aria-label="站点导航">
          <el-button v-for="site in sites" :key="site.key" text @click="jumpTo(site.key)">{{ site.title }}</el-button>
        </nav>
      </div>
      <div class="toolbar-actions">
        <el-input
          v-model="search"
          aria-label="搜索漫画"
          placeholder="搜索漫画"
          clearable
          @keyup.enter="applySearch"
          @clear="applySearch"
        >
          <template #prefix><el-icon><Search /></el-icon></template>
        </el-input>
        <el-button :icon="Refresh" @click="refresh">刷新</el-button>
        <el-button type="primary" :icon="Plus" @click="showForm = !showForm">{{ showForm ? '收起' : '添加漫画' }}</el-button>
      </div>
    </header>

    <SubscribeForm v-if="showForm" @subscribed="onSubscribed" />

    <SubscriptionSite
      v-for="site in sites"
      :key="site.key"
      :site="site.key"
      :title="site.title"
      :keyword="keyword"
      :revision="revision"
      :busy-key="busyKey"
      @repair="openRepair(site.key, $event)"
      @download="download"
      @subscription-action="subscriptionAction"
    />

    <details v-if="legacy.length" class="legacy">
      <summary>其他订阅（{{ legacy.length }}）</summary>
      <div v-for="item in legacy" :key="`${item.website}-${item.id}`" class="legacy-row">
        <span>{{ item.name }}</span>
        <el-button size="small" @click="download({ key: item.name, name: item.name, issueCount: 0, task: item })">下载</el-button>
        <el-button size="small" link @click="subscriptionAction({ key: item.name, name: item.name, issueCount: 0, subscription: item }, 'remove')">
          取消订阅
        </el-button>
      </div>
    </details>

    <el-drawer
      v-model="drawerOpen"
      size="min(540px, 100vw)"
      title="选择补缺章节"
      :close-on-click-modal="!submitting"
      :close-on-press-escape="!submitting"
      :show-close="!submitting"
      @closed="closeRepair"
    >
      <div v-if="repairBook" v-loading="issuesLoading" class="repair-body">
        <h3>{{ repairBook.name }}</h3>
        <div v-if="issuesError" class="repair-error" role="alert">
          {{ issuesError }}
          <el-button link type="primary" :disabled="submitting" @click="loadIssues">重新加载</el-button>
        </div>
        <el-empty v-if="!issuesLoading && !issuesError && !issues.length" :image-size="60" description="暂无待补缺章节" />
        <template v-if="issues.length">
          <el-radio-group v-model="issueAction" size="small" aria-label="异常章节操作" :disabled="submitting || issuesLoading">
            <el-radio-button value="repair">补缺下载</el-radio-button>
            <el-radio-button value="clear">清除标记</el-radio-button>
          </el-radio-group>
          <div class="repair-tools">
            <span>已选 {{ selected.size }} / {{ issues.length }} 话</span>
            <el-button link type="primary" :disabled="submitting" @click="toggleAll">
              {{ selected.size === issues.length ? '清空选择' : '全选' }}
            </el-button>
          </div>
          <ul class="repair-list">
            <li v-for="issue in issues" :key="issue.name">
              <el-checkbox :model-value="selected.has(issue.name)" :disabled="submitting" @change="toggleIssue(issue, Boolean($event))">
                {{ issue.name }}
              </el-checkbox>
              <div class="issue-notes">
                <span v-if="issue.missingPages !== undefined && issue.missingPages > 0">缺 {{ issue.missingPages }} 页</span>
                <span v-else-if="issue.expectedPages !== undefined">预期 {{ issue.expectedPages }} 页</span>
                <el-tag v-if="issue.blocked" type="warning" size="small">已停止自动重试</el-tag>
                <span v-if="issue.archive">{{ issue.archive }}</span>
                <span v-if="issueAction === 'repair' && issue.related.length > 1">将一起补缺 {{ issue.related.length }} 话</span>
              </div>
              <p v-if="issue.reason" class="issue-reason">{{ issue.reason }}</p>
              <p v-else-if="issue.details.length" class="issue-reason">{{ issue.details.join(' · ') }}</p>
            </li>
          </ul>
        </template>
      </div>
      <template #footer>
        <div class="repair-footer">
          <el-button :disabled="submitting" @click="drawerOpen = false">关闭</el-button>
          <el-button
            :type="issueAction === 'clear' ? 'danger' : 'primary'"
            :loading="submitting"
            :disabled="issuesLoading || !selected.size"
            @click="issueAction === 'clear' ? clearSelectedIssues() : submitRepair()"
          >
            {{ issueAction === 'clear' ? '清除所选标记' : '加入任务队列' }}
          </el-button>
        </div>
      </template>
    </el-drawer>
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox, ElNotification } from 'element-plus'
import { Plus, Refresh, Search } from '@element-plus/icons-vue'
import { useRouter } from 'vue-router'
import subscribeApi, { type DashboardSite, type SubscriptionBook, type SubscriptionIssue } from '@/api/subscribe'
import taskApi from '@/api/task'
import SubscriptionSite from '@/components/SubscriptionSite.vue'
import useSubscribeStore from '@/stores/subscribe'
import type { runningTaskType, subscribeType } from '@/type'
import SubscribeForm from './form.vue'

const sites = [
  { key: 'toomics', title: 'Toomics' },
  { key: 'omegascans', title: 'OmegaScans' },
  { key: 'gentleman', title: 'Gentleman' },
] as const
const router = useRouter()
const subscribeStore = useSubscribeStore()
const legacy = computed(() => subscribeStore.subscribes.filter((item) => !/^toomics(?:-|$)/.test(item.website) &&
  item.website !== 'omegascans' && item.website !== 'gentleman'))

const showForm = ref(false)
const search = ref('')
const keyword = ref('')
const revision = ref(0)
const busyKey = ref('')
const drawerOpen = ref(false)
const repairSite = ref<DashboardSite>()
const repairBook = ref<SubscriptionBook>()
const issues = ref<SubscriptionIssue[]>([])
const issuesLoading = ref(false)
const issuesError = ref('')
const submitting = ref(false)
const issueAction = ref<'repair' | 'clear'>('repair')
const selected = ref(new Set<string>())
let issueRequest = 0
let repairTimer: ReturnType<typeof setTimeout> | undefined
let disposed = false
const trackedRepairs = new Set<string>()

onMounted(() => { void subscribeStore.get().catch(() => {}) })
onUnmounted(() => {
  disposed = true
  trackedRepairs.clear()
  clearTimeout(repairTimer)
})
watch(search, (_value, _old, onCleanup) => {
  const timer = window.setTimeout(applySearch, 300)
  onCleanup(() => window.clearTimeout(timer))
})
watch(issueAction, () => { selected.value = new Set() })

function applySearch() { keyword.value = search.value.trim() }
function refresh() { revision.value++ }
function jumpTo(site: DashboardSite) {
  document.getElementById(site)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
}
function onSubscribed() {
  showForm.value = false
  refresh()
}

async function download(book: SubscriptionBook) {
  if (!book.task) return
  busyKey.value = book.key
  try {
    await taskApi.add({ ...book.task, mangaUrl: book.task.url })
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : '下载入队失败')
  } finally {
    if (busyKey.value === book.key) busyKey.value = ''
  }
}

async function subscriptionAction(book: SubscriptionBook, action: 'up' | 'down' | 'remove') {
  const item = book.subscription
  if (!item) return
  if (action === 'remove') {
    try {
      await ElMessageBox.confirm(`取消订阅《${book.name}》？`, '取消订阅', {
        confirmButtonText: '取消订阅', cancelButtonText: '返回',
      })
    } catch { return }
    try {
      await subscribeApi.delete(item)
      await subscribeStore.get()
      refresh()
    } catch { ElMessage.error('取消订阅失败') }
    return
  }
  try {
    await subscribeStore.get()
    const items = [...subscribeStore.subscribes]
    const index = items.findIndex((candidate) => candidate.website === item.website && candidate.id === item.id &&
      candidate.url === item.url && candidate.langTag === item.langTag && candidate.name === item.name)
    const family = (website: string) => /^toomics(?:-|$)/.test(website) ? 'toomics' : website
    const positions = items.flatMap((candidate, position) => family(candidate.website) === family(item.website) ? [position] : [])
    const other = positions[positions.indexOf(index) + (action === 'up' ? -1 : 1)]
    if (index < 0 || other === undefined) return
    const moved = items[index]!
    items[index] = items[other]!
    items[other] = moved
    await subscribeStore.reorder(items)
    refresh()
  } catch { ElMessage.error('订阅顺序保存失败') }
}

async function loadIssues() {
  if (!repairSite.value || !repairBook.value) return
  const request = ++issueRequest
  issuesLoading.value = true
  issuesError.value = ''
  try {
    const result = await subscribeApi.issues(repairSite.value, repairBook.value.key)
    if (request === issueRequest) {
      issues.value = result
      selected.value = new Set()
    }
  } catch (cause) {
    if (request === issueRequest) issuesError.value = cause instanceof Error ? cause.message : '异常章节加载失败'
  } finally {
    if (request === issueRequest) issuesLoading.value = false
  }
}

function openRepair(site: DashboardSite, book: SubscriptionBook) {
  repairSite.value = site
  repairBook.value = book
  issueAction.value = 'repair'
  selected.value = new Set()
  issues.value = []
  drawerOpen.value = true
  void loadIssues()
}

function closeRepair() {
  if (drawerOpen.value) return
  issueRequest++
  repairBook.value = undefined
  repairSite.value = undefined
}

function trackRepair(taskId: string) {
  if (disposed) return
  trackedRepairs.add(taskId)
  if (!repairTimer) repairTimer = setTimeout(pollRepairs, 3500)
}

async function pollRepairs() {
  try {
    const queue = await taskApi.get() as { manga: subscribeType[]; running: { manga: runningTaskType | null } }
    const active = new Set(queue.manga.map((task) => task.taskId))
    const running = queue.running.manga
    if (running?.status === 'running' || running?.status === 'paused') active.add(running.task.taskId)
    let completed = false
    for (const id of trackedRepairs) {
      if (active.has(id)) continue
      trackedRepairs.delete(id)
      completed = true
    }
    if (completed) refresh()
  } catch {
    // 暂时无法读取队列时，在下一次轮询中重试。
  } finally {
    repairTimer = trackedRepairs.size ? setTimeout(pollRepairs, 3500) : undefined
  }
}

function toggleIssue(issue: SubscriptionIssue, checked: boolean) {
  const group = new Set([issue.name])
  if (issueAction.value === 'repair') {
    for (const name of group) {
      const related = issues.value.find((item) => item.name === name)?.related ?? []
      for (const sameArchive of related) group.add(sameArchive)
    }
  }
  const next = new Set(selected.value)
  for (const name of group) {
    if (checked) next.add(name)
    else next.delete(name)
  }
  selected.value = next
}

function toggleAll() {
  selected.value = selected.value.size === issues.value.length ? new Set() : new Set(issues.value.map(({ name }) => name))
}

async function clearSelectedIssues() {
  const site = repairSite.value
  const book = repairBook.value
  if (!site || !book || submitting.value) return
  const targets = issues.value.filter(({ name }) => selected.value.has(name))
    .map(({ name, backupId }) => ({ name, backupId }))
  if (!targets.length) return
  submitting.value = true
  issuesError.value = ''
  try {
    try {
      await ElMessageBox.confirm(
        `清除《${book.name}》选中的 ${targets.length} 话异常标记？图片和 ZIP 会保留。`,
        '清除异常标记',
        { type: 'warning', confirmButtonText: '确认清除', cancelButtonText: '取消' },
      )
    } catch { return }
    const { cleared, remaining } = await subscribeApi.clearIssues(site, book.key, targets)
    const clearedNames = new Set(targets.map(({ name }) => name))
    issues.value = issues.value.filter(({ name }) => !clearedNames.has(name))
    selected.value = new Set()
    refresh()
    ElMessage.success(`已清除 ${cleared} 话异常标记`)
    if (remaining) await loadIssues()
  } catch (cause) {
    issuesError.value = cause instanceof Error ? cause.message : '清除标记失败'
  } finally {
    submitting.value = false
  }
}

async function submitRepair() {
  if (!repairSite.value || !repairBook.value || !selected.value.size || submitting.value) return
  submitting.value = true
  issuesError.value = ''
  const title = repairBook.value.name
  const chapterCount = selected.value.size
  try {
    const result = await subscribeApi.repair(repairSite.value, repairBook.value.key, [...selected.value])
    drawerOpen.value = false
    refresh()
    trackRepair(result.taskId)
    const notification = ElNotification({
      title: result.queued ? '补缺已入队' : '补缺已在队列中',
      message: `《${title}》已提交 ${chapterCount} 话。点击查看任务。`,
      type: 'success',
      onClick: () => {
        notification.close()
        void router.push({ name: 'task', query: { taskId: result.taskId } })
      },
    })
  } catch (cause) {
    issuesError.value = cause instanceof Error ? cause.message : '补缺入队失败'
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.subscribe-page { display: flex; flex-direction: column; gap: 16px; }
.toolbar, .toolbar-actions, .site-links, .repair-tools, .repair-footer, .legacy-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.toolbar { justify-content: space-between; gap: 18px; padding: 0 2px 3px; }
.toolbar h1 { font-size: 25px; font-weight: 650; }
.site-links { gap: 0; flex-wrap: wrap; margin-left: -8px; }
.site-links :deep(.el-button) { padding-inline: 8px; margin: 0; }
.toolbar-actions { flex-wrap: wrap; justify-content: flex-end; }
.toolbar-actions :deep(.el-input) { width: min(215px, 100%); }
.toolbar-actions :deep(.el-button + .el-button) { margin-left: 0; }
.legacy { background: var(--bg-card); border-radius: var(--radius-md); border: 1px solid var(--border-light); padding: 12px 16px; }
.legacy summary { cursor: pointer; }
.legacy-row { padding: 8px 0; }
.legacy-row span { flex: 1; }
.repair-body { min-height: 100px; }
.repair-body h3 { overflow-wrap: anywhere; font-weight: 650; font-size: 18px; margin-bottom: 12px; }
.repair-tools { justify-content: space-between; color: var(--text-muted); font-size: 13px; margin: 8px 0; }
.repair-list { list-style: none; padding: 0; margin: 0; }
.repair-list li { padding: 8px 2px 10px; border-top: 1px solid var(--border-light); }
.repair-list :deep(.el-checkbox) { height: auto; min-height: 28px; white-space: normal; }
.repair-list :deep(.el-checkbox__label) { overflow-wrap: anywhere; }
.issue-notes { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 9px; }
.issue-notes, .issue-reason { color: var(--text-muted); font-size: 12px; margin-left: 22px; overflow-wrap: anywhere; }
.issue-reason { margin-top: 4px; }
.repair-error { color: var(--el-color-danger); margin: 8px 0; }
.repair-footer { justify-content: flex-end; }
@media (max-width: 640px) {
  .toolbar { flex-direction: column; align-items: stretch; gap: 7px; }
  .toolbar-actions { justify-content: flex-start; }
  .toolbar-actions :deep(.el-input) { flex: 1; min-width: 115px; }
  .subscribe-page { gap: 12px; }
}
</style>
