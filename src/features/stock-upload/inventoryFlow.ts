import { previewCsv } from './csvPreview'
import type { Inventory, InventoryStore, Receipt, StockReceipt } from './inventoryStore'
import { createPreviewIds, planStock } from './stockMerge'
import { fileSha256 } from './uploadPreview'
import type { UploadPreview } from './uploadPreview'

// Summarize only for display. Approval still depends on every parser issue.
export function recordMessages(issues: UploadPreview['issues']) {
  const messages = new Map<number, string>()
  for (const { row, field, reason } of issues) {
    if (messages.has(row)) continue
    const label = row === 1 ? 'Row 1' : 'Invalid record (row ' + row + ')'
    messages.set(row, label + ': ' + (field ? field + ' - ' : '') + reason)
  }
  return [...messages.values()]
}

const stale = 'Inventory or approved bills changed. Review again.'
const damaged = 'Cannot verify the backup. Stop and check its integrity before retrying.'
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

function recover(text: string) {
  const state = JSON.parse(text)
  if (snapshot(state) !== text) throw new Error(damaged)
  return state.master as Inventory['master']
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

function publish(store: InventoryStore, before: Inventory, master: Inventory['master'],
  receipt: StockReceipt, verified: string) {
  return store.transact(receipt.backupKey, (current, backup) => {
    const prior = replay(current, receipt)
    if (prior) return { receipt: prior }
    checkCurrent(before, current)
    if (backup !== verified) throw new Error(damaged)
    if (receipt.kind === 'restore') requireLatest(current, receipt.uploadId)
    else if (current.history.some(event => event.kind === 'upload' && event.sha256 === receipt.sha256)) {
      throw new Error('Identical file already applied')
    }
    const next = { ...current, master, version: receipt.to, history: [...current.history, receipt] }
    return { next, receipt }
  })
}

export async function reviewImport(store: InventoryStore, bytes: ArrayBuffer,
  generate: () => string = () => crypto.randomUUID()) {
  const input = bytes.slice(0)
  const before = await store.read()
  const saved = snapshot(before)
  const nextId = createPreviewIds(generate)
  const preview = (state: Inventory) => previewCsv(input, {
    master: state.master, version: String(state.version),
    history: state.history.filter((event): event is StockReceipt => event.kind === 'upload')
      .map(event => ({ status: 'applied' as const, sha256: event.sha256 })),
  }, nextId)
  const plan = await preview(before)
  if (!plan.eligibleForApproval) {
    throw new Error([...plan.errors, ...recordMessages(plan.issues)].join('. ') || 'Invalid CSV')
  }
  const id = generate()
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new Error('Missing operation ID')
  const backupKey = `inventoryBackups/master_bkp_${Date.now()}_${id}`
  const master = plan.changes.map(change => change.item)
  const to = before.version + 1
  const receipt: StockReceipt = { id, kind: 'upload', uploadId: id, backupKey, sha256: plan.sha256,
    from: before.version, to, approvedBill: before.approvedBill, backupDigest: await digest(saved),
    resultDigest: await digest(snapshot({ ...before, master, version: to })) }

  async function apply() {
    const fresh = await store.read()
    const prior = replay(fresh, receipt)
    if (prior) return prior
    checkCurrent(before, fresh)
    if (JSON.stringify(await preview(fresh)) !== JSON.stringify(plan)) throw new Error(stale)
    try {
      await store.saveOnce(backupKey, saved)
      const copy = await store.backup(backupKey)
      if (copy !== saved) throw new Error(damaged)
      recover(copy)
    } catch {
      throw new Error('Backup failed. Check storage and connection, then retry. Stock was not applied.')
    }
    return publish(store, before, master, receipt, saved)
  }
  return { preview: structuredClone(plan), apply }
}

function requireLatest(state: Inventory, uploadId?: string) {
  const last = state.history.at(-1)
  if (last?.kind === 'bill') throw new Error('A saved bill prevents restoration. Review current inventory.')
  if (last?.kind !== 'upload' || (uploadId && last.id !== uploadId)) {
    throw new Error('No upload is available to restore.')
  }
  if (state.approvedBill !== last.approvedBill || state.version !== last.to) throw new Error(stale)
  return last
}

export async function reviewRestore(store: InventoryStore, id: string = crypto.randomUUID()) {
  const before = await store.read()
  const upload = requireLatest(before)
  if (!id.trim() || before.history.some(event => event.id === id)) throw new Error('Invalid operation ID')
  if (await digest(snapshot(before)) !== upload.resultDigest) throw new Error(stale)
  const saved = await store.backup(upload.backupKey)
  if (!saved || await digest(saved) !== upload.backupDigest) throw new Error(damaged)
  const master = recover(saved)
  if (snapshot({ ...before, version: upload.from, master }) !== saved) throw new Error(damaged)
  const to = before.version + 1
  const receipt: StockReceipt = { ...upload, id, kind: 'restore', from: before.version, to,
    resultDigest: await digest(snapshot({ ...before, master, version: to })) }
  return { version: before.version, priorVersion: upload.from, master: structuredClone(master),
    confirm: () => publish(store, before, master, receipt, saved) }
}
