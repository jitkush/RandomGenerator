export interface InventoryEntry {
  productName: string
  normalizedName: string
  quantity: number
  referencePricePaise: number
}

export function inventoryKey(entry: InventoryEntry): string {
  return JSON.stringify([entry.normalizedName, entry.referencePricePaise])
}

export type StockItem = Readonly<InventoryEntry & {
  id: string
  lastApprovedBill: number | null
}>
