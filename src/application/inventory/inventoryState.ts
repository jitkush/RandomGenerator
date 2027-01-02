import type { Inventory, Receipt } from './inventoryStore'
import { planStock } from '../../domain/stockMerge'
import { fileSha256 } from '../../shared/hash'

export const stale = 'Inventory or approved bills changed. Review again.'
const encode = (value: string) => new TextEncoder().encode(value)
export const digest = (value: string) => fileSha256(encode(value).buffer)

export function snapshot(state: Inventory) {
  const { version, approvedBill, master } = state
  if (!Number.isSafeInteger(version) || version < 0 || !Number.isSafeInteger(version + 1) ||
      !Number.isSafeInteger(approvedBill) || approvedBill < 0 ||
      master.some(row => row.lastApprovedBill !== null && row.lastApprovedBill > approvedBill) ||
      'error' in planStock(master, [], () => '')) throw new Error('Invalid inventory')
  const text = JSON.stringify({ version, approvedBill, master })
  if (encode(text).length > 750 * 1024) throw new Error('Inventory exceeds the 750 KiB limit')
  return text
}

export function checkCurrent(expected: Inventory, current: Inventory) {
  if (current.approvedBill !== expected.approvedBill || current.version !== expected.version ||
      snapshot(current) !== snapshot(expected) ||
      JSON.stringify(current.history) !== JSON.stringify(expected.history)) throw new Error(stale)
}

export function replay(state: Inventory, receipt: Receipt) {
  const prior = state.history.find(event => event.id === receipt.id)
  if (prior && JSON.stringify(prior) !== JSON.stringify(receipt)) throw new Error('Operation ID conflict')
  return prior
}
