import { referencePrice } from '../../domain/pricing'
import { inventoryKey, type InventoryEntry, type StockItem } from '../../domain/inventory'

export type StockChange = Readonly<{
  item: StockItem
  status: 'new' | 'updated' | 'unchanged'
  before: number
  added: number
  after: number
}>

function validEntry(entry: InventoryEntry, minimum: number) {
  return typeof entry.productName === 'string' && !!entry.productName.trim()
    && entry.normalizedName === entry.productName.trim().replace(/\s+/g, ' ').toLowerCase()
    && Number.isSafeInteger(entry.referencePricePaise) && entry.referencePricePaise > 0
    && (entry.pricing === undefined || (!!entry.pricing && referencePrice(entry.pricing) === entry.referencePricePaise))
    && Number.isSafeInteger(entry.quantity) && entry.quantity >= minimum
}

function validId(id: string) {
  return typeof id === 'string' && !!id && id.trim() === id
}

// Create once per upload. The generator must be local and must never reserve IDs in storage.
export function createPreviewIds(generate: () => string): (key: string) => string {
  const assigned = new Map<string, string>()
  return key => {
    const existing = assigned.get(key)
    if (existing !== undefined) return existing
    const id = generate()
    assigned.set(key, id)
    return id
  }
}

export function planStock(master: readonly StockItem[], incoming: readonly InventoryEntry[],
  nextId: (key: string) => string): { error: string } | { changes: readonly StockChange[] } {
  const ids = new Set<string>()
  const existing = new Map<string, StockItem>()
  for (const item of master) {
    if (!validEntry(item, 0) || !validId(item.id) || (item.lastApprovedBill !== null &&
      (!Number.isSafeInteger(item.lastApprovedBill) || item.lastApprovedBill < 0))) {
      return { error: 'Invalid master entry' }
    }
    const key = inventoryKey(item)
    if (existing.has(key) || ids.has(item.id)) return { error: 'Duplicate master key or ID' }
    existing.set(key, item)
    ids.add(item.id)
  }

  const additions = new Map<string, InventoryEntry>()
  for (const entry of incoming) {
    if (!validEntry(entry, 1)) return { error: 'Invalid incoming entry' }
    const key = inventoryKey(entry)
    const previous = additions.get(key)
    const quantity = (previous?.quantity ?? 0) + entry.quantity
    if (!Number.isSafeInteger(quantity)) return { error: 'Upload quantity overflow for ' + key }
    additions.set(key, { ...(previous ?? entry), quantity })
  }

  const changes: StockChange[] = []
  for (const [key, item] of existing) {
    const before = item.quantity
    const added = additions.get(key)?.quantity ?? 0
    const after = before + added
    if (!Number.isSafeInteger(after)) return { error: 'Master quantity overflow for ' + key }
    changes.push({ before, added, after, status: added ? 'updated' : 'unchanged',
      item: { ...item, quantity: after } })
    additions.delete(key)
  }

  // Allocate provisional IDs only after all quantities have been checked.
  for (const [key, { productName, normalizedName, referencePricePaise, quantity, pricing }] of additions) {
    let id: string
    try {
      id = nextId(key)
    } catch {
      return { error: 'ID supplier failed' }
    }
    if (!validId(id) || ids.has(id)) return { error: 'Invalid or duplicate new ID' }
    ids.add(id)
    changes.push({ status: 'new', before: 0, added: quantity, after: quantity,
      item: { ...(pricing && { pricing: { ...pricing } }), id, productName, normalizedName, referencePricePaise, quantity, lastApprovedBill: null } })
  }
  return { changes }
}
