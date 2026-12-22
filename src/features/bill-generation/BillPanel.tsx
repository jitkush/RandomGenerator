import { grossPaise, subtotalGuide } from './billMath'
import { formatPrice } from '../../domain/pricing'
import { manualDraft, nearestSingle, type Draft } from './manualDraft'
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

function Differences({ bill, target }: { bill: Candidate, target: bigint }) {
  const signed = (n: bigint) => (n > 0n ? '+' : '') + money(n)
  return <>
    <p>Subtotal difference (actual − guide) {signed(bill.subtotalPaise - subtotalGuide(target))}</p>
    <p>Gross difference (total − target) {signed(bill.finalPaise - target)}</p>
  </>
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

const emptyStock = 'Inventory is empty. Upload stock first.'

type Option = Awaited<ReturnType<typeof reviewManual>>

export function BillPanel({ store }: { store: InventoryStore }) {
  const [stock, setStock] = useState<readonly StockItem[]>()
  const empty = stock !== undefined && !stock.some(item => item.quantity > 0)
  const [options, setOptions] = useState<Option[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    store.read().then(state => setStock(state.master)).catch(() => setMessage('Inventory unavailable.'))
  }, [store])

  const [manual, setManual] = useState(false)
  const [draft, setDraft] = useState<Draft>({})
  const [agreed, setAgreed] = useState(false)
  const [gross, setGross] = useState('')
  const target = Number(gross)
  const valid = /^\d+$/.test(gross) && Number.isSafeInteger(target) && target > 0
  const live = manual && valid && stock ? manualDraft(stock, target, draft, agreed) : undefined

  function update(id: string, change: Draft[string]) {
    setAgreed(false)
    setMessage('')
    setDraft({ ...draft, [id]: { ...draft[id], ...change } })
  }

  async function suggest() {
    setBusy(true)
    setAgreed(false)
    try {
      const result = await reviewBills(store, target, undefined, import.meta.env.MODE === 'test' ? undefined : workerSearch)
      const fresh = await store.read()
      if (fresh.version !== result.version) throw new Error('Stale suggestion')
      setStock(fresh.master)
      const lines = result.options[0]?.bill.lines
      setDraft(lines ? Object.fromEntries(lines.map(line => [line.id, { quantity: String(line.quantity) }]))
        : result.status === 'limited' ? {} : nearestSingle(fresh.master, target))
      setMessage(result.status === 'limited' ? 'Search incomplete. No further priority was tried.' : lines ? 'Suggested an exact match. Review quantities.' :
        'Single-product estimate only. Check the difference before review.')
    } catch { setMessage('Could not suggest quantities. Check stock and try again.') }
    finally { setBusy(false) }
  }

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setOptions([])
    try {
      if (manual) {
        if (!live?.result?.eligible) return
        setOptions([await reviewManual(store, target, live.basket, live.changes)])
        setMessage('Review selling prices and quantities before saving.')
      } else {
        const result = await reviewBills(store, target, undefined, import.meta.env.MODE === 'test' ? undefined : workerSearch)
        setOptions(result.options)
        setMessage(!result.hasStock ? emptyStock : result.status === 'limited' ? 'Search incomplete. Only verified matches are shown.' :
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
      setDraft({})
      setGross('')
      setAgreed(false)
      setManual(false)
      setMessage('Saved bill #' + number)
      setStock((await store.read()).master)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save unconfirmed. Retry the same approval.')
    } finally { setBusy(false) }
  }

  return <section>
    <h2>Single bill</h2>
    {valid && <p>Target taxable subtotal (guide) {money(subtotalGuide(grossPaise(target)))}</p>}
    {!options.length && <form onSubmit={preview}>
      <fieldset disabled={busy}>
        <label>Gross target (₹) <input name="target" inputMode="numeric" required value={gross}
          onChange={e => { setGross(e.target.value); setAgreed(false); setMessage('') }} /></label>
        {gross && !valid && <p>Enter a positive whole-rupee target.</p>}
        {valid && <label><input type="checkbox" checked={manual}
          onChange={e => { setManual(e.target.checked); setAgreed(false); setMessage('') }} /> Manual basket</label>}
        {manual && valid && empty && <p>{emptyStock}</p>}
        {live && stock && !empty && <>
          <button type="button" disabled={!!Object.keys(draft).length || !stock.length} onClick={suggest}>
            Suggest quantities</button>
          <button type="button" onClick={() => { setDraft({}); setAgreed(false); setMessage('') }}>Clear basket</button>
          <p>Leave selling price blank to use the reference price.</p>
          <div className="manual-lines">{stock.map(row => {
            const entry = draft[row.id]
            return <div key={row.id} className="manual-line">
              <div><strong>{row.productName}</strong> · {row.quantity} available
                <br />Reference ₹{formatPrice(row.referencePricePaise)}
                {row.pricing ? <> · CP ₹{formatPrice(row.pricing.cpPaise)} · {row.pricing.extraCostPercent}% + {row.pricing.profitPercent}%</> : ' · CP unknown'}
              </div>
              <label>Quantity<input aria-label={'Quantity for ' + row.productName} inputMode="numeric"
                disabled={!row.quantity} value={entry?.quantity ?? ''}
                onChange={e => update(row.id, { quantity: e.target.value })} /></label>
              <label>Selling ₹<input aria-label={'Selling price for ' + row.productName} inputMode="decimal"
                disabled={!row.quantity} placeholder={formatPrice(row.referencePricePaise)} value={entry?.price ?? ''}
                onChange={e => update(row.id, { price: e.target.value })} /></label>
            </div>
          })}</div>
          <div aria-live="polite">{live.error || (live.result && <>
            <Details bill={live.result} />
            <Differences bill={live.result} target={live.result.targetPaise} />
            {!!live.changes.length && <label><input type="checkbox" checked={agreed}
              onChange={e => setAgreed(e.target.checked)} /> Customer agreed to all custom prices</label>}
          </>)}</div>
        </>}
        <button disabled={!valid || (manual && !live?.result?.eligible)}>Preview bill</button>
      </fieldset>
    </form>}
    <p role="status">{message}</p>
    {options.map((option, i) => <article key={option.id}>
      <Details bill={option.bill} />
      <Differences bill={option.bill} target={grossPaise(target)} />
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
