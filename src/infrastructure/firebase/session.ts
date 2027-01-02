import { doc, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore'

// Server rules serialize contenders. Never queue offline acquisition or release.
export async function claimSession(db: Firestore, uid: string) {
  await runTransaction(db, async tx => {
    tx.set(doc(db,'access/session'), {uid, at: serverTimestamp()})
  })
}

export async function releaseSession(db: Firestore) {
  await runTransaction(db, async tx => { tx.delete(doc(db,'access/session')) })
}
