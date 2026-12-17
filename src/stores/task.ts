import { defineStore } from 'pinia'
import taskApi, { type TaskTriggerType } from '@/api/task'
import type { subscribeType, TaskQueueKey, TaskSnapshot } from '@/type/index'

type taskPayload = subscribeType & {
    mangaUrl?: string
}

const useTaskstore = defineStore('task', {
    state: () => ({
        snapshot: null as TaskSnapshot | null,
        requestId: 0,
    }),
    actions: {
        async get() {
            const id = ++this.requestId
            const snapshot = await taskApi.get()
            if (id === this.requestId) this.snapshot = snapshot
        },
        async delete(task: subscribeType) {
            await taskApi.delete(task);
            this.get();
        },
        async clear(queue?: TaskQueueKey) {
            await taskApi.clear(queue)
            await this.get()
        },
        async add(task: taskPayload) {
            await taskApi.add(task)
            await this.get()
        },
        async importTasks(tasks: unknown[]) {
            const result = await taskApi.importTasks(tasks)
            await this.get()
            return result
        },
        async trigger(type: TaskTriggerType) {
            await taskApi.trigger(type)
            await this.get()
        },
        async reorder(queue: TaskQueueKey, tasks: subscribeType[]) {
            await taskApi.reorder(queue, tasks)
            await this.get()
        }
    }
})

export default useTaskstore
