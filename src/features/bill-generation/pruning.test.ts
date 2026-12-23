import { referencePrice } from '../../domain/pricing'
import { expect, it } from 'vitest'
import { findCandidates, recommendBills } from './candidateSearch'
import { parseInventoryCsv } from '../stock-upload/inventory'

const item = (id: string, referencePricePaise: number, quantity = 11) => ({
  id, productName: id, normalizedName: id, quantity, referencePricePaise, lastApprovedBill: null,
})

it('skips unaffordable suffixes before charging the budget, preserving a later cheap match', () => {
  const stock = [item('a', 8300), item('b', 5000)]
  expect(recommendBills(stock, 51, 0, 0)).toMatchObject({ visited: 0, status: 'exhausted', candidates: [] })
  expect(recommendBills(stock, 52, 0).recommendations[0].lines[0].id).toBe('b')
  expect(recommendBills([stock[0]], 85, 0).visited).toBe(0)
  expect(recommendBills([stock[0]], 86, 0).recommendations[0].finalPaise).toBe(8600n)
})

it('accepts a match before pruning and allows exact equality at the end of the suffix', () => {
  const stock = [item('a', 10046, 12), item('b', 1)]
  const result = recommendBills(stock, 103, 0)
  expect(result.candidates.slice(0, 2).map(c => c.subtotalPaise)).toEqual([10046n, 10047n])
  expect(findCandidates([item('c', 10047, 1)], 103).candidates[0].subtotalPaise).toBe(10047n)
  expect(recommendBills([], 103, 0).candidates).toEqual([])
})

it('agrees with exhaustive small baskets for baseline, regular and scarce fallback', () => {
  for (const [x, y] of [[1, 49], [26, 74], [83, 173], [349, 550]]) {
    for (const [a, b] of [[11, 12], [11, 2], [2, 1]]) {
      const stock = [item('a', x, a), item('b', y, b)]
      for (let target = 1; target <= 9; target++) {
        const all: string[] = [], stages: string[][] = [[], [], [], [], []]
        for (let i = 0; i <= a; i++) for (let j = 0; j <= b; j++) {
          const s = i * x + j * y
          const tax = Math.floor((3 * s + 100) / 200)
          if (Math.floor((s + 2 * tax + 50) / 100) !== target) continue
          const key = [i, j].join(',')
          const low = (a <= 10 ? i : 0) + (b <= 10 ? j : 0)
          all.push(key)
          const single = i <= 1 && j <= 1
          const stage = !low ? (single ? 0 : 1) : low <= 2 ? (single ? 2 : 3) : 4
          stages[stage].push(key)
        }
        for (const [result, expected] of [
          [findCandidates(stock, target), all],
          [recommendBills(stock, target, 0), stages.find(s => s.length) ?? []],
        ] as const) {
          const actual = result.candidates.map(c => stock.map(row =>
            c.lines.find(l => l.id === row.id)?.quantity ?? 0).join(','))
          expect(new Set(actual).size).toBe(Math.min(expected.length, 5))
          expect(actual.every(key => expected.includes(key))).toBe(true)
        }
      }
    }
  }
})

it('finds a previously capped jewellery basket within the unchanged visit budget', () => {
  const csv = `productName,quantity,cp,extraCostPercent,profitPercent
Pearl Stud Earrings,60,45.00,6,24
Korean Hoop Earrings,75,75.50,6,24
AD Stone Earrings,84,100.00,6,24
Gold Plated Chain,65,135.00,6,24
Meenakari Earrings,52,180.00,6,24
Assamese Japi Pendant,47,225.25,6,24
Kundan Necklace,45,300.00,6,24
Oxidised Jhumka,90,90.00,6,24
American Diamond Bracelet,42,240.50,6,24
Beaded Choker,63,160.00,6,24
Imitation Jewellery Set,62,500.00,6,24
Gold Plated Bangle,55,275.00,6,24
Floral Pendant,70,120.75,6,24
Pearl Necklace,50,350.00,6,24
Traditional Jewellery Set,52,600.00,6,24`
  const stock = parseInventoryCsv(csv).rows.map((row, i) => ({ ...row, id: String(i), lastApprovedBill: null,
    pricing: { ...row.pricing!, rounding: undefined },
    referencePricePaise: referencePrice({ ...row.pricing!, rounding: undefined }) }))
  const limited = recommendBills(stock, 45000, 0)
  expect(limited.status).toBe('limited')
  expect(limited.visited).toBeLessThanOrEqual(100000)
  expect(limited.candidates[0].finalPaise).toBe(4500000n)
  expect(recommendBills(stock, 50000, 0).candidates).toHaveLength(5)
})
