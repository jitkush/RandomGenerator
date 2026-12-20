import { expect, test } from 'vitest'
import { previewAdjustment } from './priceAdjustment'
import { billTotals } from './billMath'
import { validateCandidate } from './billValidation'

function stockItem(id = 'A', referencePricePaise = 9950, quantity = 12, productName = id) {
  return Object.freeze({ id, productName, normalizedName: productName.toLowerCase(),
    referencePricePaise, quantity, lastApprovedBill: 4 })
}
const item = stockItem()
const pair = Object.freeze({ ...item, quantity: 2 })
const change = Object.freeze({ id: 'A', customerAgreed: true, unitDeltaPaise: 50 })

test('two units at 99.50 become 206 only with the agreed per-unit change', () => {
  const stock = Object.freeze([item])
  const basket = Object.freeze([pair])
  const result = previewAdjustment(stock, basket, 206, Object.freeze([change]))
  expect(result).toMatchObject({ status: 'preview', eligible: true, targetPaise: 20600n,
    original: { subtotalPaise: 19900n, cgstPaise: 299n, sgstPaise: 299n, finalPaise: 20500n },
    lines: [{ id: 'A', quantity: 2, referencePricePaise: 9950, salePricePaise: 10000,
      unitDeltaPaise: 50, lineDeltaPaise: 100n, lineTotalPaise: 20000n }],
    subtotalPaise: 20000n, cgstPaise: 300n, sgstPaise: 300n, roundOffPaise: 0n, finalPaise: 20600n })
  if (result.status !== 'preview') throw new Error('Expected preview')
  expect(validateCandidate(stock, 206, result)).toBe(false)
  expect(billTotals(19950n)).toMatchObject({ preRoundPaise: 20548n, finalPaise: 20500n })
  expect(stock[0].lastApprovedBill).toBe(4)
  expect(basket[0].referencePricePaise).toBe(9950)
})

test.each([-100, -50, 50, 100])('signed unit change %i applies to every unit', delta => {
  const result = previewAdjustment([item], [pair], 205, [{ ...change, unitDeltaPaise: delta }])
  expect(result).toMatchObject({ status: 'preview', eligible: false, original: { finalPaise: 20500n },
    subtotalPaise: BigInt(19900 + 2 * delta), lines: [{ lineDeltaPaise: BigInt(2 * delta) }] })
})

test('reconstruct untouched same-name line even when sale prices coincide', () => {
  const b = stockItem('B', 10000, 11, 'A')
  const selected = { ...b, quantity: 1, lineTotalPaise: 1n, salePricePaise: 1 }
  expect(previewAdjustment([item, b], [selected, pair], 309, [change])).toMatchObject({
    eligible: true, lines: [{ id: 'B', referencePricePaise: 10000, salePricePaise: 10000,
      unitDeltaPaise: 0, lineTotalPaise: 10000n }, { id: 'A', referencePricePaise: 9950 }] })
})

test('exactly one confirmed adjustment for a selected product', () => {
  const b = stockItem('B')
  const other = { ...change, id: 'B' }
  for (const changes of [[], [change, other], [change, change]]) {
    expect(previewAdjustment([item, b], [pair, b], 206, changes)).toMatchObject({ error: 'change-count' })
  }
  expect(previewAdjustment([item, b], [pair], 206, [other])).toMatchObject({ error: 'change-outside-basket' })
  expect(previewAdjustment([item], [pair], 206, [{ ...change, customerAgreed: false }]))
    .toMatchObject({ error: 'agreement-required' })
  for (const unitDeltaPaise of [25, 0, -150, 50.1, NaN]) {
    expect(previewAdjustment([item], [pair], 206, [{ ...change, unitDeltaPaise }]))
      .toMatchObject({ error: 'invalid-increment', eligible: false })
  }
})

