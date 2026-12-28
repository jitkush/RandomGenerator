import { lazy, Suspense } from 'react'

const Workspace = import.meta.env.DEV ? lazy(() => import('./LocalWorkspace'))
  : ['staging','staging-shared','release'].includes(import.meta.env.MODE) ? lazy(() => import('./Staging')) : null

export default function App() {
  return (
    <main>
      <h1>Inventory Optimizer</h1>
      {Workspace && <Suspense fallback={<p>Loading workspace…</p>}><Workspace /></Suspense>}
    </main>
  )
}
