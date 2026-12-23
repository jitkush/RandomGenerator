import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryInventory } from '../stock-upload/inventoryStore'
import { BillPanel } from './BillPanel'

beforeEach(() => { vi.stubGlobal('crypto', webcrypto) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const enter = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = (label: string) => fireEvent.click(screen.getByText(label))
function start(prices: number[], t: number) {
  const master = prices.map((p, i) => ({ id: String(i), productName: 'Item '+i, normalizedName: 'item '+i,
    quantity: p ? 5 : 0, referencePricePaise: p || 5000, lastApprovedBill: null }))
  const store = new MemoryInventory({ master, version: 1, approvedBill: 0, history: [] })
  render(<BillPanel store={store} />)
  fireEvent.change(screen.getByLabelText(/Gross target/), { target: { value: String(t) } })
  return store
}
it('keeps all rows, including depleted stock, and frees a slot when deselected', async () => {
  start([...Array(14).fill(10000), 0],1236)
  click('Manual basket')
  expect(await screen.findAllByLabelText(/^Select Item/)).toHaveLength(15)
  expect(screen.getByLabelText('Select Item 14')).toBeDisabled()
  for (let i=0; i<12; i++) fireEvent.click(screen.getByLabelText('Select Item '+i))
  expect(screen.getByLabelText('Quantity for Item 12')).toBeDisabled()
  expect(screen.getByLabelText('Select Item 13')).toBeDisabled()
  fireEvent.click(screen.getByLabelText('Select Item 1'))
  enter('Quantity for Item 13','1')
  expect(screen.getByLabelText('Select Item 13')).toBeChecked()
  expect(screen.getByText('Preview bill')).toBeEnabled()
})
it('retains edits, permits partial price text and clearing, and enforces stock', async () => {
  start([10000,20000],206)
  click('Manual basket')
  const sale = await screen.findByLabelText('Selling price for Item 0')
  expect(sale).toHaveValue('100.00')
  for (const value of ['', '9', '99.', '99.25']) {
    enter('Selling price for Item 0', value)
    expect(sale).toHaveValue(value)
  }
  enter('Quantity for Item 0','6')
  expect(screen.getByText(/within available stock/)).toBeVisible()
  enter('Quantity for Item 0','5')
  fireEvent.click(screen.getByLabelText(/Customer agreed/))
  click('Suggest quantities')
  fireEvent.click(await screen.findByText('Apply suggested quantities'))
  await screen.findByText(/Kept your edits/)
  expect(sale).toHaveValue('99.25')
  expect(screen.getByLabelText('Quantity for Item 0')).toHaveValue('5')
  expect(screen.getByLabelText(/Customer agreed/)).not.toBeChecked()
  click('Clear basket')
  expect(sale).toHaveValue('100.00')
  expect(screen.getByText('Suggest quantities')).toBeEnabled()
})
it('requires explicit suggestion, agreement and save on a near miss', async () => {
  const store = start([7700,11000],271)
  click('Preview bill')
  fireEvent.click(await screen.findByText('Apply suggested quantities'))
  expect(screen.getByLabelText('Quantity for Item 0')).toHaveValue('2')
  expect(screen.getByLabelText('Selling price for Item 0')).toHaveValue('77.00')
  click('Use suggested selling prices')
  expect(screen.getByText('Preview bill')).toBeDisabled()
  fireEvent.click(screen.getByLabelText(/Customer agreed/))
  click('Preview bill')
  const approve = await screen.findByText('Approve and save option 1')
  expect((await store.read()).approvedBill).toBe(0)
  fireEvent.click(approve)
  await screen.findByText('Saved bill #1')
  expect((await store.read()).master.map(s => [s.quantity,s.referencePricePaise])).toEqual([[3,7700],[4,11000]])
})
it('shows exact proposed quantities before applying them', async () => {
  start([10000],206)
  click('Manual basket')
  fireEvent.click(await screen.findByText('Suggest quantities'))
  const apply = await screen.findByText('Apply suggested quantities')
  expect(screen.getByLabelText('Quantity for Item 0')).toHaveValue('')
  fireEvent.click(apply)
  expect(screen.getByLabelText('Quantity for Item 0')).toHaveValue('2')
  expect(screen.getByText('Preview bill')).toBeEnabled()
})

it('projects adjusted totals before changing a single field', async () => {
  const store = start([7700,11000],271)
  click('Preview bill')
  expect(screen.getByRole('status')).toHaveTextContent('Working')
  const card = await screen.findByRole('complementary', { name: 'Proposed basket' })
  for (const label of ['reference ₹77.00','proposed unit price','Subtotal','CGST','SGST','Round-off','Total ₹271.00','Gross difference (total - target) ₹0.00']) {
    expect(card).toHaveTextContent(label)
  }
  expect(screen.getByLabelText('Quantity for Item 0')).toHaveValue('')
  expect(screen.queryByText(/Approve and save/)).toBeNull()
  expect((await store.read()).version).toBe(1)
  fireEvent.change(screen.getByLabelText(/Gross target/), { target: { value: '272' } })
  expect(screen.queryByText('Proposed basket')).toBeNull()
})
