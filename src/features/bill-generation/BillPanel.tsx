import { workerSearch } from './workerSearch'
import { useEffect, useState, type FormEvent } from 'react'
import type { InventoryStore, SavedBill } from '../stock-upload/inventoryStore'
import type { StockItem } from '../../domain/inventory'
import type { Candidate } from './billValidation'
import { resolveBill, reviewBills, reviewManual } from './billFlow'

function money(amount: bigint) {
  const value = amount < 0n ? -amount : amount
  return (amount < 0n ? '-' : '') + '₹' + (value / 100n) + '.' + String(value % 100n).padStart(2, '0')
}

function Details({ bill }: { bill: Candidate }) {
  return <>
    <ul>{bill.lines.map(line => <li key={line.id}>
      {line.productName} · {line.quantity} × {money(line.lineTotalPaise / BigInt(line.quantity))}
      {' = '}{money(line.lineTotalPaise)}
      {line.lineTotalPaise !== BigInt(line.referencePricePaise) * BigInt(line.quantity) &&
        <> (reference {money(BigInt(line.referencePricePaise))})</>}
    </li>)}</ul>
    <p>Subtotal {money(bill.subtotalPaise)} · CGST {money(bill.cgstPaise)} · SGST {money(bill.sgstPaise)}
      {' · '}Round-off {money(bill.roundOffPaise)} · <strong>Total {money(bill.finalPaise)}</strong></p>
  </>
}

type Option = Awaited<ReturnType<typeof reviewManual>>

export function BillPanel({ store }: { store: InventoryStore }) {
  const [stock, setStock] = useState<readonly StockItem[]>([])
  const [options, setOptions] = useState<Option[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    store.read().then(state => setStock(state.master)).catch(() => setMessage('Inventory unavailable.'))
  }, [store])

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    const data = new FormData(event.currentTarget)
    const target = Number(data.get('target'))
    try {
      if (data.has('manual')) {
        const basket = stock.map((row, i) => ({ ...row, quantity: Number(data.get('q' + i)) }))
          .filter(row => row.quantity !== 0)
        setOptions([await reviewManual(store, target, basket, [{ id: String(data.get('id')),
          unitDeltaPaise: Number(data.get('delta')), customerAgreed: data.has('agreed') }])])
        setMessage('Review the agreed price before saving.')
      } else {
        const result = await reviewBills(store, target, undefined, import.meta.env.MODE === 'test' ? undefined : workerSearch)
        setOptions(result.options)
        setMessage(result.status === 'limited' ? 'Search incomplete. Only verified matches are shown.' :
          result.options.length ? 'Review a bill before saving.' : 'No exact match.')
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not preview bill.')
    } finally { setBusy(false) }
  }

  async function save(option: Option) {
    setBusy(true)
    try {
      let number: number | undefined
      try { number = (await option.approve()).approvedBill }
      catch (error) {
        number = await resolveBill(store, option.id)
        if (!number) throw error
      }
      setOptions([])
      setMessage('Saved bill #' + number)
      setStock((await store.read()).master)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save unconfirmed. Retry the same approval.')
    } finally { setBusy(false) }
  }

  return <section>
    <h2>Single bill</h2>
    {!options.length && <form onSubmit={preview}>
      <fieldset disabled={busy}>
        <label>Gross target (₹) <input name="target" type="number" min="1" required /></label>
        <details>
          <summary>Manual basket and price agreement</summary>
          <label><input name="manual" type="checkbox" /> Use this basket instead of search</label>
          {stock.map((row, i) => <label key={row.id}>{row.productName} · {money(BigInt(row.referencePricePaise))}
            {' · '}{row.quantity} available <input type="number" name={'q' + i} min="0" max={row.quantity} />
          </label>)}
          <label>Adjusted product <select name="id">{stock.map(row =>
            <option key={row.id} value={row.id}>{row.productName} · {money(BigInt(row.referencePricePaise))}</option>)}</select></label>
          <label>Change per unit in paise <select name="delta">{[-100, -50, 50, 100].map(n =>
            <option key={n}>{n}</option>)}</select></label>
          <label><input type="checkbox" name="agreed" /> Customer agreed to this price</label>
        </details>
        <button>Preview bill</button>
      </fieldset>
    </form>}
    <p role="status">{message}</p>
    {options.map((option, i) => <article key={option.id}>
      <Details bill={option.bill} />
      <button disabled={busy} onClick={() => save(option)}>Approve and save option {i + 1}</button>
    </article>)}
    {!!options.length && <button disabled={busy} onClick={() => { setOptions([]); setMessage('Cancelled.') }}>Cancel</button>}
  </section>
}

export function BillHistory({ store }: { store: InventoryStore }) {
  const [rows, setRows] = useState<readonly SavedBill[]>([])
  const [status, setStatus] = useState('Loading…')
  useEffect(() => {
    let active = true
    store.recent().then(bills => {
      if (active) { setRows(bills); setStatus(bills.length ? '' : 'No saved bills in the last seven days.') }
    }).catch(() => { if (active) setStatus('History unavailable. Check your connection.') })
    return () => { active = false }
  }, [store])
  return <section>
    <h2>Bill History</h2>
    <p>Last seven days · Issue GST invoices separately.</p>
    <p role="status">{status}</p>
    {rows.map(row => <article key={row.number}>
      <h3>Bill #{row.number} · {new Date(row.savedAt).toLocaleString()}</h3>
      <Details bill={row.content} />
    </article>)}
  </section>
}
