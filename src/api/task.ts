import smangaAxios from '@/api'
import type { subscribeType, TaskQueueKey, TaskSnapshot } from '@/type'

type TaskPayload = subscribeType & {
    mangaUrl?: string
}

export type ImageAuditTaskType = 'toomics-image-audit' | 'omegascans-image-audit' | 'gentleman-image-audit'
export type ChapterRepairDownloadTaskType =
  | 'toomics-repair-download'
  | 'omegascans-repair-download'
  | 'gentleman-repair-download'
export type TaskTriggerType =
  | 'toomics'
  | 'toptoon'
  | 'omegascans'
  | 'gentleman'
  | ChapterRepairDownloadTaskType
  | ImageAuditTaskType

export type TaskImportResult = {
    code: number
    message: string
    imported: number
}

function assertApiSuccess(data: unknown) {
    if (data && typeof data === 'object' && 'code' in data && Number(data.code) >= 400) {
        const response = data as Record<string, unknown>
        throw new Error(typeof response.message === 'string' ? response.message : 'Request failed')
    }
}

const taskApi = {
    async get(): Promise<TaskSnapshot> {
        const http = await smangaAxios.get<TaskSnapshot>('task')
        return http.data
    },
    async add(task: TaskPayload) {
        const http = await smangaAxios.post('task', task)
        assertApiSuccess(http.data)
        return http.data
    },
    async addGentlemanMetadata(task: { name?: string; mangaUrl?: string; directory?: string }) {
        const http = await smangaAxios.post('task/gentleman-metadata', task)
        assertApiSuccess(http.data)
        return http.data
    },
    async importTasks(tasks: unknown[]): Promise<TaskImportResult> {
        const http = await smangaAxios.post('task/import', { tasks })
        assertApiSuccess(http.data)
        return http.data
    },
    async delete(data: subscribeType) {
        return await smangaAxios.delete(`task`, { data: data })
    },
    async clear(queue?: TaskQueueKey) {
        const http = await smangaAxios.delete('task/clear', { params: { queue } })
        assertApiSuccess(http.data)
        return http.data
    },
    async reorder(queue: TaskQueueKey, tasks: subscribeType[]) {
        const http = await smangaAxios.put('task/reorder', { queue, tasks })
        assertApiSuccess(http.data)
        return http
    },
    async trigger(type: TaskTriggerType) {
        const http = await smangaAxios.post('task/trigger', { type })
        assertApiSuccess(http.data)
        return http.data
    },
}

export default taskApi;
