import { recommendBills } from './candidateSearch'
import { validateCandidate, type Candidate } from './billValidation'
import { previewManual, type PriceChange, type SelectedLine } from './priceAdjustment'
import { bounded, serialize, type Inventory, type InventoryStore, type BillReceipt } from '../stock-upload/inventoryStore'
import { checkCurrent, digest, replay, snapshot } from '../stock-upload/inventoryFlow'

function prepare(store: InventoryStore, before: Inventory, bill: Candidate,
  verify: (state: Inventory) => Candidate) {
  const id = crypto.randomUUID()
  const reviewed = bounded(bill)
  const fingerprint = digest(reviewed)
  async function approve() {
    const receipt: BillReceipt = { id, from: before.version, to: before.version + 1,
      approvedBill: before.approvedBill + 1, kind: 'bill', fingerprint: await fingerprint }
    return store.transact(null, current => {
      const prior = replay(current, receipt)
      if (prior) return { receipt: prior }
      checkCurrent(before, current)
      const checked = verify(current)
      if (serialize(checked) !== reviewed) throw new Error('Bill changed. Review again.')
      const used = new Map(checked.lines.map(line => [line.id, line.quantity]))
      const master = current.master.map(item => {
        const quantity = used.get(item.id)
        return quantity ? { ...item, quantity: item.quantity - quantity,
          lastApprovedBill: receipt.approvedBill } : item
      })
      const next = { version: receipt.to, approvedBill: receipt.approvedBill,
        master, history: [...current.history, receipt] }
      snapshot(next)
      return { next, receipt, bill: checked }
    })
  }
  // This handle retains its operation ID across retries, even after content expiry.
  return { id, bill: structuredClone(bill), approve }
}

export async function reviewBills(store: InventoryStore, target: number, budget = 100_000,
  search?: typeof import('./workerSearch').workerSearch) {
  const before = await store.read()
  snapshot(before)
  const result = search ? await search(before, target, budget)
    : recommendBills(before.master, target, before.approvedBill, budget)
  if (search) checkCurrent(before, await store.read())
  for (const candidate of result.recommendations) {
    if (!validateCandidate(before.master, target, candidate)) throw new Error('Invalid bill')
  }
  const options = result.recommendations.map(candidate => prepare(store, before, candidate, current => {
    if (!validateCandidate(current.master, target, candidate)) throw new Error('Invalid bill')
    // Verify the selected result against the same staged policy, even for worker output.
    const allowed = recommendBills(current.master, target, current.approvedBill, budget).recommendations
      .find(option => serialize(option) === serialize(candidate))
    if (!allowed) throw new Error('Bill is outside the current search priority. Review again.')
    return allowed
  }))
  return { options, suggestion: result.suggestion, master: before.master, status: result.status, version: before.version,
    hasStock: before.master.some(item => item.quantity > 0) }
}

export async function reviewManual(store: InventoryStore, target: number,
  basket: readonly SelectedLine[], changes: readonly PriceChange[]) {
  const selected = structuredClone(basket)
  const agreed = structuredClone(changes)
  const before = await store.read()
  snapshot(before)
  const check = (state: Inventory) => {
    const result = previewManual(state.master, selected, target, agreed)
    if (result.status === 'invalid') throw new Error(result.error)
    if (!result.eligible) throw new Error('Target mismatch. Actual final paise: ' + result.finalPaise)
    return result
  }
  return prepare(store, before, check(before), check)
}

export async function resolveBill(store: InventoryStore, id: string) {
  const state = await store.read()
  return state.history.find(event => event.kind === 'bill' && event.id === id)?.approvedBill
}
