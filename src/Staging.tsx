import { SecureInventory } from './features/stock-upload/secureInventory'
import { Recovery } from './features/stock-upload/Recovery'
import { claimSession, releaseSession } from './features/stock-upload/session'
const production = import.meta.env.MODE === 'release'
const secure = production || import.meta.env.MODE === 'staging-shared'
import { useEffect, useState } from 'react'
import { initializeApp } from 'firebase/app'
import { browserPopupRedirectResolver, browserSessionPersistence, GoogleAuthProvider, initializeAuth,
  onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth'
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore'
import { FirestoreInventory } from './features/stock-upload/firestoreInventory'
import Workspace from './Workspace'

async function connect() {
  const id = production ? import.meta.env.VITE_PRODUCTION_PROJECT_ID : import.meta.env.VITE_STAGING_PROJECT_ID
  const expected = production ? 'invopt-6b24c6-prod' : 'invopt-6b24c6-staging'
  if (!id || (secure ? id !== expected : !/^[a-z][a-z0-9-]{1,20}-staging$/.test(id)) ||
    !['web.app', 'firebaseapp.com'].some(domain => location.origin === 'https://' + id + '.' + domain)) {
    throw new Error('Unverified hosting origin')
  }
  const response = await fetch('/__/firebase/init.json', { cache: 'no-store', redirect: 'error' })
  if (!response.ok) throw new Error('Configuration unavailable')
  const { projectId, authDomain, appId, apiKey } = await response.json()
  if (projectId !== id || authDomain !== id + '.firebaseapp.com' || !apiKey || !appId) {
    throw new Error('Unexpected Firebase configuration')
  }
  const app = initializeApp({ projectId, authDomain, appId, apiKey }, 'staging')
  const auth = initializeAuth(app, { persistence: browserSessionPersistence,
    popupRedirectResolver: browserPopupRedirectResolver })
  return { auth, db: initializeFirestore(app, {}) }
}

let connection: ReturnType<typeof connect> | undefined

export default function Staging() {
  const [store, setStore] = useState<FirestoreInventory | SecureInventory>()
  const [message, setMessage] = useState('Checking staging access…')
  const [action, setAction] = useState<'Sign in with Google' | 'Sign out'>()
  useEffect(() => {
    let closed = false
    let unsubscribe: (() => void) | undefined
    connection ??= connect()
    connection.then(({ auth, db }) => {
      if (closed) return
      unsubscribe = onAuthStateChanged(auth, async user => {
        setStore(undefined)
        setAction(user ? 'Sign out' : 'Sign in with Google')
        if (!user) return setMessage(secure ? 'Sign in with an approved Google account.' : 'Sign in with the owner Google account.')
        setMessage('Checking owner access…')
        try {
          const owner = await getDocFromServer(doc(db, 'access/owner'))
          if (!owner.exists() || (secure && owner.get('ids') ? !owner.get('ids').includes(user.uid) : owner.get('uid') !== user.uid) || !user.emailVerified) throw new Error('Owner required')
          if (closed || auth.currentUser !== user) return
          if (secure) {
            try { await claimSession(db,user.uid) }
            catch { return setMessage('Session unavailable. Another user may be active. Retry after sign-out or expiry.') }
            if (closed || auth.currentUser !== user) return
          }
          setStore(secure ? new SecureInventory(db) : new FirestoreInventory(db))
          setMessage('')
        } catch {
          if (!closed && auth.currentUser === user) setMessage('Owner access unavailable. Check account and connection.')
        }
      })
    }).catch(() => setMessage('Staging unavailable. Check the hosting address and configuration.'))
    return () => { closed = true; unsubscribe?.() }
  }, [])
  useEffect(() => {
    if (!(store instanceof SecureInventory)) return
    let stopped = false
    async function renew() {
      if (document.hidden || stopped) return
      const {auth,db} = await connection!
      if (!auth.currentUser || stopped) return
      try { await claimSession(db,auth.currentUser.uid) }
      catch {
        if (!stopped) {
          setStore(undefined)
          setMessage('Session unavailable. Reload to check access.')
        }
      }
    }
    const timer = window.setInterval(renew,120000)
    document.addEventListener('visibilitychange',renew)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange',renew)
    }
  },[store])

  async function changeSession() {
    try {
      const { auth } = (await connection)!
      if (action === 'Sign out') {
        if (store instanceof SecureInventory) {
          setStore(undefined)
          await releaseSession((await connection!).db).catch(() => undefined)
        }
        await signOut(auth)
      }
      else await signInWithPopup(auth, new GoogleAuthProvider())
    } catch { setMessage('Account action failed. Check the connection and retry.') }
  }
  return <>
    <p>{production ? "Inventory" : secure ? "Shared staging inventory" : "Private staging · Synthetic stock only"}</p>
    {action && <button onClick={changeSession}>{action}</button>}
    <p role="status">{message}</p>
    {(message.startsWith('Session unavailable') || message.startsWith('Staging unavailable') || message.startsWith('Owner access unavailable')) && <button onClick={() => location.reload()}>Retry connection</button>}
    {store && <><Workspace store={store} />{store instanceof SecureInventory && <Recovery store={store} />}</>}
  </>
}
