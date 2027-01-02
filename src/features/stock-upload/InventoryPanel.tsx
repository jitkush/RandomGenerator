import '../../ui/shared/records.css'
import { useEffect, useRef, useState } from 'react'
import type { InventoryStore } from '../../application/inventory'
import { recordMessages, reviewImport, reviewRestore } from '../../application/inventory'

const sample = 'productName,quantity,cp,extraCostPercent,profitPercent\nTea,3,20.00,0,0\nRice,5,50.00,0,19'
type Review = Awaited<ReturnType<typeof reviewImport | typeof reviewRestore>>

function rupees(paise: number) {
  const digits = String(paise).padStart(3, '0')
  return '₹' + digits.slice(0, -2) + '.' + digits.slice(-2)
}

export function InventoryPanel({ store }: { store: InventoryStore }) {
  const [review, setReview] = useState<Review>()
  const [message, setMessage] = useState('')
  const selection = useRef<symbol | null>(null)
  const [loadingFile, setLoadingFile] = useState(false)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState<number>()
  const [reason, setReason] = useState('')
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    let active = true
    store.read().then(state => {
      if (active) setVersion(state.version)
    }).catch(() => { if (active) setMessage('Cannot read inventory.') })
    return () => { active = false; selection.current = null }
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

  function cancel() {
    selection.current = null
    setLoadingFile(false)
    setReview(undefined)
    setMessage('Cancelled.')
  }

  async function previewFile(file: File) {
    const request = Symbol()
    selection.current = request
    setLoadingFile(true)
    setMessage('')
    try {
      const bytes = await file.arrayBuffer()
      if (selection.current !== request) return
      const next = await reviewImport(store, bytes)
      if (selection.current === request) setReview(next)
    } catch (error) {
      if (selection.current === request) {
        setMessage(error instanceof Error ? error.message : 'Could not preview CSV.')
      }
    } finally {
      if (selection.current === request) setLoadingFile(false)
    }
  }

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
    setMessage(receipt.kind === 'upload' ? 'Inventory applied.' : 'Previous inventory restored.')
  }

  return (
    <section className="stock-panel" aria-labelledby="inventory-title" aria-busy={busy || loadingFile}>
      <header className="stock-heading">
        <h2 id="inventory-title">Stock</h2>
        <span>Inventory version {version ?? '…'}</span>
      </header>
      {!review && <>
        <div className="stock-block">
          <h3>Upload stock</h3>
          <p>Choose a CSV to review the rows and calculated prices before applying changes.</p>
          <a href="/inventory-template.csv" download>Download CSV template</a>
          <label className="stock-file">Choose stock CSV
            <input type="file" accept=".csv,text/csv" disabled={busy || version === undefined}
              onChange={event => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) void previewFile(file)
              }} />
          </label>
          {loadingFile && <button onClick={cancel}>Cancel</button>}
          <button disabled={busy || loadingFile || version === undefined} onClick={() => run(async () =>
            setReview(await reviewImport(store, new TextEncoder().encode(sample).buffer)))}>
            Preview sample CSV
          </button>
        </div>
        <div className="stock-block">
          <h3>Inventory recovery</h3>
          <button disabled={busy || loadingFile || !available} onClick={() => run(async () =>
            setReview(await reviewRestore(store)))}>
            Restore Previous Inventory
          </button>
          {!available && <p>{reason}</p>}
        </div>
      </>}
      {review && <>
        {'preview' in review ? <>
          <h3>Review stock changes</h3>
          {recordMessages(review.preview.issues).map(message => <p className="stock-issue" key={message}>{message} (skipped)</p>)}
          <div className="record-scroll" role="region" aria-label="Stock preview" tabIndex={0}>
            <table className="record-grid" aria-label="Parsed CSV">
              <thead><tr>{['Product Name', 'CP', 'Extra Cost %', 'Profit %', 'Reference Price', 'Quantity'].map(
                label => <th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>{review.preview.rows.map(row => <tr key={row.row}>
                <td>{row.productName}</td>
                <td>{row.pricing && rupees(row.pricing.cpPaise)}</td>
                <td>{row.pricing?.extraCostPercent}</td>
                <td>{row.pricing?.profitPercent}</td>
                <td>{rupees(row.referencePricePaise)}</td>
                <td>{row.quantity}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </> : <>
          <h3>Restore stock from version {review.priorVersion}?</h3>
          <p>This replaces the entire inventory. Upload history remains.</p>
          {review.master.length ? <ul>{review.master.map(row =>
            <li key={row.id}>{row.productName} · {rupees(row.referencePricePaise)} · {row.quantity} units</li>)}
          </ul> : <p>The previous inventory was empty. All uploaded items will be removed.</p>}
        </>}
        <button disabled={busy} onClick={() => run(confirm)}>
          {'apply' in review ? 'Back up and apply' : 'Confirm restore'}
        </button>
        <button disabled={busy} onClick={cancel}>Cancel</button>
      </>}
      <p className="stock-status" role="status">{message}</p>
    </section>
  )
}
