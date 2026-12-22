import { paise } from '../../domain/pricing'
import type { StockItem } from '../../domain/inventory'
import { billTotals, grossPaise } from './billMath'
import { previewManual, type PriceChange, type SelectedLine } from './priceAdjustment'
import { lowStockLimit, lowUnitLimit } from './stockPriority'

export type Draft = Record<string, { price?: string, quantity?: string }>

export function manualDraft(stock: readonly StockItem[], target: number, draft: Draft, agreed: boolean) {
  const basket: SelectedLine[] = []
  const changes: PriceChange[] = []
  for (const item of stock) {
    const row = draft[item.id]
    if (!row?.quantity || row.quantity === '0') continue
    const quantity = Number(row.quantity)
    if (!/^\d+$/.test(row.quantity) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > item.quantity) {
      return { error: item.productName + ' needs a whole quantity within available stock.' }
    }
    const price = row.price ? paise(row.price.trim()) : item.referencePricePaise
    if (!Number.isSafeInteger(price) || price < 1) return { error: item.productName + ' needs a positive price with up to two decimals.' }
    basket.push({ ...item, quantity })
    if (price !== item.referencePricePaise) changes.push({ id: item.id,
      unitDeltaPaise: price - item.referencePricePaise, customerAgreed: agreed })
  }
  if (!basket.length) return { error: 'Enter a quantity to begin.' }
  // Indicative totals only. Actual consent is checked separately at review and save.
  const result = previewManual(stock, basket, target, changes, true)
  if (result.status === 'invalid') return { error: result.error === 'low-stock-limit'
    ? 'Use at most two units across products with 10 or fewer available.' : result.error }
  return { basket, changes, result }
}

// Bounded fallback for editing only. Compare quantities around the inverse-tax estimate.
export function nearestSingle(stock: readonly StockItem[], target: number): Draft {
  const gross = grossPaise(target)
  let best: bigint | undefined
  let draft = {}
  for (const item of stock) {
    if (!item.quantity) continue
    const price = BigInt(item.referencePricePaise)
    const cap = BigInt(item.quantity <= lowStockLimit ? Math.min(item.quantity, lowUnitLimit) : item.quantity)
    const floor = gross * 100n / (103n * price)
    for (const n of [floor, floor + 1n]) {
      const q = n > cap ? cap : n
      if (!q) continue
      const diff = billTotals(q * price).finalPaise - gross
      const gap = diff < 0n ? -diff : diff
      if (best === undefined || gap < best) {
        best = gap
        draft = { [item.id]: { quantity: String(q) } }
      }
    }
  }
  return draft
}
