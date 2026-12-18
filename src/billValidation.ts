import { billTotals, grossPaise, type BillTotals } from './billMath'
import { inventoryKey } from './inventory'
import type { StockItem } from './stockMerge'

export type BillLine = Readonly<Pick<StockItem, 'id' | 'productName' | 'quantity' | 'referencePricePaise'> & {
  lineTotalPaise: bigint
}>
export type Candidate = Readonly<BillTotals & { lines: readonly BillLine[] }>

export function indexStock(stock: readonly StockItem[]) {
  const byId = new Map<string, StockItem>()
  const keys = new Set<string>()
  for (const item of stock) {
    if (typeof item.id !== 'string' || !item.id || item.id.trim() !== item.id ||
      typeof item.productName !== 'string' || !item.productName.trim() ||
      item.normalizedName !== item.productName.trim().replace(/\s+/g, ' ').toLowerCase() ||
      !Number.isSafeInteger(item.quantity) || item.quantity < 0 ||
      !Number.isSafeInteger(item.referencePricePaise) || item.referencePricePaise <= 0) {
      throw new RangeError('Invalid stock entry')
    }
    const key = inventoryKey(item)
    if (byId.has(item.id) || keys.has(key)) throw new RangeError('Duplicate stock identity')
    byId.set(item.id, item)
    keys.add(key)
  }
  return byId
}

export function validateCandidate(stock: readonly StockItem[], rupees: number, candidate: Candidate) {
  const target = grossPaise(rupees)
  const byId = indexStock(stock)
  if (!candidate.lines.length || candidate.lines.length > 12) return false
  const seen = new Set<string>()
  let subtotal = 0n
  for (const line of candidate.lines) {
    const item = byId.get(line.id)
    if (!item || seen.has(line.id) || item.productName !== line.productName ||
      item.referencePricePaise !== line.referencePricePaise || !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 || line.quantity > item.quantity) return false
    seen.add(line.id)
    const amount = BigInt(item.referencePricePaise) * BigInt(line.quantity)
    if (amount !== line.lineTotalPaise) return false
    subtotal += amount
  }
  const expected = billTotals(subtotal)
  return expected.finalPaise === target &&
    (Object.keys(expected) as (keyof BillTotals)[]).every(key => expected[key] === candidate[key])
}
