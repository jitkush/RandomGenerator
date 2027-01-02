import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules() })

it('never contacts Firebase from an unapproved origin', async () => {
  vi.stubEnv('VITE_STAGING_PROJECT_ID', 'example-staging')
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const { default: Staging } = await import('../src/Staging')
  render(<Staging />)
  await screen.findByText(/Staging unavailable/)
  expect(fetch).not.toHaveBeenCalled()
  expect(screen.queryByRole('navigation')).toBeNull()
})

it('gates the actual workspace on the owner check and unmounts on logout', async () => {
  const id = 'example-staging'
  vi.stubEnv('VITE_STAGING_PROJECT_ID', id)
  vi.stubGlobal('location', { origin: 'https://' + id + '.web.app' })
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({
    projectId: id, authDomain: id + '.firebaseapp.com', appId: 'test', apiKey: 'test',
  }) }))
  const auth = { currentUser: null as null | { uid: string, emailVerified?: boolean } }
  let notify: (user: typeof auth.currentUser) => void
  const change = (user: typeof auth.currentUser) => { auth.currentUser = user; notify(user) }
  vi.doMock('firebase/app', () => ({ initializeApp: vi.fn() }))
  let uid = 'other'
  vi.doMock('firebase/auth', () => ({
    browserSessionPersistence: {}, browserPopupRedirectResolver: {}, initializeAuth: () => auth,
    onAuthStateChanged: (_: unknown, listener: typeof notify) => { notify = listener; change(null) },
    GoogleAuthProvider: class {}, signInWithPopup: () => change({ uid, emailVerified: true }), signOut: () => change(null),
  }))
  vi.doMock('firebase/firestore', () => ({ doc: (_: unknown, path: string) => path, initializeFirestore: vi.fn(),
    getDocFromServer: async (path: string) => {
      if (path !== 'access/owner' || uid === 'other') throw new Error('Denied')
      return { exists: () => true, get: () => 'owner' }
    } }))
  vi.doMock('../src/infrastructure/firebase/firestoreInventory', async () => ({
    FirestoreInventory: (await import('../src/infrastructure/memory/MemoryInventory')).MemoryInventory,
  }))
  const { default: Staging } = await import('../src/Staging')
  render(<Staging />)
  fireEvent.click(await screen.findByText('Sign in with Google'))
  await screen.findByText(/Owner access unavailable/)
  expect(screen.queryByRole('navigation')).toBeNull()
  fireEvent.click(screen.getByText('Sign out'))
  uid = 'owner'
  fireEvent.click(await screen.findByText('Sign in with Google'))
  await screen.findByRole('navigation')
  fireEvent.click(screen.getByText('Single bill'))
  expect(screen.getByLabelText(/Gross target/)).toBeInTheDocument()
  fireEvent.click(screen.getByText('Bill History'))
  await screen.findByText('No saved bills in the last seven days.')
  fireEvent.click(screen.getByText('Sign out'))
  await screen.findByText('Sign in with the owner Google account.')
  expect(screen.queryByRole('navigation')).toBeNull()
})
