import { InventoryList } from './features/stock-upload'
import { useEffect, useState } from 'react'
import type { InventoryStore } from './application/inventory'
import { InventoryPanel } from './features/stock-upload'
import { BillPanel, BillHistory } from './features/bill-generation'
import { ManualPanel } from './features/manual-billing'
import { workerSearch } from './infrastructure/worker/workerSearch'
import './workspace.css'

export function BillingWorkspace({ store }: { store: InventoryStore }) {
  return <BillPanel store={store} manualPanel={<ManualPanel store={store} />} search={workerSearch} />
}

export default function Workspace({ store }: { store: InventoryStore }) {
  const [page, setPage] = useState('Stock')
  const [warning, setWarning] = useState('')
  useEffect(() => {
    const cleanup = () => {
      if (!navigator.onLine) return
      store.prune().then(() => setWarning('')).catch(() => setWarning('Cleanup unavailable. Check the connection.'))
    }
    cleanup()
    window.addEventListener('online', cleanup)
    return () => window.removeEventListener('online', cleanup)
  }, [page, store])
  return <div className="workspace">
    {warning && <p role="alert">{warning}</p>}
    <nav aria-label="Inventory tools">{['Stock', 'Inventory', 'Single bill', 'Bill History'].map(label =>
      <button key={label} aria-pressed={page === label} onClick={() => setPage(label)}>{label}</button>)}</nav>
    {page === 'Stock' ? <InventoryPanel store={store} /> :
      page === 'Inventory' ? <InventoryList store={store} /> :
      page === 'Single bill' ? <BillingWorkspace store={store} /> : <BillHistory store={store} />}
  </div>
}
