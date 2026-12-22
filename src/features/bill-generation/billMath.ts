export function grossPaise(rupees: number): bigint {
  if (!Number.isSafeInteger(rupees) || rupees <= 0) throw new RangeError('Invalid whole-rupee target')
  return BigInt(rupees) * 100n
}

export function billTotals(subtotalPaise: bigint) {
  if (subtotalPaise < 0n) throw new RangeError('Negative subtotal')
  const taxLeg = (subtotalPaise * 3n + 100n) / 200n
  const preRoundPaise = subtotalPaise + taxLeg + taxLeg
  const finalPaise = ((preRoundPaise + 50n) / 100n) * 100n
  return { subtotalPaise, cgstPaise: taxLeg, sgstPaise: taxLeg, preRoundPaise,
    roundOffPaise: finalPaise - preRoundPaise, finalPaise }
}

export type BillTotals = ReturnType<typeof billTotals>

// Monotone including separate tax rounding. Locate the first qualifying step.
function firstAtLeast(gross: bigint) {
  let lo = 0n
  let hi = gross
  while (lo < hi) {
    const mid = (lo + hi) / 2n
    if (billTotals(mid).finalPaise < gross) lo = mid + 1n
    else hi = mid
  }
  return lo
}

export function matchingSubtotals(target: bigint) {
  const start = firstAtLeast(target)
  const end = firstAtLeast(target + 100n)
  const values: bigint[] = []
  for (let s = start; s < end; s++) values.push(s)
  const distance = (s: bigint) => {
    const delta = s * 103n - target * 100n
    return delta < 0n ? -delta : delta
  }
  return values.sort((a, b) => {
    const exactA = billTotals(a).preRoundPaise === target
    const exactB = billTotals(b).preRoundPaise === target
    if (exactA !== exactB) return exactA ? -1 : 1
    if (distance(a) !== distance(b)) return distance(a) < distance(b) ? -1 : 1
    return Number(b % 100n === 0n) - Number(a % 100n === 0n)
  })
}

// Guidance only. The exact rounded gross remains the sole amount gate.
export function subtotalGuide(targetPaise: bigint) {
  return (targetPaise * 100n + 51n) / 103n
}
