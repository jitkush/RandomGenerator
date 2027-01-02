// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { resolveBill, reviewBills, reviewManual } from '../../../src/application/billing'
import { reviewImport, reviewRestore, week, type Inventory } from '../../../src/application/inventory'
import { MemoryInventory } from '../../../src/infrastructure/memory/MemoryInventory'

const csv = (row = 'Tea,2,100,0,0\nMilk,1,4,0,0') =>
  new TextEncoder().encode('productName,quantity,cp,extraCostPercent,profitPercent\n' + row).buffer
const initial: Inventory = {
  version: 3, approvedBill: 8, history: [],
  master: [
    { id: 'T', productName: 'Tea', normalizedName: 'tea', referencePricePaise: 10000,
      pricing: { cpPaise: 10000, extraCostPercent: '0', profitPercent: '0' },
      quantity: 16, lastApprovedBill: 8 },
    { id: 'R', productName: 'Rice', normalizedName: 'rice', referencePricePaise: 700,
      pricing: { cpPaise: 700, extraCostPercent: '0', profitPercent: '0' },
      quantity: 1, lastApprovedBill: 4 },
  ],
}

it('preserves an empty first backup, skipped diagnostics and the file marker after undo', async () => {
  const store = new MemoryInventory()
  for (const bad of ['Tea,-2,10,0,0', '"Tea,2,10,0,0', 'Tea,,10,0,0']) {
    await expect(reviewImport(store, csv(bad))).rejects.toThrow()
  }
  const bytes = csv('Tea,1,10,0,0\nMilk,,1,0,0')
  const upload = await reviewImport(store, bytes)
  expect(upload.preview.issues).toMatchObject([{ row: 3, kind: 'incomplete' }])
  expect((await store.read()).version).toBe(0)
  const event = await upload.apply()
  if (event.kind !== 'upload') throw new Error('Expected upload')
  expect(event.backupKey).toMatch(/^inventoryBackups\/master_bkp_\d+_/)
  expect(JSON.parse((await store.backup(event.backupKey))!)).toEqual({ version: 0, approvedBill: 0, master: [] })
  const restore = await reviewRestore(store)
  expect(restore.master).toEqual([])
  await restore.confirm()
  expect(await store.read()).toMatchObject({ version: 2, master: [], history: [event, { kind: 'restore' }] })
  await expect(reviewRestore(store)).rejects.toThrow()
  await expect(reviewImport(store, bytes)).rejects.toThrow(/already applied/)
})

it('protects untouched rows, IDs and prior bills. A bill preview does not block restore', async () => {
  const store = new MemoryInventory(initial)
  const bytes = csv()
  const review = await reviewImport(store, bytes)
  new Uint8Array(bytes).fill(0)
  expect(await store.read()).toEqual(initial)
  const event = await review.apply()
  if (event.kind !== 'upload') throw new Error('Expected upload')
  const copy = await store.backup(event.backupKey)
  expect(JSON.parse(copy!).master).toEqual(initial.master)
  await expect(store.saveOnce(event.backupKey, 'wrong')).rejects.toThrow()
  const current = await store.read()
  expect(current.master.map(row => row.quantity)).toEqual([18, 1, 1])
  const option = (await reviewBills(store, 103)).options[0]
  const restore = await reviewRestore(store)
  expect(await store.read()).toEqual(current)
  const receipt = await restore.confirm()
  expect(await store.read()).toEqual({ ...initial, version: 5, history: [event, receipt] })
  expect(await store.backup(event.backupKey)).toBe(copy)
  expect(await review.apply()).toEqual(event)
  expect(await restore.confirm()).toEqual(receipt)
  await expect(option.approve()).rejects.toThrow()
  expect((await store.read()).version).toBe(5)
})

it.each(['missing', 'corrupt', 'failed', 'incomplete'])('blocks %s backup and keeps previous rollback', async failure => {
  const store = new MemoryInventory(initial)
  await (await reviewImport(store, csv())).apply()
  const before = await store.read()
  const second = await reviewImport(store, csv('Rice,1,7,0,0'))
  if (failure === 'failed') vi.spyOn(store, 'saveOnce').mockRejectedValueOnce(new Error('quota'))
  else vi.spyOn(store, 'backup').mockResolvedValueOnce(failure === 'missing' ? undefined :
    failure === 'corrupt' ? 'invalid' : JSON.stringify({ ...initial, master: [initial.master[0]] }))
  await expect(second.apply()).rejects.toThrow(/Backup failed/)
  expect(await store.read()).toEqual(before)
  expect((await reviewRestore(store)).master).toEqual(initial.master)
  await second.apply()
  expect((await store.read()).version).toBe(5)
})

