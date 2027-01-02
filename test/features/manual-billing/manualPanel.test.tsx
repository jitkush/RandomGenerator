import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { BillingWorkspace as BillPanel } from '../../../src/Workspace'
import { MemoryInventory } from '../../../src/infrastructure/memory/MemoryInventory'
import type { Inventory } from '../../../src/application/inventory'
import type { StockItem } from '../../../src/domain/inventory'

afterEach(cleanup)

const item = (id: string, quantity: number, paise: number, name = id): StockItem => ({
  id,
  productName: name,
  normalizedName: name.trim().replace(/\s+/g, ' ').toLowerCase(),
  quantity,
  referencePricePaise: paise,
  lastApprovedBill: null,
})

const inventory = (master: readonly StockItem[]): Inventory => ({
  version: 0,
  approvedBill: 0,
  master,
  history: [],
})

async function openManualPanel(store: MemoryInventory) {
  render(<BillPanel store={store} />)
  fireEvent.click(screen.getByRole('button', { name: 'Manual bill' }))
  return screen.findByLabelText(/Gross target \(₹, including GST\)/)
}

const total = (label: string) => screen.getByText(label, { exact: true, selector: 'dt' }).nextElementSibling

describe('manual billing panel', () => {
  it('shows product information and labeled controls in separate rows', async () => {
    const store = new MemoryInventory(inventory([item('a', 8, 1250, 'Alpha')]))
    await openManualPanel(store)

    const card = screen.getByRole('group', { name: 'Alpha' })
    const informationRow = card.querySelector('.product-info')
    const controlsRow = card.querySelector('.product-inputs')

    expect(informationRow).toBeInTheDocument()
    expect(informationRow?.children).toHaveLength(3)
    expect(within(informationRow as HTMLElement).getByText('Alpha')).toBeInTheDocument()
    expect(within(informationRow as HTMLElement).getByText(/Available/)).toHaveTextContent('8')
    expect(within(informationRow as HTMLElement).getByText(/Reference price/)).toHaveTextContent('₹12.50')
    expect(controlsRow).toBeInTheDocument()
    expect(controlsRow?.children).toHaveLength(3)
    expect(within(card).getByRole('checkbox', { name: 'Select Alpha' })).toBeInTheDocument()
    expect(within(card).getByLabelText('Quantity')).toBeInTheDocument()
    expect(within(card).getByLabelText(/Selling price/)).toBeInTheDocument()
  })

  it('updates net target, subtotal, and remaining amount as entries change', async () => {
    const store = new MemoryInventory(inventory([item('a', 12, 1000, 'Alpha')]))
    const gross = await openManualPanel(store)

    fireEvent.change(gross, { target: { value: '103' } })
    const card = screen.getByRole('group', { name: 'Alpha' })
    fireEvent.click(within(card).getByRole('checkbox', { name: 'Select Alpha' }))
    fireEvent.change(within(card).getByLabelText('Quantity'), { target: { value: '10' } })

    expect(total('Net target')).toHaveTextContent('₹100.00')
    expect(total('Subtotal')).toHaveTextContent('₹100.00')
    expect(total('Remaining')).toHaveTextContent('₹0.00')

    fireEvent.change(gross, { target: { value: '206' } })
    expect(total('Net target')).toHaveTextContent('₹200.00')
    expect(total('Remaining')).toHaveTextContent('₹100.00')
    fireEvent.change(gross, { target: { value: '103' } })

    fireEvent.change(within(card).getByLabelText(/Selling price/), { target: { value: '10.50' } })
    expect(total('Subtotal')).toHaveTextContent('₹105.00')
    expect(total('Remaining')).toHaveTextContent('-₹5.00')

    fireEvent.change(within(card).getByLabelText('Quantity'), { target: { value: '9' } })
    expect(total('Subtotal')).toHaveTextContent('₹94.50')
    expect(total('Remaining')).toHaveTextContent('₹5.50')
  })

  it('disables the selection and editors for zero-stock products', async () => {
    const store = new MemoryInventory(inventory([item('z', 0, 1000, 'Zero')]))
    await openManualPanel(store)

    const card = screen.getByRole('group', { name: 'Zero' })
    expect(within(card).getByRole('checkbox', { name: 'Select Zero' })).toBeDisabled()
    expect(within(card).getByLabelText('Quantity')).toBeDisabled()
    expect(within(card).getByLabelText(/Selling price/)).toBeDisabled()
  })

  it('shows suggested quantities without writing to inventory', async () => {
    const store = new MemoryInventory(inventory([item('a', 10, 1000, 'Alpha')]))
    const before = await store.read()
    const gross = await openManualPanel(store)

    fireEvent.change(gross, { target: { value: '103' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Alpha' }))
    fireEvent.click(screen.getByRole('button', { name: 'Suggest remaining quantities' }))

    expect(await screen.findByText(/Alpha × 10/)).toBeInTheDocument()
    const after = await store.read()
    expect(after.version).toBe(before.version)
    expect(after.approvedBill).toBe(before.approvedBill)
    expect(after.master[0].quantity).toBe(before.master[0].quantity)
  })

  it('requires explicit consent before saving an exact edited-price bill', async () => {
    const store = new MemoryInventory(inventory([item('a', 10, 1000, 'Alpha')]))
    const gross = await openManualPanel(store)

    fireEvent.change(gross, { target: { value: '103' } })
    const card = screen.getByRole('group', { name: 'Alpha' })
    fireEvent.click(within(card).getByRole('checkbox', { name: 'Select Alpha' }))
    fireEvent.change(within(card).getByLabelText('Quantity'), { target: { value: '4' } })
    fireEvent.change(within(card).getByLabelText(/Selling price/), { target: { value: '25' } })

    const consent = screen.getByRole('checkbox', { name: /Customer agreed to the edited prices/ })
    const save = screen.getByRole('button', { name: 'Approve and save manual bill' })
    const preview = screen.getByRole('table', { name: 'Manual preview' })
    expect(within(preview).getByRole('row', {
      name: 'Alpha 4 ₹25.00 Reference ₹10.00 ₹100.00',
    })).toBeInTheDocument()
    expect(total('Remaining')).toHaveTextContent('₹0.00')
    expect(consent).not.toBeChecked()
    expect(save).toBeDisabled()
    expect((await store.read()).master[0].quantity).toBe(10)

    fireEvent.click(consent)
    expect(save).toBeEnabled()
    fireEvent.click(save)

    expect(await screen.findByText('Saved bill #1')).toBeInTheDocument()
    expect((await store.read()).master[0].quantity).toBe(6)
  })
})
