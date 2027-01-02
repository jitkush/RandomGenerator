import { collection, doc, getDocFromServer, getDocsFromServer, limit, orderBy, query,
  runTransaction, serverTimestamp, Timestamp, where, type Firestore } from 'firebase/firestore'
import { bounded, emptyInventory, week, type Decide, type Inventory, type InventoryStore,
  type Receipt, type SavedBill } from '../../application/inventory'
import { snapshot } from '../../application/inventory'
import { billTotals } from '../../domain/billing'

const head = 'inventory/master'
const counter = 'counters/bill'
const ops = head + '/ops'
const files = head + '/files'
function encode(state: Inventory) {
  snapshot(state)
  const rows = state.master
  const result = {
    v: state.version, n: state.approvedBill,
    catalog: Object.fromEntries(rows.map(({ id, productName, normalizedName, referencePricePaise, pricing }, position) =>
      [id, { position, productName, normalizedName, price: referencePricePaise, ...(pricing && { pricing }) }])),
    stock: Object.fromEntries(rows.map(row => [row.id, row.quantity])),
    last: Object.fromEntries(rows.map(row => [row.id, row.lastApprovedBill])),
  }
  bounded(result)
  return result
}
type Frame = ReturnType<typeof encode>
function decode(data: Frame, history: Receipt[] = []): Inventory {
  const master = Object.entries(data.catalog).sort((a,b) => a[1].position - b[1].position)
    .map(([id, { pricing, productName, normalizedName, price }]) => ({
      ...(pricing && { pricing: { cpPaise: pricing.cpPaise, extraCostPercent: pricing.extraCostPercent,
        profitPercent: pricing.profitPercent } }),
      id, productName, normalizedName, referencePricePaise: price, quantity: data.stock[id], lastApprovedBill: data.last[id],
    }))
  const state = { version: data.v, approvedBill: data.n, master, history }
  snapshot(state)
  return state
}
function receiptOf(r: Receipt): Receipt {
  const base = { id: r.id, from: r.from, to: r.to, approvedBill: r.approvedBill }
  if (r.kind === 'bill') return { ...base, kind: r.kind, fingerprint: r.fingerprint }
  return { id: r.id, kind: r.kind, uploadId: r.uploadId, backupKey: r.backupKey, sha256: r.sha256,
    from: r.from, to: r.to, approvedBill: r.approvedBill, backupDigest: r.backupDigest, resultDigest: r.resultDigest }
}

function invoice(bill: SavedBill['content'], op: string) {
  const lines = bill.lines.map(line => ({ ...line, sale: 'salePricePaise' in line ? Number(line.salePricePaise) : line.referencePricePaise }))
  const changed = lines.find(x => x.sale !== x.referencePricePaise)
  const manual = 'manual' in bill && bill.manual === true
  return { ...(manual ? { manual:true, refs:Object.fromEntries(lines.map(x=>[x.id,x.referencePricePaise])) } : {}), op, ids: lines.map(x => x.id), qty: Object.fromEntries(lines.map(x => [x.id,x.quantity])),
    price: Object.fromEntries(lines.map(x => [x.id,x.sale])), names: Object.fromEntries(lines.map(x => [x.id,x.productName])),
    adjusted: manual ? '' : changed?.id ?? '', delta: !manual && changed ? changed.sale - changed.referencePricePaise : 0,
    agreed: !!changed, sub: Number(bill.subtotalPaise), tax: Number(bill.cgstPaise), total: Number(bill.finalPaise / 100n) }
}

function unpack(b: ReturnType<typeof invoice>) {
  return { ...billTotals(BigInt(b.sub)), lines: b.ids.map(id => ({
    id, productName: b.names[id], quantity: b.qty[id], referencePricePaise: b.manual ? b.refs![id] : b.price[id] - (id === b.adjusted ? b.delta : 0),
    salePricePaise: b.price[id], unitDeltaPaise: b.manual ? b.price[id] - b.refs![id] : id === b.adjusted ? b.delta : 0,
    lineTotalPaise: BigInt(b.price[id]) * BigInt(b.qty[id]),
  })) }
}

export class SecureInventory implements InventoryStore {
  private db: Firestore
  private receipts: Receipt[] = []
  constructor(db: Firestore) { this.db = db }