it('rejects oversized inventory before writing', async () => {
  const name = 'x'.repeat(750 * 1024)
  const store = new MemoryInventory({ ...initial, master: [
    { ...initial.master[0], productName: name, normalizedName: name },
  ] })
  await expect(reviewImport(store, csv())).rejects.toThrow(/750 KiB/)
  expect((await store.read()).version).toBe(3)
})

it('only one competing import or restore succeeds', async () => {
  const store = new MemoryInventory(initial)
  const first = await reviewImport(store, csv())
  const second = await reviewImport(store, csv('Rice,1,7,0,0'))
  const outcomes = await Promise.allSettled([first.apply(), second.apply()])
  expect(outcomes.filter(o => o.status === 'fulfilled')).toHaveLength(1)
  const a = await reviewRestore(store)
  const b = await reviewRestore(store)
  await a.confirm()
  await expect(b.confirm()).rejects.toThrow()
  expect((await store.read()).history).toHaveLength(2)
})

it.each(['bill', 'version', 'content'])('blocks later %s before review and in confirmation', async change => {
  const store = new MemoryInventory(initial)
  await (await reviewImport(store, csv())).apply()
  const restore = await reviewRestore(store)
  await store.transact(null, current => ({
    receipt: current.history[0],
    next: { ...current, approvedBill: change === 'bill' ? 9 : 8,
      version: change === 'version' ? 5 : 4,
      master: change === 'content' ? initial.master : current.master },
  }))
  const after = await store.read()
  await expect(reviewRestore(store)).rejects.toThrow(/changed/)
  await expect(restore.confirm()).rejects.toThrow(/changed/)
  expect(await store.read()).toEqual(after)
})

it('a second upload invalidates an open restore and becomes the only possible rollback', async () => {
  const store = new MemoryInventory(initial)
  await (await reviewImport(store, csv())).apply()
  const first = await reviewRestore(store)
  const before = await store.read()
  await (await reviewImport(store, csv('Rice,2,7,0,0'))).apply()
  await expect(first.confirm()).rejects.toThrow()
  await (await reviewRestore(store)).confirm()
  expect((await store.read()).master).toEqual(before.master)
  await expect(reviewRestore(store)).rejects.toThrow()
})

it('lost responses allow safe upload, restore and bill retries', async () => {
  const store = new MemoryInventory(initial)
  const commit = store.transact.bind(store)
  const lost = () => vi.spyOn(store, 'transact').mockImplementationOnce(async (...args) => {
    await commit(...args)
    throw new Error('Lost response')
  })
  const upload = await reviewImport(store, csv())
  lost()
  await expect(upload.apply()).rejects.toThrow('Lost response')
  expect((await upload.apply()).to).toBe(4)
  const restore = await reviewRestore(store)
  lost()
  await expect(restore.confirm()).rejects.toThrow('Lost response')
  expect((await restore.confirm()).to).toBe(5)
  const option = (await reviewBills(store, 103)).options[0]
  lost()
  await expect(option.approve()).rejects.toThrow('Lost response')
  expect(await resolveBill(store, option.id)).toBe(9)
  expect((await option.approve()).approvedBill).toBe(9)
  expect((await store.read()).history).toHaveLength(3)
})

