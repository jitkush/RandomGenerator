import { grossPaise, subtotalGuide } from './billMath'
import { formatPrice } from '../../domain/pricing'
import { manualDraft, type Draft } from './manualDraft'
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
    <p>Subtotal difference (actual - guide) {signed(bill.subtotalPaise - subtotalGuide(target))}</p>
    <p>Gross difference (total - target) {signed(bill.finalPaise - target)}</p>
  </>
}

function Details({ bill, projected = false }: { bill: Candidate, projected?: boolean }) {
  return <>
    <ul>{bill.lines.map(line => <li key={line.id}>
      {line.productName} · {line.quantity} x {projected && 'proposed unit price '}{money(line.lineTotalPaise / BigInt(line.quantity))}
      {' = '}{money(line.lineTotalPaise)}
      {(projected || line.lineTotalPaise !== BigInt(line.referencePricePaise) * BigInt(line.quantity)) &&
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
  const [pending, setPending] = useState<Awaited<ReturnType<typeof reviewBills>>>()
  const [proposal, setProposal] = useState<Draft>()
  const [agreed, setAgreed] = useState(false)
  const [gross, setGross] = useState('')
  const target = Number(gross)
  const valid = /^\d+$/.test(gross) && Number.isSafeInteger(target) && target > 0
  const selected = (id: string) => Number(draft[id]?.quantity) > 0
  const count = stock?.filter(row => selected(row.id)).length ?? 0
  const live = manual && valid && stock ? manualDraft(stock, target, draft, agreed) : undefined

  function update(id: string, change: Draft[string]) {
    setAgreed(false)
    setMessage('')
    setPending(undefined)
    setProposal(undefined)
    setDraft(previous => ({ ...previous, [id]: { ...previous[id], ...change } }))
  }

  function quantities(result: Awaited<ReturnType<typeof reviewBills>>): Draft | undefined {
    const lines = result.options[0]?.bill.lines
    return lines ? Object.fromEntries(lines.map(l => [l.id, { quantity: String(l.quantity) }]))
      : result.suggestion?.draft
  }
  const proposedRows = pending && quantities(pending)

  const projection = pending && proposedRows && manualDraft(pending.master, target, proposedRows, false)

  function populate(result: Awaited<ReturnType<typeof reviewBills>>) {
    const lines = result.options[0]?.bill.lines
    const proposed = quantities(result)
    if (!proposed) {
      setMessage(result.hasStock ? 'No suggestion available. Enter quantities manually.' : emptyStock)
      return
    }
    setPending(undefined)
    const edited = Object.values(draft).some(row => row.price || row.quantity)
    const merged = { ...draft }
    let slots = 12 - count
    for (const [id, row] of Object.entries(proposed)) {
      if (slots > 0 && !merged[id]?.quantity) {
        merged[id] = { ...merged[id], quantity: row.quantity }
        slots--
      }
    }
    setDraft(merged)
    setStock(result.master)
    setManual(true)
    setAgreed(false)
    const offer = !edited && !lines && result.suggestion?.adjusted
    setProposal(offer ? proposed : undefined)
    const prefix = result.status === 'limited' ? 'Search incomplete. ' : ''
    setMessage(prefix + (edited ? 'Kept your edits. Check quantities and differences.' :
      lines || result.suggestion?.exact ? 'Exact quantities suggested. Review before saving.' :
      offer ? 'Review the suggested quantities. Optional price changes require customer agreement.' :
      'Editable estimate only. Check the difference and edit quantities or prices.'))
  }

  async function suggest() {
    setBusy(true)
    setAgreed(false)
    setProposal(undefined)
    try {
      const result = await reviewBills(store, target, undefined, import.meta.env.MODE === 'test' ? undefined : workerSearch)
      if (!result.hasStock) {
        setStock(result.master)
        setMessage(emptyStock)
        return
      }
      setStock(result.master)
      setPending(result)
      setMessage(result.status === 'limited' ? 'Search incomplete. Check the proposed quantities.' :
        result.options.length ? 'Exact match found. Review the proposed quantities.' : 'Review the editable estimate.')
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
        if (result.hasStock && !result.options.length) {
          setPending(result)
          setStock(result.master)
          setManual(true)
          setAgreed(false)
          setMessage(result.status === 'limited' ? 'Search incomplete. An editable estimate is available.' :
            'No exact match. An editable estimate is available.')
          return
        }
        setMessage(!result.hasStock ? emptyStock : result.status === 'limited' ? 'Search incomplete. Only verified matches are shown.' :
          result.options.length ? 'Review a bill before saving.' : 'No exact match.')
      }
    } catch (error) {
      setMessage(error instanceof Error ? 'Preview failed. ' + error.message + ' Please retry.' : 'Could not preview bill. Please retry.')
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
      setPending(undefined)
      setProposal(undefined)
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
    <p role="status">{busy ? 'Working on your bill…' : message}</p>
    {valid && <p>Target taxable subtotal (guide) {money(subtotalGuide(grossPaise(target)))}</p>}
    {!options.length && <form onSubmit={preview}>
      <fieldset disabled={busy}>
        <label>Gross target (₹) <input name="target" inputMode="numeric" required value={gross}
          onChange={e => { setGross(e.target.value); setPending(undefined); setProposal(undefined); setAgreed(false); setMessage('') }} /></label>
        {gross && !valid && <p>Enter a positive whole-rupee target.</p>}
        {valid && <label><input type="checkbox" checked={manual}
          onChange={e => { setManual(e.target.checked); setPending(undefined); setProposal(undefined); setAgreed(false); setMessage('') }} /> Manual basket</label>}
        {manual && valid && empty && <p>{emptyStock}</p>}
        {live && stock && !empty && <>
          <p aria-live="polite">{count} of 12 products selected · {stock.length} inventory rows
            {count >= 12 && ' · Deselect a product to choose another.'}</p>
          {projection?.error && <p role="alert">{projection.error} Retry the preview.</p>}
          {projection?.result && <aside aria-label="Proposed basket">
            <h3>Proposed basket</h3>
            <p>Projection only. No changes applied.</p>
            <Details bill={projection.result} projected />
            <Differences bill={projection.result} target={grossPaise(target)} />
            {projection.result.finalPaise !== grossPaise(target) && <p>Edit this estimate to reach the target before saving.</p>}
            {Object.values(draft).some(row => row.price || row.quantity)
              ? <p>Only empty slots receive quantities. Your edits stay, so your totals may differ.</p>
              : !!projection.changes.length && <p>Apply quantities first. Suggested prices require a separate action and customer agreement.</p>}
          </aside>}
          <button type="button" disabled={!stock.length || count >= 12}
            onClick={() => pending ? populate(pending) : suggest()}>
            {pending ? 'Apply suggested quantities' : 'Suggest quantities'}</button>
          <button type="button" onClick={() => { setPending(undefined); setProposal(undefined); setDraft({}); setAgreed(false); setMessage('') }}>Clear basket</button>
          {proposal && <aside>
            <p>Optional selling prices for an exact total</p>
            <ul>{stock.filter(s => proposal[s.id]?.price).map(s => <li key={s.id}>
              {s.productName} ₹{formatPrice(s.referencePricePaise)} → ₹{proposal[s.id].price}
            </li>)}</ul>
            <button type="button" onClick={() => {
              setDraft(proposal)
              setProposal(undefined)
              setAgreed(false)
              setMessage('Suggested selling prices applied to this draft only. Confirm customer agreement before review.')
            }}>Use suggested selling prices</button>
          </aside>}
          <p>Choose a product or enter its quantity. Leave selling price blank to use the reference price.</p>
          <div className="manual-lines">{stock.map(row => {
            const entry = draft[row.id]
            const active = selected(row.id)
            const locked = !row.quantity || (!active && count >= 12)
            return <div key={row.id} className="manual-line">
              <div><label><input type="checkbox" aria-label={'Select ' + row.productName}
                checked={active} disabled={locked}
                onChange={e => update(row.id, { quantity: e.target.checked ? '1' : '' })} />
                <strong>{row.productName}</strong></label> · {row.quantity} available
                <br />Reference ₹{formatPrice(row.referencePricePaise)}
                {row.pricing ? <> · CP ₹{formatPrice(row.pricing.cpPaise)} · {row.pricing.extraCostPercent}% + {row.pricing.profitPercent}%</> : ' · CP unknown'}
              </div>
              <label>Quantity<input aria-label={'Quantity for ' + row.productName} inputMode="numeric"
                onFocus={e => e.currentTarget.select()} disabled={locked} value={entry?.quantity ?? ''}
                onChange={e => update(row.id, { quantity: e.target.value })} /></label>
              <label>Selling ₹<input aria-label={'Selling price for ' + row.productName} inputMode="decimal"
                type="text" autoComplete="off" disabled={locked}
                onFocus={e => e.currentTarget.select()}
                placeholder="Reference" value={entry?.price ?? formatPrice(row.referencePricePaise)}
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
  const [status, setStatus] = useState('Loading.')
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
