import { lazy, Suspense } from 'react'

const Workspace = import.meta.env.DEV ? lazy(() => import('./LocalWorkspace'))
  : import.meta.env.MODE === 'staging' ? lazy(() => import('./Staging')) : null

export default function App() {
  return (
    <main>
      <h1>Inventory Optimizer</h1>
      {Workspace && <Suspense fallback={<p>Loading workspace…</p>}><Workspace /></Suspense>}
    </main>
  )
}
