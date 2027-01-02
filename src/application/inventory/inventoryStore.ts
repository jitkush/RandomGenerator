import type { StockItem } from '../../domain/inventory'
import type { Candidate } from '../../domain/billing'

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