  async read(): Promise<Inventory> {
    const h = await getDocFromServer(doc(this.db,head))
    if (!h.exists()) {
      if ((await getDocFromServer(doc(this.db,counter))).exists()) throw Error('Missing master')
      return structuredClone(emptyInventory)
    }
    const v = h.get('v')
    // Never append results to a cache that another overlapping request has advanced.
    const prefix = this.receipts
    if (prefix.length > v) throw Error('Inventory changed. Reload.')
    if (prefix.length === v) return decode(h.data() as Frame, structuredClone(prefix))
    const docs = await getDocsFromServer(query(collection(this.db,ops),
      where('to','>',prefix.length), where('to','<=',v), orderBy('to')))
    const all = [...prefix,...docs.docs.map(row => receiptOf(row.data() as Receipt))]
    if (all.length !== v || all.some((r,i) => r.to !== i+1)) throw Error('Inventory changed. Reload.')
    const result = decode(h.data() as Frame, structuredClone(all))
    if (this.receipts.length < v) this.receipts = all
    return result
  }
  async saveOnce(key: string, text: string) {
    const frame = encode(JSON.parse(text))
    const ref = doc(this.db,key)
    await runTransaction(this.db,async tx => {
      const prior = await tx.get(ref)
      if (!prior.exists()) tx.set(ref,{ frame, at: serverTimestamp() })
      else if (snapshot(decode(prior.get('frame'))) !== text) throw Error('Backup conflict')
    })
  }
  async backup(key: string) {
    const row = await getDocFromServer(doc(this.db,key))
    return row.exists() ? snapshot(decode(row.get('frame'))) : undefined
  }

  async transact(key: string | null, decide: Decide) {
    const db = this.db
    const before = await this.read()
    return runTransaction(db,async tx => {
      const h = await tx.get(doc(db,head))
      const c = await tx.get(doc(db,counter))
      if (h.exists() !== c.exists() || (h.get('v') ?? 0) !== before.version ||
          (c.get('n') ?? 0) !== before.approvedBill) throw Error('Inventory changed. Review again.')
      const current = h.exists() ? decode(h.data() as Frame,[...before.history]) : before
      const saved = key ? await tx.get(doc(db,key)) : undefined
      const {receipt,next,bill} = decide(current,saved?.exists() ? snapshot(decode(saved.get('frame'))) : undefined)
      if (!next) return receipt
      const frame = encode(next)
      const at = serverTimestamp()
      const op = receipt.id
      const backup = key?.split('/')[1] ?? ''
      const hash = receipt.kind === 'upload' ? receipt.sha256 : ''
      if (hash) tx.set(doc(db,files,hash),{op,at})
      tx.set(doc(db,head),{...frame,op,backup,hash,kind:receipt.kind})
      tx.set(doc(db,ops,op),{...receipt,at})
      if (!c.exists() || bill) tx.set(doc(db,counter),{v:frame.v,n:frame.n,at})
      if (bill) tx.set(doc(db,'bills',String(frame.n)),{...invoice(bill,op),at})
      return receipt
    })
  }

  async exportState() {
    const state = await this.read()
    const backups = await Promise.all(state.history.flatMap(r => r.kind === 'upload' ? [r.backupKey] : [])
      .map(async key => ({ key, text: await this.backup(key) })))
    const bills = await this.recent()
    if ((await this.read()).version !== state.version) throw Error('Stock changed during export')
    return { state, backups, bills }
  }
  // Use a server timestamp lower bound. Never trust a fast workstation clock for deletion.
  private async cutoff() {
    const ref = doc(this.db, 'state/clock')
    await runTransaction(this.db, async tx => { tx.set(ref, { now: serverTimestamp() }) })
    const now: Timestamp = (await getDocFromServer(ref)).get('now')
    return new Timestamp(now.seconds - week / 1000, now.nanoseconds)
  }

  async recent(): Promise<SavedBill[]> {
    const docs = await getDocsFromServer(query(collection(this.db, 'bills'),
      where('at', '>', await this.cutoff()), orderBy('at', 'desc')))
    return docs.docs.map(row => ({
      number: Number(row.id), savedAt: row.get('at').toMillis(),
      content: unpack(row.data() as ReturnType<typeof invoice>),    }))
  }

  async prune() {
    const cutoff = await this.cutoff()
    const expired = await getDocsFromServer(query(collection(this.db, 'bills'),
      where('at', '<=', cutoff), limit(8)))
    if (!expired.size) return 0
    return runTransaction(this.db, async tx => {
      const checked = await Promise.all(expired.docs.map(row => tx.get(row.ref)))
      const removable = checked.filter(row => row.exists() && row.get('at') <= cutoff)
      for (const row of removable) tx.delete(row.ref)
      return removable.length
    })
  }
}
