import smangaAxios from '@/api'
import type { subscribeType } from '@/type'

export type DashboardSite = 'toomics' | 'omegascans' | 'gentleman'
export type DashboardMode = 'all' | 'subscribed' | 'issues'
export type SubscriptionBook = {
    key: string
    name: string
    language?: string
    coverToken?: string
    remoteCover?: string
    status?: string
    chapterCount?: number
    issueCount: number
    subscription?: subscribeType
    task?: subscribeType
}
export type SubscriptionIssue = {
    name: string
    backupId: string
    blocked: boolean
    reason?: string
    expectedPages?: number
    missingPages?: number
    details: string[]
    archive?: string
    related: string[]
}
export type Dashboard = {
    books: SubscriptionBook[]
    page: number
    pageSize: number
    total: number
    issueBooks: number
    subscriptions: number
}
type Envelope<T> = { code: number; data: T; message?: string }

type SubscribePayload = {
    mangaUrl?: string
    id: number | null
    name: string
    website: string
    moveEndSubscribe?: boolean
}

function assertApiSuccess(data: unknown) {
    if (data && typeof data === 'object' && 'code' in data && Number(data.code) >= 400) {
        const response = data as Record<string, unknown>
        throw new Error(typeof response.message === 'string' ? response.message : 'Request failed')
    }
}

export default {
    async get() {
        const http = await smangaAxios.get('subscribe')
        return http.data
    },
    async add(subscribe: SubscribePayload) {
        const http = await smangaAxios.post('subscribe', subscribe)
        assertApiSuccess(http.data)
        return http
    },
    async delete(data: subscribeType) {
        const http = await smangaAxios.delete('subscribe', { data })
        assertApiSuccess(http.data)
        return http
    },
    async reorder(subscribes: subscribeType[]) {
        const http = await smangaAxios.put('subscribe/reorder', { subscribes })
        assertApiSuccess(http.data)
        return http
    },
    async dashboard(params: { site: DashboardSite; mode: DashboardMode; page: number; keyword: string }) {
        const { data } = await smangaAxios.get<Envelope<Dashboard>>('subscribe/dashboard', { params })
        assertApiSuccess(data)
        return data.data
    },
    async issues(site: DashboardSite, key: string) {
        const { data } = await smangaAxios.get<Envelope<SubscriptionIssue[]>>('subscribe/issues', { params: { site, key } })
        assertApiSuccess(data)
        return data.data
    },
    async clearIssues(site: DashboardSite, key: string, chapters: Pick<SubscriptionIssue, 'name' | 'backupId'>[]) {
        const { data } = await smangaAxios.delete<Envelope<{ cleared: number; remaining: number }>>('subscribe/issues', {
            data: { site, key, chapters },
        })
        assertApiSuccess(data)
        return data.data
    },
    async repair(site: DashboardSite, key: string, chapters: string[]) {
        const { data } = await smangaAxios.post<Envelope<{ taskId: string; queued: boolean }>>('subscribe/repair', { site, key, chapters })
        assertApiSuccess(data)
        return data.data
    }
}
