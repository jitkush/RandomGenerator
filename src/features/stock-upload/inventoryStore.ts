import type { StockItem } from '../../domain/inventory'
import type { Candidate } from '../bill-generation/billValidation'

type Operation = Readonly<{ id: string, from: number, to: number, approvedBill: number }>
export type StockReceipt = Operation & Readonly<{
  kind: 'upload' | 'restore'
  uploadId: string
  backupKey: string
  sha256: string
  backupDigest: string
  resultDigest: string
}>
export type BillReceipt = Operation & Readonly<{ kind: 'bill', fingerprint: string }>
export type Receipt = StockReceipt | BillReceipt
export type SavedBill = Readonly<{ number: number, savedAt: number, content: Candidate }>
export type Inventory = Readonly<{
  version: number
  approvedBill: number
  master: readonly StockItem[]
  history: readonly Receipt[]
}>

export const week = 7 * 24 * 60 * 60 * 1000
export const emptyInventory: Inventory = { version: 0, approvedBill: 0, master: [], history: [] }
export const serialize = (value: unknown) => JSON.stringify(value, (_, field) =>
  typeof field === 'bigint' ? field.toString() : field)

export function bounded(value: unknown) {
  const text = serialize(value)
  if (new TextEncoder().encode(text).length > 750 * 1024) {
    throw new Error('Inventory or history exceeds the 750 KiB limit. Stop and review storage capacity.')
  }
  return text
}

export type Decide = (current: Inventory, backup?: string) =>
  { receipt: Receipt, next?: Inventory, bill?: Candidate }

export interface InventoryStore {
  read(): Promise<Inventory>
  saveOnce(key: string, snapshot: string): Promise<void>
  backup(key: string): Promise<string | undefined>
  transact(key: string | null, decide: Decide): Promise<Receipt>
  recent(): Promise<readonly SavedBill[]>
  prune(): Promise<number>
}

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
