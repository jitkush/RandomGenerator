// Emulator only. No production project, default app or live credentials.
import { initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, initializeFirestore } from 'firebase/firestore'
import { FirestoreInventory } from './firestoreInventory'

export function demoDatabase(uid?: string, provider: 'google.com' | 'password' | 'anonymous' = 'google.com', verified = true) {
  const app = initializeApp({ projectId: 'demo-inventory-local' }, crypto.randomUUID())
  const db = initializeFirestore(app, {})
  connectFirestoreEmulator(db, '127.0.0.1', 8787, uid ? { mockUserToken: {
    sub: uid, email_verified: verified, firebase: { sign_in_provider: provider, identities: {} },
  } } : {})
  return db
}

export class EmulatorInventory extends FirestoreInventory {
  constructor(uid = 'demo-owner') { super(demoDatabase(uid)) }
}