test('fresh identity and quantities are mandatory', () => {
  for (const quantity of [0, 1]) {
    expect(previewAdjustment([{ ...item, quantity }], [pair], 206, [change]))
      .toMatchObject({ error: 'insufficient-stock' })
  }
  for (const quantity of [0, -1, 1.5, 2 ** 53]) {
    expect(previewAdjustment([item], [{ ...pair, quantity }], 206, [change]))
      .toMatchObject({ error: 'invalid-quantity' })
  }
  for (const stock of [[], [item, item], [stockItem('A', 9951)], [stockItem('A', 9950, -1)]]) {
    expect(previewAdjustment(stock, [pair], 206, [change]).status).toBe('invalid')
  }
  expect(previewAdjustment([item], [{ ...pair, normalizedName: 'b' }], 206, [change]))
    .toMatchObject({ error: 'stale-product' })
  expect(previewAdjustment([item], [pair, pair], 206, [change])).toMatchObject({ error: 'duplicate-product' })
})

test('snapshot low-stock units count across all selected lines', () => {
  const b = stockItem('B', 10000, 10)
  const extra = { ...b, quantity: 1 }
  for (const quantity of [10, 11]) {
    const result = previewAdjustment([{ ...item, quantity }, b], [pair, extra], 309, [change])
    expect(result.status).toBe(quantity === 10 ? 'invalid' : 'preview')
  }
  expect(previewAdjustment([pair], [pair], 206, [change]).eligible).toBe(true)
})

test('one through twelve distinct lines', () => {
  const stock = Array.from('ABCDEFGHIJKLM', id => stockItem(id))
  for (const count of [0, 12, 13]) {
    expect(previewAdjustment(stock, stock.slice(0, count), 206, [change]).status)
      .toBe(count === 12 ? 'preview' : 'invalid')
  }
})

test('reject invalid targets and unsafe or nonpositive sale prices', () => {
  for (const target of [0, 1.5, 2 ** 53]) {
    expect(previewAdjustment([item], [pair], target, [change])).toMatchObject({ error: 'invalid-target' })
  }
  for (const price of [49, 50, Number.MAX_SAFE_INTEGER]) {
    const row = stockItem('A', price)
    const unitDeltaPaise = price <= 50 ? -50 : 50
    expect(previewAdjustment([row], [row], 1, [{ ...change, unitDeltaPaise }]))
      .toMatchObject({ error: 'invalid-price' })
  }
  const large = stockItem('A', Number.MAX_SAFE_INTEGER - 50)
  expect(previewAdjustment([large], [large], 1, [change])).toMatchObject({
    eligible: false, subtotalPaise: BigInt(Number.MAX_SAFE_INTEGER) * 12n })
})

test('natural round-off at 49, 50 and 51 paise after separate taxes', () => {
  for (const [price, roundOffPaise] of [[95, -49n], [96, 50n], [97, 49n]] as const) {
    const row = stockItem('A', price, 1)
    expect(previewAdjustment([row], [row], 2, [change])).toMatchObject({
      cgstPaise: 2n, sgstPaise: 2n, roundOffPaise, eligible: price >= 96 })
  }
})

// Independently proposed Copilot fixtures.
test('two tea units plus rice round up to 104', () => {
  const tea = stockItem('tea', 2000, 15, 'Tea')
  const rice = stockItem('rice', 5950, 15, 'Rice')
  expect(previewAdjustment([tea, rice], [{ ...tea, quantity: 2 }, { ...rice, quantity: 1 }],
    104, [{ ...change, id: 'tea' }])).toMatchObject({
    eligible: true, lines: [{ lineTotalPaise: 4100n }, { lineTotalPaise: 5950n }],
    subtotalPaise: 10050n, cgstPaise: 151n, sgstPaise: 151n, preRoundPaise: 10352n,
    roundOffPaise: 48n, finalPaise: 10400n })
})

test('discount oil with salt at the two-unit low-stock boundary', () => {
  const stock = [stockItem('oil', 10100, 10, 'Oil'), stockItem('salt', 10001, 10, 'Salt')]
  expect(previewAdjustment(stock, stock.map(row => ({ ...row, quantity: 1 })), 206,
    [{ ...change, id: 'oil', unitDeltaPaise: -100 }])).toMatchObject({
    eligible: true, lines: [{ lineTotalPaise: 10000n }, { lineTotalPaise: 10001n }],
    subtotalPaise: 20001n, cgstPaise: 300n, sgstPaise: 300n, preRoundPaise: 20601n,
    roundOffPaise: -1n, finalPaise: 20600n })
})
