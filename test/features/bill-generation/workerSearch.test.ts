// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { emptyInventory, reviewImport } from '../../../src/application/inventory'
import { MemoryInventory } from '../../../src/infrastructure/memory/MemoryInventory'
import { reviewBills } from '../../../src/application/billing'
import { recommendBills } from '../../../src/domain/billing'
import { workerSearch } from '../../../src/infrastructure/worker/workerSearch'

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it.each(['error', 'decode', 'request', 'version', 'malformed', 'timeout'])('terminates on %s', async mode => {
  vi.useFakeTimers()
  const terminate = vi.fn()
  vi.stubGlobal('Worker', class {
    terminate = terminate
    onerror!: () => void
    onmessageerror!: () => void
    onmessage!: (event: unknown) => void
    postMessage({ requestId }: { requestId: string }) {
      if (mode === 'error') this.onerror()
      else if (mode === 'decode') this.onmessageerror()
      else if (mode !== 'timeout') this.onmessage({ data: {
        requestId: mode === 'request' ? 'wrong' : requestId,
        version: mode === 'version' ? 1 : 0, result: mode !== 'malformed' ? { recommendations: [] } : {},
      } })
    }
  })
  const task = workerSearch(emptyInventory, 103, 100)
  vi.advanceTimersByTime(30000)
  await expect(task).rejects.toThrow(/Search unavailable/)
  expect(terminate).toHaveBeenCalledOnce()
})

it('rejects an exact option returned after a stock change', async () => {
  const store = new MemoryInventory()
  const upload = async (n: number) => (await reviewImport(store, new TextEncoder().encode(
    'productName,quantity,cp,extraCostPercent,profitPercent\nTea,' + n + ',100,0,0').buffer)).apply()
  await upload(12)
  await expect(reviewBills(store, 103, 100, async before => {
    await upload(13)
    return recommendBills(before.master, 103, before.approvedBill)
  })).rejects.toThrow(/changed/)
  expect((await store.read()).approvedBill).toBe(0)
})
