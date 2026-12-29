import { BillTable } from '../BillTable'
import { ManualPanel } from '../manual-billing/ManualPanel'
import { workerSearch } from './workerSearch'
import { useEffect, useState, type FormEvent } from 'react'
import type { InventoryStore, SavedBill } from '../stock-upload/inventoryStore'
import { resolveBill, reviewBills } from './billFlow'

type Option = Awaited<ReturnType<typeof reviewBills>>['options'][number]

export function BillPanel({ store }: { store: InventoryStore }) {
  const [manual,setManual] = useState(false)
  const [options, setOptions] = useState<Option[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    const data = new FormData(event.currentTarget)
    const target = Number(data.get('target'))
    try {
      const result = await reviewBills(store, target, undefined, import.meta.env.MODE === 'test' ? undefined : workerSearch)
        setOptions(result.options)
        setMessage(result.status === 'limited' ? 'Search incomplete. Only verified matches are shown.' :
          result.options.length ? 'Review a bill before saving.' : 'No exact match.')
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
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save unconfirmed. Retry the same approval.')
    } finally { setBusy(false) }
  }

  return <section>
    <h2>Single bill</h2>
    {!options.length && <button disabled={busy} onClick={()=>{setMessage('');setManual(!manual)}}>
      {manual?'Automatic bill':'Manual bill'}</button>}
    {manual && <ManualPanel store={store}/>}
    {!manual && !options.length && <form onSubmit={preview}>
      <fieldset disabled={busy}>
        <label>Gross target (₹) <input name="target" type="number" min="1" required /></label>

        <button>Preview bill</button>
      </fieldset>
    </form>}
    <p role="status">{message}</p>
    {options.map((option, i) => <article className="bill-card" key={option.id}>
      <BillTable label={"Option " + (i + 1)} bill={option.bill} />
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
    {rows.map(row => <article className="bill-card" key={row.number}>
      <h3>Bill #{row.number} · {new Date(row.savedAt).toLocaleString()}</h3>
      <BillTable label={"Bill #" + row.number} bill={row.content} />
    </article>)}
  </section>
}
