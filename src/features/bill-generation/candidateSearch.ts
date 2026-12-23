import { editableBasket } from './editableBasket'
import { prioritizeStock, lowStockLimit, lowUnitLimit } from './stockPriority'
import { billTotals, grossPaise, matchingSubtotals } from './billMath'
import { indexStock, validateCandidate, type BillLine, type Candidate } from './billValidation'
import type { StockItem } from '../../domain/inventory'

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b]
  return a
}

export function candidateKey(candidate: Candidate) {
  return JSON.stringify([...candidate.lines].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    .map(line => [line.id, line.quantity]))
}

export function findCandidates(stock: readonly StockItem[], rupees: number, budget = 100_000) {
  const targetPaise = grossPaise(rupees)
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Invalid search budget')
  const items = [...indexStock(stock).values()].filter(item => item.quantity > 0)
    .sort((a, b) => {
      const x = a.referencePricePaise
      const y = b.referencePricePaise
      if ((x % 100 === 0) !== (y % 100 === 0)) return x % 100 === 0 ? -1 : 1
      if (x !== y) return x > y ? -1 : 1
      return a.id < b.id ? -1 : 1
    })
  return search(stock, items, rupees, targetPaise, budget, 'baseline')
}

export function recommendBills(stock: readonly StockItem[], rupees: number, latestApprovedBill: number,
  budget = 100_000) {
  const target = grossPaise(rupees)
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Invalid search budget')
  const items = prioritizeStock([...indexStock(stock).values()], latestApprovedBill)
  const regular = items.filter(item => item.quantity > lowStockLimit)
  const stages = [
    { pass: 'regular-single', pool: regular, single: true, limitedLow: false },
    { pass: 'regular', pool: regular, single: false, limitedLow: false },
  ]
  if (regular.length < items.length) {
    stages.push(
      { pass: 'fallback-single', pool: items, single: true, limitedLow: true },
      { pass: 'fallback', pool: items, single: false, limitedLow: true },
      { pass: 'relaxed', pool: items, single: false, limitedLow: false },
    )
  }
  const passes = []
  let visited = 0
  let partialSingles = false
  for (const stage of stages) {
    const remaining = budget - visited
    // Reserve work for repeats within this stock tier. A cutoff never opens
    // scarce stock or lifts the two-unit limit.
    const allowance = stage.single && remaining >= 1000 ? Math.floor(remaining / 2) : remaining
    const reserve = !stage.single && allowance >= 1000 ? Math.min(stage.pool.length, Math.floor(allowance / 4)) : 0
    const result = search(stock, stage.pool, rupees, target, allowance - reserve, stage)
    if (reserve && result.status === 'limited' && !result.candidates.length) {
      const high = matchingSubtotals(target).reduce((a, b) => a > b ? a : b)
      for (const item of stage.pool.slice(0, reserve)) {
        result.visited++
        const price = BigInt(item.referencePricePaise)
        const cap = stage.limitedLow && item.quantity <= lowStockLimit ? lowUnitLimit : item.quantity
        const units = BigInt(Math.min(item.quantity, cap))
        const q = high / price < units ? high / price : units
        if (q === 0n || billTotals(price * q).finalPaise !== target) continue
        const line = { id: item.id, productName: item.productName, quantity: Number(q),
          referencePricePaise: item.referencePricePaise, lineTotalPaise: price * q }
        const candidate = { lines: [line], ...billTotals(line.lineTotalPaise) }
        if (!validateCandidate(stock, rupees, candidate)) throw new Error('Invalid direct match')
        result.candidates.push(candidate)
        if (result.candidates.length === 5) break
      }
    }
    passes.push({ pass: stage.pass, budget: allowance, visited: result.visited, status: result.status })
    visited += result.visited
    if (stage.single && result.status === 'limited' && !result.candidates.length && visited < budget) {
      partialSingles = true
      continue
    }
    if (partialSingles || result.status !== 'exhausted' || result.candidates.length || stage === stages.at(-1)) {
      return { ...result, status: partialSingles ? 'limited' as const : result.status,
        budget, passes, visited, suggestion: result.candidates.length || !budget ? undefined : editableBasket(items, rupees),
        recommendations: result.candidates.slice(0, 2) }
    }
  }
  throw new Error('Missing search stage')
}

