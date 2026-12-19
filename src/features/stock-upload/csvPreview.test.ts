// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { previewCsv, type UploadContext } from './csvPreview'
import { createPreviewIds } from './stockMerge'

const header = 'productName,quantity,referencePrice\n'
const encode = (text: string) => new TextEncoder().encode(text).buffer
function snapshot(): UploadContext {
  return { version: 'v7', history: [], master: [
    { id: 'T', productName: 'Tea', normalizedName: 'tea', quantity: 6,
      referencePricePaise: 1000, lastApprovedBill: 8 },
  ] }
}

it('reads the complete CSV, keeps line numbers and proposes only safe changes', async () => {
  const context = snapshot()
  const original = structuredClone(context)
  const bytes = encode(header + ' TEA ,2,10\n\nTea,3,10.00\n"Tea",4,10.01\nMilk,,2\n"Tea, ""Gold""",1,5')
  const saved = bytes.slice(0)
  let n = 0
  const result = await previewCsv(bytes, context, createPreviewIds(() => 'p' + ++n))
  expect(result).toMatchObject({ eligibleForApproval: true, version: 'v7',
    issues: [{ row: 6, kind: 'incomplete' }], changes: [
      { before: 6, added: 5, after: 11, item: { id: 'T', lastApprovedBill: 8 } },
      { status: 'new', item: { id: 'p1', referencePricePaise: 1001 } },
      { status: 'new', item: { id: 'p2', productName: 'Tea, "Gold"' } },
    ] })
  expect(context).toEqual(original)
  expect(new Uint8Array(bytes)).toEqual(new Uint8Array(saved))
})

it.each([
  ['', 'empty', 1], ['Tea,1,10\n"broken,1,2', 'structure', 3],
  ['Tea,1,10\n\nMilk,-1,3', 'invalid', 4], ['Tea,1,10\n\nMilk,1', 'structure', 4],
] as const)('blocks %j before any ID allocation', async (body, kind, row) => {
  const ids = vi.fn(() => 'new')
  const result = await previewCsv(encode(header + body), snapshot(), ids)
  expect(result).toMatchObject({ changes: [], eligibleForApproval: false, issues: [{ row, kind }] })
  expect(ids).not.toHaveBeenCalled()
})

it('ignores filenames and unsuccessful attempts, comparing exact bytes only', async () => {
  const original = { name: 'one.csv', bytes: encode(header + 'Tea,2,10\nTea,1,10') }
  const renamed = { name: 'two.csv', bytes: original.bytes.slice(0) }
  const context = snapshot()
  const run = (bytes: ArrayBuffer) => previewCsv(bytes, context, () => 'new')
  const { sha256 } = await run(original.bytes)
  context.history = [{ status: 'failed', sha256 }, { status: 'cancelled', sha256 }]
  expect((await run(renamed.bytes)).eligibleForApproval).toBe(true)
  context.history = [...context.history, { status: 'applied', sha256 }]
  const saved = structuredClone(context)
  expect((await run(encode((header + 'Tea,2,10\nTea,1,10').replaceAll('\n', '\r\n')))).eligibleForApproval).toBe(true)
  for (const file of [original, renamed]) {
    expect(await run(file.bytes)).toMatchObject({ eligibleForApproval: false,
      changes: [], errors: ['Identical file already applied'] })
  }
  expect(context).toEqual(saved)
  expect((await run(encode(header + 'Tea,1,10\nTea,2,10'))).eligibleForApproval).toBe(true)
})

it.each(['Tea,9007199254740991,10', 'A,9007199254740991,1\nA,1,1'])(
  'rejects overflow without exposing a partial plan %s', async body => {
    const context = snapshot()
    const result = await previewCsv(encode(header + 'Milk,3,1\n' + body), context, () => 'new')
    expect(result.errors[0]).toContain('overflow')
    expect(result.changes).toEqual([])
    expect(context).toEqual(snapshot())
  })

it('distinguishes skipped and blocking rows in one file', async () => {
  const result = await previewCsv(encode(header + 'Tea,,10\nMilk,-1,10\n'), snapshot(), () => 'N')
  expect(result).toMatchObject({ changes: [], eligibleForApproval: false,
    issues: [{ row: 2, kind: 'incomplete' }, { row: 3, kind: 'invalid' }] })
  expect((await previewCsv(encode(header + 'Tea,,10'), snapshot(), () => 'N')).eligibleForApproval).toBe(false)
})

it('keeps a quoted comma and stable IDs across repeated previews', async () => {
  const bytes = encode(header + '"Green, loose",2,1.25\n\nMilk,1,2\n')
  let count = 0
  const ids = createPreviewIds(() => 'g' + ++count)
  const context = snapshot()
  const result = await previewCsv(bytes, context, ids)
  expect(result.changes).toMatchObject([{ status: 'unchanged' },
    { item: { productName: 'Green, loose', referencePricePaise: 125, lastApprovedBill: null } },
    { item: { productName: 'Milk' } }])
  expect(await previewCsv(bytes, context, ids)).toEqual(result)
  expect(count).toBe(2)
})

it('rejects undecodable input before ID allocation', async () => {
  const ids = vi.fn(() => 'N')
  await expect(previewCsv(new Uint8Array([255]).buffer, snapshot(), ids)).rejects.toThrow()
  expect(ids).not.toHaveBeenCalled()
})
