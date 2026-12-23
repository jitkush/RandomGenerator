import { webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryInventory } from './inventoryStore'
import { InventoryPanel } from './InventoryPanel'
import { BillPanel, BillHistory } from '../bill-generation/BillPanel'

beforeEach(() => { vi.stubGlobal('crypto', webcrypto) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

async function click(name: string) {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}

it('has read-only previews, actionable backup failure, cancellation and explicit restore', async () => {
  const store = new MemoryInventory()
  const save = vi.spyOn(store, 'saveOnce').mockRejectedValueOnce(new Error('quota'))
  render(<InventoryPanel store={store} />)
  await click('Preview sample CSV')
  await screen.findByText('Review stock changes')
  expect(save).not.toHaveBeenCalled()
  await click('Back up and apply')
  await screen.findByText(/Backup failed/)
  expect((await store.read()).version).toBe(0)
  await click('Back up and apply')
  await click('Restore Previous Inventory')
  await screen.findByText(/previous inventory was empty/)
  await click('Cancel')
  expect((await store.read()).version).toBe(1)
  await click('Restore Previous Inventory')
  await click('Confirm restore')
  await screen.findByText('Previous inventory restored.')
  expect((await store.read()).master).toEqual([])
})

it('only explicit approval appears in bill history', async () => {
  const store = new MemoryInventory()
  const page = render(<InventoryPanel store={store} />)
  await click('Preview sample CSV')
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  page.rerender(<BillPanel store={store} />)
  fireEvent.change(screen.getByLabelText(/Gross target/), { target: { value: '21' } })
  await click('Preview bill')
  await screen.findByText('Approve and save option 1')
  expect(await store.recent()).toEqual([])
  await click('Approve and save option 1')
  await screen.findByText('Saved bill #1')
  page.rerender(<BillHistory store={store} />)
  await screen.findByText(/Bill #1/)
  page.rerender(<InventoryPanel store={store} />)
  await screen.findByText(/saved bill prevents/)
  expect(screen.getByText('Restore Previous Inventory')).toBeDisabled()
})

async function selectCsv(rows: string) {
  const input = screen.getByLabelText(/Preview a synthetic CSV/)
  await waitFor(() => expect(input).toBeEnabled())
  const data = new TextEncoder().encode('productName,quantity,referencePrice\n' + rows)
  const file = new File([data], 'inventory.csv', { type: 'text/csv' })
  // jsdom does not implement File.arrayBuffer().
  Object.defineProperty(file, 'arrayBuffer', { value: async () => data.buffer })
  fireEvent.change(input, { target: { files: [file] } })
}

it('shows only the first missing field per physical row and applies valid rows', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Tea,3,20\n\nRice,,\n,2,')
  await screen.findByText('Review stock changes')
  expect(screen.getAllByText(/Invalid record/).map(node => node.textContent)).toEqual([
    'Invalid record (row 4): quantity - Missing value (skipped)',
    'Invalid record (row 5): productName - Missing value (skipped)',
  ])
  expect((await store.read()).version).toBe(0)
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  expect((await store.read()).master).toMatchObject([{ productName: 'Tea', quantity: 3 }])
})

it('blocks approval even when a missing field precedes a blocking value on the same row', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Tea,3,20\n,-2,7')
  const message = await screen.findByText(/CSV is not eligible for approval/)
  expect(message.textContent).toBe('CSV is not eligible for approval. Invalid record (row 3): productName - Missing value')
  expect(screen.queryByRole('button', { name: 'Back up and apply' })).not.toBeInTheDocument()
  expect(await store.read()).toMatchObject({ version: 0, master: [], history: [] })
})
