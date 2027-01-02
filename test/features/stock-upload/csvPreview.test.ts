// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { previewCsv, type UploadContext } from '../../../src/application/inventory'
import { createPreviewIds } from '../../../src/domain/stockMerge'

const header = 'productName,quantity,cp,extraCostPercent,profitPercent\n'
const encode = (text: string) => new TextEncoder().encode(text).buffer
function snapshot(): UploadContext {
  return { version: 'v7', history: [], master: [
    { id: 'T', productName: 'Tea', normalizedName: 'tea', quantity: 6,
      referencePricePaise: 1000, pricing: { cpPaise: 1000, extraCostPercent: '0',
        profitPercent: '0' }, lastApprovedBill: 8 },
  ] }
}

it('keeps physical parsed rows and proposes only safe changes without mutating input', async () => {
  const context = snapshot()
  const original = structuredClone(context)
  const bytes = encode(header + ' TEA ,2,10,0,0\n\nTea,3,10.00,0,0\nTea,4,10.01,0,0\nMilk,,2,0,0\n"Tea, ""Gold""",1,5,0,0')
  const saved = bytes.slice(0)
  let n = 0
  const result = await previewCsv(bytes, context, createPreviewIds(() => 'p' + ++n))
  expect(result).toMatchObject({
    eligibleForApproval: true, version: 'v7',
    rows: [
      { row: 2, productName: 'TEA', pricing: { cpPaise: 1000 } },
      { row: 4, productName: 'Tea', pricing: { cpPaise: 1000 } },
      { row: 5, productName: 'Tea', pricing: { cpPaise: 1001 } },
      { row: 7, productName: 'Tea, "Gold"' },
    ],
    issues: [{ row: 6, kind: 'incomplete' }],
    changes: [
      { before: 6, added: 5, after: 11, item: { id: 'T', lastApprovedBill: 8 } },
      { status: 'new', item: { id: 'p1', referencePricePaise: 1000,
        pricing: { cpPaise: 1001, extraCostPercent: '0', profitPercent: '0' } } },
      { status: 'new', item: { id: 'p2', productName: 'Tea, "Gold"',
        pricing: { cpPaise: 500, extraCostPercent: '0', profitPercent: '0' } } },
    ],
  })
  expect(context).toEqual(original)
  expect(new Uint8Array(bytes)).toEqual(new Uint8Array(saved))
})

it.each([
  ['', 'empty', 1], ['Tea,1,10,0,0\n"broken,1,2,0,0', 'structure', 3],
  ['Tea,1,10,0,0\n\nMilk,-1,3,0,0', 'invalid', 4],
  ['Tea,1,10,0,0\n\nMilk,1', 'structure', 4],
] as const)('blocks %j before any ID allocation', async (body, kind, row) => {
  const ids = vi.fn(() => 'new')
  const result = await previewCsv(encode(header + body), snapshot(), ids)
  expect(result).toMatchObject({ changes: [], eligibleForApproval: false, issues: [{ row, kind }] })
  expect(ids).not.toHaveBeenCalled()
})

it('ignores filenames and unsuccessful attempts, comparing exact bytes only', async () => {
  const original = { name: 'one.csv', bytes: encode(header + 'Tea,2,10,0,0\nTea,1,10,0,0') }
  const renamed = { name: 'two.csv', bytes: original.bytes.slice(0) }
  const context = snapshot()
  const run = (bytes: ArrayBuffer) => previewCsv(bytes, context, () => 'new')
  const { sha256 } = await run(original.bytes)
  context.history = [{ status: 'failed', sha256 }, { status: 'cancelled', sha256 }]
  expect((await run(renamed.bytes)).eligibleForApproval).toBe(true)
  context.history = [...context.history, { status: 'applied', sha256 }]
  const saved = structuredClone(context)
  const crlf = header + 'Tea,2,10,0,0\nTea,1,10,0,0'
  expect((await run(encode(crlf.replaceAll('\n', '\r\n')))).eligibleForApproval).toBe(true)
  for (const file of [original, renamed]) {
    expect(await run(file.bytes)).toMatchObject({ eligibleForApproval: false,
      changes: [], errors: ['Identical file already applied'] })
  }
  expect(context).toEqual(saved)
  expect((await run(encode(header + 'Tea,1,10,0,0\nTea,2,10,0,0'))).eligibleForApproval).toBe(true)
})

it.each([
  'Tea,9007199254740991,10,0,0',
  'A,9007199254740991,1,0,0\nA,1,1,0,0',
])('rejects overflow without exposing a partial plan %s', async body => {
  const context = snapshot()
  const result = await previewCsv(encode(header + 'Milk,3,1,0,0\n' + body), context, () => 'new')
  expect(result.errors[0]).toContain('overflow')
  expect(result.changes).toEqual([])
  expect(context).toEqual(snapshot())
})

it('distinguishes skipped and blocking rows in one file', async () => {
  const result = await previewCsv(encode(header + 'Tea,,10,0,0\nMilk,-1,10,0,0\n'), snapshot(), () => 'N')
  expect(result).toMatchObject({ changes: [], eligibleForApproval: false,
    issues: [{ row: 2, kind: 'incomplete' }, { row: 3, kind: 'invalid' }] })
  expect((await previewCsv(encode(header + 'Tea,,10,0,0'), snapshot(), () => 'N')).eligibleForApproval).toBe(false)
})

it('keeps quoted commas and stable IDs across repeated previews', async () => {
  const bytes = encode(header + '"Green, loose",2,1.25,0,0\n\nMilk,1,2,0,0\n')
  let count = 0
  const ids = createPreviewIds(() => 'g' + ++count)
  const context = snapshot()
  const result = await previewCsv(bytes, context, ids)
  expect(result.changes).toMatchObject([{ status: 'unchanged' },
    { item: { productName: 'Green, loose', referencePricePaise: 100,
      pricing: { cpPaise: 125, extraCostPercent: '0', profitPercent: '0' }, lastApprovedBill: null } },
    { item: { productName: 'Milk', pricing: { cpPaise: 200 } } }])
  expect(await previewCsv(bytes, context, ids)).toEqual(result)
  expect(count).toBe(2)
})

it('rejects invalid UTF-8 before ID allocation and replacement corruption after decoding', async () => {
  const ids = vi.fn(() => 'N')
  await expect(previewCsv(new Uint8Array([255]).buffer, snapshot(), ids)).rejects.toThrow()
  await expect(previewCsv(encode(header + 'Bad\uFFFD,1,1,0,0'), snapshot(), ids))
    .resolves.toMatchObject({ eligibleForApproval: false, changes: [] })
  expect(ids).not.toHaveBeenCalled()
})
