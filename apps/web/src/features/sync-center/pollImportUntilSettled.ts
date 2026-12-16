import { fetchImportRun } from '../../api/imports'

const POLL_INTERVAL_MS = 1500

/** 轮询直到导入 run 离开 running。 */
export async function pollImportUntilSettled(runId: string): Promise<Awaited<ReturnType<typeof fetchImportRun>>> {
    const run = await fetchImportRun(runId)

    if (run.status === 'running') {
        await new Promise<void>((resolve) => {
            window.setTimeout(() => resolve(), POLL_INTERVAL_MS)
        })
        return pollImportUntilSettled(runId)
    }

    return run
}