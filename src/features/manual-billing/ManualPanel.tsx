import { useEffect, useState } from 'react'
import type { InventoryStore, Inventory } from '../stock-upload/inventoryStore'
import { resolveBill } from '../bill-generation/billFlow'
import { assess, complete, manualApproval, type Selection, type PickLine } from './manual'

const money = (n: bigint) => {
  const v = n < 0n ? -n : n
  return (n < 0n ? '-' : '') + '₹' + v/100n + '.' + String(v%100n).padStart(2,'0')
}
function parse(s:string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(s)) return NaN
  const [a,b=''] = s.split('.')
  return Number(a+b.padEnd(2,'0'))
}
type Draft = Record<string,{selected?:boolean,qty?:string,price?:string}>
export function ManualPanel({store}:{store:InventoryStore}) {
  const [state,setState] = useState<Inventory>()
  const [draft,setDraft] = useState<Draft>({})
  const [target,setTarget] = useState('')
  const [consent,setConsent] = useState(false)
  const [message,setMessage] = useState('')
  const [result,setResult] = useState<ReturnType<typeof complete>>()
  const [pending,setPending] = useState<ReturnType<typeof manualApproval>>()
  const [busy,setBusy] = useState(false)
  useEffect(()=>{
    let active = true
    store.read().then(s=>{ if(active) setState(s) }).catch(()=>setMessage('Cannot load stock. Reopen manual billing.'))
    return ()=>{active=false}
  },[store])
  if (!state) return <p role="status">{message || 'Loading stock…'}</p>
  const before = state
  const gross = Number(target)
  const basket: Selection[] = state.master.flatMap(row=>{
    const d = draft[row.id]
    return !d?.selected ? [] : [{ productId:row.id,productName:row.productName,
      qty:d.qty ? Number(d.qty) || NaN : 0,price:d.price ? parse(d.price) : row.referencePricePaise }]
  })
  const picks = basket.map(({productId,qty,price})=>({id:productId,quantity:qty,salePricePaise:price}))
  function preview(){
    try { return assess(before,gross,picks) }
    catch(e) { return e instanceof Error ? e.message : 'Check your entries.' }
  }
  const review = preview()
  function reset(){
    setConsent(false)
    setResult(undefined)
    setMessage('')
  }
  function apply(lines: PickLine[]){
    const next = {...draft}
    for (const line of lines) next[line.id]={...next[line.id],selected:true,qty:String(line.quantity)}
    setDraft(next)
    reset()
  }
  async function save(){
    setBusy(true)
    try {
      const approval = pending ?? manualApproval(store,before,gross,picks,consent)
      setPending(approval)
      let number
      try { number = (await approval.approve()).approvedBill }
      catch (error) {
        number = await resolveBill(store,approval.id)
        if (!number) throw error
      }
      setPending(undefined)
      setDraft({})
      setTarget('')
      reset()
      setMessage('Saved bill #'+number)
      setState(undefined)
      setState(await store.read())
    } catch(e) { setMessage(e instanceof Error ? e.message : 'Save unconfirmed. Retry the same approval.') }
    finally { setBusy(false) }
  }
  return <section>
    <h3>Manual bill</h3>
    <fieldset disabled={busy || !!pending}>
      <label>Gross target (₹, including GST) <input type="number" min="1" value={target}
        onChange={e=>{reset();setTarget(e.target.value)}} /></label>
      {typeof review === 'string' ? <p>{review}</p> : <>
        <p aria-live="polite">Net target {money(review.net)} · Subtotal {money(review.bill.subtotalPaise)} ·
          Remaining (target minus subtotal) {money(review.diff)}</p>
        <p>CGST {money(review.bill.cgstPaise)} · SGST {money(review.bill.sgstPaise)} ·
          Round-off {money(review.bill.roundOffPaise)} · Total {money(review.bill.finalPaise)}</p>
        <button disabled={review.diff<=0n} onClick={()=>{
          try {setResult(complete(before,gross,picks))}
          catch {setMessage('Could not search. Check stock and target.')}
        }}>Suggest remaining quantities</button>
        {result && <div>
          <p>{result.status==='limited'?'Search incomplete. ':''}{result.options.some(o=>o.diff===0n)?'Exact net match available.':'Closest observed options.'}
            {!result.options.length && ' No additions found. Edit the basket.'}</p>
          {result.options.map((o,i)=><p key={i}>
            {o.lines.map(l=>before.master.find(r=>r.id===l.id)?.productName+' × '+l.quantity+' at '+money(BigInt(l.salePricePaise))).join(', ')}
            {' · Remaining '+money(o.diff)+' '}
            <button onClick={()=>apply(o.lines)}>Apply quantities {i+1}</button>
          </p>)}
        </div>}
      </>}
      <p>Choose up to 12 products. Select a product with blank quantity to include its stock in search. With no selection, search all stock. Blank prices use reference prices.</p>
      {before.master.map(row=>{
        const d=draft[row.id] ?? {}
        const edit=(change:Draft[string])=>{reset();setDraft({...draft,[row.id]:{...d,...change}})}
        return <fieldset key={row.id} disabled={!row.quantity}>
          <legend>{row.productName} · {row.quantity} available · Reference {money(BigInt(row.referencePricePaise))}</legend>
          <label><input type="checkbox" checked={!!d.selected}
            onChange={e=>edit({selected:e.target.checked,qty:'',price:''})}/> Select {row.productName}</label>
          <label>Quantity <input type="number" min="1" max={row.quantity} value={d.qty??''}
            onChange={e=>edit({selected:true,qty:e.target.value})}/></label>
          <label>Selling price (₹) <input inputMode="decimal" placeholder={money(BigInt(row.referencePricePaise)).slice(1)}
            value={d.price??''} onChange={e=>edit({selected:true,price:e.target.value})}/></label>
        </fieldset>
      })}
      {typeof review!=='string' && review.changed && <label><input type="checkbox" checked={consent}
        onChange={e=>setConsent(e.target.checked)}/> Customer agreed to the edited prices</label>}
    </fieldset>
    <p role="status">{message}</p>
    <button disabled={busy || typeof review==='string' || !review.exact || (review.changed && !consent)}
      onClick={save}>{pending?'Retry same approval':'Approve and save manual bill'}</button>
  </section>
}
