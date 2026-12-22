import { webcrypto } from 'node:crypto'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

async function selectCsv(rows: string, name = 'inventory.csv', pending?: Promise<ArrayBuffer>,
  header = 'productName,quantity,referencePrice') {
  const input = screen.getByLabelText(/Preview a synthetic CSV/)
  await waitFor(() => expect(input).toBeEnabled())
  const data = new TextEncoder().encode(header + '\n' + rows)
  const file = new File([data], name, { type: 'text/csv' })
  // jsdom does not implement File.arrayBuffer().
  Object.defineProperty(file, 'arrayBuffer', { value: async () => pending ?? data.buffer })
  fireEvent.change(input, { target: { files: [file] } })
}

it('shows only the first missing field per physical row and applies valid rows', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Tea,3,20\n\nRice,,\n,2,')
  await screen.findByText('Review stock changes')
  expect(screen.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['Tea', '3', '₹20.00'])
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
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Back up and apply' })).not.toBeInTheDocument()
  expect(await store.read()).toMatchObject({ version: 0, master: [], history: [] })
})

it('cancels A, previews only B and preserves untouched saved stock on approval', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Existing,7,30')
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  const before = await store.read()
  const save = vi.spyOn(store, 'saveOnce')
  const write = vi.spyOn(store, 'transact')
  await selectCsv('Apples,2,40', 'A.csv')
  await screen.findByText(/Apples/)
  await click('Cancel')
  await selectCsv('Beans,5,10', 'B.csv')
  await screen.findByText(/Beans/)
  expect(screen.queryByText(/Apples/)).toBeNull()
  expect(screen.queryByText(/Existing/)).toBeNull()
  expect(save).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  expect(await store.read()).toEqual(before)
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  expect((await store.read()).master).toEqual([before.master[0],
    expect.objectContaining({ productName: 'Beans', quantity: 5 })])
})

it('reselects the same filename after cancellation on an empty master', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Apples,2,40')
  await screen.findByText(/Apples/)
  await click('Cancel')
  await selectCsv('Beans,5,10')
  await screen.findByText(/Beans/)
  expect(screen.queryByText(/Apples/)).toBeNull()
  expect((await store.read()).version).toBe(0)
})

it('ignores a cancelled file read completing after its replacement', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  let finish!: (value: ArrayBuffer) => void
  await selectCsv('', 'A.csv', new Promise(resolve => { finish = resolve }))
  await click('Cancel')
  await selectCsv('Beans,5,10', 'B.csv')
  await screen.findByText(/Beans/)
  const read = vi.spyOn(store, 'read')
  await act(async () => { finish(new TextEncoder().encode('productName,quantity,referencePrice\nApples,2,40').buffer) })
  expect(read).not.toHaveBeenCalled()
  expect(screen.queryByText(/Apples/)).toBeNull()
  expect(screen.getByText(/Beans/)).toBeInTheDocument()
  expect((await store.read()).version).toBe(0)
})

it('keeps an updated stock row when the same CSV is reselected', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('Tea,2,40')
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  for (let attempt = 0; attempt < 2; attempt++) {
    await selectCsv('Tea,3,40')
    await screen.findByRole('table', { name: 'Parsed CSV' })
    expect(screen.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['Tea', '3', '₹40.00'])
    if (!attempt) await click('Cancel')
  }
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  expect((await store.read()).master).toMatchObject([{ productName: 'Tea', quantity: 5 }])
})

it('ignores late errors when another file replaces the pending selection', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  let fail!: (error: Error) => void
  await selectCsv('', 'A.csv', new Promise((_, reject) => { fail = reject }))
  await selectCsv('Beans,5,10', 'B.csv')
  await screen.findByText(/Beans/)
  await act(async () => { fail(new Error('Old file failed')) })
  expect(screen.queryByText('Old file failed')).toBeNull()
  expect(screen.getByText(/Beans/)).toBeInTheDocument()
  expect((await store.read()).version).toBe(0)
})

it('shows exact paise and original accepted rows before merging on approval', async () => {
  const store = new MemoryInventory()
  const backup = vi.spyOn(store, 'saveOnce')
  const write = vi.spyOn(store, 'transact')
  render(<InventoryPanel store={store} />)
  await selectCsv('Tea,2,10.5\n"Oil, refined",1,0.01\nTEA,4,10.50\nSalt,3,90071992547409.91')
  await screen.findByRole('table', { name: 'Parsed CSV' })
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent))
    .toEqual(['productName', 'quantity', 'referencePrice'])
  expect(screen.getAllByRole('cell').map(cell => cell.textContent)).toEqual([
    'Tea', '2', '₹10.50', 'Oil, refined', '1', '₹0.01',
    'TEA', '4', '₹10.50', 'Salt', '3', '₹90071992547409.91',
  ])
  expect(backup).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  const { master } = await store.read()
  expect(master).toHaveLength(3)
  expect(master.find(item => item.normalizedName === 'tea')?.quantity).toBe(6)
})

it('preserves reordered recognized headers and omits ignored columns and incomplete rows', async () => {
  const store = new MemoryInventory()
  render(<InventoryPanel store={store} />)
  await selectCsv('7.05,extra,Mint,9\n2,ignored,,3\n8,other,Basil,1', 'mixed.csv', undefined,
    ' referencePrice ,notes,"productName",quantity')
  await screen.findByRole('table', { name: 'Parsed CSV' })
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent))
    .toEqual(['referencePrice', 'productName', 'quantity'])
  expect(screen.getAllByRole('cell').map(cell => cell.textContent))
    .toEqual(['₹7.05', 'Mint', '9', '₹8.00', 'Basil', '1'])
  expect(screen.getByText(/Invalid record .*row 3/)).toBeInTheDocument()
  await click('Cancel')
  expect((await store.read()).version).toBe(0)
})

it.each([false, true])('distinguishes empty inventory from no exact match (depleted %s)', async depleted => {
  const store = new MemoryInventory({ version: 0, approvedBill: 0, history: [], master: depleted ? [{
    id: 'a', productName: 'A', normalizedName: 'a', referencePricePaise: 100, quantity: 0, lastApprovedBill: null,
  }] : [] })
  render(<BillPanel store={store} />)
  fireEvent.change(screen.getByLabelText(/Gross target/), { target: { value: '100' } })
  await click('Preview bill')
  const message = 'Inventory is empty. Upload stock first.'
  await screen.findByText(message)
  fireEvent.click(screen.getByLabelText('Manual basket'))
  await screen.findByText(message)
  expect(screen.queryByText('No exact match.')).toBeNull()
  expect(screen.getByText('Preview bill')).toBeDisabled()
  expect((await store.read()).version).toBe(0)
})
