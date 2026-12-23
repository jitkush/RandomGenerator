import type { StockItem } from '../../domain/inventory'
import { formatPrice } from '../../domain/pricing'
import { billTotals, grossPaise, subtotalGuide } from './billMath'
import type { Draft } from './manualDraft'
import { previewManual, type SelectedLine } from './priceAdjustment'
import { sellingChanges } from './sellingSuggestion'

type Basket = { lines: SelectedLine[], gap: bigint, subtotal: bigint }

// Separate, bounded manual aid. Never creates an automatic approval option.
// Check both sides of the guide, including prices above the exact-search ceiling.
export function editableBasket(items: readonly StockItem[], target: number) {
  const gross = grossPaise(target)
  const guide = subtotalGuide(gross)
  let lower: Basket | undefined, upper: Basket | undefined
  function consider(prefix: SelectedLine[], sum: bigint, item: StockItem) {
    const price = BigInt(item.referencePricePaise)
    const bound = BigInt(item.quantity)
    const floor = (guide - sum) / price
    for (const n of [floor, floor + 1n]) {
      const quantity = n > bound ? bound : n < 1n ? 1n : n
      const subtotal = sum + quantity * price
      const below = subtotal <= guide
      const gap = below ? guide - subtotal : subtotal - guide
      const prior = below ? lower : upper
      if (prior && prior.gap <= gap) continue
      const basket = { lines: [...prefix, { ...item, quantity: Number(quantity) }], gap, subtotal }
      if (below) lower = basket
      else upper = basket
    }
  }
  const stock = items.filter(x => x.quantity > 0)
  for (const item of stock) consider([], 0n, item)
  // Try a variety of starting products. Extend a valid prefix with the nearest
  // quantity of another SKU. Cycle in stock priority order for longer baskets.
  let pairs = 20_000
  for (let i = 0; i < stock.length && pairs > 0; i++) {
    const item = stock[i]
    const price = BigInt(item.referencePricePaise)
    const count = Math.min(item.quantity, Number(guide / price), 100)
    for (let k = 1; k <= count && pairs > 0; k++) {
      const line = { ...item, quantity: k }
      for (let j = 1; j < stock.length && pairs > 0; j++) {
        consider([line], price * BigInt(k), stock[(i + j) % stock.length])
        pairs--
      }
    }
  }
  for (let i = 0; i < Math.min(stock.length, 64); i++) {
    const lines: SelectedLine[] = []
    let sum = 0n
    for (let j = 0; j < stock.length && lines.length < 12 && sum < guide; j++) {
      const item = stock[(i + j) % stock.length]
      consider(lines, sum, item)
      const price = BigInt(item.referencePricePaise)
      const quantity = Math.min(item.quantity, Number((guide - sum) / price))
      if (quantity) {
        lines.push({ ...item, quantity })
        sum += BigInt(quantity) * price
      }
    }
  }
  const choices = [lower, upper].filter((x): x is Basket => !!x)
    .sort((a, b) => a.gap < b.gap ? -1 : a.gap > b.gap ? 1 : 0)
  if (!choices.length) return
  // Keep exact manual baskets ahead of price changes.
  const exact = choices.find(x => billTotals(x.subtotal).finalPaise === gross)
  let chosen = exact ?? choices[0]
  let changes: number[] | undefined
  if (!exact) for (const basket of choices) {
    const proposed = sellingChanges(basket.lines, target)
    if (!proposed) continue
    const edits = basket.lines.map((l, i) => ({ id: l.id, unitDeltaPaise: proposed[i], customerAgreed: false }))
      .filter(e => e.unitDeltaPaise !== 0)
    const check = previewManual(stock, basket.lines, target, edits, true)
    if (check.status === 'invalid' || check.finalPaise !== gross) continue
    chosen = basket
    changes = proposed
    break
  }
  const draft: Draft = Object.fromEntries(chosen.lines.map((line, i) => [line.id, {
    quantity: String(line.quantity),
    ...(changes?.[i] ? { price: formatPrice(line.referencePricePaise + changes[i]) } : {}),
  }]))
  return { draft, adjusted: !!changes, exact: !!exact }
}
