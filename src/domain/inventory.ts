import type { Pricing } from './pricing'

export interface InventoryEntry {
  pricing?: Pricing
  productName: string
  normalizedName: string
  quantity: number
  referencePricePaise: number
}

export function inventoryKey(entry: InventoryEntry): string {
  const key: (number | string)[] = [entry.normalizedName, entry.referencePricePaise]
  const p = entry.pricing
  if (p) key.push(p.cpPaise, p.extraCostPercent, p.profitPercent)
  return JSON.stringify(key)
}

export type StockItem = Readonly<InventoryEntry & {
  id: string
  lastApprovedBill: number | null
}>
