// Emulator only. No production project, default app or live credentials.
import { initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, collection,
  initializeFirestore, limit, orderBy, query, runTransaction, serverTimestamp, Timestamp,
  where, type Firestore, type Transaction } from 'firebase/firestore'
import { bounded, emptyInventory, week, type Decide, type Inventory,
  type InventoryStore, type SavedBill } from './inventoryStore'
import { snapshot } from './inventoryFlow'

export function demoDatabase(uid?: string) {
  const app = initializeApp({ projectId: 'demo-inventory-local' }, crypto.randomUUID())
  const db = initializeFirestore(app, {})
  connectFirestoreEmulator(db, '127.0.0.1', 8787, uid ? { mockUserToken: { sub: uid } } : {})
  return db
}

const head = 'state/master'
const counter = 'state/counter'

async function current(tx: Transaction, db: Firestore) {
  const master = await tx.get(doc(db, head))
  const number = await tx.get(doc(db, counter))
  if (!master.exists() && !number.exists()) return structuredClone(emptyInventory)
  if (!master.exists() || !number.exists()) throw new Error('Missing master or counter')
  const state: Inventory = { ...JSON.parse(master.get('payload')),
    history: master.get('history').map((entry: string) => JSON.parse(entry)) }
  if (state.history.length !== state.version || state.version !== master.get('version') || state.approvedBill !== number.get('lastBillNumber')) {
    throw new Error('Inconsistent inventory or counter')
  }
  snapshot(state)
  return state
}

export class EmulatorInventory implements InventoryStore {
  private db: Firestore

  constructor(uid = 'demo-owner') { this.db = demoDatabase(uid) }

  read() { return runTransaction(this.db, tx => current(tx, this.db)) }

  async saveOnce(key: string, payload: string) {
    const ref = doc(this.db, key)
    await runTransaction(this.db, async tx => {
      const prior = await tx.get(ref)
      if (!prior.exists()) tx.set(ref, { payload, createdAt: serverTimestamp() })
      else if (prior.get('payload') !== payload) throw new Error('Backup conflict')
    })
  }

  async backup(key: string) {
    return (await getDocFromServer(doc(this.db, key))).get('payload') as string | undefined
  }

  transact(key: string | null, decide: Decide) {
    const db = this.db
    return runTransaction(db, async tx => {
      const state = await current(tx, db)
      const backup = key ? (await tx.get(doc(db, key))).get('payload') : undefined
      const { next, receipt, bill } = decide(state, backup)
      if (!next) return receipt
      const document = { version: next.version, payload: snapshot(next),
        kind: receipt.kind, number: next.approvedBill, operation: receipt.id,
        backup: key?.split('/')[1] ?? '', history: next.history.map(event => JSON.stringify(event)) }
      bounded(document)
      tx.set(doc(db, head), document)
      tx.set(doc(db, 'operations', receipt.id), { version: next.version, receipt: JSON.stringify(receipt) })
      if (bill || state.version === 0) {
        tx.set(doc(db, counter), { lastBillNumber: next.approvedBill, updatedAt: serverTimestamp() })
      }
      if (bill) {
        tx.set(doc(db, 'bills', String(next.approvedBill)), {
          payload: bounded(bill), number: next.approvedBill, savedAt: serverTimestamp(),
        })
      }
      return receipt
    })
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
      where('savedAt', '>', await this.cutoff()), orderBy('savedAt', 'desc')))
    return docs.docs.map(row => ({
      number: row.get('number'), savedAt: row.get('savedAt').toMillis(),
      content: JSON.parse(row.get('payload'), (key, value) =>
        key.endsWith('Paise') && typeof value === 'string' ? BigInt(value) : value),
    }))
  }

  async prune() {
    const cutoff = await this.cutoff()
    const expired = await getDocsFromServer(query(collection(this.db, 'bills'),
      where('savedAt', '<=', cutoff), limit(50)))
    if (!expired.size) return 0
    return runTransaction(this.db, async tx => {
      const checked = await Promise.all(expired.docs.map(row => tx.get(row.ref)))
      const removable = checked.filter(row => row.exists() && row.get('savedAt') <= cutoff)
      for (const row of removable) tx.delete(row.ref)
      return removable.length
    })
  }
}
