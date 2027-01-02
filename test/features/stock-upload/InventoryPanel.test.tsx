import { webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryInventory } from '../../../src/infrastructure/memory/MemoryInventory'
import { InventoryPanel } from '../../../src/features/stock-upload/InventoryPanel'
import { BillingWorkspace as BillPanel } from '../../../src/Workspace'
import { BillHistory } from '../../../src/features/bill-generation'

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
  await screen.findByText('Review stock changes')
  await click('Back up and apply')
  await screen.findByText('Inventory applied.')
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
  const input = screen.getByLabelText(/Choose stock CSV/)
  await waitFor(() => expect(input).toBeEnabled())
  const data = new TextEncoder().encode('productName,quantity,cp,extraCostPercent,profitPercent\n' + rows)
  const file = new File([data], 'inventory.csv', { type: 'text/csv' })
  // jsdom does not implement File.arrayBuffer().
  Object.defineProperty(file, 'arrayBuffer', { value: async () => data.buffer })
  fireEvent.change(input, { target: { files: [file] } })
}

it('shows parsed accepted rows in source order and applies valid rows only after consent', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Tea?,3,20,0,0\n\nCoffee,1,3,0,0\nRice,,2,,\n,2,1,,')
  await screen.findByText('Review stock changes')
  const table = screen.getByRole('table', { name: 'Parsed CSV' })
  expect(screen.getByRole('region', { name: 'Stock preview' })).toHaveAttribute('tabindex', '0')
  expect(table.textContent).toContain('Product Name')
  expect(table.textContent).toContain('CP')
  expect(table.textContent).toContain('Extra Cost %')
  expect(table.textContent).toContain('Profit %')
  expect(table.textContent).toContain('Reference Price')
  expect(table.textContent).toContain('Quantity')
  expect(table.textContent!.indexOf('Tea?')).toBeLessThan(table.textContent!.indexOf('Coffee'))
  expect(screen.getAllByText(/Invalid record/).map(node => node.textContent)).toEqual([
    'Invalid record (row 5): quantity - Missing value (skipped)',
    'Invalid record (row 6): productName - Missing value (skipped)',
  ])
  expect((await store.read()).version).toBe(0)
  await click('Back up and apply')
  await screen.findByText('Inventory applied.')
  expect((await store.read()).master).toMatchObject([
    {
      productName: 'Tea?', normalizedName: 'tea?', quantity: 3,
      referencePricePaise: 2000, pricing: { cpPaise: 2000, extraCostPercent: '0', profitPercent: '0' },
    },
    {
      productName: 'Coffee', normalizedName: 'coffee', quantity: 1,
      referencePricePaise: 300, pricing: { cpPaise: 300, extraCostPercent: '0', profitPercent: '0' },
    },
  ])
})

it('blocks approval even when a missing field precedes a blocking value on the same row', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Tea,3,20,0,0\n,-2,7,0,0')
  const message = await screen.findByText(/CSV is not eligible for approval/)
  expect(message.textContent).toBe('CSV is not eligible for approval. Invalid record (row 3): productName - Missing value')
  expect(screen.queryByRole('button', { name: 'Back up and apply' })).not.toBeInTheDocument()
  expect(await store.read()).toMatchObject({ version: 0, master: [], history: [] })
})

it('persists approved pricing and reference-price mappings through a fresh panel view', async () => {
  const store = new MemoryInventory()
  const page = render(<InventoryPanel store={store} />)
  await selectCsv('"Tea, ""Gold""",2,100,6,24')
  await screen.findByRole('table', { name: 'Parsed CSV' })
  await screen.findByText('Review stock changes')
  expect(screen.getByRole('table', { name: 'Parsed CSV' }).textContent).toContain('Tea, "Gold"')
  expect(screen.getByRole('table', { name: 'Parsed CSV' }).textContent).toContain('131.00')
  expect((await store.read()).master).toEqual([])
  await click('Back up and apply')
  await screen.findByText('Inventory applied.')
  expect((await store.read()).master).toMatchObject([{
    productName: 'Tea, "Gold"', normalizedName: 'tea, "gold"', quantity: 2,
    referencePricePaise: 13100, pricing: {
      cpPaise: 10000, extraCostPercent: '6', profitPercent: '24',
    },
  }])
  page.rerender(<InventoryPanel store={store} />)
  await screen.findByText('Inventory version 1')
  expect((await store.read()).master[0]).toMatchObject({
    referencePricePaise: 13100, pricing: { cpPaise: 10000 },
  })
})
