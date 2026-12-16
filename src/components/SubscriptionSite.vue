<template>
  <section :id="site" class="site" :aria-labelledby="`${site}-title`" :aria-busy="loading">
    <div class="site-header">
      <div class="title-group">
        <h2 :id="`${site}-title`">{{ title }}</h2>
        <span v-if="result" class="site-count">{{ result.subscriptions }} 部订阅</span>
        <el-tag v-if="result?.issueBooks" type="warning" effect="light" size="small">
          {{ result.issueBooks }} 部有异常
        </el-tag>
      </div>
      <el-radio-group v-model="mode" size="small" :aria-label="`${title}筛选`">
        <el-radio-button value="all">全部</el-radio-button>
        <el-radio-button value="subscribed">手动订阅</el-radio-button>
        <el-radio-button value="issues">有异常</el-radio-button>
      </el-radio-group>
    </div>

    <div v-loading="loading" class="site-body">
      <div v-if="error" class="site-error">
        <span>{{ error }}</span>
        <el-button link type="primary" @click="load">重试</el-button>
      </div>
      <div v-else-if="result?.books.length" class="books">
        <article v-for="book in result.books" :key="book.key" class="book" :class="{ 'has-issues': book.issueCount }">
          <div class="cover">
            <img v-if="coverUrl(book)" :src="coverUrl(book)" alt="" loading="lazy" @error="nextCover(book)" />
            <el-icon v-else aria-hidden="true"><Picture /></el-icon>
          </div>
          <div class="book-body">
            <h3 :title="book.name">{{ book.name }}</h3>
            <p class="metadata">
              <span v-if="book.language">{{ languages[book.language] || book.language }}</span>
              <span v-if="book.chapterCount !== undefined">共 {{ book.chapterCount }} 话</span>
              <span v-if="book.subscription && mode !== 'subscribed'">已订阅</span>
            </p>
            <span v-if="book.issueCount" class="issue-count">
              <el-icon aria-hidden="true"><WarningFilled /></el-icon>
              {{ book.issueCount }} 话异常
            </span>
            <div class="book-actions">
              <el-button v-if="book.issueCount" type="primary" size="small" @click="emit('repair', book)">补缺</el-button>
              <el-button v-if="book.task" size="small" :loading="busyKey === book.key" @click="emit('download', book)">下载</el-button>
              <el-dropdown v-if="book.subscription" trigger="click" @command="emit('subscription-action', book, $event)">
                <el-button text size="small" :aria-label="`${book.name}订阅操作`"><el-icon><MoreFilled /></el-icon></el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item v-if="mode === 'subscribed' && !keyword" command="up">上移</el-dropdown-item>
                    <el-dropdown-item v-if="mode === 'subscribed' && !keyword" command="down">下移</el-dropdown-item>
                    <el-dropdown-item command="remove">取消订阅</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </div>
        </article>
      </div>
      <el-empty v-else-if="!loading" :image-size="54" :description="emptyLabel" />
    </div>

    <el-pagination
      v-if="result && result.total > result.pageSize"
      v-model:current-page="page"
      :page-size="result.pageSize"
      :total="result.total"
      :pager-count="5"
      layout="prev, pager, next"
      size="small"
      class="pagination"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { MoreFilled, Picture, WarningFilled } from '@element-plus/icons-vue'
import { getMangaCoverUrl } from '@/api/manga'
import subscribeApi, { type Dashboard, type DashboardMode, type DashboardSite, type SubscriptionBook } from '@/api/subscribe'

const props = defineProps<{
  site: DashboardSite
  title: string
  keyword: string
  revision: number
  busyKey: string
}>()
const emit = defineEmits<{
  repair: [book: SubscriptionBook]
  download: [book: SubscriptionBook]
  'subscription-action': [book: SubscriptionBook, action: 'up' | 'down' | 'remove']
}>()
const languages: Record<string, string> = { tc: '繁体', sc: '简体', en: '英语' }
const mode = ref<DashboardMode>(props.site === 'gentleman' ? 'subscribed' : 'all')
const page = ref(1)
const result = ref<Dashboard>()
const error = ref('')
const loading = ref(false)
const failedCovers = ref<Record<string, string>>({})
let latestRequest = 0

const emptyLabel = computed(() => props.keyword ? '未找到符合条件的漫画' : {
  all: '暂无漫画',
  subscribed: '暂无手动订阅',
  issues: '暂无异常记录',
}[mode.value])

function coverUrl(book: SubscriptionBook) {
  const initial = getMangaCoverUrl(book)
  if (!failedCovers.value[book.key]) return initial
  const fallback = book.remoteCover && book.remoteCover !== initial ? book.remoteCover : ''
  return failedCovers.value[book.key] === fallback ? '' : fallback
}

function nextCover(book: SubscriptionBook) {
  failedCovers.value[book.key] = coverUrl(book)
}

async function load() {
  const request = ++latestRequest
  loading.value = true
  error.value = ''
  try {
    const data = await subscribeApi.dashboard({
      site: props.site, mode: mode.value, page: page.value, keyword: props.keyword,
    })
    if (request !== latestRequest) return
    result.value = data
    if (page.value !== data.page) page.value = data.page
  } catch (cause) {
    if (request === latestRequest) error.value = cause instanceof Error ? cause.message : '漫画列表加载失败'
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

watch([mode, () => props.keyword], () => { page.value = 1 }, { flush: 'sync' })
watch([mode, page, () => props.keyword, () => props.revision], load, { immediate: true })
</script>

<style scoped>
.site {
  background: var(--bg-card);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-md);
  padding: 20px;
  scroll-margin-top: 16px;
}
.site-header, .title-group, .book-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.site-header { justify-content: space-between; gap: 12px; margin-bottom: 15px; }
.site-header h2 { font-size: 19px; font-weight: 650; margin-right: 4px; }
.site-count, .metadata { color: var(--text-muted); font-size: 12px; }
.site-body { min-height: 105px; }
.books { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(275px, 100%), 1fr)); gap: 10px; }
.book {
  display: grid;
  grid-template-columns: 74px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-sm);
  padding: 9px;
  min-height: 116px;
}
.book.has-issues { border-color: var(--el-color-warning-light-5); }
.cover {
  display: grid;
  place-items: center;
  overflow: hidden;
  aspect-ratio: 3 / 4;
  border-radius: 4px;
  background: var(--bg-page);
  color: var(--text-muted);
  font-size: 24px;
}
.cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
.book h3 {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: 14px;
  font-weight: 650;
  line-height: 1.45;
}
.metadata { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 3px; }
.metadata:empty { display: none; }
.issue-count { display: inline-flex; align-items: center; gap: 4px; color: var(--el-color-warning-dark-2); font-size: 12px; margin-top: 4px; }
.book-actions { margin-top: 7px; gap: 6px; }
.book-actions :deep(.el-button + .el-button) { margin-left: 0; }
.pagination { justify-content: flex-end; margin-top: 13px; }
.site-error { display: flex; align-items: center; gap: 12px; color: var(--el-color-danger); padding: 12px 0; }
@media (max-width: 600px) {
  .site { padding: 13px; }
  .site-header { align-items: flex-start; }
  .site-header h2 { font-size: 17px; }
}
</style>
