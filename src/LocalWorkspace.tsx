import Workspace from './Workspace'
import { MemoryInventory } from './infrastructure/memory/MemoryInventory'
import { EmulatorInventory } from './infrastructure/firebase/emulatorInventory'
const emulator = import.meta.env.MODE === 'emulator'
const store = emulator ? new EmulatorInventory() : new MemoryInventory()

export default function LocalWorkspace() {
  return <>
    <p>Local test · Synthetic data only. {emulator ? 'Loopback Firestore emulator.' :
      'Session memory. Reloading clears inventory, bills and backups.'}</p>
    <Workspace store={store} />
  </>
}
