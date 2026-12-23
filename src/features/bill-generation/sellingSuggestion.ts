import { billTotals, grossPaise, matchingSubtotals } from './billMath'
import type { SelectedLine } from './priceAdjustment'

// Approved automatic suggestion cap. This is never a limit on a manually entered price.
export const suggestionLimit = 50
function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b]
  return a
}

type Solution = { cost: number, changes: number[] }

// Solve sum(quantity * change) for every subtotal that rounds to the target.
// Minimize the largest change first. Then minimize total absolute unit changes,
// with fewer edited prices as the tie-breaker (at most 12 lines).
export function sellingChanges(lines: readonly SelectedLine[], target: number) {
  if (!lines.length || lines.length > 12 || lines.some(l =>
    !Number.isSafeInteger(l.quantity) || l.quantity <= 0 ||
    !Number.isSafeInteger(l.referencePricePaise) || l.referencePricePaise <= 0)) return
  const q = lines.map(l => BigInt(l.quantity))
  const sum = lines.reduce((s, l, i) => s + q[i] * BigInt(l.referencePricePaise), 0n)
  const gross = grossPaise(target)
  if (billTotals(sum).finalPaise === gross) return q.map(() => 0)
  const divisor = Array<bigint>(q.length + 1).fill(0n)
  for (let i = q.length - 1; i >= 0; i--) divisor[i] = gcd(q[i], divisor[i + 1])
  const gaps = matchingSubtotals(gross).map(v => v - sum).filter(d => d % divisor[0] === 0n)
  if (!gaps.length) return
  let remaining = 120_000
  function solve(limit: number, first: boolean) {
    const min = Array<bigint>(q.length + 1).fill(0n)
    const max = [...min]
    for (let i = q.length - 1; i >= 0; i--) {
      min[i] = min[i + 1] + q[i] * BigInt(Math.max(-limit, 1 - lines[i].referencePricePaise))
      max[i] = max[i + 1] + q[i] * BigInt(Math.min(limit, Number.MAX_SAFE_INTEGER - lines[i].referencePricePaise))
    }
    const memo = q.map(() => new Map<bigint, Solution | undefined>())
    function visit(i: number, d: bigint): Solution | undefined {
      if (d < min[i] || d > max[i]) return
      if (i === q.length) return { cost: 0, changes: [] }
      if (d % divisor[i]) return
      if (memo[i].has(d)) return memo[i].get(d)
      let best: Solution | undefined
      for (let j = 0; j <= 2 * limit; j++) {
        if (--remaining < 0) return
        const delta = j % 2 ? (j + 1) / 2 : -(j / 2)
        const price = lines[i].referencePricePaise + delta
        if (price <= 0 || !Number.isSafeInteger(price)) continue
        const tail = visit(i + 1, d - q[i] * BigInt(delta))
        if (!tail) continue
        const cost = tail.cost + 13 * Math.abs(delta) + Number(delta !== 0)
        if (!best || cost < best.cost) best = { cost, changes: [delta, ...tail.changes] }
        if (first) break
      }
      memo[i].set(d, best)
      return best
    }
    let best: Solution | undefined
    for (const gap of gaps) {
      const result = visit(0, gap)
      if (result && (!best || result.cost < best.cost)) best = result
      if ((first && best) || remaining < 0) break
    }
    return best?.changes
  }
  let lo = 1, hi = suggestionLimit + 1
  while (lo < hi && remaining > 0) {
    const mid = Math.floor((lo + hi) / 2)
    if (solve(mid, true)) hi = mid
    else lo = mid + 1
  }
  return remaining > 0 && lo <= suggestionLimit ? solve(lo, false) : undefined
}
