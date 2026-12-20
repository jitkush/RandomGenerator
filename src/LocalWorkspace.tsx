import { useEffect, useState } from 'react'
import { MemoryInventory } from './features/stock-upload/inventoryStore'
import { EmulatorInventory } from './features/stock-upload/emulatorInventory'
import { InventoryPanel } from './features/stock-upload/InventoryPanel'
import { BillPanel, BillHistory } from './features/bill-generation/BillPanel'
import './workspace.css'

const emulator = import.meta.env.MODE === 'emulator'
const store = emulator ? new EmulatorInventory() : new MemoryInventory()

export default function LocalWorkspace() {
  const [page, setPage] = useState('Stock')
  const [warning, setWarning] = useState('')
  useEffect(() => {
    const cleanup = () => {
      if (!navigator.onLine) return
      store.prune().then(() => setWarning('')).catch(() => setWarning('Cleanup unavailable. Check the local connection.'))
    }
    cleanup()
    window.addEventListener('online', cleanup)
    return () => window.removeEventListener('online', cleanup)
  }, [page])
  return <div className="workspace">
    <p>Local test · Synthetic data only. {emulator ? 'Loopback Firestore emulator.' :
      'Session memory. Reloading clears inventory, bills and backups.'}</p>
    {warning && <p role="alert">{warning}</p>}
    <nav aria-label="Inventory tools">{['Stock', 'Single bill', 'Bill History'].map(label =>
      <button key={label} aria-pressed={page === label} onClick={() => setPage(label)}>{label}</button>)}</nav>
    {page === 'Stock' ? <InventoryPanel store={store} /> :
      page === 'Single bill' ? <BillPanel store={store} /> : <BillHistory store={store} />}
  </div>
}
