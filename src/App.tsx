import { lazy, Suspense } from 'react'

const Workspace = import.meta.env.DEV ? lazy(() => import('./LocalWorkspace')) : null

export default function App() {
  return (
    <main>
      <h1>Inventory Optimizer</h1>
      {Workspace && <Suspense fallback={<p>Loading local workspace…</p>}><Workspace /></Suspense>}
    </main>
  )
}
