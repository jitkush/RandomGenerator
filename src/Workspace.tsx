import { InventoryList } from './features/stock-upload/InventoryList'
import { useEffect, useState } from 'react'
import type { InventoryStore } from './features/stock-upload/inventoryStore'
import { InventoryPanel } from './features/stock-upload/InventoryPanel'
import { BillPanel, BillHistory } from './features/bill-generation/BillPanel'
import './workspace.css'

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
      page === 'Single bill' ? <BillPanel store={store} /> : <BillHistory store={store} />}
  </div>
}
