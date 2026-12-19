// @vitest-environment node
import { expect, it } from 'vitest'
import { billTotals } from './billMath'
import { candidateKey, findCandidates } from './candidateSearch'
import { validateCandidate, type Candidate } from './billValidation'
import type { StockItem } from '../../domain/inventory'

function product(price: number, quantity = 1, id = 'p'): StockItem {
  return { id, productName: id, normalizedName: id.toLowerCase(), quantity,
    referencePricePaise: price, lastApprovedBill: null }
}

it.each([[145, -49, 100], [146, 50, 200], [147, 49, 200], [100, -4, 100],
  [10000, 0, 10300], [52450, -24, 54000]])('rounds %i paise naturally', (s, off, total) => {
  const result = billTotals(BigInt(s))
  expect(result.roundOffPaise).toBe(BigInt(off))
  expect(result.finalPaise).toBe(BigInt(total))
  expect(result.preRoundPaise + result.roundOffPaise).toBe(result.finalPaise)
})

it('rounds each tax separately at half a paisa', () => {
  expect(billTotals(100n)).toMatchObject({ cgstPaise: 2n, sgstPaise: 2n, preRoundPaise: 104n })
  expect(billTotals(52450n)).toMatchObject({ cgstPaise: 787n, sgstPaise: 787n, preRoundPaise: 54024n })
})

it('distinguishes target, exact rational guide and actual totals', () => {
  const result = findCandidates([product(52450)], 540)
  expect(result.targetPaise).toBe(54000n)
  expect(result.referencePaise).toEqual({ numerator: 5400000n, denominator: 103n })
  expect(result.candidates[0].subtotalPaise).toBe(52450n)
  expect(findCandidates([product(52500)], 540).candidates).toEqual([])
})

it('preserves stock and yields deterministic unique choices across input order', () => {
  const stock = Array.from({ length: 8 }, (_, i) => Object.freeze(product(10000, 1, 'p' + i)))
  const saved = structuredClone(stock)
  const result = findCandidates(Object.freeze(stock), 103)
  expect(result.status).toBe('filled')
  expect(new Set(result.candidates.map(candidateKey)).size).toBe(5)
  expect(findCandidates([...stock].reverse(), 103)).toEqual(result)
  expect(stock).toEqual(saved)
})

it('visits exact totals first and prefers whole prices on the same subtotal', () => {
  const stock = [product(5000, 2, 'z'), product(4950, 1, 'a'), product(5050, 1, 'b'), product(10001, 1, 'c')]
  const result = findCandidates(stock, 103)
  expect(result.candidates.map(c => c.subtotalPaise)).toEqual([10000n, 10000n, 10001n])
  expect(result.candidates[0].lines[0].id).toBe('z')
  const pair = result.candidates[1]
  expect(candidateKey(pair)).toBe(candidateKey({ ...pair, lines: [...pair.lines].reverse() }))
})

it('retains partial results and distinguishes a cap from proven absence', () => {
  const stock = [product(10000), product(10000, 1, 'q')]
  expect(findCandidates(stock, 103, 0)).toMatchObject({ status: 'limited', candidates: [], visited: 0 })
  const partial = findCandidates(stock, 103, 2)
  expect(partial.status).toBe('limited')
  expect(partial.candidates).toHaveLength(1)
  expect(findCandidates([product(10000, 0)], 103)).toMatchObject({ status: 'exhausted', candidates: [] })
})

it('allows twelve entries but refuses thirteen', () => {
  const stock = Array.from({ length: 13 }, (_, i) => product(10000, 1, 'p' + i))
  expect(findCandidates(stock, 1236).candidates[0].lines).toHaveLength(12)
  expect(findCandidates(stock, 1339)).toMatchObject({ status: 'exhausted', candidates: [] })
})

it.each([0, -1, 1.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])('rejects invalid target or price %s', n => {
  expect(() => findCandidates([], n)).toThrow(RangeError)
  expect(() => findCandidates([product(n)], 1)).toThrow(RangeError)
  if (n !== 0) {
    expect(() => findCandidates([product(1, n)], 1)).toThrow(RangeError)
    expect(() => findCandidates([], 1, n)).toThrow(RangeError)
  }
})

it('rejects duplicate ID or duplicate inventory key', () => {
  expect(() => findCandidates([product(1), product(2)], 1)).toThrow()
  expect(() => findCandidates([product(1), { ...product(1), id: 'other' }], 1)).toThrow()
})

