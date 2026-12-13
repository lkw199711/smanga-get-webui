import { defineStore } from 'pinia'
import logApi, { type LogCategory } from '@/api/log'

const useLogStore = defineStore('log', {
  state: () => ({
    logs: [] as string[],
    refreshingKey: '',
    requestId: 0,
    category: 'system' as LogCategory,
    /** 可选日志日期列表 */
    dates: [] as string[],
    /** 当前选中的日期，空字符串表示"今天" */
    selectedDate: '',
  }),
  actions: {
    async fetch() {
      const { category, selectedDate } = this
      const key = `${category}:${selectedDate}`
      if (this.refreshingKey === key) return
      this.refreshingKey = key
      const requestId = ++this.requestId
      try {
        const logs = await logApi.get(selectedDate || undefined, category)
        if (this.requestId === requestId) this.logs = logs
      } finally {
        if (this.requestId === requestId) this.refreshingKey = ''
      }
    },
    async fetchDates() {
      const { category } = this
      try {
        const dates = await logApi.getDates(category)
        if (this.category === category) this.dates = dates
      } catch {
        if (this.category === category) this.dates = []
      }
    },
    selectCategory(category: LogCategory) {
      if (this.category !== category) {
        this.category = category
        this.selectedDate = ''
        this.logs = []
        this.dates = []
      }
      return Promise.all([this.fetch(), this.fetchDates()])
    },
    selectDate(date: string) {
      this.selectedDate = date
      return this.fetch()
    },
    async clear() {
      await logApi.clear()
      if (this.category === 'system') this.logs = []
    },
  },
})

export default useLogStore
