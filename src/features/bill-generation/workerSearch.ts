import type { recommendBills } from './candidateSearch'
import type { Inventory } from '../stock-upload/inventoryStore'

export function workerSearch({ version, master, approvedBill }: Inventory, target: number, budget: number) {
  return new Promise<ReturnType<typeof recommendBills>>((resolve, reject) => {
    const requestId = crypto.randomUUID()
    const worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' })
    const fail = () => {
      clearTimeout(timer)
      worker.terminate()
      reject(new Error('Search unavailable. Retry with a fresh preview.'))
    }
    const timer = setTimeout(fail, 30_000)
    worker.onerror = worker.onmessageerror = fail
    worker.onmessage = ({ data }) => {
      if (data?.requestId !== requestId || data.version !== version || !Array.isArray(data.result?.recommendations)) return fail()
      clearTimeout(timer)
      worker.terminate()
      resolve(data.result)
    }
    try { worker.postMessage({ requestId, version, master, approvedBill, target, budget }) }
    catch { fail() }
  })
}