it('checks every bill field against original prices, stock and target', () => {
  const stock = [product(10000)]
  const bill = findCandidates(stock, 103).candidates[0]
  const valid = (c: Candidate) => validateCandidate(stock, 103, c)
  const line = bill.lines[0]
  for (const patch of [{ quantity: 0 }, { quantity: 2 }, { quantity: 1.5 }, { id: 'other' },
    { productName: 'changed' }, { referencePricePaise: 9999 }, { lineTotalPaise: 1n }]) {
    expect(valid({ ...bill, lines: [{ ...line, ...patch }] })).toBe(false)
  }
  for (const key of ['subtotalPaise', 'cgstPaise', 'sgstPaise', 'preRoundPaise', 'roundOffPaise', 'finalPaise'] as const) {
    expect(valid({ ...bill, [key]: bill[key] + 1n })).toBe(false)
  }
  expect(valid({ ...bill, lines: [line, line] })).toBe(false)
  expect(valid({ ...bill, lines: [] })).toBe(false)
  expect(validateCandidate(stock, 104, bill)).toBe(false)
})

// Independent small-number oracle. Enumerate every quantity vector, without search pruning.
it('agrees with exhaustive enumeration of small baskets', () => {
  const stock = [product(50, 3, 'a'), product(100, 2, 'b'), product(145, 3, 'c'), product(11, 2, 'd')]
  const expected = new Map<number, Set<string>>()
  function enumerate(i: number, subtotal: number, picks: [string, number][]) {
    if (i === stock.length) {
      const leg = Math.floor((subtotal * 15 + 500) / 1000)
      const gross = Math.floor((subtotal + 2 * leg + 50) / 100)
      if (!expected.has(gross)) expected.set(gross, new Set())
      expected.get(gross)?.add(JSON.stringify(picks))
      return
    }
    const item = stock[i]
    for (let q = 0; q <= item.quantity; q++) {
      enumerate(i + 1, subtotal + q * item.referencePricePaise, q ? [...picks, [item.id, q]] : picks)
    }
  }
  enumerate(0, 0, [])
  for (let target = 1; target <= 10; target++) {
    const keys = expected.get(target) ?? new Set()
    const result = findCandidates(stock, target)
    expect(result.status).toBe(keys.size >= 5 ? 'filled' : 'exhausted')
    expect(new Set(result.candidates.map(candidateKey)).size).toBe(Math.min(5, keys.size))
    for (const c of result.candidates) expect(keys.has(candidateKey(c))).toBe(true)
  }
})

const fixture = [5000, 7550, 10050, 14950, 19900, 29950]
  .map((p, i) => product(p, [16, 15, 12, 12, 12, 10][i], 'f' + i))

it.each([[540, 6], [2442, 414], [2666, 13], [5135, 474], [5253, 1093],
  [1000, 0], [425, 0], [485, 0], [753, 0], [808, 0]])(
  'matches synthetic exhaustive counts for %i rupees', (target, count) => {
    const result = findCandidates(fixture, target)
    expect(result.status).toBe(count ? 'filled' : 'exhausted')
    expect(result.candidates).toHaveLength(Math.min(count, 5))
    for (const c of result.candidates) expect(validateCandidate(fixture, target, c)).toBe(true)
  })

it('bounds work on a larger synthetic snapshot', () => {
  const stock = Array.from({ length: 2000 }, (_, i) => product(10001 + i, 500, 'p' + i))
  const result = findCandidates(stock, 100000, 5000)
  expect(result.status).toBe('limited')
  expect(result.visited).toBe(5000)
  for (const bill of result.candidates) expect(validateCandidate(stock, 100000, bill)).toBe(true)
})

it('includes the two singles and the combined basket for 48 and 49 paise', () => {
  expect(billTotals(48n)).toEqual({ subtotalPaise: 48n, cgstPaise: 1n, sgstPaise: 1n,
    preRoundPaise: 50n, roundOffPaise: 50n, finalPaise: 100n })
  const result = findCandidates([product(48, 1, 'a'), product(49, 1, 'b')], 1)
  expect(result.candidates.map(c => c.subtotalPaise)).toEqual([97n, 49n, 48n])
  expect(result.status).toBe('exhausted')
})

it('finds five 12-line half-up matches among thirteen 4-paise products', () => {
  const result = findCandidates(Array.from({ length: 13 }, (_, i) => product(4, 1, 'p' + i)), 1)
  expect(result.status).toBe('filled')
  expect(new Set(result.candidates.map(candidateKey)).size).toBe(5)
  for (const candidate of result.candidates) {
    expect(candidate.lines).toHaveLength(12)
    expect(candidate.subtotalPaise).toBe(48n)
  }
})

it('computes exact totals beyond safe Number products using checked inputs', () => {
  const stock = [product(10000, 1000000000000)]
  const result = findCandidates(stock, 103000000000000)
  expect(result.candidates[0].lines[0].lineTotalPaise).toBe(10000000000000000n)
  expect(result.candidates[0].finalPaise).toBe(10300000000000000n)
})
