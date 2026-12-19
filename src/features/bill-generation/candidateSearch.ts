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
  const prices = items.map(item => BigInt(item.referencePricePaise))
  const capacity = Array<bigint>(items.length + 1).fill(0n)
  const divisor = [...capacity]
  for (let i = items.length - 1; i >= 0; i--) {
    capacity[i] = capacity[i + 1] + prices[i] * BigInt(items[i].quantity)
    divisor[i] = gcd(divisor[i + 1], prices[i])
  }

  const found = new Map<string, Candidate>()
  const lines: BillLine[] = []
  let visited = 0
  function visit(start: number, remaining: bigint, subtotal: bigint): 'limited' | 'filled' | undefined {
    if (!remaining) {
      const candidate = { lines: [...lines], ...billTotals(subtotal) }
      if (!validateCandidate(stock, rupees, candidate)) throw new Error('Candidate verification failed')
      found.set(candidateKey(candidate), candidate)
      return found.size === 5 ? 'filled' : undefined
    }
    if (lines.length === 12) return
    // Increasing indices enumerate each product set once, with at most 12 stack frames plus root.
    for (let i = start; i < items.length; i++) {
      if (remaining > capacity[i] || remaining % divisor[i]) return
      if (visited >= budget) return 'limited'
      visited++
      const { id, productName, referencePricePaise, quantity } = items[i]
      const price = prices[i]
      const bound = remaining / price
      const max = bound < BigInt(quantity) ? bound : BigInt(quantity)
      const need = remaining - (lines.length === 11 ? 0n : capacity[i + 1])
      const min = need > 0n ? (need + price - 1n) / price : 1n
      for (let q = max; q >= min; q--) {
        if (visited >= budget) return 'limited'
        visited++
        const lineTotalPaise = q * price
        lines.push({ id, productName, referencePricePaise, quantity: Number(q), lineTotalPaise })
        const stop = visit(i + 1, remaining - lineTotalPaise, subtotal)
        lines.pop()
        if (stop) return stop
      }
    }
  }

  const referencePaise = { numerator: targetPaise * 100n, denominator: 103n }
  for (const subtotal of matchingSubtotals(targetPaise)) {
    const stop = visit(0, subtotal, subtotal)
    if (stop) return { status: stop, visited, targetPaise, referencePaise, candidates: [...found.values()] }
  }
  return { status: 'exhausted' as const, visited, targetPaise, referencePaise, candidates: [...found.values()] }
}
