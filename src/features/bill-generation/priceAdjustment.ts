import { inventoryKey } from '../../domain/inventory'
import type { StockItem } from '../../domain/inventory'
import { billTotals, grossPaise } from './billMath'
import { indexStock } from './billValidation'
import { lowStockLimit, lowUnitLimit } from './stockPriority'

export type SelectedLine = Readonly<Omit<StockItem, 'lastApprovedBill'>>
export type PriceChange = Readonly<{ id: string, unitDeltaPaise: number, customerAgreed: boolean }>
type SaleLine = SelectedLine & Readonly<{
  salePricePaise: number
  unitDeltaPaise: number
  lineDeltaPaise: bigint
  lineTotalPaise: bigint
}>

function invalid(error: string, id?: string) {
  return { status: 'invalid', eligible: false, error, id } as const
}

// Rebuild from the fresh snapshot. The caller cannot supply calculated amounts.
export function previewAdjustment(stock: readonly StockItem[], basket: readonly SelectedLine[],
  rupees: number, changes: readonly PriceChange[]) {
  if (!Number.isSafeInteger(rupees) || rupees < 1) return invalid('invalid-target')
  if (!Array.isArray(basket) || !basket.length || basket.length > 12) return invalid('line-count')
  if (!Array.isArray(changes) || changes.length !== 1 || !changes[0]) return invalid('change-count')
  const change = changes[0]
  if (change.customerAgreed !== true) return invalid('agreement-required')
  if (![-100, -50, 50, 100].includes(change.unitDeltaPaise)) return invalid('invalid-increment')

  const result = previewManual(stock, basket, rupees, changes)
  if (result.status === 'invalid') return result
  // Keep the original restricted adjustment API separate from manual billing.
  const byId = indexStock(stock)
  const scarce = result.lines.reduce((n, line) =>
    n + (byId.get(line.id)!.quantity <= lowStockLimit ? line.quantity : 0), 0)
  return scarce > lowUnitLimit ? invalid('low-stock-limit') : result
}

export function previewManual(stock: readonly StockItem[], basket: readonly SelectedLine[],
  rupees: number, changes: readonly PriceChange[], indicative = false) {
  if (!Number.isSafeInteger(rupees) || rupees < 1) return invalid('invalid-target')
  if (!Array.isArray(basket) || !basket.length || basket.length > 12) return invalid('line-count')
  if (!Array.isArray(changes) || changes.length > basket.length) return invalid('change-count')
  const deltas = new Map<string, number>()
  for (const change of changes) {
    if (!change || deltas.has(change.id) || !Number.isSafeInteger(change.unitDeltaPaise)) return invalid('invalid-change')
    if (!indicative && change.customerAgreed !== true) return invalid('agreement-required')
    deltas.set(change.id, change.unitDeltaPaise)
  }
  let byId: Map<string, StockItem>
  try {
    byId = indexStock(stock)
  } catch {
    return invalid('invalid-stock')
  }
  const seen = new Set<string>()
  const lines: SaleLine[] = []
  let subtotal = 0n
  let original = 0n
  for (const line of basket) {
    if (!line) return invalid('invalid-line')
    const { id, quantity } = line
    if (seen.has(id)) return invalid('duplicate-product', id)
    seen.add(id)
    const item = byId.get(id)
    if (!item) return invalid('missing-product', id)
    const { productName, normalizedName, referencePricePaise } = item
    if (line.productName !== productName || line.normalizedName !== normalizedName ||
        inventoryKey(line) !== inventoryKey(item)) return invalid('stale-product', id)
    if (!Number.isSafeInteger(quantity) || quantity < 1) return invalid('invalid-quantity', id)
    if (quantity > item.quantity) return invalid('insufficient-stock', id)

    const unitDeltaPaise = deltas.get(id) ?? 0
    const salePricePaise = referencePricePaise + unitDeltaPaise
    if (!Number.isSafeInteger(salePricePaise) || salePricePaise <= 0) return invalid('invalid-price', id)
    const units = BigInt(quantity)
    const lineTotalPaise = BigInt(salePricePaise) * units
    original += BigInt(referencePricePaise) * units
    subtotal += lineTotalPaise
    lines.push({ id, productName, normalizedName, quantity, referencePricePaise, salePricePaise,
      unitDeltaPaise, lineDeltaPaise: BigInt(unitDeltaPaise) * units, lineTotalPaise })
  }
  for (const change of changes) if (!seen.has(change.id)) return invalid('change-outside-basket', change.id)
  const targetPaise = grossPaise(rupees)
  const totals = billTotals(subtotal)
  return { status: 'preview', eligible: totals.finalPaise === targetPaise && (!indicative || changes.every(c => c.customerAgreed)), targetPaise,
    adjustedId: changes.length === 1 ? changes[0].id : undefined, customerAgreed: !indicative && changes.length > 0, lines, original: billTotals(original), ...totals } as const
}
