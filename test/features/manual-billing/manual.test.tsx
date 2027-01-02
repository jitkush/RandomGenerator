import React from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { BillingWorkspace as BillPanel } from '../../../src/Workspace'
import { MemoryInventory } from '../../../src/infrastructure/memory/MemoryInventory'
import type { Inventory } from '../../../src/application/inventory'
import type { StockItem } from '../../../src/domain/inventory'
import { assess, complete, manualApproval } from '../../../src/application/manual-billing'
import { previewAdjustment } from '../../../src/domain/billing'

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

describe('manual billing', () => {
  it('matches automatic ₹103.00 totals and saves the exact manual basket', async () => {
    const store = new MemoryInventory(inventory([item('a', 11, 1000, 'Alpha')]))
    render(<BillPanel store={store} />)

    fireEvent.change(screen.getByLabelText(/Gross target/i), { target: { value: '103' } })
    fireEvent.click(screen.getByRole('button', { name: 'Preview bill' }))
    const automaticPreview = await screen.findByRole('table', { name: 'Option 1' })
    expect(within(automaticPreview).getByRole('row', { name: 'Alpha 10 ₹10.00 ₹100.00' })).toBeInTheDocument()
    expect(within(automaticPreview).getByRole('row', { name: 'CGST 1.5% ₹1.50' })).toBeInTheDocument()
    expect(within(automaticPreview).getByRole('row', { name: 'SGST 1.5% ₹1.50' })).toBeInTheDocument()
    expect(within(automaticPreview).getByRole('row', { name: 'Total ₹103.00' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Manual bill' }))
    fireEvent.change(await screen.findByLabelText(/Gross target \(₹, including GST\)/), { target: { value: '103' } })
    const alpha = screen.getByRole('checkbox', { name: 'Select Alpha' })
    fireEvent.click(alpha)
    const alphaPanel = alpha.closest('fieldset')!
    fireEvent.change(within(alphaPanel).getByLabelText('Quantity'), { target: { value: '10' } })
    const manualPreview = await screen.findByRole('table', { name: 'Manual preview' })
    expect(within(manualPreview).getByRole('row', { name: 'Alpha 10 ₹10.00 ₹100.00' })).toBeInTheDocument()
    expect(within(manualPreview).getByRole('row', { name: 'CGST 1.5% ₹1.50' })).toBeInTheDocument()
    expect(within(manualPreview).getByRole('row', { name: 'SGST 1.5% ₹1.50' })).toBeInTheDocument()
    expect(within(manualPreview).getByRole('row', { name: 'Total ₹103.00' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Approve and save manual bill' }))

    expect(await screen.findByText('Saved bill #1')).toBeInTheDocument()
    expect((await store.read()).master[0].quantity).toBe(1)
  })

  it('uses blank selected quantity as zero and searches only the selected product', async () => {
    const store = new MemoryInventory(inventory([
      item('a', 10, 1000, 'Alpha'),
      item('b', 10, 2000, 'Beta'),
    ]))
    render(<BillPanel store={store} />)
    fireEvent.click(screen.getByRole('button', { name: 'Manual bill' }))
    fireEvent.change(await screen.findByLabelText(/Gross target \(₹, including GST\)/), { target: { value: '103' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Alpha' }))

    fireEvent.click(screen.getByRole('button', { name: 'Suggest remaining quantities' }))
    expect(await screen.findByText(/Alpha × 10/)).toBeInTheDocument()
    expect(screen.queryByText(/Beta ×/)).not.toBeInTheDocument()
  })

  it('subtracts only selected quantities and excludes unselected products', async () => {
    const state = inventory([
      item('a', 10, 1000, 'Alpha'),
      item('b', 10, 2000, 'Beta'),
    ])
    const result = complete(state, 103, [{ id: 'a', quantity: 3, salePricePaise: 1000 }])
    expect(result.options.length).toBeGreaterThan(0)
    expect(result.options.every(option =>
      option.lines.every(line => line.id === 'a') &&
      option.lines.reduce((sum, line) => sum + line.quantity, 0) <= 10,
    )).toBe(true)
  })

  it('must merge repeated IDs and retain their effective price', () => {
    const state = inventory([item('a', 20, 1000, 'Alpha')])
    const result = complete(state, 103, [{ id: 'a', quantity: 1, salePricePaise: 2500 }])
    expect(result.options).toContainEqual({
      lines: [{ id: 'a', quantity: 4, salePricePaise: 2500 }],
      diff: 0n,
    })
  })

  it('shows positive, negative and zero net residual signs concretely', () => {
    const state = inventory([item('a', 12, 1000, 'Alpha')])
    expect(assess(state, 103, [{ id: 'a', quantity: 5, salePricePaise: 1000 }]).diff).toBe(5000n)
    expect(assess(state, 103, [{ id: 'a', quantity: 11, salePricePaise: 1000 }]).diff).toBe(-1000n)
    expect(assess(state, 103, [{ id: 'a', quantity: 10, salePricePaise: 1000 }]).diff).toBe(0n)
  })

  it('reports exhaustive no-match separately and rank limits as limited', () => {
    const state = inventory([item('a', 1, 1001, 'Alpha')])
    const exhausted = complete(state, 103, [], 100000)
    expect(exhausted.status).toBe('exhausted')
    expect(exhausted.options.every(option => option.diff !== 0n)).toBe(true)

    const limited = complete(inventory([item('a', 20, 2500, 'Alpha')]), 103, [], 0)
    expect(limited.status).toBe('limited')
  })

  it('does not use an unselected product even when it alone makes the target exact', () => {
    const state = inventory([
      item('a', 1, 1000, 'Alpha'),
      item('b', 3, 3000, 'Beta'),
    ])
    const selected = [{ id: 'a', quantity: 1, salePricePaise: 1000 }]
    expect(assess(state, 103, [...selected, { id: 'b', quantity: 3, salePricePaise: 3000 }]).exact).toBe(true)

    const result = complete(state, 103, selected)
    expect(result.options).toHaveLength(0)
  })

  it('ranks only observed misses by absolute residual and finds the nearest', () => {
    const state = inventory([
      item('a', 1, 1001, 'Alpha'),
      item('b', 1, 2003, 'Beta'),
    ])
    const result = complete(state, 103, [])
    expect(result.options.length).toBeGreaterThan(0)
    expect(result.options.every(option => option.diff !== 0n)).toBe(true)
    const distances = result.options.map(option => option.diff < 0n ? -option.diff : option.diff)
    expect(distances).toEqual([...distances].sort((a, b) => Number(a - b)))
  })

  it('allows any positive manual price with consent', async () => {
    const state = inventory([item('a', 20, 1000, 'Alpha')])
    const picks = [{ id: 'a', quantity: 4, salePricePaise: 2500 }]
    expect(assess(state, 103, picks)).toMatchObject({ changed: true, exact: true })

    const store = new MemoryInventory(state)
    const before = await store.read()
    expect(() => manualApproval(store, before, 103, picks, false)).toThrow(/agreement/)
    await expect(manualApproval(store, before, 103, picks, true).approve()).resolves.toMatchObject({
      approvedBill: 1,
    })
  })

  it('requires one explicit consent state for decimal manual price edits', async () => {
    const store = new MemoryInventory(inventory([item('a', 10, 1000, 'Alpha')]))
    render(<BillPanel store={store} />)
    fireEvent.click(screen.getByRole('button', { name: 'Manual bill' }))
    fireEvent.change(await screen.findByLabelText(/Gross target \(₹, including GST\)/), { target: { value: '103' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Alpha' }))
    const alpha = screen.getByRole('checkbox', { name: 'Select Alpha' }).closest('fieldset')!
    fireEvent.change(within(alpha).getByLabelText('Quantity'), { target: { value: '10' } })
    fireEvent.change(within(alpha).getByLabelText(/Selling price/), { target: { value: '10.50' } })

    const consent = screen.getByRole('checkbox', { name: /Customer agreed/ })
    expect(consent).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Approve and save manual bill' })).toBeDisabled()
    fireEvent.click(consent)
    expect(screen.getByRole('button', { name: 'Approve and save manual bill' })).toBeDisabled()
  })

  it('allows only +50, -50, +100 and -100 paise and counts at most two low units', () => {
    const stock = [item('a', 1, 1000, 'Alpha'), item('b', 1, 1000, 'Beta')]
    const basket = stock.map(row => ({ ...row, quantity: 1 }))
    expect(previewAdjustment(stock, basket, 21, [
      { id: 'a', unitDeltaPaise: 25, customerAgreed: true },
    ]).status).toBe('invalid')
    expect(previewAdjustment(stock, basket, 21, [
      { id: 'a', unitDeltaPaise: 50, customerAgreed: true },
    ]).status).toBe('preview')

    const low = [...stock, item('c', 1, 1000, 'C')]
    expect(previewAdjustment(low, low.map(row => ({ ...row, quantity: 1 })), 31, [
      { id: 'a', unitDeltaPaise: 50, customerAgreed: true },
    ]).status).toBe('invalid')
  })

  it('rejects more than 12 distinct lines and insufficient stock', () => {
    const stock = Array.from({ length: 13 }, (_, i) => item(`p${i}`, 1, 1000, `P${i}`))
    expect(() => assess(inventory(stock), 103,
      stock.map(row => ({ id: row.id, quantity: 1, salePricePaise: row.referencePricePaise })),
    )).toThrow(/12/)

    expect(() => assess(inventory([item('a', 1, 1000)]), 103,
      [{ id: 'a', quantity: 2, salePricePaise: 1000 }],
    )).toThrow(/whole quantity/)
  })

  it('retries the same approval idempotently', async () => {
    const store = new MemoryInventory(inventory([item('a', 10, 1000, 'Alpha')]))
    const before = await store.read()
    const approval = manualApproval(store, before, 103,
      [{ id: 'a', quantity: 10, salePricePaise: 1000 }], false)

    const first = await approval.approve()
    const repeated = await approval.approve()
    expect(first.approvedBill).toBe(1)
    expect(repeated.approvedBill).toBe(1)
    expect((await store.read()).approvedBill).toBe(1)
    expect((await store.read()).master[0].quantity).toBe(0)
  })

  it('rejects stale manual approval after an inventory version change', async () => {
    const store = new MemoryInventory(inventory([item('a', 10, 1000, 'Alpha')]))
    const before = await store.read()
    const approval = manualApproval(store, before, 103,
      [{ id: 'a', quantity: 10, salePricePaise: 1000 }], false)

    await store.transact(null, current => ({
      receipt: {
        id: 'external-change',
        from: current.version,
        to: current.version + 1,
        approvedBill: current.approvedBill,
        kind: 'upload',
        uploadId: 'upload',
        backupKey: 'backup',
        sha256: 'sha',
        backupDigest: 'before',
        resultDigest: 'after',
      },
      next: { ...current, version: current.version + 1 },
    }))

    await expect(approval.approve()).rejects.toThrow(/changed|current|version/i)
  })
})
