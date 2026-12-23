import { referencePrice } from '../../domain/pricing'
import { webcrypto } from 'node:crypto'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Workspace from '../../Workspace'
import { parseInventoryCsv } from './inventory'
import { MemoryInventory } from './inventoryStore'
import { reviewImport, reviewRestore } from './inventoryFlow'
import { reviewBills, reviewManual } from '../bill-generation/billFlow'
import { manualDraft, nearestSingle } from '../bill-generation/manualDraft'

const header = 'productName,quantity,cp,extraCostPercent,profitPercent\n'
const bytes = (rows: string) => new TextEncoder().encode(header + rows).buffer
const rows = 'Tea,12,80,10,25\nTea,14,100,0,10\n Tea ,1,80.00,10.0,25'
beforeEach(() => { vi.stubGlobal('crypto', webcrypto) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('rounds both markups separately and preserves decimal rates', () => {
  const csv = parseInventoryCsv(header + 'A,1,0.01,50,50\nB,1,10.01,10,10\nC,1,50,5,12.500\nD,1,1,0,1500')
  expect(csv.eligibleForApproval).toBe(false)
  expect(csv.rows.map(r => r.referencePricePaise)).toEqual([1200, 6000, 1600])
  expect(csv.rows.map(r => referencePrice({ ...r.pricing!, rounding: undefined }))).toEqual([1211, 5906, 1600])
  expect(referencePrice({ cpPaise: 1, extraCostPercent: '50', profitPercent: '50' })).toBe(3)
  expect(csv.rows[1].pricing?.profitPercent).toBe('12.5')
})

it.each(['0,0,0','2.001,0,0','1,-1,0','1,0,NaN','1,1%,0','1,1,1e3','90071992547409.91,1,0'])(
  'blocks invalid costs or markups %s', fields => {
    expect(parseInventoryCsv(header + rows + '\nX,1,' + fields).eligibleForApproval).toBe(false)
  })
it('preserves missing vs invalid and disallows overriding computed price', () => {
  expect(parseInventoryCsv(header + rows + '\nX,1,,,').eligibleForApproval).toBe(true)
  expect(parseInventoryCsv(header + rows + '\nX,1,,-1,').eligibleForApproval).toBe(false)
  expect(parseInventoryCsv(header.trim() + ',referencePrice\nA,1,1,0,0,2').eligibleForApproval).toBe(false)
})

it('separates cost bases and unknown legacy costs through merge and rollback', async () => {
  const store = new MemoryInventory()
  await (await reviewImport(store, new TextEncoder().encode('productName,quantity,referencePrice\nTea,5,110').buffer)).apply()
  const prior = await store.read()
  const upload = await reviewImport(store, bytes(rows + '\nTea,16,100,10,0'))
  expect(upload.preview.rows.map(r => r.quantity)).toEqual([12, 14, 1, 16])
  expect(await store.read()).toEqual(prior)
  await upload.apply()
  await upload.apply()
  expect((await store.read()).master.map(r => r.quantity)).toEqual([5, 13, 14, 16])
  expect((await reviewBills(store, 113)).options.length).toBeGreaterThan(0)
  await (await reviewRestore(store)).confirm()
  expect((await store.read()).master).toEqual(prior.master)
  await expect(reviewImport(store, bytes(rows + '\nTea,16,100,10,0'))).rejects.toThrow()
})

it('rejects stale manual approvals and retries only once', async () => {
  const store = new MemoryInventory()
  await (await reviewImport(store, bytes(rows))).apply()
  const basket = (await store.read()).master.map(row => ({ ...row, quantity: 1 }))
  const changes = basket.map((r, i) => ({ id: r.id, customerAgreed: true, unitDeltaPaise: i ? -1100 : -10900 }))
  await expect(reviewManual(store, 103, basket, [{ ...changes[0], customerAgreed: false }, changes[1]])).rejects.toThrow(/agreement/)
  await expect(reviewManual(store, 102, basket, changes)).rejects.toThrow(/mismatch/)
  const first = await reviewManual(store, 103, basket, changes)
  const second = await reviewManual(store, 103, basket, changes)
  await first.approve()
  await first.approve()
  await expect(second.approve()).rejects.toThrow(/changed/)
  expect((await store.read()).approvedBill).toBe(1)
  await expect(reviewRestore(store)).rejects.toThrow()
})

it('uses reference prices by default and checks stock, custom amounts and approximate suggestions', async () => {
  const store = new MemoryInventory()
  await (await reviewImport(store, bytes('A,3,100,0,0'))).apply()
  const stock = (await store.read()).master
  const id = stock[0].id
  const line = (quantity: string, price?: string) => manualDraft(stock, 103, { [id]: { quantity, price } }, true)
  expect(line('1').result?.eligible).toBe(true)
  expect(line('3').result?.lines[0].quantity).toBe(3)
  for (const q of ['4','-1','1.5']) expect(line(q).error).toBeTruthy()
  for (const p of ['0','-1','0.001','1e2']) expect(line('1', p).error).toBeTruthy()
  expect(manualDraft(stock, 205, nearestSingle(stock, 205), false).result?.eligible).toBe(false)
})

it('uploads, views inventory, edits multiple prices and saves after fresh consent', async () => {
  const store = new MemoryInventory()
  render(<Workspace store={store} />)
  const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
  const enter = (name: RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
  const input = screen.getByLabelText(/Preview a synthetic/)
  await waitFor(() => expect(input).toBeEnabled())
  const file = new File([], 'stock.csv')
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes('A,1,80,10,25\nB,12,100,0,10') })
  fireEvent.change(input, { target: { files: [file] } })
  await screen.findByText('Review stock changes')
  expect(screen.getAllByText('₹110.00')).toHaveLength(2)
  expect((await store.read()).version).toBe(0)
  await click('Back up and apply')
  await screen.findByText('Sample inventory applied.')
  await click('Single bill')
  enter(/Gross target/, '103')
  fireEvent.click(screen.getByLabelText('Manual basket'))
  await screen.findByLabelText('Quantity for A')
  enter(/Quantity for A/, '2')
  expect(screen.getByText(/within available stock/)).toBeVisible()
  enter(/Quantity for A/, '1')
  enter(/Selling price for A/, '1')
  enter(/Quantity for B/, '1')
  enter(/Selling price for B/, '99')
  expect(screen.getByText('Total ₹103.00')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Preview bill' })).toBeDisabled()
  fireEvent.click(screen.getByLabelText(/Customer agreed/))
  enter(/Selling price for B/, '99.00')
  expect(screen.getByLabelText(/Customer agreed/)).not.toBeChecked()
  fireEvent.click(screen.getByLabelText(/Customer agreed/))
  await click('Preview bill')
  await click('Approve and save option 1')
  await screen.findByText('Saved bill #1')
  await click('Inventory')
  await screen.findByRole('table', { name: 'All inventory' })
  expect(screen.getAllByRole('row')[1].textContent).toBe('A80.001025110.0001')
  expect((await store.read()).master[0].referencePricePaise).toBe(11000)
})

it('keeps exact precision for long fractions, safe totals and canonical rates', () => {
  const long = '9'.repeat(5000)
  const plan = parseInventoryCsv(header + 'A,1,0.01,49.' + long + ',0')
  expect(plan.eligibleForApproval).toBe(false)
  expect(referencePrice({ cpPaise: 1, extraCostPercent: '49.' + long, profitPercent: '0' })).toBe(1)
  expect(parseInventoryCsv(header + 'X,1,10,' + long + ',0').eligibleForApproval).toBe(false)
  expect(parseInventoryCsv(header + 'A,1,1,50.000,00').rows[0].pricing?.extraCostPercent).toBe('50')
})

it('rejects a partial cost header even when a legacy reference is supplied', () => {
  for (const fields of ['cp', 'extraCostPercent', 'profitPercent']) {
    const parsed = parseInventoryCsv('productName,quantity,referencePrice,' + fields + '\nTea,1,20,10')
    expect(parsed.eligibleForApproval).toBe(false)
    expect(parsed.issues[0].kind).toBe('structure')
  }
})
