import { expect, test } from 'vitest'
import { candidateKey, findCandidates, recommendBills } from './candidateSearch'
import { validateCandidate } from './billValidation'

function item(id: string, quantity: number, referencePricePaise = 10000, lastApprovedBill: number | null = null) {
  return Object.freeze({ id, productName: id, normalizedName: id.toLowerCase(), quantity,
    referencePricePaise, lastApprovedBill })
}

test('on-hand stock wins across prices, then never used, older bands and stable ID', () => {
  const stock = Object.freeze([item('Z', 20, 10025, 50), item('Y', 19), item('B', 19, 10000, 41),
    item('A', 19, 10000, 45), item('C', 19, 10000, 46), item('D', 19, 10000, 50)])
  const result = recommendBills(stock, 103, 50)
  expect(result).toEqual(recommendBills([...stock].reverse(), 103, 50))
  expect(result.status).toBe('filled')
  expect(result.candidates.map(c => c.lines[0].id)).toEqual(['Z', 'Y', 'A', 'B', 'C'])
  expect(result.recommendations).toEqual(result.candidates.slice(0, 2))
  expect(new Set(result.candidates.map(candidateKey)).size).toBe(5)
  expect(result.visited).toBe(10)
})

test('regular results suppress fallback even when incomplete', () => {
  const stock = [item('A', 10), item('B', 11), item('C', 0)]
  const result = recommendBills(stock, 103, 0)
  expect(result.status).toBe('exhausted')
  expect(result.passes).toHaveLength(1)
  expect(result.recommendations.map(c => c.lines[0].id)).toEqual(['B'])
  const more = [...stock, item('D', 11)]
  for (const budget of [1, 2]) {
    const limited = recommendBills(more, 103, 0, budget)
    expect(limited.status).toBe('limited')
    expect(limited.passes).toHaveLength(1)
    expect(limited.recommendations).toHaveLength(budget - 1)
  }
})

test('scarce-only exact result and both sides of the shared budget', () => {
  const stock = [item('R', 11, 11000), item('S', 12, 12001), item('H', 1, 10100)]
  const result = recommendBills(stock, 104, 0)
  expect(result.passes.map(p => p.pass)).toEqual(['regular-single', 'regular', 'fallback-single'])
  expect(result.recommendations[0]).toMatchObject({ lines: [{ id: 'H' }], cgstPaise: 152n,
    sgstPaise: 152n, roundOffPaise: -4n, finalPaise: 10400n })
  const limited = recommendBills(stock, 104, 0, result.visited - 1)
  expect(limited.status).toBe('limited')
  expect(limited.visited).toBe(limited.budget)
  expect(limited.passes[1].budget).toBe(limited.budget - limited.passes[0].visited)
  expect(limited.candidates).toHaveLength(0)
})

test('low units counted across IDs, including mixed and low-only bills', () => {
  const pair = [item('X', 2, 6000), item('Y', 1, 4000)]
  expect(recommendBills(pair, 103, 0).candidates[0].lines.map(l => l.quantity)).toEqual([1, 1])
  expect(recommendBills(pair, 165, 0).passes.at(-1)?.pass).toBe('relaxed')
  expect(recommendBills([item('A', 10)], 309, 0).candidates).toHaveLength(1)
  expect(recommendBills([item('A', 10)], 206, 0).candidates[0].lines[0].quantity).toBe(2)
  const mixed = [item('R', 11, 6000), item('L', 10, 2000)]
  expect(recommendBills(mixed, 103, 0).candidates[0].lines.map(l => l.quantity)).toEqual([1, 2])
})

test('sequence must be valid and at least as recent as stock history', () => {
  for (const n of [-1, 0.5, Infinity, 51]) {
    expect(() => recommendBills([item('A', 11, 10000, n)], 103, 50)).toThrow()
  }
  expect(() => recommendBills([], 103, -1)).toThrow()
})

test.each([300, 500])('synthetic comparison with %i products', size => {
  for (const state of ['regular', 'low', 'replenished']) {
    const stock = Array.from({ length: size }, (_, i) => item(String(i),
      state === 'regular' || (state === 'replenished' && i < 10) ? 11 + i % 40 : 1 + i % 10,
      5000 + (i * 137) % 15001, i % 51))
    for (const target of [103, 540, 1000]) {
      for (const [name, result] of [['baseline', findCandidates(stock, target)],
        ['priority', recommendBills(stock, target, 50)]] as const) {
        expect(result.visited).toBeLessThanOrEqual(100000)
        for (const bill of result.candidates) expect(validateCandidate(stock, target, bill)).toBe(true)
        console.info(size, state, target, name, result.status, result.candidates.length, result.visited)
      }
    }
  }
})

test('one product visit and one quantity attempt cost two steps', () => {
  const stock = [item('X', 11)]
  expect(recommendBills(stock, 103, 0, 1)).toMatchObject({ status: 'limited', candidates: [] })
  expect(recommendBills(stock, 103, 0, 2).recommendations).toHaveLength(1)
})

test('replenishment changes eligibility and a later scarce-only match is still available', () => {
  const stock = [...'ABCDE'].map(id => item(id, 1, 10000, 50))
  stock.push(item('F', 30), item('G', 50), item('H', 1, 10100, 50))
  expect(recommendBills(stock, 103, 50).recommendations.map(c => c.lines[0].id)).toEqual(['G', 'F'])
  expect(recommendBills(stock, 104, 50).recommendations.map(c => c.lines[0].id)).toEqual(['H'])
  expect(recommendBills([item('A', 11)], 309, 0).recommendations[0].lines[0].quantity).toBe(3)
})

test('a qualifying prefix may still admit a small extra line', () => {
  const result = recommendBills([item('M', 20), item('P', 12, 10)], 103, 0)
  expect(result.candidates[0].lines).toHaveLength(1)
  expect(result.candidates[1].lines).toHaveLength(2)
})
