import type { Inventory, SavedBill } from '../inventory'

export type ArchiveSnapshot = {
  state: Inventory
  backups: { key: string, text: string | undefined }[]
  bills: SavedBill[]
}

export interface ArchiveSource {
  exportState(): Promise<ArchiveSnapshot>
}
