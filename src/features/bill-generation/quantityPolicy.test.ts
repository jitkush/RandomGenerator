import { referencePrice } from '../../domain/pricing'
import { expect, it } from 'vitest'
import { MemoryInventory } from '../stock-upload/inventoryStore'
import { reviewImport, reviewRestore } from '../stock-upload/inventoryFlow'
import { reviewBills, reviewManual } from './billFlow'
import { recommendBills } from './candidateSearch'
import { subtotalGuide } from './billMath'
import { parseInventoryCsv } from '../stock-upload/inventory'

const csv = `productName,quantity,cp,extraCostPercent,profitPercent
Mini Pearl Studs,2,100.00,6,24
Small Hook Earrings,1,85.00,6,24
Floral Stud Earrings,4,115.00,6,24
Delicate Chain,7,145.00,6,24
Tiny AD Hoops,5,125.00,6,24
Enamel Flower Pendant,10,185.00,6,24
Small Silver Tone Ring,3,95.00,6,24
Glass Bead Bracelet,8,155.00,6,24
Mini Gold Tone Hoops,9,75.00,6,24
AD Necklace,34,300.00,6,24
Kundan Pendant Set,44,350.00,6,24
Long Pearl Necklace,29,405.00,6,24
Metalwork Bangle Set,36,440.00,6,24
Designer Jewellery Set,50,525.00,6,24
Festive Necklace Set,45,610.00,6,24`
const sample = parseInventoryCsv(csv).rows.map((row, i) => ({ ...row, id: String(i), lastApprovedBill: null,
    pricing: { ...row.pricing!, rounding: undefined },
    referencePricePaise: referencePrice({ ...row.pricing!, rounding: undefined }) }))
const item = (id: string, quantity: number, referencePricePaise: number) => ({
  id, normalizedName: id, productName: id, quantity, referencePricePaise, lastApprovedBill: null,
})

it('uses the first successful stage even with fewer than five candidates', () => {
  const stock = [item('a', 99, 5000), item('b', 11, 10000), item('c', 3, 10000)]
  const first = recommendBills(stock, 103, 0)
  expect(first.candidates).toHaveLength(1)
  expect(first.recommendations[0].lines[0].id).toBe('b')
  const repeat = recommendBills([stock[0], stock[2]], 103, 0)
  expect(repeat.passes.at(-1)?.pass).toBe('regular')
  expect(repeat.candidates[0].lines[0].quantity).toBe(2)
})

it('keeps two scarce units ahead of three and never relaxes after a budget cutoff', () => {
  const stock = [item('a', 8, 2000), item('b', 2, 3000)]
  const restricted = recommendBills(stock, 62, 0)
  expect(restricted.passes.at(-1)?.pass).toBe('fallback')
  expect(restricted.candidates[0].lines).toMatchObject([{ id: 'b', quantity: 2 }])
  const more = recommendBills(stock, 93, 0)
  expect(more.passes.at(-1)?.pass).toBe('relaxed')
  expect(more.passes.slice(0, -1).every(p => p.status === 'exhausted')).toBe(true)
  for (let budget = 0; budget < more.visited; budget++) {
    const limited = recommendBills(stock, 93, 0, budget)
    expect(limited.visited).toBeLessThanOrEqual(budget)
    expect(limited.passes.slice(0, -1).every(p => p.status === 'exhausted')).toBe(true)
    expect(limited.status).toBe('limited')
  }
})

it('prefers two distinct products to repeating Pearl Studs without changing GST', () => {
  const result = recommendBills(sample, 271, 0)
  expect(result.passes.at(-1)?.pass).toBe('fallback-single')
  expect(result.recommendations.map(c => c.lines.map(l => l.id))).toEqual([['8','4'], ['2','1']])
  expect(result.recommendations[0].subtotalPaise - subtotalGuide(27100n)).toBe(-23n)
  for (const [target, id] of [[135, 0], [115, 1]]) {
    expect(recommendBills(sample, target, 0).recommendations[0].lines[0].id).toBe(String(id))
  }
})

it('saves 2/2 plus 1/1 manually and preserves counter, retry and rollback protections', async () => {
  const store = new MemoryInventory()
  const upload = await reviewImport(store, new TextEncoder().encode(csv).buffer)
  await upload.apply()
  const rows = (await store.read()).master.slice(0, 2)
  const undo = await reviewRestore(store)
  const bill = await reviewManual(store, 386, rows, [])
  const stale = await reviewManual(store, 386, rows, [])
  expect(bill.bill.finalPaise).toBe(38600n)
  await expect(reviewManual(store, 385, rows, [])).rejects.toThrow(/mismatch/)
  await bill.approve()
  expect((await bill.approve()).approvedBill).toBe(1)
  expect((await store.read()).master.slice(0,2).map(r => r.quantity)).toEqual([0,0])
  expect(await store.recent()).toHaveLength(1)
  await expect(stale.approve()).rejects.toThrow()
  await expect(undo.confirm()).rejects.toThrow()
})

it('rejects an exact but lower-priority injected worker choice at automatic save', async () => {
  const store = new MemoryInventory()
  await (await reviewImport(store, new TextEncoder().encode('productName,quantity,referencePrice\nA,11,100\nB,2,100').buffer)).apply()
  const options = await reviewBills(store, 103, 100000, async state =>
    recommendBills(state.master.slice(1), 103, 0))
  await expect(options.options[0].approve()).rejects.toThrow(/priority/)
  expect((await store.read()).approvedBill).toBe(0)
})