it('saved bill blocks undo even after expiry. No gap on failure or concurrent stale approval', async () => {
  let now = 1
  const store = new MemoryInventory(initial, () => now)
  await (await reviewImport(store, csv())).apply()
  const restore = await reviewRestore(store)
  const [a, b] = await Promise.all([reviewBills(store, 103), reviewBills(store, 103)])
  const option = a.options[0]
  vi.spyOn(store, 'transact').mockRejectedValueOnce(new Error('offline'))
  await expect(option.approve()).rejects.toThrow('offline')
  expect((await store.read()).approvedBill).toBe(8)
  expect(await store.recent()).toHaveLength(0)
  const results = await Promise.allSettled([option.approve(), b.options[0].approve()])
  expect(results.map(r => r.status)).toEqual(['fulfilled', 'rejected'])
  await expect(restore.confirm()).rejects.toThrow()
  now = week
  expect(await store.recent()).toHaveLength(1)
  expect(await store.prune()).toBe(0)
  now++
  expect(await store.recent()).toHaveLength(0)
  expect(await store.prune()).toBe(1)
  expect(await store.prune()).toBe(0)
  expect((await option.approve()).approvedBill).toBe(9)
  await expect(reviewRestore(store)).rejects.toThrow(/saved bill/)
  const state = await store.read()
  expect(state.master[0]).toMatchObject({ quantity: 17, lastApprovedBill: 9 })
  expect(JSON.stringify(state.history)).not.toContain('Tea')
  expect((await (await reviewBills(store, 103)).options[0].approve()).approvedBill).toBe(10)
})

it('manual approval preserves the agreed unit price and stock reference separately', async () => {
  const store = new MemoryInventory()
  await (await reviewImport(store, csv('Tea,2,99.50,0,0'))).apply()
  const basket = (await store.read()).master
  const change = { id: basket[0].id, customerAgreed: true, unitDeltaPaise: 50 }
  await expect(reviewManual(store, 205, basket, [change])).rejects.toThrow(/mismatch/)
  const option = await reviewManual(store, 206, basket, [change])
  change.unitDeltaPaise = 100
  expect((await option.approve()).approvedBill).toBe(1)
  expect(await store.recent()).toMatchObject([{ content: { lines: [{ salePricePaise: 10000 }] } }])
  expect((await store.read()).master[0]).toMatchObject({ quantity: 0, referencePricePaise: 9950 })
})

it('keeps the pricing result identical in persisted stock and the bill engine', async () => {
  const store = new MemoryInventory()
  await (await reviewImport(store, csv('Tea,12,100,6,24'))).apply()
  const item = (await store.read()).master[0]
  expect(item).toMatchObject({
    referencePricePaise: 13100,
    pricing: { cpPaise: 10000, extraCostPercent: '6', profitPercent: '24' },
  })
  const bill = (await reviewBills(store, 135)).options[0].bill
  expect(bill.lines).toMatchObject([{
    id: item.id, productName: item.productName, referencePricePaise: item.referencePricePaise,
    quantity: 1, lineTotalPaise: 13100n,
  }])
  expect(bill.subtotalPaise).toBe(13100n)
  expect(bill.finalPaise).toBe(13500n)
})

it('prunes at most fifty contents without resetting the sequence', async () => {
  let time = 0
  const store = new MemoryInventory(undefined, () => time)
  await (await reviewImport(store, csv('Tea,70,100,0,0'))).apply()
  for (let i = 0; i < 51; i++) await (await reviewBills(store, 103)).options[0].approve()
  time += week
  expect(await store.prune()).toBe(50)
  expect(await store.prune()).toBe(1)
  expect((await store.read()).approvedBill).toBe(51)
})

it('rejects damaged backups during restore review or a transaction race', async () => {
  const store = new MemoryInventory(initial)
  await (await reviewImport(store, csv())).apply()
  const before = await store.read()
  vi.spyOn(store, 'backup').mockResolvedValueOnce('damaged')
  await expect(reviewRestore(store)).rejects.toThrow(/verify/)
  const restore = await reviewRestore(store)
  const commit = store.transact.bind(store)
  vi.spyOn(store, 'transact').mockImplementationOnce((key, decide) =>
    commit(key, state => decide(state, 'changed during review')))
  await expect(restore.confirm()).rejects.toThrow(/verify/)
  expect(await store.read()).toEqual(before)
})

it('rejects a stale master after backup but before publication', async () => {
  const store = new MemoryInventory(initial)
  const request = await reviewImport(store, csv())
  const save = store.saveOnce.bind(store)
  vi.spyOn(store, 'saveOnce').mockImplementationOnce(async (key, payload) => {
    await save(key, payload)
    await (await reviewBills(store, 103)).options[0].approve()
  })
  await expect(request.apply()).rejects.toThrow(/changed/)
  expect(await store.read()).toMatchObject({ version: 4, approvedBill: 9, history: [{ kind: 'bill' }] })
  await expect(reviewImport(store, csv())).resolves.toBeDefined()
})
