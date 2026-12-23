export type subscribeType = {
    website: string
    id: number | string
    taskId?: string
    name: string
    chapterCount?: number
    langTag?: string
    series_slug?: string
    adult?: boolean
    url?: string
    moveEndSubscribe?: boolean
    repairOnly?: boolean
    gentlemanMetadata?: { directory?: string; title?: string }
}

export type taskProgressType = {
    percent: number
    stage: string
    message: string
    current?: number
    total?: number
    subCurrent?: number
    subTotal?: number
    updatedAt: string
}

export type runningTaskType = {
    status: 'running' | 'success' | 'failed' | 'paused'
    task: subscribeType
    progress: taskProgressType
    startedAt: string
    updatedAt: string
    error?: string
}

export type TaskQueueKey = 'manga' | 'bilibili' | 'toomics' | 'omegascans' | 'gentleman'

export type TaskQueue = {
    key: TaskQueueKey
    waiting: subscribeType[]
    current: runningTaskType | null
    stopped: boolean
    authenticating: boolean
}

export type TaskSnapshot = {
    mode: 'serial' | 'parallel' | 'draining'
    queues: TaskQueue[]
    occupied: number
    limit: number
    waiting: number
    paused: number
    completionAction: 'exit' | 'shutdown' | null
}
