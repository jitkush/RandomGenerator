import { bounded, emptyInventory, week, type Decide, type Inventory, type InventoryStore, type SavedBill } from '../../application/inventory'

// Session-only adapter. The injected clock represents authoritative time in tests.
export class MemoryInventory implements InventoryStore {
  private head: Inventory
  private snapshots = new Map<string, string>()
  private bills = new Map<number, SavedBill>()
  private now: () => number

  constructor(initial: Inventory = emptyInventory, now = Date.now) {
    this.head = structuredClone(initial)
    this.now = now
  }

  async read() { return structuredClone(this.head) }

  async saveOnce(key: string, snapshot: string) {
    const previous = this.snapshots.get(key)
    if (previous !== undefined && previous !== snapshot) throw new Error('Backup ID conflict')
    this.snapshots.set(key, snapshot)
  }

  async backup(key: string) { return this.snapshots.get(key) }

  async transact(key: string | null, decide: Decide) {
    const { next, receipt, bill } = decide(structuredClone(this.head), key ? this.snapshots.get(key) : undefined)
    if (next) {
      bounded(next)
      if (bill) bounded(bill)
      const copy = structuredClone(next)
      if (bill) this.bills.set(next.approvedBill, { number: next.approvedBill,
        savedAt: this.now(), content: structuredClone(bill) })
      this.head = copy
    }
    return structuredClone(receipt)
  }

  async recent() {
    const cutoff = this.now() - week
    return structuredClone([...this.bills.values()].filter(b => b.savedAt > cutoff).reverse())
  }

  async prune() {
    const cutoff = this.now() - week
    let removed = 0
    for (const [number, bill] of this.bills) {
      if (bill.savedAt <= cutoff && this.bills.delete(number) && ++removed === 50) break
    }
    return removed
  }
}
