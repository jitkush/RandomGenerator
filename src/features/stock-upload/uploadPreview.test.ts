// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { parseInventoryCsv } from './inventory'
import { fileSha256, previewUpload, type PreviewInput } from './uploadPreview'
import { createPreviewIds } from './stockMerge'
import type { StockItem } from '../../domain/inventory'

const tea: StockItem = { id: 'T', productName: 'Tea', normalizedName: 'tea',
  quantity: 6, referencePricePaise: 1000, lastApprovedBill: 7 }
const header = 'productName,quantity,referencePrice\n'
const hash = 'ab'.repeat(32)
function input(body = 'Tea,2,10', master: StockItem[] = [tea]): PreviewInput {
  return { master, parsed: parseInventoryCsv(header + body), version: 'v1', sha256: hash, successfulHashes: [] }
}

it('consolidates matches, separates prices and preserves untouched stock and history', () => {
  const other = { ...tea, id: 'B', referencePricePaise: 999 }
  const request = input(' TEA ,2,10\ntea,3,10.00\nTea,4,10.01\nTEA,1,10.01\nMilk,,2', [tea, other])
  const saved = structuredClone(request)
  const ids = vi.fn(() => 'N')
  const result = previewUpload(request, ids)
  expect(result).toMatchObject({ version: 'v1', sha256: hash, eligibleForApproval: true, errors: [],
    issues: [{ kind: 'incomplete', row: 6 }], changes: [
      { status: 'updated', before: 6, added: 5, after: 11, item: { ...tea, quantity: 11 } },
      { status: 'unchanged', before: 6, added: 0, after: 6, item: other },
      { status: 'new', before: 0, added: 5, after: 5, item: { id: 'N', lastApprovedBill: null,
        referencePricePaise: 1001, quantity: 5 } },
    ] })
  expect(result.changes[2].item).not.toHaveProperty('row')
  expect(result.changes[1].item).not.toBe(other)
  expect(ids).toHaveBeenCalledTimes(1)
  expect(request).toEqual(saved)
})

it.each(['Tea,-1,10\nMilk,2,3', 'Tea,1', '', ',,'])('respects blocked parser output %j', body => {
  const request = input(body)
  const ids = vi.fn(() => 'X')
  expect(previewUpload(request, ids)).toMatchObject({ changes: [], eligibleForApproval: false,
    issues: request.parsed.issues })
  expect(ids).not.toHaveBeenCalled()
})

it('honors an explicit parser veto even with valid rows', () => {
  const request = input()
  request.parsed.eligibleForApproval = false
  expect(previewUpload(request, () => 'X').eligibleForApproval).toBe(false)
})

it.each([
  [tea, { ...tea, id: 'Y' }], [tea, { ...tea, referencePricePaise: 500 }],
  [{ ...tea, quantity: -1 }], [{ ...tea, referencePricePaise: 1.2 }],
  [{ ...tea, normalizedName: 'other' }], [{ ...tea, id: ' ' }],
  [{ ...tea, lastApprovedBill: -1 }],
].map(master => ({ master })))('blocks corrupt master $master', ({ master }) => {
  expect(previewUpload(input('Milk,1,1', master), () => 'N')).toMatchObject({
    changes: [], eligibleForApproval: false, errors: [expect.stringContaining('master')] })
})

it.each(['T', 'new', ''])('discards partial plans on invalid or reused ID %j', id => {
  const result = previewUpload(input('Milk,1,1\nCoffee,2,3'), () => id)
  expect(result).toMatchObject({ changes: [], eligibleForApproval: false })
})

it('handles ID supplier failure', () => {
  expect(previewUpload(input('Milk,1,1'), () => { throw Error() }).errors).toEqual(['ID supplier failed'])
})

const max = Number.MAX_SAFE_INTEGER
it.each([
  ['Milk,' + max + ',1\nmilk,1,1', 'Upload'],
  ['Milk,1,1\nTea,' + (max - 5) + ',10', 'Master'],
])('blocks unsafe totals before ID allocation %s', (csv, stage) => {
  const ids = vi.fn(() => 'N')
  const result = previewUpload(input(csv), ids)
  expect(result.errors[0]).toContain(stage + ' quantity overflow')
  expect(result.changes).toEqual([])
  expect(ids).not.toHaveBeenCalled()
})

it('accepts the exact safe limit', () => {
  expect(previewUpload(input('Tea,' + (max - 6) + ',10'), () => 'N').changes[0].after).toBe(max)
})

it('hashes original bytes and blocks a rename only after successful application', async () => {
  const digest = (text: string) => fileSha256(new TextEncoder().encode(text).buffer)
  expect(await digest('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  const request = input()
  const bytes = header + 'Tea,2,10'
  request.sha256 = await digest(bytes)
  const preview = () => previewUpload(request, () => 'X')
  expect(preview().eligibleForApproval).toBe(true)
  expect(preview().eligibleForApproval).toBe(true)
  expect(request.successfulHashes).toEqual([])
  request.successfulHashes = [request.sha256.toUpperCase()]
  expect(preview().errors).toEqual(['Identical file already applied'])
  request.sha256 = await digest(bytes.replace('\n', '\r\n'))
  expect(preview().eligibleForApproval).toBe(true)
})

it.each([{ version: ' ' }, { sha256: 'xyz' }, { successfulHashes: ['bad'] }])(
  'blocks missing or invalid context %j', patch => {
    expect(previewUpload({ ...input(), ...patch }, () => 'X').eligibleForApproval).toBe(false)
  })

it('reuses provisional IDs per upload and distinguishes a one-paisa difference', () => {
  let n = 0
  const ids = createPreviewIds(() => 'id-' + ++n)
  const request = input('Tea,2,1\nTea,2,1.01', [])
  const first = previewUpload(request, ids)
  expect(first.changes.map(c => c.item.id)).toEqual(['id-1', 'id-2'])
  expect(previewUpload(request, ids)).toEqual(first)
  expect(n).toBe(2)
  expect(request.master).toEqual([])
})

it('rejects a parsed row also reported incomplete', () => {
  const request = input('Tea,2,1', [])
  request.parsed.issues.push({ row: 2, kind: 'incomplete', field: 'quantity', reason: 'missing' })
  expect(previewUpload(request, () => 'N')).toMatchObject({
    eligibleForApproval: false, changes: [], errors: ['Conflicting CSV diagnostics'] })
})

it('blocks uppercase fingerprints in lowercase success history before generating IDs', () => {
  const request = input('Tea,2,1', [])
  request.sha256 = hash.toUpperCase()
  request.successfulHashes = [hash]
  const ids = vi.fn(() => 'N')
  expect(previewUpload(request, ids).errors).toEqual(['Identical file already applied'])
  expect(ids).not.toHaveBeenCalled()
})
