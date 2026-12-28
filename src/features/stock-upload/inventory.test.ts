import { expect, it } from 'vitest'
import { inventoryKey } from '../../domain/inventory'
import { parseInventoryCsv } from './inventory'

const header = 'productName,quantity,cp,extraCostPercent,profitPercent\n'
const parse = (body: string) => parseInventoryCsv(header + body)

it('parses exact required columns in any order and returns canonical pricing metadata', () => {
  const result = parseInventoryCsv('\uFEFFprofitPercent,productName,cp,quantity,extraCostPercent\r\n24.00,"चाय, ""Red""?",100.00,2,6.0\r\n')
  expect(result.eligibleForApproval).toBe(true)
  expect(result.rows).toEqual([{
    row: 2,
    productName: 'चाय, "Red"?',
    normalizedName: 'चाय, "red"?',
    quantity: 2,
    referencePricePaise: 13144,
    pricing: { cpPaise: 10000, extraCostPercent: '6', profitPercent: '24' },
  }])
})

it('rounds half up after each pricing step', () => {
  const result = parse('Half,1,0.03,50,0\nIntermediateRounding,1,0.03,50,100')
  expect(result.rows.map(row => row.referencePricePaise)).toEqual([5, 10])
  expect(result.rows.map(row => row.pricing)).toEqual([
    { cpPaise: 3, extraCostPercent: '50', profitPercent: '0' },
    { cpPaise: 3, extraCostPercent: '50', profitPercent: '100' },
  ])
})

it('accepts the largest safe CP paise value and rejects the next paisa', () => {
  const result = parse('Max,1,90071992547409.91,0,0\nNext,1,90071992547409.92,0,0')
  expect(result.rows).toMatchObject([{
    pricing: { cpPaise: Number.MAX_SAFE_INTEGER },
    referencePricePaise: Number.MAX_SAFE_INTEGER,
  }])
  expect(result.issues).toContainEqual(expect.objectContaining({
    row: 3, kind: 'invalid', field: 'cp',
  }))
  expect(result.eligibleForApproval).toBe(false)
})

it('uses normalized name, reference paise and CP paise as identity, not percentages', () => {
  const result = parse('  RED   Apple  ,2,100,0,10\nred\tapple,3,100,10,0\nRed Apple,2,100.01,0,10')
  expect(result.eligibleForApproval).toBe(true)
  expect(inventoryKey(result.rows[0])).toBe(inventoryKey(result.rows[1]))
  expect(inventoryKey(result.rows[0])).not.toBe(inventoryKey(result.rows[2]))
  expect(result.rows[0].pricing).not.toEqual(result.rows[1].pricing)
})

it.each([
  '',
  'quantity,productName,cp,extraCostPercent',
  header.trim() + ',quantity',
  'productName,quantity,cp,extraCostPercent,profitPercent,referencePrice\nTea,1,1,0,0,2',
  'productName,quantity,referencePrice\nTea,1,2',
  'quantity,productName, quantity ,cp,extraCostPercent,profitPercent\n1,Tea,1,1,0,0',
])('rejects missing, duplicate, legacy or supplied reference-price headers: %j', csv => {
  expect(parseInventoryCsv(csv)).toMatchObject({
    rows: [], eligibleForApproval: false, issues: [{ kind: 'structure' }],
  })
})

it.each([
  ['1,0,0,0', 'cp'],
  ['-1,1,0,0', 'quantity'],
  ['1.5,1,0,0', 'quantity'],
  ['1,-1,0,0', 'cp'],
  ['1,1.001,0,0', 'cp'],
  ['1,1,-0.01,0', 'extraCostPercent'],
  ['1,1,0,-1', 'profitPercent'],
  ['1,1,1e2,0', 'extraCostPercent'],
  ['9007199254740992,1,0,0', 'quantity'],
  ['1,90071992547409.92,0,0', 'cp'],
])('blocks invalid CP, quantity or rate input %s', (values, field) => {
  const result = parse('Good,1,1,0,0\nBad,' + values)
  expect(result.rows).toHaveLength(1)
  expect(result.issues).toContainEqual(expect.objectContaining({ row: 3, kind: 'invalid', field }))
  expect(result.eligibleForApproval).toBe(false)
})

it('reports invalid values even beside blanks, and skips only incomplete rows', () => {
  const result = parse('Tea,,1,0,0\n  ,-2,1,-1,0')
  expect(result.rows).toEqual([])
  expect(result.issues.map(issue => [issue.row, issue.kind, issue.field])).toEqual([
    [2, 'incomplete', 'quantity'],
    [3, 'incomplete', 'productName'],
    [3, 'invalid', 'quantity'],
    [3, 'invalid', 'extraCostPercent'],
  ])
  expect(result.eligibleForApproval).toBe(false)
})

it('tracks physical row numbers through blank records and multiline quoted names', () => {
  const result = parseInventoryCsv('\uFEFFquantity,profitPercent,productName,cp,extraCostPercent\r\n2,0,"Red\r\n\r\nTea?",2,0\r\n \t\r\n1,-1,Coffee,3,0\r\n')
  expect(result.rows).toMatchObject([{ row: 2, productName: 'Red Tea?', normalizedName: 'red tea?' }])
  expect(result.issues).toMatchObject([{ row: 6, kind: 'invalid', field: 'profitPercent' }])
  expect(result.eligibleForApproval).toBe(false)
})

it.each([
  'productName,quantity,cp,extraCostPercent,profitPercent\nTea,1,1,0,0\nBad,1,1,0',
  'productName,quantity,cp,extraCostPercent,profitPercent\n"Tea,1,1,0,0',
  'productName,quantity,cp,extraCostPercent,profitPercent\nTea"x,1,1,0,0',
  'productName,quantity,cp,extraCostPercent,profitPercent\n"Tea"x,1,1,0,0',
])('rejects malformed structure without partial approval: %j', csv => {
  expect(parseInventoryCsv(csv)).toMatchObject({
    rows: [], eligibleForApproval: false, issues: [{ kind: 'structure' }],
  })
})

it.each(['\uFFFD', '\u0000', '\u0008'])('rejects replacement or control corruption %j', corrupt => {
  const result = parse('Tea' + corrupt + ',1,1,0,0')
  expect(result.rows).toEqual([])
  expect(result.eligibleForApproval).toBe(false)
})

it('preserves a legitimate question mark and distinguishes it in the normalized name', () => {
  const result = parse('Tea?,1,1,0,0')
  expect(result.rows[0]).toMatchObject({ productName: 'Tea?', normalizedName: 'tea?' })
  expect(result.eligibleForApproval).toBe(true)
})

it.each(['', ',,,,', 'Tea, ,1,0,0'])('requires at least one valid row %j', body => {
  expect(parse(body).eligibleForApproval).toBe(false)
})
