import { expect, it } from 'vitest'
import { referencePrice, roundedReference } from '../../domain/pricing'
import { reviewImport } from '../stock-upload/inventoryFlow'
import { MemoryInventory } from '../stock-upload/inventoryStore'
import { recommendBills } from './candidateSearch'
import { sellingChanges } from './sellingSuggestion'
import { billTotals } from './billMath'

function item(id: number, price: number, quantity: number) {
  return { id: String(id), productName: String(id), normalizedName: String(id),
    quantity, referencePricePaise: price, lastApprovedBill: null }
}
it('applies decimal thresholds before the final units rule', () => {
  expect([12740,12741,12769,12770,12850,12950,9999,57834,69006,80178].map(n => roundedReference(BigInt(n))))
    .toEqual([12700,12750,12750,13000,13000,13000,10000,58000,69000,80200])
  expect(roundedReference(40n)).toBeNaN()
  expect(roundedReference(BigInt(Number.MAX_SAFE_INTEGER))).toBeNaN()
})
it('preserves pre-rounding metadata and separates old and new stock', async () => {
  const pricing = { cpPaise: 7500, extraCostPercent: '6', profitPercent: '24' }
  const old = { ...item(1, referencePrice(pricing), 2), pricing }
  const db = new MemoryInventory({ master: [old], version: 1, approvedBill: 0, history: [] })
  const csv = 'productName,quantity,cp,extraCostPercent,profitPercent\n1,3,75,6,24'
  const plan = await reviewImport(db, new TextEncoder().encode(csv).buffer)
  expect((await db.read()).master).toEqual([old])
  await plan.apply()
  expect((await db.read()).master.map(x => x.referencePricePaise)).toEqual([9858,10000])
})
it('keeps repeated-unit exact results visible on a capped search', () => {
  const a = Array.from({length:24}, (_,i) => item(i, i ? 10100+i : 10000, i ? 11 : 20))
  const b = Array.from({length:15}, (_,i) => item(i, 9900+i, 99))
  for (const [stock, t, q] of [[a,1030,10],[b,10000,98]] as const) {
    const result = recommendBills(stock,t,0)
    expect(result.status).toBe('limited')
    expect(result.candidates.some(x => x.lines.length === 1 && x.lines[0].quantity === q)).toBe(true)
    expect(result.visited).toBeLessThanOrEqual(100000)
    expect(result.passes.every(x => x.pass.startsWith('regular'))).toBe(true)
  }
})
it('solves both signs over the whole tax interval and guards the price floor', () => {
  const lines = [2,4,6].map((n,i) => item(i,10000,n))
  for (const t of [1235,1237]) {
    const changes = sellingChanges(lines,t)!
    expect(changes.every(x => Math.abs(x)<=50)).toBe(true)
    const sum = lines.reduce((s,l,i) => s+l.quantity*(10000+changes[i]),0)
    expect(billTotals(BigInt(sum)).finalPaise).toBe(BigInt(t)*100n)
  }
  expect(sellingChanges([item(1,1,150)],1)).toBeUndefined()
  expect(sellingChanges([item(1,10000,2)],207)).toBeDefined()
})
it('offers a consent-only basket above the exact-search ceiling', () => {
  const result = recommendBills([item(0,7700,74),item(1,11000,81)],271,0)
  expect(result.candidates).toHaveLength(0)
  expect(result.suggestion?.adjusted).toBe(true)
})