function search(stock: readonly StockItem[], items: StockItem[], rupees: number, targetPaise: bigint,
  budget: number, mode: 'baseline' | { single: boolean, limitedLow: boolean }) {
  const single = mode !== 'baseline' && mode.single
  const limitedLow = mode !== 'baseline' && mode.limitedLow
  const original = indexStock(stock)
  const prices = items.map(item => BigInt(item.referencePricePaise))
  const capacity = Array<bigint>(items.length + 1).fill(0n)
  const divisor = [...capacity]
  const cheapest = [...capacity]
  for (let i = items.length - 1; i >= 0; i--) {
    cheapest[i] = !cheapest[i + 1] || prices[i] < cheapest[i + 1] ? prices[i] : cheapest[i + 1]
    capacity[i] = capacity[i + 1] + prices[i] * BigInt(single ? 1 : items[i].quantity)
    divisor[i] = gcd(divisor[i + 1], prices[i])
  }

  // No single-unit basket can exceed its 12 most expensive products.
  const singleCeiling = single ? [...prices].sort((a, b) => a > b ? -1 : a < b ? 1 : 0)
    .slice(0, 12).reduce((sum, price) => sum + price, 0n) : undefined
  const found = new Map<string, Candidate>()
  const lines: BillLine[] = []
  let visited = 0
  // A contiguous interval lets stock priority win across different exact subtotals.
  const values = matchingSubtotals(targetPaise)
  const high = values.reduce((a, b) => a > b ? a : b)
  const width = mode === 'baseline' ? 0n : high - values.reduce((a, b) => a < b ? a : b)
  function visit(start: number, remaining: bigint, subtotal: bigint, lowLeft: number): 'limited' | 'filled' | undefined {
    if (remaining <= width) {
      const candidate = { lines: [...lines], ...billTotals(subtotal) }
      if (!validateCandidate(stock, rupees, candidate)) throw new Error('Candidate verification failed')
      if (limitedLow) {
        const used = lines.reduce((sum, line) =>
          sum + (original.get(line.id)!.quantity <= lowStockLimit ? line.quantity : 0), 0)
        if (used > lowUnitLimit) throw new Error('Low-stock limit exceeded')
      }
      found.set(candidateKey(candidate), candidate)
      if (found.size === 5) return 'filled'
      // Tiny extra lines can still qualify inside the rounding interval.
      if (!remaining) return
    }
    // All regular items precede the first low-stock item.
    if (lines.length === 12 || lowLeft === 0) return
    // Increasing indices enumerate each product set once, with at most 12 stack frames plus root.
    for (let i = start; i < items.length; i++) {
      // Check after accepting the current basket. A later, cheaper item may still fit.
      if (remaining < cheapest[i]) return
      if (remaining - width > capacity[i] || remaining % divisor[i] > width) return
      if (visited >= budget) return 'limited'
      visited++
      const { id, productName, referencePricePaise, quantity } = items[i]
      const price = prices[i]
      const bound = remaining / price
      const low = limitedLow && quantity <= lowStockLimit
      const available = BigInt(single ? 1 : low ? Math.min(quantity, lowLeft) : quantity)
      const max = bound < available ? bound : available
      const need = remaining - width - (lines.length === 11 ? 0n : capacity[i + 1])
      const min = need > 0n ? (need + price - 1n) / price : 1n
      for (let q = max; q >= min; q--) {
        if (visited >= budget) return 'limited'
        visited++
        const lineTotalPaise = q * price
        lines.push({ id, productName, referencePricePaise, quantity: Number(q), lineTotalPaise })
        const stop = visit(i + 1, remaining - lineTotalPaise, subtotal + lineTotalPaise, low ? lowLeft - Number(q) : lowLeft)
        lines.pop()
        if (stop) return stop
      }
    }
  }

  const referencePaise = { numerator: targetPaise * 100n, denominator: 103n }
  for (const subtotal of mode === 'baseline' ? values : [high]) {
    if (singleCeiling !== undefined && subtotal - width > singleCeiling) continue
    const stop = visit(0, subtotal, 0n, lowUnitLimit)
    if (stop) return { status: stop, visited, targetPaise, referencePaise, candidates: [...found.values()] }
  }
  return { status: 'exhausted' as const, visited, targetPaise, referencePaise, candidates: [...found.values()] }
}
