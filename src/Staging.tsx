import { useEffect, useState } from 'react'
import { initializeApp } from 'firebase/app'
import { browserPopupRedirectResolver, browserSessionPersistence, GoogleAuthProvider, initializeAuth,
  onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth'
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore'
import { FirestoreInventory } from './features/stock-upload/firestoreInventory'
import Workspace from './Workspace'

async function connect() {
  const id = import.meta.env.VITE_STAGING_PROJECT_ID
  if (!id || !/^[a-z][a-z0-9-]{1,20}-staging$/.test(id) ||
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
  const [store, setStore] = useState<FirestoreInventory>()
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
        if (!user) return setMessage('Sign in with the owner Google account.')
        setMessage('Checking owner access…')
        try {
          const owner = await getDocFromServer(doc(db, 'access/owner'))
          if (!owner.exists() || owner.get('uid') !== user.uid || !user.emailVerified) throw new Error('Owner required')
          if (closed || auth.currentUser !== user) return
          setStore(new FirestoreInventory(db))
          setMessage('')
        } catch {
          if (!closed && auth.currentUser === user) setMessage('Owner access unavailable. Check account and connection.')
        }
      })
    }).catch(() => setMessage('Staging unavailable. Check the hosting address and configuration.'))
    return () => { closed = true; unsubscribe?.() }
  }, [])
  async function changeSession() {
    try {
      const { auth } = (await connection)!
      if (action === 'Sign out') await signOut(auth)
      else await signInWithPopup(auth, new GoogleAuthProvider())
    } catch { setMessage('Account action failed. Check the connection and retry.') }
  }
  return <>
    <p>Private staging · Synthetic stock only</p>
    {action && <button onClick={changeSession}>{action}</button>}
    <p role="status">{message}</p>
    {(message.startsWith('Staging unavailable') || message.startsWith('Owner access unavailable')) && <button onClick={() => location.reload()}>Retry connection</button>}
    {store && <Workspace store={store} />}
  </>
}
