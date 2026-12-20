import { useEffect, useState } from 'react'
import type { InventoryStore } from './inventoryStore'
import { reviewImport, reviewRestore } from './inventoryFlow'

const sample = 'productName,quantity,referencePrice\nTea,3,20.00\nRice,5,59.50'
type Review = Awaited<ReturnType<typeof reviewImport | typeof reviewRestore>>

export function InventoryPanel({ store }: { store: InventoryStore }) {
  const [review, setReview] = useState<Review>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState<number>()
  const [reason, setReason] = useState('')
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    let active = true
    store.read().then(state => {
      if (active) setVersion(state.version)
    }).catch(() => { if (active) setMessage('Cannot read inventory.') })
    return () => { active = false }
  }, [store])

  useEffect(() => {
    if (version === undefined) return
    let active = true
    reviewRestore(store).then(() => { if (active) { setAvailable(true); setReason('') } })
      .catch(error => {
        if (active) {
          setAvailable(false)
          setReason(error instanceof Error ? error.message : 'Check the backup and connection.')
        }
      })
    return () => { active = false }
  }, [store, version])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setMessage('')
    try {
      await action()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not confirm inventory. Retry safely.')
    } finally {
      setBusy(false)
    }
  }

  async function confirm() {
    if (!review) return
    const receipt = 'apply' in review ? await review.apply() : await review.confirm()
    setAvailable(false)
    setVersion(receipt.to)
    setReview(undefined)
    setMessage(receipt.kind === 'upload' ? 'Sample inventory applied.' : 'Previous inventory restored.')
  }

  return (
    <section aria-labelledby="inventory-title" aria-busy={busy}>
      <h2 id="inventory-title">Inventory recovery � local demo</h2>

      <p>Inventory version {version ?? '.'}</p>
      {!review && <>
        <label>Preview a synthetic CSV
          <input type="file" accept=".csv,text/csv" disabled={busy || version === undefined}
            onChange={event => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void run(async () => setReview(await reviewImport(store, await file.arrayBuffer())))
            }} />
        </label>
        <button disabled={busy || version === undefined} onClick={() => run(async () =>
          setReview(await reviewImport(store, new TextEncoder().encode(sample).buffer)))}>
          Preview sample CSV
        </button>
        <button disabled={busy || !available} onClick={() => run(async () =>
          setReview(await reviewRestore(store)))}>
          Restore Previous Inventory
        </button>
        {!available && <p>{reason}</p>}
      </>}
      {review && <>
        {'preview' in review ? <>
          <h3>Review stock changes</h3>
          {review.preview.issues.map((issue, index) =>
            <p key={index}>Skipped row {issue.row} · {issue.reason}</p>)}
          <ul>{review.preview.changes.map(({ item, before, after }) =>
            <li key={item.id}>{item.productName} � {before}  {after} units</li>)}</ul>
        </> : <>
          <h3>Restore stock from version {review.priorVersion}?</h3>
          <p>This replaces the entire inventory. Upload history remains.</p>
          {review.master.length ? <ul>{review.master.map(row =>
            <li key={row.id}>{row.productName} � {row.referencePricePaise} paise � {row.quantity} units</li>)}
          </ul> : <p>The previous inventory was empty. All uploaded items will be removed.</p>}
        </>}
        <button disabled={busy} onClick={() => run(confirm)}>
          {'apply' in review ? 'Back up and apply' : 'Confirm restore'}
        </button>
        <button disabled={busy} onClick={() => { setReview(undefined); setMessage('Cancelled.') }}>Cancel</button>
      </>}
      <p role="status">{message}</p>
    </section>
  )
}
